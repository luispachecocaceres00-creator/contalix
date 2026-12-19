import test from 'node:test';
import assert from 'node:assert/strict';
import { runUsdaStep, runReclassify } from '../_shared/importer.ts';
import type { ImportDb, JobState, LogEntry } from '../_shared/importer.ts';
import { UsdaClient, RateLimitError, UsdaApiError } from '../_shared/usda_client.ts';
import { runOffStep } from '../_shared/importer_off.ts';
import { toCatalogV2Payload } from '../_shared/db_supabase.ts';

test('adaptador Supabase: transforma filas legacy al contrato V2 y conserva micronutrientes', () => {
  const row = toCatalogV2Payload({
    id: 'usda-77', canonical_key: 'usda-fdc-77', name_es: 'Pechuga de pollo',
    original_name: 'Chicken breast', original_language: 'en', source_id: '77',
    dataset: 'sr_legacy', translation_status: 'translated', review_status: 'approved',
    cholesterol: 55, salt: 0.2, micronutrients: { iron: 0.4 },
    completeness_score: 90, quality_score: 88, barcode: null,
  });
  assert.equal(row.source_dataset, 'usda_sr_legacy');
  assert.equal(row.verification_level, 'auto_rules');
  assert.equal(row.translation_method, 'glossary_v1');
  assert.equal(row.translation_confidence, 0.85);
  assert.deepEqual(row.micronutrients, { iron: 0.4, cholesterol: 55, salt: 0.2 });
  const offRow = toCatalogV2Payload({
    id: 'off-12345678', canonical_key: 'off-12345678', name_es: 'Producto',
    source_id: '12345678', source_dataset: 'open_food_facts', original_language: 'en',
    review_status: 'pending_review', verification_level: 'unverified',
    translation_method: 'none', translation_confidence: 0.3, unknown_terms: ['nombre'],
  });
  assert.equal(offRow.translation_method, 'none');
  assert.equal(offRow.translation_confidence, 0.3);
  assert.equal(offRow.verification_level, 'unverified');
  assert.deepEqual(offRow.unknown_terms, ['nombre']);
  assert.equal('dataset' in row, false);
  assert.equal('translation_status' in row, false);
  assert.equal('completeness_score' in row, false);
});

const nut = (id: number, number: string, unitName: string, amount: number) => ({ nutrient: { id, number, name: 'x', unitName }, amount });
const detail = (fdcId: number, description: string) => ({
  fdcId, description, dataType: 'SR Legacy', foodCategory: { description: 'Legumes' },
  foodNutrients: [nut(1008, '208', 'kcal', 116), nut(1003, '203', 'g', 9), nut(1005, '205', 'g', 20), nut(1004, '204', 'g', 0.4)],
});

// Catálogo USDA simulado: 5 alimentos (3 aprobables, 1 plato, 1 desconocido)
const CATALOG = [
  detail(1, 'Lentils, raw'), detail(2, 'Beans, black, mature seeds, cooked, boiled, without salt'),
  detail(3, 'Lasagna with meat sauce'), detail(4, 'Frobnicator, raw'), detail(5, 'Chickpeas (garbanzo beans, bengal gram), mature seeds, raw'),
];

