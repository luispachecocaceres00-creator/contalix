import React, { useState } from 'react';
import { MetabolismLogo } from '../components/MetabolismLogo';
import {
  ACTIVITY_LEVELS,
  type ActivityLevel,
  type Sex,
  type UserProfile,
  validateUserProfile,
} from '../domain/energy';
import { activityDescription, activityTitle } from '../ui/format';

interface OnboardingScreenProps {
  initial?: UserProfile | null;
  onSubmit: (profile: UserProfile) => Promise<string | null>;
  onCancel?: () => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  initial,
  onSubmit,
  onCancel,
}) => {
  const [sex, setSex] = useState<Sex>(initial?.sex ?? 'male');
  const [age, setAge] = useState(initial?.age ? String(initial.age) : '');
  const [weight, setWeight] = useState(
    initial?.weightKg ? String(initial.weightKg) : '',
  );
  const [height, setHeight] = useState(
    initial?.heightCm ? String(initial.heightCm) : '',
  );
  const [activity, setActivity] = useState<ActivityLevel>(
    initial?.activity ?? 'sedentary',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parseNum = (s: string): number =>
    Number.parseFloat(s.trim().replace(',', '.'));

  const validateRange = (
    raw: string,
    min: number,
    max: number,
    label: string,
  ): string | null => {
    const n = parseNum(raw);
    if (!Number.isFinite(n)) return 'Ingresa un número';
    if (n < min || n > max) return `${label} debe estar entre ${min} y ${max}`;
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ageErr = validateRange(age, 18, 100, 'La edad');
    if (ageErr) return setError(ageErr);
    const weightErr = validateRange(weight, 30, 300, 'El peso');
    if (weightErr) return setError(weightErr);
    const heightErr = validateRange(height, 120, 230, 'La altura');
    if (heightErr) return setError(heightErr);

    let profile: UserProfile;
    try {
      profile = validateUserProfile({
        age: Math.round(parseNum(age)),
        sex,
        weightKg: parseNum(weight),
        heightCm: parseNum(height),
        activity,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Datos inválidos');
      return;
    }

    setBusy(true);
    setError(null);
    const submitError = await onSubmit(profile);
    setBusy(false);
    if (submitError) {
      setError(submitError);
    }
  };

  return (
    <main className="min-h-screen bg-[#FCFCFC] px-6 py-8">
      <div className="mx-auto max-w-lg">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <MetabolismLogo size={34} />
            <h1 className="text-xl font-bold text-[#263B42]">Tus datos</h1>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-sm font-medium text-[#879397] hover:text-[#263B42] cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>

        <p className="text-sm text-[#263B42] leading-relaxed mb-5">
          Nutremio usa estos datos para estimar tu gasto de energía. Son
          estimaciones aproximadas, no un diagnóstico médico.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div
            role="group"
            aria-label="Sexo"
            className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF4F4] p-1"
          >
            <button
              type="button"
              onClick={() => setSex('male')}
              className={`rounded-lg py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                sex === 'male'
                  ? 'bg-white text-[#263B42] shadow-xs'
                  : 'text-[#879397] hover:text-[#263B42]'
              }`}
            >
              Hombre
            </button>
            <button
              type="button"
              onClick={() => setSex('female')}
              className={`rounded-lg py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                sex === 'female'
                  ? 'bg-white text-[#263B42] shadow-xs'
                  : 'text-[#879397] hover:text-[#263B42]'
              }`}
            >
              Mujer
            </button>
          </div>

          <div>
            <label
              htmlFor="age-input"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Edad (años)
            </label>
            <input
              id="age-input"
              type="number"
              inputMode="numeric"
              min={18}
              max={100}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] tabular-nums focus:border-[#20A99B] focus:outline-none"
              placeholder="Ej. 30"
            />
          </div>

          <div>
            <label
              htmlFor="weight-input"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Peso (kg)
            </label>
            <input
              id="weight-input"
              type="text"
              inputMode="decimal"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] tabular-nums focus:border-[#20A99B] focus:outline-none"
              placeholder="Ej. 72.5"
            />
          </div>

          <div>
            <label
              htmlFor="height-input"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Altura (cm)
            </label>
            <input
              id="height-input"
              type="text"
              inputMode="decimal"
              value={height}
              onChange={(e) => setHeight(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] tabular-nums focus:border-[#20A99B] focus:outline-none"
              placeholder="Ej. 175"
            />
          </div>

          <div>
            <label
              htmlFor="activity-select"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Actividad habitual
            </label>
            <select
              id="activity-select"
              value={activity}
              onChange={(e) => setActivity(e.target.value as ActivityLevel)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
            >
              {ACTIVITY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {activityTitle(level)} · {activityDescription(level)}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <p className="text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#2E7D5B] py-3 text-sm font-semibold text-white hover:bg-[#24664A] disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Guardando...' : 'Continuar'}
          </button>
        </form>
      </div>
    </main>
  );
};
