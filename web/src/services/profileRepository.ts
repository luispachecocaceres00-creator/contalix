import type { ActivityLevel, Sex, UserProfile } from '../domain/energy';
import { AuthService } from './authService';
import { getSupabaseClient } from './supabaseClient';

export class ProfileRepository {
  static async load(): Promise<UserProfile | null> {
    const user = await AuthService.getCurrentUser();
    if (!user) return null;

    const client = getSupabaseClient();
    if (!client) {
      try {
        const raw = localStorage.getItem(`nutremio_profile_${user.id}`);
        if (!raw) return null;
        return JSON.parse(raw) as UserProfile;
      } catch {
        return null;
      }
    }

    const { data, error } = await client
      .from('profiles')
      .select()
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      age: Number(data.age),
      sex: data.sex as Sex,
      weightKg: Number(data.weight_kg),
      heightCm: Number(data.height_cm),
      activity: data.activity as ActivityLevel,
    };
  }

  static async save(p: UserProfile): Promise<void> {
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Sin sesión');

    const client = getSupabaseClient();
    if (!client) {
      localStorage.setItem(`nutremio_profile_${user.id}`, JSON.stringify(p));
      return;
    }

    const { error } = await client.from('profiles').upsert({
      user_id: user.id,
      age: p.age,
      sex: p.sex,
      weight_kg: p.weightKg,
      height_cm: p.heightCm,
      activity: p.activity,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
}
