// Clasificador y traductor determinista para descripciones de USDA FDC.
//
// No usa IA ni adivina: compone el nombre en español SOLO con términos del
// glosario (glossary.ts). Cualquier segmento desconocido → `pending_review`
// y queda registrado en `unknownTerms`. Los platos / recetas → `rejected`.

import {
  DISH_PATTERNS, HEADS, MODS, REJECT_SOURCE_CATEGORIES, STATE_ADJ_ES, STATE_LABEL_ES,
} from './glossary.ts';
import type { CutDef, Gender, HeadDef, ModDef, Num, StateCode, SubDef } from './glossary.ts';

export type ReviewStatus = 'approved' | 'pending_review' | 'rejected';

export interface Classification {
  status: ReviewStatus;
  reason?: string;            // motivo si no está aprobado
  nameEs: string;
  category: string;
  subcategory: string;
  variety: string;
  preparationState: StateCode;
  preparationLabel: string;
  foodType: 'generic' | 'ingredient' | 'prepared_food';
  synonyms: string[];
  regionalNames: string[];
  confidence: number;
  method: typeof CLASSIFIER_VERSION;
  unknownTerms: string[];
}

// v39: detección de platos más precisa (ver DISH_INGREDIENT_EXCEPTIONS y la
// evaluación sin paréntesis). Impacto en datos existentes: ninguno por sí
// mismo. Las filas aprobadas no se vuelven a clasificar (el upsert solo
// completa nulos); los pendientes toman la nueva versión al reclasificarse y
// los rechazados registrados con otra versión pueden reevaluarse
// (acción `reevaluate_rejected`). Las exclusiones por categoría USDA NO
// cambian: son decisiones de producto pendientes (docs/AUDITORIA_CORRECCIONES.md).
// v40: las bebidas alcohólicas nunca se aprueban automáticamente (isAlcoholicBeverage); antes
// «Alcoholic beverage, beer/wine…» se aprobaba como Cerveza/Vino porque la categoría USDA real
// («Alcoholic Beverages») no coincidía con la excluida. Impacto: solo clasificaciones NUEVAS;
// las filas ya aprobadas no se modifican (el upsert solo rellena nulos) y se listan con la
// consulta de docs/AUDITORIA_RONDA2.md para revisión manual.
export const CLASSIFIER_VERSION = 'glossary_v40';

// ---------------- Índice de cabezas ----------------
interface HeadHit {
  head: HeadDef;
  consumed: number;
  promotedSub?: SubDef;       // la cabeza provino de un sub promovido
}

const normalizeLookup = (value: string): string => value
  .toLowerCase()
  .replace(/[’‘]/g, "'")
  .replace(/[‐‑‒–—-]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function lookupRecord<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  if (!record) return undefined;
  if (record[key] !== undefined) return record[key];
  const normalized = normalizeLookup(key);
  for (const [candidate, value] of Object.entries(record)) {
    if (normalizeLookup(candidate) === normalized) return value;
  }
  return undefined;
}

const headIndex = new Map<string, HeadDef>();
const promotedIndex = new Map<string, { head: HeadDef; sub: SubDef }>();

for (const h of HEADS) {
  for (const k of h.keys) {
    headIndex.set(k.toLowerCase(), h);
    const normalized = normalizeLookup(k);
    if (!headIndex.has(normalized)) headIndex.set(normalized, h);
  }
  if (h.promoteSubs && h.subs) {
    for (const [k, sub] of Object.entries(h.subs)) {
      promotedIndex.set(k.toLowerCase(), { head: h, sub });
      const normalized = normalizeLookup(k);
      if (!promotedIndex.has(normalized)) promotedIndex.set(normalized, { head: h, sub });
    }
  }
}

const headPrefixKeys = [...headIndex.keys()].sort((a, b) => b.length - a.length);

