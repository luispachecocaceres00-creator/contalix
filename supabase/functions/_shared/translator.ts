export type PreparationStateCode =
  | 'raw'
  | 'dry_raw'
  | 'cooked'
  | 'boiled'
  | 'steamed'
  | 'baked'
  | 'grilled'
  | 'roasted'
  | 'fried'
  | 'dried'
  | 'canned_drained'
  | 'canned_liquid'
  | 'frozen'
  | 'sprouted_raw'
  | 'fermented'
  | 'pickled'
  | 'smoked'
  | 'prepared'
  | 'unknown';

export const PREPARATION_LABELS: Record<PreparationStateCode, string> = {
  raw: 'Crudo',
  dry_raw: 'Seco / Crudo',
  cooked: 'Cocido',
  boiled: 'Hervido',
  steamed: 'Al vapor',
  baked: 'Horneado',
  grilled: 'A la parrilla',
  roasted: 'Asado',
  fried: 'Frito',
  dried: 'Deshidratado',
  canned_drained: 'En conserva (escurrido)',
  canned_liquid: 'En conserva',
  frozen: 'Congelado',
  sprouted_raw: 'Germinado / Crudo',
  fermented: 'Fermentado',
  pickled: 'Encurtido',
  smoked: 'Ahumado',
  prepared: 'Preparado',
  unknown: 'Sin especificar',
};

export interface TranslationResult {
  nameEs: string;
  variety: string;
  preparationState: PreparationStateCode;
  preparationLabel: string;
  originalLanguage: string;
  translationStatus: 'verified' | 'translated' | 'needs_review' | 'untranslated';
  synonyms: string[];
}

export function extractPreparationState(
  text: string,
  category?: string,
  isBranded = false,
): PreparationStateCode {
  const norm = text.toLowerCase();
  if (/\b(canned|tinned|en conserva)\b/.test(norm) && /\b(drained|solids|escurrido)\b/.test(norm)) {
    return 'canned_drained';
  }
  if (/\b(canned|tinned|en conserva|in water|in oil|in brine|al agua|al aceite)\b/.test(norm)) {
    return 'canned_liquid';
  }
  if (/\b(frozen|congelado|congelada)\b/.test(norm)) return 'frozen';
  if (/\b(sprouted|germinado|germinada)\b/.test(norm)) return 'sprouted_raw';
  if (/\b(fermented|fermentado|fermentada|kefir|kimchi|sauerkraut)\b/.test(norm)) return 'fermented';
  if (/\b(pickled|encurtido|encurtida|in vinegar)\b/.test(norm)) return 'pickled';
  if (/\b(smoked|ahumado|ahumada)\b/.test(norm)) return 'smoked';
  if (/\b(steamed|al vapor)\b/.test(norm)) return 'steamed';
  if (/\b(boiled|hervido|hervida)\b/.test(norm)) return 'boiled';
  if (/\b(baked|horneado|horneada)\b/.test(norm)) return 'baked';
  if (/\b(grilled|broiled|a la parrilla|a la plancha)\b/.test(norm)) return 'grilled';
  if (/\b(roasted|toasted|asado|asada|tostado|tostada)\b/.test(norm)) return 'roasted';
  if (/\b(fried|sauteed|frito|frita|salteado)\b/.test(norm)) return 'fried';
  if (/\b(dried|dehydrated|deshidratado|deshidratada|powder|en polvo)\b/.test(norm)) return 'dried';
  if (/\b(cooked|cocido|cocida|cocinado|prepared from|reheated)\b/.test(norm)) return 'cooked';
  if (
    (category === 'legumbres' || category === 'cereales_granos') &&
    /\b(dry|uncooked|mature seeds, raw|seco|seca)\b/.test(norm)
  ) {
    return 'dry_raw';
  }
  if (/\b(raw|fresh|uncooked|crudo|cruda|fresco|fresca)\b/.test(norm)) return 'raw';
  if (/\b(prepared|ready-to-eat|ready to eat|listo para consumir|preparado)\b/.test(norm)) return 'prepared';
  return isBranded ? 'prepared' : 'unknown';
}

