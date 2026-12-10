// buscar-alimentos v2: valida la entrada, llama a search_foods_v2 con el JWT
// del usuario (RLS/permisos aplican) y devuelve el formato único de la API.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mapCatalogRow, parseSearchBody } from '../_shared/catalog_api.ts';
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

  let params;
  try {
    params = parseSearchBody(await req.json());
  } catch {
    return json({ error: 'Solicitud inválida' }, 400);
  }
  if (params.query.length < 2) return json({ foods: [], total: 0 });

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const auth = req.headers.get('Authorization') ?? '';
  if (!url || !anon) return json({ error: 'Servicio mal configurado' }, 500);
  if (!auth) return json({ error: 'Debes iniciar sesión' }, 401);

  const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data, error } = await supabase.rpc('search_foods_v2', {
    p_query: params.query, p_category: params.category, p_states: params.states,
    p_limit: params.limit, p_offset: params.offset,
  });
  if (error) {
    console.error('search_foods_v2:', error);
    // No se filtra el detalle interno al cliente.
    return json({ error: 'No se pudo realizar la búsqueda' }, error.code === '42501' ? 401 : 500);
  }
  const foods = ((data ?? []) as FoodRow[]).filter((r) => r.is_recipe !== true).map(mapCatalogRow);
  return json({ foods, total: foods.length, offset: params.offset });
});
