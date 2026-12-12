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
  method: 'glossary_v5';
  unknownTerms: string[];
}

export const CLASSIFIER_VERSION = 'glossary_v5';

// ---------------- Índice de cabezas ----------------
interface HeadHit {
  head: HeadDef;
  consumed: number;
  promotedSub?: SubDef;       // la cabeza provino de un sub promovido
}

const headIndex = new Map<string, HeadDef>();
const promotedIndex = new Map<string, { head: HeadDef; sub: SubDef }>();

for (const h of HEADS) {
  for (const k of h.keys) headIndex.set(k.toLowerCase(), h);
  if (h.promoteSubs && h.subs) {
    for (const [k, sub] of Object.entries(h.subs)) promotedIndex.set(k.toLowerCase(), { head: h, sub });
  }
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
  const genericPrefixes = new Set(['beverages']);
  if (segs.length > 1 && genericPrefixes.has(stripParens(segs[0]).toLowerCase())) {
    const specific = findHead(segs.slice(1));
    if (specific) return { ...specific, consumed: specific.consumed + 1 };
  }

  const max = Math.min(5, segs.length);
  for (let n = max; n >= 1; n--) {
    const joined = segs.slice(0, n).join(', ');
    const direct = headIndex.get(joined) ?? headIndex.get(stripParens(joined));
    if (direct) return { head: direct, consumed: n };
    const promoted = promotedIndex.get(joined) ?? promotedIndex.get(stripParens(joined));
    if (promoted) return { head: promoted.head, consumed: n, promotedSub: promoted.sub };
  }

  // Algunos registros de productos horneados comienzan con la marca o una
  // descripción comercial («Pillsbury Golden Layer Buttermilk Biscuits»).
  // Solo se permite recuperar cabezas inequívocas al final del primer segmento;
  // no se adivina a partir de palabras intermedias.
  const first = stripParens(segs[0] ?? '').toLowerCase().replace(/\\s+/g, ' ').trim();
  const safeSuffixHeads = [
    'biscuits', 'waffles', 'waffle', 'cookies', 'crackers', 'doughnuts',
    'muffins', 'muffin', 'sausage', 'bologna', 'noodles',
  ];
  for (const key of safeSuffixHeads) {
    const head = headIndex.get(key);
    if (head && new RegExp('(?:^|\\\\s)' + key.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\  for (let n = max; n >= 1; n--) {
    const joined = segs.slice(0, n).join(', ');
    const direct = headIndex.get(joined) ?? headIndex.get(stripParens(joined));
    if (direct) return { head: direct, consumed: n };
    const promoted = promotedIndex.get(joined) ?? promotedIndex.get(stripParens(joined));
    if (promoted) return { head: promoted.head, consumed: n, promotedSub: promoted.sub };
  }
  return undefined;') + '
}

// ---------------- Morfología ----------------
const PREPOSITIONS = new Set(['a', 'al', 'de', 'del', 'en', 'con', 'sin', 'para', 'por', 'solo', 'light']);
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
  return inflectWord(first, g, n) + m[2];
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------------- Reglas por patrón ----------------
function patternMod(seg: string): ModDef | undefined {
  let m = seg.match(/^(\d+(?:\.\d+)?)% milkfat$/);
  if (m) return { kind: 'note', es: `${m[1]}% de grasa láctea`, inv: true };
  m = seg.match(/^(\d+)% lean meat \/ (\d+)% fat$/);
  if (m) return { kind: 'part', es: `${m[1]}% magra / ${m[2]}% grasa`, inv: true };
  m = seg.match(/^trimmed to (\d+\/\d+|\d+|0)" fat$/);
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

export interface ClassifyInput {
  description: string;
  sourceCategory?: string;
}

export function classifyUsda(input: ClassifyInput): Classification {
  const description = (input.description ?? '').trim();
  if (!description) return reject('descripcion_vacia', description);
  const lower = description.toLowerCase();
  const lowerForDish = lower.replace(/salad or cooking/g, ' ');

  if (input.sourceCategory && REJECT_SOURCE_CATEGORIES.has(input.sourceCategory.trim().toLowerCase())) {
    return reject(`categoria_excluida:${input.sourceCategory}`, description);
  }
  for (const re of DISH_PATTERNS) {
    if (re.test(lowerForDish)) return reject('receta_o_plato_preparado', description);
  }

  const segs = splitTop(lower);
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
      const combo = cutKey ? head.cuts[`${cutKey}|${seg}`] ?? head.cuts[`${cutKey}|${stripParens(seg)}`] : undefined;
      if (combo) { cut = combo; cutKey = `${cutKey}|${seg}`; i++; continue; }
      const single = !cut ? head.cuts[seg] ?? head.cuts[stripParens(seg)] : undefined;
      if (single) { cut = single; cutKey = seg; i++; continue; }
    }
    // 2) modificadores de 2 segmentos y de 1 segmento
    let mod: ModDef | undefined;
    let used = 1;
    if (i + 1 < segs.length) {
      const two = `${seg}, ${segs[i + 1]}`;
      if (MODS[two]) { mod = MODS[two]; used = 2; }
    }
    if (!mod) mod = MODS[seg] ?? MODS[stripParens(seg)] ?? patternMod(seg);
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
    'cereales_granos', 'pastas', 'harinas_panaderia', 'embutidos',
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
  nameEs = cap(nameEs);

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
, 'i').test(first)) {
      return { head, consumed: 1 };
    }
  }
  return undefined;
}

// ---------------- Morfología ----------------
const PREPOSITIONS = new Set(['a', 'al', 'de', 'del', 'en', 'con', 'sin', 'para', 'por', 'solo', 'light']);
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
  return inflectWord(first, g, n) + m[2];
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------------- Reglas por patrón ----------------
function patternMod(seg: string): ModDef | undefined {
  let m = seg.match(/^(\d+(?:\.\d+)?)% milkfat$/);
  if (m) return { kind: 'note', es: `${m[1]}% de grasa láctea`, inv: true };
  m = seg.match(/^(\d+)% lean meat \/ (\d+)% fat$/);
  if (m) return { kind: 'part', es: `${m[1]}% magra / ${m[2]}% grasa`, inv: true };
  m = seg.match(/^trimmed to (\d+\/\d+|\d+|0)" fat$/);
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

export interface ClassifyInput {
  description: string;
  sourceCategory?: string;
}

export function classifyUsda(input: ClassifyInput): Classification {
  const description = (input.description ?? '').trim();
  if (!description) return reject('descripcion_vacia', description);
  const lower = description.toLowerCase();
  const lowerForDish = lower.replace(/salad or cooking/g, ' ');

  if (input.sourceCategory && REJECT_SOURCE_CATEGORIES.has(input.sourceCategory.trim().toLowerCase())) {
    return reject(`categoria_excluida:${input.sourceCategory}`, description);
  }
  for (const re of DISH_PATTERNS) {
    if (re.test(lowerForDish)) return reject('receta_o_plato_preparado', description);
  }

  const segs = splitTop(lower);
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
      const combo = cutKey ? head.cuts[`${cutKey}|${seg}`] ?? head.cuts[`${cutKey}|${stripParens(seg)}`] : undefined;
      if (combo) { cut = combo; cutKey = `${cutKey}|${seg}`; i++; continue; }
      const single = !cut ? head.cuts[seg] ?? head.cuts[stripParens(seg)] : undefined;
      if (single) { cut = single; cutKey = seg; i++; continue; }
    }
    // 2) modificadores de 2 segmentos y de 1 segmento
    let mod: ModDef | undefined;
    let used = 1;
    if (i + 1 < segs.length) {
      const two = `${seg}, ${segs[i + 1]}`;
      if (MODS[two]) { mod = MODS[two]; used = 2; }
    }
    if (!mod) mod = MODS[seg] ?? MODS[stripParens(seg)] ?? patternMod(seg);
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
    'cereales_granos', 'pastas', 'harinas_panaderia', 'embutidos',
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
  nameEs = cap(nameEs);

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
