import { getSupabaseClient } from './supabaseClient';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export const CHAT_MAX_CHARS = 500;

const FALLBACK =
  'El asistente no pudo responder ahora. Inténtalo de nuevo en un momento.';

/** Envía un mensaje al asistente. Lanza Error con un texto apto para mostrar. */
export async function sendChatMessage(
  message: string,
  history: ChatTurn[],
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('El asistente necesita conexión con tu cuenta de Nutremio.');
  }
  const { data, error } = await client.functions.invoke('nutrition-chat', {
    body: { message, history: history.slice(-10) },
  });

  if (error) {
    // La función responde con { message } en español; se intenta leerlo.
    const ctx = (error as { context?: unknown }).context;
    if (ctx instanceof Response) {
      const body = (await ctx.json().catch(() => null)) as {
        message?: unknown;
      } | null;
      if (body && typeof body.message === 'string' && body.message) {
        throw new Error(body.message);
      }
    }
    throw new Error(FALLBACK);
  }

  const reply = (data as { reply?: unknown } | null)?.reply;
  if (typeof reply !== 'string' || !reply.trim()) throw new Error(FALLBACK);
  return reply.trim();
}