class FakeDb implements ImportDb {
  jobs = new Map<string, JobState & { lease?: boolean }>();
  foods = new Map<string, Record<string, any>>();
  log = new Map<string, LogEntry>();
  leaseTaken = false;
  upsertCalls = 0;
  async acquireLease() { if (this.leaseTaken) return false; return true; }
  async getJob(k: string) { return this.jobs.get(k) ?? null; }
  async saveJob(k: string, patch: any) {
    const cur = this.jobs.get(k) ?? { status: 'pending', cursor: {}, stats: {} };
    this.jobs.set(k, { ...cur, ...patch });
  }
  async existingStatuses(_d: string, ids: string[]) {
    const out: Record<string, string> = {};
    for (const id of ids) { const f = this.foods.get(id); if (f) out[id] = f.review_status; else if (this.log.get(id)?.outcome === 'rejected') out[id] = 'rejected'; }
    return out;
  }
  async upsertFoods(rows: Record<string, unknown>[]) {
    this.upsertCalls++;
    const r = { inserted_approved: 0, inserted_pending: 0, inserted_duplicate: 0, filled: 0, promoted: 0, unchanged: 0, pending_source_ids: [] as string[], duplicate_source_ids: [] as string[], errors: [] as any[] };
    for (const row of rows as any[]) {
      const prev = this.foods.get(row.source_id);
      if (prev) { r.unchanged++; continue; }
      this.foods.set(row.source_id, row);
      if (row.review_status === 'approved') r.inserted_approved++; else r.inserted_pending++;
    }
    return r;
  }
  async logEntries(e: LogEntry[]) { for (const x of e) this.log.set(x.source_id, x); }
  failures = new Map<string, number>();
  async updatePendingDiagnostics() { return; }
  async listRejected() { return []; }
  async markReevaluated() { return; }
  async recordFailures(fs: any[], max: number) {
    return fs.map((f) => {
      const n = (this.failures.get(f.source_id) ?? 0) + 1; this.failures.set(f.source_id, n);
      const outcome = f.error_kind === 'permanent' || n >= max ? 'quarantined' : 'error';
      this.log.set(f.source_id, { source_dataset: f.source_dataset, source_id: f.source_id, original_name: f.original_name, outcome, reason: f.reason, unknown_terms: [], job_key: f.job_key } as any);
      return { source_id: f.source_id, attempts: n, outcome } as any;
    });
  }
  async clearLog(_d: string, ids: string[]) { ids.forEach((i) => this.log.delete(i)); }
  async listPending() { return [...this.foods.values()].filter((f) => f.review_status === 'pending_review'); }
}

function fakeUsda(opts: { failOnGetAt?: number; rateLimitOnList?: number } = {}) {
  let listCalls = 0, getCalls = 0;
  return {
    requests: 0,
    async listFoods(_t: string, page: number, size: number) {
      this.requests++; listCalls++;
      if (opts.rateLimitOnList === listCalls) throw new RateLimitError(1800);
      return CATALOG.slice((page - 1) * size, page * size).map((d) => ({ fdcId: d.fdcId, description: d.description, foodCategory: 'Legumes' }));
    },
    async getFoods(ids: number[]) {
      this.requests++; getCalls++;
      if (opts.failOnGetAt === getCalls) throw new UsdaApiError(503, 'USDA respondió 503');
      return CATALOG.filter((d) => ids.includes(d.fdcId));
    },
  };
}

test('USDA: persiste la última solicitud para respetar el límite entre invocaciones', async () => {
  const db = new FakeDb();
  await runUsdaStep({ usda: fakeUsda(), db }, {
    dataset: 'sr_legacy', pageSize: 10, maxPages: 1, minRequestIntervalMs: 0,
  });
  assert.equal(typeof db.jobs.get('usda:sr_legacy')?.cursor.lastRequestAt, 'number');
});

test('importación: clasifica sin fichas manuales, separa aprobados/pendientes/rechazados y registra', async () => {
  const db = new FakeDb();
  const r = await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy', pageSize: 10, maxPages: 1 , minRequestIntervalMs: 0 });
  assert.equal(r.status, 'completed');
  assert.equal(db.foods.size, 4);                                  // 3 aprobados + 1 pendiente (el plato se rechaza)
  assert.equal(db.foods.get('1')!.review_status, 'approved');
  assert.equal(db.foods.get('1')!.name_es, 'Lentejas secas (crudas)');
  assert.equal(db.foods.get('4')!.review_status, 'pending_review');
  assert.equal(db.log.get('3')!.outcome, 'rejected');              // plato
  assert.equal(db.log.get('4')!.outcome, 'pending_review');
  assert.deepEqual(db.log.get('4')!.unknown_terms, ['frobnicator']);
  assert.equal(db.jobs.get('usda:sr_legacy')!.status, 'completed');
});

