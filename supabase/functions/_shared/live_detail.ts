// Detalle en vivo (USDA/OFF) con el MISMO clasificador y nombres que el importador.
// Compatibilidad: se conserva la forma de respuesta de `detalle-alimento`; se añaden
// `verified` y `catalogStatus` para que el cliente no trate un resultado en vivo no
// aprobado como una entrada verificada del catálogo.
import { classifyUsda } from './classify.ts';
import { canonicalFoodCategory } from './mapper.ts';
import { mapOffProduct, type OffProduct } from './off.ts';
import { assessNutritionQuality, extractOffNutrition, extractUsdaNutrition } from './nutrients.ts';

export type CatalogStatus = 'approved' | 'pending_review' | 'rejected';

function datasetOf(dataType: string): 'foundation' | 'sr_legacy' | 'fndds' | 'branded' {
  const t = dataType.toLowerCase();
  if (t.includes('foundation')) return 'foundation';
  if (t.includes('legacy')) return 'sr_legacy';
  if (t.includes('fndds') || t.includes('survey')) return 'fndds';
  return 'branded';
}

function nutritionBlock(n: ReturnType<typeof extractUsdaNutrition>) {
  return {
    calories: n.calories, protein: n.protein, carbohydrates: n.carbohydrates, fat: n.fat,
    saturatedFat: n.saturatedFat, monounsaturatedFat: n.monounsaturatedFat,
    polyunsaturatedFat: n.polyunsaturatedFat, fiber: n.fiber, sugars: n.sugars,
    cholesterol: n.cholesterol, salt: n.salt, ...n.micronutrients,
  };
}

export function buildLiveUsdaDetail(detail: Record<string, unknown>, fdcId: number): Record<string, unknown> {
  const rawName = String(detail.description ?? '');
  const dataType = String(detail.dataType ?? 'USDA FoodData Central');
  const brand = detail.brandOwner ? String(detail.brandOwner) : detail.brandName ? String(detail.brandName) : null;
  const dataset = datasetOf(dataType);
  const isBranded = dataset === 'branded' || Boolean(brand);
  const fc = detail.foodCategory as Record<string, unknown> | string | undefined;
  const sourceCategory = typeof fc === 'string' ? fc : (fc?.description as string | undefined);

  // El clasificador del importador está hecho para alimentos genéricos (SR Legacy/Foundation/FNDDS).
  // Los «Branded» no se clasifican con él: se muestran con su nombre original y sin verificar.
  const cls = isBranded ? null : classifyUsda({ description: rawName, sourceCategory });
  const status: CatalogStatus = cls ? cls.status : 'pending_review';
  const approved = status === 'approved';

  const nutrition = extractUsdaNutrition(Array.isArray(detail.foodNutrients) ? detail.foodNutrients : []);
  const quality = assessNutritionQuality(nutrition, dataset);

  return {
    id: `usda-${fdcId}`,
    fdcId,
    dataset,
    displayName: approved && cls ? cls.nameEs : rawName,
    originalName: rawName,
    translationStatus: approved ? 'auto_rules' : 'unverified',
    verified: approved,
    catalogStatus: status,
    completenessScore: quality.completenessScore,
    completenessLevel: quality.completenessLevel,
    qualityScore: quality.qualityScore,
    category: cls ? canonicalFoodCategory(cls.category, cls.subcategory) : 'otros',
    subcategory: cls?.subcategory ?? 'sin_clasificar',
    variety: cls?.variety ?? '',
    preparationState: cls?.preparationState ?? 'as_sold',
    preparationLabel: cls?.preparationLabel ?? '',
    brandName: brand,
    isBranded,
    synonyms: approved && cls ? cls.synonyms : [],
    regionalNames: approved && cls ? cls.regionalNames : [],
    source: `USDA FoodData Central (${dataType})`,
    sourceId: String(fdcId),
    sourceDescription: rawName,
    referenceUnit: 'g',
    referenceAmount: 100,
    portions: [],
    nutrition: nutritionBlock(nutrition),
  };
}

export function buildLiveOffDetail(product: Record<string, unknown>, barcode: string): Record<string, unknown> | null {
  const out = mapOffProduct({ ...(product as OffProduct), code: barcode });
  const rawName = String(
    product.product_name_es ?? product.product_name ?? product.generic_name_es ?? product.generic_name ?? '',
  ).trim();
  if (out.kind === 'rejected') {
    if (!rawName) return null;
    return {
      id: `off-${barcode}`, fdcId: null, barcode, dataset: 'openfoodfacts',
      displayName: rawName, originalName: rawName, translationStatus: 'unverified',
      verified: false, catalogStatus: 'rejected',
      completenessScore: 0, completenessLevel: 'basic', qualityScore: 0,
      category: 'otros', subcategory: 'sin_clasificar', variety: '',
      preparationState: 'prepared', preparationLabel: 'Preparado',
      brandName: null, isBranded: false, source: 'Open Food Facts', sourceId: barcode,
      sourceDescription: rawName, referenceUnit: 'g', referenceAmount: 100, portions: [],
      nutrition: {},
    };
  }
  const r = out.row;
  const quality = assessNutritionQuality(
    extractOffNutrition((product.nutriments as Record<string, unknown>) ?? {}), 'openfoodfacts');
  const approved = out.status === 'approved';
  const m = (r.micronutrients ?? {}) as Record<string, unknown>;
  return {
    id: r.id, fdcId: null, barcode, dataset: 'openfoodfacts',
    displayName: r.name_es, originalName: r.original_name,
    translationStatus: approved ? 'auto_rules' : 'unverified',
    verified: approved, catalogStatus: out.status,
    completenessScore: quality.completenessScore, completenessLevel: quality.completenessLevel,
    qualityScore: quality.qualityScore,
    category: r.category, subcategory: r.subcategory, variety: r.variety,
    preparationState: r.preparation_state, preparationLabel: r.preparation_label,
    brandName: r.brand_name, isBranded: r.is_branded,
    source: 'Open Food Facts', sourceId: barcode, sourceDescription: r.source_description,
    referenceUnit: r.reference_unit, referenceAmount: r.reference_amount, portions: r.portions,
    nutrition: {
      calories: r.calories, protein: r.protein, carbohydrates: r.carbohydrates, fat: r.fat,
      saturatedFat: r.saturated_fat, monounsaturatedFat: r.monounsaturated_fat,
      polyunsaturatedFat: r.polyunsaturated_fat, fiber: r.fiber, sugars: r.sugars,
      cholesterol: m.cholesterol ?? null, salt: m.salt ?? null, ...m,
    },
  };
}

/**
 * Un FDC ID puede aparecer en varias filas del catálogo: las semillas curadas lo usan como
 * referencia «proxy» (p. ej. varias legumbres comparten 172420). Solo se devuelve una fila si la
 * correspondencia es inequívoca; si no, null → se consulta USDA en vivo en vez de devolver una
 * fila arbitraria que podría ser otro alimento.
 */
export function pickCatalogRowForFdc(rows: Array<Record<string, unknown>>, fdcId: number): Record<string, unknown> | null {
  if (rows.length === 0) return null;
  if (rows.length === 1) return rows[0];
  const exact = rows.filter((r) =>
    String(r.source_dataset ?? '').startsWith('usda_') && String(r.source_id ?? '') === String(fdcId));
  return exact.length === 1 ? exact[0] : null;
}
