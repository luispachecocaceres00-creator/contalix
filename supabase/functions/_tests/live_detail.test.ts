import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveOffDetail, buildLiveUsdaDetail } from '../_shared/live_detail.ts';
import { classifyUsda } from '../_shared/classify.ts';
import { mapUsdaFood } from '../_shared/mapper.ts';

const nut = (id: number, amount: number) => ({ nutrient: { id }, amount });
const usda = (description: string, category: string, dataType = 'SR Legacy') => ({
  fdcId: 12345, description, dataType, foodCategory: { description: category },
  foodNutrients: [nut(1008, 52), nut(1003, 0.3), nut(1005, 14), nut(1004, 0.2)],
});

test('detalle en vivo usa el mismo nombre que el importador (aprobado)', () => {
  const d = usda('Avocados, raw, all commercial varieties', 'Fruits and Fruit Juices');
  const live = buildLiveUsdaDetail(d, 12345);
  const imp = mapUsdaFood({ fdcId: 12345, description: d.description, dataType: d.dataType, foodCategory: d.foodCategory, foodNutrients: d.foodNutrients }, 'sr_legacy');
  assert.equal(imp.kind, 'row');
  if (imp.kind === 'row') {
    assert.equal(live.displayName, imp.row.name_es);
    assert.equal(live.category, imp.row.category);
    assert.equal(live.subcategory, imp.row.subcategory);
    assert.equal(live.preparationState, imp.row.preparation_state);
  }
  assert.equal(live.displayName, 'Palta cruda');
  assert.equal(live.verified, true);
  assert.equal(live.catalogStatus, 'approved');
});

test('detalle en vivo conserva la forma de respuesta previa', () => {
  const live = buildLiveUsdaDetail(usda('Strawberries, raw', 'Fruits and Fruit Juices'), 12345);
  for (const k of ['id', 'fdcId', 'dataset', 'displayName', 'originalName', 'translationStatus', 'completenessScore',
    'completenessLevel', 'qualityScore', 'category', 'subcategory', 'variety', 'preparationState', 'preparationLabel',
    'brandName', 'isBranded', 'source', 'sourceId', 'sourceDescription', 'referenceUnit', 'referenceAmount', 'portions', 'nutrition']) {
    assert.ok(k in live, `falta ${k}`);
  }
  assert.equal(live.id, 'usda-12345');
  assert.equal(live.dataset, 'sr_legacy');
});

test('rechazados y branded en vivo NO se presentan como verificados', () => {
  const dish = buildLiveUsdaDetail(usda('Soup, miso', 'Soups, Sauces, and Gravies'), 12345);
  assert.equal(dish.verified, false);
  assert.notEqual(dish.catalogStatus, 'approved');
  assert.equal(dish.displayName, 'Soup, miso'); // sin traducción inventada
  const branded = buildLiveUsdaDetail({ ...usda('CHOCOLATE BAR', 'Candy', 'Branded'), brandOwner: 'ACME' }, 12345);
  assert.equal(branded.verified, false);
  assert.equal(branded.catalogStatus, 'pending_review');
  assert.equal(branded.displayName, 'CHOCOLATE BAR');
});

test('el clasificador del importador y el detalle coinciden en estado de aprobación', () => {
  for (const [name, cat] of [['Apples, raw, with skin', 'Fruits and Fruit Juices'], ['Honey', 'Sweets'], ['Lasagna, with meat', 'Meals, Entrees, and Side Dishes']]) {
    const c = classifyUsda({ description: name, sourceCategory: cat });
    const live = buildLiveUsdaDetail(usda(name, cat), 1);
    assert.equal(live.catalogStatus, c.status, name);
  }
});

test('OFF en vivo: producto sin datos suficientes no es verificado; con marca y categoría sí', () => {
  const ok = buildLiveOffDetail({
    product_name_es: 'Yogur natural', brands: 'Marca', lang: 'es', categories_tags: ['en:yogurts'],
    nutriments: { 'energy-kcal_100g': 60, proteins_100g: 4, carbohydrates_100g: 5, fat_100g: 3 },
  }, '7801234567890');
  assert.ok(ok);
  assert.equal(ok!.id, 'off-7801234567890');
  assert.equal(ok!.dataset, 'openfoodfacts');
  const noBrand = buildLiveOffDetail({ product_name: 'Something', lang: 'en', nutriments: { 'energy-kcal_100g': 60 } }, '7801234567890');
  assert.equal(noBrand!.verified, false);
  assert.equal(buildLiveOffDetail({ nutriments: {} }, '7801234567890'), null);
});

test('detalle-alimento no devuelve mensajes internos ni usa translator/taxonomy', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../detalle-alimento/index.ts', import.meta.url), 'utf8');
  assert.ok(!/err\.message\s*:/.test(src.replace(/console\.error\([^)]*\)/g, '')), 'no debe exponer err.message');
  assert.ok(!src.includes('translator.ts') && !src.includes('taxonomy.ts'));
  assert.ok(src.includes('live_detail.ts'));
});
