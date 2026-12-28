import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  ChatInputError,
  MAX_TOOL_ROUNDS,
  SEARCH_LIMIT,
  SEARCH_TOOL,
  SYSTEM_PROMPT,
  USER_MESSAGES,
  formatFoodForModel,
  parseSearchArgs,
  validateChatBody,
} from '../_shared/chat_core.ts';

// Chat nutricional. Necesita sesión iniciada. Las cifras salen SIEMPRE del
// catálogo (herramienta search_foods), no de la memoria del modelo.
//
// Configuración (secretos de la función; la clave nunca va en el código):
//   AI_API_KEY      clave del proveedor (si falta, el chat queda desactivado)
//   AI_BASE_URL     por defecto https://api.openai.com/v1 (también sirve la
//                   interfaz compatible de Gemini)
//   AI_MODEL        por defecto gpt-4o-mini
//   AI_DAILY_LIMIT  mensajes por usuario y día, por defecto 30 (tope de gasto)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const apiKey = Deno.env.get('AI_API_KEY');
  if (!apiKey) {
    return json(503, { error: 'chat_not_configured', message: USER_MESSAGES.notConfigured });
  }
  const baseUrl = (Deno.env.get('AI_BASE_URL') ?? 'https://api.openai.com/v1')
    .replace(/\/+$/, '');
  const model = Deno.env.get('AI_MODEL') ?? 'gpt-4o-mini';
  const dailyLimit = Math.max(1, Number(Deno.env.get('AI_DAILY_LIMIT') ?? '30') || 30);

  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return json(401, { error: 'unauthorized', message: USER_MESSAGES.unauthorized });
  }

  let request;
  try {
    request = validateChatBody(await req.json());
  } catch (e) {
    const message = e instanceof ChatInputError ? e.message : 'Cuerpo inválido.';
    return json(400, { error: 'bad_request', message });
  }

  // Tope diario por usuario: controla el gasto del proveedor.
  const { data: allowed, error: quotaError } = await supabase.rpc('chat_use_quota', {
    p_limit: dailyLimit,
  });
  if (quotaError) return json(500, { error: 'quota_error', message: USER_MESSAGES.unavailable });
  if (allowed !== true) return json(429, { error: 'daily_limit', message: USER_MESSAGES.limit });

  // Si el proveedor falla, el mensaje no cuenta contra el tope diario.
  const providerFailure = async (error: string) => {
    await supabase.rpc('chat_refund_quota');
    return json(502, { error, message: USER_MESSAGES.unavailable });
  };

  const messages: ModelMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...request.history,
    { role: 'user', content: request.message },
  ];
  const foodsUsed = new Map<string, string>();

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const useTools = round < MAX_TOOL_ROUNDS;
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          max_tokens: 600,
          ...(useTools ? { tools: [SEARCH_TOOL], tool_choice: 'auto' } : {}),
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        // No se registra el cuerpo: podría contener datos del usuario.
        console.error('proveedor IA respondió', res.status);
        return providerFailure('provider_error');
      }
      const data = await res.json();
      const msg = data?.choices?.[0]?.message as ModelMessage | undefined;
      if (!msg) return providerFailure('provider_error');

      const calls = msg.tool_calls ?? [];
      if (calls.length === 0 || !useTools) {
        const reply = (msg.content ?? '').trim();
        if (!reply) return providerFailure('empty_reply');
        return json(200, {
          reply,
          foods: [...foodsUsed].map(([id, name]) => ({ id, name })),
        });
      }

      messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls });
      for (const call of calls) {
        let result: unknown;
        const q = call.function?.name === 'search_foods'
          ? parseSearchArgs(call.function.arguments)
          : null;
        if (q === null) {
          result = { error: 'consulta inválida' };
        } else {
          const { data: rows, error } = await supabase.rpc('search_foods_v2', {
            p_query: q,
            p_limit: SEARCH_LIMIT,
          });
          if (error) {
            result = { error: 'búsqueda no disponible' };
          } else {
            const list = (rows ?? []) as Array<Record<string, unknown>>;
            for (const r of list) foodsUsed.set(String(r.id), String(r.name_es ?? r.name));
            result = list.length
              ? { resultados: list.map(formatFoodForModel) }
              : { resultados: [], nota: 'Sin resultados para esa búsqueda.' };
          }
        }
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }
    }
    return providerFailure('too_many_rounds');
  } catch (e) {
    console.error('chat falló', e instanceof Error ? e.name : 'error');
    return providerFailure('provider_error');
  }
});