const BRAND_PREFIXES = new Set([
  'pillsbury', 'nabisco', 'glutino', 'schar', 'ocean spray', 'silk', 'silk plain', 'silk vanilla', 'silk plus omega-3 dha', 'silk plus for bone health', 'silk plus fiber', 'silk unsweetened', 'silk coffee', 'silk key lime', 'silk banana-strawberry', 'vitasoy usa',
  'the coca-cola company', 'coca-cola', 'kraft', 'kraft foods',
  "uncle ben's", 'uncle bens', 'chobani', 'nestle', 'abbott',
  'cytosport', 'zevia', 'gerolsteiner brunnen gmbh & co. kg',
  "mott's", 'motts', 'pepsico quaker', 'red bull', 'rockstar',
  'snapple', 'v8 splash smoothies', 'v8 v-fusion juices',
  'odwalla', 'unilever', 'fuze', 'powerade', 'amp', 'vault', 'minute maid', 'sprite', 'ovaltine', 'continental mills', 'george weston bakeries',
  'bimbo bakeries usa', 'keebler', 'goya crackers', 'heinz',
  'martha white foods', 'mckee baking', 'tinkyada', 'ancient harvest',
  'de boles', 'oscar mayer', 'hormel always tender', 'hormel',
].map(normalizeLookup));


// USDA a veces concatena cabeza y descriptor en el primer segmento
// («lemon juice from concentrate»). Separar solo cuando hay una cabeza
// conocida al principio; el resto sigue pasando por el glosario de MODS.
function splitLeadingHead(segs: string[]): string[] {
  if (!segs.length) return segs;
  const first = normalizeLookup(segs[0]);
  // Si el segmento completo ya es una cabeza válida, no lo partimos por
  // una cabeza más corta (p. ej. «water convolvulus» o «tomato and vegetable juice»).
  const exact = headIndex.get(first) ?? headIndex.get(normalizeLookup(stripParens(first)));
  if (exact) return segs;
  for (const key of headPrefixKeys) {
    if (first.startsWith(key + ' ')) {
      const remainder = first.slice(key.length).trim();
      return [key, ...(remainder ? [remainder] : []), ...segs.slice(1)];
    }
  }
  return segs;
}

const stripParens = (s: string) => s.replace(/\s*\([^)]*\)/g, '').trim();

export function splitTop(description: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of description) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((s) => s.length > 0);
}

