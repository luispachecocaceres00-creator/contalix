// importar-usda v2 — importación automática, por lotes y reanudable.
//
// POST (cabecera x-import-secret = USDA_IMPORT_SECRET; requiere además el JWT
// anon que valida el gateway de Supabase):
//   { "action": "import",     "dataset": "foundation|sr_legacy|fndds", "pageSize": 50, "maxPages": 2 }
//   { "action": "reclassify", "dataset": "usda_sr_legacy", "limit": 200, "afterId": null }
//   { "action": "status" }
// No necesita fichas manuales: clasifica con reglas verificables (_shared/classify.ts).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeDb } from '../_shared/db_supabase.ts';
import { UsdaClient } from '../_shared/usda_client.ts';
import { runReclassify, runUsdaStep } from '../_shared/importer.ts';
import { timingSafeEqual } from '../_shared/auth.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Usa POST.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const usdaKey = Deno.env.get('USDA_API_KEY');
  const secret = Deno.env.get('USDA_IMPORT_SECRET');
  if (!url || !serviceKey || !usdaKey || !secret) {
    return json({ error: 'Falta configurar un secreto (SUPABASE_SERVICE_ROLE_KEY, USDA_API_KEY o USDA_IMPORT_SECRET).' }, 500);
  }
  if (!timingSafeEqual(req.headers.get('x-import-secret') ?? '', secret)) {
    return json({ error: 'No autorizado.' }, 401);
  }

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'JSON inválido.' }, 400); }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = makeDb(supabase);

  try {
    switch (body?.action) {
      case 'import': {
        if (!['foundation', 'sr_legacy', 'fndds'].includes(body.dataset)) {
          return json({ error: "dataset debe ser 'foundation', 'sr_legacy' o 'fndds'." }, 400);
        }
        const usda = new UsdaClient({ apiKey: usdaKey });
        const result = await runUsdaStep({ usda, db }, {
          dataset: body.dataset, pageSize: body.pageSize, maxPages: body.maxPages,
          restart: body.restart === true, dryRun: body.dryRun === true,
          timeBudgetMs: 100_000,
        });
        result.requests = usda.requests;
        return json(result);
      }
      case 'reclassify': {
        if (typeof body.dataset !== 'string' || !/^[a-z_]{3,30}$/.test(body.dataset)) {
          return json({ error: 'dataset inválido (p. ej. usda_sr_legacy).' }, 400);
        }
        return json(await runReclassify({ db }, {
          dataset: body.dataset, limit: body.limit, afterId: body.afterId ?? null, dryRun: body.dryRun === true,
        }));
      }
      case 'status': {
        const { data: jobs } = await supabase.from('import_jobs').select('job_key,status,cursor,stats,last_error,updated_at');
        const { data: cov } = await supabase.from('catalog_coverage').select('*');
        return json({ jobs, coverage: cov });
      }
      default:
        return json({ error: "action debe ser 'import', 'reclassify' o 'status'." }, 400);
    }
  } catch (e) {
    console.error('importar-usda:', e);
    return json({ error: e instanceof Error ? e.message : 'Error desconocido' }, 500);
  }
});
