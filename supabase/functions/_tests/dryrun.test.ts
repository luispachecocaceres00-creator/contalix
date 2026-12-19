import test from 'node:test';
import assert from 'node:assert/strict';
import { readOnlyDb, runReclassify, runReclassifyAll, runUsdaStep } from '../_shared/importer.ts';
import type { ImportDb, ReclassifyResult } from '../_shared/importer.ts';

/** Base que registra cada escritura. En dryRun la lista debe quedar vacía. */
function recordingDb(pending: Record<string, any>[], opts: { failList?: boolean } = {}) {
  const writes: string[] = [];
  const db: ImportDb = {
    async acquireLease() { writes.push('acquireLease'); return true; },
    async getJob() { return null; },
    async saveJob() { writes.push('saveJob'); },
    async existingStatuses() { return {}; },
    async upsertFoods(rows) {
      writes.push(`upsertFoods:${rows.length}`);
      return { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: rows.length, unchanged: 0, pending_source_ids: [], duplicate_source_ids: [], errors: [] };
    },
    async logEntries() { writes.push('logEntries'); },
    async listRejected() { writes.push('listRejected'); return []; },
    async markReevaluated() { writes.push('markReevaluated'); },
    async recordFailures() { writes.push('recordFailures'); return []; },
    async clearLog() { writes.push('clearLog'); },
    async updatePendingDiagnostics() { writes.push('updatePendingDiagnostics'); },
    async listPending(_d, afterId, limit) {
      if (opts.failList) throw new Error('fallo simulado de lectura');
      const rest = afterId ? pending.filter((r) => r.id > afterId) : pending;
      return rest.slice(0, limit);
    },
  };
  return { db, writes };
}

const chicken = (n: number) => ({
  id: `usda-${100 + n}`, canonical_key: `usda-fdc-${100 + n}`, source_id: String(100 + n), source_dataset: 'usda_sr_legacy',
  source: 'USDA', fdc_id: 100 + n, original_name: 'Chicken, breast, meat only, cooked, roasted', category: 'aves',
  review_status: 'pending_review', calories: 165, protein: 31, carbohydrates: 0, fat: 3.6, micronutrients: {},
});
const stuck = (n: number) => ({ ...chicken(n), id: `usda-${200 + n}`, source_id: String(200 + n), original_name: 'Frobnicator, raw', category: 'otros', source_category: 'Legumes and Legume Products' });

test('dryRun: reclassify no escribe y separa proyectado de real', async () => {
  const { db, writes } = recordingDb([chicken(1), chicken(2), stuck(1)]);
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.deepEqual(writes, []);
  assert.equal(r.dryRun, true);
  assert.equal(r.promoted, 0, 'en simulación no hay promociones reales');
  assert.equal(r.projectedPromotions, 2);
  assert.equal(r.stillPending, 1);
});

test('ejecución real: promoted refleja lo que devolvió la base y projectedPromotions es 0', async () => {
  const { db, writes } = recordingDb([chicken(1), chicken(2)]);
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy' });
  assert.equal(r.dryRun, false);
  assert.equal(r.promoted, 2);
  assert.equal(r.projectedPromotions, 0);
  assert.ok(writes.includes('upsertFoods:2'));
});

test('ejecución real: si la base rechaza una promoción (duplicado), promoted no la cuenta', async () => {
  const { db } = recordingDb([chicken(1), chicken(2)]);
  db.upsertFoods = async (rows) => ({
    inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 1, unchanged: 0,
    pending_source_ids: [], duplicate_source_ids: [String(rows[1].source_id)], errors: [],
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy' });
  assert.equal(r.promoted, 1);
});

test('dryRun: error de lectura durante la simulación se propaga sin escrituras', async () => {
  const { db, writes } = recordingDb([chicken(1)], { failList: true });
  await assert.rejects(() => runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true }), /fallo simulado/);
  assert.deepEqual(writes, []);
});

test('readOnlyDb bloquea cualquier mutación aunque el código la intente', async () => {
  const { db, writes } = recordingDb([]);
  const ro = readOnlyDb(db);
  await assert.rejects(async () => ro.saveJob('k', {}), /escritura bloqueada/);
  await assert.rejects(async () => ro.upsertFoods([]), /escritura bloqueada/);
  await assert.rejects(async () => ro.logEntries([]), /escritura bloqueada/);
  await assert.rejects(async () => ro.clearLog('d', ['1']), /escritura bloqueada/);
  await assert.rejects(async () => ro.updatePendingDiagnostics([]), /escritura bloqueada/);
  await assert.rejects(async () => ro.acquireLease('k', 'd', 1), /escritura bloqueada/);
  assert.deepEqual(writes, []);
  assert.deepEqual(await ro.listPending('d', null, 10), []);
});

