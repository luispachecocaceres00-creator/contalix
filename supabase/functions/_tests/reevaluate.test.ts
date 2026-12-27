import test from 'node:test';
import assert from 'node:assert/strict';
import { runReevaluateRejected } from '../_shared/reevaluate.ts';
import { CLASSIFIER_VERSION } from '../_shared/classify.ts';
import { RateLimitError } from '../_shared/usda_client.ts';
import type { ImportDb, RejectedFilter, ReevaluationMark } from '../_shared/importer.ts';

const nut = (id: number, number: string, unitName: string, amount: number) => ({ nutrient: { id, number, name: 'x', unitName }, amount });
const detailOf = (fdcId: number, description: string, category: string) => ({
  fdcId, description, dataType: 'SR Legacy', foodCategory: { description: category },
  foodNutrients: [nut(1008, '208', 'kcal', 400), nut(1003, '203', 'g', 6), nut(1005, '205', 'g', 70), nut(1004, '204', 'g', 10)],
});

interface LogRow { source_id: string; original_name: string; reason: string; source_category: string | null; classifier_version: string | null;
  outcome: string; reevaluation_version?: string | null; reevaluation_result?: string | null; reevaluation_attempts: number }

class ReevalDb implements ImportDb {
  log = new Map<string, LogRow>(); foods = new Map<string, any>(); history: any[] = []; writes: string[] = [];
  upsertDup = new Set<string>(); upsertErr = new Map<string, string>();
  async acquireLease() { return true; } async getJob() { return null; } async saveJob() { this.writes.push('saveJob'); }
  async existingStatuses() { return {}; } async logEntries() { this.writes.push('logEntries'); }
  async recordFailures() { return []; } async listPending() { return []; } async updatePendingDiagnostics() {}
  async clearLog(_d: string, ids: string[]) { this.writes.push('clearLog'); ids.forEach((i) => this.log.delete(i)); }
  async listRejected(_d: string, f: RejectedFilter, afterId: string | null, limit: number) {
    return [...this.log.values()].filter((r) => r.outcome === 'rejected' && r.reevaluation_attempts < f.maxAttempts
      && (f.onlyEligible ? ['eligible', 'promotion_attempt', 'error_transient'].includes(r.reevaluation_result ?? '') : r.reevaluation_version !== f.notReevaluatedWith)
      && (!f.reasonPrefix || r.reason.startsWith(f.reasonPrefix)) && (!afterId || r.source_id > afterId))
      .sort((a, b) => (a.source_id < b.source_id ? -1 : 1)).slice(0, limit);
  }
  async markReevaluated(marks: ReevaluationMark[]) {
    this.writes.push('markReevaluated');
    for (const m of marks) {
      const l = this.log.get(m.source_id); if (!l) continue;
      this.history.push({ source_id: m.source_id, previous_outcome: l.outcome, previous_reason: l.reason, result: m.result });
      if (l.outcome === 'rejected') {
        l.reevaluation_version = m.classifier_version; l.reevaluation_result = m.result;
        if (m.result.startsWith('error')) l.reevaluation_attempts++;
      }
    }
  }
  async upsertFoods(rows: Record<string, unknown>[]) {
    this.writes.push('upsertFoods');
    const r = { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 0, unchanged: 0, pending_source_ids: [] as string[], duplicate_source_ids: [] as string[], errors: [] as any[] };
    for (const row of rows as any[]) {
      const id = String(row.source_id);
      if (this.upsertErr.has(id)) { r.errors.push({ source_id: id, error: this.upsertErr.get(id) }); continue; }
      if (this.upsertDup.has(id)) { r.inserted_duplicate++; r.duplicate_source_ids.push(id); this.log.set(id, { ...this.log.get(id)!, outcome: 'duplicate' }); continue; }
      this.foods.set(id, row);
      if (row.review_status === 'approved') r.inserted_approved++; else { r.inserted_pending++; r.pending_source_ids.push(id); this.log.set(id, { ...this.log.get(id)!, outcome: 'pending_review' }); }
    }
    return r;
  }
}
const rej = (id: string, name: string, reason: string, cat: string | null = null, version: string | null = 'glossary_v38'): LogRow =>
  ({ source_id: id, original_name: name, reason, source_category: cat, classifier_version: version, outcome: 'rejected', reevaluation_attempts: 0 });

