import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
};

interface CatalogFoodRow {
  id: string;
  canonical_key: string;
  name: string;
  name_es: string;
  original_name: string;
  original_language: string | null;
  food_type: string;
  popularity_score: number;
  is_recipe: boolean;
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
  barcode?: string | null;
  dataset?: string | null;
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
  cholesterol?: number | null;
  salt?: number | null;
  completeness_score?: number;
  completeness_level?: string;
  quality_score?: number;
  translation_status?: string;
  micronutrients: Record<string, number | null>;
  portions: Array<{ label: string; grams: number }>;
  notes: string | null;
  incorporated_at: string;
  updated_at: string;
}

function toLegacyUsdaNutrients(row: CatalogFoodRow) {
  const m = row.micronutrients ?? {};

  const list: Array<{
    nutrientId: number;
    value: number;
    unitName: string;
  }> = [];

  const push = (
    id: number,
    val: number | null | undefined,
    unit: string,
  ) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      list.push({
        nutrientId: id,
        value: val,
        unitName: unit,
      });
    }
  };

  push(1008, row.calories, 'kcal');
  push(1003, row.protein, 'g');
  push(1005, row.carbohydrates, 'g');
  push(1004, row.fat, 'g');
  push(1079, row.fiber, 'g');
  push(1253, row.cholesterol, 'mg');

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
  push(1114, m.vitaminD, 'µg');
  push(1109, m.vitaminE, 'mg');
  push(1185, m.vitaminK, 'µg');

  push(1165, m.vitaminB1, 'mg');
  push(1166, m.vitaminB2, 'mg');
  push(1167, m.vitaminB3, 'mg');
  push(1170, m.vitaminB5, 'mg');
  push(1175, m.vitaminB6, 'mg');
  push(1190, m.vitaminB9, 'µg');
  push(1178, m.vitaminB12, 'µg');

  return list;
}

export function mapCatalogRow(row: CatalogFoodRow) {
  const m = row.micronutrients ?? {};

  return {
    id: row.id,
    canonicalKey: row.canonical_key,
    fdcId: row.fdc_id,
    barcode: row.barcode ?? null,
    dataset: row.dataset ?? null,

    // El nombre visible siempre procede del campo español.
    displayName: row.name_es,
    originalName: row.original_name,
    originalLanguage: row.original_language,
    translationStatus: row.translation_status ?? 'verified',
    completenessScore: row.completeness_score ?? 0,
    completenessLevel: row.completeness_level ?? 'basic',
    qualityScore: row.quality_score ?? 0,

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
      cholesterol: row.cholesterol ?? m.cholesterol ?? null,
      salt: row.salt ?? m.salt ?? null,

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
    return new Response('ok', {
      headers: corsHeaders,
    });
  }

  try {
    if (req.method !== 'POST') {
      return new Response(
        JSON.stringify({ error: 'Método no permitido' }),
        {
          status: 405,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        },
      );
    }

    const body = await req.json();

    const query =
      typeof body?.query === 'string'
        ? body.query.trim()
        : '';

    const category =
      typeof body?.category === 'string' && body.category.trim()
        ? body.category.trim()
        : null;

    const state =
      typeof body?.state === 'string' && body.state.trim()
        ? body.state.trim()
        : null;

    const limit = Math.min(
      Math.max(Number(body?.limit) || 40, 1),
      100,
    );

    if (query.length < 2 && !category) {
      return new Response(
        JSON.stringify({ foods: [], total: 0 }),
        {
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        },
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey =
      Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error(
        'Falta configurar SUPABASE_URL o SUPABASE_ANON_KEY',
      );
    }

    const authHeader =
      req.headers.get('Authorization') ?? '';

    const supabase = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
      },
    );

    const { data: catalogRows, error } =
      await supabase.rpc('search_foods', {
        p_query: query,
        p_category: category,
        p_state: state,
        p_limit: limit,
      });

    if (error) {
      console.error('Error en search_foods:', error);
      throw error;
    }

    const rows = (catalogRows ?? []) as CatalogFoodRow[];

    // Protección adicional: nunca devolver recetas ni nombres sin traducción al español.
    const mapped = rows
      .filter(
        (row) =>
          row.is_recipe !== true &&
          (row.translation_status ?? 'verified') !== 'untranslated',
      )
      .map(mapCatalogRow);

    return new Response(
      JSON.stringify({
        foods: mapped,
        total: mapped.length,
      }),
      {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      },
    );
  } catch (err) {
    console.error('Error buscando alimentos:', err);

    return new Response(
      JSON.stringify({
        // El detalle del error queda solo en el log del servidor (console.error arriba).
        error: 'Error al buscar alimentos',
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      },
    );
  }
});
