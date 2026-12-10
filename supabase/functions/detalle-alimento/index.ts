// detalle-alimento v2: devuelve el MISMO formato que buscar-alimentos
// (antes devolvía la fila cruda y Flutter no la podía interpretar).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mapCatalogRow } from '../_shared/catalog_api.ts';
import type { FoodRow } from '../_shared/catalog_api.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Solicitud inválida' }, 400); }
  const id = typeof body?.id === 'string' && body.id.length <= 120 ? body.id.trim() : null;
  const fdcId = Number.isInteger(body?.fdcId) && body.fdcId > 0 ? body.fdcId : null;
  if (!id && !fdcId) return json({ error: 'Falta id o fdcId' }, 400);

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const auth = req.headers.get('Authorization') ?? '';
  if (!url || !anon) return json({ error: 'Servicio mal configurado' }, 500);
  if (!auth) return json({ error: 'Debes iniciar sesión' }, 401);
  const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } } });

  // La política RLS ya limita a alimentos aprobados y no-recetas.
  let q = supabase.from('foods').select('*').limit(1);
  q = id ? q.eq('id', id) : q.eq('fdc_id', fdcId!);
  const { data, error } = await q.maybeSingle();
  if (error) {
    console.error('detalle-alimento:', error);
    return json({ error: 'No se pudo obtener el alimento' }, 500);
  }
  if (!data) return json({ error: 'Alimento no encontrado' }, 404);
  return json(mapCatalogRow(data as FoodRow));
});
