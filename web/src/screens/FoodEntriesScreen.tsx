import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Plus, Trash2, Utensils } from 'lucide-react';
import {
  type FoodEntryRecord,
  FoodRepository,
} from '../services/foodRepository';

interface FoodEntriesScreenProps {
  refreshToken: number;
  onBack: () => void;
  onOpenFoodSearch: () => void;
  onEntriesChanged: () => void;
  onToast: (message: string) => void;
}

export const FoodEntriesScreen: React.FC<FoodEntriesScreenProps> = ({
  refreshToken,
  onBack,
  onOpenFoodSearch,
  onEntriesChanged,
  onToast,
}) => {
  const [entries, setEntries] = useState<FoodEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<FoodEntryRecord | null>(
    null,
  );

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const list = await FoodRepository.getTodayEntries();
      setEntries(list);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEntries();
  }, [loadEntries, refreshToken]);

  const num = (v: unknown): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const parsed = Number.parseFloat(String(v ?? ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);

    try {
      await FoodRepository.deleteFoodEntry(target.id);
      await loadEntries();
      onEntriesChanged();
      onToast('Alimento eliminado');
    } catch (err) {
      onToast(
        `No se pudo eliminar: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const totalCalories = entries.reduce((sum, e) => sum + num(e.calories), 0);
  const totalProtein = entries.reduce((sum, e) => sum + num(e.protein), 0);
  const totalCarbs = entries.reduce((sum, e) => sum + num(e.carbohydrates), 0);
  const totalFat = entries.reduce((sum, e) => sum + num(e.fat), 0);

  return (
    <div className="min-h-screen bg-[#F7FAFA] text-[#263B42]">
      <header className="sticky top-0 z-20 border-b border-[#E7EFEF] bg-[#F7FAFA]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Volver"
              className="rounded-lg p-2 text-[#263B42] hover:bg-[#E7EFEF] cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="text-xl font-bold text-[#263B42]">
              Alimentos de hoy
            </h1>
          </div>

          <button
            type="button"
            onClick={onOpenFoodSearch}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#72D6D0] px-4 py-2 text-xs sm:text-sm font-bold text-[#263B42] hover:bg-[#61C7C1] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus size={17} />
            <span>Añadir alimento</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-5 pb-16">
        {loading ? (
          <div className="py-16 flex justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#72D6D0] border-t-transparent" />
          </div>
        ) : error ? (
          <p className="py-12 text-center text-sm text-red-600">
            No se pudo cargar el registro de alimentos.
          </p>
        ) : entries.length === 0 ? (
          <div className="py-16 flex flex-col items-center text-center">
            <Utensils size={48} className="text-[#A8B8BC]" />
            <p className="mt-3.5 text-base font-semibold text-[#263B42]">
              Todavía no has registrado alimentos hoy.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <section className="rounded-[20px] bg-[#E8F8F6] p-5">
              <h2 className="text-base font-bold text-[#263B42]">
                Resumen de alimentos
              </h2>
              <div className="mt-3 text-[27px] font-bold text-[#263B42] tabular-nums">
                {Math.round(totalCalories)} kcal
              </div>
              <div className="mt-3 flex flex-wrap gap-6">
                <MacroSummary label="Proteínas" value={totalProtein} />
                <MacroSummary label="Carbohidratos" value={totalCarbs} />
                <MacroSummary label="Grasas" value={totalFat} />
              </div>
            </section>

            <section>
              <h2 className="text-[19px] font-bold text-[#263B42] mb-3">
                Alimentos registrados
              </h2>
              <div className="divide-y divide-[#EDF2F2] rounded-[18px] bg-white border border-[#E7EFEF]">
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-4 px-4 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#263B42]">
                        {entry.food_name || 'Alimento'}
                      </div>
                      <div className="mt-1 text-xs text-[#6B8086] tabular-nums">
                        {num(entry.quantity_grams).toFixed(0)} g · P{' '}
                        {num(entry.protein).toFixed(1)} g · C{' '}
                        {num(entry.carbohydrates).toFixed(1)} g · G{' '}
                        {num(entry.fat).toFixed(1)} g
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-bold text-[#263B42] tabular-nums">
                        {Math.round(num(entry.calories))} kcal
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(entry)}
                        title="Eliminar alimento"
                        aria-label={`Eliminar ${entry.food_name}`}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>

      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-entry-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2
              id="delete-entry-title"
              className="text-lg font-bold text-[#263B42]"
            >
              Eliminar alimento
            </h2>
            <p className="mt-2 text-sm text-[#263B42]">
              ¿Quieres eliminar &quot;{pendingDelete.food_name}&quot; de tu
              registro de hoy?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-[#263B42] hover:bg-[#F2F6F6] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MacroSummary: React.FC<{ label: string; value: number }> = ({
  label,
  value,
}) => (
  <div>
    <div className="text-[11px] text-[#6B8086]">{label}</div>
    <div className="text-[13px] font-semibold text-[#263B42] tabular-nums">
      {value.toFixed(1)} g
    </div>
  </div>
);
