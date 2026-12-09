
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const USDA_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';

const VALID_DATA_TYPES = [
  'Foundation',
  'SR Legacy',
  'Survey (FNDDS)',
];

const VALID_STATES = [
  'raw',
  'dry_raw',
  'cooked',
  'boiled',
  'steamed',
  'baked',
  'grilled',
  'roasted',
  'fried',
  'dried',
  'canned_drained',
  'canned_liquid',
  'frozen',
  'sprouted_raw',
  'fermented',
  'pickled',
  'smoked',
  'prepared',
];

const VALID_FOOD_TYPES = [
  'generic',
  'ingredient',
  'prepared_food',
];

interface USDAFood {
  fdcId: number;
  description: string;
  dataType: string;
  foodCategory?: string;
  foodNutrients?: Array<{
    nutrientId: number;
    nutrientName?: string;
    unitName?: string;
    value?: number;
  }>;
  foodPortions?: Array<{
    amount?: number;
    measureUnit?: {
      name?: string;
    };
    gramWeight?: number;
    modifier?: string;
  }>;
}

interface FoodClassification {
  nameEs: string;
  category: string;
  subcategory: string;
  variety: string;
  preparationState: string;
  preparationLabel: string;
  foodType: string;
  verified: boolean;
  verificationNote: string;
}

interface ImportRequest {
  query: string;
  dataTypes?: string[];
  pageSize?: number;
  pageNumber?: number;
  classifications: Record<string, FoodClassification>;
}

interface USDAResponse {
  foods?: USDAFood[];
  totalPages?: number;
  totalHits?: number;
}

const NUTRIENT_IDS: Record<string, number> = {
  calories: 1008,
  protein: 1003,
  carbohydrates: 1005,
  fat: 1004,
  saturatedFat: 1258,
  monounsaturatedFat: 1292,
  polyunsaturatedFat: 1293,
  fiber: 1079,
  sugars: 2000,
};

const MICRO_IDS: Record<string, number> = {
  sodium: 1093,
  potassium: 1092,
  calcium: 1087,
  iron: 1089,
  magnesium: 1090,
  zinc: 1095,
  phosphorus: 1091,
  copper: 1098,
  manganese: 1101,
  selenium: 1103,
  vitaminA: 1106,
  vitaminC: 1162,
  vitaminD: 1114,
  vitaminE: 1109,
  vitaminK: 1185,
  vitaminB1: 1165,
  vitaminB2: 1166,
  vitaminB3: 1167,
  vitaminB5: 1170,
  vitaminB6: 1175,
  vitaminB9: 1177,
  vitaminB12: 1178,
};

const SOURCE_NAMES: Record<string, string> = {
  Foundation: 'USDA FoodData Central (Foundation Foods)',
  'SR Legacy': 'USDA FoodData Central (SR Legacy)',
  'Survey (FNDDS)': 'USDA FoodData Central (FNDDS)',
};

function getNutrient(
  food: USDAFood,
  nutrientId: number,
): number | null {
  const nutrient = food.foodNutrients?.find(
    (item) => item.nutrientId === nutrientId,
  );

  const value = nutrient?.value;

  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : null;
}

function getMicronutrients(
  food: USDAFood,
): Record<string, number> {
  const result: Record<string, number> = {};

  for (const [name, id] of Object.entries(MICRO_IDS)) {
    const value = getNutrient(food, id);

    if (value !== null) {
      result[name] = value;
    }
  }

  return result;
}

function getPortions(food: USDAFood) {
  return (food.foodPortions ?? [])
    .filter(
      (portion) =>
        typeof portion.gramWeight === 'number' &&
        portion.gramWeight > 0,
    )
    .slice(0, 20)
    .map((portion) => {
      const amount = portion.amount ?? 1;
      const unit = portion.measureUnit?.name ?? 'porción';
      const modifier = portion.modifier
        ? ` ${portion.modifier}`
        : '';

      return {
        label: `${amount} ${unit}${modifier} (${portion.gramWeight} g)`,
        grams: portion.gramWeight,
      };
    });
}