function seed(db: ReevalDb) {
  // eligible hoy (falso positivo de plato corregido en v39)
  db.log.set('101', rej('101', 'Taco shells, baked', 'receta_o_plato_preparado', 'Baked Products'));
  db.log.set('102', rej('102', 'Crackers, saltines (includes oyster, soda, soup)', 'receta_o_plato_preparado', 'Baked Products'));
  // sigue rechazado: plato real
  db.log.set('103', rej('103', 'Soup, miso', 'receta_o_plato_preparado', 'Legumes and Legume Products'));
  // sigue rechazado: decisión de producto pendiente (categoría derivada del motivo; versión antigua sin source_category)
  db.log.set('104', rej('104', 'Honey', 'categoria_excluida:Sweets', null, null));
}
const usdaFor = (db: ReevalDb, opts: { rateLimitAtCall?: number } = {}) => {
  let calls = 0;
  const all: Record<number, any> = {
    101: detailOf(101, 'Taco shells, baked', 'Baked Products'), 102: detailOf(102, 'Crackers, saltines (includes oyster, soda, soup)', 'Baked Products'),
  };
  return { requests: 0, async getFoods(ids: number[]) { this.requests++; calls++; if (opts.rateLimitAtCall === calls) throw new RateLimitError(1800); return ids.map((i) => all[i]).filter(Boolean); } };
};
const run = (db: ReevalDb, extra: Record<string, unknown> = {}, usda?: any) =>
  runReevaluateRejected({ db, usda, sleep: async () => {} }, { dataset: 'sr_legacy', minRequestIntervalMs: 0, ...extra } as any);

test('dryRun: no escribe nada; informa elegibles como proyección', async () => {
  const db = new ReevalDb(); seed(db);
  const r = await run(db, { dryRun: true });
  assert.deepEqual(db.writes, []); assert.equal(db.history.length, 0);
  assert.equal(r.dryRun, true); assert.equal(r.examined, 4);
  assert.equal(r.projectedEligible, 2); assert.equal(r.eligible, 0, 'nada queda realmente elegible');
  assert.equal(r.stillRejected, 2);
  assert.equal(r.promotedApproved + r.promotedPending + r.promotedDuplicate, 0);
  assert.ok(r.sampleEligible.some((x) => x.includes('Taco shells')));
  for (const l of db.log.values()) assert.equal(l.reevaluation_version ?? null, null, 'el log no cambió');
});

test('dryRun fase B tampoco escribe ni llama a USDA para promover', async () => {
  const db = new ReevalDb(); seed(db); const u = usdaFor(db);
  const r = await run(db, { dryRun: true, fetchDetails: true }, u);
  assert.deepEqual(db.writes, []); assert.equal(u.requests, 0); assert.equal(db.foods.size, 0);
  assert.equal(r.phase, 'B');
});

test('fase A: anota versión y resultado, conserva el rechazo y el historial; no vuelve a seleccionar', async () => {
  const db = new ReevalDb(); seed(db);
  const r = await run(db);
  assert.equal(r.eligible, 2); assert.equal(r.stillRejected, 2); assert.equal(db.foods.size, 0);
  for (const l of db.log.values()) { assert.equal(l.outcome, 'rejected'); assert.equal(l.reevaluation_version, CLASSIFIER_VERSION); }
  assert.equal(db.log.get('101')!.reevaluation_result, 'eligible');
  assert.equal(db.log.get('103')!.reevaluation_result, 'still_rejected');
  assert.ok(db.history.every((h) => h.previous_outcome === 'rejected' && h.previous_reason), 'el rechazo original queda en el historial');
  const again = await run(db);
  assert.equal(again.examined, 0); assert.equal(again.done, true);
});

test('rechazo por categoría sin source_category: se reconstruye desde el motivo y sigue excluido', async () => {
  const db = new ReevalDb(); db.log.set('104', rej('104', 'Honey', 'categoria_excluida:Sweets', null, null));
  const r = await run(db);
  assert.equal(r.stillRejected, 1); assert.equal(r.eligible, 0);
});

test('filtro por motivo', async () => {
  const db = new ReevalDb(); seed(db);
  const r = await run(db, { reasonPrefix: 'categoria_excluida:' });
  assert.equal(r.examined, 1);
});

test('fase B: promueve elegibles vía upsert, limpia el log vivo y conserva el historial', async () => {
  const db = new ReevalDb(); seed(db); await run(db);
  const u = usdaFor(db);
  const r = await run(db, { fetchDetails: true }, u);
  assert.equal(r.phase, 'B'); assert.equal(r.examined, 2);
  assert.equal(r.promotedApproved, 2, JSON.stringify(r));
  assert.equal(db.foods.size, 2); assert.equal(db.foods.get('101').review_status, 'approved');
  assert.equal(db.foods.get('101').source_dataset, 'usda_sr_legacy');
  assert.equal(db.log.has('101'), false); assert.equal(db.log.has('103'), true, 'los que siguen rechazados permanecen');
  assert.ok(db.history.filter((h) => h.source_id === '101').length >= 2, 'instantánea previa + resultado');
  assert.equal(db.history.find((h) => h.source_id === '101')!.previous_outcome, 'rejected');
  const again = await run(db, { fetchDetails: true }, usdaFor(db));
  assert.equal(again.examined, 0);
});

test('fase B: un duplicado detectado por la base no se aprueba ni se duplica', async () => {
  const db = new ReevalDb(); seed(db); await run(db); db.upsertDup.add('101');
  const r = await run(db, { fetchDetails: true }, usdaFor(db));
  assert.equal(r.promotedDuplicate, 1); assert.equal(r.promotedApproved, 1);
  assert.equal(db.foods.has('101'), false); assert.equal(db.log.get('101')!.outcome, 'duplicate', 'queda trazado');
});

