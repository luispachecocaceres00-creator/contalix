import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeDb } from '../_shared/db_supabase.ts';
import { makeOffPort, runOffStep } from '../_shared/importer_off.ts';
import { timingSafeEqual } from '../_shared/auth.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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
      throw new Error('Faltan variables de servidor requeridas para Open Food Facts.');
    }
    if (!timingSafeEqual(req.headers.get('x-import-secret') ?? '', importSecret)) {
      return Response.json({ error: 'No autorizado para importar Open Food Facts.' }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json() as {
      country?: string; countriesTag?: string; categoryTag?: string; pageSize?: number;
      maxPages?: number; maxPagesPerInvocation?: number; maxItems?: number;
      restart?: boolean; resume?: boolean; dryRun?: boolean;
    };
    const country = (body.country ?? body.countriesTag ?? 'chile').trim().replace(/^en:/i, '').toLowerCase();
    const categoryTag = body.categoryTag?.trim() || undefined;
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const result = await runOffStep(
      { off: makeOffPort(), db: makeDb(supabase) },
      {
        country, categoryTag, pageSize: body.pageSize,
        maxPages: body.maxPages ?? body.maxPagesPerInvocation, maxItems: body.maxItems,
        restart: body.restart === true || body.resume === false, dryRun: body.dryRun === true,
      },
    );
    const status = result.status === 'failed' ? 500 : result.status === 'rate_limited' ? 429 : 200;
    return Response.json({ success: result.status !== 'failed', ...result }, { status, headers: corsHeaders });
  } catch (error) {
    console.error('Error en importar-openfoodfacts:', error);
    return Response.json(
      { success: false, error: 'Error interno importando Open Food Facts. Revisa los logs de la función.' },
      { status: 500, headers: corsHeaders },
    );
  }
});
