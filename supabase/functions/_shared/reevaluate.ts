// Reevaluación de alimentos RECHAZADOS (sin fila en `foods`, solo en food_import_log).
//
// Qué conserva realmente food_import_log de un rechazo: source_dataset,
// source_id (= fdcId), original_name (descripción USDA), reason (y, en los
// rechazos por categoría, la categoría dentro del motivo «categoria_excluida:X»),
// y desde la migración 202612170003 también classifier_version y source_category.
// NO conserva nutrientes ni porciones: reconstruir el alimento exige volver a pedir
// el detalle a USDA. Por eso el proceso tiene dos fases:
//
//   Fase A (sin USDA): reclasifica descripción+categoría con el clasificador actual.
//     still_rejected → se anota y no se vuelve a evaluar con esta versión.
//     eligible       → se anota; sigue como 'rejected' (nada cambia en foods).
//   Fase B (`fetchDetails`, con USDA y límite de llamadas): para los elegibles pide
//     el detalle, aplica mapUsdaFood (calidad nutricional incluida) y los sube con
//     import_upsert_foods, que aplica identidad/duplicados y no sobrescribe datos.
//
// El historial de cada rechazo se conserva en food_import_history (append-only).

import { CLASSIFIER_VERSION, classifyUsda } from './classify.ts';
import { DATASETS, mapUsdaFood } from './mapper.ts';
import type { UsdaFoodDetail } from './mapper.ts';
import { readOnlyDb } from './importer.ts';
import type { ImportDb, ReevaluationMark, RejectedRow } from './importer.ts';
import { RateLimitError } from './usda_client.ts';
import { classifyRecordError } from './retry.ts';

export interface ReevaluateRequest {
  dataset: 'foundation' | 'sr_legacy' | 'fndds';
  reasonPrefix?: string;
  limit?: number;
  afterId?: string | null;
  dryRun?: boolean;
  /** true: fase B (pide detalles a USDA y promueve). false: fase A. */
  fetchDetails?: boolean;
  /** Intentos máximos por registro en la fase B (1-10, por defecto 3). */
  maxAttempts?: number;
  minRequestIntervalMs?: number;
}

export interface ReevaluateResult {
  dryRun: boolean;
  phase: 'A' | 'B';
  classifierVersion: string;
  status: 'running' | 'completed' | 'rate_limited';
  examined: number;
  stillRejected: number;
  eligible: number;
  /** Solo fase B y ejecución real: lo que realmente quedó en la base. */
  promotedApproved: number;
  promotedPending: number;
  promotedDuplicate: number;
  errors: number;
  /** Solo dryRun: qué pasaría (nunca se informa como real). */
  projectedEligible: number;
  sampleEligible: string[];
  lastId: string | null;
  done: boolean;
  retryAfterSeconds?: number;
  requests: number;
}

const categoryFromRow = (r: RejectedRow): string | undefined => {
  if (r.source_category) return r.source_category;
  const m = /^categoria_excluida:(.+)$/.exec(r.reason ?? '');
  return m ? m[1] : undefined;
};

const chunk = <T>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