test('importación: conserva el registro cuando el RPC determina que el candidato es duplicado', async () => {
  const db = new FakeDb();
  db.log.set('1', {
    source_dataset: 'usda_sr_legacy', source_id: '1', original_name: 'Lentils, raw',
    outcome: 'duplicate', reason: 'Duplicado por identidad', unknown_terms: [], job_key: 'usda:sr_legacy',
  });
  const baseUpsert = db.upsertFoods.bind(db);
  db.upsertFoods = async (rows) => {
    const result = await baseUpsert(rows);
    result.duplicate_source_ids.push('1');
    return result;
  };
  await runUsdaStep({ usda: fakeUsda(), db }, {
    dataset: 'sr_legacy', pageSize: 10, maxPages: 1, minRequestIntervalMs: 0,
  });
  assert.equal(db.log.get('1')?.outcome, 'duplicate');
  assert.equal(db.log.get('1')?.reason, 'Duplicado por identidad');
});

test('importación: paginación por lotes y reanudación con cursor', async () => {
  const db = new FakeDb();
  const usda = fakeUsda();
  const a = await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', pageSize: 2, maxPages: 1 , minRequestIntervalMs: 0 });
  assert.equal(a.status, 'running'); assert.equal(a.nextPage, 2);
  assert.equal(db.foods.size, 2);
  const b = await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', pageSize: 2, maxPages: 5 , minRequestIntervalMs: 0 });
  assert.equal(b.status, 'completed'); assert.equal(db.foods.size, 4);
});

test('importación: idempotente (segunda pasada no re-descarga ni duplica)', async () => {
  const db = new FakeDb(); const usda = fakeUsda();
  await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', pageSize: 10 , minRequestIntervalMs: 0 });
  const before = usda.requests;
  const again = await runUsdaStep({ usda, db }, { dataset: 'sr_legacy', pageSize: 10, restart: true , minRequestIntervalMs: 0 });
  assert.equal(db.foods.size, 4);
  assert.equal(again.stats.already_present, 5);
  assert.equal(usda.requests - before, 1);                          // solo el listado; ni detalle ni re-descarga de rechazados
});

test('importación: límite de API → rate_limited, el cursor NO avanza y se puede reanudar', async () => {
  const db = new FakeDb();
  const r1 = await runUsdaStep({ usda: fakeUsda({ rateLimitOnList: 2 }), db }, { dataset: 'sr_legacy', pageSize: 2, maxPages: 5 , minRequestIntervalMs: 0 });
  assert.equal(r1.status, 'rate_limited'); assert.equal(r1.retryAfterSeconds, 1800);
  assert.equal(db.jobs.get('usda:sr_legacy')!.cursor.page, 2);       // quedó en la página 2
  const r2 = await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy', pageSize: 2, maxPages: 5 , minRequestIntervalMs: 0 });
  assert.equal(r2.status, 'completed'); assert.equal(db.foods.size, 4);
});

test('importación: error de API (503) → failed, sin pérdida, reanudable', async () => {
  const db = new FakeDb();
  const r1 = await runUsdaStep({ usda: fakeUsda({ failOnGetAt: 1 }), db }, { dataset: 'sr_legacy', pageSize: 10 , minRequestIntervalMs: 0 });
  assert.equal(r1.status, 'failed'); assert.match(r1.error!, /503/);
  assert.equal(db.foods.size, 0); assert.equal(db.jobs.get('usda:sr_legacy')!.cursor.page, 1);
  const r2 = await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy', pageSize: 10 , minRequestIntervalMs: 0 });
  assert.equal(r2.status, 'completed'); assert.equal(db.foods.size, 4);
});

