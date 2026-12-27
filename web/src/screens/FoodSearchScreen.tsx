import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  ChevronRight,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  COMPLETENESS_LABELS,
  FOOD_CATEGORIES,
  type FoodItem,
  type PreparationStateCode,
  getEffectivePreparationLabel,
  getEffectiveSource,
} from '../domain/foodCatalog';
import {
  type NutrientRange,
  type Nutrition,
  scaleNutritionForGrams,
} from '../domain/nutrition';
import { FoodRepository } from '../services/foodRepository';

interface FoodSearchScreenProps {
  onBack: () => void;
  onSaved: () => void;
  onToast: (message: string) => void;
}

type StateFilterId =
  | 'all'
  | 'dry_raw'
  | 'cooked'
  | 'canned'
  | 'frozen'
  | 'sprouted'
  | 'prepared';

const STATE_FILTERS: Array<{ id: StateFilterId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'dry_raw', label: 'Seco / Crudo' },
  { id: 'cooked', label: 'Cocido' },
  { id: 'canned', label: 'En conserva' },
  { id: 'frozen', label: 'Congelado' },
  { id: 'sprouted', label: 'Germinado' },
  { id: 'prepared', label: 'Preparado' },
];

function matchesStateFilter(
  filter: StateFilterId,
  state: PreparationStateCode,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'dry_raw':
      return state === 'raw' || state === 'dry_raw' || state === 'dried';
    case 'cooked':
      return [
        'cooked',
        'boiled',
        'steamed',
        'baked',
        'grilled',
        'roasted',
        'fried',
      ].includes(state);
    case 'canned':
      return state === 'canned_drained' || state === 'canned_liquid';
    case 'frozen':
      return state === 'frozen';
    case 'sprouted':
      return state === 'sprouted_raw';
    case 'prepared':
      return (
        state === 'fermented' ||
        state === 'pickled' ||
        state === 'smoked' ||
        state === 'prepared'
      );
  }
}

function getStateBgColor(state: PreparationStateCode): string {
  switch (state) {
    case 'raw':
    case 'dry_raw':
    case 'dried':
      return '#FFF3E0';
    case 'cooked':
    case 'boiled':
    case 'steamed':
    case 'baked':
    case 'grilled':
    case 'roasted':
    case 'fried':
      return '#E6F7F5';
    case 'canned_drained':
    case 'canned_liquid':
      return '#EDF2F7';
    case 'frozen':
      return '#E3F2FD';
    case 'sprouted_raw':
      return '#E8F5E9';
    case 'fermented':
    case 'pickled':
    case 'smoked':
    case 'prepared':
      return '#FDF0F4';
    default:
      return '#F1F3F4';
  }
}

