export type Sex = 'male' | 'female';

export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'high';

export const ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  'sedentary',
  'light',
  'moderate',
  'high',
] as const;

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
};

export interface EnergyRange {
  low: number;
  high: number;
}

export interface UserProfile {
  age: number;
  sex: Sex;
  weightKg: number;
  heightCm: number;
  activity: ActivityLevel;
}

export function validateUserProfile(p: UserProfile): UserProfile {
  if (!Number.isFinite(p.age) || p.age < 18 || p.age > 100) {
    throw new Error('Edad fuera del rango soportado (18–100).');
  }
  if (!Number.isFinite(p.weightKg) || p.weightKg < 30 || p.weightKg > 300) {
    throw new Error('Peso fuera de rango (30–300 kg).');
  }
  if (!Number.isFinite(p.heightCm) || p.heightCm < 120 || p.heightCm > 230) {
    throw new Error('Altura fuera de rango (120–230 cm).');
  }
  return p;
}

/** Mifflin-St Jeor. Resultado puntual, sin incertidumbre. */
export function basalMetabolicRate(p: UserProfile): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return p.sex === 'male' ? base + 5 : base - 161;
}

/** Margen asumido para el metabolismo basal (±10 %). */
export const BMR_UNCERTAINTY = 0.1;

/** Margen asumido para el factor de actividad habitual. */
export const ACTIVITY_FACTOR_MARGIN = 0.1;

/**
 * Gasto energético total estimado a partir del nivel de actividad habitual.
 * Cuando existan pasos y ejercicio registrados, estos reemplazarán el factor
 * (no se suman) para evitar contar dos veces la misma actividad.
 */
export function totalDailyEnergyExpenditure(p: UserProfile): EnergyRange {
  const factor = ACTIVITY_FACTORS[p.activity];
  const central = basalMetabolicRate(p) * factor;
  // Errores independientes: se combinan en cuadratura, no se suman.
  const activityUncertainty = ACTIVITY_FACTOR_MARGIN / factor;
  const margin = Math.sqrt(
    BMR_UNCERTAINTY * BMR_UNCERTAINTY +
      activityUncertainty * activityUncertainty,
  );
  return {
    low: central * (1 - margin),
    high: central * (1 + margin),
  };
}