export async function runReevaluateRejected(
  deps: { db: ImportDb; usda?: { getFoods(ids: number[]): Promise<any[]>; requests?: number }; now?: () => number; sleep?: (ms: number) => Promise<void> },
  req: ReevaluateRequest,
): Promise<ReevaluateResult> {
  const ds = DATASETS[req.dataset];
  if (!ds) throw new Error(`dataset no admitido: ${req.dataset}`);
  const dryRun = req.dryRun === true;
  const phaseB = req.fetchDetails === true;
  if (phaseB && !deps.usda) throw new Error('La fase B requiere un cliente USDA.');
  const db: ImportDb = dryRun ? readOnlyDb(deps.db) : deps.db;
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const limit = Math.min(Math.max(Number(req.limit) || 100, 1), phaseB ? 100 : 500);
  const maxAttempts = Math.min(Math.max(Math.trunc(Number(req.maxAttempts)) || 3, 1), 10);
  const interval = Math.min(Math.max(Number(req.minRequestIntervalMs ?? 3700), 0), 60000);

  const rows = await db.listRejected(ds.dataset, {
    reasonPrefix: req.reasonPrefix, notReevaluatedWith: CLASSIFIER_VERSION, onlyEligible: phaseB, maxAttempts,
  }, req.afterId ?? null, limit);

  const res: ReevaluateResult = {
    dryRun, phase: phaseB ? 'B' : 'A', classifierVersion: CLASSIFIER_VERSION, status: 'running',
    examined: rows.length, stillRejected: 0, eligible: 0, promotedApproved: 0, promotedPending: 0,
    promotedDuplicate: 0, errors: 0, projectedEligible: 0, sampleEligible: [],
    lastId: rows.length ? String(rows[rows.length - 1].source_id) : null,
    done: rows.length < limit, requests: 0,
  };

  // Clasificación con el clasificador actual (sin USDA).
  const eligibleRows: RejectedRow[] = [];
  const marks: ReevaluationMark[] = [];
  for (const row of rows) {
    const cls = classifyUsda({ description: row.original_name ?? '', sourceCategory: categoryFromRow(row) });
    if (cls.status === 'rejected') {
      res.stillRejected++;
      marks.push({ source_dataset: ds.dataset, source_id: row.source_id, classifier_version: CLASSIFIER_VERSION, result: 'still_rejected', detail: { reason: cls.reason } });
    } else {
      res.eligible++;
      eligibleRows.push(row);
      if (res.sampleEligible.length < 20) res.sampleEligible.push(`${row.source_id}: ${row.original_name}`);
      if (!phaseB) marks.push({ source_dataset: ds.dataset, source_id: row.source_id, classifier_version: CLASSIFIER_VERSION, result: 'eligible', detail: { new_status: cls.status } });
    }
  }
  if (dryRun) {
    res.projectedEligible = res.eligible;
    res.eligible = 0; // en simulación nada queda marcado como elegible
    return res;
  }
  // En la fase B las «still_rejected» también se anotan (ya no cumplen el criterio de elegibles).
  await db.markReevaluated(marks);
  if (!phaseB || eligibleRows.length === 0) return res;

  // ---------------- Fase B ----------------
  let lastRequestAt: number | undefined;
  try {
    for (const group of chunk(eligibleRows, 20)) {
      if (lastRequestAt !== undefined && interval > 0) {
        const wait = interval - (now() - lastRequestAt);
        if (wait > 0) await sleep(wait);
      }
      lastRequestAt = now();
      const details: UsdaFoodDetail[] = await deps.usda!.getFoods(group.map((r) => Number(r.source_id)));
      const byId = new Map(details.map((d) => [String(d.fdcId), d]));
      const toUpsert: Record<string, unknown>[] = [];
      const finalMarks: ReevaluationMark[] = [];
      const wasApproved = new Set<string>();

      for (const r of group) {
        const d = byId.get(r.source_id);
        if (!d) {
          res.errors++;
          finalMarks.push({ source_dataset: ds.dataset, source_id: r.source_id, classifier_version: CLASSIFIER_VERSION, result: 'error_transient', detail: { error: 'detalle_no_devuelto' } });
          continue;
        }
        d.description ??= r.original_name ?? '';
        d.foodCategory ??= categoryFromRow(r);
        const out = mapUsdaFood(d, req.dataset);
        if (out.kind === 'rejected') {
          res.stillRejected++; res.eligible--;
          finalMarks.push({ source_dataset: ds.dataset, source_id: r.source_id, classifier_version: CLASSIFIER_VERSION, result: 'still_rejected', detail: { reason: out.reason } });
        } else {
          toUpsert.push(out.row);
          if (out.status === 'approved') wasApproved.add(r.source_id);
        }
      }

      if (toUpsert.length) {
        // Instantánea del rechazo ANTES de que el upsert escriba en el log.
        await db.markReevaluated(toUpsert.map((row) => ({
          source_dataset: ds.dataset, source_id: String(row.source_id), classifier_version: CLASSIFIER_VERSION, result: 'promotion_attempt' as const,
        })));
        const r = await db.upsertFoods(toUpsert);
        const errored = new Map(r.errors.map((e) => [String(e.source_id), e.error]));
        const pend = new Set((r.pending_source_ids ?? []).map(String));
        const dup = new Set((r.duplicate_source_ids ?? []).map(String));
        const okApproved: string[] = [];
        for (const row of toUpsert) {
          const id = String(row.source_id);
          if (errored.has(id)) {
            res.errors++;
            const kind = classifyRecordError(errored.get(id)!);
            finalMarks.push({ source_dataset: ds.dataset, source_id: id, classifier_version: CLASSIFIER_VERSION, result: kind === 'permanent' ? 'error_permanent' : 'error_transient', detail: { error: errored.get(id) } });
          } else if (dup.has(id)) {
            res.promotedDuplicate++;
            finalMarks.push({ source_dataset: ds.dataset, source_id: id, classifier_version: CLASSIFIER_VERSION, result: 'promoted_duplicate' });
          } else if (pend.has(id) || !wasApproved.has(id)) {
            res.promotedPending++;
            finalMarks.push({ source_dataset: ds.dataset, source_id: id, classifier_version: CLASSIFIER_VERSION, result: 'promoted_pending' });
          } else {
            res.promotedApproved++; okApproved.push(id);
            finalMarks.push({ source_dataset: ds.dataset, source_id: id, classifier_version: CLASSIFIER_VERSION, result: 'promoted_approved' });
          }
        }
        // El alimento aprobado ya vive en foods: el rechazo queda en el historial, no en el log vivo.
        if (okApproved.length) await db.clearLog(ds.dataset, okApproved);
      }
      await db.markReevaluated(finalMarks);
    }
    res.eligible = Math.max(0, res.eligible);
  } catch (e) {
    if (e instanceof RateLimitError) {
      res.status = 'rate_limited'; res.retryAfterSeconds = e.retryAfterSeconds;
    } else throw e;
  }
  res.requests = deps.usda?.requests ?? 0;
  if (res.status === 'running' && res.done) res.status = 'completed';
  return res;
}
