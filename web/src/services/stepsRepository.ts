import { MAX_DAILY_STEPS } from '../domain/energy';
import { AuthService } from './authService';
import { getSupabaseClient } from './supabaseClient';

/** Fecha local de hoy como AAAA-MM-DD (el día del usuario, no el de UTC). */
export function localDayKey(d: Date = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export class StepsRepository {
  /** Pasos registrados hoy, o null si todavía no hay ninguno. */
  static async getToday(): Promise<number | null> {
    const user = await AuthService.getCurrentUser();
    if (!user) return null;
    const day = localDayKey();

    const client = getSupabaseClient();
    if (!client) {
      const raw = localStorage.getItem(`nutremio_steps_${user.id}_${day}`);
      return raw === null ? null : Number(raw);
    }

    const { data, error } = await client
      .from('daily_steps')
      .select('steps')
      .eq('user_id', user.id)
      .eq('day', day)
      .maybeSingle();
    if (error) throw error;
    return data ? Number(data.steps) : null;
  }

  static async setToday(steps: number): Promise<void> {
    if (!Number.isInteger(steps) || steps < 0 || steps > MAX_DAILY_STEPS) {
      throw new Error('Cantidad de pasos fuera de rango.');
    }
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Sin sesión');
    const day = localDayKey();

    const client = getSupabaseClient();
    if (!client) {
      localStorage.setItem(`nutremio_steps_${user.id}_${day}`, String(steps));
      return;
    }

    const { error } = await client.from('daily_steps').upsert({
      user_id: user.id,
      day,
      steps,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
}
