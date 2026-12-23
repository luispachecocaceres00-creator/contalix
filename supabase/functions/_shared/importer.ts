// Orquestación de la importación USDA: por lotes, paginada, reanudable,
// idempotente y con control de límites. Toda la E/S entra por `deps`
// (se prueba con dobles en memoria; en producción lo implementa index.ts).

import { DATASETS, mapUsdaFood, canonicalFoodCategory } from './mapper.ts';
import type { UsdaFoodDetail } from './mapper.ts';
import { RateLimitError, UsdaApiError } from './usda_client.ts';
import { classifyUsda, CLASSIFIER_VERSION, isAlcoholicBeverage } from './classify.ts';
import { classifyRecordError, clampMaxAttempts } from './retry.ts';
import type { ErrorKind } from './retry.ts';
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
  outcome: 'rejected' | 'pending_review' | 'duplicate' | 'error' | 'quarantined';
  reason: string; unknown_terms: string[]; job_key: string;
  /** Versión del clasificador que tomó la decisión (permite reevaluar rechazados). */
  classifier_version?: string;
  /** Categoría USDA de origen (necesaria para reevaluar rechazos por categoría). */
  source_category?: string | null;
}

/** Fallo de un registro concreto (no de toda la página). */
export interface RecordFailure {
  source_dataset: string; source_id: string; original_name: string | null;
  reason: string; error_kind: ErrorKind; job_key: string; classifier_version: string;
}
export interface RecordFailureResult { source_id: string; attempts: number; outcome: 'error' | 'quarantined' }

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
  /** Cuenta el fallo en la base; al llegar al límite (o si es permanente) pasa a 'quarantined'. */
  recordFailures(failures: RecordFailure[], maxAttempts: number): Promise<RecordFailureResult[]>;
  clearLog(dataset: string, sourceIds: string[]): Promise<void>;
  listPending(dataset: string, afterId: string | null, limit: number): Promise<Array<Record<string, any>>>;
  updatePendingDiagnostics(rows: Array<{ id: string; unknown_terms: string[]; translation_method: string; translation_confidence: number }>): Promise<void>;
  /** Rechazados del log elegibles para reevaluar (solo lectura). */
  listRejected(dataset: string, filter: RejectedFilter, afterId: string | null, limit: number): Promise<RejectedRow[]>;
  /** Anota en el historial el estado previo y el resultado de la reevaluación. */
  markReevaluated(rows: ReevaluationMark[]): Promise<void>;
}

export interface RejectedFilter {
  /** Solo rechazos cuyo motivo empieza por este texto (p. ej. «receta_o_plato_preparado»). */
  reasonPrefix?: string;
  /** Excluye lo ya reevaluado con esta versión del clasificador. */
  notReevaluatedWith: string;
  /** Fase B: solo los marcados como elegibles en la fase A. */
  onlyEligible?: boolean;
  /** Excluye registros que ya agotaron sus intentos de reevaluación. */
  maxAttempts: number;
}
export interface RejectedRow {
  source_id: string; original_name: string | null; reason: string;
  source_category: string | null; classifier_version: string | null;
}
export interface ReevaluationMark {
  source_dataset: string; source_id: string; classifier_version: string;
  result: 'still_rejected' | 'eligible' | 'promotion_attempt' | 'promoted_approved' | 'promoted_pending'
    | 'promoted_duplicate' | 'error_transient' | 'error_permanent';
  detail?: Record<string, unknown>;
}