test('importación: lease ocupado → busy (no hay ejecuciones simultáneas); dryRun no escribe', async () => {
  const db = new FakeDb(); db.leaseTaken = true;
  assert.equal((await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy' })).status, 'busy');
  const db2 = new FakeDb();
  const d = await runUsdaStep({ usda: fakeUsda(), db: db2 }, { dataset: 'sr_legacy', pageSize: 10, dryRun: true , minRequestIntervalMs: 0 });
  assert.equal(db2.foods.size, 0); assert.equal(db2.upsertCalls, 0); assert.equal(d.stats.approved_candidates, 3);
});

test('importación: error por fila no avanza el cursor y permite reintentar', async () => {
  const db = new FakeDb();
  const baseUpsert = db.upsertFoods.bind(db);
  let failOnce = true;
  db.upsertFoods = async (rows) => {
    const result = await baseUpsert(rows);
    if (failOnce) {
      failOnce = false;
      db.foods.delete('1');
      result.errors.push({ source_id: '1', error: 'error simulado de RPC' });
    }
    return result;
  };
  const first = await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy', pageSize: 10, maxPages: 1 , minRequestIntervalMs: 0 });
  assert.equal(first.status, 'running');
  assert.equal(first.nextPage, 1);
  assert.equal(db.jobs.get('usda:sr_legacy')!.cursor.page, 1);
  assert.equal(db.log.get('1')!.outcome, 'error');

  const retry = await runUsdaStep({ usda: fakeUsda(), db }, { dataset: 'sr_legacy', pageSize: 10, maxPages: 1 , minRequestIntervalMs: 0 });
  assert.equal(retry.status, 'completed');
  assert.equal(db.foods.size, 4);
});

test('reclasificación: promueve alimentos cotidianos comprendidos por el glosario, sin llamar a USDA', async () => {
  const db = new FakeDb();
  db.foods.set('9', {
    id: 'usda-9', canonical_key: 'usda-fdc-9', source_id: '9', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 9,
    original_name: 'Chicken, breast, meat only, cooked, roasted', category: 'aves',
    review_status: 'pending_review', calories: 165, protein: 31, carbohydrates: 0, fat: 3.6, micronutrients: {},
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.examined, 1); assert.equal(r.projectedPromotions, 1); assert.equal(r.skippedNotPriority, 0);
});

test('reclasificación: traduce variantes comunes de pavo con hueso retirado', async () => {
  const db = new FakeDb();
  db.foods.set('11', {
    id: 'usda-11', canonical_key: 'usda-fdc-11', source_id: '11', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 11,
    original_name: 'Turkey, wing, smoked, cooked, with skin, bone removed', source_category: 'Poultry Products', category: 'aves',
    review_status: 'pending_review', calories: 221, protein: 27.4, carbohydrates: 0, fat: 12.41, micronutrients: {},
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.projectedPromotions, 1);
  assert.equal(r.stillPending, 0);
});

test('reclasificación: incluye alternativas vegetales mal clasificadas como aves', async () => {
  const db = new FakeDb();
  db.foods.set('12', {
    id: 'usda-12', canonical_key: 'usda-fdc-12', source_id: '12', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 12,
    original_name: 'Chicken, meatless, breaded, fried', source_category: 'Legumes and Legume Products', category: 'aves',
    review_status: 'pending_review', calories: 234, protein: 21.28, carbohydrates: 8.51, fat: 12.77, micronutrients: {},
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.stillPending, 0);
  assert.equal(r.skippedNotPriority, 0);
});

test('reclasificación: incluye legumbres secas del catálogo USDA', async () => {
  const db = new FakeDb();
  db.foods.set('10', {
    id: 'usda-10', canonical_key: 'usda-fdc-10', source_id: '10', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 10,
    original_name: 'Lentils, raw', category: 'legumbres',
    review_status: 'pending_review', calories: 352, protein: 24.6, carbohydrates: 63, fat: 1.1, micronutrients: {},
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.examined, 1); assert.equal(r.stillPending, 0); assert.equal(r.skippedNotPriority, 0);
});

test('reclasificación: incluye maní y derivados aunque USDA los agrupe como legumbres', async () => {
  const db = new FakeDb();
  db.foods.set('13', {
    id: 'usda-13', canonical_key: 'usda-fdc-13', source_id: '13', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 13,
    original_name: 'Peanuts, spanish, oil-roasted, with salt', source_category: 'Legumes and Legume Products', category: 'frutos_secos_semillas',
    review_status: 'pending_review', calories: 579, protein: 28.01, carbohydrates: 17.45, fat: 49.04, fiber: 8.5, micronutrients: {},
  });
  db.foods.set('14', {
    id: 'usda-14', canonical_key: 'usda-fdc-14', source_id: '14', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 14,
    original_name: 'Peanut butter, smooth, reduced fat', source_category: 'Legumes and Legume Products', category: 'dulces_snacks',
    review_status: 'pending_review', calories: 520, protein: 25.9, carbohydrates: 35.65, fat: 34, micronutrients: {},
  });
  db.foods.set('15', {
    id: 'usda-15', canonical_key: 'usda-fdc-15', source_id: '15', source_dataset: 'usda_sr_legacy', source: 'USDA', fdc_id: 15,
    original_name: 'Lentils, raw', source_category: 'Legumes and Legume Products', category: 'legumbres',
    review_status: 'pending_review', calories: 352, protein: 24.6, carbohydrates: 63, fat: 1.1, micronutrients: {},
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(r.examined, 3);
  assert.equal(r.projectedPromotions, 3);
  assert.equal(r.skippedNotPriority, 0);
});

// ---------- cliente USDA ----------
function resp(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}
test('cliente USDA: reintenta 5xx y luego tiene éxito', async () => {
  let n = 0;
  const c = new UsdaClient({ apiKey: 'k', sleep: async () => {}, fetchFn: async () => (++n < 3 ? resp(503, 'x') : resp(200, [{ fdcId: 1 }])) });
  assert.deepEqual(await c.listFoods('Foundation', 1, 50), [{ fdcId: 1 }]); assert.equal(n, 3);
});
test('cliente USDA: 429 → RateLimitError con Retry-After; 4xx no se reintenta; no expone la clave', async () => {
  const c1 = new UsdaClient({ apiKey: 'SECRET', sleep: async () => {}, fetchFn: async () => resp(429, 'slow', { 'retry-after': '120' }) });
  await assert.rejects(() => c1.listFoods('Foundation', 1, 50), (e: any) => e instanceof RateLimitError && e.retryAfterSeconds === 120);
  let n = 0;
  const c2 = new UsdaClient({ apiKey: 'SECRET', sleep: async () => {}, fetchFn: async () => { n++; return resp(403, 'API_KEY_INVALID'); } });
  await assert.rejects(() => c2.getFoods([1]), (e: any) => e instanceof UsdaApiError && e.status === 403 && !e.message.includes('SECRET'));
  assert.equal(n, 1);
});
test('cliente USDA: se detiene antes del 429 si quedan pocas solicitudes', async () => {
  const c = new UsdaClient({ apiKey: 'k', minRemaining: 20, sleep: async () => {}, fetchFn: async () => resp(200, [], { 'x-ratelimit-remaining': '5' }) });
  await c.listFoods('Foundation', 1, 10);
  await assert.rejects(() => c.listFoods('Foundation', 2, 10), RateLimitError);
});
test('cliente USDA: errores de conexión se reportan como UsdaApiError', async () => {
  const c = new UsdaClient({ apiKey: 'k', maxRetries: 1, sleep: async () => {}, fetchFn: async () => { throw new Error('ECONNRESET'); } });
  await assert.rejects(() => c.listFoods('Foundation', 1, 10), (e: any) => e instanceof UsdaApiError && /ECONNRESET/.test(e.message));
});
test('cliente USDA: máx. 20 fdcIds por solicitud', async () => {
  const c = new UsdaClient({ apiKey: 'k', fetchFn: async () => resp(200, []) });
  await assert.rejects(() => c.getFoods(Array.from({ length: 21 }, (_, i) => i + 1)));
});

// ---------- Open Food Facts ----------
test('OFF: persiste la última solicitud para respetar el límite entre invocaciones', async () => {
  const db = new FakeDb();
  const off = { async search() {
    return [{
      code: '78000088', product_name_es: 'Producto 88', product_name: 'Product 88',
      lang: 'es', brands: 'Marca', categories_tags: ['en:legumes'],
      nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
    }];
  } };
  await runOffStep({ off, db }, {
    country: 'chile', pageSize: 1, maxPages: 1, restart: true, minRequestIntervalMs: 0,
  });
  const saved = db.jobs.get('off:chile:all')?.cursor.lastRequestAt;
  assert.equal(typeof saved, 'number');
  await runOffStep({ off, db }, {
    country: 'chile', pageSize: 1, maxPages: 1, restart: true, minRequestIntervalMs: 0,
  });
  assert.equal(typeof db.jobs.get('off:chile:all')?.cursor.lastRequestAt, 'number');
});

test('OFF: reinicio no vuelve a procesar productos ya existentes o rechazados', async () => {
  const db = new FakeDb();
  const off = { async search() {
    return [{
      code: '78000077', product_name_es: 'Producto 77', product_name: 'Product 77',
      lang: 'es', brands: 'Marca',
      nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
    }];
  } };
  const first = await runOffStep({ off, db }, { country: 'chile', pageSize: 10, maxPages: 1, restart: true, minRequestIntervalMs: 0 });
  assert.equal(first.status, 'completed');
  const second = await runOffStep({ off, db }, { country: 'chile', pageSize: 10, maxPages: 1, restart: true, minRequestIntervalMs: 0 });
  assert.equal(second.status, 'completed');
  assert.equal(second.stats.already_present, 1);
  assert.equal(db.foods.size, 1);
});

test('OFF: importa por páginas, aprueba productos válidos y se reanuda', async () => {
  const mk = (i: number, es = true) => ({ code: String(78000000 + i), product_name_es: es ? `Producto ${i}` : undefined, product_name: `Product ${i}`, lang: es ? 'es' : 'en', brands: 'Marca',
    nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 } });
  const all = [mk(1), mk(2), mk(3, false)];
  const off = { async search(_c: string, p: number, s: number) { return all.slice((p - 1) * s, p * s); } };
  const db = new FakeDb();
  const r = await runOffStep({ off, db }, { country: 'chile', pageSize: 2, maxPages: 5, minRequestIntervalMs: 0 });
  assert.equal(r.status, 'completed'); assert.equal(db.foods.size, 3);
  assert.equal(db.foods.get('78000003')!.review_status, 'pending_review');   // nombre no confirmado en español
});


test('reclasificación: incluye bebidas de soya, porotos verdes y legumbres secas', async () => {
  const db = new FakeDb();
  const base = {
    source_dataset: 'usda_sr_legacy', source: 'USDA', review_status: 'pending_review',
    calories: 40, protein: 3, carbohydrates: 4, fat: 1, micronutrients: {},
  };
  db.foods.set('16', {
    ...base, id: 'usda-16', canonical_key: 'usda-fdc-16', source_id: '16', fdc_id: 16,
    original_name: 'Soymilk, unsweetened, with added calcium, vitamins A and D',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('17', {
    ...base, id: 'usda-17', canonical_key: 'usda-fdc-17', source_id: '17', fdc_id: 17,
    original_name: 'Beans, snap, raw',
    source_category: 'Vegetables and Vegetable Products', category: 'otros',
  });
  db.foods.set('18', {
    ...base, id: 'usda-18', canonical_key: 'usda-fdc-18', source_id: '18', fdc_id: 18,
    original_name: 'Lima beans, immature seeds, raw',
    source_category: 'Vegetables and Vegetable Products', category: 'otros',
  });
  db.foods.set('19', {
    ...base, id: 'usda-19', canonical_key: 'usda-fdc-19', source_id: '19', fdc_id: 19,
    original_name: 'Oil, PAM cooking spray, original',
    source_category: 'Fats and Oils', category: 'otros',
  });
  db.foods.set('20', {
    ...base, id: 'usda-20', canonical_key: 'usda-fdc-20', source_id: '20', fdc_id: 20,
    original_name: 'Margarine-like spread, SMART BALANCE Light Buttery Spread',
    source_category: 'Fats and Oils', category: 'otros',
  });
  db.foods.set('21', {
    ...base, id: 'usda-21', canonical_key: 'usda-fdc-21', source_id: '21', fdc_id: 21,
    original_name: 'SILK Plain soy yogurt',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('22', {
    ...base, id: 'usda-22', canonical_key: 'usda-fdc-22', source_id: '22', fdc_id: 22,
    original_name: 'Soy sauce made from soy (tamari)',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('23', {
    ...base, id: 'usda-23', canonical_key: 'usda-fdc-23', source_id: '23', fdc_id: 23,
    original_name: 'Soy flour, defatted',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('24', {
    ...base, id: 'usda-24', canonical_key: 'usda-fdc-24', source_id: '24', fdc_id: 24,
    original_name: 'Carob flour',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('25', {
    ...base, id: 'usda-25', canonical_key: 'usda-fdc-25', source_id: '25', fdc_id: 25,
    original_name: 'Vermicelli, made from soy',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('26', {
    ...base, id: 'usda-26', canonical_key: 'usda-fdc-26', source_id: '26', fdc_id: 26,
    original_name: 'HOUSE FOODS Premium Firm Tofu',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('27', {
    ...base, id: 'usda-27', canonical_key: 'usda-fdc-27', source_id: '27', fdc_id: 27,
    original_name: 'Noodles, chinese, cellophane or long rice (mung beans), dehydrated',
    source_category: 'Legumes and Legume Products', category: 'otros',
  });
  db.foods.set('28', {
    ...base, id: 'usda-28', canonical_key: 'usda-fdc-28', source_id: '28', fdc_id: 28,
    original_name: 'KRAFT FREE Singles American Nonfat Pasteurized Process Cheese Product',
    source_category: 'Dairy and Egg Products', category: 'otros',
  });
  db.foods.set('29', {
    ...base, id: 'usda-29', canonical_key: 'usda-fdc-29', source_id: '29', fdc_id: 29,
    original_name: 'Peas and onions, canned, solids and liquids',
    source_category: 'Vegetables and Vegetable Products', category: 'otros',
  });
  db.foods.set('30', {
    ...base, id: 'usda-30', canonical_key: 'usda-fdc-30', source_id: '30', fdc_id: 30,
    original_name: 'Corn with red and green peppers, canned, solids and liquids',
    source_category: 'Vegetables and Vegetable Products', category: 'otros',
  });
  db.foods.set('31', {
    ...base, id: 'usda-31', canonical_key: 'usda-fdc-31', source_id: '31', fdc_id: 31,
    original_name: 'Beverages, Powerade Zero Ion4, calorie-free, assorted flavors',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('32', {
    ...base, id: 'usda-32', canonical_key: 'usda-fdc-32', source_id: '32', fdc_id: 32,
    original_name: 'Beverages, FUZE, orange mango, fortified with vitamins A, C, E, B6',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('33', {
    ...base, id: 'usda-33', canonical_key: 'usda-fdc-33', source_id: '33', fdc_id: 33,
    original_name: 'Beverages, vegetable and fruit juice blend, 100% juice, with added vitamins A, C, E',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('34', {
    ...base, id: 'usda-34', canonical_key: 'usda-fdc-34', source_id: '34', fdc_id: 34,
    original_name: 'Beverages, yellow green colored citrus soft drink with caffeine',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('35', {
    ...base, id: 'usda-35', canonical_key: 'usda-fdc-35', source_id: '35', fdc_id: 35,
    original_name: 'Beverages, Wine, non-alcoholic',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('36', {
    ...base, id: 'usda-36', canonical_key: 'usda-fdc-36', source_id: '36', fdc_id: 36,
    original_name: 'Whiskey sour mix, bottled, with added potassium and sodium',
    source_category: 'Beverages', category: 'otros',
  });
  db.foods.set('37', {
    ...base, id: 'usda-37', canonical_key: 'usda-fdc-37', source_id: '37', fdc_id: 37,
    original_name: 'Pasta, gluten-free, brown rice flour, cooked, TINKYADA',
    source_category: 'Cereal Grains and Pasta', category: 'pastas',
  });
  db.foods.set('38', {
    ...base, id: 'usda-38', canonical_key: 'usda-fdc-38', source_id: '38', fdc_id: 38,
    original_name: 'Pasta, gluten-free, corn and rice flour, cooked',
    source_category: 'Cereal Grains and Pasta', category: 'pastas',
  });
  db.foods.set('39', {
    ...base, id: 'usda-39', canonical_key: 'usda-fdc-39', source_id: '39', fdc_id: 39,
    original_name: 'Pasta, gluten-free, corn flour and quinoa flour, cooked, ANCIENT HARVEST',
    source_category: 'Cereal Grains and Pasta', category: 'pastas',
  });
  db.foods.set('40', {
    ...base, id: 'usda-40', canonical_key: 'usda-fdc-40', source_id: '40', fdc_id: 40,
    original_name: 'Pasta, gluten-free, rice flour and rice bran extract, cooked, DE BOLES',
    source_category: 'Cereal Grains and Pasta', category: 'pastas',
  });
  db.foods.set('41', {
    ...base, id: 'usda-41', canonical_key: 'usda-fdc-41', source_id: '41', fdc_id: 41,
    original_name: 'Vanilla extract',
    source_category: 'Spices and Herbs', category: 'otros',
  });
  db.foods.set('42', {
    ...base, id: 'usda-42', canonical_key: 'usda-fdc-42', source_id: '42', fdc_id: 42,
    original_name: 'Vanilla extract, imitation, alcohol',
    source_category: 'Spices and Herbs', category: 'otros',
  });
  db.foods.set('43', {
    ...base, id: 'usda-43', canonical_key: 'usda-fdc-43', source_id: '43', fdc_id: 43,
    original_name: 'Vanilla extract, imitation, no alcohol',
    source_category: 'Spices and Herbs', category: 'otros',
  });
  db.foods.set('44', {
    ...base, id: 'usda-44', canonical_key: 'usda-fdc-44', source_id: '44', fdc_id: 44,
    original_name: 'Vinegar, distilled',
    source_category: 'Spices and Herbs', category: 'otros',
  });
  const r = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  const skippedNames: string[] = [];
  const pendingNames: string[] = [];
  for (const [id, row] of db.foods.entries()) {
    const single = new FakeDb();
    single.foods.set(id, row);
    const one = await runReclassify({ db: single }, { dataset: 'usda_sr_legacy', dryRun: true });
    if (one.skippedNotPriority) skippedNames.push(String(row.original_name));
    if (one.stillPending) pendingNames.push(String(row.original_name));
  }
  assert.equal(r.examined, 29);
  assert.equal(r.projectedPromotions, 29, JSON.stringify({ ...r, skippedNames, pendingNames }));
  assert.equal(r.skippedNotPriority, 0, JSON.stringify(skippedNames));
});

test('reclasificación: prioriza verduras frescas, alternativas vegetales y legumbres secas', async () => {
  const db = new FakeDb();
  const base = {
    source: 'usda', source_dataset: 'usda_sr_legacy', review_status: 'pending_review',
    calories: 100, protein: 5, carbohydrates: 15, fat: 2,
    micronutrients: {}, canonical_key: 'test-key', name_es: 'Pendiente',
    source_id: 'x', id: 'usda-x', fdc_id: 1, original_language: 'en',
  };
  db.foods.set('papad', { ...base, id: 'usda-papad', source_id: 'papad', original_name: 'Papad', source_category: 'Legumes and Legume Products', category: 'otros' });
  db.foods.set('meatless', { ...base, id: 'usda-meatless', source_id: 'meatless', original_name: 'Meatballs, meatless', source_category: 'Legumes and Legume Products', category: 'otros' });
  db.foods.set('pods', { ...base, id: 'usda-pods', source_id: 'pods', original_name: 'Cowpeas, young pods with seeds, raw', source_category: 'Legumes and Legume Products', category: 'otros' });
  db.foods.set('drybeans', { ...base, id: 'usda-drybeans', source_id: 'drybeans', original_name: 'Lima beans, immature seeds, cooked, boiled, drained, without salt', source_category: 'Legumes and Legume Products', category: 'otros' });
  const result = await runReclassify({ db }, { dataset: 'usda_sr_legacy', dryRun: true });
  assert.equal(result.examined, 4);
  assert.equal(result.skippedNotPriority, 0);
  assert.equal(result.stillPending, 0);
});
