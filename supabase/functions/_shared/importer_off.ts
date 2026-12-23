// Paso de importación de Open Food Facts (por país, ordenado por popularidad).
// Reutiliza ImportDb: mismo lease, cursor, upsert idempotente y log.

import { mapOffProduct, OFF_FIELDS } from './off.ts';
import type { OffProduct } from './off.ts';
import { readOnlyDb } from './importer.ts';
import type { ImportDb, LogEntry, RecordFailure, StepResult } from './importer.ts';
import { classifyRecordError, clampMaxAttempts } from './retry.ts';
import { CLASSIFIER_VERSION } from './classify.ts';

export interface OffPort { search(country: string, page: number, pageSize: number, categoryTag?: string): Promise<OffProduct[]> }

export interface OffRequest {
  country?: string;      // etiqueta en inglés: "chile", "spain", "mexico"…
  categoryTag?: string;
  pageSize?: number;     // ≤ 100
  maxPages?: number;
  maxItems?: number;     // tope total para no llenar la base
  restart?: boolean;
  dryRun?: boolean;
  maxRecordAttempts?: number;    // reintentos por producto antes de la cuarentena (1–10, por defecto 3)
  minRequestIntervalMs?: number; // por defecto respeta el límite de búsqueda de OFF
}

export function makeOffPort(fetchFn: (u: string, i?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i)): OffPort {
  return {
    async search(country, page, pageSize, categoryTag) {
      const u = new URL('https://world.openfoodfacts.org/api/v2/search');
      u.searchParams.set('countries_tags_en', country);
      if (categoryTag) u.searchParams.set('categories_tags', categoryTag);
      u.searchParams.set('fields', OFF_FIELDS);
      u.searchParams.set('sort_by', 'unique_scans_n');
      u.searchParams.set('page', String(page));
      u.searchParams.set('page_size', String(pageSize));
      const res = await fetchFn(u.toString(), { headers: { 'User-Agent': 'NutremioCatalogImporter/1.0 (https://nutremio.app)' } });
      if (res.status === 429) throw Object.assign(new Error('Open Food Facts: límite de solicitudes'), { rateLimited: true });
      if (!res.ok) throw new Error(`Open Food Facts respondió ${res.status}`);
      const data = await res.json();
      return Array.isArray(data?.products) ? data.products : [];
    },
  };
}

