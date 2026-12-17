// Orquestación de la importación USDA: por lotes, paginada, reanudable,
// idempotente y con control de límites. Toda la E/S entra por `deps`
// (se prueba con dobles en memoria; en producción lo implementa index.ts).

import { DATASETS, mapUsdaFood, canonicalFoodCategory } from './mapper.ts';
import type { UsdaFoodDetail } from './mapper.ts';
import { RateLimitError, UsdaApiError } from './usda_client.ts';
import { classifyUsda } from './classify.ts';
import { checkQuality } from './quality.ts';

export interface UsdaPort {
  listFoods(dataType: string, page: number, pageSize: number): Promise<any[]>;
  getFoods(ids: number[]): Promise<any[]>;
}

export interface JobState {
  status: string;
  cursor: { page?: number; afterId?: string; lastRequestAt?: number };
  stats: Record<string, number>;
}

export interface LogEntry {
  source_dataset: string; source_id: string; original_name: string | null;
  outcome: 'rejected' | 'pending_review' | 'duplicate' | 'error';
  reason: string; unknown_terms: string[]; job_key: string;
}

export interface ImportDb {
  acquireLease(jobKey: string, dataset: string, seconds: number): Promise<boolean>;
  getJob(jobKey: string): Promise<JobState | null>;
  saveJob(jobKey: string, patch: Partial<JobState> & { last_error?: string | null; lease_until?: string | null; finished_at?: string | null }): Promise<void>;
  /** Devuelve qué source_id ya existen en foods y con qué estado de revisión. */
  existingStatuses(dataset: string, sourceIds: string[]): Promise<Record<string, string>>;
  upsertFoods(rows: Record<string, unknown>[]): Promise<{
    inserted_approved: number; inserted_pending: number; inserted_duplicate: number;
    filled: number; promoted: number; unchanged: number;
    pending_source_ids: string[]; duplicate_source_ids: string[];
    errors: Array<{ source_id: string; error: string }>;
  }>;
  logEntries(entries: LogEntry[]): Promise<void>;
  clearLog(dataset: string, sourceIds: string[]): Promise<void>;
  listPending(dataset: string, afterId: string | null, limit: number): Promise<Array<Record<string, any>>>;
  updatePendingDiagnostics(rows: Array<{ id: string; unknown_terms: string[]; translation_method: string; translation_confidence: number }>): Promise<void>;
}

export interface ImportRequest {
  dataset: 'foundation' | 'sr_legacy' | 'fndds';
  pageSize?: number;        // alimentos por página de listado (≤ 200)
  maxPages?: number;        // páginas por invocación
  timeBudgetMs?: number;    // presupuesto de tiempo por invocación
  restart?: boolean;        // vuelve a la página 1
  dryRun?: boolean;         // clasifica pero no escribe
  minRequestIntervalMs?: number;
}

export interface StepResult {
  status: 'running' | 'completed' | 'rate_limited' | 'busy' | 'failed';
  dataset: string;
  nextPage: number | null;
  stats: Record<string, number>;
  retryAfterSeconds?: number;
  error?: string;
  requests: number;
}

const addTo = (s: Record<string, number>, k: string, v: number) => { s[k] = (s[k] ?? 0) + v; };
const chunk = <T>(a: T[], n: number): T[][] => {
  const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out;
};

