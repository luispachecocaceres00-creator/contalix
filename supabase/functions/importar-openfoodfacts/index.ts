import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  type CatalogCandidate,
  buildCatalogCandidate,
  deduplicateBatch,
} from '../_shared/dedup.ts';
import {
  assessNutritionQuality,
  extractOffNutrition,
} from '../_shared/nutrients.ts';
import { classifyFoodItem } from '../_shared/taxonomy.ts';
import { translateAndNormalizeFood } from '../_shared/translator.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const OFF_SEARCH_URL = 'https://world.openfoodfacts.org/api/v2/search';
const OFF_FIELDS = [
  'code',
  'product_name',
  'product_name_es',
  'generic_name',
  'generic_name_es',
  'brands',
  'categories',
  'categories_tags',
  'lang',
  'serving_size',
  'serving_quantity',
  'nutriments',
].join(',');

interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_es?: string;
  generic_name?: string;
  generic_name_es?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  lang?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, unknown>;
}

async function fetchOffWithRetry(url: string, maxRetries = 4): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'NutremioCatalogImporter/1.0 (contact@nutremio.app)',
        Accept: 'application/json',
      },
    });
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
      const waitMs = Math.min(2000 * 2 ** attempt, 30_000);
      await new Promise((r) => setTimeout(r, waitMs));
      attempt++;
      continue;
    }
    return res;
  }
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
    const importSecret = Deno.env.get('USDA_IMPORT_SECRET') ?? Deno.env.get('IMPORT_SECRET');

    if (!supabaseUrl || !serviceRoleKey || !importSecret) {
      throw new Error('Faltan variables de servidor requeridas para Open Food Facts.');
    }

    if (req.headers.get('x-import-secret') !== importSecret) {
      return Response.json(
        { error: 'No autorizado para importar Open Food Facts.' },
        { status: 401, headers: corsHeaders },
      );
    }

    const body = await req.json() as {
      categoryTag?: string;
      countriesTag?: string;
      pageSize?: number;
      startPage?: number;
      maxPagesPerInvocation?: number;
      resume?: boolean;
      dryRun?: boolean;
      runId?: string;
    };

    const categoryTag = body.categoryTag?.trim() || null;
    const countriesTag = body.countriesTag?.trim() || null;
    const pageSize = Math.min(Math.max(Number(body.pageSize) || 100, 1), 100);
    const maxPages = Math.min(Math.max(Number(body.maxPagesPerInvocation) || 4, 1), 15);
    const dryRun = body.dryRun === true;
    const partitionKey = `${countriesTag ?? 'global'}:${categoryTag ?? 'all'}`;

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let currentPage = Math.max(Number(body.startPage) || 1, 1);
    if (body.resume !== false && !body.startPage) {
      const { data: cp } = await supabase
        .from('food_import_checkpoints')
        .select('*')
        .eq('source', 'openfoodfacts')
        .eq('dataset', 'openfoodfacts')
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
          source: 'openfoodfacts',
          dataset: 'openfoodfacts',
          mode: 'api',
          status: 'running',
          metadata: { partitionKey, startPage: currentPage },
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

    for (let i = 0; i < maxPages; i++) {
      const pageToFetch = currentPage + i;
      const url = new URL(OFF_SEARCH_URL);
      url.searchParams.set('page', String(pageToFetch));
      url.searchParams.set('page_size', String(pageSize));
      url.searchParams.set('sort_by', 'unique_scans_n');
      url.searchParams.set('fields', OFF_FIELDS);
      if (categoryTag) url.searchParams.set('categories_tags', categoryTag);
      if (countriesTag) url.searchParams.set('countries_tags', countriesTag);

      const res = await fetchOffWithRetry(url.toString());
      if (!res.ok) {
        throw new Error(`Open Food Facts respondió ${res.status}: ${await res.text()}`);
      }

      const json = await res.json() as { products?: OffProduct[]; count?: number; page_count?: number };
      const products = Array.isArray(json.products) ? json.products : [];
      if (products.length === 0) {
        exhausted = true;
        break;
      }

      lastPageProcessed = pageToFetch;
      totalFetched += products.length;

      const candidates: CatalogCandidate[] = [];
      const discardedRows: Array<Record<string, unknown>> = [];

      for (const product of products) {
        const barcode = (product.code ?? '').replace(/[^0-9A-Za-z]/g, '').trim();
        const rawEs = (product.product_name_es ?? product.generic_name_es ?? '').trim();
        const rawGeneric = (product.product_name ?? product.generic_name ?? '').trim();
        const rawName = rawEs || rawGeneric;
        if (!barcode || !rawName) {
          totalDiscarded++;
          discardedRows.push({
            run_id: runId,
            source: 'openfoodfacts',
            dataset: 'openfoodfacts',
            source_id: barcode || null,
            original_name: rawName || null,
            reason: 'missing_barcode_or_name',
            raw_category: product.categories ?? null,
          });
          continue;
        }

        const brand = (product.brands ?? '').split(',')[0].trim() || null;
        const isBranded = Boolean(brand);
        const classification = classifyFoodItem({
          description: rawName,
          rawCategory: product.categories ?? '',
          categoriesTags: product.categories_tags ?? [],
          isBranded,
        });

        if (classification.discardReason || classification.isRecipe) {
          totalDiscarded++;
          discardedRows.push({
            run_id: runId,
            source: 'openfoodfacts',
            dataset: 'openfoodfacts',
            source_id: barcode,
            original_name: rawName,
            reason: classification.discardReason ?? 'recipe_excluded',
            raw_category: product.categories ?? null,
          });
          continue;
        }

        const nutrition = extractOffNutrition(product.nutriments);
        const quality = assessNutritionQuality(nutrition, 'openfoodfacts');
        if (!quality.valid) {
          totalDiscarded++;
          discardedRows.push({
            run_id: runId,
            source: 'openfoodfacts',
            dataset: 'openfoodfacts',
            source_id: barcode,
            original_name: rawName,
            reason: quality.discardReason ?? 'invalid_nutrition',
            raw_category: product.categories ?? null,
          });
          continue;
        }

        const translation = translateAndNormalizeFood({
          originalName: rawName,
          brandName: brand,
          category: classification.category,
          isBranded,
          sourceLanguageHint: rawEs ? 'es' : (product.lang ?? 'und'),
        });

        if (translation.translationStatus === 'untranslated') {
          totalUntranslated++;
        }

        const portions: Array<{ label: string; grams: number }> = [];
        const servingG = Number(product.serving_quantity);
        if (Number.isFinite(servingG) && servingG > 0 && servingG <= 2000) {
          portions.push({ label: `1 porción (${servingG} g)`, grams: servingG });
        }

        candidates.push(
          buildCatalogCandidate({
            id: `off-${barcode}`,
            canonicalKey: `off-ean-${barcode}`,
            nameEs: translation.nameEs,
            originalName: rawName,
            originalLanguage: translation.originalLanguage,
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
            source: 'Open Food Facts',
            sourceId: barcode,
            fdcId: null,
            barcode,
            dataset: 'openfoodfacts',
            sourceDescription: rawName,
            referenceUnit: 'g',
            referenceAmount: 100,
            nutrition,
            portions,
            notes: `Importado de Open Food Facts. Completitud: ${quality.completenessLevel} (${quality.completenessScore}/100).`,
            completenessScore: quality.completenessScore,
            completenessLevel: quality.completenessLevel,
            qualityScore: quality.qualityScore,
            qualityFlags: quality.qualityFlags,
            translationStatus: translation.translationStatus,
          }),
        );
      }

      const { accepted, duplicatesCount } = deduplicateBatch(candidates);
      totalDuplicates += duplicatesCount;

      if (!dryRun) {
        if (accepted.length > 0) {
          const { error: upsertErr } = await supabase
            .from('foods')
            .upsert(accepted, { onConflict: 'id' });
          if (upsertErr) {
            throw new Error(`Error upsert Open Food Facts: ${upsertErr.message}`);
          }
          totalImported += accepted.length;
        }
        if (discardedRows.length > 0) {
          await supabase.from('food_import_discarded').insert(discardedRows);
        }
        await supabase.from('food_import_checkpoints').upsert(
          {
            source: 'openfoodfacts',
            dataset: 'openfoodfacts',
            partition_key: partitionKey,
            run_id: runId,
            current_page: pageToFetch,
            page_size: pageSize,
            total_items: json.count ?? null,
            processed_count: totalFetched,
            completed: products.length < pageSize,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'source,dataset,partition_key' },
        );
      } else {
        totalImported += accepted.length;
      }

      if (products.length < pageSize) {
        exhausted = true;
        break;
      }

      // Respetar límite de API de búsqueda de Open Food Facts
      await new Promise((r) => setTimeout(r, 650));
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
        source: 'openfoodfacts',
        partitionKey,
        dryRun,
        runId,
        lastPageProcessed,
        exhausted,
        fetched: totalFetched,
        importedOrUpserted: totalImported,
        duplicatesInBatch: totalDuplicates,
        discarded: totalDiscarded,
        untranslatedFlagged: totalUntranslated,
      },
      { headers: corsHeaders },
    );
  } catch (error) {
    console.error('Error en importar-openfoodfacts:', error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Error importando Open Food Facts.',
      },
      { status: 500, headers: corsHeaders },
    );
  }
});