export async function runOffStep(deps: { off: OffPort; db: ImportDb }, req: OffRequest): Promise<StepResult> {
  const db: ImportDb = req.dryRun ? readOnlyDb(deps.db) : deps.db;
  const maxAttempts = clampMaxAttempts(req.maxRecordAttempts);
  const country = (req.country ?? 'chile').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 30) || 'chile';
  const categoryTag = req.categoryTag?.trim() || undefined;
  const jobKey = `off:${country}:${categoryTag ?? 'all'}`;
  const pageSize = Math.min(Math.max(Number(req.pageSize) || 50, 1), 100);
  const maxPages = Math.min(Math.max(Number(req.maxPages) || 2, 1), 10);
  const maxItems = Math.min(Math.max(Number(req.maxItems) || 2000, 1), 20000);
  const result: StepResult = { status: 'running', dataset: jobKey, nextPage: null, stats: {}, requests: 0 };

  let leaseHeld = false;
  if (!req.dryRun) {
    if (!(await db.acquireLease(jobKey, 'open_food_facts', 150))) return { ...result, status: 'busy' };
    leaseHeld = true;
  }
  const releaseLease = async () => {
    if (!leaseHeld) return;
    leaseHeld = false;
    try { await db.saveJob(jobKey, { lease_until: null }); }
    catch (e) { console.error('No se pudo liberar la lease (caducará sola):', e instanceof Error ? e.message : String(e)); }
  };
  // Toda salida (completed anticipado, excepción, éxito) libera la lease.
  const runBody = async (): Promise<StepResult> => {
  const job = await db.getJob(jobKey);
  if (job?.status === 'completed' && !req.restart) return { ...result, status: 'completed', stats: job.stats };
  let page = req.restart ? 1 : (job?.cursor?.page ?? 1);
  const stats: Record<string, number> = req.restart ? {} : { ...(job?.stats ?? {}) };
  const add = (k: string, v: number) => { stats[k] = (stats[k] ?? 0) + v; };
  let lastRequestAt = job?.cursor?.lastRequestAt;

  const finish = async (status: StepResult['status'], error?: string, retry?: number) => {
    Object.assign(result, { status, stats, nextPage: status === 'completed' ? null : page, error, retryAfterSeconds: retry });
    if (!req.dryRun) {
      await db.saveJob(jobKey, {
        status: status === 'running' ? 'paused' : status,
        cursor: { page, lastRequestAt },
        stats,
        last_error: error ?? null, lease_until: null,
        finished_at: status === 'completed' ? new Date().toISOString() : null,
      });
      leaseHeld = false;
    }
    return result;
  };

  try {
    const minRequestIntervalMs = Math.min(Math.max(Number(req.minRequestIntervalMs ?? 6100), 0), 60000);
    for (let i = 0; i < maxPages; i++) {
      if ((stats.listed ?? 0) >= maxItems) return await finish('completed');
      if (lastRequestAt !== undefined && minRequestIntervalMs > 0) {
        const waitMs = minRequestIntervalMs - (Date.now() - lastRequestAt);
        if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      lastRequestAt = Date.now();
      const products = await deps.off.search(country, page, pageSize, categoryTag);
      if (products.length === 0) return await finish('completed');
      add('listed', products.length);
      const rows: Record<string, unknown>[] = [];
      const logs: LogEntry[] = [];
      const failures: RecordFailure[] = [];
      const sourceIds = products.map((p) => String(p.code ?? '')).filter(Boolean);
      const existing = await db.existingStatuses('open_food_facts', sourceIds);
      add('already_present', Object.keys(existing).length);
      for (const p of products) {
        const sid = String(p.code ?? '');
        if (sid && sid in existing) continue;
        const out = mapOffProduct(p);
        if (out.kind === 'rejected') {
          add('rejected', 1);
          if (sid) logs.push({ source_dataset: 'open_food_facts', source_id: sid, original_name: p.product_name ?? null, outcome: 'rejected', reason: out.reason, unknown_terms: [], job_key: jobKey });
        } else {
          rows.push(out.row);
          if (out.status === 'pending_review') {
            add('pending_candidates', 1);
            logs.push({ source_dataset: 'open_food_facts', source_id: sid, original_name: p.product_name ?? null, outcome: 'pending_review', reason: out.reason ?? 'pendiente', unknown_terms: [], job_key: jobKey });
          } else add('approved_candidates', 1);
        }
      }
      if (!req.dryRun) {
        if (rows.length) {
          const r = await db.upsertFoods(rows);
          add('inserted_approved', r.inserted_approved); add('inserted_pending', r.inserted_pending);
          add('inserted_duplicate', r.inserted_duplicate); add('filled', r.filled); add('unchanged', r.unchanged);
          add('errors', r.errors.length);
          for (const e of r.errors) {
            failures.push({
              source_dataset: 'open_food_facts', source_id: String(e.source_id), original_name: null,
              reason: e.error.slice(0, 300), error_kind: classifyRecordError(e.error), job_key: jobKey,
              classifier_version: CLASSIFIER_VERSION,
            });
          }
        }
        if (logs.length) await db.logEntries(logs);
        // Fallo por producto: contador persistente; al límite → cuarentena con traza (nunca se
        // descarta en silencio). Solo avanza la página si todo fallo quedó aislado en cuarentena.
        if (failures.length) {
          const outcomes = await db.recordFailures(failures, maxAttempts);
          const quarantined = outcomes.filter((o) => o.outcome === 'quarantined').length;
          add('quarantined', quarantined);
          if (quarantined < failures.length) {
            return await finish('running', `${failures.length - quarantined} producto(s) requieren reintento; el cursor no avanzó.`);
          }
        }
      }
      page++;
      if (products.length < pageSize) return await finish('completed');
    }
    return await finish('running');
  } catch (e: any) {
    if (e?.rateLimited) return await finish('rate_limited', e.message, 120);
    return await finish('failed', e instanceof Error ? e.message : String(e));
  }
  };

  try {
    return await runBody();
  } finally {
    await releaseLease();
  }
}
