import test from 'node:test';
import assert from 'node:assert/strict';
import { runUsdaStep } from '../_shared/importer.ts';
import type { ImportDb, JobState, LogEntry } from '../_shared/importer.ts';
import { classifyRecordError, clampMaxAttempts } from '../_shared/retry.ts';

const nut = (id: number, number: string, unitName: string, amount: number) => ({ nutrient: { id, number, name: 'x', unitName }, amount });
const detail = (fdcId: number, description: string) => ({
  fdcId, description, dataType: 'SR Legacy', foodCategory: { description: 'Fruits and Fruit Juices' },
  foodNutrients: [nut(1008, '208', 'kcal', 52), nut(1003, '203', 'g', 0.3), nut(1005, '205', 'g', 14), nut(1004, '204', 'g', 0.2)],
});
const CATALOG = [detail(1, 'Apples, raw, with skin'), detail(2, 'Bananas, raw'), detail(3, 'Oranges, raw, all commercial varieties'), detail(4, 'Pears, raw')];

/** Base con contador de fallos persistente (como import_log_record_failures). */
class RetryDb implements ImportDb {
  jobs = new Map<string, JobState>(); foods = new Map<string, Record<string, any>>();
  log = new Map<string, any>(); attempts = new Map<string, number>(); history: any[] = [];
  /** fdcId → función que decide si ese intento falla (devuelve mensaje) o no (null) */
  failing = new Map<string, (attempt: number) => string | null>();
  upsertAttempts = new Map<string, number>();
  async acquireLease() { return true; }
  async getJob(k: string) { return this.jobs.get(k) ?? null; }
  async saveJob(k: string, patch: any) { this.jobs.set(k, { ...(this.jobs.get(k) ?? { status: 'pending', cursor: {}, stats: {} }), ...patch }); }
  async existingStatuses(_d: string, ids: string[]) {
    const out: Record<string, string> = {};
    for (const id of ids) {
      const f = this.foods.get(id); if (f) { out[id] = f.review_status; continue; }
      const l = this.log.get(id); if (l && (l.outcome === 'rejected' || l.outcome === 'quarantined')) out[id] = l.outcome;
    }
    return out;
  }
  async upsertFoods(rows: Record<string, unknown>[]) {
    const r = { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 0, unchanged: 0, pending_source_ids: [] as string[], duplicate_source_ids: [] as string[], errors: [] as any[] };
    for (const row of rows as any[]) {
      const id = String(row.source_id);
      const n = (this.upsertAttempts.get(id) ?? 0) + 1; this.upsertAttempts.set(id, n);
      const msg = this.failing.get(id)?.(n) ?? null;
      if (msg) { r.errors.push({ source_id: id, error: msg }); continue; }
      this.foods.set(id, row); if (row.review_status === 'approved') r.inserted_approved++; else r.inserted_pending++;
    }
    return r;
  }
  async logEntries(e: LogEntry[]) { for (const x of e) this.log.set(x.source_id, x); }
  async listRejected() { return []; }
  async markReevaluated() { return; }
  async recordFailures(fs: any[], max: number) {
    return fs.map((f) => {
      const prev = this.log.get(f.source_id);
      const n = prev && (prev.outcome === 'error' || prev.outcome === 'quarantined') ? (this.attempts.get(f.source_id) ?? 0) + 1 : 1;
      this.attempts.set(f.source_id, n);
      const outcome = f.error_kind === 'permanent' || n >= max ? 'quarantined' : 'error';
      this.log.set(f.source_id, { ...f, outcome, attempts: n });
      if (outcome === 'quarantined') this.history.push({ event: 'quarantined', source_id: f.source_id });
      return { source_id: f.source_id, attempts: n, outcome } as any;
    });
  }
  async clearLog(_d: string, ids: string[]) { ids.forEach((i) => this.log.delete(i)); }
  async listPending() { return []; }
  async updatePendingDiagnostics() {}
}

function usda(catalog = CATALOG, opts: { missing?: Set<number> } = {}) {
  return {
    requests: 0,
    async listFoods(_t: string, page: number, size: number) { this.requests++; return catalog.slice((page - 1) * size, page * size).map((d) => ({ fdcId: d.fdcId, description: d.description, foodCategory: 'Fruits and Fruit Juices' })); },
    async getFoods(ids: number[]) { this.requests++; return catalog.filter((d) => ids.includes(d.fdcId) && !opts.missing?.has(d.fdcId)); },
  };
}
const step = (db: ImportDb, u = usda(), extra: Record<string, unknown> = {}) =>
  runUsdaStep({ usda: u, db }, { dataset: 'sr_legacy', pageSize: 10, maxPages: 1, minRequestIntervalMs: 0, ...extra });