// Ordenadas de frases largas a palabras individuales para evitar reemplazos parciales incorrectos.
const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  // Exactos frecuentes de USDA / OFF
  [/\bwhole milk\b/gi, 'leche entera'],
  [/\bskim milk\b/gi, 'leche descremada'],
  [/\bnonfat milk\b/gi, 'leche descremada'],
  [/\bfat[- ]free milk\b/gi, 'leche descremada'],
  [/\blow[- ]fat milk\b/gi, 'leche semidescremada'],
  [/\breduced[- ]fat milk\b/gi, 'leche semidescremada'],
  [/\blactose[- ]free milk\b/gi, 'leche sin lactosa'],
  [/\bcondensed milk\b/gi, 'leche condensada'],
  [/\bevaporated milk\b/gi, 'leche evaporada'],
  [/\bgreek yogurt\b/gi, 'yogur griego'],
  [/\bplain yogurt\b/gi, 'yogur natural'],
  [/\bnatural yogurt\b/gi, 'yogur natural'],
  [/\bcream cheese\b/gi, 'queso crema'],
  [/\bcottage cheese\b/gi, 'queso cottage'],
  [/\bfresh cheese\b/gi, 'queso fresco'],
  [/\baged cheese\b/gi, 'queso curado'],
  [/\bhard cheese\b/gi, 'queso duro'],
  [/\bsoft cheese\b/gi, 'queso blando'],
  [/\bgoat cheese\b/gi, 'queso de cabra'],
  [/\bparmesan cheese\b/gi, 'queso parmesano'],
  [/\bcheddar cheese\b/gi, 'queso cheddar'],
  [/\bmozzarella cheese\b/gi, 'queso mozzarella'],
  [/\bswiss cheese\b/gi, 'queso suizo'],

  // Panes y granos
  [/\bwhole wheat bread\b/gi, 'pan integral de trigo'],
  [/\bwhole[- ]grain bread\b/gi, 'pan integral'],
  [/\bwhite bread\b/gi, 'pan blanco'],
  [/\bsliced bread\b/gi, 'pan de molde'],
  [/\bsandwich bread\b/gi, 'pan de molde'],
  [/\brye bread\b/gi, 'pan de centeno'],
  [/\bpita bread\b/gi, 'pan pita'],
  [/\bsourdough bread\b/gi, 'pan de masa madre'],
  [/\bwheat flour\b/gi, 'harina de trigo'],
  [/\bwhole wheat flour\b/gi, 'harina integral de trigo'],
  [/\ball[- ]purpose flour\b/gi, 'harina de trigo todo uso'],
  [/\bcorn flour\b/gi, 'harina de maíz'],
  [/\boat flour\b/gi, 'harina de avena'],
  [/\balmond flour\b/gi, 'harina de almendra'],
  [/\bwhite rice\b/gi, 'arroz blanco'],
  [/\bbrown rice\b/gi, 'arroz integral'],
  [/\bbasmati rice\b/gi, 'arroz basmati'],
  [/\bjasmine rice\b/gi, 'arroz jazmín'],
  [/\brolled oats\b/gi, 'avena en hojuelas'],
  [/\bsteel[- ]cut oats\b/gi, 'avena cortada'],
  [/\binstant oatmeal\b/gi, 'avena instantánea'],
  [/\bwhole wheat pasta\b/gi, 'pasta integral de trigo'],
  [/\bwhole wheat spaghetti\b/gi, 'espaguetis integrales'],

  // Carnes, aves, pescados y huevos
  [/\bchicken breast\b/gi, 'pechuga de pollo'],
  [/\bchicken thigh\b/gi, 'muslo de pollo'],
  [/\bchicken drumstick\b/gi, 'trutro de pollo'],
  [/\bchicken wing\b/gi, 'alita de pollo'],
  [/\bground chicken\b/gi, 'carne molida de pollo'],
  [/\bturkey breast\b/gi, 'pechuga de pavo'],
  [/\bground turkey\b/gi, 'carne molida de pavo'],
  [/\bground beef\b/gi, 'carne molida de vacuno'],
  [/\bbeef steak\b/gi, 'bife de vacuno'],
  [/\bbeef tenderloin\b/gi, 'filete de vacuno'],
  [/\bbeef sirloin\b/gi, 'lomo liso de vacuno'],
  [/\bbeef ribeye\b/gi, 'lomo vetado de vacuno'],
  [/\bpork chop\b/gi, 'chuleta de cerdo'],
  [/\bpork loin\b/gi, 'lomo de cerdo'],
  [/\bpork belly\b/gi, 'panceta de cerdo'],
  [/\bground pork\b/gi, 'carne molida de cerdo'],
  [/\blamb chop\b/gi, 'chuleta de cordero'],
  [/\bcooked ham\b/gi, 'jamón cocido'],
  [/\bsmoked ham\b/gi, 'jamón ahumado'],
  [/\bturkey ham\b/gi, 'jamón de pavo'],
  [/\bcanned tuna\b/gi, 'atún en conserva'],
  [/\btuna in water\b/gi, 'atún al agua'],
  [/\btuna in oil\b/gi, 'atún al aceite'],
  [/\batlantic salmon\b/gi, 'salmón del Atlántico'],
  [/\bsmoked salmon\b/gi, 'salmón ahumado'],
  [/\bwhole egg\b/gi, 'huevo entero'],
  [/\begg white\b/gi, 'clara de huevo'],
  [/\begg yolk\b/gi, 'yema de huevo'],
  [/\bscrambled eggs\b/gi, 'huevos revueltos'],
  [/\bhard[- ]boiled egg\b/gi, 'huevo duro'],

  // Frutas, verduras, frutos secos, aceites, bebidas
  [/\bsweet potato\b/gi, 'camote'],
  [/\bbell pepper\b/gi, 'pimiento'],
  [/\bgreen bean\b/gi, 'poroto verde'],
  [/\bblack bean\b/gi, 'poroto negro'],
  [/\bkidney bean\b/gi, 'poroto rojo'],
  [/\bpinto bean\b/gi, 'poroto pinto'],
  [/\bolive oil\b/gi, 'aceite de oliva'],
  [/\bextra virgin olive oil\b/gi, 'aceite de oliva extra virgen'],
  [/\bsunflower oil\b/gi, 'aceite de maravilla'],
  [/\bcanola oil\b/gi, 'aceite de canola'],
  [/\bcoconut oil\b/gi, 'aceite de coco'],
  [/\bpeanut butter\b/gi, 'mantequilla de maní'],
  [/\balmond butter\b/gi, 'crema de almendras'],
  [/\balmond milk\b/gi, 'bebida de almendras'],
  [/\bsoy milk\b/gi, 'bebida de soya'],
  [/\boat milk\b/gi, 'bebida de avena'],
  [/\borange juice\b/gi, 'jugo de naranja'],
  [/\bapple juice\b/gi, 'jugo de manzana'],
  [/\blemon juice\b/gi, 'jugo de limón'],
  [/\bgreen tea\b/gi, 'té verde'],
  [/\bblack tea\b/gi, 'té negro'],
  [/\bdark chocolate\b/gi, 'chocolate amargo'],
  [/\bmilk chocolate\b/gi, 'chocolate con leche'],
  [/\bwhite chocolate\b/gi, 'chocolate blanco'],
  [/\btomato sauce\b/gi, 'salsa de tomate'],
  [/\bsoy sauce\b/gi, 'salsa de soya'],
  [/\bwhey protein\b/gi, 'proteína de suero'],
  [/\bprotein powder\b/gi, 'proteína en polvo'],
  [/\bprotein bar\b/gi, 'barra proteica'],

  // Modificadores frecuentes USDA/OFF
  [/\bwithout salt\b/gi, 'sin sal'],
  [/\bno salt added\b/gi, 'sin sal añadida'],
  [/\bunsalted\b/gi, 'sin sal'],
  [/\bsalted\b/gi, 'con sal'],
  [/\bunsweetened\b/gi, 'sin azúcar añadida'],
  [/\bsweetened\b/gi, 'endulzado'],
  [/\bsugar[- ]free\b/gi, 'sin azúcar'],
  [/\bno added sugar\b/gi, 'sin azúcar añadida'],
  [/\bzero sugar\b/gi, 'sin azúcar'],
  [/\bskinless\b/gi, 'sin piel'],
  [/\bboneless\b/gi, 'sin hueso'],
  [/\bmeat only\b/gi, 'solo carne'],
  [/\btrimmed to 0" fat\b/gi, 'sin grasa visible'],
  [/\bdrained solids\b/gi, 'escurrido'],
  [/\bsolids and liquids\b/gi, 'en su líquido'],
  [/\benriched\b/gi, 'enriquecido'],
  [/\bunenriched\b/gi, 'sin enriquecer'],
  [/\bfortified\b/gi, 'fortificado'],
  [/\borganic\b/gi, 'orgánico'],
  [/\bmature seeds\b/gi, 'grano maduro'],
  [/\ball varieties\b/gi, 'todas las variedades'],
  [/\bcommercial\b/gi, 'comercial'],
  [/\bwith skin\b/gi, 'con piel'],
  [/\bpeeled\b/gi, 'pelado'],
];

