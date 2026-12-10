// Porciones en español a partir de foodPortions de USDA. Solo se conservan
// las que se pueden traducir con seguridad; el resto se descarta.

const UNITS: Record<string, string> = {
  cup: 'taza', tablespoon: 'cucharada', tbsp: 'cucharada', teaspoon: 'cucharadita', tsp: 'cucharadita',
  slice: 'rebanada', piece: 'trozo', fruit: 'unidad', medium: 'unidad mediana', large: 'unidad grande',
  small: 'unidad pequeña', clove: 'diente', stalk: 'tallo', leaf: 'hoja', 'fl oz': 'onza líquida', oz: 'onza',
  slice_: 'rebanada', cubic_inch: 'pulgada cúbica', patty: 'hamburguesa', fillet: 'filete', breast: 'pechuga',
  egg: 'huevo', steak: 'filete', link: 'unidad', serving: 'porción',
};
const MODIFIERS: Record<string, string> = {
  chopped: 'picado', sliced: 'en rodajas', diced: 'en cubos', cooked: 'cocido', raw: 'crudo', whole: 'entero',
  shredded: 'rallado', mashed: 'en puré', unpacked: 'sin compactar', packed: 'compactado', 'bone and skin removed': 'sin hueso ni piel',
  'without skin': 'sin piel', 'with skin': 'con piel', medium: 'mediano', large: 'grande', small: 'pequeño',
};

export interface Portion { label: string; grams: number }

export function buildPortions(raw: unknown): Portion[] {
  const out: Portion[] = [{ label: '100 g', grams: 100 }];
  if (!Array.isArray(raw)) return out;
  const seen = new Set<number>([100]);
  for (const p of raw as Array<Record<string, any>>) {
    const grams = p?.gramWeight;
    if (typeof grams !== 'number' || !(grams > 0) || grams > 5000) continue;
    const unitRaw = String(p?.measureUnit?.name ?? p?.measureUnit?.abbreviation ?? '').toLowerCase().trim();
    const unit = UNITS[unitRaw];
    if (!unit) continue; // «undetermined» u otras: no se traduce con seguridad
    const modRaw = String(p?.modifier ?? '').toLowerCase().trim();
    let mod = '';
    if (modRaw) {
      const translated = MODIFIERS[modRaw];
      if (!translated) continue; // modificador no traducible → se omite la porción
      mod = ` ${translated}`;
    }
    const amount = typeof p?.amount === 'number' && p.amount > 0 ? p.amount : 1;
    const g = Math.round(grams * 10) / 10;
    if (seen.has(g)) continue;
    seen.add(g);
    out.push({ label: `${trimNum(amount)} ${unit}${mod} (${trimNum(g)} g)`, grams: g });
    if (out.length >= 12) break;
  }
  return out;
}

function trimNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100).replace('.', ',');
}
