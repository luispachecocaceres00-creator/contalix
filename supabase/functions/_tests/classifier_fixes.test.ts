import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyUsda, CLASSIFIER_VERSION, DISH_INGREDIENT_EXCEPTIONS } from '../_shared/classify.ts';

const c = (description: string, sourceCategory?: string) => classifyUsda({ description, sourceCategory });

test('versión del clasificador (v39) registrada en cada resultado', () => {
  assert.equal(CLASSIFIER_VERSION, 'glossary_v39');
  assert.equal(c('Apples, raw, with skin', 'Fruits and Fruit Juices').method, 'glossary_v39');
});

// ---- Decisiones de producto PENDIENTES: se conserva el comportamiento actual (excluido). ----
// Estas categorías USDA se siguen excluyendo hasta que el propietario decida qué entra.
// El rechazo queda en food_import_log con su motivo y es reevaluable (reevaluate_rejected).
const PRODUCT_DECISION_PENDING: Array<[string, string, string]> = [
  ['avena regular/quick (no es plato; categoría Breakfast Cereals)', 'Cereals, oats, regular and quick, not fortified, dry', 'Breakfast Cereals'],
  ['avena instantánea', 'Cereals, oats, instant, fortified, plain, dry', 'Breakfast Cereals'],
  ['granola', 'Cereals ready-to-eat, granola, homemade', 'Breakfast Cereals'],
  ['miel (ingrediente; categoría Sweets)', 'Honey', 'Sweets'],
  ['azúcar granulada', 'Sugars, granulated', 'Sweets'],
  ['chocolate', 'Chocolate, dark, 70-85% cacao solids', 'Sweets'],
  ['mermeladas', 'Jams and preserves', 'Sweets'],
  ['palomitas de maíz (categoría Snacks)', 'Popcorn, air-popped', 'Snacks'],
  ['salsa marinara / de pasta lista', 'Sauce, pasta, spaghetti/marinara, ready-to-serve', 'Soups, Sauces, and Gravies'],
];
for (const [label, desc, cat] of PRODUCT_DECISION_PENDING) {
  test(`decisión de producto pendiente (sin cambio): ${label}`, () => {
    const r = c(desc, cat);
    assert.equal(r.status, 'rejected');
    assert.equal(r.reason, `categoria_excluida:${cat}`, 'el motivo conserva la categoría para poder reevaluar');
  });
}

// ---- Falsos positivos de DISH_PATTERNS corregidos (no dependen de decisiones de producto) ----
test('taco shells: producto de panadería, ya no es un plato', () => {
  const r = c('Taco shells, baked', 'Baked Products');
  assert.equal(r.status, 'approved'); assert.match(r.nameEs, /^Cascarones de taco/);
  assert.equal(r.category, 'panes');
});

test('crackers con «soup» en el paréntesis: la lista de ejemplos no cuenta como plato', () => {
  const r = c('Crackers, saltines (includes oyster, soda, soup)', 'Baked Products');
  assert.notEqual(r.status, 'rejected');
  assert.equal(r.status, 'approved'); assert.match(r.nameEs, /^Galletas saladas/);
});

test('dinner rolls y hamburger/hot dog rolls: panadería, no platos', () => {
  const a = c('Rolls, dinner, plain, commercially prepared (includes brown-and-serve)', 'Baked Products');
  const b = c('Rolls, hamburger or hot dog, plain', 'Baked Products');
  for (const r of [a, b]) { assert.equal(r.status, 'approved'); assert.match(r.nameEs, /^Panecillos/); assert.equal(r.category, 'cereales'); }
  assert.match(a.nameEs, /de cena/); assert.match(b.nameEs, /hamburguesa/);
});

test('sandwich cookies: es una galleta, no un sándwich (no debe clasificarse como plato)', () => {
  const r = c('Cookies, sandwich, with creme filling, chocolate', 'Baked Products');
  assert.equal(r.status, 'approved');
  assert.match(r.nameEs, /^Galletas tipo sándwich/);
  assert.equal(r.category, 'dulces_snacks', 'jamás comidas_preparadas');
});

test('cottonseed meal: ya no se rechaza como plato; queda pendiente por término sin traducir', () => {
  const r = c('Seeds, cottonseed meal, partially defatted (glandless)', 'Nut and Seed Products');
  assert.equal(r.status, 'pending_review');
  assert.ok(r.unknownTerms.includes('cottonseed meal'));
});

test('salad dressing: ya no se rechaza como plato; pendiente por tipo de aderezo sin traducir', () => {
  const a = c('Salad dressing, mayonnaise, regular', 'Fats and Oils');
  const b = c('Salad dressing, italian dressing, commercial, regular', 'Fats and Oils');
  for (const r of [a, b]) { assert.equal(r.status, 'pending_review'); assert.notEqual(r.reason, 'receta_o_plato_preparado'); }
  assert.ok(a.unknownTerms.includes('mayonnaise'));
});

// ---- Los platos reales SIGUEN rechazados ----
for (const [d, cat] of [
  ['Soup, miso', 'Legumes and Legume Products'], ['Lasagna with meat sauce', 'Meals, Entrees, and Side Dishes'],
  ['Chicken salad', 'Poultry Products'], ['Beef stew', 'Beef Products'], ['Pizza, cheese', 'Pizza'],
  ['Sandwich, ham and cheese', 'Sandwiches'], ['Hamburger, single patty, plain', 'Sandwiches'],
  ['Taco, beef, hard shell', 'Mexican'], ['Burrito, bean and cheese', 'Mexican'], ['Chicken noodle soup, canned', 'Soups'],
  ['Macaroni and cheese dinner, frozen', 'Frozen'], ['Chili con carne meal, microwave', 'Frozen'],
] as Array<[string, string]>) {
  test(`plato real sigue rechazado: ${d}`, () => {
    const r = c(d, cat);
    assert.equal(r.status, 'rejected'); assert.ok(r.reason);
  });
}

test('el texto entre paréntesis no oculta un plato que está fuera del paréntesis', () => {
  assert.equal(c('Chicken soup (includes noodle)').status, 'rejected');
  assert.equal(c('Beef stew (canned)').status, 'rejected');
});

test('las excepciones a platos son una lista cerrada, justificada y no vacía', () => {
  assert.ok(DISH_INGREDIENT_EXCEPTIONS.length >= 5);
  for (const e of DISH_INGREDIENT_EXCEPTIONS) assert.ok(e.why.length > 10);
});

test('alimentos básicos siguen aprobándose igual (sin regresión)', () => {
  for (const [d, cat, re] of [
    ['Beef, ground, 85% lean meat / 15% fat, raw', 'Beef Products', /^Carne molida/],
    ['Lentils, raw', 'Legumes and Legume Products', /^Lentejas/],
    ['Rice, brown, long-grain, cooked', 'Cereal Grains and Pasta', /^Arroz/],
    ['Mayonnaise, regular', 'Fats and Oils', /^Mayonesa/],
  ] as Array<[string, string, RegExp]>) {
    const r = c(d, cat); assert.equal(r.status, 'approved', d); assert.match(r.nameEs, re);
  }
});