test('clasificación de errores: transitorio vs permanente', () => {
  assert.equal(classifyRecordError('deadlock detected'), 'transient');
  assert.equal(classifyRecordError('canceling statement due to statement timeout'), 'transient');
  assert.equal(classifyRecordError('detalle_no_devuelto'), 'transient');
  assert.equal(classifyRecordError('new row for relation "foods" violates check constraint "x"'), 'permanent');
  assert.equal(classifyRecordError('null value in column "source" violates not-null constraint'), 'permanent');
  assert.equal(classifyRecordError('invalid input syntax for type numeric'), 'permanent');
  assert.equal(classifyRecordError('algo raro'), 'transient');
  assert.equal(clampMaxAttempts(undefined), 3); assert.equal(clampMaxAttempts(0), 3);
  assert.equal(clampMaxAttempts(99), 10); assert.equal(clampMaxAttempts(5), 5);
});

test('error transitorio que se recupera: la página no avanza y luego se completa sin pérdidas', async () => {
  const db = new RetryDb();
  db.failing.set('2', (n) => (n === 1 ? 'deadlock detected' : null));
  const a = await step(db);
  assert.equal(a.status, 'running'); assert.equal(a.nextPage, 1, 'no avanza con un fallo transitorio pendiente');
  assert.equal(db.log.get('2').outcome, 'error');
  assert.equal(db.foods.size, 3);
  const b = await step(db);
  assert.equal(b.status, 'completed');
  assert.equal(db.foods.size, 4, 'el registro se recuperó');
  assert.equal(db.log.has('2'), false, 'el error resuelto se limpia del log');
});

test('error permanente: va a cuarentena de inmediato, el cursor avanza y el resto se importa', async () => {
  const db = new RetryDb();
  db.failing.set('3', () => 'new row for relation "foods" violates check constraint "foods_x_check"');
  const a = await step(db);
  assert.equal(a.status, 'completed');
  assert.equal(db.foods.size, 3);
  assert.equal(db.log.get('3').outcome, 'quarantined');
  assert.match(db.log.get('3').reason, /check constraint/);
  assert.equal(a.stats.quarantined, 1);
  assert.equal(db.history.length, 1, 'queda historial de la cuarentena');
});

test('error desconocido repetido: alcanza el límite de reintentos y se aísla', async () => {
  const db = new RetryDb();
  db.failing.set('1', () => 'algo raro e indeterminado');
  const r1 = await step(db); assert.equal(r1.nextPage, 1); assert.equal(db.log.get('1').outcome, 'error');
  const r2 = await step(db); assert.equal(r2.nextPage, 1); assert.equal(db.log.get('1').outcome, 'error');
  const r3 = await step(db);
  assert.equal(r3.status, 'completed', 'al 3.er intento se aísla y el cursor avanza');
  assert.equal(db.log.get('1').outcome, 'quarantined');
  assert.equal(db.attempts.get('1'), 3);
});

test('límite configurable (maxRecordAttempts)', async () => {
  const db = new RetryDb();
  db.failing.set('1', () => 'algo raro');
  await step(db, usda(), { maxRecordAttempts: 2 });
  const r = await step(db, usda(), { maxRecordAttempts: 2 });
  assert.equal(r.status, 'completed');
  assert.equal(db.log.get('1').outcome, 'quarantined');
});

test('detalle que USDA no devuelve: se reintenta y luego se aísla, sin perder el resto', async () => {
  const db = new RetryDb();
  const u = usda(CATALOG, { missing: new Set([4]) });
  await step(db, u); await step(db, u);
  const r = await step(db, u);
  assert.equal(r.status, 'completed');
  assert.equal(db.log.get('4').outcome, 'quarantined');
  assert.equal(db.log.get('4').reason, 'detalle_no_devuelto');
  assert.equal(db.foods.size, 3);
});

test('reinicio tras un fallo: conserva el contador y no vuelve a pedir los aislados', async () => {
  const db = new RetryDb();
  db.failing.set('2', () => 'violates check constraint');
  await step(db);
  const requestsBefore = 0;
  const u = usda();
  const again = await step(db, u, { restart: true });
  assert.equal(again.status, 'completed');
  assert.equal(u.requests, 1, 'solo el listado: todos los ids ya están presentes o aislados');
  assert.equal(db.log.get('2').outcome, 'quarantined');
  assert.equal(requestsBefore, 0);
});

test('trazabilidad total: cada alimento termina en foods o en el log con motivo', async () => {
  const db = new RetryDb();
  db.failing.set('2', () => 'violates not-null constraint');
  db.failing.set('3', () => 'algo raro');
  for (let i = 0; i < 4; i++) await step(db);
  for (const d of CATALOG) {
    const id = String(d.fdcId);
    const inFoods = db.foods.has(id); const entry = db.log.get(id);
    assert.ok(inFoods || (entry && entry.outcome && entry.reason), `fdcId ${id} se perdió sin traza`);
  }
  assert.equal(db.log.get('2').outcome, 'quarantined');
  assert.equal(db.log.get('3').outcome, 'quarantined');
});

test('dryRun con fallos no cuenta intentos ni escribe en el log', async () => {
  const db = new RetryDb();
  db.failing.set('2', () => 'deadlock');
  const r = await step(db, usda(CATALOG, { missing: new Set([2]) }), { dryRun: true });
  assert.equal(db.attempts.size, 0); assert.equal(db.log.size, 0); assert.equal(db.foods.size, 0);
  assert.equal(r.nextPage, 1);
});
