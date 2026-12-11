// Glosario inglés → español para alimentos de USDA FoodData Central.
//
// PRINCIPIO: solo se traduce lo que está aquí. Un término ausente NO se
// adivina: el alimento queda en `pending_review` y el término se registra
// en food_import_log.unknown_terms para ampliar este archivo.
// Los nombres siguen el uso del proyecto (chileno/neutro) y guardan los
// regionalismos en `syn` / `reg` para que el buscador los reconozca.

export type Gender = 'm' | 'f';
export type Num = 's' | 'p';

export type StateCode =
  | 'raw' | 'dry_raw' | 'cooked' | 'boiled' | 'steamed' | 'baked' | 'grilled'
  | 'roasted' | 'fried' | 'dried' | 'canned_drained' | 'canned_liquid'
  | 'frozen' | 'sprouted_raw' | 'fermented' | 'pickled' | 'smoked'
  | 'prepared' | 'as_sold';

export const STATE_LABEL_ES: Record<StateCode, string> = {
  raw: 'Crudo', dry_raw: 'Seco / Crudo', cooked: 'Cocido', boiled: 'Hervido',
  steamed: 'Al vapor', baked: 'Horneado', grilled: 'A la parrilla', roasted: 'Asado',
  fried: 'Frito', dried: 'Deshidratado', canned_drained: 'En conserva (escurrido)',
  canned_liquid: 'En conserva', frozen: 'Congelado', sprouted_raw: 'Germinado / Crudo',
  fermented: 'Fermentado', pickled: 'Encurtido', smoked: 'Ahumado',
  prepared: 'Preparado', as_sold: 'Tal como se vende',
};

// Adjetivo (masc. sing.) con que se nombra el estado en el nombre del alimento.
export const STATE_ADJ_ES: Record<StateCode, string> = {
  raw: 'crudo', dry_raw: 'seco', cooked: 'cocido', boiled: 'hervido',
  steamed: 'al vapor', baked: 'horneado', grilled: 'a la parrilla', roasted: 'asado',
  fried: 'frito', dried: 'deshidratado', canned_drained: 'en conserva (escurrido)',
  canned_liquid: 'en conserva', frozen: 'congelado', sprouted_raw: 'germinado',
  fermented: 'fermentado', pickled: 'encurtido', smoked: 'ahumado',
  prepared: '', as_sold: '',
};

export interface SubDef {
  /** false: aunque la cabeza sea «seca» (porotos), esta variedad es fresca (ejotes). */
  rawIsDry?: boolean;
  es: string; g?: Gender; n?: Num; syn?: string[]; reg?: string[]; sub?: string;
}
export interface CutDef {
  es: string; g: Gender; n: Num; syn?: string[]; reg?: string[];
}
export interface HeadDef {
  keys: string[];
  es: string; g: Gender; n: Num;
  cat: string; sub: string;
  type?: 'generic' | 'ingredient' | 'prepared_food';
  syn?: string[]; reg?: string[];
  rawIsDry?: boolean;
  defaultState?: StateCode;
  subs?: Record<string, SubDef>;
  /** noun: el sub reemplaza el nombre; adj: se añade como adjetivo; of: «<es> de <sub>» */
  subMode?: 'noun' | 'adj' | 'of';
  /** El sub es obligatorio (p. ej. «Fish» sin especie no es identificable). */
  subRequired?: boolean;
  cuts?: Record<string, CutDef>;
  /** Registra cada sub también como cabeza (FNDDS omite el grupo: «Almonds»). */
  promoteSubs?: boolean;
}

const H = (d: HeadDef): HeadDef => d;
const keys = (...k: string[]) => k;

