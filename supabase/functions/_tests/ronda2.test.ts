import test from 'node:test';
import assert from 'node:assert/strict';
import { runReclassify, runReclassifyAll, runUsdaStep, catalogCandidateVerdict } from '../_shared/importer.ts';
import type { ImportDb, ReclassifyResult } from '../_shared/importer.ts';
import { classifyUsda, isAlcoholicBeverage } from '../_shared/classify.ts';
import { pickCatalogRowForFdc } from '../_shared/live_detail.ts';
import { RateLimitError, UsdaApiError } from '../_shared/usda_client.ts';

// ---------------------------------------------------------------- lease
function leaseDb(opts: { job?: any; getJobThrows?: boolean; releaseThrows?: boolean; acquire?: boolean } = {}) {
  const saves: any[] = [];
  let held = false;
  const db: ImportDb = {
    async acquireLease() { if (opts.acquire === false) return false; held = true; return true; },
    async getJob() { if (opts.getJobThrows) throw new Error('getJob falló'); return opts.job ?? null; },
    async saveJob(_k: string, patch: any) {
      const leaseOnly = Object.keys(patch).length === 1 && 'lease_until' in patch;
      if (leaseOnly && opts.releaseThrows) throw new Error('release falló');
      saves.push(patch);
      if (patch.lease_until === null) held = false;
    },
    async existingStatuses() { return {}; },
    async upsertFoods() { return { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 0, unchanged: 0, pending_source_ids: [], duplicate_source_ids: [], errors: [] }; },
    async logEntries() {}, async listRejected() { return []; }, async markReevaluated() {},
    async recordFailures() { return []; }, async clearLog() {}, async updatePendingDiagnostics() {},
    async listPending() { return []; },
  };
  return { db, saves, isHeld: () => held };
}
const emptyUsda = (over: any = {}) => ({ requests: 0, async listFoods() { return []; }, async getFoods() { return []; }, ...over });
const req = { dataset: 'sr_legacy', minRequestIntervalMs: 0 } as any;

test('lease: se libera en el retorno anticipado «completed» sin alterar estado ni cursor', async () => {
  const { db, saves, isHeld } = leaseDb({ job: { status: 'completed', cursor: { page: 7 }, stats: { listed: 10 } } });
  const r = await runUsdaStep({ usda: emptyUsda() as any, db }, req);
  assert.equal(r.status, 'completed');
  assert.equal(isHeld(), false, 'la lease quedó abandonada');
  assert.deepEqual(saves, [{ lease_until: null }], 'solo debe tocar lease_until');
});

test('lease: se libera si getJob lanza (excepción antes del bloque principal)', async () => {
  const { db, isHeld } = leaseDb({ getJobThrows: true });
  await assert.rejects(() => runUsdaStep({ usda: emptyUsda() as any, db }, req), /getJob falló/);
  assert.equal(isHeld(), false);
});

test('lease: se libera en completado normal, fallo de API y rate limit', async () => {
  for (const usda of [
    emptyUsda(),
    emptyUsda({ async listFoods() { throw new UsdaApiError(500, 'boom'); } }),
    emptyUsda({ async listFoods() { throw new RateLimitError(60); } }),
  ]) {
    const { db, isHeld } = leaseDb();
    const r = await runUsdaStep({ usda: usda as any, db }, req);
    assert.notEqual(r.status, 'busy');
    assert.equal(isHeld(), false, `estado ${r.status}`);
  }
});

test('lease: si no se obtiene (busy) no se escribe nada; en dryRun no se toma ni se libera', async () => {
  const a = leaseDb({ acquire: false });
  assert.equal((await runUsdaStep({ usda: emptyUsda() as any, db: a.db }, req)).status, 'busy');
  assert.equal(a.saves.length, 0);
  const b = leaseDb({ job: { status: 'completed', cursor: {}, stats: {} } });
  await runUsdaStep({ usda: emptyUsda() as any, db: b.db }, { ...req, dryRun: true });
  assert.equal(b.saves.length, 0);
});

