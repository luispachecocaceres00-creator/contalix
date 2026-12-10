export interface FoodCategoryDef {
  id: string;
  label: string;
  description: string;
  order: number;
}

/**
 * Taxonomía canónica de Nutremio (25 categorías obligatorias).
 * Los IDs son slugs estables en español para consultas SQL, Flutter y Web.
 */
export const FOOD_CATEGORIES: readonly FoodCategoryDef[] = [
  { id: 'lacteos', label: 'Lácteos y yogures', description: 'Leches, yogures, kéfir y derivados lácteos', order: 1 },
  { id: 'quesos', label: 'Quesos', description: 'Frescos, maduros, curados, blandos y duros', order: 2 },
  { id: 'panes', label: 'Panes', description: 'Blanco, integral, centeno, molde, pita, hallulla, marraqueta', order: 3 },
  { id: 'harinas_panaderia', label: 'Harinas y panadería', description: 'Harinas, masas y productos de panadería', order: 4 },
  { id: 'cereales_granos', label: 'Arroces, avenas y granos', description: 'Arroces, avenas, cereales y pseudocereales', order: 5 },
  { id: 'pastas', label: 'Pastas', description: 'Espaguetis, macarrones, fideos e integrales', order: 6 },
  { id: 'carnes', label: 'Carnes', description: 'Vacuno, cerdo, cordero y otras carnes rojas', order: 7 },
  { id: 'aves', label: 'Pollo y aves', description: 'Pollo, pavo y otras aves', order: 8 },
  { id: 'embutidos', label: 'Embutidos y fiambres', description: 'Jamón, salame, chorizo, longaniza, vienesas', order: 9 },
  { id: 'pescados_mariscos', label: 'Pescados y mariscos', description: 'Pescados frescos, en conserva y mariscos', order: 10 },
  { id: 'huevos', label: 'Huevos y derivados', description: 'Huevos enteros, claras, yemas y ovoproductos', order: 11 },
  { id: 'legumbres', label: 'Legumbres', description: 'Lentejas, garbanzos, porotos, arvejas, soya, habas', order: 12 },
  { id: 'frutas', label: 'Frutas', description: 'Frutas frescas, deshidratadas y variedades', order: 13 },
  { id: 'verduras', label: 'Verduras y hortalizas', description: 'Hortalizas, hojas verdes, raíces y tubérculos', order: 14 },
  { id: 'frutos_secos_semillas', label: 'Frutos secos y semillas', description: 'Almendras, nueces, maní, chía, lino y semillas', order: 15 },
  { id: 'aceites_grasas', label: 'Aceites y grasas', description: 'Aceites vegetales, mantequilla, margarina y grasas', order: 16 },
  { id: 'jugos', label: 'Jugos', description: 'Jugos naturales, envasados y concentrados', order: 17 },
  { id: 'refrescos', label: 'Refrescos y gaseosas', description: 'Bebidas gaseosas y refrescos con azúcar', order: 18 },
  { id: 'bebidas_sin_azucar', label: 'Bebidas Zero y sin azúcar', description: 'Bebidas Zero, Light y sin azúcar añadida', order: 19 },
  { id: 'cafe_te_vegetales', label: 'Café, té y bebidas vegetales', description: 'Café, té, infusiones y bebidas de soya, almendra o avena', order: 20 },
  { id: 'dulces_snacks', label: 'Dulces, galletas y snacks', description: 'Chocolates, galletas, confitería y snacks', order: 21 },
  { id: 'comidas_preparadas', label: 'Comidas preparadas', description: 'Platos preparados y comidas habituales', order: 22 },
  { id: 'salsas_condimentos', label: 'Salsas y condimentos', description: 'Salsas, especias, hierbas y aderezos', order: 23 },
  { id: 'congelados_conservas', label: 'Congelados y conservas', description: 'Productos congelados y conservas generales', order: 24 },
  { id: 'suplementos', label: 'Suplementos', description: 'Proteínas en polvo y suplementos alimentarios fiables', order: 25 },
] as const;

