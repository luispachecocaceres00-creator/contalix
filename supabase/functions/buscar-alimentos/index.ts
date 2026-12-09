import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface CatalogFoodRow {
  id: string;
  canonical_key: string;
  name: string;
  category: string;
  subcategory: string;
  variety: string;
  preparation_state: string;
  preparation_label: string;
  brand_name: string | null;
  is_branded: boolean;
  synonyms: string[];
  regional_names: string[];
  source: string;
  source_id: string;
  fdc_id: number | null;
  source_description: string;
  reference_unit: string;
  reference_amount: number;
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  saturated_fat: number | null;
  monounsaturated_fat: number | null;
  polyunsaturated_fat: number | null;
  fiber: number | null;
  sugars: number | null;
  micronutrients: Record<string, number | null>;
  portions: Array<{ label: string; grams: number }>;
  notes: string | null;
  incorporated_at: string;
  updated_at: string;
}

function toLegacyUsdaNutrients(row: CatalogFoodRow) {
  const m = row.micronutrients ?? {};
  const list: Array<{ nutrientId: number; value: number; unitName: string }> = [];
  const push = (id: number, val: number | null | undefined, unit: string) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      list.push({ nutrientId: id, value: val, unitName: unit });
    }
  };

  push(1008, row.calories, 'kcal');
  push(1003, row.protein, 'g');
  push(1005, row.carbohydrates, 'g');
  push(1004, row.fat, 'g');
  push(1079, row.fiber, 'g');
  push(1087, m.calcium, 'mg');
  push(1089, m.iron, 'mg');
  push(1090, m.magnesium, 'mg');
  push(1091, m.phosphorus, 'mg');
  push(1092, m.potassium, 'mg');
  push(1093, m.sodium, 'mg');
  push(1095, m.zinc, 'mg');
  push(1098, m.copper, 'mg');
  push(1101, m.manganese, 'mg');
  push(1103, m.selenium, 'µg');
  push(1106, m.vitaminA, 'µg');
  push(1162, m.vitaminC, 'mg');
  push(1109, m.vitaminE, 'mg');
  push(1185, m.vitaminK, 'µg');
  push(1165, m.vitaminB1, 'mg');
  push(1166, m.vitaminB2, 'mg');
  push(1167, m.vitaminB3, 'mg');
  push(1175, m.vitaminB6, 'mg');
  push(1190, m.vitaminB9, 'µg');
  push(1178, m.vitaminB12, 'µg');

  return list;
}

function mapCatalogRow(row: CatalogFoodRow) {
  const m = row.micronutrients ?? {};
  return {
    id: row.id,
    canonicalKey: row.canonical_key,
    fdcId: row.fdc_id,
    displayName: row.name,
    description: row.source_description,
    dataType: row.source,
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
    referenceUnit: row.reference_unit,
    referenceAmount: row.reference_amount,
    portions: row.portions ?? [],
    notes: row.notes,
    updatedAt: row.updated_at ?? row.incorporated_at,
    nutrition: {
      calories: row.calories,
      protein: row.protein,
      carbohydrates: row.carbohydrates,
      fat: row.fat,
      saturatedFat: row.saturated_fat,
      monounsaturatedFat: row.monounsaturated_fat,
      polyunsaturatedFat: row.polyunsaturated_fat,
      fiber: row.fiber,
      sugars: row.sugars,
      sodium: m.sodium ?? null,
      potassium: m.potassium ?? null,
      calcium: m.calcium ?? null,
      iron: m.iron ?? null,
      magnesium: m.magnesium ?? null,
      zinc: m.zinc ?? null,
      phosphorus: m.phosphorus ?? null,
      copper: m.copper ?? null,
      manganese: m.manganese ?? null,
      selenium: m.selenium ?? null,
      vitaminA: m.vitaminA ?? null,
      vitaminC: m.vitaminC ?? null,
      vitaminD: m.vitaminD ?? null,
      vitaminE: m.vitaminE ?? null,
      vitaminK: m.vitaminK ?? null,
      vitaminB1: m.vitaminB1 ?? null,
      vitaminB2: m.vitaminB2 ?? null,
      vitaminB3: m.vitaminB3 ?? null,
      vitaminB5: m.vitaminB5 ?? null,
      vitaminB6: m.vitaminB6 ?? null,
      vitaminB9: m.vitaminB9 ?? null,
      vitaminB12: m.vitaminB12 ?? null,
    },
    foodNutrients: toLegacyUsdaNutrients(row),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const category = typeof body?.category === 'string' ? body.category : null;
    const state = typeof body?.state === 'string' ? body.state : null;

    if (query.length < 2) {
      return new Response(JSON.stringify({ foods: [] }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: catalogRows, error } = await supabase.rpc('search_foods', {
      p_query: query,
      p_category: category,
      p_state: state,
      p_limit: 40,
    });

    if (error) {
      throw error;
    }

    const mapped = (catalogRows as CatalogFoodRow[] ?? []).map(mapCatalogRow);
    const seenFdcIds = new Set<number>();
    for (const item of mapped) {
      if (typeof item.fdcId === 'number' && item.fdcId > 0) {
        seenFdcIds.add(item.fdcId);
      }
    }

    // Respaldo opcional en USDA FoodData Central si está configurada la clave y hay pocos resultados.
    const usdaApiKey = Deno.env.get('USDA_API_KEY');
    if (usdaApiKey && mapped.length < 15) {
      const usdaRes = await fetch(
        `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(usdaApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            dataType: ['Foundation', 'SR Legacy', 'Branded'],
            pageSize: 15,
          }),
        },
      );

      if (usdaRes.ok) {
        const usdaData = await usdaRes.json();
        for (const item of usdaData?.foods ?? []) {
          if (typeof item?.fdcId === 'number' && seenFdcIds.has(item.fdcId)) {
            continue;
          }
          mapped.push(item);
        }
      }
    }

    return new Response(JSON.stringify({ foods: mapped }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Search failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