test('lease: un fallo al liberar no oculta el resultado (la lease caduca sola)', async () => {
  const { db } = leaseDb({ job: { status: 'completed', cursor: {}, stats: {} }, releaseThrows: true });
  const r = await runUsdaStep({ usda: emptyUsda() as any, db }, req);
  assert.equal(r.status, 'completed');
});

// ---------------------------------------------------------------- beer / alcohol
const ALCOHOL: Array<[string, boolean]> = [
  ['Alcoholic beverage, beer, regular, all', true],
  ['Alcoholic beverage, wine, table, red', true],
  ['Alcoholic beverage, distilled, vodka, 80 proof', true],
  ['Beer, regular', true],
  ['Wine, table, white', true],
  ['Beverages, carbonated, root beer', false],
  ['Soft drink, root beer', false],
  ['Beverages, ginger beer', false],
  ['Sausage, beer salami, pork', false],
  ['Beer-battered fish fillet, frozen', false],
  ['Beef stew cooked in beer', false],
  ['Vinegar, red wine', false],
  ['Beverages, Wine, non-alcoholic', false],
  ['Whiskey sour mix, bottled', false],
  ['Sherry vinegar', false],
  ['Vanilla extract, imitation, alcohol', false],
];
for (const [d, expected] of ALCOHOL) {
  test(`isAlcoholicBeverage(${d}) = ${expected}`, () => assert.equal(isAlcoholicBeverage(d), expected));
}

test('clasificador: el alcohol nunca se aprueba solo, con o sin categoría USDA', () => {
  for (const cat of [undefined, 'Alcoholic Beverages']) {
    const r = classifyUsda({ description: 'Alcoholic beverage, beer, regular, all', sourceCategory: cat });
    assert.equal(r.status, 'rejected');
    assert.ok(/bebida_alcoholica|categoria_excluida/.test(r.reason ?? ''), r.reason);
  }
  assert.equal(classifyUsda({ description: 'Alcoholic beverage, wine, table, red' }).status, 'rejected');
});

test('clasificador: root beer y productos con «beer» incidental NO se tratan como alcohol', () => {
  const root = classifyUsda({ description: 'Beverages, carbonated, root beer', sourceCategory: 'Beverages' });
  assert.equal(root.status, 'approved');
  assert.notEqual(root.reason, 'bebida_alcoholica');
  const salami = classifyUsda({ description: 'Sausage, beer salami, pork', sourceCategory: 'Sausages and Luncheon Meats' });
  assert.notEqual(salami.reason, 'bebida_alcoholica');
  const batter = classifyUsda({ description: 'Beer-battered fish fillet, frozen', sourceCategory: 'Finfish and Shellfish Products' });
  assert.notEqual(batter.reason, 'bebida_alcoholica');
  assert.equal(classifyUsda({ description: 'Beverages, Wine, non-alcoholic' }).status, 'approved');
});

// ---------------------------------------------------------------- skippedNotPriority
const pendingRow = (n: number, name: string, cat: string, srcCat: string) => ({
  id: `usda-${n}`, canonical_key: `usda-fdc-${n}`, source_id: String(n), source_dataset: 'usda_sr_legacy', source: 'USDA',
  fdc_id: n, original_name: name, category: cat, source_category: srcCat, review_status: 'pending_review',
  calories: 40, protein: 1, carbohydrates: 9, fat: 0, micronutrients: {},
});

function pendingDb(rows: any[]) {
  const writes: string[] = [];
  const db = {
    async listPending(_d: string, after: string | null, limit: number) { return (after ? rows.filter((r) => r.id > after) : rows).slice(0, limit); },
    async upsertFoods(rs: any[]) { writes.push(`upsert:${rs.length}`); return { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: rs.length, unchanged: 0, pending_source_ids: [], duplicate_source_ids: [], errors: [] }; },
    async clearLog() { writes.push('clearLog'); }, async updatePendingDiagnostics() { writes.push('diag'); },
  } as unknown as ImportDb;
  return { db, writes };
}