test('fase B: error del upsert cuenta intento y se excluye al llegar al límite', async () => {
  const db = new ReevalDb(); seed(db); await run(db); db.upsertErr.set('102', 'deadlock detected');
  const u = usdaFor(db);
  for (let i = 0; i < 3; i++) await run(db, { fetchDetails: true, maxAttempts: 3 }, u);
  assert.equal(db.log.get('102')!.reevaluation_attempts, 3);
  const after = await run(db, { fetchDetails: true, maxAttempts: 3 }, u);
  assert.equal(after.examined, 0, 'agotados los intentos no se vuelve a pedir');
  assert.equal(db.log.get('102')!.outcome, 'rejected', 'el rechazo original se conserva');
});

test('fase B: límite de USDA a mitad → rate_limited sin perder registros ni repetir lo hecho', async () => {
  const db = new ReevalDb();
  for (let i = 0; i < 25; i++) db.log.set(String(300 + i), rej(String(300 + i), 'Taco shells, baked', 'receta_o_plato_preparado', 'Baked Products'));
  await run(db, { limit: 100 });
  const all: Record<number, any> = {}; for (let i = 0; i < 25; i++) all[300 + i] = detailOf(300 + i, 'Taco shells, baked', 'Baked Products');
  let calls = 0; const u = { requests: 0, async getFoods(ids: number[]) { this.requests++; if (++calls === 2) throw new RateLimitError(900); return ids.map((i) => all[i]); } };
  const r1 = await run(db, { fetchDetails: true }, u);
  assert.equal(r1.status, 'rate_limited'); assert.equal(r1.promotedApproved, 20); assert.equal(db.foods.size, 20);
  const r2 = await run(db, { fetchDetails: true }, { requests: 0, async getFoods(ids: number[]) { return ids.map((i) => all[i]); } });
  assert.equal(r2.examined, 5); assert.equal(db.foods.size, 25);
  assert.equal([...db.log.values()].filter((l) => l.outcome === 'rejected').length, 0, 'nada se perdió ni quedó a medias');
});

test('cursor y tamaño de lote en fase A', async () => {
  const db = new ReevalDb();
  for (let i = 0; i < 5; i++) db.log.set(`50${i}`, rej(`50${i}`, 'Soup, miso', 'receta_o_plato_preparado'));
  const a = await run(db, { limit: 2, dryRun: true });
  assert.equal(a.examined, 2); assert.equal(a.done, false); assert.equal(a.lastId, '501');
  const b = await run(db, { limit: 2, dryRun: true, afterId: a.lastId });
  assert.equal(b.examined, 2); assert.equal(b.lastId, '503');
  const c = await run(db, { limit: 2, dryRun: true, afterId: b.lastId });
  assert.equal(c.examined, 1); assert.equal(c.done, true);
});

test('detalle no devuelto por USDA: cuenta como error transitorio, el rechazo se conserva', async () => {
  const db = new ReevalDb(); seed(db); await run(db);
  const u = { requests: 0, async getFoods() { return []; } };
  const r = await run(db, { fetchDetails: true }, u);
  assert.equal(r.errors, 2); assert.equal(db.foods.size, 0);
  assert.equal(db.log.get('101')!.reevaluation_attempts, 1); assert.equal(db.log.get('101')!.outcome, 'rejected');
});


// Ronda 2: la reevaluación nunca aprueba alcohol ni «promueve» algo que el clasificador rechaza.
test('reevaluación: una bebida alcohólica rechazada sigue rechazada (fase A y B) y no se promueve', async () => {
  const db = new ReevalDb();
  db.log.set('201', rej('201', 'Alcoholic beverage, beer, regular, all', 'categoria_excluida:Alcoholic Beverages', 'Alcoholic Beverages'));
  db.log.set('202', rej('202', 'Beverages, carbonated, root beer', 'categoria_excluida:Alcoholic Beverages', 'Beverages'));
  const a = await run(db);
  assert.equal(a.eligible, 1, 'solo la root beer (no alcohólica) pasa a elegible');
  assert.equal(db.log.get('201')!.reevaluation_result, 'still_rejected');
  const u = { requests: 0, async getFoods(ids: number[]) { this.requests++; return ids.map((i) => detailOf(i, i === 201 ? 'Alcoholic beverage, beer, regular, all' : 'Beverages, carbonated, root beer', i === 201 ? 'Alcoholic Beverages' : 'Beverages')); } };
  db.log.get('201')!.reevaluation_result = 'eligible'; // forzado: incluso así no debe promoverse
  await run(db, { fetchDetails: true }, u);
  assert.ok(![...db.foods.values()].some((f: any) => String(f.original_name).startsWith('Alcoholic')), 'el alcohol no entró al catálogo');
});