test('reclassify_all dryRun:true: envía dryRun a CADA tanda y no hay escrituras', async () => {
  const rows = Array.from({ length: 5 }, (_, i) => chicken(i + 1));
  const { db, writes } = recordingDb(rows);
  const received: boolean[] = [];
  const r = await runReclassifyAll({
    runBatch: async ({ limit, afterId, dryRun }) => { received.push(dryRun); return runReclassify({ db }, { dataset: 'usda_sr_legacy', limit, afterId, dryRun }); },
  }, { limit: 2, maxBatches: 12, dryRun: true });
  assert.deepEqual(received, [true, true, true]);
  assert.deepEqual(writes, []);
  assert.equal(r.dryRun, true);
  assert.equal(r.promoted, 0);
  assert.equal(r.projectedPromotions, 5);
  assert.equal(r.done, true);
});

test('reclassify_all sin dryRun: envía dryRun:false y suma promociones reales', async () => {
  const { db } = recordingDb([chicken(1), chicken(2), chicken(3)]);
  const received: boolean[] = [];
  const r = await runReclassifyAll({
    runBatch: async ({ limit, afterId, dryRun }) => { received.push(dryRun); return runReclassify({ db }, { dataset: 'usda_sr_legacy', limit, afterId, dryRun }); },
  }, { limit: 2 });
  assert.ok(received.every((x) => x === false));
  assert.equal(r.promoted, 3);
  assert.equal(r.projectedPromotions, 0);
});

test('reclassify_all aborta si una tanda no confirma el modo dryRun', async () => {
  const bad = async (): Promise<ReclassifyResult> => ({ dryRun: false, examined: 1, promoted: 1, projectedPromotions: 0, stillPending: 0, skippedNotPriority: 0, lastId: 'a', done: false });
  await assert.rejects(() => runReclassifyAll({ runBatch: bad }, { dryRun: true }), /no confirmó el modo dryRun/);
});

test('reclassify_all aborta si una simulación informa promociones reales', async () => {
  const bad = async (): Promise<ReclassifyResult> => ({ dryRun: true, examined: 1, promoted: 1, projectedPromotions: 0, stillPending: 0, skippedNotPriority: 0, lastId: 'a', done: false });
  await assert.rejects(() => runReclassifyAll({ runBatch: bad }, { dryRun: true }), /informó promociones reales/);
});

test('reclassify_all dryRun: un error en una tanda corta el proceso sin escrituras', async () => {
  const { db, writes } = recordingDb([chicken(1), chicken(2), chicken(3)]);
  let call = 0;
  await assert.rejects(() => runReclassifyAll({
    runBatch: async ({ limit, afterId, dryRun }) => {
      if (++call === 2) throw new Error('tanda 2 caída');
      return runReclassify({ db }, { dataset: 'usda_sr_legacy', limit, afterId, dryRun });
    },
  }, { limit: 1, dryRun: true }), /tanda 2 caída/);
  assert.deepEqual(writes, []);
});

test('reclassify_all detecta cursor que no avanza', async () => {
  const same = async (): Promise<ReclassifyResult> => ({ dryRun: true, examined: 1, promoted: 0, projectedPromotions: 0, stillPending: 0, skippedNotPriority: 0, lastId: 'x', done: false });
  await assert.rejects(() => runReclassifyAll({ runBatch: same }, { dryRun: true, afterId: 'x' }), /cursor no avanzó/);
});

test('runUsdaStep con dryRun no escribe (lease, job, foods ni log)', async () => {
  const { db, writes } = recordingDb([]);
  const usda = {
    requests: 0,
    listFoods: async (_t: string, page: number) => page === 1 ? [{ fdcId: 1, description: 'Lentils, raw', foodCategory: 'Legumes and Legume Products' }] : [],
    getFoods: async () => [{ fdcId: 1, description: 'Lentils, raw', foodCategory: 'Legumes and Legume Products',
      foodNutrients: [{ nutrient: { id: 1008, number: '208', unitName: 'kcal' }, amount: 352 }, { nutrient: { id: 1003, number: '203', unitName: 'g' }, amount: 24.6 }, { nutrient: { id: 1005, number: '205', unitName: 'g' }, amount: 63 }, { nutrient: { id: 1004, number: '204', unitName: 'g' }, amount: 1.1 }] }],
  };
  const r = await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', pageSize: 10, dryRun: true, minRequestIntervalMs: 0 });
  assert.deepEqual(writes, []);
  assert.ok(['running', 'completed'].includes(r.status));
});

test('runUsdaStep dryRun: error de USDA no escribe estado del trabajo', async () => {
  const { db, writes } = recordingDb([]);
  const usda = { requests: 0, listFoods: async () => { throw new Error('USDA caído'); }, getFoods: async () => [] };
  const r = await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', dryRun: true, minRequestIntervalMs: 0 });
  assert.equal(r.status, 'failed');
  assert.deepEqual(writes, []);
});
