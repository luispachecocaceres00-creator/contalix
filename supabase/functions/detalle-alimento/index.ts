import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  assessNutritionQuality,
  extractOffNutrition,
  extractUsdaNutrition,
} from '../_shared/nutrients.ts';
import { classifyFoodItem } from '../_shared/taxonomy.ts';
import { translateAndNormalizeFood } from '../_shared/translator.ts';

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
    const body = await req.json();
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
        { headers: { 'User-Agent': 'NutremioApp/1.0' } },
      );
      if (offRes.ok) {
        const offJson = await offRes.json() as { status?: number; product?: Record<string, unknown> };
        const product = offJson.product;
        if (offJson.status === 1 && product) {
          const rawName = String(
            product.product_name_es ?? product.product_name ?? product.generic_name_es ?? product.generic_name ?? '',
          ).trim();
          if (rawName) {
            const brand = product.brands ? String(product.brands).split(',')[0].trim() : null;
            const classification = classifyFoodItem({
              description: rawName,
              rawCategory: String(product.categories ?? ''),
              categoriesTags: Array.isArray(product.categories_tags) ? product.categories_tags.map(String) : [],
              isBranded: Boolean(brand),
            });
            const translation = translateAndNormalizeFood({
              originalName: rawName,
              brandName: brand,
              category: classification.category,
              isBranded: Boolean(brand),
              sourceLanguageHint: product.product_name_es ? 'es' : String(product.lang ?? 'und'),
            });
            const nutrition = extractOffNutrition(
              (product.nutriments as Record<string, unknown>) ?? {},
            );
            const quality = assessNutritionQuality(nutrition, 'openfoodfacts');
            return new Response(
              JSON.stringify({
                id: `off-${barcode}`,
                fdcId: null,
                barcode,
                dataset: 'openfoodfacts',
                displayName: translation.nameEs,
                originalName: rawName,
                translationStatus: translation.translationStatus,
                completenessScore: quality.completenessScore,
                completenessLevel: quality.completenessLevel,
                qualityScore: quality.qualityScore,
                category: classification.category,
                subcategory: classification.subcategory,
                variety: translation.variety,
                preparationState: translation.preparationState,
                preparationLabel: translation.preparationLabel,
                brandName: brand,
                isBranded: Boolean(brand),
                source: 'Open Food Facts',
                sourceId: barcode,
                sourceDescription: rawName,
                referenceUnit: 'g',
                referenceAmount: 100,
                portions: [],
                nutrition: {
                  calories: nutrition.calories,
                  protein: nutrition.protein,
                  carbohydrates: nutrition.carbohydrates,
                  fat: nutrition.fat,
                  saturatedFat: nutrition.saturatedFat,
                  monounsaturatedFat: nutrition.monounsaturatedFat,
                  polyunsaturatedFat: nutrition.polyunsaturatedFat,
                  fiber: nutrition.fiber,
                  sugars: nutrition.sugars,
                  cholesterol: nutrition.cholesterol,
                  salt: nutrition.salt,
                  ...nutrition.micronutrients,
                },
              }),
              { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
            );
          }
        }
      }
    }

    if (fdcId && fdcId > 0) {
      const { data } = await supabase
        .from('foods')
        .select('*')
        .eq('fdc_id', fdcId)
        .limit(1)
        .maybeSingle();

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
        );
        if (res.ok) {
          const detail = await res.json() as Record<string, unknown>;
          const rawName = String(detail.description ?? '');
          const dataType = String(detail.dataType ?? 'USDA FoodData Central');
          const brand = detail.brandOwner ? String(detail.brandOwner) : detail.brandName ? String(detail.brandName) : null;
          const isBranded = dataType.toLowerCase() === 'branded' || Boolean(brand);
          const classification = classifyFoodItem({
            description: rawName,
            rawCategory: String((detail.foodCategory as Record<string, unknown> | undefined)?.description ?? detail.foodCategory ?? ''),
            isBranded,
            dataType,
          });
          const translation = translateAndNormalizeFood({
            originalName: rawName,
            brandName: brand,
            category: classification.category,
            isBranded,
            sourceLanguageHint: 'en',
          });
          const nutrition = extractUsdaNutrition(
            Array.isArray(detail.foodNutrients) ? detail.foodNutrients : [],
          );
          const dataset = dataType.toLowerCase().includes('foundation')
            ? 'foundation'
            : dataType.toLowerCase().includes('legacy')
            ? 'sr_legacy'
            : dataType.toLowerCase().includes('fndds')
            ? 'fndds'
            : 'branded';
          const quality = assessNutritionQuality(nutrition, dataset);

          return new Response(
            JSON.stringify({
              id: `usda-${fdcId}`,
              fdcId,
              dataset,
              displayName: translation.nameEs,
              originalName: rawName,
              translationStatus: translation.translationStatus,
              completenessScore: quality.completenessScore,
              completenessLevel: quality.completenessLevel,
              qualityScore: quality.qualityScore,
              category: classification.category,
              subcategory: classification.subcategory,
              variety: translation.variety,
              preparationState: translation.preparationState,
              preparationLabel: translation.preparationLabel,
              brandName: brand,
              isBranded,
              source: `USDA FoodData Central (${dataType})`,
              sourceId: String(fdcId),
              sourceDescription: rawName,
              referenceUnit: 'g',
              referenceAmount: 100,
              portions: [],
              nutrition: {
                calories: nutrition.calories,
                protein: nutrition.protein,
                carbohydrates: nutrition.carbohydrates,
                fat: nutrition.fat,
                saturatedFat: nutrition.saturatedFat,
                monounsaturatedFat: nutrition.monounsaturatedFat,
                polyunsaturatedFat: nutrition.polyunsaturatedFat,
                fiber: nutrition.fiber,
                sugars: nutrition.sugars,
                cholesterol: nutrition.cholesterol,
                salt: nutrition.salt,
                ...nutrition.micronutrients,
              },
            }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      }
    }

    return new Response(JSON.stringify({ error: 'Alimento no encontrado' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Error al obtener detalle' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
