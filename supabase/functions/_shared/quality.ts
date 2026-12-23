// Controles de calidad nutricional. Un alimento solo se aprueba si los datos
// son físicamente coherentes; si no, queda `pending_review` con el motivo.

export interface QualityInput {
  calories?: number;
  macros: Record<string, number>;
  micronutrients: Record<string, number>;
}

export interface QualityResult {
  ok: boolean;
  /** Problemas que impiden aprobar automáticamente. */
  issues: string[];
  /** Problemas que invalidan el registro (valores imposibles). */
  fatal: string[];
}

/** Energía estimada con factores Atwater generales (kcal/100 g). */
export function atwaterEstimate(m: Record<string, number>, alcohol = 0): number | undefined {
  if (m.protein === undefined || m.carbohydrates === undefined || m.fat === undefined) return undefined;
  // "Carbohidratos por diferencia" incluye fibra. No corresponde valorarla
  // a 4 kcal/g: usamos 2 kcal/g para fibra y 4 para carbohidrato disponible.
  const fiber = Math.min(m.carbohydrates, Math.max(0, m.fiber ?? 0));
  const availableCarbs = Math.max(0, m.carbohydrates - fiber);
  return 4 * m.protein + 4 * availableCarbs + 2 * fiber + 9 * m.fat + 7 * alcohol;
}

export function checkQuality(q: QualityInput): QualityResult {
  const issues: string[] = [];
  const fatal: string[] = [];
  const m = q.macros;

  // Valores imposibles (por 100 g).
  if (q.calories !== undefined && (q.calories < 0 || q.calories > 1000)) fatal.push('kcal_fuera_de_rango');
  for (const k of ['protein', 'fat', 'carbohydrates', 'fiber', 'sugars', 'saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat']) {
    if (m[k] !== undefined && (m[k] < 0 || m[k] > 100)) fatal.push(`${k}_fuera_de_rango`);
  }
  if (fatal.length) return { ok: false, issues, fatal };

  // Datos mínimos para poder usar el alimento en un diario.
  if (q.calories === undefined) issues.push('falta_energia');
  for (const k of ['protein', 'carbohydrates', 'fat']) {
    if (m[k] === undefined) issues.push(`falta_${k}`);
  }

  // Los macros no pueden superar ~100 g por 100 g de alimento.
  if (m.protein !== undefined && m.carbohydrates !== undefined && m.fat !== undefined &&
      m.protein + m.carbohydrates + m.fat > 105) issues.push('macros_suman_mas_de_100g');

  if (m.fat !== undefined) {
    const parts = (m.saturated_fat ?? 0) + (m.monounsaturated_fat ?? 0) + (m.polyunsaturated_fat ?? 0);
    if (parts > m.fat * 1.1 + 0.5) issues.push('grasas_parciales_exceden_total');
  }
  if (m.sugars !== undefined && m.carbohydrates !== undefined && m.sugars > m.carbohydrates + 1) {
    issues.push('azucares_exceden_carbohidratos');
  }

  // Coherencia energética (Atwater). Tolerante: fibra, polioles y alcohol alteran.
  if (q.calories !== undefined) {
    const est = atwaterEstimate(m, q.micronutrients.alcohol ?? 0);
    // En polvos leudantes y sales minerales, gran parte de los carbohidratos
    // por diferencia corresponde a cenizas/minerales, no a energía utilizable.
    const mineralMg = ['sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'phosphorus']
      .reduce((sum, key) => sum + (q.micronutrients[key] ?? 0), 0);
    const mineralDense = mineralMg >= 10000;
    if (!mineralDense && est !== undefined &&
        Math.abs(q.calories - est) > Math.max(30, 0.4 * est)) {
      issues.push('energia_incoherente_con_macros');
    }
  }
  return { ok: issues.length === 0, issues, fatal };
}