function findHead(segs: string[]): HeadHit | undefined {
  // USDA antepone a veces una familia genérica («Beverages, tea, ...»).
  // Si el segmento siguiente ya identifica un alimento del glosario, esa
  // cabeza específica debe prevalecer sobre la etiqueta de familia.
  const genericPrefixes = new Set([
    'beverages', 'nuts', 'seeds', 'mollusks', 'fungi', 'seaweed',
    'vegetables', 'fruits', 'fruit', 'cereals', 'grains', 'spices', 'herbs',
    'shellfish', 'crustaceans', 'fish products', 'dairy products', 'fish', 'meats',
    // En SR Legacy estos términos describen la familia del producto, no la cabeza.
    'bread', 'cookies', 'crackers', 'carbonated', 'pastry',
  ]);
  if (segs.length > 1 && genericPrefixes.has(stripParens(segs[0]).toLowerCase())) {
    const specific = findHead(splitLeadingHead(segs.slice(1)));
    // Una familia («Cookies, sandwich…») nunca introduce un plato preparado: «sandwich»
    // describe el tipo de galleta, no un sándwich. Sin esta guarda se aprobaba como plato.
    if (specific && specific.head.cat !== 'comidas_preparadas') return { ...specific, consumed: specific.consumed + 1 };
  }


  // Marcas conocidas pueden aparecer entre la familia genérica y el alimento.
  // Solo se omiten si después se encuentra una cabeza explícita del glosario.
  for (let offset = 0; offset < Math.min(3, segs.length - 1); offset++) {
    const prefix = normalizeLookup(stripParens(segs[offset] ?? ''));
    if (!BRAND_PREFIXES.has(prefix)) continue;
    const brandedSegments = splitLeadingHead(segs.slice(offset + 1));
    const brandedHit = findHead(brandedSegments);
    if (brandedHit) return { ...brandedHit, consumed: brandedHit.consumed + offset + 1 };
  }

  const max = Math.min(5, segs.length);
  for (let n = max; n >= 1; n--) {
    const joined = segs.slice(0, n).join(', ');
    const direct = headIndex.get(joined) ?? headIndex.get(stripParens(joined)) ?? headIndex.get(normalizeLookup(joined)) ?? headIndex.get(normalizeLookup(stripParens(joined)));
    if (direct) return { head: direct, consumed: n };
    const promoted = promotedIndex.get(joined) ?? promotedIndex.get(stripParens(joined)) ?? promotedIndex.get(normalizeLookup(joined)) ?? promotedIndex.get(normalizeLookup(stripParens(joined)));
    if (promoted) return { head: promoted.head, consumed: n, promotedSub: promoted.sub };
  }

  // Algunos registros de productos horneados comienzan con marca o descripción comercial.
  // Solo se recuperan cabezas inequívocas al final del primer segmento.
  const safeSuffixHeads = [
    'biscuits', 'waffles', 'waffle', 'cookies', 'cookie', 'crackers', 'pepperoni', 'luncheon meat',
    'doughnuts', 'muffins', 'muffin', 'sausage', 'bologna', 'salami', 'ham', 'canadian style bacon',
    'noodles', 'tofu', 'soy yogurt', 'soy sauce', 'soymilk', 'soy milk', 'juice drinks', 'juice drink',
    'bread', 'rolls', 'pancakes', 'pastry', 'tortillas', 'sour cream',
    'cream cheese', 'cheese spread', 'cheese food', 'cheese product', 'ice cream', 'english muffins',
    'danish pastry', 'toaster pastries', 'wonton wrappers', 'chow mein', 'cinnamon rolls', 'cream puff', 'eclair',
    'macaroni', 'fruit juice smoothie', 'pie crust', 'cranberry juice', 'orange juice', 'apple juice', 'grape juice', 'energy drink', 'beverage mix', 'drink mix', 'instant breakfast powder', 'water', 'coffee', 'tea', 'lemonade', 'soft drink', 'soft drink with caffeine', 'ginger ale', 'club soda', 'cola', 'root beer', 'limeade', 'chocolate-flavored soda', 'wafers', 'biscuit mix', 'brownie mix', 'muffin mix', 'stuffing mix', 'french loaf', 'cookie crumb topping', 'cookie cakes', 'malt powder', 'gatorade',
  ];
  // Marcas y nombres comerciales pueden ocupar segmentos iniciales antes de la cabeza real.
  for (let offset = 0; offset < Math.min(4, segs.length); offset++) {
    const candidate = stripParens(segs[offset] ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    for (const key of safeSuffixHeads) {
      const normalizedKey = normalizeLookup(key);
      const head = headIndex.get(key) ?? headIndex.get(normalizedKey);
      if (head && (candidate === normalizedKey || candidate.endsWith(' ' + normalizedKey))) {
        return { head, consumed: offset + 1 };
      }
    }
  }
  return undefined;
}

// ---------------- Morfología ----------------
const PREPOSITIONS = new Set(['a', 'al', 'de', 'del', 'en', 'con', 'sin', 'para', 'por', 'solo', 'light']);
// «tipo», «estilo»… son sustantivos: flexionarlos daba «tipa shoyu», «estila suave».
const NOUN_HEADS = new Set(['tipo', 'estilo', 'modelo', 'grado', 'sabor', 'calidad', 'color', 'forma', 'clase']);
const ADJ_E = /e$/;
const ADJ_L = new Set(['integral', 'natural', 'general', 'central']);

export function inflectWord(w: string, g: Gender, n: Num): string {
  if (/o$/.test(w)) return w.slice(0, -1) + (g === 'f' ? 'a' : 'o') + (n === 'p' ? 's' : '');
  if (ADJ_E.test(w)) return w + (n === 'p' ? 's' : '');
  if (ADJ_L.has(w)) return w + (n === 'p' ? 'es' : '');
  return w;
}

/** Flexiona la primera palabra de una frase salvo que empiece por preposición. */
export function inflectPhrase(phrase: string, g: Gender, n: Num): string {
  const m = phrase.match(/^([^\s(]+)(.*)$/);
  if (!m) return phrase;
  const first = m[1];
  if (PREPOSITIONS.has(first.toLowerCase())) return phrase;
  // Sustantivos que encabezan la frase («tipo shoyu», «estilo suave»): no son adjetivos.
  if (NOUN_HEADS.has(first.toLowerCase())) return phrase;
  return inflectWord(first, g, n) + m[2];
}

/** «cruda cruda» → «cruda»: una palabra repetida de forma consecutiva nunca es intencionada. */
export function collapseRepeatedWords(s: string): string {
  // Solo palabras de estado/adjetivo: «Cara Cara» o «camu camu» son nombres legítimos y no se tocan.
  return s.replace(/(^|[\s(,])([\p{L}]{3,})(\s+)\2(?=[\s),.]|$)/giu, (m, pre, w) =>
    REPEATABLE_STATE_WORDS.has(w.toLowerCase()) ? pre + w : m);
}
const REPEATABLE_STATE_WORDS = new Set([
  'cruda', 'crudo', 'crudas', 'crudos', 'cocida', 'cocido', 'cocidas', 'cocidos', 'seca', 'seco', 'secas', 'secos',
  'fresca', 'fresco', 'frescas', 'frescos', 'natural', 'naturales', 'integral', 'integrales', 'enlatada', 'enlatado',
  'congelada', 'congelado', 'hervida', 'hervido', 'asada', 'asado', 'frita', 'frito', 'rojo', 'rojos', 'roja', 'rojas',
]);

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------------- Reglas por patrón ----------------
function patternMod(seg: string): ModDef | undefined {
  let m = seg.match(/^(\d+(?:\.\d+)?)% milkfat$/);
  if (m) return { kind: 'note', es: `${m[1]}% de grasa láctea`, inv: true };
  m = seg.match(/^(\d+)% lean(?: meat)?\s*\/\s*(\d+)% fat$/);
  if (m) return { kind: 'part', es: `${m[1]}% magra / ${m[2]}% grasa`, inv: true };
  m = seg.match(/^extra lean \(approximately (\d+(?:\.\d+)?)% fat\)$/);
  if (m) return { kind: 'variety', es: `extra magro, aproximadamente ${m[1]}% de grasa`, inv: true };
  m = seg.match(/^\(?approximately\s*(\d+(?:\.\d+)?)%\s*fat\)?$/);
  if (m) return { kind: 'note', es: `con aproximadamente ${m[1]}% de grasa`, inv: true };
  m = seg.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)%\s*fat$/);
  if (m) return { kind: 'note', es: `con ${m[1]} a ${m[2]}% de grasa`, inv: true };
  m = seg.match(/^\(?over\s*(\d+(?:\.\d+)?)%\)?$/);
  if (m) return { kind: 'note', es: `con más de ${m[1]}%`, inv: true };
  m = seg.match(/^\(?approx\.?\s*(\d+(?:\.\d+)?)%\)?$/);
  if (m) return { kind: 'note', es: `con aproximadamente ${m[1]}%`, inv: true };
  m = seg.match(/^(\d+(?:\.\d+)?) grams protein per (\d+(?:\.\d+)?) ounce$/);
  if (m) return { kind: 'note', es: `${m[1]} gramos de proteína por ${m[2]} onzas`, inv: true };
  m = seg.match(/^(\d+(?:\.\d+)?)\s*g\s*protein\s*\/\s*(\d+(?:\.\d+)?)\s*oz$/);
  if (m) return { kind: 'note', es: `${m[1]} gramos de proteína por ${m[2]} onzas`, inv: true };
  m = seg.match(/^trimmed to (\d+\/\d+|\d+|0)"\s*fat$/);
  if (m) return { kind: 'part', es: `grasa recortada a ${m[1]}"`, inv: true };
  m = seg.match(/^(\d+)% fat$/);
  if (m) return { kind: 'note', es: `${m[1]}% de grasa`, inv: true };
  return undefined;
}

// Orden de prioridad cuando hay varios estados explícitos.
const STATE_PRECEDENCE: StateCode[] = [
  'sprouted_raw', 'frozen', 'fermented', 'pickled', 'smoked', 'fried', 'roasted',
  'grilled', 'baked', 'steamed', 'dried', 'cooked', 'boiled', 'raw', 'as_sold',
];

// ---------------- Clasificación ----------------
function reject(reason: string, description: string): Classification {
  return {
    status: 'rejected', reason, nameEs: description, category: 'otros', subcategory: 'otros',
    variety: 'General', preparationState: 'raw', preparationLabel: STATE_LABEL_ES.raw,
    foodType: 'generic', synonyms: [], regionalNames: [], confidence: 0,
    method: CLASSIFIER_VERSION, unknownTerms: [],
  };
}

function pending(reason: string, description: string, unknown: string[]): Classification {
  return { ...reject(reason, description), status: 'pending_review', unknownTerms: unknown, confidence: 0.3 };
}

/**
 * Excepciones a DISH_PATTERNS. Cada una describe un producto que NO es un plato
 * preparado aunque contenga una palabra «de plato». Añadir aquí solo con prueba.
 */
export const DISH_INGREDIENT_EXCEPTIONS: Array<{ re: RegExp; why: string }> = [
  { re: /\btaco shells?\b/, why: 'cascarón de taco: producto de panadería, no un plato' },
  { re: /^rolls?, (dinner|hamburger|hot dog|hamburger or hot dog)\b/, why: 'panecillo (dinner/hamburger/hot dog rolls): panadería' },
  { re: /^cookies?, [^,]*\bsandwich\b/, why: 'galleta tipo sándwich: es una galleta' },
  { re: /^seeds?, [a-z ]*\bmeal\b/, why: '«meal» = harina/torta de semillas, no una comida' },
  { re: /^salad dressings?\b/, why: 'aderezo: condimento (mayonesa y mostaza ya se aprueban)' },
];

export interface ClassifyInput {
  description: string;
  sourceCategory?: string;
}

/**
 * ¿La descripción USDA es una bebida alcohólica? Se mira la CABEZA del nombre, no cualquier
 * aparición de la palabra: «root beer», «ginger beer», «beer salami», «beer-battered fish» o
 * «vinegar, red wine» no son bebidas alcohólicas. Las versiones sin alcohol no cuentan.
 * Decisión de producto pendiente: mientras no se decida, el alcohol nunca se aprueba solo.
 */
export function isAlcoholicBeverage(description: string): boolean {
  const d = stripParens((description ?? '').toLowerCase()).trim();
  if (!d || /\b(non-?alcoholic|alcohol[- ]free|dealcoholized)\b/.test(d)) return false;
  // Mezclas, extractos, vinagres y salsas no son la bebida («whiskey sour mix», «sherry vinegar»).
  if (/\b(mix|extract|vinegar|sauce|flavou?r(ed|ing)?|seasoning|cooking)\b/.test(d)) return false;
  if (/^alcoholic beverages?\b/.test(d)) return true;
  if (/^(beer|wine|sake|champagne|liqueur|hard cider|cider, hard|malt liquor)(?![-\w])/.test(d)) return true;
  return /\b\d{2,3} proof\b/.test(d);
}

export function classifyUsda(input: ClassifyInput): Classification {
  const description = (input.description ?? '').trim();
  if (!description) return reject('descripcion_vacia', description);
  const lower = description.toLowerCase();
  // Los patrones de plato se evalúan SIN el contenido entre paréntesis: ahí USDA
  // lista ejemplos o variantes («Crackers, saltines (includes oyster, soda, soup)»).
  const lowerForDish = stripParens(lower.replace(/salad or cooking/g, ' '));

  if (input.sourceCategory && REJECT_SOURCE_CATEGORIES.has(input.sourceCategory.trim().toLowerCase())) {
    return reject(`categoria_excluida:${input.sourceCategory}`, description);
  }
  if (isAlcoholicBeverage(description)) return reject('bebida_alcoholica', description);
  // Ingredientes / productos de panadería cuyo nombre contiene una palabra de plato
  // (taco, dinner, hamburger, sandwich, meal, dressing). Lista cerrada y justificada.
  const isDishException = DISH_INGREDIENT_EXCEPTIONS.some((e) => e.re.test(lowerForDish));
  if (!isDishException) {
    for (const re of DISH_PATTERNS) {
      if (re.test(lowerForDish)) return reject('receta_o_plato_preparado', description);
    }
  }

  const segs = splitLeadingHead(splitTop(lower));
  const hit = findHead(segs);
  if (!hit) return pending('cabeza_desconocida', description, [stripParens(segs[0] ?? lower)]);

  const { head } = hit;
  const unknown: string[] = [];
  let i = hit.consumed;

  // Segundo nivel (especie, variedad principal…).
  let sub: SubDef | undefined = hit.promotedSub;
  if (!sub && head.subs) {
    for (let n = Math.min(4, segs.length - i); n >= 1 && !sub; n--) {
      const joined = segs.slice(i, i + n).join(', ');
      const s = head.subs[joined] ?? head.subs[stripParens(joined)];
      if (s) { sub = s; i += n; }
    }
    if (!sub && head.subRequired) {
      return pending('sub_desconocido', description, [segs[i] ?? '(falta especificación)']);
    }
  }

  let cut: CutDef | undefined;
  let cutKey = '';
  const varieties: Array<{ es: string; inv: boolean }> = [];
  const parts: string[] = [];
  const notes: string[] = [];
  const states: Array<{ state: StateCode; adj?: string }> = [];
  const flags = new Set<string>();

  while (i < segs.length) {
    const seg = segs[i];
    // 1) cortes (con combinación «lomo|chuleta»)
    if (head.cuts) {
      const combo = cutKey ? lookupRecord(head.cuts, `${cutKey}|${seg}`) ?? lookupRecord(head.cuts, `${cutKey}|${stripParens(seg)}`) : undefined;
      if (combo) { cut = combo; cutKey = `${cutKey}|${seg}`; i++; continue; }
      const single = !cut ? lookupRecord(head.cuts, seg) ?? lookupRecord(head.cuts, stripParens(seg)) : undefined;
      if (single) { cut = single; cutKey = seg; i++; continue; }
    }
    // 2) modificadores de 2 segmentos y de 1 segmento
    let mod: ModDef | undefined;
    let used = 1;
    if (i + 1 < segs.length) {
      const two = `${seg}, ${segs[i + 1]}`;
      if (MODS[two] ?? lookupRecord(MODS, two)) { mod = MODS[two] ?? lookupRecord(MODS, two); used = 2; }
    }
    if (!mod) mod = MODS[seg] ?? lookupRecord(MODS, seg) ?? MODS[stripParens(seg)] ?? lookupRecord(MODS, stripParens(seg)) ?? patternMod(seg);
    if (!mod) { unknown.push(seg); i++; continue; }
    i += used;
    (mod.flags ?? []).forEach((f) => flags.add(f));

    switch (mod.kind) {
      case 'ignore': break;
      case 'state': states.push({ state: mod.state!, adj: mod.adj }); break;
      case 'flag': break;
      case 'variety': varieties.push({ es: mod.es!, inv: !!mod.inv }); break;
      case 'part': parts.push(mod.inv ? mod.es! : mod.es!); break;
      case 'note':
        notes.push(mod.es!);
        break;
    }
  }

  // ---- Estado de preparación ----
  let state: StateCode | undefined;
  let stateAdj: string | undefined;
  if (flags.has('canned')) {
    state = flags.has('drained') ? 'canned_drained' : 'canned_liquid';
  } else if (states.length > 0) {
    const ordered = [...states].sort(
      (a, b) => STATE_PRECEDENCE.indexOf(a.state) - STATE_PRECEDENCE.indexOf(b.state),
    );
    // «cooked» + estado explícito (fried, baked…) → gana el explícito.
    state = ordered[0].state;
    stateAdj = ordered[0].adj;
  } else if (flags.has('cooked')) {
    state = 'cooked';
  } else if (flags.has('boiled')) {
    state = 'boiled';
  } else if (flags.has('dry')) {
    state = 'dry_raw';
  }
  if (state === 'raw' && (sub?.rawIsDry ?? head.rawIsDry)) state = 'dry_raw';
  if (flags.has('cooked') && states.length > 0 && state === 'raw') state = 'raw';
  if (!state && head.defaultState) state = head.defaultState;
  // En productos que se consumen tal como se comercializan, la ausencia de
  // un descriptor de cocción no debe bloquear la clasificación. Carnes,
  // aves y pescados siguen exigiendo estado explícito para no inventarlo.
  if (!state && new Set([
    'frutas', 'verduras', 'bebidas', 'cafe_te_vegetales', 'jugos',
    'dulces_snacks', 'lacteos', 'quesos', 'aceites_grasas',
    'salsas_condimentos', 'frutos_secos_semillas', 'panes',
    'cereales', 'cereales_granos', 'pastas', 'harinas_panaderia', 'embutidos', 'tuberculos_raices', 'hongos', 'hierbas_especias', 'otros_ingredientes',
    'huevos', 'comidas_preparadas',
  ]).has(head.cat)) state = 'as_sold';
  if (!state) unknown.push('(estado de preparación no indicado)');

  // ---- Nombre ----
  let g: Gender = head.g;
  let n: Num = head.n;
  let core: string;
  const synonyms = new Set<string>(head.syn ?? []);
  const regional = new Set<string>(head.reg ?? []);
  const subVarietyText: string[] = [];

  if (cut) {
    core = cut.es; g = cut.g; n = cut.n;
    (cut.syn ?? []).forEach((s) => synonyms.add(s));
    (cut.reg ?? []).forEach((s) => regional.add(s));
    // El nombre base del animal sigue siendo un alias útil (pollo, vacuno…).
    synonyms.add(head.es.toLowerCase());
  } else if (sub && head.subMode === 'noun') {
    core = sub.es; g = sub.g ?? head.g; n = sub.n ?? head.n;
  } else if (sub && head.subMode === 'of') {
    core = `${head.es} de ${sub.es}`;
  } else if (sub && head.subMode === 'adj') {
    core = head.es;
    subVarietyText.push(inflectPhrase(sub.es, g, n));
  } else {
    core = head.es;
  }
  if (sub) {
    (sub.syn ?? []).forEach((s) => synonyms.add(s));
    (sub.reg ?? []).forEach((s) => regional.add(s));
  }

  const nameParts: string[] = [core, ...subVarietyText];
  const varietyOut: string[] = [...subVarietyText];
  for (const v of varieties) {
    const txt = v.inv ? v.es : inflectPhrase(v.es, g, n);
    nameParts.push(txt);
    varietyOut.push(txt);
  }
  const partTexts = parts.map((p) => inflectPhrase(p, g, n));

  const parenItems: string[] = [];
  if (state) {
    const adjBase = stateAdj ?? STATE_ADJ_ES[state];
    if (state === 'dry_raw') {
      nameParts.push(inflectPhrase('seco', g, n));
      parenItems.push(inflectPhrase('crudo', g, n));
    } else if (state === 'canned_drained') {
      nameParts.push('en conserva');
      parenItems.push('escurrido');
    } else if (adjBase) {
      nameParts.push(inflectPhrase(adjBase, g, n));
    }
  }
  parenItems.push(...notes.map((x) => inflectPhrase(x, g, n)));
  // «Chuleta de cerdo, con hueso, magro con grasa, cruda»: las partes se separan con comas.
  const stateWords = nameParts.splice(1 + subVarietyText.length + varieties.length);
  let nameEs = [nameParts.join(' '), ...partTexts, stateWords.join(' ')]
    .filter((x) => x.trim().length > 0).join(', ').replace(/\s+/g, ' ').trim();
  if (partTexts.length === 0) nameEs = [nameParts.join(' '), stateWords.join(' ')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (parenItems.length) nameEs += ` (${parenItems.join(', ')})`;
  nameEs = cap(collapseRepeatedWords(nameEs));

  const varietyFinal = varietyOut.length
    ? cap(varietyOut.join(' '))
    : cut ? cap(cut.es.split(' de ')[0].toLowerCase()) : 'General';

  const finalState: StateCode = state ?? 'raw';
  const base: Classification = {
    status: 'approved', nameEs, category: head.cat, subcategory: head.sub, variety: varietyFinal,
    preparationState: finalState, preparationLabel: STATE_LABEL_ES[finalState],
    foodType: head.type ?? 'generic',
    synonyms: [...synonyms].filter((s) => s && s.toLowerCase() !== nameEs.toLowerCase()),
    regionalNames: [...regional], confidence: 0.95, method: CLASSIFIER_VERSION, unknownTerms: [],
  };

  if (unknown.length > 0) {
    return {
      ...base, status: 'pending_review', reason: 'terminos_sin_traducir',
      confidence: Math.max(0.2, 0.7 - 0.15 * unknown.length), unknownTerms: unknown,
    };
  }
  return base;
}

