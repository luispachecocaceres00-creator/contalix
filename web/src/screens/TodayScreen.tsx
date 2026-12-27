import React, { useCallback, useEffect, useState } from 'react';
import {
  Dumbbell,
  Flame,
  Footprints,
  LogOut,
  Mic,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Utensils,
} from 'lucide-react';
import { MetabolismLogo } from '../components/MetabolismLogo';
import {
  BMR_UNCERTAINTY,
  type EnergyRange,
  type UserProfile,
  basalMetabolicRate,
  estimateFromSteps,
  parseSteps,
  totalDailyEnergyExpenditure,
} from '../domain/energy';
import { FoodRepository } from '../services/foodRepository';
import { StepsRepository } from '../services/stepsRepository';
import {
  CHAT_MAX_CHARS,
  type ChatTurn,
  sendChatMessage,
} from '../services/chatService';
import { activityTitle, formatKcal, formatRange } from '../ui/format';

interface TodayScreenProps {
  profile: UserProfile;
  refreshToken: number;
  onEditProfile: () => void;
  onSignOut: () => void;
  onOpenFoodEntries: () => void;
  onOpenFoodSearch: () => void;
  onOpenDeleteAccount: () => void;
  onToast: (message: string) => void;
}

const MICRO_REFERENCES: Array<{
  key: string;
  name: string;
  unit: string;
  target: string;
  decimals: number;
}> = [
  { key: 'fiber', name: 'Fibra', unit: 'g', target: '25 g', decimals: 1 },
  { key: 'iron', name: 'Hierro', unit: 'mg', target: '8 mg', decimals: 1 },
  { key: 'zinc', name: 'Zinc', unit: 'mg', target: '10 mg', decimals: 1 },
  { key: 'magnesium', name: 'Magnesio', unit: 'mg', target: '320 mg', decimals: 1 },
  { key: 'vitaminC', name: 'Vitamina C', unit: 'mg', target: '75 mg', decimals: 1 },
  { key: 'vitaminB12', name: 'Vitamina B12', unit: 'µg', target: '2,4 µg', decimals: 1 },
  { key: 'vitaminA', name: 'Vitamina A', unit: 'µg', target: '900 µg', decimals: 0 },
  { key: 'calcium', name: 'Calcio', unit: 'mg', target: '1.000 mg', decimals: 0 },
  { key: 'potassium', name: 'Potasio', unit: 'mg', target: '3.400 mg', decimals: 0 },
  { key: 'sodium', name: 'Sodio', unit: 'mg', target: '2.000 mg', decimals: 0 },
  { key: 'vitaminB9', name: 'Folato (B9)', unit: 'µg', target: '400 µg', decimals: 0 },
  { key: 'vitaminD', name: 'Vitamina D', unit: 'µg', target: '15 µg', decimals: 1 },
];

