import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeDb } from '../_shared/db_supabase.ts';
import { runReclassify, runReclassifyAll, runUsdaStep } from '../_shared/importer.ts';
import { runReevaluateRejected } from '../_shared/reevaluate.ts';
import { UsdaClient } from '../_shared/usda_client.ts';
import { timingSafeEqual } from '../_shared/auth.ts';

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
    if (!timingSafeEqual(req.headers.get('x-import-secret') ?? '', importSecret)) {
      return Response.json({ error: 'No autorizado para importar alimentos.' }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json() as {
      action?: 'import' | 'status' | 'reclassify' | 'reclassify_all' | 'requeue_quarantined' | 'reevaluate_rejected';
      limit?: number;
      afterId?: string | null;
      dataset?: string; dataType?: string; pageSize?: number; maxPages?: number;
      maxPagesPerInvocation?: number; timeBudgetMs?: number; restart?: boolean; maxBatches?: number;
      resume?: boolean; dryRun?: boolean; maxRecordAttempts?: number; reasonLike?: string; reasonPrefix?: string; fetchDetails?: boolean;
    };
    const action = body.action ?? 'import';
    // Fail-safe: un dryRun mal tipado ("true", 1) NO debe interpretarse como falso
    // y ejecutar escrituras reales.
    if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
      return Response.json({ error: 'dryRun debe ser booleano (true o false).' }, { status: 400, headers: corsHeaders });
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = makeDb(supabase);

    if (action === 'status') {
      const { data, error } = await supabase.from('import_jobs')
        .select('job_key,source_dataset,status,cursor,stats,last_error,lease_until,updated_at,finished_at')
        .order('updated_at', { ascending: false }).limit(50);
      if (error) throw new Error(`No se pudo consultar el estado: ${error.message}`);
      // Resumen del log por resultado/motivo: permite ver qué NO se importó y por qué.
      const { data: logSummary, error: logError } = await supabase.rpc('import_log_summary', { p_dataset: null });
      if (logError) throw new Error(`No se pudo consultar el resumen del log: ${logError.message}`);
      return Response.json({ success: true, jobs: data ?? [], logSummary: logSummary ?? [] }, { headers: corsHeaders });
    }

    // Reencola registros aislados en cuarentena (vuelven a intentarse con 0 intentos).
    if (action === 'requeue_quarantined') {
      const ds = DATASET_ALIASES[body.dataset ?? body.dataType ?? 'sr_legacy'];
      if (!ds) return Response.json({ error: 'Dataset no admitido.' }, { status: 400, headers: corsHeaders });
      const sourceDataset = ({ foundation: 'usda_foundation', sr_legacy: 'usda_sr_legacy', fndds: 'usda_fndds' } as const)[ds];
      if (body.dryRun === true) {
        const { count, error } = await supabase.from('food_import_log').select('source_id', { count: 'exact', head: true })
          .eq('source_dataset', sourceDataset).eq('outcome', 'quarantined');
        if (error) throw new Error(`No se pudo consultar la cuarentena: ${error.message}`);
        return Response.json({ success: true, dryRun: true, quarantined: count ?? 0, requeued: 0 }, { headers: corsHeaders });
      }
      const { data, error } = await supabase.rpc('import_log_requeue', {
        p_dataset: sourceDataset, p_reason_like: body.reasonLike ?? null, p_limit: Math.min(Math.max(Number(body.limit) || 200, 1), 500),
      });
      if (error) throw new Error(`No se pudo reencolar: ${error.message}`);
      return Response.json({ success: true, dryRun: false, requeued: data ?? 0 }, { headers: corsHeaders });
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
      const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/importar-usda`;
      const result = await runReclassifyAll({
        // Cada tanda corre en una invocación Edge propia (límite de CPU por worker).
        runBatch: async ({ limit, afterId, dryRun }) => {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': serviceRoleKey,
              'Authorization': `Bearer ${serviceRoleKey}`,
              'x-import-secret': importSecret,
            },
            body: JSON.stringify({ action: 'reclassify', dataset: requestedDataset, limit, afterId, dryRun }),
          });
          const inner = await response.json();
          if (!response.ok || inner?.success !== true) {
            throw new Error(`Falló una tanda interna: ${inner?.error ?? response.statusText}`);
          }
          return inner;
        },
      }, { limit: body.limit, maxBatches: body.maxBatches, afterId: body.afterId, dryRun: body.dryRun === true });
      return Response.json({ success: true, ...result }, { headers: corsHeaders });
    }

    // Reevalúa rechazados con el clasificador actual (ver _shared/reevaluate.ts).
    // Fase A (por defecto): sin USDA. Fase B (fetchDetails:true): pide detalles y promueve.
    if (action === 'reevaluate_rejected') {
      if (body.fetchDetails !== undefined && typeof body.fetchDetails !== 'boolean') {
        return Response.json({ error: 'fetchDetails debe ser booleano.' }, { status: 400, headers: corsHeaders });
      }
      if (body.reasonPrefix !== undefined && !/^[A-Za-z0-9_:. ,/-]{1,80}$/.test(body.reasonPrefix)) {
        return Response.json({ error: 'reasonPrefix inválido.' }, { status: 400, headers: corsHeaders });
      }
      let usda: UsdaClient | undefined;
      if (body.fetchDetails === true) {
        const key = Deno.env.get('USDA_API_KEY');
        if (!key) throw new Error('Falta la variable de servidor USDA_API_KEY.');
        usda = new UsdaClient({ apiKey: key, minRemaining: 10 });
      }
      const result = await runReevaluateRejected({ db, usda }, {
        dataset, reasonPrefix: body.reasonPrefix, limit: body.limit, afterId: body.afterId ?? null,
        dryRun: body.dryRun === true, fetchDetails: body.fetchDetails === true, maxAttempts: body.maxRecordAttempts,
      });
      return Response.json({ success: true, ...result }, { status: result.status === 'rate_limited' ? 429 : 200, headers: corsHeaders });
    }

    if (action === 'reclassify') {
      const sourceDataset = ({ foundation: 'usda_foundation', sr_legacy: 'usda_sr_legacy', fndds: 'usda_fndds' } as const)[dataset];
      const batchLimit = Math.min(Math.max(Number(body.limit) || 500, 1), 500);
      let afterId = body.afterId ?? null;
      let examined = 0;
      let promoted = 0;
      let projectedPromotions = 0;
      let stillPending = 0;
      let skippedNotPriority = 0;
      const skippedReasons: Record<string, number> = {};
      const skippedIds: string[] = [];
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
        projectedPromotions += result.projectedPromotions;
        stillPending += result.stillPending;
        skippedNotPriority += result.skippedNotPriority;
        for (const [k, v] of Object.entries(result.skippedReasons ?? {})) skippedReasons[k] = (skippedReasons[k] ?? 0) + v;
        for (const id of result.skippedIds ?? []) if (skippedIds.length < 50) skippedIds.push(id);
        lastId = result.lastId ?? lastId;
        done = result.done;
        if (done || !result.lastId || result.examined === 0) break;
        afterId = result.lastId;
      }
      return Response.json({
        success: true, status: done ? 'completed' : 'running',
        dryRun: body.dryRun === true,
        examined, promoted, projectedPromotions, stillPending, skippedNotPriority, skippedReasons, skippedIds, lastId, done,
      }, { headers: corsHeaders });
    }

    const usdaApiKey = Deno.env.get('USDA_API_KEY');
    if (!usdaApiKey) throw new Error('Falta la variable de servidor USDA_API_KEY.');
    const result = await runUsdaStep(
      { usda: new UsdaClient({ apiKey: usdaApiKey, minRemaining: 10 }), db },
      {
        dataset, pageSize: body.pageSize, maxPages: body.maxPages ?? body.maxPagesPerInvocation,
        timeBudgetMs: body.timeBudgetMs, restart: body.restart === true || body.resume === false,
        dryRun: body.dryRun === true, maxRecordAttempts: body.maxRecordAttempts,
      },
    );
    const status = result.status === 'failed' ? 500 : result.status === 'rate_limited' ? 429 : 200;
    return Response.json({ success: result.status !== 'failed', ...result }, { status, headers: corsHeaders });
  } catch (error) {
    console.error('Error en importar-usda:', error);
    return Response.json(
      { success: false, error: 'Error interno importando USDA. Revisa los logs de la función.' },
      { status: 500, headers: corsHeaders },
    );
  }
});