export const FoodSearchScreen: React.FC<FoodSearchScreenProps> = ({
  onBack,
  onSaved,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [gramsInput, setGramsInput] = useState('100');
  const [allFoods, setAllFoods] = useState<FoodItem[]>([]);
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [nutrition, setNutrition] = useState<Nutrition | null>(null);
  const [stateFilter, setStateFilter] = useState<StateFilterId>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleFoods = useMemo(() => {
    if (stateFilter === 'all') return allFoods;
    return allFoods.filter((f) =>
      matchesStateFilter(stateFilter, f.preparationState),
    );
  }, [allFoods, stateFilter]);

  const parsedGrams = useMemo(() => {
    const parsed = Number.parseFloat(gramsInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return parsed;
  }, [gramsInput]);

  const activeGrams = parsedGrams ?? 100;
  const displayedNutrition = useMemo(() => {
    if (!nutrition) return null;
    return scaleNutritionForGrams(nutrition, activeGrams);
  }, [nutrition, activeGrams]);

  const searchSeq = useRef(0);

  const runSearch = async (
    searchQuery: string,
    nextCategory = categoryFilter,
    keepResults = false,
  ) => {
    const clean = searchQuery.trim();
    if (clean.length < 2 && !nextCategory) return;

    const seq = ++searchSeq.current;
    setLoading(true);
    setError(null);
    setSelectedFood(null);
    setNutrition(null);
    if (!keepResults) setAllFoods([]);

    try {
      const results = await FoodRepository.search(clean, {
        ...(nextCategory ? { categoryFilter: nextCategory } : {}),
      });
      if (seq !== searchSeq.current) return;
      setAllFoods(results);
      if (results.length === 0) {
        setError('No se encontraron alimentos adecuados.');
      }
    } catch {
      if (seq !== searchSeq.current) return;
      setError('No se pudo realizar la búsqueda.');
    } finally {
      if (seq === searchSeq.current) setLoading(false);
    }
  };

  // Búsqueda mientras se escribe: espera un instante tras la última tecla.
  const runSearchRef = useRef(runSearch);
  runSearchRef.current = runSearch;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const clean = query.trim();
    if (clean.length < 2 && !categoryFilter) {
      searchSeq.current++;
      setAllFoods([]);
      setSelectedFood(null);
      setNutrition(null);
      setError(null);
      setLoading(false);
      return;
    }
    const timer = setTimeout(() => {
      void runSearchRef.current(query, categoryFilter, true);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, categoryFilter]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await runSearch(query, categoryFilter);
  };

  const handleSelectFood = async (food: FoodItem) => {
    setLoading(true);
    setSelectedFood(food);
    setNutrition(null);
    setError(null);
    setGramsInput('100');

    try {
      const n = await FoodRepository.getNutritionForFood(food);
      setNutrition(n);
    } catch {
      setError('No se pudieron obtener los nutrientes.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveFood = async () => {
    if (!selectedFood || !nutrition) return;
    if (parsedGrams === null) {
      setError('Introduce una cantidad válida en gramos.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await FoodRepository.saveFoodEntry({
        foodName: selectedFood.name,
        fdcId: selectedFood.fdcId,
        quantityGrams: parsedGrams,
        nutrition,
        foodId: selectedFood.id,
        preparationState: selectedFood.preparationState,
        variety: selectedFood.variety,
        sourceId: selectedFood.sourceId,
        sourceDescription: selectedFood.sourceDescription,
      });
      onToast('Alimento guardado correctamente');
      onSaved();
    } catch (err) {
      setError(
        `Error al guardar: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setLoading(false);
    }
  };

  const formatNutrient = (
    key: string,
    value: number | null,
    unit: string,
    ranges: Record<string, NutrientRange> = {},
    decimals = 1,
  ) => {
    if (value === null) return 'No disponible';
    const r = ranges[key];
    if (!r) return `${value.toFixed(decimals)} ${unit}`;
    return `${value.toFixed(decimals)} ${unit} (${r.low.toFixed(decimals)}–${r.high.toFixed(decimals)} ${unit})`;
  };

  return (
    <div className="min-h-screen bg-[#FCFCFC] text-[#263B42]">
      <header className="sticky top-0 z-20 border-b border-[#EDF2F2] bg-[#FCFCFC]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 sm:px-6 py-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Volver"
            className="rounded-lg p-2 text-[#263B42] hover:bg-[#EEF4F4] cursor-pointer"
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-xl font-bold text-[#263B42]">Buscar alimentos</h1>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-5 pb-16">
        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex gap-2">
            <label htmlFor="food-search-input" className="sr-only">
              Alimento, variedad, sinónimo o estado
            </label>
            <input
              id="food-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej. leche entera, pechuga de pollo, lentejas cocidas, pan integral"
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-4 py-3 text-sm text-[#263B42] placeholder:text-[#879397] focus:border-[#20A99B] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              aria-label="Buscar"
              className="inline-flex items-center gap-2 rounded-xl bg-[#83D5CF] px-4 py-3 text-sm font-bold text-[#263B42] hover:bg-[#72C8C2] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search size={18} />
              <span className="hidden sm:inline">Buscar</span>
            </button>
          </div>
          <div className="sm:w-56">
            <label htmlFor="food-category-select" className="sr-only">
              Categoría alimentaria
            </label>
            <select
              id="food-category-select"
              value={categoryFilter}
              onChange={(e) => {
                const next = e.target.value;
                setCategoryFilter(next);
              }}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3 py-3 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
            >
              <option value="">Todas las categorías (25)</option>
              {FOOD_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        </form>

        {!selectedFood && allFoods.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {STATE_FILTERS.map((filter) => {
              const selected = filter.id === stateFilter;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setStateFilter(filter.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[#83D5CF]/40 text-[#263B42] border border-[#20A99B]/40'
                      : 'bg-[#F2F6F6] text-[#879397] hover:text-[#263B42]'
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        )}

        {loading && (
          <div className="py-8 flex justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-4 border-[#83D5CF] border-t-transparent" />
          </div>
        )}

        {error && (
          <p className="mt-3 text-sm font-medium text-red-600" role="alert">
            {error}
          </p>
        )}

        {!selectedFood && (
          <div className="mt-4 space-y-2.5">
            {allFoods.length > 0 && visibleFoods.length === 0 && (
              <p className="py-4 text-sm text-[#879397]">
                No hay resultados para ese estado de preparación. Prueba
                seleccionar &quot;Todos&quot;.
              </p>
            )}

            {visibleFoods.map((food, idx) => {
              const kcal =
                food.nutrition.calories !== null
                  ? Math.round(food.nutrition.calories).toString()
                  : 'Sin datos';
              const p =
                food.nutrition.protein !== null
                  ? food.nutrition.protein.toFixed(1)
                  : '—';
              const c =
                food.nutrition.carbohydrates !== null
                  ? food.nutrition.carbohydrates.toFixed(1)
                  : '—';
              const f =
                food.nutrition.fat !== null
                  ? food.nutrition.fat.toFixed(1)
                  : '—';

              return (
                <button
                  key={food.id ?? `${food.name}-${idx}`}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectFood(food)}
                  className="w-full text-left flex items-center justify-between gap-3 rounded-xl border border-[#E6ECEC] bg-white px-4 py-3 hover:border-[#83D5CF] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#263B42]">
                      {food.name}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-[#263B42]"
                        style={{
                          backgroundColor: getStateBgColor(
                            food.preparationState,
                          ),
                        }}
                      >
                        {getEffectivePreparationLabel(food)}
                      </span>
                      {food.brandName && (
                        <span className="text-[11px] font-semibold text-[#263B42]">
                          {food.brandName}
                        </span>
                      )}
                      {food.category && (
                        <span className="text-[11px] text-[#5B6B70]">
                          {FOOD_CATEGORIES.find((c) => c.id === food.category)?.label ?? food.category}
                        </span>
                      )}
                      {food.completenessLevel && (
                        <span className="text-[11px] text-[#20A99B] font-medium">
                          {COMPLETENESS_LABELS[food.completenessLevel] ?? food.completenessLevel}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-xs text-[#263B42] tabular-nums">
                      {kcal} kcal · P {p} g · C {c} g · G {f} g (por 100 g)
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#879397]">
                      {food.prediction
                        ? 'Estimación nutricional'
                        : `${getEffectiveSource(food)}${
                            food.fdcId !== null
                              ? ` · FDC ${food.fdcId}`
                              : food.barcode
                                ? ` · EAN ${food.barcode}`
                                : ''
                          }`}
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-[#879397] shrink-0" />
                </button>
              );
            })}
          </div>
        )}

        {selectedFood && (
          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded-lg px-2.5 py-0.5 text-xs font-semibold text-[#263B42]"
                style={{
                  backgroundColor: getStateBgColor(
                    selectedFood.preparationState,
                  ),
                }}
              >
                {getEffectivePreparationLabel(selectedFood)}
              </span>
              {selectedFood.variety && (
                <span className="text-xs text-[#879397]">
                  Variedad: {selectedFood.variety}
                </span>
              )}
            </div>

            <h2 className="mt-2 text-2xl font-bold text-[#263B42]">
              {selectedFood.name}
            </h2>

            {nutrition && displayedNutrition && (
              <div className="mt-4 space-y-4">
                <div
                  className={`rounded-xl p-3.5 ${
                    nutrition.isEstimated
                      ? 'bg-orange-50 border border-orange-200/70'
                      : 'bg-teal-50/70 border border-teal-200/60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {nutrition.isEstimated ? (
                      <BarChart3 size={18} className="text-[#263B42] shrink-0" />
                    ) : (
                      <ShieldCheck
                        size={18}
                        className="text-[#263B42] shrink-0"
                      />
                    )}
                    <span className="text-sm font-semibold text-[#263B42]">
                      {nutrition.isEstimated
                        ? 'Valores estimados por Nutremio'
                        : `${nutrition.source ?? 'USDA FoodData Central'}${
                            nutrition.sourceId
                              ? ` · ID ${nutrition.sourceId}`
                              : ''
                          }`}
                    </span>
                  </div>
                  {nutrition.sourceDescription && (
                    <p className="mt-1 text-xs text-[#879397]">
                      Registro original: {nutrition.sourceDescription}
                    </p>
                  )}
                  {selectedFood.notes && (
                    <p className="mt-1 text-xs text-[#263B42]">
                      {selectedFood.notes}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="grams-input"
                    className="block text-xs font-semibold text-[#263B42] mb-1.5"
                  >
                    Cantidad consumida (gramos)
                  </label>
                  <input
                    id="grams-input"
                    type="text"
                    inputMode="decimal"
                    value={gramsInput}
                    onChange={(e) => setGramsInput(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] tabular-nums focus:border-[#20A99B] focus:outline-none"
                  />

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {[50, 100, 150, 200].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGramsInput(String(preset))}
                        className="rounded-lg border border-[#DCE5E6] bg-white px-3 py-1.5 text-xs font-medium text-[#263B42] hover:bg-[#F1FAF9] cursor-pointer"
                      >
                        {preset} g
                      </button>
                    ))}
                    {selectedFood.portions
                      .filter((p) => p.grams !== 100)
                      .map((portion) => (
                        <button
                          key={portion.label}
                          type="button"
                          onClick={() =>
                            setGramsInput(portion.grams.toFixed(0))
                          }
                          className="rounded-lg border border-[#DCE5E6] bg-white px-3 py-1.5 text-xs font-medium text-[#263B42] hover:bg-[#F1FAF9] cursor-pointer"
                        >
                          {portion.label}
                        </button>
                      ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSaveFood}
                  className="w-full rounded-xl bg-[#83D5CF] py-3 text-sm font-bold text-[#263B42] hover:bg-[#72C8C2] disabled:opacity-60 cursor-pointer"
                >
                  Guardar alimento
                </button>

                <div className="pt-1">
                  <p className="text-sm font-bold text-[#263B42] tabular-nums">
                    Valores para{' '}
                    {activeGrams % 1 === 0
                      ? activeGrams.toFixed(0)
                      : activeGrams.toFixed(1)}{' '}
                    g (referencia base: {nutrition.referenceUnit})
                  </p>

                  <NutrientSection title="Macronutrientes">
                    <NutrientRow
                      label="Calorías"
                      text={formatNutrient(
                        'calories',
                        displayedNutrition.calories,
                        'kcal',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.calories !== null}
                    />
                    <NutrientRow
                      label="Proteínas"
                      text={formatNutrient(
                        'protein',
                        displayedNutrition.protein,
                        'g',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.protein !== null}
                    />
                    <NutrientRow
                      label="Carbohidratos"
                      text={formatNutrient(
                        'carbohydrates',
                        displayedNutrition.carbohydrates,
                        'g',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.carbohydrates !== null}
                    />
                    <NutrientRow
                      label="Fibra"
                      text={formatNutrient(
                        'fiber',
                        displayedNutrition.fiber,
                        'g',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.fiber !== null}
                    />
                    <NutrientRow
                      label="Azúcares"
                      text={formatNutrient(
                        'sugars',
                        displayedNutrition.sugars,
                        'g',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.sugars !== null}
                    />
                    <NutrientRow
                      label="Grasas totales"
                      text={formatNutrient(
                        'fat',
                        displayedNutrition.fat,
                        'g',
                        displayedNutrition.ranges,
                      )}
                      hasValue={displayedNutrition.fat !== null}
                    />
                    <NutrientRow
                      label="Grasas saturadas"
                      text={formatNutrient(
                        'saturatedFat',
                        displayedNutrition.saturatedFat,
                        'g',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.saturatedFat !== null}
                    />
                    <NutrientRow
                      label="Grasas monoinsaturadas"
                      text={formatNutrient(
                        'monounsaturatedFat',
                        displayedNutrition.monounsaturatedFat,
                        'g',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.monounsaturatedFat !== null}
                    />
                    <NutrientRow
                      label="Grasas poliinsaturadas"
                      text={formatNutrient(
                        'polyunsaturatedFat',
                        displayedNutrition.polyunsaturatedFat,
                        'g',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.polyunsaturatedFat !== null}
                    />
                    <NutrientRow
                      label="Colesterol"
                      text={formatNutrient(
                        'cholesterol',
                        displayedNutrition.cholesterol,
                        'mg',
                      )}
                      hasValue={displayedNutrition.cholesterol !== null}
                    />
                    <NutrientRow
                      label="Sal"
                      text={formatNutrient(
                        'salt',
                        displayedNutrition.salt,
                        'g',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.salt !== null}
                    />
                  </NutrientSection>

                  <NutrientSection title="Minerales">
                    <NutrientRow
                      label="Sodio"
                      text={formatNutrient(
                        'sodium',
                        displayedNutrition.sodium,
                        'mg',
                      )}
                      hasValue={displayedNutrition.sodium !== null}
                    />
                    <NutrientRow
                      label="Potasio"
                      text={formatNutrient(
                        'potassium',
                        displayedNutrition.potassium,
                        'mg',
                      )}
                      hasValue={displayedNutrition.potassium !== null}
                    />
                    <NutrientRow
                      label="Calcio"
                      text={formatNutrient(
                        'calcium',
                        displayedNutrition.calcium,
                        'mg',
                      )}
                      hasValue={displayedNutrition.calcium !== null}
                    />
                    <NutrientRow
                      label="Hierro"
                      text={formatNutrient(
                        'iron',
                        displayedNutrition.iron,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.iron !== null}
                    />
                    <NutrientRow
                      label="Magnesio"
                      text={formatNutrient(
                        'magnesium',
                        displayedNutrition.magnesium,
                        'mg',
                      )}
                      hasValue={displayedNutrition.magnesium !== null}
                    />
                    <NutrientRow
                      label="Zinc"
                      text={formatNutrient(
                        'zinc',
                        displayedNutrition.zinc,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.zinc !== null}
                    />
                    <NutrientRow
                      label="Fósforo"
                      text={formatNutrient(
                        'phosphorus',
                        displayedNutrition.phosphorus,
                        'mg',
                      )}
                      hasValue={displayedNutrition.phosphorus !== null}
                    />
                    <NutrientRow
                      label="Cobre"
                      text={formatNutrient(
                        'copper',
                        displayedNutrition.copper,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.copper !== null}
                    />
                    <NutrientRow
                      label="Manganeso"
                      text={formatNutrient(
                        'manganese',
                        displayedNutrition.manganese,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.manganese !== null}
                    />
                    <NutrientRow
                      label="Selenio"
                      text={formatNutrient(
                        'selenium',
                        displayedNutrition.selenium,
                        'µg',
                      )}
                      hasValue={displayedNutrition.selenium !== null}
                    />
                  </NutrientSection>

                  <NutrientSection title="Vitaminas">
                    <NutrientRow
                      label="Vitamina A"
                      text={formatNutrient(
                        'vitaminA',
                        displayedNutrition.vitaminA,
                        'µg',
                      )}
                      hasValue={displayedNutrition.vitaminA !== null}
                    />
                    <NutrientRow
                      label="Vitamina C"
                      text={formatNutrient(
                        'vitaminC',
                        displayedNutrition.vitaminC,
                        'mg',
                      )}
                      hasValue={displayedNutrition.vitaminC !== null}
                    />
                    <NutrientRow
                      label="Vitamina D"
                      text={formatNutrient(
                        'vitaminD',
                        displayedNutrition.vitaminD,
                        'µg',
                      )}
                      hasValue={displayedNutrition.vitaminD !== null}
                    />
                    <NutrientRow
                      label="Vitamina E"
                      text={formatNutrient(
                        'vitaminE',
                        displayedNutrition.vitaminE,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminE !== null}
                    />
                    <NutrientRow
                      label="Vitamina K"
                      text={formatNutrient(
                        'vitaminK',
                        displayedNutrition.vitaminK,
                        'µg',
                      )}
                      hasValue={displayedNutrition.vitaminK !== null}
                    />
                    <NutrientRow
                      label="Vitamina B1 (Tiamina)"
                      text={formatNutrient(
                        'vitaminB1',
                        displayedNutrition.vitaminB1,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB1 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B2 (Riboflavina)"
                      text={formatNutrient(
                        'vitaminB2',
                        displayedNutrition.vitaminB2,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB2 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B3 (Niacina)"
                      text={formatNutrient(
                        'vitaminB3',
                        displayedNutrition.vitaminB3,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB3 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B5 (Ác. pantoténico)"
                      text={formatNutrient(
                        'vitaminB5',
                        displayedNutrition.vitaminB5,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB5 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B6"
                      text={formatNutrient(
                        'vitaminB6',
                        displayedNutrition.vitaminB6,
                        'mg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB6 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B9 (Folato)"
                      text={formatNutrient(
                        'vitaminB9',
                        displayedNutrition.vitaminB9,
                        'µg',
                      )}
                      hasValue={displayedNutrition.vitaminB9 !== null}
                    />
                    <NutrientRow
                      label="Vitamina B12"
                      text={formatNutrient(
                        'vitaminB12',
                        displayedNutrition.vitaminB12,
                        'µg',
                        {},
                        2,
                      )}
                      hasValue={displayedNutrition.vitaminB12 !== null}
                    />
                  </NutrientSection>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setSelectedFood(null);
                setNutrition(null);
                setError(null);
              }}
              className="mt-4 w-full py-2.5 text-sm font-medium text-[#20A99B] hover:underline cursor-pointer"
            >
              Volver a los resultados
            </button>
          </div>
        )}
      </main>
    </div>
  );
};

const NutrientSection: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <div className="mt-4">
    <h3 className="text-[15px] font-bold text-[#263B42] pb-1.5 border-b border-[#EDF2F2]">
      {title}
    </h3>
    <div className="divide-y divide-[#F5F8F8]">{children}</div>
  </div>
);

const NutrientRow: React.FC<{
  label: string;
  text: string;
  hasValue: boolean;
}> = ({ label, text, hasValue }) => (
  <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
    <span className="text-[#263B42]">{label}</span>
    <span
      className={`text-right tabular-nums ${
        hasValue ? 'font-semibold text-[#263B42]' : 'text-[#879397]'
      }`}
    >
      {text}
    </span>
  </div>
);