function validateClassification(
  classification: FoodClassification | undefined,
): string | null {
  if (!classification || typeof classification !== 'object') {
    return 'Falta la ficha individual del alimento.';
  }

  if (
    typeof classification.nameEs !== 'string' ||
    !classification.nameEs.trim() ||
    typeof classification.category !== 'string' ||
    !classification.category.trim() ||
    typeof classification.subcategory !== 'string' ||
    !classification.subcategory.trim() ||
    typeof classification.variety !== 'string' ||
    !classification.variety.trim() ||
    typeof classification.preparationLabel !== 'string' ||
    !classification.preparationLabel.trim()
  ) {
    return 'La ficha tiene campos obligatorios vacíos.';
  }

  if (!VALID_STATES.includes(classification.preparationState)) {
    return 'Estado de preparación no válido.';
  }

  if (!VALID_FOOD_TYPES.includes(classification.foodType)) {
    return 'Tipo de alimento no válido.';
  }

  if (classification.verified !== true) {
    return 'La clasificación individual no está verificada.';
  }

  if (
    typeof classification.verificationNote !== 'string' ||
    classification.verificationNote.trim().length < 10
  ) {
    return 'Debes explicar cómo se verificó la clasificación.';
  }

  return null;
}

function mapFood(
  food: USDAFood,
  classification: FoodClassification,
) {
  const nutrients: Record<string, number | null> = {};

  for (const [name, id] of Object.entries(NUTRIENT_IDS)) {
    nutrients[name] = getNutrient(food, id);
  }

  const source = SOURCE_NAMES[food.dataType];

  if (!source) {
    return null;
  }

  const nameEs = classification.nameEs.trim();
  const category = classification.category.trim();
  const subcategory = classification.subcategory.trim();
  const variety = classification.variety.trim();
  const preparationLabel = classification.preparationLabel.trim();

  const micros = getMicronutrients(food);

  return {
    id: `usda-${food.fdcId}`,
    canonical_key: `usda-fdc-${food.fdcId}`,

    name: nameEs,
    name_es: nameEs,
    original_name: food.description,
    original_language: 'en',

    food_type: classification.foodType,
    popularity_score: 0,
    is_recipe: false,

    category,
    subcategory,
    variety,

    preparation_state: classification.preparationState,
    preparation_label: preparationLabel,

    brand_name: null,
    is_branded: false,

    synonyms: [],
    regional_names: [],

    source,
    source_id: String(food.fdcId),
    fdc_id: food.fdcId,
    source_description: food.description,

    reference_unit: 'g',
    reference_amount: 100,

    calories: nutrients.calories,
    protein: nutrients.protein,
    carbohydrates: nutrients.carbohydrates,
    fat: nutrients.fat,
    saturated_fat: nutrients.saturatedFat,
    monounsaturated_fat: nutrients.monounsaturatedFat,
    polyunsaturated_fat: nutrients.polyunsaturatedFat,
    fiber: nutrients.fiber,
    sugars: nutrients.sugars,

    micronutrients: micros,
    portions: getPortions(food),

    notes:
      `Importado de USDA FoodData Central. ` +
      `Tipo: ${food.dataType}. ` +
      `Verificación: ${classification.verificationNote.trim()}`,

    search_text: [
      nameEs,
      food.description,
      category,
      subcategory,
      variety,
      preparationLabel,
    ].join(' ').toLowerCase(),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders,
    });
  }

  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Método no permitido. Utiliza POST.' },
      { status: 405, headers: corsHeaders },
    );
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get(
      'SUPABASE_SERVICE_ROLE_KEY',
    );
    const usdaApiKey = Deno.env.get('USDA_API_KEY');
    const importSecret = Deno.env.get('USDA_IMPORT_SECRET');

    if (
      !supabaseUrl ||
      !serviceRoleKey ||
      !usdaApiKey ||
      !importSecret
    ) {
      throw new Error(
        'Falta configurar una variable necesaria para la importación.',
      );
    }

    if (req.headers.get('x-import-secret') !== importSecret) {
      return Response.json(
        { error: 'No autorizado para importar alimentos.' },
        { status: 401, headers: corsHeaders },
      );
    }

    const request = await req.json() as ImportRequest;

    if (
      typeof request.query !== 'string' ||
      !request.query.trim() ||
      !request.classifications ||
      typeof request.classifications !== 'object' ||
      Array.isArray(request.classifications)
    ) {
      return Response.json(
        {
          error:
            'Debes proporcionar query y classifications, con una ficha individual por cada fdcId.',
        },
        { status: 400, headers: corsHeaders },
      );
    }

    const dataTypes = request.dataTypes ?? VALID_DATA_TYPES;

    if (
      !Array.isArray(dataTypes) ||
      dataTypes.length === 0 ||
      dataTypes.some(
        (type) => !VALID_DATA_TYPES.includes(type),
      )
    ) {
      return Response.json(
        {
          error:
            'Solo se admiten Foundation, SR Legacy y Survey (FNDDS).',
        },
        { status: 400, headers: corsHeaders },
      );
    }

    const pageSize = Math.min(
      Math.max(Number(request.pageSize) || 25, 1),
      50,
    );

    const pageNumber = Math.max(
      Number(request.pageNumber) || 1,
      1,
    );

    const url = new URL(USDA_URL);
    url.searchParams.set('api_key', usdaApiKey);

    const usdaResponse = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: request.query.trim(),
        dataType: dataTypes,
        pageSize,
        pageNumber,
      }),
    });

    if (!usdaResponse.ok) {
      throw new Error(
        `USDA respondió ${usdaResponse.status}: ${await usdaResponse.text()}`,
      );
    }

    const usdaData = await usdaResponse.json() as USDAResponse;
    const foods = usdaData.foods ?? [];

    const eligible: Array<{
      food: USDAFood;
      classification: FoodClassification;
    }> = [];

    let skipped = 0;

    for (const food of foods) {
      const classification =
        request.classifications[String(food.fdcId)];

      if (
        !classification ||
        validateClassification(classification) !== null ||
        !SOURCE_NAMES[food.dataType]
      ) {
        skipped++;
        continue;
      }

      eligible.push({
        food,
        classification,
      });
    }

    if (eligible.length === 0) {
      return Response.json(
        {
          success: true,
          message:
            'No hay resultados con fichas individuales completas y verificadas.',
          found: foods.length,
          imported: 0,
          skipped,
          currentPage: pageNumber,
          totalPages: usdaData.totalPages ?? null,
          totalHits: usdaData.totalHits ?? null,
        },
        { headers: corsHeaders },
      );
    }

    const supabase = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    let imported = 0;
    let duplicates = 0;
    const importedIds: string[] = [];

    for (const item of eligible) {
      const mapped = mapFood(
        item.food,
        item.classification,
      );

      if (!mapped) {
        skipped++;
        continue;
      }

      const { data: existingId, error: idError } = await supabase
        .from('foods')
        .select('id')
        .eq('id', mapped.id)
        .maybeSingle();

      if (idError) {
        throw new Error(
          `Error comprobando ID existente: ${idError.message}`,
        );
      }

      if (existingId) {
        duplicates++;
        continue;
      }

      const { data: existingCanonical, error: canonicalError } =
        await supabase
          .from('foods')
          .select('id')
          .eq('canonical_key', mapped.canonical_key)
          .maybeSingle();

      if (canonicalError) {
        throw new Error(
          `Error comprobando clave canónica: ${canonicalError.message}`,
        );
      }

      if (existingCanonical) {
        duplicates++;
        continue;
      }

      const { error: insertError } = await supabase
        .from('foods')
        .insert(mapped);

      if (insertError) {
        if (insertError.code === '23505') {
          duplicates++;
          continue;
        }

        throw new Error(
          `Error insertando ${mapped.name_es}: ${insertError.message}`,
        );
      }

      imported++;
      importedIds.push(mapped.id);
    }

    return Response.json(
      {
        success: true,
        query: request.query,
        found: foods.length,
        eligible: eligible.length,
        imported,
        duplicates,
        skipped,
        currentPage: pageNumber,
        totalPages: usdaData.totalPages ?? null,
        totalHits: usdaData.totalHits ?? null,
        importedIds,
      },
      { headers: corsHeaders },
    );
  } catch (error) {
    console.error('Error en importar-usda:', error);

    return Response.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error desconocido durante la importación.',
      },
      { status: 500, headers: corsHeaders },
    );
  }
});