const WORD_DICTIONARY: Record<string, string> = {
  // Lácteos y quesos
  milk: 'leche',
  yogurt: 'yogur',
  yoghurt: 'yogur',
  cheese: 'queso',
  butter: 'mantequilla',
  cream: 'crema',
  kefir: 'kéfir',
  whey: 'suero de leche',
  skyr: 'skyr',
  buttermilk: 'suero de mantequilla',
  margarine: 'margarina',

  // Panes, granos, harinas y pastas
  bread: 'pan',
  roll: 'panecillo',
  rolls: 'panecillos',
  bagel: 'bagel',
  flour: 'harina',
  dough: 'masa',
  rice: 'arroz',
  oats: 'avena',
  oatmeal: 'avena',
  oat: 'avena',
  quinoa: 'quinua',
  wheat: 'trigo',
  barley: 'cebada',
  rye: 'centeno',
  corn: 'maíz',
  pasta: 'pasta',
  spaghetti: 'espaguetis',
  macaroni: 'macarrones',
  noodles: 'fideos',
  noodle: 'fideo',
  cereal: 'cereal',
  crackers: 'galletas saladas',
  cracker: 'galleta salada',
  cookies: 'galletas',
  cookie: 'galleta',
  biscuit: 'galleta',
  cake: 'pastel',
  pastry: 'pastelería',

  // Carnes, aves, embutidos, pescados, huevos
  beef: 'vacuno',
  pork: 'cerdo',
  lamb: 'cordero',
  veal: 'ternera',
  chicken: 'pollo',
  turkey: 'pavo',
  duck: 'pato',
  meat: 'carne',
  steak: 'bife',
  chop: 'chuleta',
  breast: 'pechuga',
  thigh: 'muslo',
  wing: 'alita',
  liver: 'hígado',
  ham: 'jamón',
  sausage: 'salchicha',
  sausages: 'salchichas',
  salami: 'salame',
  bacon: 'tocino',
  fish: 'pescado',
  salmon: 'salmón',
  tuna: 'atún',
  trout: 'trucha',
  cod: 'bacalao',
  sardine: 'sardina',
  sardines: 'sardinas',
  mackerel: 'caballa',
  hake: 'merluza',
  shrimp: 'camarón',
  crab: 'cangrejo',
  lobster: 'langosta',
  clam: 'almeja',
  clams: 'almejas',
  mussel: 'mejillón',
  mussels: 'mejillones',
  squid: 'calamar',
  octopus: 'pulpo',
  egg: 'huevo',
  eggs: 'huevos',

  // Legumbres, frutas, verduras, frutos secos
  lentils: 'lentejas',
  lentil: 'lenteja',
  chickpeas: 'garbanzos',
  chickpea: 'garbanzo',
  beans: 'porotos',
  bean: 'poroto',
  peas: 'arvejas',
  pea: 'arveja',
  soybeans: 'soya',
  soybean: 'soya',
  tofu: 'tofu',
  apple: 'manzana',
  apples: 'manzanas',
  banana: 'plátano',
  bananas: 'plátanos',
  orange: 'naranja',
  oranges: 'naranjas',
  lemon: 'limón',
  lime: 'lima',
  grape: 'uva',
  grapes: 'uvas',
  strawberry: 'frutilla',
  strawberries: 'frutillas',
  blueberry: 'arándano',
  blueberries: 'arándanos',
  raspberry: 'frambuesa',
  raspberries: 'frambuesas',
  watermelon: 'sandía',
  melon: 'melón',
  pineapple: 'piña',
  peach: 'durazno',
  pear: 'pera',
  cherry: 'cereza',
  cherries: 'cerezas',
  plum: 'ciruela',
  avocado: 'palta',
  coconut: 'coco',
  raisins: 'pasas',
  dates: 'dátiles',
  tomato: 'tomate',
  tomatoes: 'tomates',
  potato: 'papa',
  potatoes: 'papas',
  onion: 'cebolla',
  onions: 'cebollas',
  garlic: 'ajo',
  carrot: 'zanahoria',
  carrots: 'zanahorias',
  lettuce: 'lechuga',
  spinach: 'espinaca',
  broccoli: 'brócoli',
  cauliflower: 'coliflor',
  cabbage: 'repollo',
  zucchini: 'zapallo italiano',
  pumpkin: 'zapallo',
  cucumber: 'pepino',
  pepper: 'pimiento',
  peppers: 'pimientos',
  eggplant: 'berenjena',
  celery: 'apio',
  asparagus: 'espárrago',
  mushroom: 'champiñón',
  mushrooms: 'champiñones',
  olives: 'aceitunas',
  almonds: 'almendras',
  almond: 'almendra',
  walnuts: 'nueces',
  walnut: 'nuez',
  peanuts: 'maní',
  peanut: 'maní',
  cashews: 'anacardos',
  pistachios: 'pistachos',
  hazelnuts: 'avellanas',
  chia: 'chía',
  flaxseed: 'linaza',
  seeds: 'semillas',
  seed: 'semilla',
  nuts: 'frutos secos',

  // Aceites, bebidas, dulces, salsas, suplementos
  oil: 'aceite',
  vinegar: 'vinagre',
  sauce: 'salsa',
  mayonnaise: 'mayonesa',
  mustard: 'mostaza',
  honey: 'miel',
  sugar: 'azúcar',
  salt: 'sal',
  juice: 'jugo',
  soda: 'refresco',
  water: 'agua',
  coffee: 'café',
  tea: 'té',
  chocolate: 'chocolate',
  cocoa: 'cacao',
  candy: 'caramelo',
  jam: 'mermelada',
  soup: 'sopa',
  broth: 'caldo',
  salad: 'ensalada',
  pizza: 'pizza',
  sandwich: 'sándwich',
  chips: 'papas fritas',
  popcorn: 'palomitas',
  snacks: 'snacks',
  snack: 'snack',
  supplement: 'suplemento',
  protein: 'proteína',
  powder: 'en polvo',

  // Estados y adjetivos culinarios
  raw: 'crudo',
  cooked: 'cocido',
  boiled: 'hervido',
  steamed: 'al vapor',
  baked: 'horneado',
  grilled: 'a la parrilla',
  roasted: 'asado',
  toasted: 'tostado',
  fried: 'frito',
  dried: 'deshidratado',
  dry: 'seco',
  frozen: 'congelado',
  canned: 'en conserva',
  drained: 'escurrido',
  smoked: 'ahumado',
  pickled: 'encurtido',
  fermented: 'fermentado',
  sprouted: 'germinado',
  fresh: 'fresco',
  whole: 'entero',
  white: 'blanco',
  brown: 'integral',
  black: 'negro',
  red: 'rojo',
  green: 'verde',
  yellow: 'amarillo',
  sweet: 'dulce',
  plain: 'natural',
  low: 'bajo',
  reduced: 'reducido',
  fat: 'grasa',
  free: 'libre',
  light: 'light',
  zero: 'zero',
  ground: 'molido',
  sliced: 'rebanado',
  shredded: 'rallado',
  grated: 'rallado',
  chopped: 'picado',
  lean: 'magro',
  with: 'con',
  without: 'sin',
  and: 'y',
  or: 'o',
  in: 'en',
  of: 'de',
  the: '',

  // Francés frecuente en Open Food Facts
  lait: 'leche',
  entier: 'entera',
  ecreme: 'descremada',
  yaourt: 'yogur',
  fromage: 'queso',
  pain: 'pan',
  complet: 'integral',
  poulet: 'pollo',
  boeuf: 'vacuno',
  porc: 'cerdo',
  thon: 'atún',
  saumon: 'salmón',
  oeuf: 'huevo',
  oeufs: 'huevos',
  pomme: 'manzana',
  huile: 'aceite',
  beurre: 'mantequilla',
  jus: 'jugo',
  sucre: 'azúcar',
  sel: 'sal',
  sans: 'sin',
  avec: 'con',
  et: 'y',
};