export const TodayScreen: React.FC<TodayScreenProps> = ({
  profile,
  refreshToken,
  onEditProfile,
  onSignOut,
  onOpenFoodEntries,
  onOpenFoodSearch,
  onOpenDeleteAccount,
  onToast,
}) => {
  const [totals, setTotals] = useState<Record<string, number> | null>(null);
  const [micros, setMicros] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState('');
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [steps, setSteps] = useState<number | null>(null);
  const [editingSteps, setEditingSteps] = useState(false);
  const [stepsInput, setStepsInput] = useState('');

  const loadSteps = useCallback(async () => {
    try {
      setSteps(await StepsRepository.getToday());
    } catch {
      // Si falla, la tarjeta muestra "—"; el resto de la pantalla sigue.
    }
  }, []);

  useEffect(() => {
    loadSteps();
  }, [loadSteps]);

  const startEditSteps = () => {
    setStepsInput(steps === null ? '' : String(steps));
    setEditingSteps(true);
  };

  const saveSteps = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const n = parseSteps(stepsInput);
      await StepsRepository.setToday(n);
      setSteps(n);
      setEditingSteps(false);
      onToast('Pasos guardados.');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'No se pudieron guardar los pasos.',
      );
    }
  };

  const stepsEstimate = steps === null ? null : estimateFromSteps(steps, profile);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [t, m] = await Promise.all([
        FoodRepository.getTodayTotals(),
        FoodRepository.getTodayMicronutrients(),
      ]);
      setTotals(t);
      setMicros(m);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshToken]);

  const tdee = totalDailyEnergyExpenditure(profile);
  const bmr = basalMetabolicRate(profile);
  const bmrRange: EnergyRange = {
    low: bmr * (1 - BMR_UNCERTAINTY),
    high: bmr * (1 + BMR_UNCERTAINTY),
  };

  const formatGrams = (value: number) => value.toFixed(1);

  const formatSigned = (value: number) => {
    const rounded = Math.round(value);
    if (rounded < 0) return `−${Math.abs(rounded)}`;
    if (rounded > 0) return `+${rounded}`;
    return '0';
  };

  const formatEnergyRange = (range: EnergyRange, signed = false) => {
    const low = signed
      ? formatSigned(range.low)
      : Math.round(range.low).toString();
    const high = signed
      ? formatSigned(range.high)
      : Math.round(range.high).toString();
    return `${low} a ${high}`;
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    if (!text || chatBusy) return;
    if (text.length > CHAT_MAX_CHARS) {
      onToast(`El mensaje es demasiado largo (máximo ${CHAT_MAX_CHARS} caracteres).`);
      return;
    }
    const history = chat;
    setChat([...history, { role: 'user', content: text }]);
    setMessage('');
    setChatBusy(true);
    try {
      const reply = await sendChatMessage(text, history);
      setChat((c) => [...c, { role: 'assistant', content: reply }]);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'El asistente no pudo responder.',
      );
    } finally {
      setChatBusy(false);
    }
  };

  const handleVoiceMessage = () => {
    onToast('El dictado por voz se conectará en la siguiente etapa.');
  };

  const calories = totals?.calories ?? 0;
  const entriesCount = Math.trunc(totals?.entries_count ?? 0);
  const caloriesCoverage = totals?.calories_coverage ?? 1;
  const hasEntries = entriesCount > 0;
  const caloriesComplete = hasEntries && caloriesCoverage >= 0.999;

  const intakeRange: EnergyRange = {
    low: calories * 0.9,
    high: calories * 1.1,
  };

  const balanceRange: EnergyRange = {
    low: intakeRange.low - tdee.high,
    high: intakeRange.high - tdee.low,
  };

  const isDeficit = caloriesComplete && balanceRange.high < 0;
  const isSurplus = caloriesComplete && balanceRange.low > 0;

  const balanceTitle = !hasEntries
    ? 'Sin registros'
    : !caloriesComplete
      ? 'Balance incompleto'
      : isDeficit
        ? 'Déficit estimado'
        : isSurplus
          ? 'Superávit estimado'
          : 'Balance estimado';

  const macroCoverage = (key: string) => {
    const count = Math.trunc(totals?.entries_count ?? 0);
    if (count === 0) return 'Sin registros';
    const ratio = totals?.[`${key}_coverage`] ?? 0;
    return `${Math.round(ratio * count)}/${count} alimentos`;
  };

  const microEntriesCount = Math.trunc(micros?.entries_count ?? 0);

  const microConsumed = (key: string, unit: string, decimals = 1): string | null => {
    if (
      loading ||
      loadError ||
      !micros ||
      !(key in micros) ||
      (micros[`${key}_coverage`] ?? 0) === 0
    ) {
      return null;
    }
    return `${micros[key].toFixed(decimals)} ${unit}`;
  };

  const microCoverage = (key: string) => {
    if (microEntriesCount === 0) return 'Sin registros';
    const ratio = micros?.[`${key}_coverage`] ?? 0;
    return `${Math.round(ratio * microEntriesCount)}/${microEntriesCount} alimentos`;
  };

  return (
    <div className="min-h-screen bg-[#FCFCFC] text-[#263B42]">
      <header className="sticky top-0 z-20 border-b border-[#EDF2F2] bg-[#FCFCFC]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <MetabolismLogo size={36} />
            <span className="text-[22px] font-bold tracking-tight text-[#263B42]">
              Nutremio
            </span>
          </div>

          <nav className="hidden sm:flex items-center gap-5 text-sm font-medium text-[#263B42]">
            <button
              type="button"
              onClick={onOpenFoodEntries}
              className="flex items-center gap-1.5 hover:text-[#20A99B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Utensils size={16} />
              <span>Historial</span>
            </button>
            <button
              type="button"
              onClick={onEditProfile}
              className="flex items-center gap-1.5 hover:text-[#20A99B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pencil size={16} />
              <span>Mis datos</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center gap-1.5 hover:text-[#20A99B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut size={16} />
              <span>Salir</span>
            </button>
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenFoodEntries}
              title="Historial de alimentos"
              aria-label="Historial de alimentos"
              className="sm:hidden rounded-lg p-2 text-[#263B42] hover:bg-[#EEF4F4] cursor-pointer"
            >
              <Utensils size={19} />
            </button>
            <button
              type="button"
              onClick={onEditProfile}
              title="Editar mis datos"
              aria-label="Editar mis datos"
              className="sm:hidden rounded-lg p-2 text-[#263B42] hover:bg-[#EEF4F4] cursor-pointer"
            >
              <Pencil size={19} />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="sm:hidden rounded-lg p-2 text-[#263B42] hover:bg-[#EEF4F4] cursor-pointer"
            >
              <LogOut size={19} />
            </button>

            <button
              type="button"
              onClick={onOpenFoodSearch}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#83D5CF] px-4 py-2 text-xs sm:text-sm font-bold text-[#263B42] transition-colors hover:bg-[#72C8C2] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={17} />
              <span>Añadir alimento</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 pt-5 pb-16">
        <h1 className="text-2xl font-bold text-[#263B42]">Tu resumen diario</h1>
        <p className="mt-1 text-[13px] text-[#879397]">
          Tu nutrición y actividad de hoy
        </p>

        {/* Indicadores principales */}
        <section className="mt-6">
          {loading ? (
            <div className="py-10 flex justify-center">
              <div
                className="h-8 w-8 animate-spin rounded-full border-4 border-[#83D5CF] border-t-transparent"
                aria-label="Cargando datos energéticos"
              />
            </div>
          ) : loadError ? (
            <p className="py-6 text-center text-sm text-red-600">
              No se pudieron cargar los datos energéticos.
            </p>
          ) : (
            <div className="flex flex-col items-center">
              <div className="grid grid-cols-2 gap-4 sm:gap-10 w-full max-w-lg justify-items-center">
                <div className="flex flex-col items-center">
                  <div className="flex h-[148px] w-[148px] sm:h-[164px] sm:w-[164px] items-center justify-center rounded-full border-[7px] border-[#83D5CF] bg-[#F0FAF9] px-3 text-center">
                    <span className="text-lg sm:text-[19px] font-bold text-[#263B42] tabular-nums">
                      {formatEnergyRange(intakeRange)}
                    </span>
                  </div>
                  <span className="mt-2.5 text-center text-xs font-semibold text-[#263B42]">
                    {caloriesComplete
                      ? 'Calorías ingeridas'
                      : 'Calorías conocidas'}
                  </span>
                  <span className="mt-0.5 text-[10px] text-[#879397]">
                    kcal
                  </span>
                </div>

                <div className="flex flex-col items-center">
                  <div className="flex h-[148px] w-[148px] sm:h-[164px] sm:w-[164px] items-center justify-center rounded-full border-[7px] border-[#F2C9D5] bg-[#FFF6F8] px-3 text-center">
                    <span className="text-lg sm:text-[19px] font-bold text-[#263B42] tabular-nums">
                      {caloriesComplete
                        ? formatEnergyRange(balanceRange, true)
                        : '—'}
                    </span>
                  </div>
                  <span className="mt-2.5 text-center text-xs font-semibold text-[#263B42]">
                    {balanceTitle}
                  </span>
                  <span className="mt-0.5 text-[10px] text-[#879397]">
                    kcal
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-xs">
                <Flame size={15} className="text-[#879397]" />
                <span className="text-[#879397]">Gasto total estimado:</span>
                <span className="font-bold text-[#263B42] tabular-nums">
                  {formatRange(tdee)} kcal
                </span>
              </div>

              {!caloriesComplete && (
                <p className="mt-2 text-center text-[11px] text-[#879397]">
                  Calorías disponibles en{' '}
                  {Math.round(caloriesCoverage * entriesCount)} de {entriesCount}{' '}
                  alimentos. El balance no se puede calcular con precisión.
                </p>
              )}

              <p className="mt-1.5 text-center text-[11px] text-[#9EB0B5]">
                Estimaciones con márgenes de incertidumbre.
              </p>
            </div>
          )}
        </section>

        {/* Macronutrientes */}
        <section className="mt-8">
          <h2 className="text-[19px] font-bold text-[#263B42]">
            Macronutrientes
          </h2>
          <p className="mt-0.5 text-xs text-[#879397]">Tu consumo de hoy</p>

          <div className="mt-4 grid grid-cols-3 gap-3 sm:gap-6 max-w-xl mx-auto justify-items-center">
            <MacroCircle
              value={
                loading || loadError ? '—' : formatGrams(totals?.protein ?? 0)
              }
              label="Proteínas"
              coverage={loading || loadError ? '—' : macroCoverage('protein')}
              borderColor="#83D5CF"
              bgColor="rgba(131, 213, 207, 0.13)"
            />
            <MacroCircle
              value={
                loading || loadError
                  ? '—'
                  : formatGrams(totals?.carbohydrates ?? 0)
              }
              label="Carbohidratos"
              coverage={
                loading || loadError ? '—' : macroCoverage('carbohydrates')
              }
              borderColor="#F2C9D5"
              bgColor="rgba(242, 201, 213, 0.13)"
            />
            <MacroCircle
              value={loading || loadError ? '—' : formatGrams(totals?.fat ?? 0)}
              label="Grasas"
              coverage={loading || loadError ? '—' : macroCoverage('fat')}
              borderColor="#D9E2E3"
              bgColor="rgba(217, 226, 227, 0.18)"
            />
          </div>
        </section>

        {/* Micronutrientes */}
        <section className="mt-8">
          <h2 className="text-[19px] font-bold text-[#263B42]">
            Micronutrientes
          </h2>
          <p className="mt-0.5 text-xs text-[#879397]">
            Consumo de hoy frente a referencias orientativas
          </p>

          <div className="mt-3.5 rounded-[19px] border border-[#F5E5EA] bg-[#FFF7F9] p-4 sm:p-5">
            <div className="divide-y divide-[#F1E5E8]">
              {MICRO_REFERENCES.map((row) => {
                const consumedVal = microConsumed(
                  row.key,
                  row.unit,
                  row.decimals,
                );
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="text-[13px] font-semibold text-[#263B42]">
                      {row.name}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right min-w-[90px]">
                        <div
                          className={`text-xs tabular-nums ${
                            consumedVal === null
                              ? 'text-[#879397]'
                              : 'font-semibold text-[#263B42]'
                          }`}
                        >
                          {consumedVal ?? 'Sin datos'}
                        </div>
                        <div className="text-[10px] text-[#879397] tabular-nums">
                          {microCoverage(row.key)}
                        </div>
                      </div>
                      <span className="w-16 text-right text-xs font-semibold text-[#263B42] tabular-nums">
                        {row.target}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-[#879397]">
              Se suman los micronutrientes disponibles en los alimentos que
              registras hoy. La columna derecha muestra referencias orientativas
              para adultos.
            </p>
          </div>
        </section>

        {/* Actividad diaria */}
        <section className="mt-7">
          <h2 className="text-[19px] font-bold text-[#263B42]">
            Actividad diaria
          </h2>
          <p className="mt-0.5 text-xs text-[#879397]">Datos de actividad</p>

          <div className="mt-3.5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={startEditSteps}
              className="flex items-center gap-2.5 rounded-2xl bg-[#EAF7F6] p-3.5 text-left"
              aria-label="Registrar pasos de hoy"
            >
              <Footprints size={22} className="text-[#879397] shrink-0" />
              <div>
                <div className="text-[11px] text-[#879397]">Pasos</div>
                <div className="mt-0.5 text-[15px] font-bold text-[#263B42] tabular-nums">
                  {steps === null ? '—' : formatKcal(steps)}
                </div>
              </div>
            </button>
            <div className="flex items-center gap-2.5 rounded-2xl bg-[#FFF2F5] p-3.5">
              <Dumbbell size={22} className="text-[#879397] shrink-0" />
              <div>
                <div className="text-[11px] text-[#879397]">Ejercicio</div>
                <div className="mt-0.5 text-[15px] font-bold text-[#263B42] tabular-nums">
                  —
                </div>
              </div>
            </div>
          </div>

          {editingSteps && (
            <form
              onSubmit={saveSteps}
              className="mt-3 flex items-center gap-2 rounded-2xl border border-[#EDF2F2] bg-white p-3"
            >
              <input
                type="text"
                inputMode="numeric"
                autoFocus
                value={stepsInput}
                onChange={(e) => setStepsInput(e.target.value)}
                placeholder="Pasos de hoy, por ejemplo 8500"
                aria-label="Pasos de hoy"
                className="min-w-0 flex-1 rounded-xl border border-[#DDEFEF] px-3 py-2 text-sm text-[#263B42] outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#83D5CF] px-4 py-2 text-sm font-semibold text-[#263B42]"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={() => setEditingSteps(false)}
                className="px-2 py-2 text-sm text-[#879397]"
              >
                Cancelar
              </button>
            </form>
          )}
          {stepsEstimate && (
            <p className="mt-2 text-[11px] leading-relaxed text-[#879397]">
              ≈ {stepsEstimate.distanceKm.toFixed(1).replace('.', ',')} km y{' '}
              {formatRange(stepsEstimate.kcal)} kcal caminando (estimación
              orientativa; no se suma a tu gasto diario).
            </p>
          )}
          {steps === null && !editingSteps && (
            <p className="mt-2 text-[11px] text-[#879397]">
              Toca “Pasos” para anotar los de hoy.
            </p>
          )}

          <div className="mt-5 flex items-center justify-between gap-3 rounded-[15px] border border-[#EDF2F2] bg-white px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Flame size={20} className="text-[#879397] shrink-0" />
              <span className="text-xs text-[#879397]">
                Metabolismo basal estimado
              </span>
            </div>
            <span className="text-xs font-semibold text-[#263B42] tabular-nums whitespace-nowrap">
              {formatRange(bmrRange)} kcal
            </span>
          </div>
        </section>

        {/* Asistente nutricional */}
        <section className="mt-7 rounded-[20px] border border-[#DDEFEF] bg-[#F1FAF9] p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#83D5CF] text-[#263B42] shrink-0">
              <Sparkles size={18} />
            </div>
            <h2 className="text-[15px] font-bold text-[#263B42]">
              Tu asistente nutricional
            </h2>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-[#879397]">
            Pregúntame por las calorías, nutrientes o diferencias entre
            alimentos. Respondo con los datos del catálogo de Nutremio.
          </p>

          {chat.length > 0 && (
            <div
              className="mt-3 max-h-72 space-y-2 overflow-y-auto"
              aria-live="polite"
            >
              {chat.map((t, i) => (
                <div
                  key={i}
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${
                    t.role === 'user'
                      ? 'ml-auto bg-[#83D5CF] text-[#263B42]'
                      : 'bg-white text-[#263B42] border border-[#DDE8E7]'
                  }`}
                >
                  {t.content}
                </div>
              ))}
              {chatBusy && (
                <div className="text-xs text-[#879397]">Escribiendo…</div>
              )}
            </div>
          )}

          <form
            onSubmit={handleSendMessage}
            className="mt-3 flex items-center gap-1 rounded-2xl border border-[#DDE8E7] bg-white px-2 py-1.5"
          >
            <button
              type="button"
              onClick={handleVoiceMessage}
              title="Dictar mensaje"
              aria-label="Dictar mensaje"
              className="rounded-xl p-2 text-[#263B42] hover:bg-[#F1FAF9] cursor-pointer"
            >
              <Mic size={18} />
            </button>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escribe aquí..."
              maxLength={CHAT_MAX_CHARS}
              disabled={chatBusy}
              className="flex-1 bg-transparent px-2 py-1.5 text-[13px] text-[#263B42] placeholder:text-[#879397] focus:outline-none"
            />
            <button
              type="submit"
              title="Enviar mensaje"
              aria-label="Enviar mensaje"
              className="rounded-xl p-2 text-[#20A99B] hover:bg-[#F1FAF9] cursor-pointer"
            >
              <Send size={18} />
            </button>
          </form>

          <p className="mt-2 text-[11px] text-[#879397]">
            Orientativo, no reemplaza a un profesional de la salud. El dictado
            por voz llegará más adelante.
          </p>
        </section>

        <footer className="mt-6 space-y-3">
          <p className="text-[11px] leading-relaxed text-[#7E9096]">
            El gasto energético se estima mediante Mifflin-St Jeor y tu nivel de
            actividad habitual ({activityTitle(profile.activity).toLowerCase()}
            ). Son estimaciones, no mediciones.
          </p>
          <div>
            <button
              type="button"
              onClick={onOpenDeleteAccount}
              className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
            >
              Eliminar mi cuenta
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
};

interface MacroCircleProps {
  value: string;
  label: string;
  coverage: string;
  borderColor: string;
  bgColor: string;
}

const MacroCircle: React.FC<MacroCircleProps> = ({
  value,
  label,
  coverage,
  borderColor,
  bgColor,
}) => (
  <div className="flex flex-col items-center w-full max-w-[116px]">
    <div
      className="flex h-[96px] w-[96px] sm:h-[104px] sm:w-[104px] flex-col items-center justify-center rounded-full border-[5px]"
      style={{ borderColor, backgroundColor: bgColor }}
    >
      <span className="text-lg sm:text-xl font-bold text-[#263B42] tabular-nums">
        {value}
      </span>
      <span className="text-[10px] text-[#879397]">gramos</span>
    </div>
    <span className="mt-2 text-center text-xs font-semibold text-[#263B42]">
      {label}
    </span>
    <span className="mt-0.5 text-center text-[10px] text-[#879397] tabular-nums">
      {coverage}
    </span>
  </div>
);