export async function runUsdaStep(
  deps: { usda: UsdaPort & { requests?: number }; db: ImportDb; now?: () => number },
  req: ImportRequest,
): Promise<StepResult> {
  const now = deps.now ?? (() => Date.now());
  const ds = DATASETS[req.dataset];
  if (!ds) throw new Error(`dataset no admitido: ${req.dataset}`);
  const jobKey = `usda:${req.dataset}`;
  const pageSize = Math.min(Math.max(Number(req.pageSize) || 50, 1), 200);
  const maxPages = Math.min(Math.max(Number(req.maxPages) || 1, 1), 20);
  const budget = req.timeBudgetMs ?? 90_000;
  const started = now();

  const result: StepResult = {
    status: 'running', dataset: req.dataset, nextPage: null, stats: {}, requests: 0,
  };

  if (!req.dryRun) {
    const ok = await deps.db.acquireLease(jobKey, ds.dataset, Math.ceil(budget / 1000) + 60);
    if (!ok) return { ...result, status: 'busy' };
  }

  const job = await deps.db.getJob(jobKey);
  if (job?.status === 'completed' && !req.restart) {
    return { ...result, status: 'completed', stats: job.stats ?? {} };
  }
  let page = req.restart ? 1 : (job?.cursor?.page ?? 1);
  const stats: Record<string, number> = req.restart ? {} : { ...(job?.stats ?? {}) };
  const minRequestIntervalMs = Math.min(Math.max(Number(req.minRequestIntervalMs ?? 3700), 0), 60000);
  let lastRequestAt = job?.cursor?.lastRequestAt;
  const waitForUsdaRequest = async () => {
    if (lastRequestAt !== undefined && minRequestIntervalMs > 0) {
      const waitMs = minRequestIntervalMs - (now() - lastRequestAt);
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastRequestAt = now();
  };

  const finish = async (status: StepResult['status'], extra: Partial<StepResult> & { err?: string } = {}) => {
    result.status = status; result.stats = stats; result.nextPage = status === 'completed' ? null : page;
    Object.assign(result, extra);
    result.requests = deps.usda.requests ?? 0;
    if (!req.dryRun) {
      await deps.db.saveJob(jobKey, {
        status: status === 'running' ? 'paused' : status,
        cursor: { page, lastRequestAt }, stats, last_error: extra.err ?? null, lease_until: null,
        finished_at: status === 'completed' ? new Date(now()).toISOString() : null,
      });
    }
    return result;
  };

  try {
    for (let done = 0; done < maxPages; done++) {
      if (now() - started > budget) break;

      await waitForUsdaRequest();
      const list = await deps.usda.listFoods(ds.dataType, page, pageSize);
      if (list.length === 0) return await finish('completed');
      addTo(stats, 'listed', list.length);

      // Evita re-descargar lo ya resuelto; los pendientes se reclasifican con `reclassify`.
      const ids = list.map((f: any) => String(f.fdcId));
      const existing = await deps.db.existingStatuses(ds.dataset, ids);
      const fresh = list.filter((f: any) => !(String(f.fdcId) in existing));
      addTo(stats, 'already_present', list.length - fresh.length);

      const rows: Record<string, unknown>[] = [];
      const logs: LogEntry[] = [];
      const approvedIds: string[] = [];

      // Descarte barato: platos/recetas se detectan con la descripción del listado,
      // sin gastar solicitudes de detalle.
      const toFetch: any[] = [];
      for (const f of fresh) {
        const pre = classifyUsda({ description: f.description, sourceCategory: typeof f.foodCategory === 'string' ? f.foodCategory : f.foodCategory?.description });
        if (pre.status === 'rejected') {
          addTo(stats, 'rejected', 1);
          logs.push(logEntry(ds.dataset, String(f.fdcId), f.description, 'rejected', pre.reason ?? 'rechazado', [], jobKey));
        } else toFetch.push(f);
      }

      for (const group of chunk(toFetch, 20)) {
        if (now() - started > budget) { break; }
        await waitForUsdaRequest();
        const details: UsdaFoodDetail[] = await deps.usda.getFoods(group.map((f: any) => f.fdcId));
        const byId = new Map(details.map((d) => [d.fdcId, d]));
        for (const item of group) {
          const d = byId.get(item.fdcId);
          if (!d) {
            logs.push(logEntry(ds.dataset, String(item.fdcId), item.description, 'error', 'detalle_no_devuelto', [], jobKey));
            addTo(stats, 'errors', 1); continue;
          }
          // El listado trae categoría/fecha que el detalle puede omitir.
          d.description ??= item.description;
          d.publicationDate ??= item.publicationDate;
          d.foodCategory ??= item.foodCategory;
          const out = mapUsdaFood(d, req.dataset);
          if (out.kind === 'rejected') {
            addTo(stats, 'rejected', 1);
            logs.push(logEntry(ds.dataset, String(item.fdcId), d.description, 'rejected', out.reason, out.unknownTerms, jobKey));
          } else {
            rows.push(out.row);
            if (out.status === 'approved') { addTo(stats, 'approved_candidates', 1); approvedIds.push(String(item.fdcId)); }
            else {
              addTo(stats, 'pending_candidates', 1);
              logs.push(logEntry(ds.dataset, String(item.fdcId), d.description, 'pending_review', out.reason ?? 'pendiente', out.unknownTerms, jobKey));
            }
          }
        }
      }

      if (!req.dryRun) {
        const pendingSourceIds = new Set<string>();
        const duplicateSourceIds = new Set<string>();
        for (const batch of chunk(rows, 100)) {
          const r = await deps.db.upsertFoods(batch);
          addTo(stats, 'inserted_approved', r.inserted_approved);
          addTo(stats, 'inserted_pending', r.inserted_pending);
          addTo(stats, 'inserted_duplicate', r.inserted_duplicate);
          addTo(stats, 'filled', r.filled); addTo(stats, 'promoted', r.promoted); addTo(stats, 'unchanged', r.unchanged);
          for (const id of r.pending_source_ids ?? []) pendingSourceIds.add(String(id));
          for (const id of r.duplicate_source_ids ?? []) duplicateSourceIds.add(String(id));
          for (const e of r.errors) {
            addTo(stats, 'errors', 1);
            logs.push(logEntry(ds.dataset, e.source_id, null, 'error', e.error.slice(0, 300), [], jobKey));
          }
        }
        if (logs.length) await deps.db.logEntries(logs);
        const resolved = approvedIds.filter((id) =>
          !pendingSourceIds.has(id) && !duplicateSourceIds.has(id)
          && !logs.some((l) => l.source_id === id)
        );
        if (resolved.length) await deps.db.clearLog(ds.dataset, resolved);
      }

      // Solo avanza el cursor si TODA la página se procesó (reanudable sin huecos).
      const failedIds = new Set(logs.filter((l) => l.outcome === 'error').map((l) => l.source_id));
      const processedAll = toFetch.every((f: any) => {
        const sourceId = String(f.fdcId);
        if (failedIds.has(sourceId)) return false;
        return rows.some((r) => r.fdc_id === f.fdcId) || logs.some((l) => l.source_id === sourceId);
      });
      if (!processedAll) break;
      page++;
      if (list.length < pageSize) return await finish('completed');
    }
    return await finish('running');
  } catch (e) {
    if (e instanceof RateLimitError) {
      return await finish('rate_limited', { retryAfterSeconds: e.retryAfterSeconds, error: e.message, err: e.message });
    }
    const msg = e instanceof Error ? e.message : String(e);
    const fatal = !(e instanceof UsdaApiError) || e.status === 401 || e.status === 403;
    return await finish('failed', { error: msg, err: msg, ...(fatal ? {} : {}) });
  }
}

function logEntry(
  dataset: string, sourceId: string, name: string | null, outcome: LogEntry['outcome'],
  reason: string, unknown: string[], jobKey: string,
): LogEntry {
  return { source_dataset: dataset, source_id: sourceId, original_name: name, outcome, reason, unknown_terms: unknown, job_key: jobKey };
}

// Selección editorial del catálogo cotidiano de Nutremio.
// Se excluyen expresamente las legumbres (catálogo curado independiente),
// categorías desconocidas y variantes de baja utilidad cotidiana.
const EVERYDAY_CATEGORIES = new Set([
  'carnes', 'aves', 'pescados_mariscos', 'verduras', 'frutas',
  'dulces_snacks', 'lacteos', 'quesos', 'panes', 'cereales_granos',
  'frutos_secos_semillas', 'aceites_grasas', 'huevos', 'embutidos',
  'harinas_panaderia', 'cafe_te_vegetales', 'jugos', 'pastas',
  'salsas_condimentos', 'comidas_preparadas',
]);
const NON_EVERYDAY_PATTERNS = [
  /\balcoholic beverages?\b/i, /\bwine, table\b/i, /\bbeer\b/i,
  /\b(liqueur|proof|hard cider|malt liquor)\b/i,
  /\bwagyu\b/i, /aust\. marble score/i,
  /infant formula|baby food/i,
  /\b(?:oil|margarine|shortening), industrial\b/i, /\bcarcass\b|external fat|seam fat/i,
  /mechanically deboned|mechanically separated|foie gras/i,
  /\b(ruffed grouse|grouse|dove|canada goose|turtle|jellyfish)\b/i,
  /\b(shortening|butter replacement|imitation cheese)\b/i,
  /\b(fish sticks|salmon nuggets|gefiltefish|caviar|shark|protein supplement)\b/i,
  /\b(nutritional supplement|meal replacement|ensure( plus)?|boost nutritional drink|slimfast|muscle milk|whey protein powder|protein powder|protein supplement|nutritional shake)\b/i,
  /\b(emu|ostrich)\b/i,
  /\bmanufacturing beef\b/i,
];
function isEverydayCatalogCandidate(row: Record<string, any>): boolean {
  const category = String(row.category ?? '').toLowerCase();
  const original = String(row.original_name ?? '');
  const sourceCategory = String(row.source_category ?? '').toLowerCase();

  // La categoría guardada puede ser "otros" precisamente porque el clasificador
  // aún no reconoce el nombre inglés. Recuperamos la familia desde USDA para
  // no descartar miles de alimentos cotidianos antes de intentar traducirlos.
  // USDA agrupa varios productos vegetales bajo Legumes and Legume Products.
  // Solo se excluyen las legumbres secas principales; bebidas, tofu, salsas,
  // harinas y pastas de soya pertenecen a sus familias culinarias respectivas.
  const soyBeverage = /\b(soy ?milk|soymilk)\b/i.test(original);
  const soyYogurt = /\b(?:soy|tofu) yogurt\b/i.test(original);
  const tofuFamily = /\b(tofu|soybean, curd cheese)\b/i.test(original);
  const soySauce = /\bsoy sauce\b/i.test(original);
  const soyFlour = /\bsoy flour\b/i.test(original);
  const carobFlour = /\bcarob flour\b/i.test(original);
  const soyNoodles = /\b(vermicelli, made from soy|noodles, chinese, cellophane or long rice)\b/i.test(original);
  const freshLegumeVegetable = /\b(cowpeas, young pods|cowpeas, leafy tips|yardlong beans?|beans, fava, in pod|alfalfa seeds, sprouted|succotash)\b/i.test(original);
  const plantBasedProduct = /\b(chicken, meatless|luncheon slices, meatless|meatballs, meatless|vegetarian fillets|frankfurter, meatless|sausage, meatless|bacon bits, meatless)\b/i.test(original);
  const papadProduct = /\bpapad\b/i.test(original);
  const soyCreamer = /\bsilk (?:hazelnut|original|french vanilla) creamer\b/i.test(original);
  const legumeProcessedFood = /\b(yokan|meat extender)\b/i.test(original);
  const nonCuratedLegumeFamily = soyBeverage || soyYogurt || tofuFamily || soySauce || soyFlour || carobFlour || soyNoodles || freshLegumeVegetable || plantBasedProduct || papadProduct || soyCreamer || legumeProcessedFood;
  const sourcePriority =
    papadProduct || /\byokan\b/i.test(original) ? 'dulces_snacks' :
    soyCreamer ? 'lacteos' :
    /\bmeat extender\b/i.test(original) ? 'comidas_preparadas' :
    freshLegumeVegetable ? 'verduras' :
    plantBasedProduct && /luncheon slices|frankfurter|sausage, meatless|bacon bits/.test(original) ? 'embutidos' :
    plantBasedProduct ? 'comidas_preparadas' :
    tofuFamily && sourceCategory.includes('legume') ? 'legumbres' :
    soyYogurt && sourceCategory.includes('legume') ? 'lacteos' :
    soySauce && sourceCategory.includes('legume') ? 'salsas_condimentos' :
    (soyFlour || carobFlour) && sourceCategory.includes('legume') ? 'harinas_panaderia' :
    soyNoodles && sourceCategory.includes('legume') ? 'pastas' :
    soyBeverage && sourceCategory.includes('legume') ? 'cafe_te_vegetales' :
    /beef products|pork products|lamb, veal, and game products/.test(sourceCategory) ? 'carnes' :
    /poultry products/.test(sourceCategory) ? 'aves' :
    /finfish and shellfish products/.test(sourceCategory) ? 'pescados_mariscos' :
    /vegetables and vegetable products/.test(sourceCategory) ? 'verduras' :
    /fruits and fruit juices/.test(sourceCategory) ? 'frutas' :
    /dairy and egg products/.test(sourceCategory) ? 'lacteos' :
    /sausages and luncheon meats/.test(sourceCategory) ? 'embutidos' :
    /baked products/.test(sourceCategory) ? 'dulces_snacks' :
    /cereal grains and pasta/.test(sourceCategory) ? 'cereales_granos' :
    /nut and seed products/.test(sourceCategory) ? 'frutos_secos_semillas' :
    /fats and oils/.test(sourceCategory) ? 'aceites_grasas' :
    /beverages/.test(sourceCategory) ? 'cafe_te_vegetales' :
    /spices and herbs/.test(sourceCategory) ? 'salsas_condimentos' : '';

  // Las legumbres principales siguen en el catálogo curado independiente.
  // Excepción: USDA agrupa botánicamente el maní como legumbre, pero Nutremio
  // lo clasifica como fruto seco/semilla; también se priorizan crema y aceite
  // de maní cuando el clasificador ya los asignó a su familia correcta.
  const peanutFamily = /\b(peanuts?|peanut butter|peanut spread|peanut flour|peanut oil)\b/i.test(original);
  const greenBeanVegetable = /\bbeans?, snap\b/i.test(original);
  const vegetableMix = /\b(peas and onions|peas and carrots|vegetables, mixed|succotash)\b/i.test(original);
  const legumeName = /\b(beans?|peas?|lentils?|chickpeas?|garbanzos?|cowpeas?|pigeonpeas?|mothbeans?|lima beans?|limas?|succotash|alfalfa|soybeans?|soya beans?|edamame|tofu|tempeh|catjang|black turtle|royal red)\b/i;
  if (
    (category === 'legumbres' && !tofuFamily && !freshLegumeVegetable && !plantBasedProduct && !papadProduct) ||
    (!peanutFamily && !nonCuratedLegumeFamily && sourceCategory.includes('legume')) ||
    (legumeName.test(original) && !peanutFamily && !greenBeanVegetable && !vegetableMix && !freshLegumeVegetable && !nonCuratedLegumeFamily) ||
    (/\bmeatless\b/i.test(original) && !plantBasedProduct)
  ) return false;
  if (!EVERYDAY_CATEGORIES.has(category) && !EVERYDAY_CATEGORIES.has(sourcePriority) && !tofuFamily) return false;
  if (/\bgame meat\b/i.test(original)) return false;
  return !NON_EVERYDAY_PATTERNS.some((pattern) => pattern.test(original));
}

// ---------------------------------------------------------------------------
// Reclasificación SIN llamar a USDA: relee los pendientes, repite la
// clasificación con el glosario actual y los promueve si ahora son seguros.
// ---------------------------------------------------------------------------
export async function runReclassify(
  deps: { db: ImportDb },
  req: { dataset: string; limit?: number; afterId?: string | null; dryRun?: boolean },
): Promise<{ examined: number; promoted: number; stillPending: number; skippedNotPriority: number; lastId: string | null; done: boolean }> {
  const limit = Math.min(Math.max(Number(req.limit) || 200, 1), 500);
  const rows = await deps.db.listPending(req.dataset, req.afterId ?? null, limit);
  const updates: Record<string, unknown>[] = [];
  const diagnostics: Array<{ id: string; unknown_terms: string[]; translation_method: string; translation_confidence: number }> = [];
  let stillPending = 0;
  let skippedNotPriority = 0;
  for (const r of rows) {
    if (!isEverydayCatalogCandidate(r)) { skippedNotPriority++; continue; }
    const cls = classifyUsda({ description: r.original_name, sourceCategory: r.source_category ?? undefined });
    const micros = r.micronutrients ?? {};
    const q = checkQuality({
      calories: r.calories ?? undefined,
      macros: Object.fromEntries(['protein', 'carbohydrates', 'fat', 'saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'fiber', 'sugars']
        .filter((k) => r[k] !== null && r[k] !== undefined).map((k) => [k, Number(r[k])])),
      micronutrients: micros,
    });
    if (cls.status === 'approved' && q.ok) {
      updates.push({
        id: r.id, canonical_key: r.canonical_key, name_es: cls.nameEs, original_name: r.original_name,
        food_type: cls.foodType, category: canonicalFoodCategory(cls.category, cls.subcategory), subcategory: cls.subcategory, variety: cls.variety,
        preparation_state: cls.preparationState, preparation_label: cls.preparationLabel,
        synonyms: cls.synonyms, regional_names: cls.regionalNames, source: r.source,
        source_id: r.source_id, source_dataset: r.source_dataset, fdc_id: r.fdc_id,
        review_status: 'approved', verification_level: 'auto_rules',
        translation_method: cls.method, translation_confidence: cls.confidence, unknown_terms: [],
      });
    } else {
      stillPending++;
      const currentUnknown = cls.unknownTerms.length ? cls.unknownTerms : [cls.reason ?? 'control_calidad_nutricional'];
      const nextUnknown = q.ok ? currentUnknown : [...currentUnknown, 'control_calidad_nutricional'];
      const previousUnknown = Array.isArray(r.unknown_terms) ? r.unknown_terms : [];
      const diagnosticsChanged =
        JSON.stringify(previousUnknown) !== JSON.stringify(nextUnknown) ||
        r.translation_method !== cls.method ||
        Number(r.translation_confidence) !== cls.confidence;
      if (diagnosticsChanged) {
        diagnostics.push({
          id: String(r.id), unknown_terms: nextUnknown,
          translation_method: cls.method, translation_confidence: cls.confidence,
        });
      }
    }
  }
  let promoted = 0;
  if (!req.dryRun && updates.length) {
    const r = await deps.db.upsertFoods(updates);
    promoted = r.promoted;
    const unresolved = new Set([
      ...(r.pending_source_ids ?? []), ...(r.duplicate_source_ids ?? []),
      ...r.errors.map((e) => String(e.source_id)),
    ]);
    const resolvedIds = updates.map((u) => String(u.source_id)).filter((id) => !unresolved.has(id));
    await deps.db.clearLog(req.dataset, resolvedIds);
  } else promoted = updates.length;
  if (!req.dryRun && diagnostics.length) await deps.db.updatePendingDiagnostics(diagnostics);
  return {
    examined: rows.length, promoted, stillPending, skippedNotPriority,
    lastId: rows.length ? String(rows[rows.length - 1].id) : null, done: rows.length < limit,
  };
}