export interface ImportRequest {
  dataset: 'foundation' | 'sr_legacy' | 'fndds';
  pageSize?: number;        // alimentos por página de listado (≤ 200)
  maxPages?: number;        // páginas por invocación
  timeBudgetMs?: number;    // presupuesto de tiempo por invocación
  restart?: boolean;        // vuelve a la página 1
  dryRun?: boolean;         // clasifica pero no escribe
  minRequestIntervalMs?: number;
  /** Intentos máximos por registro antes de aislarlo en cuarentena (1-10, por defecto 3). */
  maxRecordAttempts?: number;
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


/** Mutaciones de ImportDb: en dryRun ninguna puede ejecutarse. */
const MUTATING_DB_METHODS = ['acquireLease', 'saveJob', 'upsertFoods', 'logEntries', 'recordFailures', 'clearLog', 'updatePendingDiagnostics', 'markReevaluated'] as const;

/**
 * Envuelve la base para simulaciones: cualquier intento de escritura lanza un
 * error en lugar de modificar datos. Es una segunda barrera además de los
 * `if (!dryRun)` explícitos, para que un cambio futuro no pueda escribir en
 * modo simulación sin que las pruebas lo detecten.
 */
export function readOnlyDb(db: ImportDb): ImportDb {
  const blocked = new Set<string>(MUTATING_DB_METHODS);
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && blocked.has(prop)) {
        return () => { throw new Error(`dryRun: escritura bloqueada (${prop})`); };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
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
  const db: ImportDb = req.dryRun ? readOnlyDb(deps.db) : deps.db;
  const ds = DATASETS[req.dataset];
  if (!ds) throw new Error(`dataset no admitido: ${req.dataset}`);
  const jobKey = `usda:${req.dataset}`;
  const pageSize = Math.min(Math.max(Number(req.pageSize) || 50, 1), 200);
  const maxPages = Math.min(Math.max(Number(req.maxPages) || 1, 1), 20);
  const budget = req.timeBudgetMs ?? 90_000;
  const maxAttempts = clampMaxAttempts(req.maxRecordAttempts);
  const quarantinedIds = new Set<string>();
  const started = now();

  const result: StepResult = {
    status: 'running', dataset: req.dataset, nextPage: null, stats: {}, requests: 0,
  };

  let leaseHeld = false;
  if (!req.dryRun) {
    const ok = await db.acquireLease(jobKey, ds.dataset, Math.ceil(budget / 1000) + 60);
    if (!ok) return { ...result, status: 'busy' };
    leaseHeld = true;
  }
  // Libera la lease SIN tocar estado ni cursor. Mejor esfuerzo: si falla, la lease caduca sola.
  const releaseLease = async () => {
    if (!leaseHeld) return;
    leaseHeld = false;
    try { await db.saveJob(jobKey, { lease_until: null }); }
    catch (e) { console.error('No se pudo liberar la lease (caducará sola):', e instanceof Error ? e.message : String(e)); }
  };

  // Toda salida posterior (completed anticipado, excepción, éxito) libera la lease.
  const runBody = async (): Promise<StepResult> => {
  const job = await db.getJob(jobKey);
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
      await db.saveJob(jobKey, {
        status: status === 'running' ? 'paused' : status,
        cursor: { page, lastRequestAt }, stats, last_error: extra.err ?? null, lease_until: null,
        finished_at: status === 'completed' ? new Date(now()).toISOString() : null,
      });
      leaseHeld = false; // saveJob ya dejó lease_until en null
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
      const existing = await db.existingStatuses(ds.dataset, ids);
      const fresh = list.filter((f: any) => !(String(f.fdcId) in existing));
      addTo(stats, 'already_present', list.length - fresh.length);

      const rows: Record<string, unknown>[] = [];
      const logs: LogEntry[] = [];
      const failures: RecordFailure[] = [];
      const approvedIds: string[] = [];

      // Descarte barato: platos/recetas se detectan con la descripción del listado,
      // sin gastar solicitudes de detalle.
      const toFetch: any[] = [];
      for (const f of fresh) {
        const pre = classifyUsda({ description: f.description, sourceCategory: typeof f.foodCategory === 'string' ? f.foodCategory : f.foodCategory?.description });
        if (pre.status === 'rejected') {
          addTo(stats, 'rejected', 1);
          logs.push(logEntry(ds.dataset, String(f.fdcId), f.description, 'rejected', pre.reason ?? 'rechazado', [], jobKey, categoryOf(f)));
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
            failures.push(failure(ds.dataset, String(item.fdcId), item.description, 'detalle_no_devuelto', jobKey));
            addTo(stats, 'errors', 1); continue;
          }
          // El listado trae categoría/fecha que el detalle puede omitir.
          d.description ??= item.description;
          d.publicationDate ??= item.publicationDate;
          d.foodCategory ??= item.foodCategory;
          const out = mapUsdaFood(d, req.dataset);
          if (out.kind === 'rejected') {
            addTo(stats, 'rejected', 1);
            logs.push(logEntry(ds.dataset, String(item.fdcId), d.description, 'rejected', out.reason, out.unknownTerms, jobKey, categoryOf(d)));
          } else {
            rows.push(out.row);
            if (out.status === 'approved') { addTo(stats, 'approved_candidates', 1); approvedIds.push(String(item.fdcId)); }
            else {
              addTo(stats, 'pending_candidates', 1);
              logs.push(logEntry(ds.dataset, String(item.fdcId), d.description, 'pending_review', out.reason ?? 'pendiente', out.unknownTerms, jobKey, categoryOf(d)));
            }
          }
        }
      }

      if (!req.dryRun) {
        const pendingSourceIds = new Set<string>();
        const duplicateSourceIds = new Set<string>();
        for (const batch of chunk(rows, 100)) {
          const r = await db.upsertFoods(batch);
          addTo(stats, 'inserted_approved', r.inserted_approved);
          addTo(stats, 'inserted_pending', r.inserted_pending);
          addTo(stats, 'inserted_duplicate', r.inserted_duplicate);
          addTo(stats, 'filled', r.filled); addTo(stats, 'promoted', r.promoted); addTo(stats, 'unchanged', r.unchanged);
          for (const id of r.pending_source_ids ?? []) pendingSourceIds.add(String(id));
          for (const id of r.duplicate_source_ids ?? []) duplicateSourceIds.add(String(id));
          for (const e of r.errors) {
            addTo(stats, 'errors', 1);
            failures.push(failure(ds.dataset, String(e.source_id), null, e.error.slice(0, 300), jobKey));
          }
        }
        if (logs.length) await db.logEntries(logs);
        // Fallos por registro: contador persistente; al límite → cuarentena (con traza).
        for (const res of await db.recordFailures(failures, maxAttempts)) {
          if (res.outcome === 'quarantined') { quarantinedIds.add(String(res.source_id)); addTo(stats, 'quarantined', 1); }
          else addTo(stats, 'retry_pending', 1);
        }
        const resolved = approvedIds.filter((id) =>
          !pendingSourceIds.has(id) && !duplicateSourceIds.has(id)
          && !logs.some((l) => l.source_id === id)
          && !failures.some((f) => f.source_id === id)
        );
        if (resolved.length) await db.clearLog(ds.dataset, resolved);
      }

      // Solo avanza el cursor si TODA la página se procesó (reanudable sin huecos).
      // Un registro fallido solo cuenta como procesado si quedó AISLADO en cuarentena
      // (queda registrado con motivo; nunca se descarta en silencio).
      const failedIds = new Set(failures.map((f) => f.source_id));
      const processedAll = toFetch.every((f: any) => {
        const sourceId = String(f.fdcId);
        if (failedIds.has(sourceId)) return quarantinedIds.has(sourceId);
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
  };

  try {
    return await runBody();
  } finally {
    await releaseLease();
  }
}

function logEntry(
  dataset: string, sourceId: string, name: string | null, outcome: LogEntry['outcome'],
  reason: string, unknown: string[], jobKey: string, sourceCategory?: string | null,
): LogEntry {
  return {
    source_dataset: dataset, source_id: sourceId, original_name: name, outcome, reason, unknown_terms: unknown,
    job_key: jobKey, classifier_version: CLASSIFIER_VERSION, source_category: sourceCategory ?? null,
  };
}

function failure(dataset: string, sourceId: string, name: string | null, reason: string, jobKey: string): RecordFailure {
  return {
    source_dataset: dataset, source_id: sourceId, original_name: name, reason,
    error_kind: classifyRecordError(reason), job_key: jobKey, classifier_version: CLASSIFIER_VERSION,
  };
}

function categoryOf(f: any): string | null {
  const c = f?.foodCategory;
  return (typeof c === 'string' ? c : c?.description ?? f?.wweiaFoodCategory?.wweiaFoodCategoryDescription) ?? null;
}

// Selección del catálogo USDA: se incluyen todas las familias alimentarias reconocidas.
// Se excluyen solo productos que no corresponden a alimentos o bebidas registrables.
const EVERYDAY_CATEGORIES = new Set([
  'carnes', 'aves', 'pescados_mariscos', 'verduras', 'frutas',
  'dulces_snacks', 'lacteos', 'quesos', 'panes', 'cereales_granos',
  'frutos_secos_semillas', 'aceites_grasas', 'huevos', 'embutidos', 'legumbres', 'bebidas', 'hongos', 'hierbas_especias',
  'harinas_panaderia', 'cafe_te_vegetales', 'jugos', 'pastas',
  'salsas_condimentos', 'comidas_preparadas',
]);
const NON_EVERYDAY_PATTERNS = [
  // El catálogo incluye alimentos procesados, carnes de caza, grasas culinarias
  // y productos de legumbres. Solo se apartan bebidas alcohólicas, suplementos
  // y registros que no representan una parte comestible (carcasa).
    /\bcarcass\b/i,
  /\b(nutritional supplement|meal replacement|ensure( plus)?|boost nutritional drink|slimfast|muscle milk|whey protein powder|protein powder|protein supplement|nutritional shake)\b/i,
];
export type CandidateVerdict = { ok: true } | { ok: false; reason: string };

/** Igual que isEverydayCatalogCandidate pero devuelve el MOTIVO, para trazar las omisiones. */
export function catalogCandidateVerdict(row: Record<string, any>): CandidateVerdict {
  const original = String(row.original_name ?? '');
  if (isAlcoholicBeverage(original)) return { ok: false, reason: 'bebida_alcoholica' };
  const hit = NON_EVERYDAY_PATTERNS.find((pattern) => pattern.test(original));
  if (hit) return { ok: false, reason: `patron_excluido:${hit.source.slice(0, 40)}` };
  return isEverydayCatalogCandidate(row) ? { ok: true } : { ok: false, reason: 'categoria_fuera_de_prioridad' };
}

function isEverydayCatalogCandidate(row: Record<string, any>): boolean {
  const category = String(row.category ?? '').toLowerCase();
  const original = String(row.original_name ?? '');
  const sourceCategory = String(row.source_category ?? '').toLowerCase();

  // La categoría guardada puede ser "otros" precisamente porque el clasificador
  // aún no reconoce el nombre inglés. Recuperamos la familia desde USDA para
  // no descartar miles de alimentos cotidianos antes de intentar traducirlos.
  // La categoría se recupera desde USDA para cubrir también alimentos que el
  // clasificador aún no reconoce; la aprobación sigue dependiendo del glosario
  // y del control de calidad nutricional.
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
    /legumes and legume products/.test(sourceCategory) ? 'legumbres' :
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
    /beverages/.test(sourceCategory) ? 'bebidas' :
    /spices and herbs/.test(sourceCategory) ? 'salsas_condimentos' : '';

  if (!EVERYDAY_CATEGORIES.has(category) && !EVERYDAY_CATEGORIES.has(sourcePriority) && !tofuFamily) return false;
  return !NON_EVERYDAY_PATTERNS.some((pattern) => pattern.test(original));
}

// ---------------------------------------------------------------------------
// Reclasificación SIN llamar a USDA: relee los pendientes, repite la
// clasificación con el glosario actual y los promueve si ahora son seguros.
// ---------------------------------------------------------------------------
export interface ReclassifyResult {
  /** true: simulación, no se escribió nada. */
  dryRun: boolean;
  examined: number;
  /** Promociones REALMENTE aplicadas en la base (siempre 0 en dryRun). */
  promoted: number;
  /** Promociones que se aplicarían (solo informativo en dryRun; 0 en ejecución real). */
  projectedPromotions: number;
  stillPending: number;
  skippedNotPriority: number;
  /** Motivo → cantidad de filas omitidas (siguen en pending_review, sin modificar). */
  skippedReasons?: Record<string, number>;
  /** Hasta 50 ids de muestra de las filas omitidas. */
  skippedIds?: string[];
  lastId: string | null;
  done: boolean;
}

export async function runReclassify(
  deps: { db: ImportDb },
  req: { dataset: string; limit?: number; afterId?: string | null; dryRun?: boolean },
): Promise<ReclassifyResult> {
  const dryRun = req.dryRun === true;
  const db: ImportDb = dryRun ? readOnlyDb(deps.db) : deps.db;
  const limit = Math.min(Math.max(Number(req.limit) || 200, 1), 500);
  const rows = await db.listPending(req.dataset, req.afterId ?? null, limit);
  const updates: Record<string, unknown>[] = [];
  const diagnostics: Array<{ id: string; unknown_terms: string[]; translation_method: string; translation_confidence: number }> = [];
  let stillPending = 0;
  let skippedNotPriority = 0;
  const skippedReasons: Record<string, number> = {};
  const skippedIds: string[] = [];
  for (const r of rows) {
    // Omitido por prioridad NO es descartado: la fila queda intacta en pending_review y se
    // informa aquí el motivo (y hasta 50 ids de muestra) para que no desaparezca en silencio.
    const verdict = catalogCandidateVerdict(r);
    if (!verdict.ok) {
      skippedNotPriority++;
      skippedReasons[verdict.reason] = (skippedReasons[verdict.reason] ?? 0) + 1;
      if (skippedIds.length < 50) skippedIds.push(String(r.id));
      continue;
    }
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
  let projectedPromotions = 0;
  if (dryRun) {
    projectedPromotions = updates.length;
  } else if (updates.length) {
    const r = await db.upsertFoods(updates);
    promoted = r.promoted;
    const unresolved = new Set([
      ...(r.pending_source_ids ?? []), ...(r.duplicate_source_ids ?? []),
      ...r.errors.map((e) => String(e.source_id)),
    ]);
    const resolvedIds = updates.map((u) => String(u.source_id)).filter((id) => !unresolved.has(id));
    await db.clearLog(req.dataset, resolvedIds);
  }
  if (!dryRun && diagnostics.length) await db.updatePendingDiagnostics(diagnostics);
  return {
    dryRun, examined: rows.length, promoted, projectedPromotions, stillPending, skippedNotPriority, skippedReasons, skippedIds,
    lastId: rows.length ? String(rows[rows.length - 1].id) : null, done: rows.length < limit,
  };
}

// ---------------------------------------------------------------------------
// Orquestación de varias tandas de reclasificación. La E/S de cada tanda se
// inyecta (`runBatch`): en producción es una invocación Edge independiente;
// en las pruebas, un doble. `dryRun` se envía SIEMPRE a cada tanda y se exige
// que la tanda confirme el mismo modo, de lo contrario se aborta.
// ---------------------------------------------------------------------------
export interface ReclassifyAllResult {
  dryRun: boolean;
  status: 'completed' | 'running';
  examined: number; promoted: number; projectedPromotions: number;
  stillPending: number; skippedNotPriority: number;
  skippedReasons: Record<string, number>; skippedIds: string[];
  lastId: string | null; done: boolean; batches: number;
}

export async function runReclassifyAll(
  deps: { runBatch: (req: { limit: number; afterId: string | null; dryRun: boolean }) => Promise<ReclassifyResult> },
  req: { limit?: number; maxBatches?: number; afterId?: string | null; dryRun?: boolean },
): Promise<ReclassifyAllResult> {
  const dryRun = req.dryRun === true;
  const limit = Math.min(Math.max(Number(req.limit) || 500, 1), 500);
  const maxBatches = Math.min(Math.max(Number(req.maxBatches) || 12, 1), 12);
  let afterId: string | null = req.afterId ?? null;
  const total: ReclassifyAllResult = {
    dryRun, status: 'running', examined: 0, promoted: 0, projectedPromotions: 0,
    stillPending: 0, skippedNotPriority: 0, skippedReasons: {}, skippedIds: [], lastId: afterId, done: false, batches: 0,
  };
  for (let batch = 0; batch < maxBatches; batch++) {
    const previousId = afterId;
    const r = await deps.runBatch({ limit, afterId, dryRun });
    if (r.dryRun !== dryRun) {
      throw new Error('La tanda interna no confirmó el modo dryRun solicitado; se detuvo por seguridad.');
    }
    if (dryRun && r.promoted !== 0) {
      throw new Error('Una simulación informó promociones reales; se detuvo por seguridad.');
    }
    total.batches++;
    total.examined += r.examined; total.promoted += r.promoted;
    total.projectedPromotions += r.projectedPromotions;
    total.stillPending += r.stillPending; total.skippedNotPriority += r.skippedNotPriority;
    for (const [k, v] of Object.entries(r.skippedReasons ?? {})) total.skippedReasons[k] = (total.skippedReasons[k] ?? 0) + v;
    for (const id of r.skippedIds ?? []) if (total.skippedIds.length < 50) total.skippedIds.push(id);
    total.lastId = r.lastId ?? previousId;
    total.done = r.done;
    if (r.done || !r.lastId || r.examined === 0) break;
    if (String(r.lastId) === String(previousId)) {
      throw new Error('El cursor no avanzó; se detuvo el proceso para evitar un bucle.');
    }
    afterId = String(r.lastId);
  }
  total.status = total.done ? 'completed' : 'running';
  return total;
}
