import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyUsda, collapseRepeatedWords } from '../_shared/classify.ts';

const c = (description: string, sourceCategory?: string) => classifyUsda({ description, sourceCategory });

// Casos de la auditoría: [descripción USDA, categoría, nombre esperado, motivo]
const AUDIT_CASES: Array<[string, string, string]> = [
  ['Egg, white, raw, fresh', 'Dairy and Egg Products', 'Clara de huevo cruda'], // sin «cruda cruda»
  ['Soy sauce made from soy and wheat (shoyu)', 'Legumes and Legume Products', 'Salsa de soya (tipo shoyu)'], // sin «tipa»
  ['Grapes, red or green (European type, such as Thompson seedless), raw', 'Fruits and Fruit Juices', 'Uva roja o verde, tipo europeo cruda'],
  ['Spaghetti, whole-wheat, cooked', 'Cereal Grains and Pasta', 'Espaguetis integrales cocidos'],
  ['Beans, kidney, red, mature seeds, canned', 'Legumes and Legume Products', 'Porotos kidney rojos en conserva'],
  ['Peanut butter, smooth style', 'Nut and Seed Products', 'Crema de maní (estilo suave)'], // sin «estila»
  ['Beef, round, top round, separable lean only, trimmed to 0" fat, raw', 'Beef Products', 'Posta rosada de vacuno, solo magro, cruda'],
];
for (const [d, cat, es] of AUDIT_CASES) {
  test(`traducción (auditoría): ${d}`, () => {
    const r = c(d, cat);
    assert.equal(r.status, 'approved');
    assert.equal(r.nameEs, es);
  });
}

// Vocabulario chileno como nombre principal; el término regional previo sigue siendo buscable.
const CHILEAN: Array<[string, string, string, string]> = [
  ['Avocados, raw, all commercial varieties', 'Fruits and Fruit Juices', 'Palta cruda', 'aguacate'],
  ['Strawberries, raw', 'Fruits and Fruit Juices', 'Frutilla cruda', 'fresa'],
  ['Peanuts, all types, raw', 'Nut and Seed Products', 'Maní crudo', 'cacahuate'],
  ['Peas, green, raw', 'Vegetables and Vegetable Products', 'Arvejas crudas', 'guisantes'],
  ['Beans, kidney, all types, mature seeds, cooked, boiled', 'Legumes and Legume Products', 'Porotos kidney cocidos', 'frijoles'],
];
for (const [d, cat, es, syn] of CHILEAN) {
  test(`vocabulario chileno primario + sinónimo buscable: ${d}`, () => {
    const r = c(d, cat);
    assert.equal(r.status, 'approved');
    assert.equal(r.nameEs, es);
    assert.ok((r.synonyms ?? []).includes(syn), `falta sinónimo ${syn}: ${r.synonyms}`);
  });
}

test('collapseRepeatedWords: solo colapsa palabras de estado repetidas', () => {
  assert.equal(collapseRepeatedWords('Clara de huevo cruda cruda'), 'Clara de huevo cruda');
  assert.equal(collapseRepeatedWords('Naranja Cara Cara cruda'), 'Naranja Cara Cara cruda');
  assert.equal(collapseRepeatedWords('Camu camu crudo'), 'Camu camu crudo');
});

test('ningún nombre primario aprobado repite palabras de estado consecutivas', () => {
  const sample: Array<[string, string]> = [...AUDIT_CASES, ...CHILEAN].map(([d, cat]) => [d, cat]);
  for (const [d, cat] of sample) {
    const n = c(d, cat).nameEs ?? '';
    assert.ok(!/\b(cruda|crudo|cocida|cocido|crudas|crudos|cocidas|cocidos)\s+\1\b/i.test(n), n);
  }
});

test('tipo/estilo no se flexionan como adjetivos', () => {
  for (const [d, cat] of AUDIT_CASES) {
    const n = c(d, cat).nameEs ?? '';
    assert.ok(!/\b(tipa|tipas|estila|estilas)\b/i.test(n), n);
  }
});