// ------------------------------------------------------------------
// Cabezas (primer segmento de la descripción)
// ------------------------------------------------------------------
export const HEADS: HeadDef[] = [
  // ---------------- Carnes y aves ----------------
  H({
    keys: keys('chicken', 'chicken, broilers or fryers', 'chicken, broiler or fryers', 'chicken, broilers or fryers, meat only'),
    es: 'Pollo', g: 'm', n: 's', cat: 'carnes', sub: 'pollo', syn: ['ave'],
    cuts: {
      'breast': { es: 'Pechuga de pollo', g: 'f', n: 's', syn: ['pechuga de ave', 'pechuga'] },
      'thigh': { es: 'Contramuslo de pollo', g: 'm', n: 's', syn: ['muslo de pollo', 'trutro de pollo'] },
      'drumstick': { es: 'Muslo de pollo', g: 'm', n: 's', syn: ['pierna de pollo', 'trutro de pollo'] },
      'leg': { es: 'Pierna de pollo (muslo y contramuslo)', g: 'f', n: 's', syn: ['trutro de pollo'] },
      'wing': { es: 'Ala de pollo', g: 'f', n: 's', syn: ['alitas de pollo'] },
      'wings': { es: 'Ala de pollo', g: 'f', n: 's', syn: ['alitas de pollo'] },
      'liver': { es: 'Hígado de pollo', g: 'm', n: 's' },
      'livers': { es: 'Hígado de pollo', g: 'm', n: 's' },
      'heart': { es: 'Corazón de pollo', g: 'm', n: 's' },
      'hearts': { es: 'Corazón de pollo', g: 'm', n: 's' },
      'gizzard': { es: 'Molleja de pollo', g: 'f', n: 's', syn: ['mollejas de pollo'] },
      'gizzards': { es: 'Molleja de pollo', g: 'f', n: 's', syn: ['mollejas de pollo'] },
      'neck': { es: 'Cuello de pollo', g: 'm', n: 's' },
      'skin': { es: 'Piel de pollo', g: 'f', n: 's' },
      'ground': { es: 'Pollo molido', g: 'm', n: 's', syn: ['carne molida de pollo'] },
      'giblets': { es: 'Menudencias de pollo', g: 'f', n: 'p' },
    },
  }),
  H({
    keys: keys('turkey'), es: 'Pavo', g: 'm', n: 's', cat: 'carnes', sub: 'pavo',
    cuts: {
      'breast': { es: 'Pechuga de pavo', g: 'f', n: 's' },
      'thigh': { es: 'Contramuslo de pavo', g: 'm', n: 's' },
      'wing': { es: 'Ala de pavo', g: 'f', n: 's' },
      'drumstick': { es: 'Muslo de pavo', g: 'm', n: 's' },
      'liver': { es: 'Hígado de pavo', g: 'm', n: 's' },
      'heart': { es: 'Corazón de pavo', g: 'm', n: 's' },
      'gizzard': { es: 'Molleja de pavo', g: 'f', n: 's' },
      'ground': { es: 'Pavo molido', g: 'm', n: 's', syn: ['carne molida de pavo'] },
    },
  }),
  H({
    keys: keys('beef'), es: 'Vacuno', g: 'm', n: 's', cat: 'carnes', sub: 'vacuno',
    syn: ['carne de res', 'carne de vacuno', 'carne de vaca', 'res', 'buey'],
    cuts: {
      'shank crosscuts': { es: 'Osobuco de vacuno', g: 'm', n: 's', syn: ['osobuco', 'ossobuco'] },
      'shank': { es: 'Jarrete de vacuno', g: 'm', n: 's', syn: ['jarrete'] },
      'tenderloin': { es: 'Filete de vacuno (lomo fino)', g: 'm', n: 's', syn: ['lomo fino', 'solomillo de vacuno'] },
      'ground': { es: 'Carne molida de vacuno', g: 'f', n: 's', syn: ['carne picada de vacuno', 'molida de vacuno'] },
      'liver': { es: 'Hígado de vacuno', g: 'm', n: 's' },
      'heart': { es: 'Corazón de vacuno', g: 'm', n: 's' },
      'kidneys': { es: 'Riñones de vacuno', g: 'm', n: 'p' },
      'tongue': { es: 'Lengua de vacuno', g: 'f', n: 's' },
      'tripe': { es: 'Guatitas de vacuno (callos)', g: 'f', n: 'p', syn: ['callos', 'tripas'] },
      'brain': { es: 'Sesos de vacuno', g: 'm', n: 'p' },
      'brains': { es: 'Sesos de vacuno', g: 'm', n: 'p' },
      'oxtail': { es: 'Rabo de vacuno', g: 'm', n: 's', syn: ['cola de buey', 'rabo de toro'] },
      'short ribs': { es: 'Costillas cortas de vacuno', g: 'f', n: 'p' },
    },
  }),
  H({
    keys: keys('pork', 'pork, fresh'), es: 'Cerdo', g: 'm', n: 's', cat: 'carnes', sub: 'cerdo',
    syn: ['carne de cerdo', 'chancho', 'puerco'],
    cuts: {
      'loin': { es: 'Lomo de cerdo', g: 'm', n: 's' },
      'loin|center rib (chops or roasts)': { es: 'Chuleta de cerdo (centro de costillar)', g: 'f', n: 's', syn: ['chuleta de cerdo', 'chuleta'] },
      'loin|center rib (chops)': { es: 'Chuleta de cerdo (centro de costillar)', g: 'f', n: 's', syn: ['chuleta de cerdo', 'chuleta'] },
      'loin|center loin (chops)': { es: 'Chuleta de cerdo (lomo central)', g: 'f', n: 's', syn: ['chuleta de cerdo', 'chuleta'] },
      'tenderloin': { es: 'Filete de cerdo (solomillo)', g: 'm', n: 's', syn: ['solomillo de cerdo'] },
      'ground': { es: 'Cerdo molido', g: 'm', n: 's', syn: ['carne molida de cerdo'] },
      'liver': { es: 'Hígado de cerdo', g: 'm', n: 's' },
      'heart': { es: 'Corazón de cerdo', g: 'm', n: 's' },
      'kidneys': { es: 'Riñones de cerdo', g: 'm', n: 'p' },
      'shoulder': { es: 'Paleta de cerdo', g: 'f', n: 's' },
      'spareribs': { es: 'Costillas de cerdo', g: 'f', n: 'p', syn: ['costillar de cerdo'] },
      'leg (ham)': { es: 'Pierna de cerdo (jamón fresco)', g: 'f', n: 's' },
      'bacon': { es: 'Tocino (bacon) de cerdo', g: 'm', n: 's', syn: ['panceta ahumada', 'beicon'] },
    },
  }),
  H({
    keys: keys('lamb', 'lamb, domestic', 'lamb, domestic, composite of trimmed retail cuts'),
    es: 'Cordero', g: 'm', n: 's', cat: 'carnes', sub: 'cordero',
    cuts: {
      'leg': { es: 'Pierna de cordero', g: 'f', n: 's' },
      'loin': { es: 'Lomo de cordero', g: 'm', n: 's' },
      'shoulder': { es: 'Paleta de cordero', g: 'f', n: 's' },
      'shank': { es: 'Jarrete de cordero', g: 'm', n: 's' },
      'rib': { es: 'Costillar de cordero', g: 'm', n: 's' },
      'ground': { es: 'Cordero molido', g: 'm', n: 's' },
      'liver': { es: 'Hígado de cordero', g: 'm', n: 's' },
    },
  }),
  H({ keys: keys('veal'), es: 'Ternera', g: 'f', n: 's', cat: 'carnes', sub: 'ternera', syn: ['vacuno joven', 'ternero'],
    cuts: { 'liver': { es: 'Hígado de ternera', g: 'm', n: 's' }, 'ground': { es: 'Ternera molida', g: 'f', n: 's' } } }),
  H({ keys: keys('duck', 'duck, domesticated'), es: 'Pato', g: 'm', n: 's', cat: 'carnes', sub: 'pato' }),
  H({ keys: keys('goose', 'goose, domesticated'), es: 'Ganso', g: 'm', n: 's', cat: 'carnes', sub: 'ganso' }),
  H({ keys: keys('rabbit', 'game meat, rabbit', 'rabbit, domesticated'), es: 'Conejo', g: 'm', n: 's', cat: 'carnes', sub: 'conejo' }),
  H({ keys: keys('quail', 'quail, cooked, total edible'), es: 'Codorniz', g: 'f', n: 's', cat: 'carnes', sub: 'codorniz' }),
  H({ keys: keys('goat'), es: 'Cabra', g: 'f', n: 's', cat: 'carnes', sub: 'cabra', syn: ['cabrito'] }),
  H({ keys: keys('frankfurter', 'frankfurters', 'hot dog'), es: 'Vienesas', g: 'f', n: 'p', cat: 'carnes', sub: 'embutidos',
    type: 'prepared_food', syn: ['salchichas', 'frankfurt', 'hot dog', 'completo'], defaultState: 'as_sold' }),
  H({ keys: keys('bacon'), es: 'Tocino (bacon)', g: 'm', n: 's', cat: 'carnes', sub: 'embutidos', type: 'prepared_food',
    syn: ['panceta ahumada', 'beicon'], defaultState: 'as_sold' }),
  H({ keys: keys('ham', 'ham, sliced'), es: 'Jamón', g: 'm', n: 's', cat: 'carnes', sub: 'embutidos', type: 'prepared_food',
    defaultState: 'as_sold' }),

  // ---------------- Huevos y lácteos ----------------
  H({
    keys: keys('egg', 'eggs'), es: 'Huevo de gallina', g: 'm', n: 's', cat: 'huevos', sub: 'huevo', syn: ['huevo', 'huevos'],
    cuts: {
      'whole': { es: 'Huevo de gallina entero', g: 'm', n: 's', syn: ['huevo', 'huevos'] },
      'yolk': { es: 'Yema de huevo', g: 'f', n: 's', syn: ['yema'] },
      'white': { es: 'Clara de huevo', g: 'f', n: 's', syn: ['clara'] },
    },
  }),
  H({ keys: keys('yogurt', 'yoghurt'), es: 'Yogur', g: 'm', n: 's', cat: 'lacteos', sub: 'yogur', syn: ['yogurt', 'yoghurt'], defaultState: 'as_sold' }),
  H({ keys: keys('butter'), es: 'Mantequilla', g: 'f', n: 's', cat: 'lacteos', sub: 'mantequilla', type: 'ingredient', syn: ['manteca'], defaultState: 'as_sold' }),
  H({
    keys: keys('cheese'), es: 'Queso', g: 'm', n: 's', cat: 'lacteos', sub: 'queso', defaultState: 'as_sold',
    subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'cheddar': { es: 'Queso cheddar' }, 'mozzarella': { es: 'Queso mozzarella', syn: ['mozarela'] },
      'parmesan': { es: 'Queso parmesano', syn: ['parmesano'] }, 'swiss': { es: 'Queso suizo (tipo emmental)', syn: ['emmental'] },
      'feta': { es: 'Queso feta' }, 'ricotta': { es: 'Queso ricota', syn: ['ricotta', 'requesón'] },
      'cottage': { es: 'Queso cottage', syn: ['requesón'] }, 'cream': { es: 'Queso crema', syn: ['queso filadelfia'] },
      'blue': { es: 'Queso azul', syn: ['roquefort'] }, 'brie': { es: 'Queso brie' }, 'camembert': { es: 'Queso camembert' },
      'provolone': { es: 'Queso provolone' }, 'gouda': { es: 'Queso gouda' }, 'edam': { es: 'Queso edam' },
      'gruyere': { es: 'Queso gruyère' }, 'muenster': { es: 'Queso muenster' }, 'goat': { es: 'Queso de cabra' },
      'monterey': { es: 'Queso Monterey Jack' }, 'colby': { es: 'Queso colby' }, 'havarti': { es: 'Queso havarti' },
    },
  }),
  H({
    keys: keys('milk'), es: 'Leche', g: 'f', n: 's', cat: 'lacteos', sub: 'leche', defaultState: 'as_sold', syn: ['leche de vaca'],
  }),
  H({ keys: keys('cream'), es: 'Crema de leche', g: 'f', n: 's', cat: 'lacteos', sub: 'crema', defaultState: 'as_sold', syn: ['nata', 'crema'] }),
  H({ keys: keys('sour cream'), es: 'Crema agria', g: 'f', n: 's', cat: 'lacteos', sub: 'crema', defaultState: 'as_sold', syn: ['nata agria'] }),
  H({ keys: keys('buttermilk'), es: 'Suero de mantequilla', g: 'm', n: 's', cat: 'lacteos', sub: 'leches fermentadas', defaultState: 'as_sold', syn: ['leche de mantequilla'] }),
  H({ keys: keys('kefir'), es: 'Kéfir', g: 'm', n: 's', cat: 'lacteos', sub: 'leches fermentadas', defaultState: 'as_sold', syn: ['kefir'] }),
  H({ keys: keys('condensed milk'), es: 'Leche condensada', g: 'f', n: 's', cat: 'lacteos', sub: 'leche', defaultState: 'as_sold' }),
  H({ keys: keys('evaporated milk'), es: 'Leche evaporada', g: 'f', n: 's', cat: 'lacteos', sub: 'leche', defaultState: 'as_sold' }),
  H({ keys: keys('whey'), es: 'Suero de leche', g: 'm', n: 's', cat: 'lacteos', sub: 'derivados lácteos', defaultState: 'as_sold' }),

  // ---------------- Cereales, granos y pseudocereales ----------------
  H({ keys: keys('rice'), es: 'Arroz', g: 'm', n: 's', cat: 'cereales', sub: 'arroz', rawIsDry: true }),
  H({ keys: keys('oats'), es: 'Avena', g: 'f', n: 's', cat: 'cereales', sub: 'avena', rawIsDry: true, defaultState: 'dry_raw' }),
  H({ keys: keys('quinoa'), es: 'Quinoa', g: 'f', n: 's', cat: 'cereales', sub: 'quinoa', rawIsDry: true, syn: ['quinua'] }),
  H({ keys: keys('amaranth grain', 'amaranth'), es: 'Amaranto', g: 'm', n: 's', cat: 'cereales', sub: 'amaranto', rawIsDry: true }),
  H({ keys: keys('buckwheat'), es: 'Trigo sarraceno', g: 'm', n: 's', cat: 'cereales', sub: 'trigo sarraceno', rawIsDry: true, syn: ['alforfón'] }),
  H({ keys: keys('millet'), es: 'Mijo', g: 'm', n: 's', cat: 'cereales', sub: 'mijo', rawIsDry: true }),
  H({ keys: keys('sorghum'), es: 'Sorgo', g: 'm', n: 's', cat: 'cereales', sub: 'sorgo', rawIsDry: true }),
  H({ keys: keys('barley', 'barley, pearled'), es: 'Cebada', g: 'f', n: 's', cat: 'cereales', sub: 'cebada', rawIsDry: true }),
  H({ keys: keys('rye'), es: 'Centeno', g: 'm', n: 's', cat: 'cereales', sub: 'centeno', rawIsDry: true }),
  H({ keys: keys('bulgur'), es: 'Bulgur', g: 'm', n: 's', cat: 'cereales', sub: 'bulgur', rawIsDry: true }),
  H({ keys: keys('couscous'), es: 'Cuscús', g: 'm', n: 's', cat: 'cereales', sub: 'cuscús', rawIsDry: true, syn: ['cous cous', 'couscous'] }),
  H({ keys: keys('spelt'), es: 'Espelta', g: 'f', n: 's', cat: 'cereales', sub: 'espelta', rawIsDry: true }),
  H({ keys: keys('rye'), es: 'Centeno', g: 'm', n: 's', cat: 'cereales', sub: 'centeno', rawIsDry: true }),
  H({ keys: keys('triticale'), es: 'Triticale', g: 'm', n: 's', cat: 'cereales', sub: 'triticale', rawIsDry: true }),
  H({ keys: keys('einkorn'), es: 'Trigo monococo', g: 'm', n: 's', cat: 'cereales', sub: 'trigo antiguo', rawIsDry: true, syn: ['einkorn'] }),
  H({ keys: keys('emmer'), es: 'Trigo almidonero', g: 'm', n: 's', cat: 'cereales', sub: 'trigo antiguo', rawIsDry: true, syn: ['emmer'] }),
  H({ keys: keys('fonio'), es: 'Fonio', g: 'm', n: 's', cat: 'cereales', sub: 'fonio', rawIsDry: true }),
  H({ keys: keys("job's tears", 'adlay'), es: 'Lágrimas de Job', g: 'f', n: 'p', cat: 'cereales', sub: 'lágrimas de Job', rawIsDry: true, syn: ['adlay'] }),
  H({ keys: keys('teff'), es: 'Teff', g: 'm', n: 's', cat: 'cereales', sub: 'teff', rawIsDry: true }),
  H({ keys: keys('wheat flour'), es: 'Harina de trigo', g: 'f', n: 's', cat: 'cereales', sub: 'harinas', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('wheat germ', 'wheat germ, crude'), es: 'Germen de trigo', g: 'm', n: 's', cat: 'cereales', sub: 'trigo', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('wheat bran', 'wheat bran, crude'), es: 'Salvado de trigo', g: 'm', n: 's', cat: 'cereales', sub: 'trigo', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('oat bran'), es: 'Salvado de avena', g: 'm', n: 's', cat: 'cereales', sub: 'avena', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('cornmeal'), es: 'Harina de maíz', g: 'f', n: 's', cat: 'cereales', sub: 'maíz', type: 'ingredient', defaultState: 'as_sold', syn: ['polenta'] }),
  H({ keys: keys('pasta'), es: 'Fideos', g: 'm', n: 'p', cat: 'cereales', sub: 'pasta', rawIsDry: true, syn: ['pasta', 'tallarines', 'espaguetis', 'macarrones'] }),
  H({ keys: keys('bread'), es: 'Pan', g: 'm', n: 's', cat: 'cereales', sub: 'pan', defaultState: 'as_sold' }),

  // ---------------- Legumbres ----------------
  H({ keys: keys('lentils'), es: 'Lentejas', g: 'f', n: 'p', cat: 'legumbres', sub: 'lentejas', rawIsDry: true, syn: ['lenteja'] }),
  H({
    keys: keys('chickpeas', 'chickpeas (garbanzo beans, bengal gram)'),
    es: 'Garbanzos', g: 'm', n: 'p', cat: 'legumbres', sub: 'garbanzos', rawIsDry: true, syn: ['garbanzo'],
  }),
  H({
    keys: keys('beans'), es: 'Frijoles', g: 'm', n: 'p', cat: 'legumbres', sub: 'frijoles', rawIsDry: true,
    syn: ['frijoles', 'porotos', 'judías', 'alubias', 'habichuelas', 'caraotas', 'frijol', 'poroto', 'judía', 'alubia'],
    subMode: 'adj', subRequired: true,
    subs: {
      'black': { es: 'negro' }, 'white': { es: 'blanco' }, 'small white': { es: 'blanco pequeño' },
      'navy': { es: 'blanco pequeño (navy)' }, 'great northern': { es: 'blanco Great Northern' },
      'kidney': { es: 'kidney (rojo)' }, 'red kidney': { es: 'kidney (rojo)' }, 'pinto': { es: 'pinto' },
      'pink': { es: 'rosado' }, 'yellow': { es: 'amarillo' }, 'adzuki': { es: 'aduki (adzuki)' },
      'mung': { es: 'mungo (mung)' }, 'lima': { es: 'lima (pallar)', syn: ['pallares'] },
      'cranberry (roman)': { es: 'cranberry (borlotti)' }, 'french': { es: 'francés' },
      'snap, green': { rawIsDry: false, es: 'verde (ejotes / judías verdes)', syn: ['ejotes', 'judías verdes', 'vainitas', 'chauchas'] },
      'snap, yellow': { rawIsDry: false, es: 'amarillo (vainitas amarillas)' },
    },
  }),
  H({
    keys: keys('peas'), es: 'Arvejas', g: 'f', n: 'p', cat: 'legumbres', sub: 'arvejas', rawIsDry: false,
    syn: ['guisantes', 'chícharos'], reg: ['arveja', 'guisante', 'chícharo'],
    subMode: 'adj', subRequired: true,
    subs: {
      'green': { es: 'verde' }, 'split': { es: 'partido', rawIsDry: true },
      'edible-podded': { es: 'con vaina comestible (tirabeques)' },
    },
  }),
  H({ keys: keys('cowpeas'), es: 'Caupí (frijol de ojo negro)', g: 'm', n: 's', cat: 'legumbres', sub: 'caupí', rawIsDry: true }),
  H({ keys: keys('pigeon peas'), es: 'Gandules (guandú)', g: 'm', n: 'p', cat: 'legumbres', sub: 'gandules', rawIsDry: true }),
  H({ keys: keys('lupins'), es: 'Lupinos (altramuces)', g: 'm', n: 'p', cat: 'legumbres', sub: 'lupinos', rawIsDry: true, syn: ['altramuces', 'chochos', 'tarwi'] }),
  H({ keys: keys('broadbeans (fava beans)', 'broadbeans', 'fava beans'), es: 'Habas', g: 'f', n: 'p', cat: 'legumbres', sub: 'habas', rawIsDry: true, syn: ['haba'] }),
  H({ keys: keys('soybeans'), es: 'Soya (soja)', g: 'f', n: 's', cat: 'legumbres', sub: 'soya', rawIsDry: true, syn: ['soja'] }),
  H({ keys: keys('tofu'), es: 'Tofu', g: 'm', n: 's', cat: 'legumbres', sub: 'derivados de soya', defaultState: 'as_sold' }),
  H({ keys: keys('tempeh'), es: 'Tempeh', g: 'm', n: 's', cat: 'legumbres', sub: 'derivados de soya', defaultState: 'as_sold' }),
  H({ keys: keys('natto'), es: 'Natto', g: 'm', n: 's', cat: 'legumbres', sub: 'derivados de soya', defaultState: 'fermented' }),
  H({ keys: keys('miso'), es: 'Miso', g: 'm', n: 's', cat: 'legumbres', sub: 'derivados de soya', defaultState: 'fermented', type: 'ingredient' }),
  H({ keys: keys('hummus', 'hummus, commercial'), es: 'Hummus de garbanzos', g: 'm', n: 's', cat: 'legumbres', sub: 'hummus', type: 'prepared_food', defaultState: 'prepared', syn: ['humus'] }),

  // ---------------- Frutas ----------------
  ...fruit(['apple', 'apples'], 'Manzana', 'f', 'manzana'),
  ...fruit(['apricot', 'apricots'], 'Albaricoque', 'm', 'albaricoque', ['damasco', 'chabacano']),
  ...fruit(['avocado', 'avocados'], 'Aguacate', 'm', 'aguacate', ['palta']),
  ...fruit(['banana', 'bananas'], 'Plátano (banana)', 'm', 'plátano', ['banana', 'banano', 'guineo']),
  ...fruit(['plantain', 'plantains'], 'Plátano macho', 'm', 'plátano macho', ['plátano para cocinar']),
  ...fruit(['blackberries', 'blackberry'], 'Mora', 'f', 'mora', ['zarzamora']),
  ...fruit(['blueberries', 'blueberry'], 'Arándano', 'm', 'arándano', ['mirtilo']),
  ...fruit(['raspberries', 'raspberry'], 'Frambuesa', 'f', 'frambuesa'),
  ...fruit(['strawberries', 'strawberry'], 'Fresa', 'f', 'fresa', ['frutilla']),
  ...fruit(['cranberries', 'cranberry'], 'Arándano rojo (cranberry)', 'm', 'arándano rojo'),
  ...fruit(['cherries', 'cherry'], 'Cereza', 'f', 'cereza'),
  ...fruit(['dates'], 'Dátil', 'm', 'dátil', ['datil']),
  ...fruit(['figs', 'fig'], 'Higo', 'm', 'higo'),
  ...fruit(['grapes', 'grape'], 'Uva', 'f', 'uva'),
  ...fruit(['grapefruit'], 'Pomelo', 'm', 'pomelo', ['toronja']),
  ...fruit(['guavas', 'guava'], 'Guayaba', 'f', 'guayaba'),
  ...fruit(['kiwifruit', 'kiwi'], 'Kiwi', 'm', 'kiwi'),
  ...fruit(['lemons', 'lemon'], 'Limón', 'm', 'limón'),
  ...fruit(['limes', 'lime'], 'Lima (limón de pica)', 'f', 'lima', ['limón de pica']),
  ...fruit(['mangos', 'mango'], 'Mango', 'm', 'mango'),
  ...fruit(['nectarines', 'nectarine'], 'Nectarina', 'f', 'nectarina', ['nectarín']),
  ...fruit(['oranges', 'orange'], 'Naranja', 'f', 'naranja'),
  ...fruit(['papayas', 'papaya'], 'Papaya', 'f', 'papaya'),
  ...fruit(['passion-fruit', 'passion fruit'], 'Maracuyá', 'm', 'maracuyá', ['parchita', 'fruta de la pasión']),
  ...fruit(['peaches', 'peach'], 'Durazno', 'm', 'durazno', ['melocotón']),
  ...fruit(['pears', 'pear'], 'Pera', 'f', 'pera'),
  ...fruit(['pineapple'], 'Piña', 'f', 'piña', ['ananá', 'ananás']),
  ...fruit(['plums', 'plum'], 'Ciruela', 'f', 'ciruela'),
  ...fruit(['pomegranates', 'pomegranate'], 'Granada', 'f', 'granada'),
  ...fruit(['persimmons, japanese', 'persimmons'], 'Caqui', 'm', 'caqui', ['kaki']),
  ...fruit(['tangerines', 'tangerine', 'mandarin oranges'], 'Mandarina', 'f', 'mandarina'),
  ...fruit(['clementines'], 'Clementina', 'f', 'clementina'),
  ...fruit(['litchis', 'lychee'], 'Lichi', 'm', 'lichi', ['lychee']),
  ...fruit(['watermelon'], 'Sandía', 'f', 'sandía'),
  ...fruit(['melons, cantaloupe', 'cantaloupe'], 'Melón cantalupo', 'm', 'melón'),
  ...fruit(['melons, honeydew', 'honeydew'], 'Melón verde (honeydew)', 'm', 'melón'),
  ...fruit(['raisins'], 'Pasas de uva', 'f', 'pasas', ['uvas pasas', 'pasas']),
  ...fruit(['prunes', 'prunes, dried'], 'Ciruelas pasas', 'f', 'ciruela', ['ciruelas secas']),
  ...fruit(['jackfruit'], 'Yaca', 'f', 'yaca', ['jaca']),
  ...fruit(['starfruit', 'carambola'], 'Carambola', 'f', 'carambola', ['fruta estrella']),
  ...fruit(['quince'], 'Membrillo', 'm', 'membrillo'),
  ...fruit(['tamarind'], 'Tamarindo', 'm', 'tamarindo'),
  ...fruit(['soursop', 'guanabana'], 'Guanábana', 'f', 'guanábana', ['graviola']),
  ...fruit(['cherimoya', 'custard apple'], 'Chirimoya', 'f', 'chirimoya'),
  ...fruit(['gooseberries'], 'Grosella espinosa', 'f', 'grosella'),
  ...fruit(['cape gooseberries', 'goldenberries'], 'Uchuva', 'f', 'uchuva', ['aguaymanto', 'uvilla']),
  ...fruit(['currants'], 'Grosella', 'f', 'grosella', ['zarzaparrilla']),
  ...fruit(['elderberries'], 'Baya de saúco', 'f', 'saúco'),
  ...fruit(['dragon fruit', 'pitaya'], 'Pitaya', 'f', 'pitaya', ['fruta del dragón']),
  ...fruit(['rambutan'], 'Rambután', 'm', 'rambután'),
  ...fruit(['longan'], 'Longan', 'm', 'longan'),
  ...fruit(['sapodilla'], 'Chicozapote', 'm', 'chicozapote', ['níspero']),
  ...fruit(['mamey'], 'Mamey', 'm', 'mamey'),
  ...fruit(['breadfruit'], 'Fruta de pan', 'f', 'fruta de pan', ['panapén']),
  ...fruit(['feijoa'], 'Feijoa', 'f', 'feijoa', ['guayabo del Brasil']),
  ...fruit(['mulberries', 'mulberry'], 'Mora de morera', 'f', 'mora', ['moral']),
  ...fruit(['kumquats'], 'Kumquat', 'm', 'kumquat', ['quinoto']),
  ...fruit(['tamarillo'], 'Tamarillo', 'm', 'tamarillo', ['tomate de árbol']),
  ...fruit(['lucuma'], 'Lúcuma', 'f', 'lúcuma'),
  ...fruit(['acerola'], 'Acerola', 'f', 'acerola', ['cereza de Barbados']),
  ...fruit(['jaboticaba'], 'Jabuticaba', 'f', 'jabuticaba'),
  ...fruit(['nance'], 'Nance', 'm', 'nance', ['nanche', 'changunga']),
  ...fruit(['sugar apple'], 'Anón', 'm', 'anón', ['riñón', 'anona']),
  ...fruit(['custard apple'], 'Anona', 'f', 'anona'),
  ...fruit(['salak'], 'Salak', 'm', 'salak', ['fruta de la serpiente']),
  ...fruit(['santol'], 'Santol', 'm', 'santol'),
  ...fruit(['canistel'], 'Canistel', 'm', 'canistel', ['fruta huevo']),
  ...fruit(['bael'], 'Bael', 'm', 'bael'),
  ...fruit(['bilimbi'], 'Bilimbi', 'm', 'bilimbi'),
  ...fruit(['rose apple'], 'Manzana de agua', 'f', 'manzana de agua', ['pomarrosa']),
  ...fruit(['wax jambu'], 'Jambú', 'm', 'jambú'),
  ...fruit(['breadnut'], 'Nuez de pan', 'f', 'nuez de pan'),
  ...fruit(['pummelo'], 'Pampelmusa', 'f', 'pampelmusa', ['pomelo chino']),


  // ---------------- Verduras, tubérculos y hongos ----------------
  ...veg(['artichokes', 'artichoke'], 'Alcachofa', 'f', 'alcachofa'),
  ...veg(['arugula'], 'Rúcula', 'f', 'rúcula', ['arúgula']),
  ...veg(['asparagus'], 'Espárragos', 'm', 'espárragos', [], 'p'),
  ...veg(['beets', 'beet'], 'Betarraga', 'f', 'betarraga', ['remolacha', 'betabel']),
  ...veg(['broccoli'], 'Brócoli', 'm', 'brócoli', ['brécol']),
  ...veg(['brussels sprouts'], 'Repollitos de Bruselas', 'm', 'repollitos de Bruselas', ['coles de Bruselas'], 'p'),
  ...veg(['cabbage'], 'Repollo', 'm', 'repollo', ['col']),
  ...veg(['carrots', 'carrot'], 'Zanahoria', 'f', 'zanahoria'),
  ...veg(['cauliflower'], 'Coliflor', 'f', 'coliflor'),
  ...veg(['celery'], 'Apio', 'm', 'apio'),
  ...veg(['swiss chard', 'chard'], 'Acelga', 'f', 'acelga'),
  ...veg(['collards'], 'Berza (col verde)', 'f', 'berza'),
  ...veg(['kale'], 'Kale (col rizada)', 'f', 'kale', ['col rizada', 'berza rizada']),
  ...veg(['cucumber', 'cucumbers'], 'Pepino', 'm', 'pepino'),
  ...veg(['eggplant'], 'Berenjena', 'f', 'berenjena'),
  ...veg(['garlic'], 'Ajo', 'm', 'ajo'),
  ...veg(['leeks', 'leek'], 'Puerro', 'm', 'puerro', ['poro']),
  ...veg(['okra'], 'Okra (quingombó)', 'f', 'okra', ['quimbombó', 'gombo']),
  ...veg(['onions'], 'Cebolla', 'f', 'cebolla'),
  ...veg(['spinach'], 'Espinaca', 'f', 'espinaca'),
  ...veg(['tomatoes', 'tomato'], 'Tomate', 'm', 'tomate'),

  ...veg(['fennel'], 'Hinojo', 'm', 'hinojo'),
  ...veg(['watercress'], 'Berro', 'm', 'berro'),
  ...veg(['bok choy', 'pak choi'], 'Col china pak choi', 'f', 'col china', ['bok choy', 'pak choi']),
  ...veg(['endive'], 'Endibia', 'f', 'endibia', ['escarola']),
  ...veg(['chicory'], 'Achicoria', 'f', 'achicoria'),
  ...veg(['mustard greens'], 'Hojas de mostaza', 'f', 'hojas de mostaza'),
  ...veg(['turnip greens'], 'Hojas de nabo', 'f', 'hojas de nabo'),
  ...veg(['green onions', 'scallions'], 'Cebollín', 'm', 'cebollín', ['cebolla de verdeo', 'cebolleta']),
  ...veg(['shallots'], 'Chalota', 'f', 'chalota', ['escalonia']),
  ...veg(['chives'], 'Cebollino', 'm', 'cebollino', ['ciboulette']),
  ...veg(['bamboo shoots'], 'Brotes de bambú', 'm', 'brotes de bambú'),
  ...veg(['hearts of palm'], 'Palmito', 'm', 'palmito'),

  // Hortalizas adicionales y variedades habituales
  ...veg(['beans, snap, green'], 'Ejotes', 'm', 'ejote', ['judías verdes', 'vainitas', 'porotos verdes'], 'p'),
  ...veg(['beans, snap, yellow'], 'Ejotes amarillos', 'm', 'ejote', ['judías amarillas'], 'p'),
  ...veg(['peas, green'], 'Guisantes', 'm', 'guisante', ['arvejas', 'chícharos']),
  ...veg(['peas, edible-podded'], 'Tirabeques', 'm', 'tirabeque', ['arvejas chinas', 'bisaltos']),
  ...veg(['peas, sugar snap'], 'Guisantes dulces', 'm', 'guisante', ['tirabeques dulces']),
  ...veg(['cabbage, red'], 'Repollo morado', 'm', 'repollo', ['col lombarda']),
  ...veg(['cabbage, savoy'], 'Repollo de Saboya', 'm', 'repollo', ['col de Saboya']),
  ...veg(['cabbage, chinese (pak-choi)'], 'Col china', 'f', 'col china', ['repollo chino']),
  ...veg(['cabbage, chinese (pe-tsai)'], 'Col china napa', 'f', 'col china', ['col napa']),
  ...veg(['pepper, hot chili, red'], 'Chile rojo', 'm', 'chile', ['ají rojo']),
  ...veg(['pepper, hot chili, green'], 'Chile verde', 'm', 'chile', ['ají verde']),
  ...veg(['peppers, serrano'], 'Chile serrano', 'm', 'chile'),
  ...veg(['peppers, poblano'], 'Chile poblano', 'm', 'chile'),
  ...veg(['peppers, banana'], 'Chile banana', 'm', 'chile', ['ají banana']),
  ...veg(['peppers, habanero'], 'Chile habanero', 'm', 'chile', ['ají habanero']),
  ...veg(['peppers, anaheim'], 'Chile Anaheim', 'm', 'chile'),
  ...veg(['peppers, cayenne'], 'Chile de Cayena', 'm', 'chile', ['ají de Cayena']),
  ...veg(['peppers, cherry'], 'Chile cereza', 'm', 'chile'),
  ...veg(['peppers, hungarian'], 'Chile húngaro', 'm', 'chile'),
  ...veg(['tomatoes, cherry'], 'Tomate cherry', 'm', 'tomate', ['tomate cereza']),
  ...veg(['tomatoes, yellow'], 'Tomate amarillo', 'm', 'tomate'),
  ...veg(['tomatoes, grape'], 'Tomate uva', 'm', 'tomate'),
  ...veg(['tomatoes, plum'], 'Tomate pera', 'm', 'tomate', ['tomate italiano', 'tomate roma']),
  ...veg(['tomatoes, green'], 'Tomate verde', 'm', 'tomate'),
  ...veg(['tomatillos'], 'Tomatillo', 'm', 'tomatillo', ['tomate de cáscara', 'miltomate']),
  ...veg(['pumpkin, canned'], 'Calabaza en conserva', 'f', 'calabaza'),
  ...veg(['squash, winter, acorn'], 'Calabaza bellota', 'f', 'calabaza'),
  ...veg(['squash, winter, spaghetti'], 'Calabaza espagueti', 'f', 'calabaza'),
  ...veg(['squash, winter, hubbard'], 'Calabaza Hubbard', 'f', 'calabaza'),
  ...veg(['squash, summer, crookneck'], 'Calabaza amarilla', 'f', 'calabaza', ['zapallo amarillo']),
  ...veg(['squash, summer, pattypan'], 'Calabaza pattypan', 'f', 'calabaza', ['zapallo bonete']),
  ...veg(['sprouts, alfalfa'], 'Brotes de alfalfa', 'm', 'brotes'),
  ...veg(['sprouts, mung bean'], 'Brotes de frijol mungo', 'm', 'brotes', ['brotes de soya verde']),
  ...veg(['bean sprouts'], 'Brotes de frijol', 'm', 'brotes', ['dientes de frijol']),
  ...veg(['bamboo shoots, canned'], 'Brotes de bambú en conserva', 'm', 'brotes de bambú'),
  ...veg(['japanese radish'], 'Daikon', 'm', 'rábano', ['rábano japonés']),
  ...veg(['horseradish'], 'Rábano picante', 'm', 'rábano', ['rábano rusticano']),
  ...veg(['rutabaga'], 'Nabo sueco', 'm', 'nabo', ['colinabo sueco']),
  ...veg(['salsify'], 'Salsifí', 'm', 'salsifí'),
  ...veg(['bitter melon'], 'Melón amargo', 'm', 'melón amargo', ['cundeamor']),
  ...veg(['chayote'], 'Chayote', 'm', 'chayote', ['güisquil', 'pataste']),
  ...veg(['nopales'], 'Nopal', 'm', 'nopal', ['nopales']),
  ...veg(['purslane'], 'Verdolaga', 'f', 'verdolaga'),
  ...veg(['dandelion greens'], 'Hojas de diente de león', 'f', 'hojas'),
  ...veg(['pumpkin leaves'], 'Hojas de calabaza', 'f', 'hojas'),
  ...veg(['grape leaves'], 'Hojas de parra', 'f', 'hojas', ['hojas de vid']),
  ...veg(['lotus root'], 'Raíz de loto', 'f', 'raíz'),
  ...veg(['water chestnuts'], 'Castaña de agua', 'f', 'castaña', ['castaña china']),
  ...veg(['jerusalem artichoke'], 'Alcachofa de Jerusalén', 'f', 'alcachofa', ['topinambur', 'tupinambo']),
  ...veg(['kohlrabi'], 'Colinabo', 'm', 'colinabo', ['colirrábano']),
  ...veg(['ramps'], 'Ajo de oso', 'm', 'ajo', ['puerro silvestre']),
  ...veg(['garlic scapes'], 'Tallos de ajo', 'm', 'tallos', ['brotes de ajo'], 'p'),
  ...veg(['broccoli raab'], 'Brócoli rabe', 'm', 'brócoli', ['rapini', 'grelos']),
  ...veg(['cardoon'], 'Cardo', 'm', 'cardo', ['cardo comestible']),
  ...veg(['celeriac'], 'Apionabo', 'm', 'apionabo', ['raíz de apio', 'apio nabo']),
  ...veg(['celtuce'], 'Lechuga espárrago', 'f', 'lechuga', ['celtuce', 'lechuga tallo']),
  ...veg(['banana flower'], 'Flor de plátano', 'f', 'flor', ['flor de banano']),
  ...veg(['squash blossoms'], 'Flor de calabaza', 'f', 'flor', ['flor de zapallo']),
  ...veg(['pumpkin flowers'], 'Flor de calabaza', 'f', 'flor', ['flor de zapallo']),
  ...veg(['broccoli sprouts'], 'Brotes de brócoli', 'm', 'brotes', ['germinados de brócoli'], 'p'),
  ...veg(['radish sprouts'], 'Brotes de rábano', 'm', 'brotes', ['germinados de rábano'], 'p'),
  ...veg(['bamboo shoots, cooked'], 'Brotes de bambú', 'm', 'brotes', ['retoños de bambú'], 'p'),
  ...veg(['seaweed, wakame'], 'Wakame', 'm', 'alga', ['alga wakame']),
  ...veg(['seaweed, nori'], 'Nori', 'm', 'alga', ['alga nori']),
  ...veg(['seaweed, kelp'], 'Kombu', 'm', 'alga', ['kelp', 'alga kombu']),
  ...veg(['seaweed, laver'], 'Laver', 'm', 'alga', ['alga laver']),
  ...veg(['seaweed, dulse'], 'Dulse', 'f', 'alga', ['alga dulse']),
  ...veg(['seaweed, spirulina'], 'Espirulina', 'f', 'alga'),
  ...veg(['seaweed, chlorella'], 'Clorela', 'f', 'alga'),

  ...veg(['radishes'], 'Rábano', 'm', 'rábano'),
  ...veg(['turnips'], 'Nabo', 'm', 'nabo'),
  ...veg(['parsnips'], 'Chirivía', 'f', 'chirivía'),
  ...veg(['pumpkin'], 'Calabaza', 'f', 'calabaza', ['zapallo', 'auyama', 'ahuyama']),
  ...veg(['corn, sweet, yellow', 'corn, sweet, white', 'corn, sweet'], 'Maíz dulce', 'm', 'maíz dulce', ['choclo', 'elote', 'mazorca']),
  ...veg(['lettuce, cos or romaine', 'lettuce, romaine'], 'Lechuga romana', 'f', 'lechuga'),
  ...veg(['lettuce, iceberg (includes crisphead types)', 'lettuce, iceberg'], 'Lechuga americana (iceberg)', 'f', 'lechuga'),
  ...veg(['lettuce, green leaf'], 'Lechuga de hoja verde', 'f', 'lechuga'),
  ...veg(['lettuce, red leaf'], 'Lechuga de hoja roja', 'f', 'lechuga'),
  ...veg(['lettuce, butterhead'], 'Lechuga mantecosa', 'f', 'lechuga', ['lechuga francesa', 'lechuga bibb']),
  ...veg(['lettuce, lollo rosso'], 'Lechuga lollo rosso', 'f', 'lechuga'),
  ...veg(['lettuce, oak leaf'], 'Lechuga hoja de roble', 'f', 'lechuga'),
  ...veg(['water spinach'], 'Espinaca de agua', 'f', 'espinaca', ['kangkung']),
  ...veg(['chinese broccoli'], 'Brócoli chino', 'm', 'brócoli', ['gai lan', 'kai lan']),
  ...veg(['chinese cabbage, flowering'], 'Col china de flor', 'f', 'col china', ['yu choy']),
  ...veg(['amaranth leaves'], 'Hojas de amaranto', 'f', 'hojas', ['quelite']),
  ...veg(['taro leaves'], 'Hojas de taro', 'f', 'hojas'),
  ...veg(['cassava leaves'], 'Hojas de yuca', 'f', 'hojas', ['hojas de mandioca']),
  ...veg(['malabar spinach'], 'Espinaca de Malabar', 'f', 'espinaca', ['espinaca india']),
  ...veg(['squash, summer, zucchini, includes skin', 'squash, summer, zucchini'], 'Zapallo italiano (zucchini)', 'm', 'zapallo italiano', ['calabacín', 'zucchini', 'zapallito']),
  ...veg(['squash, winter, butternut'], 'Zapallo butternut', 'm', 'zapallo', ['calabaza butternut']),
  ...veg(['peppers, sweet, red'], 'Pimentón rojo', 'm', 'pimentón', ['pimiento rojo', 'morrón rojo']),
  ...veg(['peppers, sweet, green'], 'Pimentón verde', 'm', 'pimentón', ['pimiento verde', 'morrón verde']),
  ...veg(['peppers, sweet, yellow'], 'Pimentón amarillo', 'm', 'pimentón', ['pimiento amarillo']),
  ...veg(['peppers, jalapeno'], 'Jalapeño', 'm', 'ají', ['chile jalapeño']),
  ...tuber(['potatoes', 'potato'], 'Papa', 'f', 'papa', ['patata']),
  ...tuber(['sweet potato', 'sweet potatoes'], 'Batata', 'f', 'batata', ['camote', 'boniato']),
  ...tuber(['cassava'], 'Yuca (mandioca)', 'f', 'yuca', ['mandioca']),
  ...tuber(['yam'], 'Ñame', 'm', 'ñame'),
  ...tuber(['taro'], 'Taro', 'm', 'taro'),
  ...tuber(['yautia (tannier)', 'yautia'], 'Malanga (yautía)', 'f', 'malanga'),
  ...tuber(['jicama', 'yambean (jicama)'], 'Jícama', 'f', 'jícama'),
  ...tuber(['celeriac'], 'Apio nabo', 'm', 'apio nabo'),
  ...tuber(['rutabagas'], 'Colinabo (rutabaga)', 'm', 'colinabo'),
  H({
    keys: keys('mushrooms'), es: 'Champiñones', g: 'm', n: 'p', cat: 'hongos', sub: 'hongos',
    syn: ['hongos', 'setas', 'champiñón'], subMode: 'adj', subRequired: true,
    subs: {
      'white': { es: 'blanco' }, 'brown, italian, or crimini': { es: 'marrón (cremini)' },
      'portabella': { es: 'portobello' }, 'shiitake': { es: 'shiitake' }, 'oyster': { es: 'ostra (orellana)' },
      'enoki': { es: 'enoki' }, 'maitake': { es: 'maitake' }, 'morel': { es: 'morilla' }, 'chanterelle': { es: 'rebozuelo (chanterelle)' },
      'porcini': { es: 'porcini', syn: ['hongo porcini', 'boleto'] },
      'matsutake': { es: 'matsutake' }, 'straw': { es: 'hongo de paja' },
      'wood ear': { es: 'oreja de madera', syn: ['hongo oreja de madera'] },
      'king oyster': { es: 'seta de ostra rey', syn: ['seta rey'] },
      'shimeji': { es: 'shimeji' }, 'nameko': { es: 'nameko' },
      'black trumpet': { es: 'trompeta negra' },
    },
  }),

  // ---------------- Frutos secos y semillas ----------------
  H({
    keys: keys('nuts'), es: 'Frutos secos', g: 'm', n: 'p', cat: 'frutos_secos_semillas', sub: 'frutos secos',
    defaultState: 'raw', subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'almonds': { es: 'Almendras', g: 'f', n: 'p' }, 'walnuts, english': { es: 'Nueces', g: 'f', n: 'p', syn: ['nuez', 'nueces inglesas'] },
      'walnuts, black, dried': { es: 'Nueces negras', g: 'f', n: 'p' },
      'cashew nuts': { es: 'Castañas de cajú (anacardos)', g: 'f', n: 'p', syn: ['anacardos', 'marañón', 'nuez de cajú'] },
      'hazelnuts or filberts': { es: 'Avellanas', g: 'f', n: 'p' }, 'pecans': { es: 'Nueces pecanas', g: 'f', n: 'p', syn: ['pecanas'] },
      'pistachio nuts': { es: 'Pistachos', g: 'm', n: 'p' }, 'macadamia nuts': { es: 'Nueces de macadamia', g: 'f', n: 'p', syn: ['macadamias'] },
      'brazilnuts, dried, unblanched': { es: 'Nueces de Brasil', g: 'f', n: 'p', syn: ['castañas de Pará'] },
      'pine nuts, dried': { es: 'Piñones', g: 'm', n: 'p' },
      'chestnuts, european, raw, unpeeled': { es: 'Castañas europeas', g: 'f', n: 'p' },
      'coconut meat, raw': { es: 'Coco (pulpa fresca)', g: 'm', n: 's', syn: ['coco'] },
    },
  }),
  H({ keys: keys('peanuts', 'peanuts, all types'), es: 'Cacahuate', g: 'm', n: 's', cat: 'frutos_secos_semillas', sub: 'cacahuate', defaultState: 'raw', syn: ['maní', 'cacahuete'] }),
  H({
    keys: keys('seeds'), es: 'Semillas', g: 'f', n: 'p', cat: 'frutos_secos_semillas', sub: 'semillas',
    defaultState: 'raw', subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'sunflower seed kernels': { es: 'Semillas de girasol', g: 'f', n: 'p', syn: ['pepitas de girasol', 'maravilla'] },
      'pumpkin and squash seed kernels': { es: 'Semillas de zapallo (pepitas)', g: 'f', n: 'p', syn: ['pepas de zapallo', 'pepitas de calabaza'] },
      'sesame seeds': { es: 'Semillas de sésamo (ajonjolí)', g: 'f', n: 'p', syn: ['ajonjolí', 'sésamo'] },
      'flaxseed': { es: 'Semillas de linaza (lino)', g: 'f', n: 'p', syn: ['linaza', 'lino'] },
      'chia seeds': { es: 'Semillas de chía', g: 'f', n: 'p', syn: ['chía'] },
      'hemp seed': { es: 'Semillas de cáñamo', g: 'f', n: 'p' },
      'poppy seeds': { es: 'Semillas de amapola', g: 'f', n: 'p' },
      'sesame butter, tahini': { es: 'Tahini (pasta de sésamo)', g: 'm', n: 's', syn: ['tahina'] },
    },
  }),

  // ---------------- Aceites y grasas ----------------
  H({
    keys: keys('oil'), es: 'Aceite', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceites', type: 'ingredient',
    defaultState: 'as_sold', subMode: 'of', subRequired: true, promoteSubs: false,
    subs: {
      'olive': { es: 'oliva' }, 'olive, salad or cooking': { es: 'oliva' }, 'canola': { es: 'canola' },
      'corn': { es: 'maíz' }, 'corn, industrial and retail, all purpose salad or cooking': { es: 'maíz' },
      'soybean': { es: 'soya' }, 'soybean, salad or cooking': { es: 'soya' }, 'coconut': { es: 'coco' },
      'palm': { es: 'palma' }, 'peanut': { es: 'maní' }, 'peanut, salad or cooking': { es: 'maní' },
      'sesame, salad or cooking': { es: 'sésamo' }, 'safflower, salad or cooking, high oleic (primary safflower oil of commerce)': { es: 'cártamo alto oleico' },
      'cottonseed, salad or cooking': { es: 'semilla de algodón' }, 'walnut': { es: 'nuez' }, 'avocado': { es: 'palta' },
      'grapeseed': { es: 'semilla de uva' }, 'rice bran': { es: 'salvado de arroz' }, 'almond': { es: 'almendra' },
      'flaxseed, cold pressed': { es: 'linaza (prensado en frío)' },
    },
  }),
  H({ keys: keys('lard'), es: 'Manteca de cerdo', g: 'f', n: 's', cat: 'aceites_grasas', sub: 'grasas animales', type: 'ingredient', defaultState: 'as_sold', syn: ['grasa de cerdo'] }),

  // ---------------- Pescados y mariscos ----------------
  H({
    keys: keys('fish'), es: 'Pescado', g: 'm', n: 's', cat: 'pescados_mariscos', sub: 'pescados',
    subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'salmon': { es: 'Salmón', g: 'm', n: 's' }, 'salmon, atlantic': { es: 'Salmón', g: 'm', n: 's' },
      'salmon, chinook': { es: 'Salmón', g: 'm', n: 's' }, 'salmon, sockeye': { es: 'Salmón', g: 'm', n: 's' },
      'tuna': { es: 'Atún', g: 'm', n: 's' }, 'tuna, light': { es: 'Atún', g: 'm', n: 's' },
      'tuna, white': { es: 'Atún', g: 'm', n: 's' }, 'sardine': { es: 'Sardinas', g: 'f', n: 'p', syn: ['sardina'] },
      'sardine, atlantic': { es: 'Sardinas', g: 'f', n: 'p', syn: ['sardina'] },
      'mackerel': { es: 'Caballa (macarela)', g: 'f', n: 's' }, 'mackerel, atlantic': { es: 'Caballa', g: 'f', n: 's' },
      'herring': { es: 'Arenque', g: 'm', n: 's' }, 'anchovy': { es: 'Anchoas', g: 'f', n: 'p', syn: ['anchoa', 'boquerones'] },
      'cod': { es: 'Bacalao', g: 'm', n: 's' }, 'haddock': { es: 'Eglefino', g: 'm', n: 's' },
      'hake': { es: 'Merluza', g: 'f', n: 's' }, 'tilapia': { es: 'Tilapia', g: 'f', n: 's' },
      'trout': { es: 'Trucha', g: 'f', n: 's' }, 'trout, rainbow': { es: 'Trucha', g: 'f', n: 's' },
      'catfish': { es: 'Bagre', g: 'm', n: 's' }, 'halibut': { es: 'Fletán', g: 'm', n: 's' },
      'swordfish': { es: 'Pez espada', g: 'm', n: 's' }, 'carp': { es: 'Carpa', g: 'f', n: 's', syn: ['jarpa', 'carpa común', 'carpa germana', 'pocha carpa'] },
      'perch': { es: 'Perca', g: 'f', n: 's' }, 'pollock': { es: 'Abadejo', g: 'm', n: 's' },
      'besugo': { es: 'Besugo', g: 'm', n: 's' }, 'cabinza': { es: 'Cabinza', g: 'f', n: 's' },
      'lenguado': { es: 'Lenguado', g: 'm', n: 's' }, 'sardina común': { es: 'Sardina', g: 'f', n: 's' },
      'merluza austral': { es: 'Merluza', g: 'f', n: 's' }, 'merluza común': { es: 'Merluza', g: 'f', n: 's' },
      'cabrilla': { es: 'Cabrilla', g: 'f', n: 's' }, 'cojinoba del sur': { es: 'Cojinoba', g: 'f', n: 's' },
      'jerguilla': { es: 'Jerguilla', g: 'f', n: 's' }, 'congrio dorado': { es: 'Congrio', g: 'm', n: 's' },
      'snapper': { es: 'Pargo', g: 'm', n: 's' }, 'eel': { es: 'Anguila', g: 'f', n: 's' },
      'flatfish (flounder and sole species)': { es: 'Lenguado', g: 'm', n: 's' },
      'pomfret': { es: 'Reineta', g: 'f', n: 's', syn: ['palometa'] },
      'brama': { es: 'Reineta', g: 'f', n: 's' },
      'silverside': { es: 'Pejerrey', g: 'm', n: 's', syn: ['pejerreyes'] },
      'atherinops': { es: 'Pejerrey', g: 'm', n: 's' },
      'yellowtail amberjack': { es: 'Palometa', g: 'f', n: 's' },
      'conger eel': { es: 'Congrio', g: 'm', n: 's', syn: ['congrio colorado', 'congrio negro'] },
      'conger': { es: 'Congrio', g: 'm', n: 's' },
      'horse mackerel': { es: 'Jurel', g: 'm', n: 's', syn: ['jurel chileno'] },
      'jack mackerel': { es: 'Jurel', g: 'm', n: 's' },
      'croaker': { es: 'Corvina', g: 'f', n: 's' },
      'sea bass': { es: 'Róbalo', g: 'm', n: 's' },
      'mullet': { es: 'Lisa', g: 'f', n: 's' },
      'cojinova': { es: 'Cojinova', g: 'f', n: 's' },
      'albacore': { es: 'Albacora', g: 'f', n: 's' },
      'bonito': { es: 'Bonito', g: 'm', n: 's' },
      'anchoveta': { es: 'Anchoveta', g: 'f', n: 's' },
      'alfonsino': { es: 'Alfonsino', g: 'm', n: 's' },
      'tilefish': { es: 'Blanquillo', g: 'm', n: 's' },
      'seriolella': { es: 'Cojinoba', g: 'f', n: 's', syn: ['cojinova'] },
      'toothfish': { es: 'Bacalao de profundidad', g: 'm', n: 's' },
      'patagonian toothfish': { es: 'Bacalao de profundidad', g: 'm', n: 's' },
      'elephant fish': { es: 'Pejegallo', g: 'm', n: 's' },
      'snoek': { es: 'Sierra', g: 'f', n: 's' },
      'dogfish': { es: 'Tollo', g: 'm', n: 's' },
      'skate': { es: 'Raya', g: 'f', n: 's' },
      'orange roughy': { es: 'Orange roughy', g: 'm', n: 's' },
      'turbot': { es: 'Turbot', g: 'm', n: 's' },
      'vidriola': { es: 'Vidriola', g: 'f', n: 's' },
      'vieja': { es: 'Vieja', g: 'f', n: 's', syn: ['mulata'] },
      'rollizo': { es: 'Rollizo', g: 'm', n: 's' },
    },
  }),
  H({
    keys: keys('crustaceans'), es: 'Crustáceos', g: 'm', n: 'p', cat: 'pescados_mariscos', sub: 'crustáceos',
    subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'shrimp': { es: 'Camarones (gambas)', g: 'm', n: 'p', syn: ['gambas', 'langostinos', 'camarón'] },
      'shrimp, mixed species': { es: 'Camarones (gambas)', g: 'm', n: 'p', syn: ['gambas', 'camarón'] },
      'crab, blue': { es: 'Jaiba', g: 'f', n: 's', syn: ['cangrejo'] },
      'crab': { es: 'Jaiba', g: 'f', n: 's' }, 'jaiba': { es: 'Jaiba', g: 'f', n: 's' },
      'jaiba mora': { es: 'Jaiba mora', g: 'f', n: 's' }, 'jaiba peluda': { es: 'Jaiba peluda', g: 'f', n: 's' },
      'jaiba limón': { es: 'Jaiba limón', g: 'f', n: 's' },
      'prawn': { es: 'Camarón', g: 'm', n: 's' }, 'prawn, northern': { es: 'Camarón', g: 'm', n: 's' },
      'nylon shrimp': { es: 'Camarón nailon', g: 'm', n: 's' }, 'rock shrimp': { es: 'Camarón', g: 'm', n: 's' },
      'crab, alaska king': { es: 'Cangrejo', g: 'm', n: 's' },
      'crab, dungeness': { es: 'Cangrejo', g: 'm', n: 's' },
      'crab, queen': { es: 'Cangrejo', g: 'm', n: 's' },
      'lobster, northern': { es: 'Langosta', g: 'f', n: 's', syn: ['bogavante'] },
      'lobster, spiny': { es: 'Langosta', g: 'f', n: 's' },
      'crayfish, mixed species, wild': { es: 'Cangrejo de río', g: 'm', n: 's' },
      'king crab': { es: 'Centolla', g: 'f', n: 's', syn: ['centollón'] },
      'southern king crab': { es: 'Centolla', g: 'f', n: 's' },
      'squat lobster': { es: 'Langostino', g: 'm', n: 's', syn: ['langostinos'] },
      'langoustine': { es: 'Langostino', g: 'm', n: 's' },
      'false king crab': { es: 'Centollón', g: 'm', n: 's' },
      'squat lobster, red': { es: 'Langostino colorado', g: 'm', n: 's' },
      'squat lobster, yellow': { es: 'Langostino amarillo', g: 'm', n: 's' },
      'barnacle': { es: 'Picoroco', g: 'm', n: 's' },
    },
  }),
  H({
    keys: keys('mollusks'), es: 'Moluscos', g: 'm', n: 'p', cat: 'pescados_mariscos', sub: 'moluscos',
    subMode: 'noun', subRequired: true, promoteSubs: true,
    subs: {
      'clam, mixed species': { es: 'Almejas', g: 'f', n: 'p' }, 'clam, softshell': { es: 'Almejas', g: 'f', n: 'p' },
      'clam': { es: 'Almejas', g: 'f', n: 'p' }, 'almeja': { es: 'Almejas', g: 'f', n: 'p' },
      'lapa': { es: 'Lapas', g: 'f', n: 'p' }, 'locate': { es: 'Locate', g: 'm', n: 's' },
      'juliana': { es: 'Juliana', g: 'f', n: 's' }, 'navaja': { es: 'Navajas', g: 'f', n: 'p' },
      'ostra': { es: 'Ostras', g: 'f', n: 'p' },
      'mussel, blue': { es: 'Choritos', g: 'm', n: 'p', syn: ['mejillones', 'choritos'] },
      'mussel': { es: 'Choritos', g: 'm', n: 'p' },
      'choro maltón': { es: 'Choros', g: 'm', n: 'p' },
      'mussel, mediterranean': { es: 'Mejillones', g: 'm', n: 'p' },
      'oyster, eastern, wild': { es: 'Ostras', g: 'f', n: 'p' }, 'oyster, pacific': { es: 'Ostras', g: 'f', n: 'p' },
      'scallop, mixed species': { es: 'Ostiones', g: 'm', n: 'p', syn: ['ostión', 'vieiras'] },
      'scallop': { es: 'Ostiones', g: 'm', n: 'p', syn: ['ostión', 'vieiras'] },
      'squid, mixed species': { es: 'Calamar', g: 'm', n: 's', syn: ['calamares'] },
      'squid': { es: 'Calamar', g: 'm', n: 's', syn: ['calamares'] },
      'octopus, common': { es: 'Pulpo', g: 'm', n: 's' },
      'octopus': { es: 'Pulpo', g: 'm', n: 's' },
      'cuttlefish': { es: 'Jibia', g: 'f', n: 's', syn: ['sepia'] },
      'jibia': { es: 'Jibia', g: 'f', n: 's' },
      'abalone': { es: 'Abalón', g: 'm', n: 's' },
      'sea snail': { es: 'Caracol de mar', g: 'm', n: 's' },
      'razor clam': { es: 'Huepo', g: 'm', n: 's', syn: ['navaja de mar'] },
      'surf clam': { es: 'Macha', g: 'f', n: 's' },
      'locos': { es: 'Loco', g: 'm', n: 's' },
      'sea urchin': { es: 'Erizo', g: 'm', n: 's' },
      'sea cucumber': { es: 'Pepino de mar', g: 'm', n: 's' },
      'sea squirt': { es: 'Piure', g: 'm', n: 's' },
      'ascidian': { es: 'Piure', g: 'm', n: 's' },
      'cholga': { es: 'Cholgas', g: 'f', n: 'p' },
      'choro': { es: 'Choros', g: 'm', n: 'p' },
      'culengue': { es: 'Culengues', g: 'm', n: 'p' },
      'navajuela': { es: 'Navajuelas', g: 'f', n: 'p' },
    },
  }),

  // ---------------- Hierbas y especias ----------------
  H({
    keys: keys('spices'), es: 'Especias', g: 'f', n: 'p', cat: 'hierbas_especias', sub: 'especias', type: 'ingredient',
    defaultState: 'as_sold', subMode: 'noun', subRequired: true, promoteSubs: false,
    subs: {
      'pepper, black': { es: 'Pimienta negra', g: 'f', n: 's' }, 'cinnamon': { es: 'Canela', g: 'f', n: 's' },
      'turmeric': { es: 'Cúrcuma', g: 'f', n: 's' }, 'cumin seed': { es: 'Comino (semillas)', g: 'm', n: 's' },
      'paprika': { es: 'Pimentón (paprika)', g: 'm', n: 's' }, 'oregano': { es: 'Orégano', g: 'm', n: 's' },
      'garlic powder': { es: 'Ajo en polvo', g: 'm', n: 's' }, 'onion powder': { es: 'Cebolla en polvo', g: 'f', n: 's' },
      'ginger': { es: 'Jengibre', g: 'm', n: 's', syn: ['kion'] }, 'cloves': { es: 'Clavo de olor', g: 'm', n: 's' },
      'nutmeg': { es: 'Nuez moscada', g: 'f', n: 's' }, 'chili powder': { es: 'Chile en polvo', g: 'm', n: 's', syn: ['ají en polvo'] },
      'pepper, red or cayenne': { es: 'Pimienta de cayena', g: 'f', n: 's' }, 'coriander seed': { es: 'Cilantro (semillas)', g: 'm', n: 's' },
      'curry powder': { es: 'Curry en polvo', g: 'm', n: 's' }, 'mustard seed, ground': { es: 'Mostaza (semilla molida)', g: 'f', n: 's' },
      'thyme': { es: 'Tomillo', g: 'm', n: 's' }, 'rosemary': { es: 'Romero', g: 'm', n: 's' }, 'basil': { es: 'Albahaca', g: 'f', n: 's' },
      'bay leaf': { es: 'Laurel (hoja)', g: 'm', n: 's' }, 'saffron': { es: 'Azafrán', g: 'm', n: 's' },
      'cardamom': { es: 'Cardamomo', g: 'm', n: 's' }, 'fennel seed': { es: 'Hinojo (semillas)', g: 'm', n: 's' },
      'sage': { es: 'Salvia', g: 'f', n: 's' }, 'parsley': { es: 'Perejil', g: 'm', n: 's' }, 'dill weed': { es: 'Eneldo', g: 'm', n: 's' },
    },
  }),
  H({ keys: keys('salt, table', 'salt'), es: 'Sal de mesa', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'sal', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('parsley, fresh'), es: 'Perejil fresco', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('coriander (cilantro) leaves, raw', 'cilantro, raw'), es: 'Cilantro fresco', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw', syn: ['culantro'] }),
  H({ keys: keys('basil, fresh'), es: 'Albahaca fresca', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('peppermint, fresh', 'spearmint, fresh'), es: 'Menta fresca', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw', syn: ['hierbabuena'] }),
  H({ keys: keys('chives, raw'), es: 'Cebollín (cebollino)', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('oregano, fresh'), es: 'Orégano', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('thyme, fresh'), es: 'Tomillo', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('rosemary, fresh'), es: 'Romero', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('dill, fresh'), es: 'Eneldo', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('sage, fresh'), es: 'Salvia', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('tarragon, fresh'), es: 'Estragón', g: 'm', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('marjoram, fresh'), es: 'Mejorana', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw' }),
  H({ keys: keys('lemongrass'), es: 'Hierba limón', g: 'f', n: 's', cat: 'hierbas_especias', sub: 'hierbas frescas', type: 'ingredient', defaultState: 'raw', syn: ['limoncillo', 'zacate limón', 'citronela culinaria'] }),

  // ---------------- Bebidas ----------------
  H({
    keys: keys('beverages'), es: 'Bebida', g: 'f', n: 's', cat: 'bebidas', sub: 'bebidas', defaultState: 'as_sold',
    subMode: 'noun', subRequired: true,
    subs: {
      'coffee, brewed, prepared with tap water': { es: 'Café preparado (infusión)', g: 'm', n: 's', syn: ['café'] },
      'tea, black, brewed, prepared with tap water': { es: 'Té negro preparado', g: 'm', n: 's', syn: ['té'] },
      'tea, green, brewed, regular': { es: 'Té verde preparado', g: 'm', n: 's', syn: ['té'] },
      'carbonated, cola, contains caffeine': { es: 'Refresco de cola', g: 'm', n: 's', syn: ['cola', 'gaseosa', 'refresco', 'bebida'] },
      'water, tap, drinking': { es: 'Agua potable', g: 'f', n: 's', syn: ['agua'] },
      'water, bottled, generic': { es: 'Agua embotellada', g: 'f', n: 's', syn: ['agua'] },
      'almond milk, unsweetened, shelf stable': { es: 'Leche de almendras sin azúcar', g: 'f', n: 's', syn: ['bebida de almendras'] },
    },
  }),
  H({ keys: keys('orange juice'), es: 'Jugo de naranja', g: 'm', n: 's', cat: 'bebidas', sub: 'jugos', syn: ['zumo de naranja'], defaultState: 'as_sold' }),
  H({ keys: keys('apple juice'), es: 'Jugo de manzana', g: 'm', n: 's', cat: 'bebidas', sub: 'jugos', syn: ['zumo de manzana'], defaultState: 'as_sold' }),
  H({ keys: keys('grape juice'), es: 'Jugo de uva', g: 'm', n: 's', cat: 'bebidas', sub: 'jugos', syn: ['zumo de uva'], defaultState: 'as_sold' }),
  H({ keys: keys('lemon juice'), es: 'Jugo de limón', g: 'm', n: 's', cat: 'bebidas', sub: 'jugos', syn: ['zumo de limón'], defaultState: 'as_sold' }),
  H({ keys: keys('coconut water'), es: 'Agua de coco', g: 'f', n: 's', cat: 'bebidas', sub: 'bebidas vegetales', defaultState: 'as_sold' }),
  H({ keys: keys('alcoholic beverage, beer, regular, all'), es: 'Cerveza', g: 'f', n: 's', cat: 'bebidas', sub: 'alcohólicas', defaultState: 'as_sold' }),
  H({ keys: keys('alcoholic beverage, wine, table, red'), es: 'Vino tinto', g: 'm', n: 's', cat: 'bebidas', sub: 'alcohólicas', defaultState: 'as_sold' }),
  H({ keys: keys('alcoholic beverage, wine, table, white'), es: 'Vino blanco', g: 'm', n: 's', cat: 'bebidas', sub: 'alcohólicas', defaultState: 'as_sold' }),

  // ---------------- Bebidas comerciales y gaseosas ----------------
  H({ keys: keys('cola soft drink', 'cola soda'), es: 'Refresco de cola', g: 'm', n: 's', cat: 'bebidas', sub: 'gaseosas', defaultState: 'as_sold', syn: ['gaseosa cola', 'refresco cola', 'bebida cola', 'cola'] }),
  H({ keys: keys('carbonated beverage, cola, contains caffeine, diet'), es: 'Refresco de cola sin azúcar', g: 'm', n: 's', cat: 'bebidas', sub: 'gaseosas sin azúcar', defaultState: 'as_sold', syn: ['cola zero', 'cola light', 'gaseosa light'] }),
  H({ keys: keys('carbonated beverage, lemon-lime'), es: 'Refresco de limón', g: 'm', n: 's', cat: 'bebidas', sub: 'gaseosas', defaultState: 'as_sold', syn: ['gaseosa lima-limón', 'refresco lima limón'] }),
  H({ keys: keys('carbonated beverage, orange'), es: 'Refresco de naranja', g: 'm', n: 's', cat: 'bebidas', sub: 'gaseosas', defaultState: 'as_sold', syn: ['gaseosa naranja'] }),
  H({ keys: keys('carbonated beverage, ginger ale'), es: 'Ginger ale', g: 'm', n: 's', cat: 'bebidas', sub: 'gaseosas', defaultState: 'as_sold' }),
  H({ keys: keys('energy drink'), es: 'Bebida energética', g: 'f', n: 's', cat: 'bebidas', sub: 'energéticas', defaultState: 'as_sold', syn: ['energizante'] }),
  H({ keys: keys('sports drink'), es: 'Bebida deportiva', g: 'f', n: 's', cat: 'bebidas', sub: 'deportivas', defaultState: 'as_sold', syn: ['bebida isotónica', 'isotónica'] }),
  H({ keys: keys('iced tea'), es: 'Té helado', g: 'm', n: 's', cat: 'bebidas', sub: 'té', defaultState: 'as_sold' }),
  H({ keys: keys('lemonade'), es: 'Limonada', g: 'f', n: 's', cat: 'bebidas', sub: 'refrescos', defaultState: 'as_sold' }),
  H({ keys: keys('fruit punch'), es: 'Bebida de frutas', g: 'f', n: 's', cat: 'bebidas', sub: 'refrescos', defaultState: 'as_sold', syn: ['ponche de frutas'] }),
  H({ keys: keys('tomato juice'), es: 'Jugo de tomate', g: 'm', n: 's', cat: 'bebidas', sub: 'jugos', defaultState: 'as_sold', syn: ['zumo de tomate'] }),
  H({ keys: keys('grape drink'), es: 'Bebida de uva', g: 'f', n: 's', cat: 'bebidas', sub: 'refrescos', defaultState: 'as_sold' }),
  H({ keys: keys('soy milk'), es: 'Bebida de soya', g: 'f', n: 's', cat: 'bebidas', sub: 'bebidas vegetales', defaultState: 'as_sold', syn: ['leche de soja'] }),
  H({ keys: keys('oat milk'), es: 'Bebida de avena', g: 'f', n: 's', cat: 'bebidas', sub: 'bebidas vegetales', defaultState: 'as_sold', syn: ['leche de avena'] }),
  H({ keys: keys('rice milk'), es: 'Bebida de arroz', g: 'f', n: 's', cat: 'bebidas', sub: 'bebidas vegetales', defaultState: 'as_sold', syn: ['leche de arroz'] }),

  // ---------------- Dulces, postres y snacks ----------------
  H({ keys: keys('candy'), es: 'Caramelos', g: 'm', n: 'p', cat: 'dulces_snacks', sub: 'caramelos', defaultState: 'as_sold', syn: ['dulces'] }),
  H({ keys: keys('chocolate, milk'), es: 'Chocolate con leche', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'chocolate', defaultState: 'as_sold' }),
  H({ keys: keys('chocolate, dark'), es: 'Chocolate negro', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'chocolate', defaultState: 'as_sold', syn: ['chocolate amargo'] }),
  H({ keys: keys('chocolate, white'), es: 'Chocolate blanco', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'chocolate', defaultState: 'as_sold' }),
  H({ keys: keys('chocolate spread'), es: 'Crema de chocolate', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'cremas dulces', defaultState: 'as_sold', syn: ['crema de cacao'] }),
  H({ keys: keys('cookies'), es: 'Galletas', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'galletas', defaultState: 'as_sold' }),
  H({ keys: keys('biscuits, sweet'), es: 'Galletas dulces', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'galletas', defaultState: 'as_sold' }),
  H({ keys: keys('wafer'), es: 'Barquillos', g: 'm', n: 'p', cat: 'dulces_snacks', sub: 'galletas', defaultState: 'as_sold', syn: ['galletas wafer', 'obleas'] }),
  H({ keys: keys('cake'), es: 'Pastel', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'pasteles', defaultState: 'as_sold', syn: ['tarta', 'bizcocho'] }),
  H({ keys: keys('brownie'), es: 'Brownie', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'pasteles', defaultState: 'as_sold' }),
  H({ keys: keys('doughnut'), es: 'Dona', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'bollería', defaultState: 'as_sold', syn: ['rosquilla', 'donut'] }),
  H({ keys: keys('muffin'), es: 'Muffin', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'bollería', defaultState: 'as_sold', syn: ['magdalena'] }),
  H({ keys: keys('ice cream'), es: 'Helado', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'helados', defaultState: 'as_sold' }),
  H({ keys: keys('popsicle'), es: 'Paleta helada', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'helados', defaultState: 'as_sold', syn: ['polo', 'helado de palito'] }),
  H({ keys: keys('pudding'), es: 'Pudín', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'postres', defaultState: 'as_sold', syn: ['budín'] }),
  H({ keys: keys('gelatin dessert'), es: 'Gelatina', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'postres', defaultState: 'as_sold' }),
  H({ keys: keys('jam'), es: 'Mermelada', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'untables dulces', defaultState: 'as_sold', syn: ['confitura'] }),
  H({ keys: keys('peanut butter'), es: 'Crema de cacahuate', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'cremas untables', defaultState: 'as_sold', syn: ['mantequilla de maní', 'crema de cacahuete'] }),
  H({ keys: keys('potato chips'), es: 'Papas fritas de bolsa', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'snacks salados', defaultState: 'as_sold', syn: ['patatas fritas de bolsa', 'chips'] }),
  H({ keys: keys('popcorn'), es: 'Palomitas de maíz', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'snacks', defaultState: 'as_sold', syn: ['pochoclo', 'cabritas', 'popcorn'] }),
  H({ keys: keys('pretzels'), es: 'Pretzels', g: 'm', n: 'p', cat: 'dulces_snacks', sub: 'snacks salados', defaultState: 'as_sold', syn: ['galletas saladas tipo lazo'] }),

  // ---------------- Otros ingredientes ----------------
  H({ keys: keys('honey'), es: 'Miel', g: 'f', n: 's', cat: 'otros_ingredientes', sub: 'endulzantes', type: 'ingredient', defaultState: 'as_sold', syn: ['miel de abeja'] }),
  H({ keys: keys('sugars, granulated', 'sugar, granulated'), es: 'Azúcar blanca', g: 'm', n: 's', cat: 'otros_ingredientes', sub: 'endulzantes', type: 'ingredient', defaultState: 'as_sold', syn: ['azúcar', 'azúcar granulada'] }),
  H({ keys: keys('sugars, brown'), es: 'Azúcar morena', g: 'm', n: 's', cat: 'otros_ingredientes', sub: 'endulzantes', type: 'ingredient', defaultState: 'as_sold', syn: ['azúcar'] }),
  H({ keys: keys('molasses'), es: 'Melaza', g: 'f', n: 's', cat: 'otros_ingredientes', sub: 'endulzantes', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('syrups, maple'), es: 'Jarabe de arce', g: 'm', n: 's', cat: 'otros_ingredientes', sub: 'endulzantes', type: 'ingredient', defaultState: 'as_sold', syn: ['miel de maple'] }),
  H({ keys: keys('cocoa, dry powder, unsweetened'), es: 'Cacao en polvo sin azúcar', g: 'm', n: 's', cat: 'otros_ingredientes', sub: 'cacao', type: 'ingredient', defaultState: 'as_sold' }),
  H({ keys: keys('seaweed, kelp', 'seaweed, kelp, raw'), es: 'Alga kelp', g: 'f', n: 's', cat: 'verduras', sub: 'algas', defaultState: 'raw', syn: ['cochayuyo', 'algas'] }),
  H({ keys: keys('seaweed, spirulina', 'seaweed, spirulina, dried'), es: 'Espirulina', g: 'f', n: 's', cat: 'verduras', sub: 'algas', defaultState: 'dried' }),
  // ---------------- Alimentos adicionales de uso habitual ----------------
  // Lácteos que USDA publica como cabezas independientes.
  H({ keys: keys('cream'), es: 'Crema de leche', g: 'f', n: 's', cat: 'lacteos', sub: 'crema', defaultState: 'as_sold', syn: ['nata'] }),
  H({ keys: keys('sour cream'), es: 'Crema ácida', g: 'f', n: 's', cat: 'lacteos', sub: 'crema', defaultState: 'as_sold' }),
  H({ keys: keys('kefir'), es: 'Kéfir', g: 'm', n: 's', cat: 'lacteos', sub: 'fermentado', defaultState: 'fermented' }),
  H({ keys: keys('buttermilk'), es: 'Suero de mantequilla', g: 'm', n: 's', cat: 'lacteos', sub: 'lacteo', defaultState: 'as_sold' }),
  H({ keys: keys('whey'), es: 'Suero de leche', g: 'm', n: 's', cat: 'lacteos', sub: 'suero', defaultState: 'as_sold' }),

  // Granos enteros y maíz seco (el maíz dulce ya se clasifica como verdura).
  H({ keys: keys('corn'), es: 'Maíz', g: 'm', n: 's', cat: 'cereales_granos', sub: 'maíz', rawIsDry: true, defaultState: 'dry_raw', syn: ['choclo seco', 'grano de maíz'] }),
  H({ keys: keys('wheat'), es: 'Trigo', g: 'm', n: 's', cat: 'cereales_granos', sub: 'trigo', rawIsDry: true, defaultState: 'dry_raw' }),

  // Carnes y vísceras que suelen aparecer como alimentos independientes.
  H({ keys: keys('bison'), es: 'Bisonte', g: 'm', n: 's', cat: 'carnes', sub: 'bisonte' }),
  H({ keys: keys('venison'), es: 'Ciervo', g: 'm', n: 's', cat: 'carnes', sub: 'ciervo', syn: ['venado'] }),
  H({ keys: keys('liver'), es: 'Hígado', g: 'm', n: 's', cat: 'carnes', sub: 'vísceras', subMode: 'noun', defaultState: 'raw' }),
  H({ keys: keys('heart'), es: 'Corazón', g: 'm', n: 's', cat: 'carnes', sub: 'vísceras', subMode: 'noun', defaultState: 'raw' }),
  H({ keys: keys('kidney', 'kidneys'), es: 'Riñón', g: 'm', n: 's', cat: 'carnes', sub: 'vísceras', defaultState: 'raw' }),
  H({ keys: keys('tongue'), es: 'Lengua', g: 'f', n: 's', cat: 'carnes', sub: 'vísceras', defaultState: 'raw' }),
  H({ keys: keys('tripe'), es: 'Guatitas de vacuno', g: 'f', n: 'p', cat: 'carnes', sub: 'vísceras', syn: ['callos', 'mondongo'] }),

  // Aceites y grasas vegetales.
  H({ keys: keys('olive oil'), es: 'Aceite de oliva', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('canola oil'), es: 'Aceite de canola', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('sunflower oil'), es: 'Aceite de girasol', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de maravilla'] }),
  H({ keys: keys('coconut oil'), es: 'Aceite de coco', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('corn oil'), es: 'Aceite de maíz', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('soybean oil'), es: 'Aceite de soya', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de soja'] }),
  H({ keys: keys('peanut oil'), es: 'Aceite de cacahuate', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de maní', 'aceite de cacahuete'] }),
  H({ keys: keys('sesame oil'), es: 'Aceite de sésamo', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de ajonjolí'] }),
  H({ keys: keys('avocado oil'), es: 'Aceite de aguacate', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de palta'] }),
  H({ keys: keys('grapeseed oil'), es: 'Aceite de semilla de uva', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('palm oil'), es: 'Aceite de palma', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('safflower oil'), es: 'Aceite de cártamo', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold' }),
  H({ keys: keys('flaxseed oil', 'linseed oil'), es: 'Aceite de linaza', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'aceite', defaultState: 'as_sold', syn: ['aceite de lino'] }),
  H({ keys: keys('margarine'), es: 'Margarina', g: 'f', n: 's', cat: 'aceites_grasas', sub: 'grasas vegetales', defaultState: 'as_sold' }),
  H({ keys: keys('shortening'), es: 'Grasa vegetal para cocinar', g: 'f', n: 's', cat: 'aceites_grasas', sub: 'grasas vegetales', defaultState: 'as_sold', syn: ['manteca vegetal'] }),
  H({ keys: keys('beef tallow'), es: 'Sebo de vacuno', g: 'm', n: 's', cat: 'aceites_grasas', sub: 'grasas animales', defaultState: 'as_sold' }),

  // Bebidas e ingredientes de cocina.
  H({ keys: keys('coffee'), es: 'Café', g: 'm', n: 's', cat: 'bebidas', sub: 'café', defaultState: 'as_sold' }),
  H({ keys: keys('tea'), es: 'Té', g: 'm', n: 's', cat: 'bebidas', sub: 'té', defaultState: 'as_sold' }),
  H({ keys: keys('vinegar'), es: 'Vinagre', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'vinagre', defaultState: 'as_sold' }),
  H({ keys: keys('mayonnaise'), es: 'Mayonesa', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsa', defaultState: 'as_sold' }),
  H({ keys: keys('chocolate'), es: 'Chocolate', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'chocolate', defaultState: 'as_sold' }),
  H({ keys: keys('sugar'), es: 'Azúcar', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'azúcar', defaultState: 'as_sold' }),

  // ---------------- Salsas, aderezos y condimentos ----------------
  H({ keys: keys('ketchup'), es: 'Salsa de tomate', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold', syn: ['kétchup', 'catsup'] }),
  H({ keys: keys('mustard'), es: 'Mostaza', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold' }),
  H({ keys: keys('soy sauce'), es: 'Salsa de soya', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold', syn: ['salsa de soja'] }),
  H({ keys: keys('barbecue sauce'), es: 'Salsa barbacoa', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold', syn: ['salsa BBQ'] }),
  H({ keys: keys('hot sauce'), es: 'Salsa picante', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold' }),
  H({ keys: keys('salad dressing'), es: 'Aderezo para ensalada', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'aderezos', defaultState: 'as_sold' }),
  H({ keys: keys('ranch dressing'), es: 'Aderezo ranchero', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'aderezos', defaultState: 'as_sold' }),
  H({ keys: keys('italian dressing'), es: 'Aderezo italiano', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'aderezos', defaultState: 'as_sold' }),
  H({ keys: keys('tahini'), es: 'Tahini', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'cremas y pastas', defaultState: 'as_sold', syn: ['pasta de sésamo'] }),
  H({ keys: keys('hummus'), es: 'Hummus', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'cremas y pastas', defaultState: 'as_sold', syn: ['crema de garbanzos'] }),
  H({ keys: keys('pesto'), es: 'Pesto', g: 'm', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold' }),
  H({ keys: keys('tomato sauce'), es: 'Salsa de tomate para cocinar', g: 'f', n: 's', cat: 'salsas_condimentos', sub: 'salsas', defaultState: 'as_sold' }),

  // ---------------- Cereales de desayuno y productos deportivos ----------------
  H({ keys: keys('ready-to-eat cereal'), es: 'Cereal de desayuno', g: 'm', n: 's', cat: 'cereales_granos', sub: 'cereales de desayuno', defaultState: 'as_sold', syn: ['cereal'] }),
  H({ keys: keys('granola'), es: 'Granola', g: 'f', n: 's', cat: 'cereales_granos', sub: 'cereales de desayuno', defaultState: 'as_sold' }),
  H({ keys: keys('oatmeal'), es: 'Avena preparada', g: 'f', n: 's', cat: 'cereales_granos', sub: 'cereales de desayuno', defaultState: 'cooked' }),
  H({ keys: keys('protein powder'), es: 'Proteína en polvo', g: 'f', n: 's', cat: 'suplementos', sub: 'proteínas', defaultState: 'as_sold', syn: ['proteína whey', 'proteína de suero'] }),
  H({ keys: keys('protein bar'), es: 'Barra de proteína', g: 'f', n: 's', cat: 'suplementos', sub: 'barras', defaultState: 'as_sold', syn: ['barrita proteica'] }),
  H({ keys: keys('meal replacement powder'), es: 'Polvo sustitutivo de comida', g: 'm', n: 's', cat: 'suplementos', sub: 'sustitutivos de comida', defaultState: 'as_sold' }),

  // ---------------- Platos preparados y comidas rápidas ----------------
  H({ keys: keys('pizza'), es: 'Pizza', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'pizzas', defaultState: 'as_sold' }),
  H({ keys: keys('hamburger'), es: 'Hamburguesa', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida rápida', defaultState: 'as_sold', syn: ['burger'] }),
  H({ keys: keys('cheeseburger'), es: 'Hamburguesa con queso', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida rápida', defaultState: 'as_sold' }),
  H({ keys: keys('hot dog'), es: 'Perro caliente', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida rápida', defaultState: 'as_sold', syn: ['completo', 'panchito', 'hotdog'] }),
  H({ keys: keys('sandwich'), es: 'Sándwich', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'sándwiches', defaultState: 'as_sold', syn: ['emparedado', 'bocadillo'] }),
  H({ keys: keys('burrito'), es: 'Burrito', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida mexicana', defaultState: 'as_sold' }),
  H({ keys: keys('taco'), es: 'Taco', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida mexicana', defaultState: 'as_sold' }),
  H({ keys: keys('enchilada'), es: 'Enchilada', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida mexicana', defaultState: 'as_sold' }),
  H({ keys: keys('quesadilla'), es: 'Quesadilla', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida mexicana', defaultState: 'as_sold' }),
  H({ keys: keys('empanada'), es: 'Empanada', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'masas rellenas', defaultState: 'as_sold' }),
  H({ keys: keys('lasagna'), es: 'Lasaña', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'pastas preparadas', defaultState: 'as_sold' }),
  H({ keys: keys('macaroni and cheese'), es: 'Macarrones con queso', g: 'm', n: 'p', cat: 'comidas_preparadas', sub: 'pastas preparadas', defaultState: 'as_sold', syn: ['mac and cheese'] }),
  H({ keys: keys('soup'), es: 'Sopa', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'sopas', defaultState: 'as_sold' }),
  H({ keys: keys('chicken soup'), es: 'Sopa de pollo', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'sopas', defaultState: 'as_sold' }),
  H({ keys: keys('instant noodles'), es: 'Fideos instantáneos', g: 'm', n: 'p', cat: 'comidas_preparadas', sub: 'comidas instantáneas', defaultState: 'as_sold', syn: ['ramen instantáneo'] }),
  H({ keys: keys('frozen dinner'), es: 'Comida preparada congelada', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comidas preparadas', defaultState: 'frozen' }),
  H({ keys: keys('french fries'), es: 'Papas fritas', g: 'f', n: 'p', cat: 'comidas_preparadas', sub: 'acompañamientos', defaultState: 'cooked', syn: ['patatas fritas'] }),

  // ---------------- Dulces y postres tradicionales ----------------
  H({ keys: keys('dulce de leche'), es: 'Dulce de leche', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'dulces untables', defaultState: 'as_sold', syn: ['manjar', 'arequipe', 'cajeta', 'doce de leite'] }),
  H({ keys: keys('marshmallow'), es: 'Malvavisco', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'confitería', defaultState: 'as_sold', syn: ['malvaviscos', 'nube', 'bombón'] }),
  H({ keys: keys('gummy candy'), es: 'Gomitas', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'confitería', defaultState: 'as_sold', syn: ['gominolas'] }),
  H({ keys: keys('chewing gum'), es: 'Chicle', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'confitería', defaultState: 'as_sold', syn: ['goma de mascar'] }),
  H({ keys: keys('alfajor'), es: 'Alfajor', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'galletas y dulces', defaultState: 'as_sold' }),
  H({ keys: keys('churros'), es: 'Churros', g: 'm', n: 'p', cat: 'dulces_snacks', sub: 'bollería', defaultState: 'cooked' }),
  H({ keys: keys('flan'), es: 'Flan', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'postres', defaultState: 'as_sold' }),
  H({ keys: keys('cheesecake'), es: 'Tarta de queso', g: 'f', n: 's', cat: 'dulces_snacks', sub: 'pasteles', defaultState: 'as_sold', syn: ['pastel de queso'] }),
  H({ keys: keys('nougat'), es: 'Turrón', g: 'm', n: 's', cat: 'dulces_snacks', sub: 'confitería', defaultState: 'as_sold' }),
  H({ keys: keys('crackers'), es: 'Galletas saladas', g: 'f', n: 'p', cat: 'dulces_snacks', sub: 'snacks salados', defaultState: 'as_sold', syn: ['crackers'] }),

  // ---------------- Platos tradicionales de distintas regiones ----------------
  H({ keys: keys('sushi'), es: 'Sushi', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida japonesa', defaultState: 'as_sold' }),
  H({ keys: keys('paella'), es: 'Paella', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida española', defaultState: 'as_sold' }),
  H({ keys: keys('tamale'), es: 'Tamal', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida latinoamericana', defaultState: 'as_sold', syn: ['humita'] }),
  H({ keys: keys('arepa'), es: 'Arepa', g: 'f', n: 's', cat: 'comidas_preparadas', sub: 'comida latinoamericana', defaultState: 'as_sold' }),
  H({ keys: keys('couscous prepared'), es: 'Cuscús preparado', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'platos de cereal', defaultState: 'cooked', syn: ['cuscús'] }),
  H({ keys: keys('fried rice'), es: 'Arroz frito', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'platos de arroz', defaultState: 'cooked' }),
  H({ keys: keys('curry'), es: 'Curry preparado', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'platos preparados', defaultState: 'cooked' }),
  H({ keys: keys('falafel'), es: 'Falafel', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida de Oriente Medio', defaultState: 'cooked' }),
  H({ keys: keys('spring roll'), es: 'Rollito primavera', g: 'm', n: 's', cat: 'comidas_preparadas', sub: 'comida asiática', defaultState: 'cooked' }),
  H({ keys: keys('pierogi'), es: 'Pierogi', g: 'm', n: 'p', cat: 'comidas_preparadas', sub: 'comida europea', defaultState: 'cooked' }),



];

function fruit(k: string[], es: string, g: Gender, sub: string, syn: string[] = []): HeadDef[] {
  return [H({ keys: k, es, g, n: 's', cat: 'frutas', sub, syn })];
}
function veg(k: string[], es: string, g: Gender, sub: string, syn: string[] = [], n: Num = 's'): HeadDef[] {
  return [H({ keys: k, es, g, n, cat: 'verduras', sub, syn })];
}
function tuber(k: string[], es: string, g: Gender, sub: string, syn: string[] = []): HeadDef[] {
  return [H({ keys: k, es, g, n: 's', cat: 'tuberculos_raices', sub, syn })];
}

// ------------------------------------------------------------------
// Modificadores (segmentos posteriores al primero)
// ------------------------------------------------------------------
export type ModKind = 'state' | 'variety' | 'note' | 'part' | 'ignore' | 'flag';

export interface ModDef {
  kind: ModKind;
  /** Texto en español. Se flexiona en género/número si termina en -o. */
  es?: string;
  inv?: boolean;
  state?: StateCode;
  /** Adjetivo propio del estado cuando difiere del estándar (p. ej. «tostado»). */
  adj?: string;
  flags?: Array<'canned' | 'drained' | 'cooked' | 'boiled' | 'dry' | 'unsalted'>;
}

const S = (state: StateCode, adj?: string): ModDef => ({ kind: 'state', state, adj });
const V = (es: string, inv = false): ModDef => ({ kind: 'variety', es, inv });
const N = (es: string, flags?: ModDef['flags']): ModDef => ({ kind: 'note', es, flags });
const P = (es: string): ModDef => ({ kind: 'part', es });
const IGN: ModDef = { kind: 'ignore' };

export const MODS: Record<string, ModDef> = {
  // Estado
  'raw': S('raw'), 'uncooked': S('raw'), 'fresh': IGN, 'dry': { kind: 'flag', flags: ['dry'] }, 'dried': S('dried'),
  'dehydrated': S('dried'), 'cooked': { kind: 'flag', flags: ['cooked'] }, 'boiled': { kind: 'flag', flags: ['boiled'] },
  'steamed': S('steamed'), 'baked': S('baked'), 'roasted': S('roasted'), 'oven-roasted': S('roasted'),
  'fried': S('fried'), 'pan-fried': S('fried'), 'deep-fried': S('fried'), 'stir-fried': S('fried'),
  'broiled': S('grilled'), 'grilled': S('grilled'), 'frozen': S('frozen'), 'sprouted': S('sprouted_raw'),
  'fermented': S('fermented'), 'pickled': S('pickled'), 'smoked': S('smoked'),
  'braised': S('cooked'), 'stewed': S('cooked'), 'simmered': S('cooked'), 'microwaved': S('cooked'),
  'hard-boiled': S('boiled'), 'scrambled': S('fried'), 'poached': S('cooked'), 'heated': S('cooked'), 'unheated': S('as_sold'),
  'dry roasted': S('roasted', 'tostado'), 'oil roasted': S('roasted', 'tostado en aceite'),
  'toasted': S('baked', 'tostado'),
  'canned': { kind: 'flag', flags: ['canned'] }, 'drained': { kind: 'flag', flags: ['drained'] },
  'drained solids': { kind: 'flag', flags: ['drained'] }, 'solids and liquids': { kind: 'flag', flags: ['canned'] },
  'canned, drained solids': { kind: 'flag', flags: ['canned', 'drained'] },
  'canned in oil': N('en aceite', ['canned']), 'canned in water': N('en agua', ['canned']),
  'canned in oil, drained solids': N('en aceite', ['canned', 'drained']), 'canned in water, drained solids': N('en agua', ['canned', 'drained']),
  'drained solids with bone': N('con hueso', ['drained']), 'drained solids without bone': N('sin hueso', ['drained']),
  'packed in water': N('en agua', ['canned']), 'packed in oil': N('en aceite', ['canned']),
  'without added salt': N('sin sal agregada'), 'all classes': IGN,
  // Neutros (no cambian la identidad del alimento)
  'mature seeds': IGN, 'broilers or fryers': IGN, 'domestic': IGN, 'all types': IGN, 'all varieties': IGN,
  'all commercial varieties': IGN, 'year round average': IGN, 'includes skin': IGN, 'regular': IGN,
  'commercially prepared': N('comercial'), 'variety meats and by-products': IGN, 'fluid': IGN, 'composite of trimmed retail cuts': IGN,
  'salad or cooking': IGN, 'total edible': IGN, 'edible portion': IGN, 'mixed species': IGN, 'wild': V('silvestre'),
  // Partes / cortes
  'with skin': P('con piel'), 'without skin': P('sin piel'), 'skinless': P('sin piel'), 'skin only': P('solo piel'),
  'meat only': P('solo carne'), 'meat and skin': P('con piel'), 'bone-in': P('con hueso'), 'boneless': P('sin hueso'),
  'separable lean only': P('solo magro'), 'separable lean and fat': P('magro con grasa'), 'separable fat': P('solo grasa'),
  'lean only': P('solo magro'), 'lean and fat': P('magro con grasa'), 'with bone': P('con hueso'), 'without bone': P('sin hueso'),
  'flesh and skin': P('con piel'), 'flesh only': P('sin piel'), 'without peel': P('sin cáscara'), 'with peel': P('con cáscara'),
  'whole': V('entero'), 'whole grain': V('integral', true), 'sliced': P('en rebanadas'), 'chopped': P('picado'),
  'unpeeled': P('sin pelar'), 'peeled': P('pelado'), 'blanched': V('blanqueado'), 'unblanched': V('sin blanquear', true),
  // Calidad / grado (cambia la composición: se conserva en el nombre)
  'select': N('calidad select'), 'choice': N('calidad choice'), 'prime': N('calidad prime'), 'all grades': N('todos los grados'),
  'grass-fed': N('alimentado con pasto'),
  // Sal, azúcar, enriquecimiento
  'without salt': { kind: 'note', es: 'sin sal', inv: true, flags: ['unsalted'] }, 'no salt added': N('sin sal agregada'),
  'without salt added': N('sin sal agregada'), 'with salt': N('con sal'), 'salted': N('con sal'), 'unsalted': N('sin sal'),
  'with salt added': N('con sal agregada'), 'low sodium': N('bajo en sodio'), 'unsweetened': N('sin azúcar'),
  'sweetened': N('endulzado'), 'enriched': N('enriquecido'), 'unenriched': N('sin enriquecer'), 'unbleached': N('sin blanquear'),
  'bleached': N('blanqueado'), 'fortified': N('fortificado'), 'not fortified': N('sin fortificar'),
  'with added vitamin d': N('con vitamina D agregada'), 'without added vitamin a and vitamin d': N('sin vitaminas A y D agregadas'),
  'with added vitamin a and vitamin d': N('con vitaminas A y D agregadas'),
  // Variedades de uso común (adjetivos)
  'white': V('blanco'), 'brown': V('integral'), 'red': V('rojo'), 'green': V('verde'), 'yellow': V('amarillo'),
  'black': V('negro'), 'pink or red': V('rojo'), 'long-grain': V('de grano largo', true), 'medium-grain': V('de grano medio', true),
  'short-grain': V('de grano corto', true), 'parboiled': V('parbolizado'), 'glutinous': V('glutinoso'),
  'instant': V('instantáneo'), 'sweet': V('dulce'), 'tart': V('ácido'), 'plain': V('natural', true),
  'greek': V('griego'), 'low fat': V('bajo en grasa', true), 'lowfat': V('bajo en grasa', true), 'nonfat': V('sin grasa', true),
  'fat free': V('sin grasa', true), 'skim': V('descremado'), 'reduced fat': V('reducido en grasa', true), 'whole milk': V('de leche entera', true),
  'part skim': V('parcialmente descremado'), 'low moisture': V('de baja humedad', true),
  'all-purpose': V('todo uso', true), 'whole-wheat': V('integral', true), 'whole-grain': V('integral', true), 'rye': V('de centeno', true),
  'multigrain': V('multigrano', true), 'rolled': V('en hojuelas', true), 'old fashioned': V('tradicional', true), 'pearled': V('perlado'),
  'farmed': IGN, 'atlantic': IGN, 'pacific': IGN, 'light': IGN,
  'rainbow': IGN, 'english': V('inglés'), 'italian': V('italiano'),
  'fuji': V('Fuji', true), 'gala': V('Gala', true), 'granny smith': V('Granny Smith', true), 'golden delicious': V('Golden Delicious', true),
  'red delicious': V('Red Delicious', true), 'honeycrisp': V('Honeycrisp', true), 'basmati': V('basmati', true), 'jasmine': V('jazmín', true),
  'wild rice': V('salvaje', true),
  'beef': V('de vacuno', true), 'pork': V('de cerdo', true), 'chicken': V('de pollo', true), 'turkey': V('de pavo', true),
};

// Heads que usan "brown"/"white" etc. de otra forma se resuelven por contexto (ver classify.ts).

// Categorías de SR Legacy que corresponden a platos/productos preparados.
export const REJECT_SOURCE_CATEGORIES = new Set([
  'baby foods', 'fast foods', 'meals, entrees, and side dishes', 'restaurant foods',
  'soups, sauces, and gravies', 'snacks', 'sweets', 'american indian/alaska native foods',
  'breakfast cereals', 'beverages, alcoholic',
]);

// Patrones que delatan recetas / platos / productos compuestos.
export const DISH_PATTERNS: RegExp[] = [
  /\b(soup|stew|casserole|salad|sandwich|burger|hamburger|pizza|lasagna|burrito|taco|enchilada|quesadilla|nachos|sushi|stir-fry|pot pie|meatloaf|meatball|dumpling|noodle soup)\b/,
  /\b(cake|cookie|cookies|brownie|muffin|pancake|waffle|pie|pastry|donut|doughnut|candy|candies|dessert|pudding|ice cream|cracker|chips|pretzel)\b/,
  /\b(entree|dinner|meal|kit|combination|mixed dish|prepared dish|with sauce|in sauce|gravy|dressing)\b/,
  /\b(infant formula|baby food|babyfood|toddler)\b/,
  /\b(fast foods?|restaurant|school lunch|mcdonald|burger king|wendy|kfc|domino|pizza hut|taco bell|subway|starbucks)\b/,
];