const RESIDUAL_ENGLISH_RE =
  /\b(chicken|beef|pork|lamb|turkey|fish|salmon|tuna|shrimp|cheese|milk|yogurt|bread|flour|rice|oats|beans|lentils|chickpeas|apple|banana|orange|tomato|potato|onion|carrot|lettuce|spinach|oil|butter|juice|sugar|salt|raw|cooked|boiled|steamed|baked|grilled|roasted|fried|frozen|canned|drained|smoked|dried|whole|sliced|fresh|lean|skinless|boneless|unsalted|unsweetened|fat|ground|breast|thigh|brisket|loin|rib|fillet|steak|chop|roast|glaze|artisanal|flavor|flavoured|flavored|seasoned|spiced|dressing|syrup|cracker|biscuit|pie|cake|bun|roll|soup|salad|spread|water|tea|coffee|sweet|spicy|mild|made|from|for|the|with|without|and|or)\b/i;

function capitalizeFirst(text: string): string {
  const clean = text.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/,\s*,+/g, ',').trim();
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function translateAndNormalizeFood(params: {
  originalName: string;
  brandName?: string | null;
  category: string;
  isBranded: boolean;
  sourceLanguageHint?: string | null;
}): TranslationResult {
  const raw = params.originalName.trim();
  const state = extractPreparationState(raw, params.category, params.isBranded);
  const prepLabel = PREPARATION_LABELS[state];

  // Detectar si el texto ya parece estar en español (acento/eñe o palabras españolas sin palabras inglesas residuales)
  const lower = raw.toLowerCase();
  const hasSpanishSignals =
    /[áéíóúüñ]/.test(lower) ||
    /\b(leche|queso|yogur|pan|arroz|avena|carne|pollo|pavo|pescado|atun|huevo|lenteja|garbanzo|poroto|fruta|verdura|aceite|mantequilla|jugo|gaseosa|refresco|cafe|te|chocolate|galleta|salsa|suplemento|crudo|cocido|hervido|asado|frito|congelado|conserva|integral|entera|descremada)\b/i.test(
      lower,
    );

  if (
    (params.sourceLanguageHint === 'es' || hasSpanishSignals) &&
    !RESIDUAL_ENGLISH_RE.test(lower)
  ) {
    const cleanName = capitalizeFirst(raw);
    return {
      nameEs: cleanName,
      variety: 'Estándar',
      preparationState: state,
      preparationLabel: prepLabel,
      originalLanguage: params.sourceLanguageHint || 'es',
      translationStatus: 'verified',
      synonyms: [],
    };
  }

  let working = raw;
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    working = working.replace(pattern, replacement);
  }

  // Reemplazo token por token conservando marcas comerciales / números / unidades
  const brandLower = (params.brandName ?? '').toLowerCase().trim();
  const tokens = working.split(/(\s+|,|;|\(|\)|\/|-)/);
  const translatedTokens = tokens.map((tok) => {
    const clean = tok.toLowerCase().trim();
    if (!clean || /^[\s,;()\/-]+$/.test(tok)) return tok;
    if (brandLower && brandLower.includes(clean)) return tok;
    const mapped = WORD_DICTIONARY[clean];
    if (mapped !== undefined) return mapped;
    return tok;
  });

  working = translatedTokens
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/,\s*$/g, '')
    .trim();

  // Si es marca comercial y el nombre aún conserva la marca, mantener la marca al final si no está
  let finalName = capitalizeFirst(working);
  if (
    params.isBranded &&
    params.brandName &&
    params.brandName.trim() &&
    !finalName.toLowerCase().includes(params.brandName.toLowerCase().trim())
  ) {
    finalName = `${finalName} (${params.brandName.trim()})`;
  }

  // Verificar si quedaron palabras inglesas sin traducir en la descripción principal
  const withoutBrand = params.brandName
    ? finalName.replace(new RegExp(params.brandName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '')
    : finalName;

  const hasEnglishLeak = RESIDUAL_ENGLISH_RE.test(withoutBrand);

  const translationStatus: TranslationResult['translationStatus'] = hasEnglishLeak
    ? 'untranslated'
    : 'translated';

  return {
    nameEs: finalName,
    variety: 'Estándar',
    preparationState: state,
    preparationLabel: prepLabel,
    originalLanguage: params.sourceLanguageHint || 'en',
    translationStatus,
    synonyms: [],
  };
}
