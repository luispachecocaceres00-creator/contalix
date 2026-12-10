// importar-openfoodfacts — productos comerciales (marcas) por país.
// POST { "country": "chile", "pageSize": 50, "maxPages": 2, "maxItems": 2000 }
// Mismas protecciones que importar-usda (x-import-secret, lease, cursor, idempotencia).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeDb } from '../_shared/db_supabase.ts';
import { makeOffPort, runOffStep } from '../_shared/importer_off.ts';
import { timingSafeEqual } from '../_shared/auth.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Usa POST.' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const secret = Deno.env.get('USDA_IMPORT_SECRET');
  if (!url || !serviceKey || !secret) return json({ error: 'Falta configurar un secreto.' }, 500);
  if (!timingSafeEqual(req.headers.get('x-import-secret') ?? '', secret)) return json({ error: 'No autorizado.' }, 401);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'JSON inválido.' }, 400); }
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    return json(await runOffStep({ off: makeOffPort(), db: makeDb(supabase) }, {
      country: body?.country, pageSize: body?.pageSize, maxPages: body?.maxPages,
      maxItems: body?.maxItems, restart: body?.restart === true, dryRun: body?.dryRun === true,
    }));
  } catch (e) {
    console.error('importar-openfoodfacts:', e);
    return json({ error: e instanceof Error ? e.message : 'Error desconocido' }, 500);
  }
});