test('skippedNotPriority: root beer ya no se omite; el alcohol se omite con motivo y ids', async () => {
  const rows = [
    pendingRow(1, 'Beverages, carbonated, root beer', 'otros', 'Beverages'),
    pendingRow(2, 'Alcoholic beverage, beer, regular, all', 'bebidas', 'Alcoholic Beverages'),
    pendingRow(3, 'Alcoholic beverage, wine, table, red', 'bebidas', 'Alcoholic Beverages'),
  ];
  const { db, writes } = pendingDb(rows);
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.skippedNotPriority, 2);
  assert.deepEqual(r.skippedReasons, { bebida_alcoholica: 2 });
  assert.deepEqual(r.skippedIds, ['usda-2', 'usda-3']);
  assert.equal(r.examined, 3, 'examined cuenta también las omitidas: nada desaparece');
  assert.equal(r.projectedPromotions + r.stillPending + r.skippedNotPriority, r.examined);
  assert.deepEqual(writes, []);
});

test('skippedNotPriority: en ejecución real las omitidas no se modifican ni se promueven', async () => {
  const rows = [pendingRow(2, 'Alcoholic beverage, beer, regular, all', 'bebidas', 'Alcoholic Beverages')];
  const { db, writes } = pendingDb(rows);
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy' });
  assert.equal(r.promoted, 0);
  assert.deepEqual(writes, []);
});

test('skippedNotPriority: motivos distintos y agregación en reclassify_all', async () => {
  assert.deepEqual(catalogCandidateVerdict({ original_name: 'Ensure Plus', category: 'bebidas' }).ok, false);
  const v = catalogCandidateVerdict({ original_name: 'Frobnicator', category: 'otros', source_category: 'Snacks' });
  assert.deepEqual(v, { ok: false, reason: 'categoria_fuera_de_prioridad' });
  const batches: ReclassifyResult[] = [
    { dryRun: true, examined: 5, promoted: 0, projectedPromotions: 1, stillPending: 1, skippedNotPriority: 3, skippedReasons: { bebida_alcoholica: 2, categoria_fuera_de_prioridad: 1 }, skippedIds: ['a', 'b', 'c'], lastId: 'e', done: false },
    { dryRun: true, examined: 2, promoted: 0, projectedPromotions: 0, stillPending: 0, skippedNotPriority: 2, skippedReasons: { bebida_alcoholica: 2 }, skippedIds: ['d', 'e'], lastId: 'z', done: true },
  ];
  let i = 0;
  const total = await runReclassifyAll({ runBatch: async () => batches[i++] }, { dryRun: true });
  assert.equal(total.skippedNotPriority, 5);
  assert.deepEqual(total.skippedReasons, { bebida_alcoholica: 4, categoria_fuera_de_prioridad: 1 });
  assert.deepEqual(total.skippedIds, ['a', 'b', 'c', 'd', 'e']);
});

// ---------------------------------------------------------------- fdc_id
test('fdc_id: una fila única se devuelve; varias semillas proxy → ambiguo (null)', () => {
  const one = { id: 'x', source_dataset: 'curated_seed', source_id: 'lentejas', fdc_id: 172420 };
  assert.equal(pickCatalogRowForFdc([one], 172420), one);
  const a = { id: 'a', source_dataset: 'curated_seed', source_id: 'lenteja-seca', fdc_id: 172420 };
  const b = { id: 'b', source_dataset: 'curated_seed', source_id: 'lenteja-marron', fdc_id: 172420 };
  assert.equal(pickCatalogRowForFdc([a, b], 172420), null);
  assert.equal(pickCatalogRowForFdc([], 1), null);
});

test('fdc_id: con varias filas gana la fila USDA cuyo source_id coincide exactamente', () => {
  const seed = { id: 'a', source_dataset: 'curated_seed', source_id: 'lenteja-seca', fdc_id: 172420 };
  const usda = { id: 'usda-172420', source_dataset: 'usda_sr_legacy', source_id: '172420', fdc_id: 172420 };
  assert.equal(pickCatalogRowForFdc([seed, usda], 172420), usda);
  const usda2 = { id: 'u2', source_dataset: 'usda_foundation', source_id: '172420', fdc_id: 172420 };
  assert.equal(pickCatalogRowForFdc([usda, usda2], 172420), null, 'dos USDA con el mismo id: no adivinar');
});

