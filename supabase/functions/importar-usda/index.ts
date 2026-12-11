import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  type CatalogCandidate,
  buildCatalogCandidate,
  deduplicateBatch,
} from '../_shared/dedup.ts';
import {
  assessNutritionQuality,
  extractUsdaNutrition,
} from '../_shared/nutrients.ts';
import { classifyFoodItem } from '../_shared/taxonomy.ts';
import { translateAndNormalizeFood } from '../_shared/translator.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const USDA_LIST_URL = 'https://api.nal.usda.gov/fdc/v1/foods/list';
const USDA_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';

const VALID_DATA_TYPES = [
  'Foundation',
  'SR Legacy',
  'Survey (FNDDS)',
  'Branded',
] as const;

const DATASET_SLUGS: Record<string, string> = {
  Foundation: 'foundation',
  'SR Legacy': 'sr_legacy',
  'Survey (FNDDS)': 'fndds',
  Branded: 'branded',
};

const SOURCE_LABELS: Record<string, string> = {
  Foundation: 'USDA FoodData Central (Foundation Foods)',
  'SR Legacy': 'USDA FoodData Central (SR Legacy)',
  'Survey (FNDDS)': 'USDA FoodData Central (FNDDS)',
  Branded: 'USDA FoodData Central (Branded Foods)',
};

interface UsdaApiFood {
  fdcId: number;
  description?: string;
  dataType?: string;
  foodCategory?: string | { description?: string };
  brandOwner?: string;
  brandName?: string;
  gtinUpc?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  foodNutrients?: unknown[];
  foodPortions?: Array<{
    amount?: number;
    measureUnit?: { name?: string };
    gramWeight?: number;
    modifier?: string;
  }>;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 4,
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, init);
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
      const retryAfter = Number(res.headers.get('Retry-After'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 30_000)
        : Math.min(1000 * 2 ** attempt, 20_000);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      attempt++;
      continue;
    }
    return res;
  }
}

