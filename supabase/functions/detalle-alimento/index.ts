import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildLiveOffDetail, buildLiveUsdaDetail, pickCatalogRowForFdc } from '../_shared/live_detail.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function formatCatalogRowForClient(row: Record<string, unknown>) {
  const m = (row.micronutrients && typeof row.micronutrients === 'object'
    ? row.micronutrients
    : {}) as Record<string, unknown>;

  return {
    id: row.id,
    canonicalKey: row.canonical_key,
    fdcId: row.fdc_id,
    barcode: row.barcode ?? null,
    dataset: row.dataset ?? null,
    displayName: row.name_es ?? row.name,
    originalName: row.original_name ?? row.source_description,
    originalLanguage: row.original_language ?? null,
    translationStatus: row.translation_status ?? 'verified',
    completenessScore: row.completeness_score ?? 0,
    completenessLevel: row.completeness_level ?? 'basic',
    qualityScore: row.quality_score ?? 0,
    category: row.category,
    subcategory: row.subcategory,
    variety: row.variety,
    preparationState: row.preparation_state,
    preparationLabel: row.preparation_label,
    brandName: row.brand_name,
    isBranded: row.is_branded,
    synonyms: row.synonyms ?? [],
    regionalNames: row.regional_names ?? [],
    source: row.source,
    sourceId: row.source_id,
    sourceDescription: row.source_description,
    referenceUnit: row.reference_unit ?? 'g',
    referenceAmount: row.reference_amount ?? 100,
    portions: row.portions ?? [],
    notes: row.notes ?? null,
    updatedAt: row.updated_at ?? row.incorporated_at,
    nutrition: {
      calories: row.calories ?? null,
      protein: row.protein ?? null,
      carbohydrates: row.carbohydrates ?? null,
      fat: row.fat ?? null,
      saturatedFat: row.saturated_fat ?? null,
      monounsaturatedFat: row.monounsaturated_fat ?? null,
      polyunsaturatedFat: row.polyunsaturated_fat ?? null,
      fiber: row.fiber ?? null,
      sugars: row.sugars ?? null,
      cholesterol: row.cholesterol ?? m.cholesterol ?? null,
      salt: row.salt ?? m.salt ?? null,
      ...m,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    let body: Record<string, unknown> | null = null;
    try { body = await req.json(); } catch { /* cuerpo inválido */ }
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ error: 'Solicitud inválida' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const id = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : null;
    const fdcId = typeof body?.fdcId === 'number' && body.fdcId > 0 ? Math.trunc(body.fdcId) : null;
    const barcode = typeof body?.barcode === 'string' && body.barcode.trim() ? body.barcode.trim() : null;

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    if (id) {
      const { data } = await supabase
        .from('foods')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (data) {
        return new Response(
          JSON.stringify(formatCatalogRowForClient(data as Record<string, unknown>)),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    if (barcode) {
      const { data } = await supabase
        .from('foods')
        .select('*')
        .eq('barcode', barcode)
        .limit(1)
        .maybeSingle();
      if (data) {
        return new Response(
          JSON.stringify(formatCatalogRowForClient(data as Record<string, unknown>)),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const offRes = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
        { headers: { 'User-Agent': 'NutremioApp/1.0' }, signal: AbortSignal.timeout(8000) },
      );
      if (offRes.ok) {
        const offJson = await offRes.json() as { status?: number; product?: Record<string, unknown> };
        const product = offJson.product;
        if (offJson.status === 1 && product) {
          const live = buildLiveOffDetail(product, barcode);
          if (live) {
            return new Response(JSON.stringify(live), {
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
          }
        }
      }
    }

    if (fdcId && fdcId > 0) {
      // Varias filas pueden compartir fdc_id (semillas curadas «proxy»): solo se devuelve una
      // coincidencia inequívoca; en caso contrario se consulta USDA en vivo.
      const { data: fdcRows } = await supabase
        .from('foods')
        .select('*')
        .eq('fdc_id', fdcId)
        .limit(5);
      const data = pickCatalogRowForFdc((fdcRows ?? []) as Array<Record<string, unknown>>, fdcId);

      if (data) {
        return new Response(
          JSON.stringify(formatCatalogRowForClient(data as Record<string, unknown>)),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const usdaApiKey = Deno.env.get('USDA_API_KEY');
      if (usdaApiKey) {
        const res = await fetch(
          `https://api.nal.usda.gov/fdc/v1/food/${fdcId}?api_key=${encodeURIComponent(usdaApiKey)}`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (res.ok) {
          const detail = await res.json() as Record<string, unknown>;
          return new Response(JSON.stringify(buildLiveUsdaDetail(detail, fdcId)), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
    }

    return new Response(JSON.stringify({ error: 'Alimento no encontrado' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    // Detalle solo en el log del servidor: al cliente nunca se le devuelve el mensaje interno.
    console.error('detalle-alimento error:', err instanceof Error ? err.message : String(err));
    return new Response(
      JSON.stringify({ error: 'Error al obtener detalle' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
