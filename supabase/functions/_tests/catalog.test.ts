import test from 'node:test';
import assert from 'node:assert/strict';
import { extractNutrition, convert } from '../_shared/nutrients.ts';
import { classifyUsda } from '../_shared/classify.ts';
import { HEADS } from '../_shared/glossary.ts';
import { checkQuality } from '../_shared/quality.ts';
import { mapUsdaFood } from '../_shared/mapper.ts';
import { buildPortions } from '../_shared/portions.ts';
import { mapOffProduct } from '../_shared/off.ts';
import { mapCatalogRow, parseSearchBody } from '../_shared/catalog_api.ts';

// ---------- fixtures con la forma real de USDA (formato "full") ----------
const nut = (id: number, number: string, unitName: string, amount: number) =>
  ({ nutrient: { id, number, name: 'x', unitName }, amount });

const chickenBreast = {
  fdcId: 171477, description: 'Chicken, broilers or fryers, breast, meat only, raw', dataType: 'SR Legacy',
  publicationDate: '4/1/2019', foodCategory: { description: 'Poultry Products' },
  foodNutrients: [
    nut(1008, '208', 'kcal', 120), nut(1003, '203', 'g', 22.5), nut(1004, '204', 'g', 2.62), nut(1005, '205', 'g', 0),
    nut(1087, '301', 'mg', 5), nut(1089, '303', 'mg', 0.37), nut(1093, '307', 'mg', 45),
    nut(1253, '601', 'mg', 58), nut(1178, '418', 'µg', 0.21),
    nut(1114, '328', 'µg', 0.1), nut(1190, '435', 'µg', 4),
  ],
  foodPortions: [{ gramWeight: 174, amount: 1, measureUnit: { name: 'breast' }, modifier: 'bone and skin removed' }],
};

// ===================== 9/11. Nutrientes =====================
test('nutrientes: 0 real se conserva y ausente NO se vuelve 0', () => {
  const r = extractNutrition(chickenBreast.foodNutrients);
  assert.equal(r.macros.carbohydrates, 0);           // cero real
  assert.equal('fiber' in r.macros, false);          // ausente: no existe la clave
  assert.equal('vitaminC' in r.micronutrients, false);
  assert.ok(r.missing.includes('fiber'));
});

test('nutrientes: conversión de unidades', () => {
  assert.equal(convert(1000, 'mg', 'g'), 1);
  assert.equal(convert(2, 'g', 'mg'), 2000);
  assert.equal(convert(500, 'ug', 'mg'), 0.5);
  assert.ok(Math.abs(convert(418.4, 'kj', 'kcal')! - 100) < 1e-9);
  assert.equal(convert(80, 'iu', 'ug', 40), 2);
  assert.equal(convert(5, 'g', 'kcal'), undefined);   // no convertible: no inventa
});

test('nutrientes: energía kcal > kJ > Atwater', () => {
  const kj = extractNutrition([nut(1062, '268', 'kJ', 418.4)]);
  assert.equal(kj.energySource, 'kj'); assert.ok(Math.abs(kj.calories! - 100) < 0.01);
  const at = extractNutrition([nut(2047, '957', 'kcal', 77.5)]);
  assert.equal(at.energySource, 'atwater'); assert.equal(at.calories, 77.5);
  const both = extractNutrition([nut(1008, '208', 'kcal', 50), nut(1062, '268', 'kJ', 999)]);
  assert.equal(both.calories, 50); assert.equal(both.energySource, 'measured');
  assert.equal(extractNutrition([]).calories, undefined);
});

test('nutrientes: folato prefiere DFE y respalda con total; vitamina D en UI se convierte', () => {
  assert.equal(extractNutrition([nut(1190, '435', 'µg', 100), nut(1177, '417', 'µg', 60)]).micronutrients.vitaminB9, 100);
  assert.equal(extractNutrition([nut(1177, '417', 'µg', 60)]).micronutrients.vitaminB9, 60);
  assert.equal(extractNutrition([nut(1110, '324', 'IU', 80)]).micronutrients.vitaminD, 2);
});

test('nutrientes: formato abridged (nutrientId/value) y por número', () => {
  const r = extractNutrition([
    { nutrientId: 1003, value: 9.02, unitName: 'G' }, { number: '204', amount: 0.38, unitName: 'G' },
    { nutrientId: 1093, value: 0.006, unitName: 'G' },       // 6 mg expresado en g
  ]);
  assert.equal(r.macros.protein, 9.02); assert.equal(r.macros.fat, 0.38);
  assert.equal(r.micronutrients.sodium, 6);
});

// ===================== 4/5. Traducción, variedades, preparaciones =====================
test('clasificador: nombres en español, estado y variedad', () => {
  const c = classifyUsda({ description: 'Beans, black, mature seeds, cooked, boiled, without salt' });
  assert.equal(c.status, 'approved'); assert.equal(c.nameEs, 'Frijoles negros cocidos (sin sal)');
  assert.equal(c.preparationState, 'cooked'); assert.equal(c.variety, 'Negros');
  assert.ok(c.synonyms.includes('frijoles'));
});

test('clasificador: pendientes cotidianos de frutas, verduras, bebidas y aceites', () => {
  const cases: Array<[string, string]> = [
    ['Mushroom, white, exposed to ultraviolet light, raw', 'Champiñones'],
    ['Mushrooms, canned, drained solids', 'Champiñones'],
    ['Fennel, bulb, raw', 'Hinojo'],
    ['Broccoli, flower clusters, raw', 'Brócoli'],
    ['Onions, spring or scallions (includes tops and bulb), raw', 'Cebollín'],
    ['Lemon grass (citronella), raw', 'Hierba limón'],
    ['Acerola, (west indian cherry), raw', 'Acerola'],
    ['Currants, european black, raw', 'Grosella'],
    ['Beverages, carbonated, grape soda', 'Gaseosa de uva'],
    ['Carbonated beverage, cream soda', 'Gaseosa de crema'],
    ['Beverages, carbonated, SPRITE, lemon-lime, without caffeine', 'Refresco de limón y lima'],
    ['Beverages, fruit juice drink, greater than 3% fruit juice', 'Bebida de jugo de fruta'],
    ['Oil, vegetable, soybean, refined', 'Aceite'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
  }
});

test('clasificador: pendientes comunes adicionales del USDA', () => {
  const descriptions = [
    'Beef, ground, 93% lean meat /7% fat, patty, cooked, pan-broiled',
    'Pork, fresh, blade, (chops), boneless, separable lean and fat, cooked, broiled',
    'Sausage, pork, chorizo, link or ground, raw',
    'Vinegar, cider',
    'Vinegar, distilled',
    'Vinegar, red wine',
    'Butter oil, anhydrous',
    'Milk, indian buffalo, fluid',
    'Potato pancakes',
    'Seeds, sesame butter, tahini, from raw and stone ground kernels',
    'Fish, surimi',
    'Mollusks, whelk, unspecified, cooked, moist heat',
    'Yogurt, fruit, low fat, 11g protein/8 oz',
  ];
  for (const description of descriptions) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.length > 2, description);
  }
});

test('clasificador: bebidas comerciales y panadería cotidiana', () => {
  const descriptions = [
    'Beverages, OCEAN SPRAY, Cran Cherry',
    'Beverages, OCEAN SPRAY, Light Cranberry and Raspberry Flavored Juice',
    'Beverages, V8 V-FUSION Juices, Peach Mango',
    'Beverages, V8 V-FUSION Juices, Strawberry Banana',
    'Beverages, OVALTINE, chocolate malt powder',
    'Beverages, OVALTINE, Classic Malt powder',
    'Beverages, PEPSICO QUAKER, Gatorade G2, low calorie',
    'Beverages, Whiskey sour mix, bottled',
    'Onion rings, breaded, par fried, frozen, prepared, heated in oven',
    'Glutino, Gluten Free Wafers, Lemon Flavored',
    'Martha White Foods, Martha White\'s Buttermilk Biscuit Mix, dry',
    'Martha White Foods, Martha White\'s Chewy Fudge Brownie Mix, dry',
    'Continental Mills, Krusteaz Almond Poppyseed Muffin Mix, Artificially Flavored, dry',
    'George Weston Bakeries, Brownberry Sage and Onion Stuffing Mix, dry',
    'Cake, pudding-type, carrot, dry mix',
    'Bread, roll, Mexican, bollilo',
    'Tortillas, ready-to-bake or -fry, flour, without added calcium',
    'Cookies, gluten-free, chocolate wafer',
    'Crackers, flavored, fish-shaped',
    'Pastry, Pastelitos de Guava (guava pastries)',
    'Bagels, plain, unenriched, without calcium propionate(includes onion, poppy, sesame)',
    'English muffins, plain, enriched, without calcium propionate(includes sourdough)',
    'Bread, protein, (includes gluten), toasted',
  ];
  for (const description of descriptions) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.length > 2, description);
  }
});

test('clasificador: pendientes adicionales de bebidas, carnes, frutas y verduras', () => {
  const descriptions = [
    'Beverages, Energy drink, AMP',
    'Beverages, Energy drink, VAULT, citrus flavor',
    'Beverages, THE COCA-COLA COMPANY, NOS energy drink, Original, grape, loaded cherry, charged citrus, fortified with vitamins B6 and B12',
    'Beverages, water, bottled, non-carbonated, EVIAN',
    'Beverages, chocolate almond milk, unsweetened, shelf-stable, fortified with vitamin D2 and E',
    'Ruby Red grapefruit juice blend (grapefruit, grape, apple), OCEAN SPRAY, bottled, with added vitamin C',
    'Pasta, whole grain, 51% whole wheat, remaining enriched semolina, cooked (Includes foods for USDA\'s Food Distribution Program)',
    'Pasta, whole grain, 51% whole wheat, remaining enriched semolina, dry (Includes foods for USDA\'s Food Distribution Program)',
    'Apricots, canned, extra light syrup pack, with skin, solids and liquids (Includes foods for USDA\'s Food Distribution Program)',
    'Pears, canned, extra light syrup pack, solids and liquids (Includes foods for USDA\'s Food Distribution Program)',
    'Crustaceans, spiny lobster',
    'HORMEL ALWAYS TENDER, Boneless Pork Loin, Fresh Pork',
    'HORMEL ALWAYS TENDER, Center Cut Chops, Fresh Pork',
    'Oscar Mayer, Smokies Sausage Little Cheese (pork, turkey)',
    'Oscar Mayer, Wieners (beef franks)',
    'KRAFT CHEEZ WHIZ Pasteurized Process Cheese Sauce',
    'Tree fern, cooked, with salt',
    'Poi',
    'Pumpkin pie mix, canned',
    'Tomato products, canned, paste, without salt added (Includes foods for USDA\'s Food Distribution Program)',
    'Beef, variety meats and by-products, liver, cooked',
  ];
  for (const description of descriptions) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.length > 2, description);
  }
});

test('clasificador: estados y variantes explícitas de pescados, frutas y carnes', () => {
  const descriptions = [
    'Crustaceans, crab, alaska king, imitation, made from surimi',
    'Crustaceans, shrimp, mixed species, imitation, made from surimi',
    'Mollusks, scallop, mixed species, imitation, made from surimi',
    'Fish, mackerel, salted',
    'Fish, sardine, Pacific, canned in tomato sauce, drained solids with bone',
    'Raisins, dark, seedless (Includes foods for USDA\'s Food Distribution Program)',
    'HORMEL ALWAYS TENDER, Pork Loin Filets, Lemon Garlic-Flavored',
    'HORMEL ALWAYS TENDER, Pork Tenderloin, Peppercorn-Flavored',
    'HORMEL ALWAYS TENDER, Pork Tenderloin, Teriyaki-Flavored',
    'Pork, pickled pork hocks',
    'Beef, bologna, reduced sodium',
    'Beef, cured, luncheon meat, jellied',
    'Beef, cured, pastrami',
    'Turkey breast, low salt, prepackaged or deli, luncheon meat',
    'Quail, cooked, total edible',
    'Turkey, diced, light and dark meat, seasoned',
  ];
  for (const description of descriptions) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.length > 2, description);
  }
});

test('clasificador: crudo ≠ cocido ≠ conserva (distinto estado y nombre)', () => {
  const raw = classifyUsda({ description: 'Lentils, raw' });
  const cooked = classifyUsda({ description: 'Lentils, mature seeds, cooked, boiled, without salt' });
  const canned = classifyUsda({ description: 'Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained solids' });
  assert.equal(raw.preparationState, 'dry_raw'); assert.equal(cooked.preparationState, 'cooked');
  assert.equal(canned.preparationState, 'canned_drained');
  assert.notEqual(raw.nameEs, cooked.nameEs);
});

