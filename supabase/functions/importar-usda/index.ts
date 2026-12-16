import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeDb } from './_shared/db_supabase.ts';
import { runReclassify, runUsdaStep } from './_shared/importer.ts';
import { UsdaClient } from './_shared/usda_client.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DATASET_ALIASES: Record<string, 'foundation' | 'sr_legacy' | 'fndds'> = {
  foundation: 'foundation',
  usda_foundation: 'foundation',
  sr_legacy: 'sr_legacy',
  usda_sr_legacy: 'sr_legacy',
  'SR Legacy': 'sr_legacy',
  fndds: 'fndds',
  usda_fndds: 'fndds',
  'Survey (FNDDS)': 'fndds',
  Foundation: 'foundation',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return Response.json({ error: 'Método no permitido. Utiliza POST.' }, { status: 405, headers: corsHeaders });
  }
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const importSecret = Deno.env.get('USDA_IMPORT_SECRET') ?? Deno.env.get('IMPORT_SECRET');
    if (!supabaseUrl || !serviceRoleKey || !importSecret) {
      throw new Error('Faltan variables de servidor requeridas para importar USDA.');
    }
    if (req.headers.get('x-import-secret') !== importSecret) {
      return Response.json({ error: 'No autorizado para importar alimentos.' }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json() as {
      action?: 'import' | 'status' | 'reclassify' | 'reclassify_all';
      limit?: number;
      afterId?: string | null;
      dataset?: string; dataType?: string; pageSize?: number; maxPages?: number;
      maxPagesPerInvocation?: number; timeBudgetMs?: number; restart?: boolean; maxBatches?: number;
      resume?: boolean; dryRun?: boolean;
    };
    const action = body.action ?? 'import';
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = makeDb(supabase);

    if (action === 'status') {
      const { data, error } = await supabase.from('import_jobs')
        .select('job_key,source_dataset,status,cursor,stats,last_error,lease_until,updated_at,finished_at')
        .order('updated_at', { ascending: false }).limit(50);
      if (error) throw new Error(`No se pudo consultar el estado: ${error.message}`);
      return Response.json({ success: true, jobs: data ?? [] }, { headers: corsHeaders });
    }

    const requestedDataset = body.dataset ?? body.dataType ?? 'sr_legacy';
    const dataset = DATASET_ALIASES[requestedDataset];
    if (!dataset) {
      return Response.json(
        { error: 'Dataset no admitido. Usa foundation, sr_legacy o fndds.' },
        { status: 400, headers: corsHeaders },
      );
    }

    // Orquesta varias tandas aisladas desde una sola petición del usuario.
    // Cada tanda se ejecuta en una invocación Edge independiente para conservar
    // el límite de CPU por worker; el cursor evita repetir o saltar registros.
    if (action === 'reclassify_all') {
      const batchLimit = Math.min(Math.max(Number(body.limit) || 500, 1), 500);
      const maxBatches = Math.min(Math.max(Number(body.maxBatches) || 12, 1), 12);
      let afterId = body.afterId ?? null;
      let examined = 0;
      let promoted = 0;
      let stillPending = 0;
      let skippedNotPriority = 0;
      let batches = 0;
      let lastId: string | null = afterId;
      let done = false;
      const endpoint = `${supabaseUrl.replace(/\\/+$/, '')}/functions/v1/importar-usda`;

      for (let batch = 0; batch < maxBatches; batch++) {
        const previousId = afterId;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': serviceRoleKey,
            'Authorization': `Bearer ${serviceRoleKey}`,
            'x-import-secret': importSecret,
          },
          body: JSON.stringify({
            action: 'reclassify',
            dataset: requestedDataset,
            limit: batchLimit,
            afterId,
          }),
        });
        const result = await response.json();
        if (!response.ok || result?.success !== true) {
          throw new Error(`Falló la tanda interna ${batch + 1}: ${result?.error ?? response.statusText}`);
        }

        batches++;
        examined += Number(result.examined ?? 0);
        promoted += Number(result.promoted ?? 0);
        stillPending += Number(result.stillPending ?? 0);
        skippedNotPriority += Number(result.skippedNotPriority ?? 0);
        lastId = result.lastId ?? previousId;
        done = result.done === true;

        if (done || !result.lastId || Number(result.examined ?? 0) === 0) break;
        if (String(result.lastId) === String(previousId)) {
          throw new Error('El cursor no avanzó; se detuvo el proceso para evitar un bucle.');
        }
        afterId = String(result.lastId);
      }

      return Response.json({
        success: true,
        status: done ? 'completed' : 'running',
        examined, promoted, stillPending, skippedNotPriority,
        lastId, done, batches,
      }, { headers: corsHeaders });
    }

    if (action === 'reclassify') {
      const sourceDataset = ({ foundation: 'usda_foundation', sr_legacy: 'usda_sr_legacy', fndds: 'usda_fndds' } as const)[dataset];
      const batchLimit = Math.min(Math.max(Number(body.limit) || 500, 1), 500);
      let afterId = body.afterId ?? null;
      let examined = 0;
      let promoted = 0;
      let stillPending = 0;
      let skippedNotPriority = 0;
      let lastId: string | null = afterId;
      let done = false;

      // Un lote máximo de 500 por invocación: el límite de CPU de Edge
      // es estricto y procesar 5.000 registros en el mismo worker puede agotarlo.
      // El cursor lastId permite continuar en la siguiente invocación sin saltos.
      for (let batch = 0; batch < 1; batch++) {
        const result = await runReclassify(
          { db },
          { dataset: sourceDataset, limit: batchLimit, afterId, dryRun: body.dryRun === true },
        );
        examined += result.examined;
        promoted += result.promoted;
        stillPending += result.stillPending;
        skippedNotPriority += result.skippedNotPriority;
        lastId = result.lastId ?? lastId;
        done = result.done;
        if (done || !result.lastId || result.examined === 0) break;
        afterId = result.lastId;
      }
      return Response.json({
        success: true, status: done ? 'completed' : 'running',
        examined, promoted, stillPending, skippedNotPriority, lastId, done,
      }, { headers: corsHeaders });
    }

    const usdaApiKey = Deno.env.get('USDA_API_KEY');
    if (!usdaApiKey) throw new Error('Falta la variable de servidor USDA_API_KEY.');
    const result = await runUsdaStep(
      { usda: new UsdaClient({ apiKey: usdaApiKey, minRemaining: 10 }), db },
      {
        dataset, pageSize: body.pageSize, maxPages: body.maxPages ?? body.maxPagesPerInvocation,
        timeBudgetMs: body.timeBudgetMs, restart: body.restart === true || body.resume === false,
        dryRun: body.dryRun === true,
      },
    );
    const status = result.status === 'failed' ? 500 : result.status === 'rate_limited' ? 429 : 200;
    return Response.json({ success: result.status !== 'failed', ...result }, { status, headers: corsHeaders });
  } catch (error) {
    console.error('Error en importar-usda:', error);
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : 'Error desconocido importando USDA.' },
      { status: 500, headers: corsHeaders },
    );
  }
});