// ---------------------------------------------------------------- Open Food Facts: misma robustez
import { runOffStep } from '../_shared/importer_off.ts';

const offProduct = (code: string) => ({
  code, product_name_es: 'Yogur natural', brands: 'Marca', lang: 'es', categories_tags: ['en:yogurts'],
  nutriments: { 'energy-kcal_100g': 60, proteins_100g: 4, carbohydrates_100g: 5, fat_100g: 3 },
});

function offDb(opts: { job?: any; failSourceIds?: string[]; attemptsToQuarantine?: number } = {}) {
  const saves: any[] = []; const attempts = new Map<string, number>(); let held = false; const logs: any[] = [];
  const base = leaseDb({ job: opts.job });
  const db: ImportDb = {
    ...base.db,
    async acquireLease() { held = true; return true; },
    async saveJob(_k: string, patch: any) { saves.push(patch); if (patch.lease_until === null) held = false; },
    async upsertFoods(rows: any[]) {
      const errors = rows.filter((r) => (opts.failSourceIds ?? []).includes(r.source_id)).map((r) => ({ source_id: r.source_id, error: 'violates check constraint "x"' }));
      return { inserted_approved: rows.length - errors.length, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 0, unchanged: 0, pending_source_ids: [], duplicate_source_ids: [], errors };
    },
    async logEntries(l: any[]) { logs.push(...l); },
    async recordFailures(fs: any[], max: number) {
      return fs.map((f) => {
        const n = (attempts.get(f.source_id) ?? 0) + 1; attempts.set(f.source_id, n);
        return { source_id: f.source_id, attempts: n, outcome: (f.error_kind === 'permanent' || n >= max ? 'quarantined' : 'error') as 'error' | 'quarantined' };
      });
    },
  } as ImportDb;
  return { db, saves, logs, attempts, isHeld: () => held };
}
const offPort = (products: any[]) => ({ async search(_c: string, page: number) { return page === 1 ? products : []; } });

test('OFF: lease liberada en completed anticipado y en el flujo normal', async () => {
  const a = offDb({ job: { status: 'completed', cursor: {}, stats: {} } });
  assert.equal((await runOffStep({ off: offPort([]), db: a.db }, { minRequestIntervalMs: 0 })).status, 'completed');
  assert.equal(a.isHeld(), false);
  assert.deepEqual(a.saves, [{ lease_until: null }]);
  const b = offDb();
  await runOffStep({ off: offPort([offProduct('7801234567890')]), db: b.db }, { minRequestIntervalMs: 0 });
  assert.equal(b.isHeld(), false);
});

test('OFF: un producto con error permanente se aísla y la página avanza; queda traza', async () => {
  const { db, attempts } = offDb({ failSourceIds: ['7801234567891'] });
  const r = await runOffStep({ off: offPort([offProduct('7801234567890'), offProduct('7801234567891')]), db }, { minRequestIntervalMs: 0, pageSize: 50 });
  assert.equal(r.status, 'completed');
  assert.equal(r.stats.quarantined, 1);
  assert.equal(attempts.get('7801234567891'), 1);
});

test('OFF: dryRun no escribe nada', async () => {
  const { db, saves, logs } = offDb({ failSourceIds: ['7801234567891'] });
  const w: string[] = [];
  const guarded = new Proxy(db, { get: (t: any, k: string) => (typeof t[k] === 'function' && /^(acquireLease|saveJob|upsertFoods|logEntries|recordFailures|clearLog)$/.test(k) ? async () => { w.push(k); } : t[k]) });
  await runOffStep({ off: offPort([offProduct('7801234567890')]), db: guarded as ImportDb }, { minRequestIntervalMs: 0, dryRun: true });
  assert.deepEqual(w, []);
  assert.equal(saves.length + logs.length, 0);
});
