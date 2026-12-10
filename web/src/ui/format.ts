import type { ActivityLevel, EnergyRange } from '../domain/energy';

/** 2060 -> "2.060" */
export function formatKcal(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatRange(r: EnergyRange): string {
  return `${formatKcal(r.low)}–${formatKcal(r.high)}`;
}

export function activityTitle(a: ActivityLevel): string {
  switch (a) {
    case 'sedentary':
      return 'Sedentario';
    case 'light':
      return 'Ligero';
    case 'moderate':
      return 'Moderado';
    case 'high':
      return 'Alto';
  }
}

export function activityDescription(a: ActivityLevel): string {
  switch (a) {
    case 'sedentary':
      return 'Trabajo sentado, casi sin ejercicio';
    case 'light':
      return 'Ejercicio 1 a 3 días por semana';
    case 'moderate':
      return 'Ejercicio 3 a 5 días por semana';
    case 'high':
      return 'Ejercicio 6 a 7 días o trabajo físico';
  }
}