function normalizeUsdaPortions(food: UsdaApiFood): Array<{ label: string; grams: number }> {
  const portions = (food.foodPortions ?? [])
    .filter((p) => typeof p.gramWeight === 'number' && p.gramWeight > 0)
    .slice(0, 15)
    .map((p) => {
      const amount = p.amount ?? 1;
      const unit = p.measureUnit?.name ?? 'porción';
      const mod = p.modifier ? ` ${p.modifier}` : '';
      return {
        label: `${amount} ${unit}${mod} (${p.gramWeight} g)`,
        grams: Number(p.gramWeight),
      };
    });

  if (
    portions.length === 0 &&
    typeof food.servingSize === 'number' &&
    food.servingSize > 0 &&
    (food.servingSizeUnit ?? '').toLowerCase() === 'g'
  ) {
    portions.push({
      label: `1 porción (${food.servingSize} g)`,
      grams: food.servingSize,
    });
  }

  return portions;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Método no permitido. Utiliza POST.' },
      { status: 405, headers: corsHeaders },
    );
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const usdaApiKey = Deno.env.get('USDA_API_KEY');
    const importSecret = Deno.env.get('USDA_IMPORT_SECRET') ?? Deno.env.get('IMPORT_SECRET');

    if (!supabaseUrl || !serviceRoleKey || !usdaApiKey || !importSecret) {
      throw new Error('Faltan variables de servidor requeridas para importar USDA.');
    }

    if (req.headers.get('x-import-secret') !== importSecret) {
      return Response.json(
        { error: 'No autorizado para importar alimentos.' },
        { status: 401, headers: corsHeaders },
      );
    }

    const body = await req.json() as {
      mode?: 'list' | 'search';
      query?: string;
      dataType?: string;
      dataTypes?: string[];
      pageSize?: number;
      startPage?: number;
      maxPagesPerInvocation?: number;
      resume?: boolean;
      dryRun?: boolean;
      runId?: string;
    };

    const mode = body.mode === 'search' || (body.query && !body.dataType) ? 'search' : 'list';
    const dataType = body.dataType && VALID_DATA_TYPES.includes(body.dataType as (typeof VALID_DATA_TYPES)[number])
      ? body.dataType
      : 'SR Legacy';
    const datasetSlug = DATASET_SLUGS[dataType] ?? 'usda';
    const pageSize = Math.min(Math.max(Number(body.pageSize) || 200, 1), 200);
    const maxPages = Math.min(Math.max(Number(body.maxPagesPerInvocation) || 5, 1), 25);
    const dryRun = body.dryRun === true;

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const partitionKey = mode === 'search' ? `search:${(body.query ?? '').trim().toLowerCase()}` : 'all';

    // Cargar o crear checkpoint
    let currentPage = Math.max(Number(body.startPage) || 1, 1);
    if (body.resume !== false && !body.startPage) {
      const { data: cp } = await supabase
        .from('food_import_checkpoints')
        .select('*')
        .eq('source', 'usda')
        .eq('dataset', datasetSlug)
        .eq('partition_key', partitionKey)
        .maybeSingle();

      if (cp && !cp.completed && typeof cp.current_page === 'number' && cp.current_page >= 1) {
        currentPage = cp.current_page + 1;
      }
    }

    let runId = body.runId ?? null;
    if (!runId && !dryRun) {
      const { data: runRow } = await supabase
        .from('food_import_runs')
        .insert({
          source: 'usda',
          dataset: datasetSlug,
          mode,
          status: 'running',
          metadata: { dataType, partitionKey, startPage: currentPage },
        })
        .select('id')
        .single();
      runId = runRow?.id ?? null;
    }

    let totalFetched = 0;
    let totalImported = 0;
    let totalDuplicates = 0;
    let totalDiscarded = 0;
    let totalUntranslated = 0;
    let exhausted = false;
    let lastPageProcessed = currentPage - 1;
    const sampleDiscarded: Array<{ sourceId: string; reason: string }> = [];

    for (let i = 0; i < maxPages; i++) {
      const pageToFetch = currentPage + i;
      const endpoint = mode === 'search'
        ? `${USDA_SEARCH_URL}?api_key=${encodeURIComponent(usdaApiKey)}`
        : `${USDA_LIST_URL}?api_key=${encodeURIComponent(usdaApiKey)}`;

      const requestPayload = mode === 'search'
        ? {
            query: (body.query ?? '').trim(),
            dataType: body.dataTypes ?? [dataType],
            pageSize: Math.min(pageSize, 50),
            pageNumber: pageToFetch,
          }
        : {
            dataType: [dataType],
            pageSize,
            pageNumber: pageToFetch,
            sortBy: 'fdcId',
            sortOrder: 'asc',
          };

      const usdaRes = await fetchWithRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
      });

      if (!usdaRes.ok) {
        const errText = await usdaRes.text();
        if (runId && !dryRun) {
          await supabase
            .from('food_import_runs')
            .update({ status: 'failed', last_error: `USDA ${usdaRes.status}: ${errText}`, updated_at: new Date().toISOString() })
            .eq('id', runId);
        }
        throw new Error(`USDA respondió ${usdaRes.status}: ${errText}`);
      }

      const rawJson = await usdaRes.json();
      const foods: UsdaApiFood[] = Array.isArray(rawJson)
        ? rawJson
        : Array.isArray(rawJson?.foods)
        ? rawJson.foods
        : [];

      if (foods.length === 0) {
        exhausted = true;
        break;
      }

      lastPageProcessed = pageToFetch;
      totalFetched += foods.length;

      const batchCandidates: CatalogCandidate[] = [];
      const discardedRows: Array<Record<string, unknown>> = [];

      for (const food of foods) {
        const desc = (food.description ?? '').trim();
        const dt = food.dataType ?? dataType;
        const dsSlug = DATASET_SLUGS[dt] ?? datasetSlug;
        const brand = (food.brandName ?? food.brandOwner ?? '').trim() || null;
        const isBranded = dt === 'Branded' || Boolean(brand);
        const rawCat = typeof food.foodCategory === 'string'
          ? food.foodCategory
          : food.foodCategory?.description ?? '';

        const classification = classifyFoodItem({
          description: desc,
          rawCategory: rawCat,
          isBranded,
          dataType: dt,
        });

        if (classification.discardReason) {
          totalDiscarded++;
          if (sampleDiscarded.length < 20) {
            sampleDiscarded.push({ sourceId: String(food.fdcId), reason: classification.discardReason });
          }
          discardedRows.push({
            run_id: runId,
            source: 'usda',
            dataset: dsSlug,
            source_id: String(food.fdcId),
            original_name: desc,
            reason: classification.discardReason,
            raw_category: rawCat,
          });
          continue;
        }

        if (classification.isRecipe) {
          totalDiscarded++;
          discardedRows.push({
            run_id: runId,
            source: 'usda',
            dataset: dsSlug,
            source_id: String(food.fdcId),
            original_name: desc,
            reason: 'recipe_excluded',
            raw_category: rawCat,
          });
          continue;
        }

        const nutrition = extractUsdaNutrition(food.foodNutrients ?? []);
        const quality = assessNutritionQuality(nutrition, dsSlug);
        if (!quality.valid) {
          totalDiscarded++;
          discardedRows.push({
            run_id: runId,
            source: 'usda',
            dataset: dsSlug,
            source_id: String(food.fdcId),
            original_name: desc,
            reason: quality.discardReason ?? 'invalid_nutrition',
            raw_category: rawCat,
          });
          continue;
        }

        const translation = translateAndNormalizeFood({
          originalName: desc,
          brandName: brand,
          category: classification.category,
          isBranded,
          sourceLanguageHint: 'en',
        });

        if (translation.translationStatus === 'untranslated') {
          totalUntranslated++;
        }

        const barcode = food.gtinUpc?.replace(/[^0-9]/g, '') || null;

        batchCandidates.push(
          buildCatalogCandidate({
            id: `usda-${food.fdcId}`,
            canonicalKey: `usda-fdc-${food.fdcId}`,
            nameEs: translation.nameEs,
            originalName: desc,
            originalLanguage: 'en',
            foodType: classification.foodType,
            isRecipe: false,
            category: classification.category,
            subcategory: classification.subcategory,
            variety: translation.variety,
            preparationState: translation.preparationState,
            preparationLabel: translation.preparationLabel,
            brandName: brand,
            isBranded,
            synonyms: [],
            source: SOURCE_LABELS[dt] ?? `USDA FoodData Central (${dt})`,
            sourceId: String(food.fdcId),
            fdcId: food.fdcId,
            barcode,
            dataset: dsSlug,
            sourceDescription: desc,
            referenceUnit: 'g',
            referenceAmount: 100,
            nutrition,
            portions: normalizeUsdaPortions(food),
            notes: `Importado de USDA (${dt}). Completitud: ${quality.completenessLevel} (${quality.completenessScore}/100).`,
            completenessScore: quality.completenessScore,
            completenessLevel: quality.completenessLevel,
            qualityScore: quality.qualityScore,
            qualityFlags: quality.qualityFlags,
            translationStatus: translation.translationStatus,
          }),
        );
      }

      const { accepted, duplicatesCount } = deduplicateBatch(batchCandidates);
      totalDuplicates += duplicatesCount;

      if (!dryRun) {
        let toUpsert = accepted;
        if (toUpsert.length > 0) {
          const batchFdcIds = toUpsert
            .map((c) => c.fdc_id)
            .filter((n): n is number => typeof n === 'number' && n > 0);
          if (batchFdcIds.length > 0) {
            const { data: existingRows } = await supabase
              .from('foods')
              .select('id, fdc_id, dataset')
              .in('fdc_id', batchFdcIds);
            const protectedFdcIds = new Set<number>();
            for (const row of existingRows ?? []) {
              const r = row as { id: string; fdc_id: number | null; dataset?: string | null };
              if (r.fdc_id && (r.dataset === 'local_curated' || !r.id.startsWith('usda-'))) {
                protectedFdcIds.add(r.fdc_id);
              }
            }
            if (protectedFdcIds.size > 0) {
              const beforeLen = toUpsert.length;
              toUpsert = toUpsert.filter((c) => !c.fdc_id || !protectedFdcIds.has(c.fdc_id));
              totalDuplicates += beforeLen - toUpsert.length;
            }
          }
        }
        if (toUpsert.length > 0) {
          const { error: upsertErr } = await supabase
            .from('foods')
            .upsert(toUpsert, { onConflict: 'id' });
          if (upsertErr) {
            throw new Error(`Error haciendo upsert en foods: ${upsertErr.message}`);
          }
          totalImported += toUpsert.length;
        }
        if (discardedRows.length > 0) {
          await supabase.from('food_import_discarded').insert(discardedRows);
        }
        await supabase.from('food_import_checkpoints').upsert(
          {
            source: 'usda',
            dataset: datasetSlug,
            partition_key: partitionKey,
            run_id: runId,
            current_page: pageToFetch,
            page_size: pageSize,
            processed_count: totalFetched,
            completed: foods.length < pageSize,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'source,dataset,partition_key' },
        );
      } else {
        totalImported += accepted.length;
      }

      if (foods.length < pageSize) {
        exhausted = true;
        break;
      }
    }

    if (runId && !dryRun) {
      await supabase
        .from('food_import_runs')
        .update({
          status: exhausted ? 'completed' : 'paused_checkpoint',
          processed: totalFetched,
          imported: totalImported,
          duplicates: totalDuplicates,
          discarded: totalDiscarded,
          updated_at: new Date().toISOString(),
          finished_at: exhausted ? new Date().toISOString() : null,
        })
        .eq('id', runId);
    }

    return Response.json(
      {
        success: true,
        mode,
        dataType,
        dataset: datasetSlug,
        dryRun,
        runId,
        lastPageProcessed,
        exhausted,
        fetched: totalFetched,
        importedOrUpserted: totalImported,
        duplicatesInBatch: totalDuplicates,
        discarded: totalDiscarded,
        untranslatedFlagged: totalUntranslated,
        sampleDiscarded,
      },
      { headers: corsHeaders },
    );
  } catch (error) {
    console.error('Error en importar-usda:', error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Error desconocido importando USDA.',
      },
      { status: 500, headers: corsHeaders },
    );
  }
});