export const VALID_CATEGORY_IDS = new Set<string>(FOOD_CATEGORIES.map((c) => c.id));

export interface ClassificationResult {
  category: string;
  subcategory: string;
  foodType: 'generic' | 'ingredient' | 'branded' | 'prepared_food';
  isRecipe: boolean;
  discardReason?: string;
}

const NON_FOOD_RE = /\b(dog food|cat food|pet food|bird seed|alimento para perros|alimento para gatos|comida para mascotas|tobacco|cigarette|cosmetic|shampoo|soap|detergent|cleaning)\b/i;

const RECIPE_RE = /\b(recipe|receta|home recipe|homemade from scratch|prepared from recipe|cookbook|preparation instructions)\b/i;

const ZERO_LIGHT_RE = /\b(zero|diet|light|sugar[\s-]*free|sin azucar|no sugar|0%|cero azucar|zero sugar|stevia|aspartame|sucralose|max|sin calorias)\b/i;

export function normalizeAscii(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyFoodItem(params: {
  description: string;
  rawCategory?: string | null;
  categoriesTags?: string[];
  isBranded: boolean;
  dataType?: string;
}): ClassificationResult {
  const desc = normalizeAscii(params.description);
  const rawCat = normalizeAscii(params.rawCategory ?? '');
  const tags = normalizeAscii((params.categoriesTags ?? []).join(' '));
  const combined = `${desc} ${rawCat} ${tags}`.trim();

  if (!desc || desc.length < 2) {
    return {
      category: 'comidas_preparadas',
      subcategory: 'general',
      foodType: params.isBranded ? 'branded' : 'generic',
      isRecipe: false,
      discardReason: 'empty_description',
    };
  }

  if (NON_FOOD_RE.test(combined)) {
    return {
      category: 'comidas_preparadas',
      subcategory: 'no_alimentario',
      foodType: params.isBranded ? 'branded' : 'generic',
      isRecipe: false,
      discardReason: 'non_food_item',
    };
  }

  if (RECIPE_RE.test(desc)) {
    return {
      category: 'comidas_preparadas',
      subcategory: 'receta',
      foodType: 'prepared_food',
      isRecipe: true,
    };
  }

  const defaultFoodType: ClassificationResult['foodType'] = params.isBranded
    ? 'branded'
    : 'generic';

  // 19. Bebidas Zero, Light y sin azúcar (prioridad antes de refrescos)
  if (
    (/\b(soda|cola|soft drink|carbonated|gaseosa|refresco|bebida|energizing|energy drink|isotonic|tonic|lemonade|iced tea|te helado|beverage|drink)\b/.test(combined) ||
      /\b(en:sodas|en:diet-sodas|en:artificially-sweetened-beverages)\b/.test(tags)) &&
    ZERO_LIGHT_RE.test(combined) &&
    !/\b(milk|leche|yogurt|yogur)\b/.test(desc)
  ) {
    return {
      category: 'bebidas_sin_azucar',
      subcategory: 'bebida_sin_azucar',
      foodType: defaultFoodType,
      isRecipe: false,
    };
  }

  // 25. Suplementos alimentarios
  if (
    /\b(whey protein|proteina whey|whey en polvo|casein protein|protein powder|proteina en polvo|isolate|creatine|creatina|bcaa|amino acid|aminoacido|multivitamin|dietary supplement|suplemento|meal replacement|collagen|colageno|spirulina|protein bar|barra proteica)\b/.test(
      combined,
    ) ||
    /\b(en:dietary-supplements|en:protein-powders|en:protein-supplements|protein-supplements|nutritional-supplements)\b/.test(tags)
  ) {
    return {
      category: 'suplementos',
      subcategory: desc.includes('protein') || desc.includes('proteina') ? 'proteina' : 'suplemento_nutricional',
      foodType: defaultFoodType,
      isRecipe: false,
    };
  }

  // 22. Comidas preparadas compuestas (antes de ingredientes como queso/carne/pan para no clasificar una pizza como queso)
  if (
    /\b(pizza|hamburger|burger|hamburguesa|cheeseburger|sandwich|burrito|taco|quesadilla|empanada|casserole|stew|guiso|cazuela|paella|risotto|soup|sopa|crema de|pot pie|tv dinner|entree|ready meal|plato preparado)\b/.test(
      desc,
    )
  ) {
    return {
      category: 'comidas_preparadas',
      subcategory: 'plato_preparado',
      foodType: params.isBranded ? 'branded' : 'prepared_food',
      isRecipe: false,
    };
  }

  // 2. Quesos (antes de lácteos generales)
  if (
    /\b(cheese|queso|quesillo|cheddar|mozzarella|parmesan|parmesano|feta|gouda|brie|camembert|ricotta|cottage cheese|roquefort|manchego|provolone|emmental|gruyere|chanco|gauda|mascarpone|cream cheese|queso crema|queso fresco)\b/.test(
      combined,
    ) ||
    /\b(en:cheeses|quesos)\b/.test(tags)
  ) {
    let sub = 'queso';
    if (/\b(fresco|quesillo|ricotta|cottage|crema|mascarpone|cream cheese|mozzarella)\b/.test(combined)) {
      sub = 'queso_fresco_blando';
    } else if (/\b(parmesan|parmesano|manchego|aged|curado|maduro|cheddar|gruyere)\b/.test(combined)) {
      sub = 'queso_maduro_curado';
    }
    return { category: 'quesos', subcategory: sub, foodType: defaultFoodType, isRecipe: false };
  }

  // 20. Café, té, infusiones y bebidas vegetales (antes de lácteos para capturar leche de almendra/soya/avena)
  if (
    /\b(almond milk|soy milk|oat milk|coconut milk beverage|rice milk|bebida vegetal|leche de almendra|leche de soya|leche de soja|leche de avena|bebida de almendra|bebida de avena|bebida de soja|plant milk|coffee|espresso|cappuccino|latte|cafe|tea|te verde|te negro|matcha|yerba mate|mate|chamomile|manzanilla|infusion|herbal tea)\b/.test(
      combined,
    ) ||
    /\b(en:plant-milks|en:coffees|en:teas|en:herbal-teas)\b/.test(tags)
  ) {
    const isPlantMilk = /\b(milk|bebida|soy|soya|soja|almond|almendra|oat|avena|rice|arroz)\b/.test(combined);
    return {
      category: 'cafe_te_vegetales',
      subcategory: isPlantMilk ? 'bebida_vegetal' : desc.includes('tea') || desc.includes('te ') || desc.includes('mate') ? 'te_infusion' : 'cafe',
      foodType: defaultFoodType,
      isRecipe: false,
    };
  }

  // 11. Huevos y derivados (antes de lácteos para no confundir la categoría USDA "Dairy and Egg Products")
  if (
    /\b(egg|eggs|huevo|huevos|egg white|clara de huevo|egg yolk|yema|omelet|omelette|tortilla de huevo|quail egg|en:eggs)\b/.test(
      `${desc} ${tags}`,
    )
  ) {
    return { category: 'huevos', subcategory: 'huevo', foodType: defaultFoodType, isRecipe: false };
  }

  // 1. Leches, yogures y productos lácteos
  if (
    /\b(milk|leche|yogurt|yoghurt|yogur|kefir|buttermilk|suero de leche|whey|cream|crema|nata|condensed milk|evaporated milk|dulce de leche|dairy|lacteo|skyr)\b/.test(
      combined,
    ) ||
    /\b(dairy and egg products|milk|yogurt|en:dairies|en:milks|en:yogurts)\b/.test(combined)
  ) {
    let sub = 'lacteo';
    if (/\b(yogurt|yoghurt|yogur|kefir|skyr)\b/.test(combined)) sub = 'yogur';
    else if (/\b(milk|leche)\b/.test(combined)) sub = 'leche';
    return { category: 'lacteos', subcategory: sub, foodType: defaultFoodType, isRecipe: false };
  }

  // 3. Panes
  if (
    (/\b(bread|pan|baguette|hallulla|marraqueta|pita|ciabatta|sourdough|masa madre|bagel|brioche|pan integral|pan de molde|pan blanco|pan centeno|rye bread|whole wheat bread|toast|tostada|tortilla de trigo|arepa)\b/.test(
      combined,
    ) ||
      /\b(en:breads)\b/.test(tags)) &&
    !/\b(breading|breadcrumbs|pan rallado|gingerbread|banana bread|sweet bread|pan dulce|panettone)\b/.test(combined)
  ) {
    return { category: 'panes', subcategory: 'pan', foodType: defaultFoodType, isRecipe: false };
  }

  // 4. Harinas, masas y productos de panadería
  if (
    /\b(flour|harina|dough|masa|yeast|levadura|pastry|croissant|muffin|donut|doughnut|cake|pastel|torta|pie crust|empanada|focaccia|bakery|panaderia|bolleria|magdalena|galleta salada|cracker|breadcrumbs|pan rallado|cornmeal|maicena|cornstarch|starch|almidon)\b/.test(
      combined,
    ) ||
    /\b(baked products|cereal grains and pasta.*flour|en:flours|en:pastries)\b/.test(combined)
  ) {
    return {
      category: 'harinas_panaderia',
      subcategory: desc.includes('flour') || desc.includes('harina') ? 'harina' : 'panaderia_masas',
      foodType: desc.includes('flour') || desc.includes('harina') ? (params.isBranded ? 'branded' : 'ingredient') : defaultFoodType,
      isRecipe: false,
    };
  }

  // 6. Pastas (evaluar descripción y tags específicos, evitando falso positivo con la categoría USDA "Cereal Grains and Pasta")
  if (
    /\b(pasta|spaghetti|espagueti|macaroni|macarrones|fideo|noodle|noodles|penne|fusilli|ravioli|lasagna|lasana|gnocchi|noqui|tallarines|fetuccini|fettuccine|vermicelli|ramen|udon|couscous|cuscus)\b/.test(
      `${desc} ${tags}`,
    )
  ) {
    return { category: 'pastas', subcategory: 'pasta', foodType: defaultFoodType, isRecipe: false };
  }

  // 5. Arroces, avenas, cereales y granos
  if (
    /\b(rice|arroz|oat|oats|oatmeal|avena|quinoa|quinua|wheat|trigo|barley|cebada|rye|centeno|corn|maiz|choclo|millet|mijo|buckwheat|trigo sarraceno|amaranth|amaranto|sorghum|sorgo|cereal|granola|muesli|corn flakes|polenta|semolina|semola|bulgur)\b/.test(
      combined,
    ) ||
    /\b(breakfast cereals|cereal grains|en:cereals|en:rices|en:oats)\b/.test(combined)
  ) {
    let sub = 'cereal_grano';
    if (/\b(rice|arroz)\b/.test(combined)) sub = 'arroz';
    else if (/\b(oat|avena)\b/.test(combined)) sub = 'avena';
    else if (/\b(quinoa|quinua)\b/.test(combined)) sub = 'quinua';
    return { category: 'cereales_granos', subcategory: sub, foodType: defaultFoodType, isRecipe: false };
  }

  // 9. Embutidos (antes de carnes y aves)
  if (
    /\b(ham|jamon|salami|salame|chorizo|longaniza|sausage|salchicha|vienesa|frankfurter|hot dog|bacon|tocino|panceta|mortadella|mortadela|prosciutto|pepperoni|bologna|pastrami|pate|morcilla|cecina|fiambre|cold cuts)\b/.test(
      combined,
    ) ||
    /\b(sausages and luncheon meats|en:processed-meats|en:cured-meats|en:hams|en:sausages)\b/.test(combined)
  ) {
    return { category: 'embutidos', subcategory: 'embutido', foodType: defaultFoodType, isRecipe: false };
  }

  // 10. Pescados y mariscos
  if (
    /\b(fish|pescado|salmon|tuna|atun|trout|trucha|cod|bacalao|sardine|sardina|mackerel|caballa|hake|merluza|tilapia|halibut|anchovy|anchoa|herring|arenque|seafood|marisco|shrimp|prawn|camaron|gamba|langostino|crab|cangrejo|jaiba|lobster|langosta|clam|almeja|mussel|mejillon|chorito|oyster|ostra|squid|calamar|octopus|pulpo|scallop|vieira)\b/.test(
      combined,
    ) ||
    /\b(finfish and shellfish|en:seafood|en:fishes|en:canned-tunas)\b/.test(combined)
  ) {
    return {
      category: 'pescados_mariscos',
      subcategory: /\b(shrimp|camaron|crab|clam|mussel|squid|octopus|marisco|shellfish)\b/.test(combined)
        ? 'marisco'
        : 'pescado',
      foodType: defaultFoodType,
      isRecipe: false,
    };
  }

  // 8. Pollo, pavo y otras aves
  if (
    /\b(chicken|pollo|turkey|pavo|duck|pato|goose|ganso|quail|codorniz|poultry|ave|pechuga|muslo|trutro|alita|wing|thigh|breast|drumstick)\b/.test(
      combined,
    ) ||
    /\b(poultry products|en:poultry|en:chickens|en:turkeys)\b/.test(combined)
  ) {
    return {
      category: 'aves',
      subcategory: desc.includes('turkey') || desc.includes('pavo') ? 'pavo' : 'pollo',
      foodType: defaultFoodType,
      isRecipe: false,
    };
  }

  // 7. Carnes de vacuno, cerdo, cordero y otras
  if (
    /\b(beef|vacuno|res|ternera|veal|steak|bife|lomo|filete|ground beef|carne molida|carne picada|pork|cerdo|chancho|chuleta|costilla|lamb|cordero|mutton|goat|cabra|venison|ciervo|rabbit|conejo|bison|liver|higado|kidney|rinon|meat|carne)\b/.test(
      combined,
    ) ||
    /\b(beef products|pork products|lamb, veal, and game|en:meats|en:beef|en:pork)\b/.test(combined)
  ) {
    let sub = 'carne';
    if (/\b(beef|vacuno|res|ternera|veal)\b/.test(combined)) sub = 'vacuno';
    else if (/\b(pork|cerdo|chancho)\b/.test(combined)) sub = 'cerdo';
    else if (/\b(lamb|cordero)\b/.test(combined)) sub = 'cordero';
    return { category: 'carnes', subcategory: sub, foodType: defaultFoodType, isRecipe: false };
  }

  // 12. Legumbres
  if (
    /\b(lentil|lenteja|chickpea|garbanzo|bean|beans|poroto|frijol|alubia|judia|habichuela|kidney bean|black bean|pinto bean|mung bean|adzuki|soybean|soya|soja|edamame|tofu|tempeh|broad bean|fava|haba|lupin|lupino|altramuz|pea|peas|arveja|guisante|chicharo|split pea|hummus|legume|legumbre)\b/.test(
      combined,
    ) ||
    /\b(legumes and legume products|en:legumes|en:lentils|en:chickpeas|en:beans)\b/.test(combined)
  ) {
    let sub = 'legumbre';
    if (/\b(lentil|lenteja)\b/.test(combined)) sub = 'lentejas';
    else if (/\b(chickpea|garbanzo)\b/.test(combined)) sub = 'garbanzos';
    else if (/\b(soy|soya|soja|edamame|tofu|tempeh)\b/.test(combined)) sub = 'soya';
    else if (/\b(pea|peas|arveja|guisante)\b/.test(combined)) sub = 'arvejas';
    else if (/\b(bean|poroto|frijol|alubia|judia)\b/.test(combined)) sub = 'porotos';
    return { category: 'legumbres', subcategory: sub, foodType: defaultFoodType, isRecipe: false };
  }

  // 15. Frutos secos y semillas
  if (
    /\b(almond|almendra|walnut|nuez|peanut|mani|cacahuete|cashew|anacardo|castana de caju|pistachio|pistacho|hazelnut|avellana|pecan|macadamia|brazil nut|pine nut|pinon|chestnut|castana|chia|flax|linaza|lino|sunflower seed|semilla de girasol|maravilla|pumpkin seed|pepita|sesame|sesamo|ajonjoli|hemp seed|poppy seed|nut butter|mantequilla de mani|crema de almendra|tahini)\b/.test(
      combined,
    ) ||
    /\b(nut and seed products|en:nuts|en:seeds)\b/.test(combined)
  ) {
    return { category: 'frutos_secos_semillas', subcategory: 'frutos_secos_y_semillas', foodType: defaultFoodType, isRecipe: false };
  }

  // 16. Aceites, mantequillas y grasas
  if (
    /\b(olive oil|aceite de oliva|sunflower oil|canola oil|vegetable oil|coconut oil|aceite de coco|avocado oil|corn oil|soybean oil|sesame oil|oil|aceite|butter|mantequilla|manteca|margarine|margarina|lard|ghee|shortening|tallow)\b/.test(
      combined,
    ) ||
    /\b(fats and oils|en:fats|en:vegetable-oils|en:butters)\b/.test(combined)
  ) {
    return {
      category: 'aceites_grasas',
      subcategory: desc.includes('oil') || desc.includes('aceite') ? 'aceite' : 'mantequilla_grasa',
      foodType: params.isBranded ? 'branded' : 'ingredient',
      isRecipe: false,
    };
  }

  // 17. Jugos naturales, envasados y concentrados
  if (
    /\b(juice|jugo|zumo|nectar|smoothie|concentrate|concentrado|orange juice|apple juice|lemon juice|lime juice|cranberry juice)\b/.test(
      combined,
    ) ||
    /\b(en:fruit-juices|en:juices-and-nectars)\b/.test(tags)
  ) {
    return { category: 'jugos', subcategory: 'jugo', foodType: defaultFoodType, isRecipe: false };
  }

  // 18. Refrescos y bebidas gaseosas (regulares)
  if (
    /\b(soda|cola|soft drink|carbonated beverage|gaseosa|refresco|sprite|fanta|pepsi|coca-cola|ginger ale|root beer|energy drink|bebida energetica|isotonic|gatorade)\b/.test(
      combined,
    ) ||
    /\b(en:sodas|en:carbonated-drinks|en:sweetened-beverages)\b/.test(tags)
  ) {
    return { category: 'refrescos', subcategory: 'gaseosa', foodType: defaultFoodType, isRecipe: false };
  }

  // 23. Salsas, condimentos, especias y aderezos
  if (
    /\b(sauce|salsa|ketchup|catsup|mayonnaise|mayonesa|mustard|mostaza|vinegar|vinagre|soy sauce|salsa de soya|dressing|aderezo|vinaigrette|vinagreta|pesto|salsa de tomate|tomato paste|concentrado de tomate|spice|especia|oregano|basil|albahaca|garlic powder|cumin|comino|paprika|pimenton|cinnamon|canela|pepper|pimienta|turmeric|curcuma|curry|salt|sal|bouillon|caldo|seasoning|condimento|merkén|merken|aji)\b/.test(
      combined,
    ) ||
    /\b(spices and herbs|soups, sauces, and gravies|en:sauces|en:condiments|en:spices)\b/.test(combined)
  ) {
    return { category: 'salsas_condimentos', subcategory: 'salsa_o_condimento', foodType: params.isBranded ? 'branded' : 'ingredient', isRecipe: false };
  }

  // 21. Chocolates, dulces, galletas y snacks
  if (
    /\b(chocolate|cocoa|cacao|candy|caramelo|dulce|sweet|cookie|galleta|biscuit|wafer|oblea|brownie|ice cream|helado|honey|miel|jam|mermelada|syrup|jarabe|sugar|azucar|chips|papas fritas|popcorn|palomitas|pretzel|snack|barra de cereal|granola bar|alfajor|chicle|gummy|gomita)\b/.test(
      combined,
    ) ||
    /\b(sweets|snacks|en:chocolates|en:biscuits-and-cakes|en:snacks|en:confectioneries)\b/.test(combined)
  ) {
    return { category: 'dulces_snacks', subcategory: 'dulce_o_snack', foodType: defaultFoodType, isRecipe: false };
  }

  // 24. Productos congelados y conservas (cuando no cayeron en carnes/pescados/legumbres específicos)
  if (
    /\b(frozen meal|frozen dinner|frozen vegetables?|canned vegetables?|congelado|congelados|canned|en conserva|enlatado|pickles|encurtido|olives|aceitunas)\b/.test(
      combined,
    ) ||
    /\b(en:frozen-foods|en:canned-foods)\b/.test(tags)
  ) {
    return { category: 'congelados_conservas', subcategory: 'congelado_o_conserva', foodType: defaultFoodType, isRecipe: false };
  }

  // 13. Frutas
  if (
    /\b(apple|manzana|banana|platano|orange|naranja|mandarin|mandarina|lemon|limon|lime|lima|grape|uva|strawberry|frutilla|fresa|blueberry|arandano|raspberry|frambuesa|blackberry|mora|watermelon|sandia|melon|pineapple|pina|mango|papaya|peach|durazno|melocoton|plum|ciruela|pear|pera|cherry|cereza|kiwi|avocado|palta|aguacate|fig|higo|pomegranate|granada|coconut|coco|raisin|pasa|date|datil|fruit|fruta|berries|berrie)\b/.test(
      combined,
    ) ||
    /\b(fruits and fruit juices|en:fruits)\b/.test(combined)
  ) {
    return { category: 'frutas', subcategory: 'fruta', foodType: defaultFoodType, isRecipe: false };
  }

  // 14. Verduras y hortalizas
  if (
    /\b(tomato|tomate|potato|papa|patata|sweet potato|camote|batata|onion|cebolla|garlic|ajo|carrot|zanahoria|lettuce|lechuga|spinach|espinaca|broccoli|brocoli|cauliflower|coliflor|cabbage|repollo|col|zucchini|zapallo italiano|calabacin|pumpkin|zapallo|calabaza|cucumber|pepino|pepper|pimiento|morron|eggplant|berenjena|celery|apio|asparagus|esparrago|beet|betarraga|remolacha|radish|rabano|mushroom|champinon|hongo|seta|artichoke|alcachofa|corn|choclo|chard|acelga|kale|arugula|rucula|leek|puerro|vegetable|verdura|hortaliza)\b/.test(
      combined,
    ) ||
    /\b(vegetables and vegetable products|en:vegetables)\b/.test(combined)
  ) {
    return { category: 'verduras', subcategory: 'verdura', foodType: defaultFoodType, isRecipe: false };
  }

  // 22. Comidas preparadas y platos habituales (fallback para platos mixtos, pizzas, sopas, sándwiches)
  return {
    category: 'comidas_preparadas',
    subcategory: 'plato_preparado',
    foodType: params.isBranded ? 'branded' : 'prepared_food',
    isRecipe: false,
  };
}