test('clasificador: cortes reconocibles (pechuga, osobuco, chuleta, molleja)', () => {
  assert.match(classifyUsda({ description: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted' }).nameEs, /^Pechuga de pollo/);
  const oso = classifyUsda({ description: 'Beef, shank crosscuts, separable lean only, trimmed to 1/8" fat, select, raw' });
  assert.match(oso.nameEs, /^Osobuco de vacuno/); assert.ok(oso.synonyms.includes('osobuco'));
  const chu = classifyUsda({ description: 'Pork, fresh, loin, center rib (chops or roasts), bone-in, separable lean and fat, raw' });
  assert.match(chu.nameEs, /^Chuleta de cerdo/);
  assert.match(classifyUsda({ description: 'Chicken, gizzard, all classes, raw' }).nameEs, /^Molleja de pollo/);
});

test('clasificador: nuevos cortes habituales de vacuno y cerdo', () => {
  const cases: Array<[string, RegExp]> = [
    ['Beef, brisket, separable lean and fat, raw', /^Pecho de vacuno/],
    ['Beef, chuck, separable lean only, raw', /^Aguja de vacuno/],
    ['Beef, rib eye steak, separable lean and fat, raw', /^Entrecot de vacuno/],
    ['Beef, sirloin, separable lean only, raw', /^Solomillo de vacuno/],
    ['Beef, flank, separable lean and fat, raw', /^Falda de vacuno/],
    ['Beef, skirt steak, separable lean and fat, raw', /^Entraña de vacuno/],
    ['Pork, fresh, belly, separable lean and fat, raw', /^Panceta de cerdo/],
    ['Pork, fresh, jowl, separable lean and fat, raw', /^Papada de cerdo/],
    ['Pork, fresh, hock, separable lean and fat, raw', /^Codillo de cerdo/],
    ['Pork, fresh, feet, raw', /^Manitas de cerdo/],
    ['Lamb, domestic, rack, separable lean and fat, raw', /^Carré de cordero/],
    ['Lamb, domestic, breast, separable lean and fat, raw', /^Pecho de cordero/],
    ['Lamb, domestic, neck, separable lean and fat, raw', /^Cuello de cordero/],
    ['Veal, leg, separable lean and fat, raw', /^Pierna de ternera/],
    ['Veal, loin, separable lean and fat, raw', /^Lomo de ternera/],
    ['Duck, domesticated, breast, meat only, raw', /^Pechuga de pato/],
    ['Duck, domesticated, leg, meat only, raw', /^Pierna de pato/],
    ['Goose, domesticated, breast, meat only, raw', /^Pechuga de ganso/],
    ['Rabbit, domesticated, leg, raw', /^Pierna de conejo/],
    ['Goat, leg, raw', /^Pierna de cabra/],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.match(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('clasificador: cortes adicionales de pollo y pavo', () => {
  const cases: Array<[string, RegExp]> = [
    ['Chicken, broilers or fryers, tenderloin, meat only, raw', /^Solomillo de pollo/],
    ['Chicken, broilers or fryers, tenders, meat only, raw', /^Solomillo de pollo/],
    ['Chicken, broilers or fryers, back, meat only, raw', /^Espalda de pollo/],
    ['Turkey, neck, meat only, raw', /^Cuello de pavo/],
    ['Turkey, skin, raw', /^Piel de pavo/],
    ['Turkey, ground, raw', /^Pavo molido/],
    ['Turkey, giblets, raw', /^Menudencias de pavo/],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.match(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('clasificador: cortes de aves silvestres', () => {
  const cases: Array<[string, RegExp]> = [
    ['Pheasant, breast, raw', /^Pechuga de faisán/],
    ['Pheasant, leg, raw', /^Pierna de faisán/],
    ['Guinea fowl, breast, raw', /^Pechuga de gallina de Guinea/],
    ['Guinea fowl, leg, raw', /^Pierna de gallina de Guinea/],
    ['Partridge, breast, raw', /^Pechuga de perdiz/],
    ['Partridge, leg, raw', /^Pierna de perdiz/],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.match(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('clasificador: verdura fresca "snap beans" NO es legumbre seca', () => {
  const c = classifyUsda({ description: 'Beans, snap, green, raw' });
  assert.equal(c.preparationState, 'raw');
});

test('clasificador: recetas y platos se rechazan', () => {
  for (const d of ['Lasagna with meat sauce', 'Soup, chicken noodle, canned', 'Pizza, cheese', 'Chicken salad']) {
    assert.equal(classifyUsda({ description: d }).status, 'rejected', d);
  }
  const chocolateCake = classifyUsda({ description: 'Cake, chocolate' });
  assert.equal(chocolateCake.status, 'approved');
  assert.equal(chocolateCake.nameEs, 'Pastel de chocolate');
  assert.equal(classifyUsda({ description: 'Anything', sourceCategory: 'Fast Foods' }).status, 'rejected');
  // "salad or cooking" describe un aceite, no una ensalada
  assert.equal(classifyUsda({ description: 'Oil, olive, salad or cooking' }).nameEs, 'Aceite de oliva');
});

test('clasificador: lo desconocido NO se adivina → pending_review con términos', () => {
  const c = classifyUsda({ description: 'Beans, black, mature seeds, cooked, boiled, with mystery additive' });
  assert.equal(c.status, 'pending_review'); assert.deepEqual(c.unknownTerms, ['with mystery additive']);
  const h = classifyUsda({ description: 'Frobnicator, raw' });
  assert.equal(h.status, 'pending_review'); assert.equal(h.reason, 'cabeza_desconocida');
  // sin estado de preparación no se aprueba
  assert.equal(classifyUsda({ description: 'Chickpeas (garbanzo beans, bengal gram), mature seeds' }).status, 'pending_review');
});

test('clasificador: ningún nombre aprobado contiene palabras en inglés', () => {
  const samples = [
    'Lentils, raw', 'Apples, raw, with skin', 'Milk, whole, 3.25% milkfat, with added vitamin D', 'Fish, salmon, Atlantic, farmed, raw',
    'Nuts, almonds, dry roasted, without salt added', 'Egg, whole, cooked, hard-boiled', 'Rice, brown, long-grain, cooked',
    'Cheese, cheddar', 'Bread, whole-wheat, commercially prepared', 'Frankfurter, beef, heated', 'Mushrooms, white, raw',
    'Potatoes, flesh and skin, baked', 'Pasta, cooked, enriched, without added salt',
  ];
  const english = /\b(raw|cooked|boiled|with|without|skin|whole|the|and|only|fresh|dry|roasted|baked|white|black|red|green)\b/i;
  for (const d of samples) {
    const c = classifyUsda({ description: d });
    assert.equal(c.status, 'approved', d);
    assert.doesNotMatch(c.nameEs, english, `${d} → ${c.nameEs}`);
  }
});

test('clasificador: determinista (misma entrada, misma salida)', () => {
  const a = classifyUsda({ description: 'Lentils, raw' }); const b = classifyUsda({ description: 'Lentils, raw' });
  assert.deepEqual(a, b);
});

// ===================== Calidad =====================
test('calidad: energía incoherente, macros imposibles y datos faltantes', () => {
  assert.equal(checkQuality({ calories: 120, macros: { protein: 22.5, carbohydrates: 0, fat: 2.6 }, micronutrients: {} }).ok, true);
  assert.ok(checkQuality({ calories: 900, macros: { protein: 1, carbohydrates: 1, fat: 1 }, micronutrients: {} }).issues.includes('energia_incoherente_con_macros'));
  assert.ok(checkQuality({ calories: 100, macros: { protein: 120, carbohydrates: 0, fat: 0 }, micronutrients: {} }).fatal.length > 0);
  assert.ok(checkQuality({ macros: { protein: 20, carbohydrates: 0, fat: 2 }, micronutrients: {} }).issues.includes('falta_energia'));
  assert.ok(checkQuality({ calories: 50, macros: { protein: 20, carbohydrates: 40, fat: 60 }, micronutrients: {} }).issues.includes('macros_suman_mas_de_100g'));
});

// ===================== Mapper =====================
test('mapper: fila completa, trazabilidad y estado aprobado', () => {
  const o = mapUsdaFood(chickenBreast as any, 'sr_legacy');
  assert.equal(o.kind, 'row'); if (o.kind !== 'row') return;
  const r = o.row as any;
  assert.equal(o.status, 'approved');
  assert.equal(r.id, 'usda-171477'); assert.equal(r.fdc_id, 171477); assert.equal(r.source_dataset, 'usda_sr_legacy');
  assert.equal(r.original_name, 'Chicken, broilers or fryers, breast, meat only, raw');
  assert.equal(r.source_publication_date, '2019-04-01');
  assert.equal(r.verification_level, 'auto_rules');          // nunca "curated" automáticamente
  assert.equal(r.carbohydrates, 0); assert.equal(r.fiber, null);
  assert.equal(r.micronutrients.sodium, 45); assert.equal(r.micronutrients.vitaminB9, 4);
  assert.equal(r.micronutrients.cholesterol, 58);
  assert.ok(r.portions.some((p: any) => p.grams === 174 && /pechuga/.test(p.label)));
});

test('mapper: normaliza familias internas a las 25 categorías visibles', () => {
  const samples: Array<[string, string, string]> = [
    ['Chicken, broilers or fryers, breast, meat only, raw', 'Poultry Products', 'aves'],
    ['Turkey, whole, meat only, raw', 'Poultry Products', 'aves'],
    ['Rice, brown, long-grain, cooked', 'Cereal Grains and Pasta', 'cereales_granos'],
    ['Mushrooms, white, raw', 'Vegetables and Vegetable Products', 'verduras'],
  ];
  for (const [description, category, expected] of samples) {
    const out = mapUsdaFood({ ...chickenBreast, description, foodCategory: { description: category } } as any, 'sr_legacy');
    assert.equal(out.kind, 'row', description);
    if (out.kind === 'row') assert.equal(out.row.category, expected, description);
  }
});

test('clasificador: amplía alimentos habituales de lácteos, carnes, granos y despensa', () => {
  const samples: Array<[string, string]> = [
    ['Cream, fluid, heavy whipping', 'lacteos'],
    ['Kefir, plain', 'lacteos'],
    ['Bison, ground, raw', 'carnes'],
    ['Venison, deer, raw', 'carnes'],
    ['Liver, raw', 'carnes'],
    ['Corn, dry, whole kernel', 'cereales_granos'],
    ['Wheat, hard red winter', 'cereales_granos'],
    ['Olive oil, salad or cooking', 'aceites_grasas'],
    ['Coffee, brewed', 'cafe_te_vegetales'],
    ['Vinegar, cider', 'salsas_condimentos'],
    ['Mayonnaise', 'salsas_condimentos'],
    ['Chocolate, dark', 'dulces_snacks'],
  ];
  for (const [description, expected] of samples) {
    const out = mapUsdaFood({ ...chickenBreast, description, foodCategory: { description: '' } } as any, 'sr_legacy');
    assert.equal(out.kind, 'row', description);
    if (out.kind === 'row') assert.equal(out.row.category, expected, description);
  }
});

test('glosario: huevas y caviar', () => {
  const cases: Array<[string, string]> = [
    ['Fish roe', 'Huevas de pescado'],
    ['Caviar', 'Caviar'],
    ['Salmon roe', 'Huevas de salmón'],
    ['Cod roe', 'Huevas de bacalao'],
    ['Lumpfish roe', 'Huevas de lumpo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: especias tradicionales internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Spices, asafoetida', 'Asafétida'],
    ['Spices, ajwain', 'Ajwain (semillas de carom)'],
    ['Spices, nigella seed', 'Nigella (comino negro)'],
    ['Spices, mace', 'Macis'],
    ['Spices, juniper berries', 'Bayas de enebro'],
    ['Spices, pink peppercorn', 'Pimienta rosa'],
    ['Spices, Sichuan pepper', 'Pimienta de Sichuan'],
    ['Spices, black cardamom', 'Cardamomo negro'],
    ['Spices, green cardamom', 'Cardamomo verde'],
    ['Spices, zaatar', 'Zaatar'],
    ['Spices, garam masala', 'Garam masala'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});

test('glosario: cremas untables de frutos secos y frutas', () => {
  const cases: Array<[string, string]> = [
    ['Almond butter', 'Crema de almendras'],
    ['Cashew butter', 'Crema de anacardos'],
    ['Sunflower seed butter', 'Crema de semillas de girasol'],
    ['Hazelnut cocoa spread', 'Crema de avellanas y cacao'],
    ['Apple butter', 'Mantequilla de manzana'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'dulces_snacks', description);
  }
});

test('glosario: snacks salados internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Rice cakes', 'Tortitas de arroz'],
    ['Tortilla chips', 'Totopos'],
    ['Plantain chips', 'Chips de plátano'],
    ['Pita chips', 'Chips de pan pita'],
    ['Corn chips', 'Chips de maíz'],
    ['Pork rinds', 'Chicharrones'],
    ['Seaweed snack', 'Snack de algas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, description === 'Rice cakes' ? 'cereales' : 'dulces_snacks', description);
  }
});

test('glosario: carnes de mamíferos internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Camel, raw', 'Camello crudo'],
    ['Horse, raw', 'Caballo crudo'],
    ['Yak, raw', 'Yak crudo'],
    ['Llama, raw', 'Llama cruda'],
    ['Alpaca, raw', 'Alpaca cruda'],
    ['Moose, raw', 'Alce crudo'],
    ['Antelope, raw', 'Antílope crudo'],
    ['Water buffalo, raw', 'Búfalo de agua crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('glosario: postres internacionales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Baklava', 'Baklava'],
    ['Tiramisu', 'Tiramisú'],
    ['Panna cotta', 'Panna cotta'],
    ['Creme brulee', 'Crème brûlée'],
    ['Mochi', 'Mochi'],
    ['Tres leches cake', 'Pastel de tres leches'],
    ['Pavlova', 'Pavlova'],
    ['Rice pudding', 'Arroz con leche'],
    ['Bread pudding', 'Budín de pan'],
    ['Cannoli', 'Cannoli'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'dulces_snacks', description);
  }
});

test('glosario: variedades de lentejas por color', () => {
  const cases: Array<[string, string]> = [
    ['Lentils, red, dry', 'Lentejas rojas secas (crudas)'],
    ['Lentils, green, dry', 'Lentejas verdes secas (crudas)'],
    ['Lentils, black, dry', 'Lentejas negras secas (crudas)'],
    ['Lentils, yellow, dry', 'Lentejas amarillas secas (crudas)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'legumbres', description);
  }
});

test('glosario: cafés, tés e infusiones internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Espresso', 'Café espresso'],
    ['Cappuccino', 'Capuchino'],
    ['Cafe latte', 'Café latte'],
    ['Matcha', 'Té matcha'],
    ['Yerba mate', 'Yerba mate'],
    ['Chai tea', 'Té chai'],
    ['Kombucha', 'Kombucha'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'bebidas', description);
  }
});

test('glosario: leches de distintas especies', () => {
  const cases: Array<[string, string]> = [
    ['Milk, goat', 'Leche de cabra'],
    ['Milk, sheep', 'Leche de oveja'],
    ['Milk, buffalo', 'Leche de búfala'],
    ['Milk, camel', 'Leche de camella'],
    ['Lactose-free milk', 'Leche sin lactosa'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: yogures y lácteos fermentados internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Yogurt, Greek', 'Yogur griego'],
    ['Skyr', 'Skyr'],
    ['Labneh', 'Labneh'],
    ['Yogurt, drinkable', 'Yogur bebible'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: bebidas vegetales alternativas', () => {
  const cases: Array<[string, string]> = [
    ['Coconut milk beverage', 'Bebida de coco'],
    ['Cashew milk', 'Bebida de castaña de cajú'],
    ['Pea milk', 'Bebida de guisante'],
    ['Hemp milk', 'Bebida de cáñamo'],
    ['Flax milk', 'Bebida de linaza'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'bebidas', description);
  }
});

test('glosario: jugos de frutas y verduras internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Pineapple juice', 'Jugo de piña'],
    ['Cranberry juice', 'Jugo de arándano rojo'],
    ['Grapefruit juice', 'Jugo de pomelo'],
    ['Pomegranate juice', 'Jugo de granada'],
    ['Mango juice', 'Jugo de mango'],
    ['Guava juice', 'Jugo de guayaba'],
    ['Carrot juice', 'Jugo de zanahoria'],
    ['Beet juice', 'Jugo de betabel'],
    ['Prune juice', 'Jugo de ciruela pasa'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'bebidas', description);
  }
});

test('glosario: panes y bollería internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Bread, pita', 'Pan pita'],
    ['Bread, naan', 'Pan naan'],
    ['Bread, focaccia', 'Focaccia'],
    ['Bread, ciabatta', 'Pan ciabatta'],
    ['Bagels', 'Bagel'],
    ['Croissant', 'Cruasán'],
    ['Brioche', 'Pan brioche'],
    ['Sourdough bread', 'Pan de masa madre'],
    ['Tortillas, ready-to-bake or -fry, flour', 'Tortilla de harina'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'cereales', description);
  }
});

test('glosario: huevos de aves distintas de la gallina', () => {
  const cases: Array<[string, string]> = [
    ['Egg, duck, whole, fresh, raw', 'Huevo de pato entero crudo'],
    ['Egg, quail, whole, fresh, raw', 'Huevo de codorniz entero crudo'],
    ['Egg, goose, whole, fresh, raw', 'Huevo de ganso entero crudo'],
    ['Egg, turkey, whole, fresh, raw', 'Huevo de pavo entero crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'huevos', description);
  }
});

test('glosario: variedades internacionales de quesos', () => {
  const cases: Array<[string, string]> = [
    ['Cheese, halloumi', 'Queso halloumi'],
    ['Cheese, mascarpone', 'Queso mascarpone'],
    ['Cheese, quark', 'Queso quark'],
    ['Cheese, cotija', 'Queso cotija'],
    ['Cheese, Oaxaca', 'Queso Oaxaca'],
    ['Cheese, panela', 'Queso panela'],
    ['Cheese, asadero', 'Queso asadero'],
    ['Cheese, manchego', 'Queso manchego'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: salsas y condimentos internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Worcestershire sauce', 'Salsa inglesa'],
    ['Fish sauce', 'Salsa de pescado'],
    ['Oyster sauce', 'Salsa de ostras'],
    ['Hoisin sauce', 'Salsa hoisin'],
    ['Teriyaki sauce', 'Salsa teriyaki'],
    ['Sriracha', 'Salsa sriracha'],
    ['Gochujang', 'Pasta de chile gochujang'],
    ['Chutney', 'Chutney'],
    ['Guacamole', 'Guacamole'],
    ['Tzatziki', 'Salsa tzatziki'],
    ['Chimichurri', 'Chimichurri'],
    ['Aioli', 'Alioli'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'salsas_condimentos', description);
  }
});

test('glosario: granos tradicionales y variedades de fideos', () => {
  const cases: Array<[string, string]> = [
    ['Rice, wild, raw', 'Arroz silvestre seco (crudo)'],
    ['Farro, dry', 'Farro seco (crudo)'],
    ['Freekeh, dry', 'Freekeh seco (crudo)'],
    ['Kaniwa, dry', 'Cañihua seca (cruda)'],
    ['Rice noodles, dry', 'Fideos de arroz secos (crudos)'],
    ['Soba noodles, dry', 'Fideos soba secos (crudos)'],
    ['Udon noodles, dry', 'Fideos udon secos (crudos)'],
    ['Egg noodles, dry', 'Fideos al huevo secos (crudos)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'cereales', description);
  }
});

test('glosario: carnes de caza y aves no habituales internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Elk, raw', 'Uapití crudo'],
    ['Reindeer, raw', 'Reno crudo'],
    ['Caribou, raw', 'Reno crudo'],
    ['Wild boar, raw', 'Jabalí crudo'],
    ['Ostrich, raw', 'Avestruz crudo'],
    ['Emu, raw', 'Emú crudo'],
    ['Pheasant, raw', 'Faisán crudo'],
    ['Alligator, raw', 'Aligátor crudo'],
    ['Kangaroo, raw', 'Canguro crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('glosario: aves de caza y aves alternativas', () => {
  const cases: Array<[string, string]> = [
    ['Guinea fowl, raw', 'Gallina de Guinea cruda'],
    ['Partridge, raw', 'Perdiz cruda'],
    ['Grouse, raw', 'Urogallo crudo'],
    ['Pigeon, raw', 'Pichón crudo'],
    ['Squab, raw', 'Pichón crudo'],
    ['Wild turkey, raw', 'Pavo silvestre crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'carnes', description);
  }
});

test('mapper: subfamilias USDA se guardan en categorías canónicas', () => {
  const samples: Array<[string, string]> = [
    ['Cheese, cheddar', 'quesos'],
    ['Butter, salted', 'aceites_grasas'],
    ['Pasta, cooked, enriched, without added salt', 'pastas'],
    ['Bread, whole-wheat, commercially prepared', 'panes'],
    ['Wheat flour, white, all-purpose', 'harinas_panaderia'],
    ['Mushrooms, white, raw', 'verduras'],
    ['Potatoes, flesh and skin, baked', 'verduras'],
    ['Orange juice, raw', 'jugos'],
  ];
  for (const [description, expected] of samples) {
    const out = mapUsdaFood({ ...chickenBreast, description, foodCategory: { description: '' } } as any, 'sr_legacy');
    assert.equal(out.kind, 'row', description);
    if (out.kind === 'row') assert.equal(out.row.category, expected, description);
  }
});

test('glosario: especies de pescado y variantes USDA se traducen sin perder estado', () => {
  const cases: Array<[string, string]> = [
    ['Fish, hake, raw', 'Merluza cruda'],
    ['Fish, salmon, Atlantic, farmed, raw', 'Salmón del Atlántico crudo'],
    ['Fish, tuna, light, canned, drained solids', 'Atún en conserva (escurrido)'],
    ['Fish, trout, rainbow, cooked', 'Trucha cocida'],
    ['Fish, sardine, Atlantic, raw', 'Sardinas crudas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos');
  }
});

test('glosario: bebidas y gaseosas con nombres comunes en español', () => {
  const out = classifyUsda({ description: 'Beverages, carbonated, cola, contains caffeine' });
  assert.equal(out.status, 'approved');
  assert.equal(out.nameEs, 'Refresco de cola');
  assert.equal(out.category, 'bebidas');
});

test('glosario: salsas, cereales y suplementos', () => {
  const cases: Array<[string, string, string]> = [
    ['Ketchup', 'Salsa de tomate', 'salsas_condimentos'],
    ['Mustard', 'Mostaza', 'salsas_condimentos'],
    ['Soy sauce', 'Salsa de soya', 'salsas_condimentos'],
    ['Granola', 'Granola', 'cereales_granos'],
    ['Protein powder', 'Proteína en polvo', 'suplementos'],
    ['Protein bar', 'Barra de proteína', 'suplementos'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: postres y platos tradicionales internacionales', () => {
  const cases: Array<[string, string, string]> = [
    ['Dulce de leche', 'Dulce de leche', 'dulces_snacks'],
    ['Marshmallow', 'Malvavisco', 'dulces_snacks'],
    ['Flan', 'Flan', 'dulces_snacks'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: aceites y grasas de uso común', () => {
  const cases: Array<[string, string]> = [
    ['Sunflower oil', 'Aceite de girasol'],
    ['Corn oil', 'Aceite de maíz'],
    ['Soybean oil', 'Aceite de soya'],
    ['Peanut oil', 'Aceite de cacahuate'],
    ['Sesame oil', 'Aceite de sésamo'],
    ['Avocado oil', 'Aceite de aguacate'],
    ['Grapeseed oil', 'Aceite de semilla de uva'],
    ['Palm oil', 'Aceite de palma'],
    ['Safflower oil', 'Aceite de cártamo'],
    ['Flaxseed oil', 'Aceite de linaza'],
    ['Margarine', 'Margarina'],
    ['Shortening', 'Grasa vegetal para cocinar'],
    ['Beef tallow', 'Sebo de vacuno'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'aceites_grasas', description);
  }
});

test('glosario: lácteos y leches fermentadas', () => {
  const cases: Array<[string, string]> = [
    ['Cream', 'Crema de leche'],
    ['Sour cream', 'Crema ácida'],
    ['Buttermilk', 'Suero de mantequilla'],
    ['Kefir', 'Kéfir fermentado'],
    ['Condensed milk', 'Leche condensada'],
    ['Evaporated milk', 'Leche evaporada'],
    ['Whey', 'Suero de leche'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: pescados y mariscos habituales de Chile', () => {
  const cases: Array<[string, string]> = [
    ['Fish, pomfret, raw', 'Reineta cruda'],
    ['Fish, silverside, raw', 'Pejerrey crudo'],
    ['Fish, conger eel, raw', 'Congrio crudo'],
    ['Fish, horse mackerel, raw', 'Jurel crudo'],
    ['Crustaceans, king crab, cooked', 'Centolla cocida'],
    ['Mollusks, scallop, raw', 'Ostiones crudos'],
    ['Mollusks, cuttlefish, raw', 'Jibia cruda'],
    ['Mollusks, squid, raw', 'Calamar crudo'],
    ['Mollusks, octopus, cooked', 'Pulpo cocido'],
    ['Fish, tilefish, raw', 'Blanquillo crudo'],
    ['Fish, Patagonian toothfish, raw', 'Bacalao de profundidad crudo'],
    ['Fish, elephant fish, raw', 'Pejegallo crudo'],
    ['Fish, snoek, raw', 'Sierra cruda'],
    ['Fish, dogfish, raw', 'Tollo crudo'],
    ['Fish, carp, raw', 'Carpa cruda'],
    ['Fish, besugo, raw', 'Besugo crudo'],
    ['Fish, cabinza, raw', 'Cabinza cruda'],
    ['Fish, lenguado, raw', 'Lenguado crudo'],
    ['Fish, sardina común, raw', 'Sardina cruda'],
    ['Fish, merluza austral, raw', 'Merluza cruda'],
    ['Fish, cabrilla, raw', 'Cabrilla cruda'],
    ['Fish, jerguilla, raw', 'Jerguilla cruda'],
    ['Crustaceans, crab, blue, cooked', 'Jaiba cocida'],
    ['Crustaceans, jaiba mora, cooked', 'Jaiba mora cocida'],
    ['Crustaceans, prawn, northern, cooked', 'Camarón cocido'],
    ['Crustaceans, nylon shrimp, cooked', 'Camarón nailon cocido'],
    ['Mollusks, clam, mixed species, raw', 'Almejas crudas'],
    ['Mollusks, mussel, blue, cooked', 'Choritos cocidos'],
    ['Mollusks, lapa, raw', 'Lapas crudas'],
    ['Mollusks, locate, raw', 'Locate crudo'],
    ['Mollusks, juliana, raw', 'Juliana cruda'],
    ['Mollusks, navaja, raw', 'Navajas crudas'],
    ['Mollusks, sea urchin, raw', 'Erizo crudo'],
    ['Mollusks, abalone, raw', 'Abalón crudo'],
    ['Mollusks, razor clam, raw', 'Huepo crudo'],
    ['Mollusks, surf clam, raw', 'Macha cruda'],
    ['Mollusks, sea cucumber, raw', 'Pepino de mar crudo'],
    ['Mollusks, sea squirt, raw', 'Piure crudo'],
    ['Crustaceans, barnacle, cooked', 'Picoroco cocido'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos');
  }
});

test('glosario: variedades de crustáceos y moluscos se clasifican en pescados y mariscos', () => {
  const cases: Array<[string, string]> = [
    ['Crustaceans, crab, dungeness, cooked', 'Cangrejo Dungeness cocido'],
    ['Crustaceans, lobster, spiny, raw', 'Langosta cruda'],
    ['Mollusks, clam, softshell, raw', 'Almejas crudas'],
    ['Mollusks, mussel, mediterranean, cooked', 'Mejillones cocidos'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos');
  }
});

test('glosario: frutas y verduras internacionales amplían nombres y sinónimos', () => {
  const cases: Array<[string, string, string]> = [
    ['Jackfruit, raw', 'Yaca cruda', 'frutas'],
    ['Starfruit, raw', 'Carambola cruda', 'frutas'],
    ['Quince, raw', 'Membrillo crudo', 'frutas'],
    ['Tamarind, raw', 'Tamarindo crudo', 'frutas'],
    ['Soursop, raw', 'Guanábana cruda', 'frutas'],
    ['Cherimoya, raw', 'Chirimoya cruda', 'frutas'],
    ['Cape gooseberries, raw', 'Uchuva cruda', 'frutas'],
    ['Fennel, raw', 'Hinojo crudo', 'verduras'],
    ['Watercress, raw', 'Berro crudo', 'verduras'],
    ['Bok choy, raw', 'Col china pak choi cruda', 'verduras'],
    ['Endive, raw', 'Endibia cruda', 'verduras'],
    ['Chicory, raw', 'Achicoria cruda', 'verduras'],
    ['Mustard greens, raw', 'Hojas de mostaza crudas', 'verduras'],
    ['Turnip greens, raw', 'Hojas de nabo crudas', 'verduras'],
    ['Green onions, raw', 'Cebollín crudo', 'verduras'],
    ['Shallots, raw', 'Chalota cruda', 'verduras'],
    ['Chives, raw', 'Cebollín (cebollino) crudo', 'hierbas_especias'],
    ['Bamboo shoots, raw', 'Brotes de bambú crudos', 'verduras'],
    ['Hearts of palm, raw', 'Palmito crudo', 'verduras'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: hierbas frescas internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Oregano, fresh', 'Orégano crudo'],
    ['Thyme, fresh', 'Tomillo crudo'],
    ['Rosemary, fresh', 'Romero crudo'],
    ['Dill, fresh', 'Eneldo crudo'],
    ['Sage, fresh', 'Salvia cruda'],
    ['Tarragon, fresh', 'Estragón crudo'],
    ['Marjoram, fresh', 'Mejorana cruda'],
    ['Lemongrass', 'Hierba limón cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});
test('glosario: no contiene claves principales duplicadas', () => {
  const keys = HEADS.flatMap((head) => head.keys);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  assert.deepEqual([...duplicates], []);
});

test('glosario: especies específicas de cangrejos', () => {
  const cases: Array<[string, string]> = [
    ['Crab, alaska king, raw', 'Cangrejo real de Alaska crudo'],
    ['Crab, dungeness, raw', 'Cangrejo Dungeness crudo'],
    ['Crab, queen, raw', 'Cangrejo reina crudo'],
    ['Crab, snow, raw', 'Cangrejo de las nieves crudo'],
    ['Crab, stone, raw', 'Cangrejo de piedra crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: variedades específicas de salmón, trucha y pescados', () => {
  const cases: Array<[string, string]> = [
    ['Salmon, atlantic, raw', 'Salmón del Atlántico crudo'],
    ['Salmon, chinook, raw', 'Salmón chinook crudo'],
    ['Salmon, sockeye, raw', 'Salmón sockeye crudo'],
    ['Salmon, coho, raw', 'Salmón coho crudo'],
    ['Salmon, pink, raw', 'Salmón rosado crudo'],
    ['Salmon, chum, raw', 'Salmón keta crudo'],
    ['Trout, brook, raw', 'Trucha de arroyo cruda'],
    ['Trout, steelhead, raw', 'Trucha arcoíris migratoria cruda'],
    ['Cod, atlantic, raw', 'Bacalao del Atlántico crudo'],
    ['Cod, pacific, raw', 'Bacalao del Pacífico crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: evita colisiones entre platos, embutidos y tubérculos', () => {
  const hotDog = classifyUsda({ description: 'Hot dog' });
  assert.equal(hotDog.status, 'approved');
  assert.equal(hotDog.nameEs, 'Perro caliente');
  assert.equal(hotDog.category, 'comidas_preparadas');

  const celeriac = classifyUsda({ description: 'Celeriac, raw' });
  assert.equal(celeriac.status, 'approved');
  assert.equal(celeriac.category, 'tuberculos_raices');
});

test('glosario: proteínas vegetales texturizadas y seitán', () => {
  const cases: Array<[string, string, string]> = [
    ['Textured vegetable protein, dry', 'Proteína vegetal texturizada seca (cruda)', 'legumbres'],
    ['Soy protein isolate', 'Aislado de proteína de soya', 'legumbres'],
    ['Seitan', 'Seitán', 'cereales'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: endulzantes y azúcares adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Syrups, agave', 'Jarabe de agave'],
    ['Syrups, corn', 'Jarabe de maíz'],
    ['Sugars, powdered', 'Azúcar glas'],
    ['Sugars, turbinado', 'Azúcar turbinado'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'otros_ingredientes', description);
  }
});

test('glosario: levadura nutricional y agentes leudantes', () => {
  const cases: Array<[string, string]> = [
    ['Yeast, nutritional', 'Levadura nutricional'],
    ['Baking powder', 'Polvo de hornear'],
    ['Baking soda', 'Bicarbonato de sodio'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'otros_ingredientes', description);
  }
});

test('glosario: vainilla y semillas de mostaza', () => {
  const cases: Array<[string, string]> = [
    ['Vanilla extract', 'Extracto de vainilla'],
    ['Vanilla bean', 'Vaina de vainilla'],
    ['Mustard seed', 'Semillas de mostaza'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});

test('glosario: raíces de bardana y perejil', () => {
  const cases: Array<[string, string]> = [
    ['Burdock root, raw', 'Raíz de bardana cruda'],
    ['Parsley root, raw', 'Raíz de perejil cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'tuberculos_raices', description);
  }
});

test('glosario: verduras de hoja y tallos adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Radicchio, raw', 'Radicchio crudo'],
    ['Broccoli raab, raw', 'Brócoli rabe crudo'],
    ['Cardoon, raw', 'Cardo crudo'],
    ['Endive, Belgian, raw', 'Endibia belga cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'verduras', description);
  }
});

test('glosario: perifollo, acedera y hojas de fenogreco', () => {
  const cases: Array<[string, string]> = [
    ['Chervil, fresh', 'Perifollo fresco crudo'],
    ['Sorrel, raw', 'Acedera cruda'],
    ['Fenugreek leaves', 'Hojas de fenogreco crudas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});

test('glosario: harinas de quinoa, amaranto, teff, almendras y tapioca', () => {
  const cases: Array<[string, string]> = [
    ['Almond flour', 'Harina de almendras'],
    ['Quinoa flour', 'Harina de quinoa'],
    ['Amaranth flour', 'Harina de amaranto'],
    ['Teff flour', 'Harina de teff'],
    ['Tapioca flour', 'Harina de tapioca'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'cereales', description);
  }
});

test('glosario: variedades específicas de dátil', () => {
  const cases: Array<[string, string]> = [
    ['Dates, deglet noor, raw', 'Dátil Deglet Noor crudo'],
    ['Dates, medjool, raw', 'Dátil Medjool crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: hierbas culinarias internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Bay leaves, fresh', 'Laurel fresco crudo'],
    ['Curry leaves', 'Hojas de curry crudas'],
    ['Pandan leaves', 'Hojas de pandan crudas'],
    ['Shiso leaves', 'Hojas de shiso crudas'],
    ['Epazote', 'Epazote crudo'],
    ['Summer savory', 'Ajedrea cruda'],
    ['Lovage', 'Levístico crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});

test('glosario: frutas deshidratadas y variedades de dátil', () => {
  const cases: Array<[string, string]> = [
    ['Apricots, dried', 'Albaricoque deshidratado'],
    ['Cranberries, dried', 'Arándano rojo (cranberry) deshidratado'],
    ['Figs, dried', 'Higo deshidratado'],
    ['Mangos, dried', 'Mango deshidratado'],
    ['Pineapple, dried', 'Piña deshidratada'],
    ['Apples, dried', 'Manzana deshidratada'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: frutas tropicales y variedades internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Dragon fruit, raw', 'Pitaya cruda'],
    ['Rambutan, raw', 'Rambután crudo'],
    ['Longan, raw', 'Longan crudo'],
    ['Sapodilla, raw', 'Chicozapote crudo'],
    ['Mamey, raw', 'Mamey crudo'],
    ['Breadfruit, raw', 'Fruta de pan cruda'],
    ['Feijoa, raw', 'Feijoa cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: variedades internacionales de hongos', () => {
  const cases: Array<[string, string]> = [
    ['Mushrooms, porcini, raw', 'Champiñones porcini crudos'],
    ['Mushrooms, matsutake, raw', 'Champiñones matsutakes crudos'],
    ['Mushrooms, straw, raw', 'Champiñones hongos de paja crudos'],
    ['Mushrooms, wood ear, raw', 'Champiñones oreja de madera crudos'],
    ['Mushrooms, king oyster, raw', 'Champiñones seta de ostra rey crudos'],
    ['Mushrooms, shimeji, raw', 'Champiñones shimeji crudos'],
    ['Mushrooms, nameko, raw', 'Champiñones namekos crudos'],
    ['Mushrooms, black trumpet, raw', 'Champiñones trompeta negra crudos'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hongos', description);
  }
});

test('glosario: lechugas y verduras de hoja internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Lettuce, butterhead, raw', 'Lechuga mantecosa cruda'],
    ['Lettuce, lollo rosso, raw', 'Lechuga lollo rosso cruda'],
    ['Lettuce, oak leaf, raw', 'Lechuga hoja de roble cruda'],
    ['Water spinach, raw', 'Espinaca de agua cruda'],
    ['Chinese broccoli, raw', 'Brócoli chino crudo'],
    ['Chinese cabbage, flowering, raw', 'Col china de flor cruda'],
    ['Amaranth leaves, raw', 'Hojas de amaranto crudas'],
    ['Taro leaves, raw', 'Hojas de taro crudas'],
    ['Cassava leaves, raw', 'Hojas de yuca crudas'],
    ['Malabar spinach, raw', 'Espinaca de Malabar cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'verduras', description);
  }
});

test('glosario: frutas y hortalizas adicionales', () => {
  const cases: Array<[string, string, string]> = [
    ['Mulberries, raw', 'Mora de morera cruda', 'frutas'],
    ['Kumquats, raw', 'Kumquat crudo', 'frutas'],
    ['Tamarillo, raw', 'Tamarillo crudo', 'frutas'],
    ['Lucuma, raw', 'Lúcuma cruda', 'frutas'],
    ['Acerola, raw', 'Acerola cruda', 'frutas'],
    ['Jaboticaba, raw', 'Jabuticaba cruda', 'frutas'],
    ['Nance, raw', 'Nance crudo', 'frutas'],
    ['Pummelo, raw', 'Pampelmusa cruda', 'frutas'],
    ['Water chestnuts, raw', 'Castaña de agua cruda', 'verduras'],
    ['Jerusalem artichoke, raw', 'Alcachofa de Jerusalén cruda', 'verduras'],
    ['Kohlrabi, raw', 'Colinabo crudo', 'verduras'],
    ['Ramps, raw', 'Ajo de oso crudo', 'verduras'],
    ['Garlic scapes, raw', 'Tallos de ajo crudos', 'verduras'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: variedades de frutas de hueso', () => {
  const cases: Array<[string, string]> = [
    ['Pluots, raw', 'Pluot crudo'],
    ['Damson plums, raw', 'Ciruela damascena cruda'],
    ['Mirabelle plums, raw', 'Ciruela mirabel cruda'],
    ['Greengage plums, raw', 'Ciruela claudia cruda'],
    ['White peaches, raw', 'Durazno blanco crudo'],
    ['Donut peaches, raw', 'Durazno paraguayo crudo'],
    ['White nectarines, raw', 'Nectarina blanca cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: tubérculos y raíces adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Arrowroot, raw', 'Arrurruz crudo'],
    ['Konjac, raw', 'Konjac crudo'],
    ['Tiger nuts, raw', 'Chufa cruda'],
    ['Ube, raw', 'Ñame morado (ube) crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'tuberculos_raices', description);
  }
});

test('glosario: variedades de cítricos internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Blood oranges, raw', 'Naranja sanguina cruda'],
    ['Cara cara oranges, raw', 'Naranja Cara Cara cruda'],
    ['Yuzu, raw', 'Yuzu crudo'],
    ['Calamansi, raw', 'Calamondín crudo'],
    ['Bergamot, raw', 'Bergamota cruda'],
    ['Citron, raw', 'Cidra cruda'],
    ['Finger lime, raw', 'Lima dedo cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: variedades internacionales de bayas y grosellas', () => {
  const cases: Array<[string, string]> = [
    ['Black currants, raw', 'Grosella negra cruda'],
    ['Red currants, raw', 'Grosella roja cruda'],
    ['Boysenberries, raw', 'Zarzamora de Boysen cruda'],
    ['Loganberries, raw', 'Loganberry cruda'],
    ['Cloudberries, raw', 'Mora de los pantanos cruda'],
    ['Lingonberries, raw', 'Arándano rojo europeo crudo'],
    ['Huckleberries, raw', 'Arándano negro americano crudo'],
    ['Serviceberries, raw', 'Guillomo crudo'],
    ['Aronia, raw', 'Aronia cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: frutas tropicales menos comunes y algas comestibles', () => {
  const cases: Array<[string, string, string]> = [
    ['Sugar apple, raw', 'Anón crudo', 'frutas'],
    ['Custard apple, raw', 'Anona cruda', 'frutas'],
    ['Salak, raw', 'Salak crudo', 'frutas'],
    ['Santol, raw', 'Santol crudo', 'frutas'],
    ['Canistel, raw', 'Canistel crudo', 'frutas'],
    ['Bael, raw', 'Bael crudo', 'frutas'],
    ['Bilimbi, raw', 'Bilimbi crudo', 'frutas'],
    ['Rose apple, raw', 'Manzana de agua cruda', 'frutas'],
    ['Wax jambu, raw', 'Jambú crudo', 'frutas'],
    ['Breadnut, raw', 'Nuez de pan cruda', 'frutas'],
    ['Seaweed, wakame, raw', 'Wakame crudo', 'verduras'],
    ['Seaweed, nori, raw', 'Nori crudo', 'verduras'],
    ['Seaweed, kelp, raw', 'Alga kelp cruda', 'verduras'],
    ['Seaweed, laver, raw', 'Laver crudo', 'verduras'],
    ['Seaweed, dulse, raw', 'Dulse cruda', 'verduras'],
    ['Seaweed, spirulina, raw', 'Espirulina cruda', 'verduras'],
    ['Seaweed, chlorella, raw', 'Clorela cruda', 'verduras'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});

test('glosario: harinas alternativas de cereales y legumbres', () => {
  const cases: Array<[string, string]> = [
    ['Rice flour, white', 'Harina de arroz blanca'],
    ['Oat flour', 'Harina de avena'],
    ['Buckwheat flour', 'Harina de trigo sarraceno'],
    ['Chickpea flour', 'Harina de garbanzo'],
    ['Soy flour', 'Harina de soya'],
    ['Potato flour', 'Harina de papa'],
    ['Cassava flour', 'Harina de yuca'],
    ['Coconut flour', 'Harina de coco'],
    ['Rye flour', 'Harina de centeno'],
    ['Barley flour', 'Harina de cebada'],
    ['Millet flour', 'Harina de mijo'],
    ['Sorghum flour', 'Harina de sorgo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, description === 'Soy flour' ? 'harinas_panaderia' : 'cereales', description);
  }
});

test('glosario: cereales y granos internacionales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Rye, raw', 'Centeno seco (crudo)'],
    ['Triticale, dry', 'Triticale seco (crudo)'],
    ['Einkorn, dry', 'Trigo monococo seco (crudo)'],
    ['Emmer, dry', 'Trigo almidonero seco (crudo)'],
    ['Fonio, dry', 'Fonio seco (crudo)'],
    ["Job's tears, dry", 'Lágrimas de Job secas (crudas)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected);
    assert.equal(out.category, 'cereales');
  }
});

test('glosario: tallos, flores comestibles y brotes', () => {
  const cases: Array<[string, string]> = [
    ['Broccoli raab, raw', 'Brócoli rabe crudo'],
    ['Cardoon, raw', 'Cardo crudo'],
    ['Celeriac, raw', 'Apio nabo crudo'],
    ['Celtuce, raw', 'Lechuga espárrago cruda'],
    ['Banana flower, raw', 'Flor de plátano cruda'],
    ['Squash blossoms, raw', 'Flor de calabaza cruda'],
    ['Pumpkin flowers, raw', 'Flor de calabaza cruda'],
    ['Broccoli sprouts, raw', 'Brotes de brócoli crudos'],
    ['Radish sprouts, raw', 'Brotes de rábano crudos'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, description === 'Celeriac, raw' ? 'tuberculos_raices' : 'verduras', description);
  }
});

test('glosario: variedades de chiles y tomates', () => {
  const cases: Array<[string, string]> = [
    ['Peppers, habanero, raw', 'Chile habanero crudo'],
    ['Peppers, anaheim, raw', 'Chile Anaheim crudo'],
    ['Peppers, cayenne, raw', 'Chile de Cayena crudo'],
    ['Peppers, cherry, raw', 'Chile cereza crudo'],
    ['Peppers, hungarian, raw', 'Chile húngaro crudo'],
    ['Tomatoes, grape, raw', 'Tomate uva crudo'],
    ['Tomatoes, plum, raw', 'Tomate pera crudo'],
    ['Tomatoes, green, raw', 'Tomate verde crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'verduras', description);
  }
});

test('glosario: hortalizas adicionales y variedades internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Beans, snap, green, raw', 'Ejotes crudos'],
    ['Beans, snap, yellow, raw', 'Ejotes amarillos crudos'],
    ['Peas, green, raw', 'Guisantes crudos'],
    ['Peas, edible-podded, raw', 'Tirabeques crudos'],
    ['Cabbage, red, raw', 'Repollo morado crudo'],
    ['Cabbage, savoy, raw', 'Repollo de Saboya crudo'],
    ['Cabbage, chinese (pe-tsai), raw', 'Col china napa cruda'],
    ['Pepper, hot chili, red, raw', 'Chile rojo crudo'],
    ['Pepper, hot chili, green, raw', 'Chile verde crudo'],
    ['Tomatoes, cherry, raw', 'Tomate cherry crudo'],
    ['Tomatillos, raw', 'Tomatillo crudo'],
    ['Squash, winter, acorn, raw', 'Calabaza bellota cruda'],
    ['Squash, winter, spaghetti, raw', 'Calabaza espagueti cruda'],
    ['Sprouts, alfalfa, raw', 'Brotes de alfalfa crudos'],
    ['Japanese radish, raw', 'Daikon crudo'],
    ['Horseradish, raw', 'Rábano picante crudo'],
    ['Bitter melon, raw', 'Melón amargo crudo'],
    ['Chayote, raw', 'Chayote crudo'],
    ['Nopales, raw', 'Nopal crudo'],
    ['Purslane, raw', 'Verdolaga cruda'],
    ['Dandelion greens, raw', 'Hojas de diente de león crudas'],
    ['Lotus root, raw', 'Raíz de loto cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'verduras', description);
  }
});

test('glosario: quesos europeos y variedades especiales', () => {
  const cases: Array<[string, string]> = [
    ['Cheese, pecorino', 'Queso pecorino'],
    ['Cheese, burrata', 'Queso burrata'],
    ['Cheese, raclette', 'Queso raclette'],
    ['Cheese, taleggio', 'Queso taleggio'],
    ['Cheese, reblochon', 'Queso reblochon'],
    ['Cheese, kasseri', 'Queso kasseri'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: especies adicionales de pescado', () => {
  const cases: Array<[string, string]> = [
    ['Fish, barracuda, raw', 'Barracuda cruda'],
    ['Fish, rockfish, raw', 'Pez roca crudo'],
    ['Fish, saury, raw', 'Paparda cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: pescados internacionales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, sablefish, raw', 'Bacalao negro (sablefish) crudo'],
    ['Fish, lingcod, raw', 'Bacalao ling crudo'],
    ['Fish, whiting, raw', 'Pescadilla cruda'],
    ['Fish, bluegill, raw', 'Pez sol de agallas azules crudo'],
    ['Fish, white perch, raw', 'Perca blanca cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: lácteos fermentados internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Skyr', 'Skyr'],
    ['Labneh', 'Labneh'],
    ['Ayran', 'Ayran'],
    ['Filmjolk', 'Leche fermentada escandinava'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: variedades internacionales adicionales de queso', () => {
  const cases: Array<[string, string]> = [
    ['Cheese, gorgonzola', 'Queso gorgonzola'],
    ['Cheese, roquefort', 'Queso roquefort'],
    ['Cheese, stilton', 'Queso stilton'],
    ['Cheese, paneer', 'Queso paneer'],
    ['Cheese, romano', 'Queso romano'],
    ['Cheese, asiago', 'Queso asiago'],
    ['Cheese, fontina', 'Queso fontina'],
    ['Cheese, limburger', 'Queso limburger'],
    ['Cheese, brick', 'Queso brick'],
    ['Cheese, string', 'Queso en tiras'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ' → ' + out.nameEs);
    assert.equal(out.category, 'lacteos', description);
  }
});

test('glosario: algas comestibles adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Seaweed, hijiki, raw', 'Hijiki crudo'],
    ['Seaweed, arame, raw', 'Arame crudo'],
    ['Seaweed, irish moss, raw', 'Musgo de Irlanda crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'verduras', description);
  }
});

test('glosario: hongos comestibles internacionales', () => {
  const cases: Array<[string, string]> = [
    ["Mushrooms, lion's mane, raw", 'Champiñones melena de león crudos'],
    ['Mushrooms, chicken of the woods, raw', 'Champiñones pollos de los bosques crudos'],
    ['Mushrooms, pioppino, raw', 'Champiñones pioppinos crudos'],
    ['Mushrooms, blewit, raw', 'Champiñones pies azul crudos'],
    ['Mushrooms, black truffle, raw', 'Champiñones trufa negra crudos'],
    ['Mushrooms, white truffle, raw', 'Champiñones trufa blanca crudos'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hongos', description);
  }
});

test('glosario: frutos secos y semillas internacionales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Chestnuts, chinese, raw', 'Castañas chinas crudas'],
    ['Acorns, dried', 'Bellotas comestibles crudas'],
    ['Hickorynuts, dried', 'Nueces de nogal americano crudas'],
    ['Beechnuts, dried', 'Hayucos crudos'],
    ['Watermelon seed kernels, dried', 'Semillas de sandía crudas'],
    ['Lotus seeds, dried', 'Semillas de loto crudas'],
    ['Perilla seeds', 'Semillas de perilla crudas'],
    ['Almonds, dry roasted', 'Almendras tostadas crudas'],
    ['Cashew nuts, dry roasted', 'Castañas de cajú tostadas (anacardos) crudas'],
    ['Hazelnuts, dry roasted', 'Avellanas tostadas crudas'],
    ['Pecans, dry roasted', 'Nueces pecanas tostadas crudas'],
    ['Pistachio nuts, dry roasted', 'Pistachos tostados crudos'],
    ['Macadamia nuts, dry roasted', 'Nueces de macadamia tostadas crudas'],
    ['Brazilnuts, dry roasted', 'Nueces de Brasil tostadas crudas'],
    ['Pine nuts, dry roasted', 'Piñones tostados crudos'],
    ['Seeds, sunflower seed kernels, dry roasted', 'Semillas de girasol tostadas crudas'],
    ['Seeds, pumpkin and squash seed kernels, roasted', 'Semillas de zapallo tostadas (pepitas) crudas'],
    ['Seeds, sesame seeds, toasted', 'Semillas de sésamo tostadas (ajonjolí) crudas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutos_secos_semillas', description);
  }
});

test('glosario: especias internacionales y sinónimos regionales', () => {
  const cases: Array<[string, string]> = [
    ['White pepper', 'Pimienta blanca'],
    ['Allspice', 'Pimienta de Jamaica'],
    ['Star anise', 'Anís estrellado'],
    ['Anise seed', 'Anís (semillas)'],
    ['Fenugreek seed', 'Fenogreco (semillas)'],
    ['Caraway seed', 'Alcaravea (semillas)'],
    ['Sumac', 'Zumaque'],
    ['Annatto', 'Achiote'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});

test('glosario: pescados internacionales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, mahi mahi, raw', 'Dorado (mahi-mahi) crudo'],
    ['Fish, grouper, raw', 'Mero crudo'],
    ['Fish, grouper, red, raw', 'Mero rojo crudo'],
    ['Fish, sea bream, raw', 'Dorada cruda'],
    ['Fish, branzino, raw', 'Lubina cruda'],
    ['Fish, barramundi, raw', 'Perca gigante (barramundi) cruda'],
    ['Fish, basa, raw', 'Pangasius (basa) crudo'],
    ['Fish, walleye, raw', 'Lucioperca cruda'],
    ['Fish, northern pike, raw', 'Lucio crudo'],
    ['Fish, monkfish, raw', 'Rape crudo'],
    ['Fish, bluefish, raw', 'Anjova cruda'],
    ['Fish, sturgeon, raw', 'Esturión crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: especies adicionales de pescados internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, arctic char, raw', 'Trucha ártica cruda'],
    ['Fish, yellowfin tuna, raw', 'Atún de aleta amarilla crudo'],
    ['Fish, bluefin tuna, raw', 'Atún rojo crudo'],
    ['Fish, albacore, raw', 'Albacora cruda'],
    ['Fish, skipjack tuna, raw', 'Listado (atún) crudo'],
    ['Fish, red snapper, raw', 'Pargo rojo crudo'],
    ['Fish, yellowtail snapper, raw', 'Pargo amarillo crudo'],
    ['Fish, tilefish, raw', 'Blanquillo crudo'],
    ['Fish, opah, raw', 'Pez luna real (opah) crudo'],
    ['Fish, escolar, raw', 'Escolar crudo'],
    ['Fish, mullet, raw', 'Lisa cruda'],
    ['Fish, atlantic croaker, raw', 'Corvina atlántica cruda'],
    ['Fish, drum, raw', 'Corvinón crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});

test('glosario: variedades internacionales de frijoles', () => {
  const cases: Array<[string, string]> = [
    ['Beans, cannellini, mature seeds, raw', 'Frijoles cannellini (blanco italiano) secos (crudos)'],
    ['Beans, flageolet, mature seeds, raw', 'Frijoles flageolet secos (crudos)'],
    ['Beans, tepary, mature seeds, raw', 'Frijoles tepari secos (crudos)'],
    ['Beans, scarlet runner, mature seeds, raw', 'Frijoles ayocotes (runner) secos (crudos)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'legumbres', description);
  }
});

test('glosario: variedades adicionales de frijoles', () => {
  const cases: Array<[string, string]> = [
    ['Beans, mayocoba, mature seeds, raw', 'Frijoles mayocoba (peruano) secos (crudos)'],
    ['Beans, anasazi, mature seeds, raw', 'Frijoles anasazi secos (crudos)'],
    ['Beans, jacob cattle, mature seeds, raw', "Frijoles Jacob's cattle secos (crudos)"],
    ['Beans, yellow eye, mature seeds, raw', 'Frijoles amarillos secos (crudos)'],
    ['Beans, urad, mature seeds, raw', 'Frijoles urad (frijol negro mungo) secos (crudos)'],
    ['Beans, moth, mature seeds, raw', 'Frijoles moth (frijol polilla) secos (crudos)'],
    ['Beans, bambara, mature seeds, raw', 'Frijoles bambara (maní de tierra) secos (crudos)'],
    ['Beans, winged, mature seeds, raw', 'Frijoles alados secos (crudos)'],
    ['Beans, hyacinth, mature seeds, raw', 'Frijoles de jacinto (lablab) secos (crudos)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'legumbres', description);
  }
});

test('glosario: caupí de ojo negro y edamame', () => {
  const cases = [
    ['Cowpeas, raw', 'Caupí (frijol de ojo negro)'],
    ['Edamame, raw', 'Edamame (soya verde)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ' → ' + out.nameEs);
    assert.equal(out.category, 'legumbres', description);
  }
});

test('glosario: carnes tradicionales de otras regiones', () => {
  const cases = [
    ['Guinea pig, raw', 'Cuy'],
    ['Frog legs, raw', 'Rana (ancas)'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ' → ' + out.nameEs);
    assert.equal(out.category, 'carnes', description);
  }
});

test('glosario: frutas tropicales adicionales', () => {
  const cases = [
    ['Mangosteen, raw', 'Mangostán'],
    ['Durian, raw', 'Durio'],
    ['Ackee, raw', 'Aki'],
    ['Langsat, raw', 'Lanzón'],
    ['Mombin, raw', 'Jocote'],
    ['Cashew apple, raw', 'Manzana de marañón'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ' → ' + out.nameEs);
    assert.equal(out.category, 'frutas', description);
  }
});

test('mapper: sin macros → pendiente (no se publica con datos incompletos)', () => {
  const f = { ...chickenBreast, foodNutrients: [nut(1008, '208', 'kcal', 120)] };
  const o = mapUsdaFood(f as any, 'sr_legacy');
  assert.equal(o.kind, 'row'); if (o.kind === 'row') assert.equal(o.status, 'pending_review');
});

test('mapper: valores imposibles → rechazado', () => {
  const f = { ...chickenBreast, foodNutrients: [nut(1008, '208', 'kcal', 5000), nut(1003, '203', 'g', 1)] };
  assert.equal(mapUsdaFood(f as any, 'sr_legacy').kind, 'rejected');
});

test('porciones: solo se conservan las traducibles', () => {
  const p = buildPortions([
    { gramWeight: 244, amount: 1, measureUnit: { name: 'cup' }, modifier: 'chopped' },
    { gramWeight: 50, amount: 1, measureUnit: { name: 'undetermined' }, modifier: 'weird' },
    { gramWeight: 30, amount: 1, measureUnit: { name: 'tablespoon' }, modifier: 'unknownmod' },
  ]);
  assert.deepEqual(p.map((x) => x.grams), [100, 244]);
  assert.equal(p[1].label, '1 taza picado (244 g)');
});

// ===================== Open Food Facts =====================
test('OFF: categorías se asignan a las 25 categorías canónicas en español', () => {
  const sample = (tag: string, name: string) => {
    const out = mapOffProduct({
      code: '7801610001234', product_name_es: name, brands: 'Marca', lang: 'es',
      categories_tags: [tag],
      nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
    });
    assert.equal(out.kind, 'row');
    if (out.kind !== 'row') return '';
    return String(out.row.category);
  };
  assert.equal(sample('en:carbonated-drinks', 'Bebida cola'), 'refrescos');
  const dietSoda = mapOffProduct({
    code: '7801610008888', product_name_es: 'Bebida cola sin azúcar', brands: 'Marca', lang: 'es',
    categories_tags: ['en:diet-sodas'],
    nutriments: { 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 },
  });
  assert.equal(dietSoda.kind, 'row');
  if (dietSoda.kind === 'row') assert.equal(dietSoda.row.reference_unit, 'ml');
  assert.equal(sample('en:cheeses', 'Queso'), 'quesos');
  assert.equal(sample('en:sausages', 'Salchicha'), 'embutidos');
  assert.equal(sample('en:poultry', 'Pollo'), 'aves');
  assert.equal(sample('en:chicken', 'Pollo'), 'aves');
  assert.equal(sample('en:breads', 'Pan integral'), 'panes');
  assert.equal(sample('en:bread', 'Pan'), 'panes');
  assert.equal(sample('en:pastas', 'Pasta'), 'pastas');
  assert.equal(sample('en:legumes', 'Lentejas'), 'legumbres');
  assert.equal(sample('en:lentils', 'Lentejas rojas'), 'legumbres');
  assert.equal(sample('en:fruits', 'Manzana'), 'frutas');
  assert.equal(sample('en:berries', 'Arándanos'), 'frutas');
  assert.equal(sample('en:spices', 'Canela'), 'salsas_condimentos');
  assert.equal(sample('en:vegetables', 'Zanahoria'), 'verduras');
  assert.equal(sample('en:oils', 'Aceite de oliva'), 'aceites_grasas');
  const water = mapOffProduct({
    code: '7801610004444', product_name_es: 'Agua mineral', brands: 'Marca', lang: 'es',
    categories_tags: ['en:waters'],
    nutriments: { 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 },
  });
  assert.equal(water.kind, 'row');
  if (water.kind === 'row') assert.equal(water.row.reference_unit, 'ml');
});

test('OFF: categorías cubren las familias importables del catálogo', () => {
  const cases: Array<[string, string]> = [
    ['en:milks', 'lacteos'], ['en:cheeses', 'quesos'], ['en:breads', 'panes'],
    ['en:flours', 'harinas_panaderia'], ['en:breakfast-cereals', 'cereales_granos'],
    ['en:pastas', 'pastas'], ['en:meats', 'carnes'], ['en:poultry', 'aves'],
    ['en:sausages', 'embutidos'], ['en:seafood', 'pescados_mariscos'],
    ['en:eggs', 'huevos'], ['en:legumes', 'legumbres'], ['en:fruits', 'frutas'],
    ['en:vegetables', 'verduras'], ['en:nuts', 'frutos_secos_semillas'],
    ['en:oils', 'aceites_grasas'], ['en:juices', 'jugos'],
    ['en:carbonated-drinks', 'refrescos'], ['en:diet-sodas', 'bebidas_sin_azucar'],
    ['en:teas', 'cafe_te_vegetales'], ['en:chocolates', 'dulces_snacks'],
    ['en:sauces', 'salsas_condimentos'], ['en:frozen-foods', 'congelados_conservas'],
    ['en:dietary-supplements', 'suplementos'],
  ];
  for (const [tag, expected] of cases) {
    const out = mapOffProduct({
      code: '7801610001234', product_name_es: 'Producto de prueba', brands: 'Marca', lang: 'es',
      categories_tags: [tag],
      nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
    });
    assert.equal(out.kind, 'row', tag);
    if (out.kind === 'row') assert.equal(out.row.category, expected, tag);
  }
});

test('OFF: sodio en g → mg, sal como respaldo, kJ → kcal', () => {
  const o = mapOffProduct({
    code: '7801610001234', product_name_es: 'Coca-Cola', brands: 'Coca-Cola', lang: 'es',
    categories_tags: ['en:beverages', 'en:carbonated-drinks'],
    nutriments: { 'energy_100g': 180, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0, sugars_100g: 10.6, salt_100g: 0.01 },
  });
  assert.equal(o.kind, 'row'); if (o.kind !== 'row') return;
  const r = o.row as any;
  assert.equal(o.status, 'approved'); assert.equal(r.name_es, 'Coca-Cola'); assert.equal(r.reference_unit, 'ml');
  assert.ok(Math.abs(r.calories - 43.02) < 0.05); assert.equal(r.micronutrients.sodium, 4);
  assert.equal(r.micronutrients.salt, 0.01);
});
test('OFF: product_name_es con texto inglés residual queda pendiente', () => {
  const out = mapOffProduct({
    code: '7801610009998', product_name_es: 'Whole milk', product_name: 'Whole milk',
    brands: 'Marca', lang: 'en', categories_tags: ['en:milks'],
    nutriments: { 'energy-kcal_100g': 60, proteins_100g: 3, carbohydrates_100g: 4, fat_100g: 3 },
  });
  assert.equal(out.kind, 'row');
  if (out.kind !== 'row') return;
  assert.equal(out.status, 'pending_review');
  assert.equal(out.row.translation_method, 'none');
  assert.equal(out.row.translation_confidence, 0.3);
});

test('OFF: product_name_es con idioma original distinto conserva su procedencia traducida', () => {
  const out = mapOffProduct({
    code: '7801610009999', product_name_es: 'Queso semiduro', product_name: 'Semi-hard cheese',
    brands: 'Marca', lang: 'en', categories_tags: ['en:cheeses'],
    nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 1, fat_100g: 8 },
  });
  assert.equal(out.kind, 'row');
  if (out.kind !== 'row') return;
  assert.equal(out.row.translation_method, 'openfoodfacts_es');
  assert.equal(out.row.translation_confidence, 0.9);
  assert.equal(out.row.original_language, 'en');
});

test('OFF: idioma español confirmado se registra como fuente española aunque falte product_name_es', () => {
  const out = mapOffProduct({
    code: '7801610009876', product_name: 'Porotos negros cocidos', brands: 'Marca', lang: 'es',
    categories_tags: ['en:legumes'],
    nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
  });
  assert.equal(out.kind, 'row');
  if (out.kind !== 'row') return;
  assert.equal(out.status, 'approved');
  assert.equal(out.row.translation_method, 'source_es');
  assert.equal(out.row.translation_confidence, 1.0);
});

test('OFF: categoría desconocida queda pendiente y usa una categoría canónica', () => {
  const out = mapOffProduct({
    code: '7801610005678', product_name_es: 'Producto sin categoría', brands: 'Marca', lang: 'es',
    categories_tags: [],
    nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 },
  });
  assert.equal(out.kind, 'row');
  if (out.kind !== 'row') return;
  assert.equal(out.status, 'pending_review');
  assert.equal(out.row.category, 'otros');
  assert.equal(out.row.subcategory, 'sin_clasificar');
});

test('OFF: nombre no español → pendiente; comidas preparadas y códigos inválidos', () => {
  const base = { code: '12345678', brands: 'X', nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 10, fat_100g: 4 } };
  const en = mapOffProduct({ ...base, product_name: 'Chocolate bar', lang: 'en' });
  assert.equal(en.kind, 'row'); if (en.kind === 'row') assert.equal(en.status, 'pending_review');
  const pizza = mapOffProduct({ ...base, product_name: 'Pizza', lang: 'es', categories_tags: ['en:pizzas'] });
  assert.equal(pizza.kind, 'row');
  if (pizza.kind === 'row') { assert.equal(pizza.status, 'approved'); assert.equal(pizza.row.category, 'comidas_preparadas'); }
  const soup = mapOffProduct({ ...base, product_name: 'Sopa de verduras', lang: 'es', categories_tags: ['en:soups'] });
  assert.equal(soup.kind, 'row');
  if (soup.kind === 'row') assert.equal(soup.row.category, 'comidas_preparadas');
  const candy = mapOffProduct({ ...base, product_name: 'Caramelos', lang: 'es', categories_tags: ['en:candies'] });
  assert.equal(candy.kind, 'row');
  if (candy.kind === 'row') assert.equal(candy.row.category, 'dulces_snacks');
  const energy = mapOffProduct({ ...base, product_name: 'Bebida energética', lang: 'es', categories_tags: ['en:energy-drinks'] });
  assert.equal(energy.kind, 'row');
  if (energy.kind === 'row') assert.equal(energy.row.category, 'refrescos');
  assert.equal(mapOffProduct({ ...base, code: 'abc', product_name: 'x' }).kind, 'rejected');
  assert.equal(mapOffProduct({ ...base, product_name_es: 'Raro', lang: 'es', nutriments: { 'energy-kcal_100g': 9000 } }).kind, 'rejected');
});


test('clasificador: nuevas variedades internacionales de legumbres', () => {
  const cases: Array<[string, string]> = [
    ['Lentils, brown, raw', 'Lentejas marrones'],
    ['Lentils, french green, raw', 'Lentejas verdes francesas'],
    ['Mung beans, mature seeds, raw', 'Frijol mungo'],
    ['Adzuki beans, mature seeds, raw', 'Frijol adzuki'],
    ['Black gram, raw', 'Frijol urad'],
    ['Bambara groundnuts, raw', 'Maní bambara'],
    ['Winged beans, mature seeds, raw', 'Frijol alado'],
    ['Hyacinth beans, mature seeds, raw', 'Frijol de jacinto'],
    ['Rice beans, mature seeds, raw', 'Frijol arroz'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'legumbres');
  }
});

test('clasificador: nuevas especies de pescado internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, wahoo, raw', 'Peto (wahoo)'],
    ['Fish, kingklip, raw', 'Congribadejo'],
    ['Fish, grenadier, raw', 'Granadero'],
    ['Fish, hoki, raw', 'Hoki'],
    ['Fish, blue whiting, raw', 'Bacaladilla'],
    ['Fish, capelin, raw', 'Capelán'],
    ['Fish, menhaden, raw', 'Sábalo atlántico'],
    ['Fish, yellow perch, raw', 'Perca amarilla'],
    ['Fish, ocean perch, raw', 'Perca oceánica'],
    ['Fish, sheepshead, raw', 'Sargo cabeza de oveja'],
    ['Fish, pompano, raw', 'Pámpano'],
    ['Fish, white croaker, raw', 'Corvina blanca'],
    ['Fish, weakfish, raw', 'Corvina débil'],
    ['Fish, chub mackerel, raw', 'Caballa del Pacífico'],
    ['Fish, bigeye tuna, raw', 'Atún patudo'],
    ['Fish, longtail tuna, raw', 'Atún de cola larga'],
    ['Fish, blue marlin, raw', 'Marlín azul'],
    ['Fish, white marlin, raw', 'Marlín blanco'],
    ['Fish, sailfish, raw', 'Pez vela'],
    ['Fish, yellowtail, raw', 'Jurel de cola amarilla'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'pescados_mariscos');
  }
});


test('clasificador: pescados de aguas frías y especies adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, ling, raw', 'Maruca'],
    ['Fish, cusk, raw', 'Brosmio'],
    ['Fish, wolffish, raw', 'Pez lobo'],
    ['Fish, triggerfish, raw', 'Pez ballesta'],
    ['Fish, burbot, raw', 'Lota'],
    ['Fish, anchovy, european, raw', 'Boquerón europeo'],
    ['Fish, freshwater whitefish, raw', 'Pescado blanco de agua dulce'],
    ['Fish, ocean pout, raw', 'Zoárcido oceánico'],
    ['Fish, tilefish, golden, raw', 'Blanquillo dorado'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'pescados_mariscos');
  }
});


test('clasificador: nuevas especies de pescado de agua dulce y costeras', () => {
  const cases: Array<[string, string]> = [
    ['Fish, cobia, raw', 'Cobia'],
    ['Fish, whitebait, raw', 'Morralleta'],
    ['Fish, sand lance, raw', 'Lanzón de arena'],
    ['Fish, northern pike, raw', 'Lucio'],
    ['Fish, gar, raw', 'Pejelagarto'],
    ['Fish, bowfin, raw', 'Amía'],
    ['Fish, muskellunge, raw', 'Muskallonga'],
    ['Fish, crappie, raw', 'Mojarra negra'],
    ['Fish, white bass, raw', 'Lobina blanca'],
    ['Fish, shad, raw', 'Sábalo'],
    ['Fish, gizzard shad, raw', 'Sábalo molleja'],
    ['Fish, lake whitefish, raw', 'Corégono de lago'],
    ['Fish, pickerel, raw', 'Lucio americano'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'pescados_mariscos');
  }
});

// ===================== API =====================
test('API: mapCatalogRow conserva null (≠ 0), normaliza numeric-texto y no expone inglés', () => {
  const m = mapCatalogRow({
    id: 'a', canonical_key: 'a', name: 'x', name_es: 'Osobuco de vacuno crudo', original_name: 'Beef, shank', original_language: 'en',
    food_type: 'generic', popularity_score: 0, is_recipe: false, category: 'carnes', subcategory: 'vacuno', variety: 'Osobuco',
    preparation_state: 'raw', preparation_label: 'Crudo', brand_name: null, is_branded: false, synonyms: [], regional_names: [],
    source: 'USDA', source_id: '1', fdc_id: 1, source_description: 'Beef, shank', reference_unit: 'g', reference_amount: '100.00',
    calories: null, protein: '20.500', carbohydrates: 0, fat: '5', saturated_fat: null, monounsaturated_fat: null, polyunsaturated_fat: null,
    fiber: null, sugars: null, micronutrients: { iron: '2.1', zinc: 0, cholesterol: 60 }, portions: null, notes: null,
    incorporated_at: 'x', updated_at: 'y',
  } as any);
  assert.equal(m.displayName, 'Osobuco de vacuno crudo'); assert.equal(m.description, 'Osobuco de vacuno crudo');
  assert.equal(m.nutrition.calories, null); assert.equal(m.nutrition.protein, 20.5); assert.equal(m.nutrition.carbohydrates, 0);
  assert.equal(m.nutrition.iron, 2.1); assert.equal(m.nutrition.zinc, 0); assert.equal(m.nutrition.vitaminC, null);
  assert.equal(m.nutrition.extra.cholesterol, 60); assert.equal(m.referenceAmount, 100);
  assert.equal(m.foodNutrients.some((x) => x.nutrientId === 1008), false);   // sin kcal → no se inventa
});


test('glosario: nuevas variedades de crustáceos y moluscos', () => {
  const cases: Array<[string, string]> = [
    ['Crustaceans, crab, jonah, cooked', 'Cangrejo Jonah cocido'],
    ['Crustaceans, crab, opilio, cooked', 'Cangrejo opilio cocido'],
    ['Crustaceans, crab, mud, cooked', 'Cangrejo de manglar cocido'],
    ['Crustaceans, crab, red, cooked', 'Cangrejo rojo cocido'],
    ['Crustaceans, crab, peekytoe, cooked', 'Cangrejo peekytoe cocido'],
    ['Crustaceans, shrimp, whiteleg, cooked', 'Camarón patiblanco cocido'],
    ['Crustaceans, shrimp, tiger, cooked', 'Camarón tigre cocido'],
    ['Crustaceans, shrimp, mantis, cooked', 'Langostino mantis cocido'],
    ['Crustaceans, lobster, caribbean spiny, cooked', 'Langosta espinosa del Caribe cocida'],
    ['Crustaceans, slipper lobster, cooked', 'Cigarra de mar cocida'],
    ['Crustaceans, crayfish, red swamp, cooked', 'Cangrejo de río rojo cocido'],
    ['Mollusks, clam, blood, raw', 'Almeja sanguínea cruda'],
    ['Mollusks, clam, venus, raw', 'Almeja venus cruda'],
    ['Mollusks, clam, surf, raw', 'Almeja de surf cruda'],
    ['Mollusks, oyster, kumamoto, raw', 'Ostra kumamoto cruda'],
    ['Mollusks, oyster, olympia, raw', 'Ostra Olympia cruda'],
    ['Mollusks, mussel, horse, raw', 'Mejillón caballo crudo'],
    ['Mollusks, scallop, sea, raw', 'Vieira gigante cruda'],
    ['Mollusks, octopus, giant pacific, raw', 'Pulpo gigante del Pacífico crudo'],
    ['Mollusks, squid, giant, raw', 'Calamar gigante crudo'],
    ['Mollusks, whelk, waved, raw', 'Bígaro ondulado crudo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});


test('clasificador: nuevas especies marinas adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Fish, red mullet, raw', 'Salmonete'],
    ['Fish, goatfish, raw', 'Pez cabra'],
    ['Fish, barracouta, raw', 'Barracouta'],
    ['Fish, needlefish, raw', 'Agujón'],
    ['Fish, flying fish, raw', 'Pez volador'],
    ['Fish, halfbeak, raw', 'Medio pico'],
    ['Fish, gurnard, raw', 'Rubio (pez)'],
    ['Fish, scorpionfish, raw', 'Pez escorpión'],
    ['Fish, lionfish, raw', 'Pez león'],
    ['Fish, spearfish, raw', 'Marlín trompa corta'],
    ['Fish, black cod, raw', 'Bacalao negro (sablefish)'],
    ['Fish, butterfish, raw', 'Pez mantequilla'],
    ['Fish, milkfish, raw', 'Chano'],
    ['Fish, john dory, raw', 'San Pedro (pez)'],
    ['Fish, white hake, raw', 'Merluza blanca'],
    ['Fish, silver hake, raw', 'Merluza plateada'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});


test('glosario: frutas tropicales adicionales y frutas sudamericanas', () => {
  const cases: Array<[string, string]> = [
    ['Marang, raw', 'Marang crudo'],
    ['Pulasan, raw', 'Pulasan crudo'],
    ['Wax apple, raw', 'Manzana de Java cruda'],
    ['Star apple, raw', 'Caimito crudo'],
    ['Cupuacu, raw', 'Cupuazú crudo'],
    ['Bacuri, raw', 'Bacurí crudo'],
    ['Acai, raw', 'Açaí crudo'],
    ['Maqui, raw', 'Maqui crudo'],
    ['Calafate, raw', 'Calafate crudo'],
    ['Camu camu, raw', 'Camu camu crudo'],
    ['Loquat, raw', 'Níspero japonés crudo'],
    ['Medlar, raw', 'Níspero europeo crudo'],
    ['Black sapote, raw', 'Zapote negro crudo'],
    ['White sapote, raw', 'Zapote blanco crudo'],
    ['Wood apple, raw', 'Manzana de madera cruda'],
    ['Prickly pear, raw', 'Tuna (fruta) cruda'],
    ['Granadilla, raw', 'Granadilla cruda'],
    ['Pitanga, raw', 'Pitanga cruda'],
    ['Cempedak, raw', 'Cempedak crudo'],
    ['Monstera fruit, raw', 'Fruta de monstera cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'frutas', description);
  }
});

test('glosario: variedades adicionales de frutos secos', () => {
  const cases: Array<[string, string]> = [
    ['Nuts, walnuts, black, raw', 'Nueces negras'],
    ['Nuts, pine nuts, raw', 'Piñones'],
    ['Nuts, pecans, raw', 'Nueces pecanas'],
    ['Nuts, pistachio nuts, raw', 'Pistachos'],
    ['Nuts, brazilnuts, raw', 'Nueces de Brasil'],
    ['Nuts, chestnuts, european, roasted', 'Castañas europeas tostadas'],
    ['Nuts, chestnuts, chinese, roasted', 'Castañas chinas tostadas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'frutos_secos_semillas', description);
  }
});

test('glosario: aceites vegetales adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Oil, flaxseed', 'Aceite de linaza'],
    ['Oil, hempseed', 'Aceite de cáñamo'],
    ['Oil, pumpkin seed', 'Aceite de semilla de zapallo'],
    ['Oil, sunflower', 'Aceite de girasol'],
    ['Oil, hazelnut', 'Aceite de avellana'],
    ['Oil, pistachio', 'Aceite de pistacho'],
    ['Oil, poppy seed', 'Aceite de semilla de amapola'],
    ['Oil, sesame', 'Aceite de sésamo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'aceites_grasas', description);
  }
});

test('glosario: bayas y frutos pequeños adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Bilberries, raw', 'Arándano silvestre europeo'],
    ['Dewberries, raw', 'Zarzamora rastrera'],
    ['Marionberries, raw', 'Mora marion'],
    ['Tayberries, raw', 'Tayberry'],
    ['Salmonberries, raw', 'Frambuesa de Alaska'],
    ['Juneberries, raw', 'Baya de junio'],
    ['Buffalo berries, raw', 'Baya de búfalo'],
    ['Sea buckthorn berries, raw', 'Espino amarillo'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'frutas', description);
  }
});


test('glosario: básicos cotidianos de panadería, cereales y condimentos', () => {
  const cases: Array<[string, string, string]> = [
    ['Water, bottled', 'Agua embotellada', 'bebidas'],
    ['Water, sparkling', 'Agua con gas', 'bebidas'],
    ['Naan', 'Pan naan', 'cereales'],
    ['English muffin', 'Panecillo inglés', 'cereales'],
    ['Flour tortilla', 'Tortilla de harina', 'cereales'],
    ['Breadcrumbs', 'Pan rallado', 'cereales'],
    ['Corn flakes', 'Hojuelas de maíz', 'cereales'],
    ['Bran flakes', 'Hojuelas de salvado', 'cereales'],
    ['Muesli', 'Muesli', 'cereales'],
    ['Granola bar', 'Barra de granola', 'dulces_snacks'],
    ['Relish', 'Condimento de pepinillos', 'salsas_condimentos'],
    ['Horseradish sauce', 'Salsa de rábano picante', 'salsas_condimentos'],
    ['Maple syrup', 'Jarabe de arce', 'salsas_condimentos'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});

test('API: validación de entrada de búsqueda', () => {
  assert.deepEqual(parseSearchBody({ query: '  pollo  ' }), { query: 'pollo', category: null, states: null, limit: 40, offset: 0 });
  const p = parseSearchBody({ query: 'x'.repeat(500), category: "carnes'; drop table", states: ['raw', 'hack', 'cooked'], limit: 9999, offset: -5 });
  assert.equal(p.query.length, 120); assert.equal(p.category, null); assert.deepEqual(p.states, ['raw', 'cooked']);
  assert.equal(p.limit, 100); assert.equal(p.offset, 0);
  assert.deepEqual(parseSearchBody({ query: 'lentejas', states: ['unknown'] }).states, ['unknown']);
  assert.throws(() => parseSearchBody(null));
});

test('glosario: crustáceos y moluscos internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Crustaceans, crab, snow, cooked', 'Cangrejo de las nieves cocido'],
    ['Crustaceans, crab, stone, cooked', 'Cangrejo de piedra cocido'],
    ['Crustaceans, lobster, american, cooked', 'Bogavante americano cocido'],
    ['Crustaceans, crayfish, cooked', 'Cangrejo de río cocido'],
    ['Crustaceans, krill, dried', 'Krill deshidratado'],
    ['Mollusks, mussel, green-lipped, raw', 'Mejillón de labios verdes crudo'],
    ['Mollusks, oyster, european, wild, raw', 'Ostra europea cruda'],
    ['Mollusks, clam, hard, raw', 'Almeja dura cruda'],
    ['Mollusks, clam, geoduck, raw', 'Almeja geoduck cruda'],
    ['Mollusks, cockle, raw', 'Berberecho crudo'],
    ['Mollusks, whelk, raw', 'Bígaro crudo'],
    ['Mollusks, conch, raw', 'Caracola cruda'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, 'pescados_mariscos', description);
  }
});


test('glosario: alimentos cotidianos adicionales en distintas familias', () => {
  const cases: Array<[string, string, string]> = [
    ['Almond milk, unsweetened', 'Bebida de almendras', 'bebidas'],
    ['Oat milk', 'Bebida de avena', 'bebidas'],
    ['Soy milk', 'Bebida de soya', 'bebidas'],
    ['Rice milk', 'Bebida de arroz', 'bebidas'],
    ['Cashew milk', 'Bebida de castaña de cajú', 'bebidas'],
    ['Coffee, instant, regular', 'Café instantáneo', 'bebidas'],
    ['Coffee, decaffeinated, brewed', 'Café descafeinado preparado', 'bebidas'],
    ['Tea, herbal, brewed', 'Infusión de hierbas', 'bebidas'],
    ['Cornstarch', 'Almidón de maíz (maicena)', 'cereales'],
    ['Tapioca starch', 'Almidón de tapioca', 'cereales'],
    ['Potato starch', 'Fécula de papa', 'cereales'],
    ['Corn tortillas', 'Tortilla de maíz', 'cereales'],
    ['Rice cakes', 'Tortitas de arroz', 'cereales'],
    ['Pasta, spaghetti, dry', 'Espaguetis', 'cereales'],
    ['Pasta, macaroni, dry', 'Macarrones', 'cereales'],
    ['Pasta, penne, dry', 'Pasta penne', 'cereales'],
    ['Mayonnaise', 'Mayonesa', 'salsas_condimentos'],
    ['Tomato paste', 'Pasta de tomate', 'salsas_condimentos'],
    ['Tomato puree', 'Puré de tomate', 'salsas_condimentos'],
    ['Vinegar, apple cider', 'Vinagre de manzana', 'salsas_condimentos'],
    ['Vinegar, balsamic', 'Vinagre balsámico', 'salsas_condimentos'],
    ['Hot sauce', 'Salsa picante', 'salsas_condimentos'],
    ['Sriracha', 'Salsa sriracha', 'salsas_condimentos'],
    ['Pesto', 'Salsa pesto', 'salsas_condimentos'],
    ['Barbecue sauce', 'Salsa barbacoa', 'salsas_condimentos'],
    ['Spices, cumin, ground', 'Comino molido', 'hierbas_especias'],
    ['Spices, coriander, ground', 'Cilantro molido (semillas)', 'hierbas_especias'],
    ['Spices, chili flakes', 'Ají seco triturado', 'hierbas_especias'],
    ['Spices, smoked paprika', 'Pimentón ahumado', 'hierbas_especias'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: bebidas y básicos habituales de despensa', () => {
  const cases: Array<[string, string, string]> = [
    ['coffee, espresso', 'Café espresso', 'bebidas'],
    ['coffee, cappuccino', 'Cappuccino', 'bebidas'],
    ['coffee, latte', 'Café latte', 'bebidas'],
    ['cocoa, hot', 'Chocolate caliente', 'bebidas'],
    ['broth, chicken', 'Caldo de pollo', 'comidas_preparadas'],
    ['broth, beef', 'Caldo de vacuno', 'comidas_preparadas'],
    ['broth, vegetable', 'Caldo de verduras', 'comidas_preparadas'],
    ['bouillon cube', 'Cubo de caldo', 'salsas_condimentos'],
    ['mustard, prepared', 'Mostaza preparada', 'salsas_condimentos'],
    ['pickles, cucumber', 'Pepinillos encurtidos', 'salsas_condimentos'],
    ['olives, green', 'Aceitunas verdes', 'salsas_condimentos'],
    ['olives, ripe', 'Aceitunas negras', 'salsas_condimentos'],
    ['salsa, ready-to-serve', 'Salsa mexicana', 'salsas_condimentos'],
    ['jam, strawberry', 'Mermelada de frutilla', 'salsas_condimentos'],
    ['sugar, brown', 'Azúcar rubia', 'salsas_condimentos'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: preparaciones habituales de cereales, legumbres, huevos y carnes', () => {
  const cases: Array<[string, string, string]> = [
    ['oatmeal, cooked', 'Avena cocida', 'cereales'],
    ['pancakes', 'Panqueques', 'cereales'],
    ['waffles', 'Waffles', 'cereales'],
    ['French toast', 'Tostadas francesas', 'cereales'],
    ['cornbread', 'Pan de maíz', 'cereales'],
    ['rice, brown, cooked', 'Arroz integral cocido', 'cereales'],
    ['rice, white, cooked', 'Arroz blanco cocido', 'cereales'],
    ['quinoa, cooked', 'Quinua cocida', 'cereales'],
    ['beans, baked', 'Porotos horneados', 'legumbres'],
    ['peas, split, cooked', 'Arvejas partidas cocidas', 'legumbres'],
    ['lentils, canned', 'Lentejas en conserva', 'legumbres'],
    ['chickpeas, canned', 'Garbanzos en conserva', 'legumbres'],
    ['tofu, firm', 'Tofu firme', 'legumbres'],
    ['egg, fried', 'Huevo frito', 'huevos'],
    ['egg, poached', 'Huevo pochado', 'huevos'],
    ['egg, scrambled', 'Huevos revueltos', 'huevos'],
    ['egg, omelet', 'Tortilla de huevo', 'huevos'],
    ['chicken, breast, roasted', 'Pechuga de pollo asada', 'carnes'],
    ['turkey, breast, roasted', 'Pechuga de pavo asada', 'carnes'],
    ['beef, ground, cooked', 'Carne molida de vacuno cocida', 'carnes'],
    ['pork, ground, cooked', 'Carne molida de cerdo cocida', 'carnes'],
    ['sausage, pork', 'Salchicha de cerdo', 'carnes'],
    ['bacon, cooked', 'Tocino cocido', 'carnes'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: lácteos, bebidas y preparaciones de consumo frecuente', () => {
  const cases: Array<[string, string, string]> = [
    ['Yogurt, plain', 'Yogur natural', 'lacteos'],
    ['Yogurt, vanilla', 'Yogur de vainilla', 'lacteos'],
    ['Cream cheese', 'Queso crema', 'lacteos'],
    ['Cottage cheese', 'Queso cottage', 'lacteos'],
    ['Chocolate milk', 'Leche chocolatada', 'lacteos'],
    ['Lime juice', 'Jugo de lima', 'bebidas'],
    ['Fruit smoothie', 'Batido de frutas', 'bebidas'],
    ['Vegetable juice', 'Jugo de verduras', 'bebidas'],
    ['Rice cereal', 'Cereal de arroz', 'cereales'],
    ['Instant oatmeal', 'Avena instantánea', 'cereales'],
    ['Whipped cream', 'Crema batida', 'lacteos'],
    ['Salsa verde', 'Salsa verde', 'salsas_condimentos'],
    ['Coleslaw', 'Ensalada de repollo', 'comidas_preparadas'],
    ['Chicken nuggets', 'Nuggets de pollo', 'comidas_preparadas'],
    ['Fish sticks', 'Bastones de pescado', 'comidas_preparadas'],
    ['Meatballs', 'Albóndigas', 'comidas_preparadas'],
    ['Fried chicken', 'Pollo frito', 'comidas_preparadas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: especias, semillas aromáticas y hierbas adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Spices, celery seed', 'Semillas de apio'],
    ['Spices, dill seed', 'Semillas de eneldo'],
    ['Spices, poppy seed', 'Semillas de amapola'],
    ['Spices, savory', 'Ajedrea'],
    ['Spices, marjoram', 'Mejorana'],
    ['Spices, tarragon', 'Estragón'],
    ['Spices, chervil', 'Perifollo'],
    ['Spices, celery salt', 'Sal de apio'],
    ['Spices, onion flakes', 'Cebolla en hojuelas'],
    ['Spices, garlic flakes', 'Ajo en hojuelas'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'hierbas_especias', description);
  }
});


test('glosario: ingredientes cotidianos adicionales de despensa y verduras', () => {
  const cases: Array<[string, string, string]> = [
    ['Capers, canned', 'Alcaparras', 'salsas_condimentos'],
    ['Tomatoes, sun-dried', 'Tomates deshidratados', 'verduras'],
    ['Sauerkraut', 'Chucrut', 'verduras'],
    ['Anchovy paste', 'Pasta de anchoas', 'pescados_mariscos'],
    ['Peppers, jalapeno, pickled', 'Jalapeño encurtido', 'verduras'],
    ['Artichokes, canned', 'Alcachofas en conserva', 'verduras'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: partes y productos de huevo', () => {
  const cases: Array<[string, string]> = [
    ['Egg, white, raw', 'Clara de huevo cruda'],
    ['Egg, yolk, raw', 'Yema de huevo cruda'],
    ['Egg, white, dried', 'Clara de huevo deshidratada'],
    ['Egg, yolk, dried', 'Yema de huevo deshidratada'],
    ['Egg, whole, dried', 'Huevo entero deshidratado'],
    ['Egg substitute, liquid', 'Sustituto de huevo líquido'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'huevos', description);
  }
});


test('glosario: verduras de hoja y variedades de arvejas', () => {
  const cases: Array<[string, string]> = [
    ['Beet greens, raw', 'Hojas de betarraga'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'verduras', description);
  }
});


test('glosario: infusiones habituales preparadas', () => {
  const cases: Array<[string, string]> = [
    ['Tea, black, brewed', 'Té negro preparado'],
    ['Tea, green, brewed', 'Té verde preparado'],
    ['Tea, chamomile, brewed', 'Infusión de manzanilla'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'bebidas', description);
  }
});


test('glosario: frutas preparadas y deshidratadas', () => {
  const cases: Array<[string, string]> = [
    ['Applesauce, canned, unsweetened', 'Compota de manzana'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'frutas', description);
  }
});


test('glosario: yogures con sabor y mezcla de leche y crema', () => {
  const cases: Array<[string, string]> = [
    ['Yogurt, strawberry', 'Yogur de frutilla'],
    ['Yogurt, fruit', 'Yogur con frutas'],
    ['Cream, half and half', 'Mezcla de leche y crema'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'lacteos', description);
  }
});


test('glosario: variedades adicionales de yogur con fruta', () => {
  const cases: Array<[string, string]> = [
    ['Yogurt, blueberry', 'Yogur de arándanos'],
    ['Yogurt, peach', 'Yogur de durazno'],
    ['Yogurt, cherry', 'Yogur de cereza'],
    ['Yogurt, raspberry', 'Yogur de frambuesa'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'lacteos', description);
  }
});


test('glosario: jugos y néctares de frutas adicionales', () => {
  const cases: Array<[string, string]> = [
    ['Watermelon juice', 'Jugo de sandía'],
    ['Mango nectar', 'Néctar de mango'],
    ['Guava nectar', 'Néctar de guayaba'],
    ['Passion fruit juice', 'Jugo de maracuyá'],
    ['Pear juice', 'Jugo de pera'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'bebidas', description);
  }
});


test('glosario: fiambres y embutidos internacionales', () => {
  const cases: Array<[string, string]> = [
    ['Bologna, beef', 'Mortadela de vacuno'],
    ['Mortadella', 'Mortadela'],
    ['Pastrami', 'Pastrami'],
    ['Pepperoni', 'Pepperoni'],
    ['Prosciutto', 'Prosciutto'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'carnes', description);
  }
});


test('glosario: lácteos en polvo y yogur helado', () => {
  const cases: Array<[string, string]> = [
    ['Milk, dry, nonfat, regular', 'Leche en polvo descremada'],
    ['Milk, dry, whole', 'Leche entera en polvo'],
    ['Whey, sweet, dried', 'Suero de leche dulce en polvo'],
    ['Yogurt, frozen', 'Yogur helado'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.startsWith(expected), description + ': ' + out.nameEs);
    assert.equal(out.category, 'lacteos', description);
  }
});



test('glosario: condimentos y derivados vegetales adicionales', () => {
  const cases: Array<[string, string, string]> = [
    ['Vinegar, rice', 'Vinagre de arroz', 'salsas_condimentos'],
    ['Coconut cream', 'Crema de coco', 'bebidas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});


test('glosario: derivados de coco, cítricos y condimentos', () => {
  const cases: Array<[string, string, string]> = [
    ['Coconut milk', 'Leche de coco', 'bebidas'],
    ['Coconut milk, canned', 'Leche de coco en conserva', 'bebidas'],
    ['Coconut meat', 'Pulpa de coco cruda', 'frutas'],
    ['Coconut, shredded', 'Coco rallado', 'frutas'],
    ['Orange peel', 'Cáscara de naranja cruda', 'frutas'],
    ['Lemon peel', 'Cáscara de limón cruda', 'frutas'],
    ['Ginger root', 'Jengibre fresco crudo', 'verduras'],
    ['Balsamic vinegar', 'Vinagre balsámico', 'salsas_condimentos'],
    ['Apple cider vinegar', 'Vinagre de manzana', 'salsas_condimentos'],
    ['White wine vinegar', 'Vinagre de vino blanco', 'salsas_condimentos'],
    ['Red wine vinegar', 'Vinagre de vino tinto', 'salsas_condimentos'],
    ['Kimchi', 'Kimchi fermentado', 'verduras'],
    ['Olive tapenade', 'Tapenade de aceitunas', 'salsas_condimentos'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.equal(out.nameEs, expected, description);
    assert.equal(out.category, category, description);
  }
});


test('glosario: corrige pendientes cotidianos de SR Legacy sin promover familias excluidas', () => {
  const cases: Array<[string, string, string]> = [
    ['Java-plum, (jambolan), raw', 'Jambolán', 'frutas'],
    ['Cornsalad, raw', 'Canónigos', 'verduras'],
    ['Beans, snap, canned, all styles, seasoned, solids and liquids', 'Porotos verdes', 'verduras'],
    ['Fruit juice smoothie, ODWALLA, ORIGINAL SUPERFOOD', 'Batido de frutas', 'jugos'],
    ['Kiwifruit, ZESPRI SunGold, raw', 'Kiwi', 'frutas'],
    ['Lemon juice from concentrate, bottled, CONCORD', 'Jugo de limón', 'bebidas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: bebidas comerciales sin conservar marcas en el nombre canónico', () => {
  const cases: Array<[string, string, string]> = [
    ['Beverages, Energy drink, FULL THROTTLE', 'Bebida energética', 'bebidas'],
    ['Beverages, Powerade Zero, Mixed Berry', 'Bebida isotónica', 'bebidas'],
    ['Beverages, Propel Zero, fruit-flavored, non-carbonated', 'Bebida isotónica sin calorías', 'bebidas'],
    ['Beverages, The COCA-COLA company, Glaceau Vitamin Water, Revive Fruit Punch, fortified', 'Agua vitaminada', 'bebidas'],
    ['Beverages, tea, herb, other than chamomile, brewed', 'Té', 'bebidas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: productos cotidianos adicionales del lote SR Legacy', () => {
  const cases: Array<[string, string, string]> = [
    ['Candied fruit', 'Fruta confitada', 'dulces_snacks'],
    ['Milk substitutes, fluid, with lauric acid oil', 'Bebida vegetal sustitutiva de leche', 'bebidas'],
    ['Cheese substitute, mozzarella', 'Sustituto de queso tipo mozzarella', 'quesos'],
    ['Oil, PAM cooking spray, original', 'Aceite en aerosol', 'aceites_grasas'],
    ['Oil, vegetable, soybean, refined', 'Aceite vegetal de soya refinado', 'aceites_grasas'],
    ['HORMEL Canadian Style Bacon', 'Tocino canadiense', 'embutidos'],
    ['HORMEL, Cure 81 Ham', 'Jamón', 'carnes'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: productos vegetales clasificados por su uso culinario y no por taxonomía USDA', () => {
  const cases: Array<[string, string, string]> = [
    ['SILK Plain soy yogurt', 'Yogur vegetal de soya', 'lacteos'],
    ['Soy sauce made from soy (tamari)', 'Salsa de soya', 'salsas_condimentos'],
    ['Soy flour, defatted', 'Harina de soya', 'harinas_panaderia'],
    ['Carob flour', 'Harina de algarroba', 'harinas_panaderia'],
    ['Vermicelli, made from soy', 'Fideos de soya', 'pastas'],
    ['HOUSE FOODS Premium Firm Tofu', 'Tofu', 'legumbres'],
    ['Noodles, chinese, cellophane or long rice (mung beans), dehydrated', 'Fideos de vidrio', 'pastas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: incluye quesos procesados que se usan como alimentos cotidianos', () => {
  const cases: Array<[string, string, string]> = [
    ['Cheese food, pasteurized process, swiss', 'Producto de queso procesado', 'quesos'],
    ['Cheese product, pasteurized process, American, vitamin D fortified', 'Producto de queso procesado', 'quesos'],
    ['KRAFT FREE Singles American Nonfat Pasteurized Process Cheese Product', 'Producto de queso procesado', 'quesos'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: separa mezclas de verduras de las legumbres secas', () => {
  const cases: Array<[string, string]> = [
    ['Peas and onions, canned, solids and liquids', 'Arvejas con cebolla'],
    ['Corn with red and green peppers, canned, solids and liquids', 'Choclo con pimientos rojos y verdes'],
  ];
  for (const [description, expected] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, 'verduras', description);
  }
});


test('glosario: cubre bebidas comerciales e isotónicas adicionales', () => {
  const cases: Array<[string, string, string]> = [
    ['Beverages, Powerade Zero Ion4, calorie-free, assorted flavors', 'Bebida isotónica', 'bebidas'],
    ['Beverages, FUZE, orange mango, fortified with vitamins A, C, E, B6', 'Bebida sabor naranja y mango', 'bebidas'],
    ['Beverages, vegetable and fruit juice blend, 100% juice, with added vitamins A, C, E', 'Mezcla de jugo de verduras y frutas', 'jugos'],
    ['Beverages, yellow green colored citrus soft drink with caffeine', 'Refresco', 'bebidas'],
    ['Beverages, Wine, non-alcoholic', 'Vino sin alcohol', 'bebidas'],
    ['Whiskey sour mix, bottled, with added potassium and sodium', 'Mezcla para cóctel whiskey sour sin alcohol', 'bebidas'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});


test('glosario: recupera pastas sin gluten y extractos de uso culinario', () => {
  const cases = [
    'Pasta, gluten-free, brown rice flour, cooked, TINKYADA',
    'Pasta, gluten-free, corn and rice flour, cooked',
    'Pasta, gluten-free, corn flour and quinoa flour, cooked, ANCIENT HARVEST',
    'Pasta, gluten-free, rice flour and rice bran extract, cooked, DE BOLES',
    'Vanilla extract',
    'Vanilla extract, imitation, alcohol',
    'Vanilla extract, imitation, no alcohol',
    'Vinegar, distilled',
  ];
  for (const description of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
  }
});

test('glosario v38: amplía todas las familias alimentarias pendientes de SR Legacy', () => {
  const cases: Array<[string, string, string]> = [
    ['Tofu yogurt', 'Yogur vegetal de soya', 'lacteos'],
    ['Papad', 'Papad', 'dulces_snacks'],
    ['Lima beans, immature seeds, raw', 'Porotos lima', 'legumbres'],
    ['Pigeonpeas, immature seeds, raw', 'Gandules', 'legumbres'],
    ['Hyacinth-beans, immature seeds, raw', 'Porotos jacinto', 'legumbres'],
    ['Game meat, bison, ground, raw', 'Carne de caza', 'carnes'],
    ['Succotash, (corn and limas), cooked, boiled, drained, without salt', 'Mezcla de choclo y habas de Lima', 'verduras'],
    ['Cowpeas, young pods with seeds, raw', 'Vainas tiernas de caupí', 'verduras'],
    ['Cowpeas, leafy tips, cooked, boiled, drained, without salt', 'Hojas tiernas de caupí', 'verduras'],
    ['Yardlong bean, raw', 'Poroto largo asiático', 'verduras'],
    ['Beans, fava, in pod, raw', 'Habas en vaina', 'verduras'],
    ['Alfalfa seeds, sprouted, raw', 'Brotes de alfalfa', 'verduras'],
    ['Wasabi, root, raw', 'Wasabi', 'verduras'],
    ['Fungi, Cloud ears, dried', 'Hongo oreja de nube', 'hongos'],
    ["Jew's ear, (pepeao), raw", 'Hongo oreja de nube', 'hongos'],
    ['Pepper, banana, raw', 'Ají banana', 'verduras'],
    ['Pickles, chowchow, with cauliflower onion mustard, sweet', 'Encurtido chowchow', 'salsas_condimentos'],
    ['Tomato products, canned, sauce, with tomato tidbits', 'Salsa de tomate en conserva', 'salsas_condimentos'],
    ['Soybean, curd cheese', 'Tofu', 'legumbres'],
    ['Chicken, meatless, breaded, fried', 'Pollo vegetal', 'comidas_preparadas'],
    ['Luncheon slices, meatless', 'Fiambre vegetal en láminas', 'embutidos'],
    ['Meatballs, meatless', 'Albóndigas vegetales', 'comidas_preparadas'],
    ['Vegetarian fillets', 'Filetes vegetales', 'comidas_preparadas'],
    ['Frankfurter, meatless', 'Vienesas vegetales', 'embutidos'],
    ['Sausage, meatless', 'Salchicha vegetal', 'embutidos'],
    ['Bacon bits, meatless', 'Trocitos vegetales sabor tocino', 'dulces_snacks'],
    ['Shake N Bake Original Recipe, Coating for Pork, dry', 'Mezcla para empanizar', 'salsas_condimentos'],

    ['Winged bean tuber, raw', 'Tubérculo de poroto alado', 'verduras'],
    ['Winged bean leaves, raw', 'Hojas de poroto alado', 'verduras'],
    ['Radish seeds, sprouted, raw', 'Brotes de rábano', 'verduras'],
    ['Parsley, freeze-dried', 'Perejil liofilizado', 'hierbas_especias'],
    ['Corn pudding, home prepared', 'Budín de choclo', 'comidas_preparadas'],
    ['Spinach souffle', 'Soufflé de espinaca', 'comidas_preparadas'],
    ['Crab cakes, home recipe', 'Pasteles de cangrejo', 'comidas_preparadas'],
    ['Beerwurst', 'Salchicha tipo beerwurst', 'embutidos'],
    ['Yokan, prepared from adzuki beans and sugar', 'Yokan', 'dulces_snacks'],
    ['SILK Hazelnut Creamer', 'Crema vegetal de avellana', 'lacteos'],
    ['Reddi Wip Fat Free Whipped Topping', 'Cobertura batida sin grasa', 'lacteos'],
    ['Vegetables, mixed (corn, lima beans, peas, green beans, carrots) canned, no salt added', 'Verduras', 'verduras'],
    ['Potatoes, scalloped, home-prepared with butter', 'Papa', 'tuberculos_raices'],
    ['Potatoes, mashed, dehydrated, granules without milk, dry form', 'Papa', 'tuberculos_raices'],
    ['Tomato products, canned, sauce, with tomato tidbits', 'Salsa de tomate en conserva', 'salsas_condimentos'],
    ['Waterchestnuts, chinese, (matai), raw', 'Castaña de agua', 'verduras'],
    ['Butterbur, (fuki), raw', 'Petasita', 'verduras'],
    ['Vinespinach, (basella), raw', 'Espinaca de Malabar', 'verduras'],
  ];
  for (const [description, expected, category] of cases) {
    const out = classifyUsda({ description });
    assert.equal(out.status, 'approved', description + ': ' + out.unknownTerms.join(','));
    assert.ok(out.nameEs.toLowerCase().startsWith(expected.toLowerCase()), description + ': ' + out.nameEs);
    assert.equal(out.category, category, description);
  }
});
