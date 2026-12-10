import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BatteryCharging,
  Clock,
  Cpu,
  ListChecks,
  ShieldCheck,
  Sliders,
  Zap,
} from 'lucide-react';
import type { Product, ProductCategory } from '../types.ts';
import { ProductCard } from './ProductCard.tsx';
import { track, trackEvent } from '../lib/analytics.ts';
import { formatUahFromUsd, type ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  BATTERY_SIZING_DAILY_PRESETS,
  BATTERY_SIZING_DURATION_PRESETS,
  calculateBatterySizing,
} from '../lib/calculators.ts';
import {
  calculateEngineerLoadBudget,
  ENGINEER_CONTINUOUS_APPLIANCES,
  ENGINEER_SCENARIO_PRESETS,
  ENGINEER_SHORT_CYCLE_APPLIANCES,
  type EngineerContinuousSelection,
  type EngineerScenarioPresetId,
  type EngineerShortCycleSelection,
} from '../lib/engineerLoads.ts';
import {
  calculateOschadbankInstallment,
  formatPlainUah,
  OSCHAD_MAX_TERM_MONTHS,
  OSCHAD_STATE_COMPENSATION_PRESETS,
  OSCHAD_TERM_PRESETS,
} from '../lib/installment.ts';
import { tr } from '../lib/i18n.ts';

interface BatterySizingCalculatorProps {
  products: Product[];
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
  wishlistIds?: string[];
  compareIds?: string[];
  onNavigateShop: (cat?: ProductCategory | 'all') => void;
  onSelectProduct: (product: Product) => void;
  onQuickViewProduct?: (product: Product) => void;
  onToggleWishlist?: (product: Product) => void;
  onToggleCompare?: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onCalculatePayback?: (product: Product) => void;
  onOpenLeadModal: (
    topic: string,
    estimatedTotalUsd?: number,
    placement?: 'hero' | 'sticky' | 'section' | 'footer',
    initialNotes?: string,
  ) => void;
  compactHeader?: boolean;
  embedded?: boolean;
  criticalSharePct?: 65 | 100;
  onCriticalShareChange?: (value: 65 | 100) => void;
  onNavigateCreditTerms?: () => void;
}

function buildInitialContinuous(presetId: EngineerScenarioPresetId): EngineerContinuousSelection[] {
  const preset = ENGINEER_SCENARIO_PRESETS[presetId];
  return ENGINEER_CONTINUOUS_APPLIANCES.map((spec) => {
    const p = preset.continuous[spec.id];
    return {
      id: spec.id,
      qty: p?.qty ?? 0,
      hours: p?.hours ?? preset.autonomyHours,
    };
  });
}

function buildInitialShortCycles(presetId: EngineerScenarioPresetId): EngineerShortCycleSelection[] {
  const preset = ENGINEER_SCENARIO_PRESETS[presetId];
  return ENGINEER_SHORT_CYCLE_APPLIANCES.map((spec) => ({
    id: spec.id,
    cycles: preset.shortCycles[spec.id] ?? 0,
  }));
}

export function BatterySizingCalculator({
  products,
  usdUahRate,
  rateMeta,
  wishlistIds = [],
  compareIds = [],
  onNavigateShop,
  onSelectProduct,
  onQuickViewProduct,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onCalculatePayback,
  onOpenLeadModal,
  compactHeader = false,
  embedded = false,
  criticalSharePct: controlledCriticalSharePct,
  onCriticalShareChange,
  onNavigateCreditTerms,
}: BatterySizingCalculatorProps) {
  const [inputMode, setInputMode] = useState<'appliances' | 'daily_kwh'>('appliances');
  const [applianceGroupTab, setApplianceGroupTab] = useState<'continuous' | 'short'>('continuous');
  const [scenarioPreset, setScenarioPreset] = useState<EngineerScenarioPresetId>('house_essential');
  const [phases, setPhases] = useState<1 | 3>(1);
  const [autonomyHours, setAutonomyHours] = useState(10);
  const [concurrentHeavyCount, setConcurrentHeavyCount] = useState<1 | 2>(1);
  const [continuousSelections, setContinuousSelections] = useState<EngineerContinuousSelection[]>(() =>
    buildInitialContinuous('house_essential'),
  );
  const [shortCycleSelections, setShortCycleSelections] = useState<EngineerShortCycleSelection[]>(() =>
    buildInitialShortCycles('house_essential'),
  );

  // Quick daily kWh fallback controls (kept compatible with criticalSharePct prop)
  const [dailyKwh, setDailyKwh] = useState(15);
  const [dailyKwhInput, setDailyKwhInput] = useState('15');
  const [backupHours, setBackupHours] = useState(12);
  const [backupHoursInput, setBackupHoursInput] = useState('12');
  const [internalCriticalSharePct, setInternalCriticalSharePct] = useState<65 | 100>(100);
  const criticalSharePct = controlledCriticalSharePct ?? internalCriticalSharePct;
  const setCriticalSharePct = onCriticalShareChange ?? setInternalCriticalSharePct;

  // Oschadbank Credit parameters
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const [stateCompensationPct, setStateCompensationPct] = useState<number>(0);
  const trackedRef = useRef(false);

  const engineerCalc = useMemo(
    () =>
      calculateEngineerLoadBudget({
        phases,
        autonomyHours,
        continuousSelections,
        shortCycleSelections,
        concurrentHeavyCount,
        usdUahRate,
        products,
      }),
    [
      phases,
      autonomyHours,
      continuousSelections,
      shortCycleSelections,
      concurrentHeavyCount,
      usdUahRate,
      products,
    ],
  );

  const sizing = useMemo(
    () =>
      calculateBatterySizing({
        dailyKwh,
        backupHours,
        criticalLoadSharePct: criticalSharePct,
        usdUahRate,
        products,
      }),
    [dailyKwh, backupHours, criticalSharePct, usdUahRate, products],
  );

  const effectiveFallbackRate =
    usdUahRate && usdUahRate > 0
      ? usdUahRate
      : rateMeta?.nbuRate && rateMeta.nbuRate > 0
        ? rateMeta.nbuRate
        : 42;
  const activeEstimateUsd =
    inputMode === 'appliances' ? engineerCalc.estimatedEquipmentUsd : sizing.estimatedCostUsd;
  const activeEstimateUah = useMemo(() => {
    if (inputMode === 'appliances') {
      return engineerCalc.estimatedEquipmentUah ?? Math.round(activeEstimateUsd * effectiveFallbackRate);
    }
    return sizing.estimatedCostUah ?? Math.round(activeEstimateUsd * effectiveFallbackRate);
  }, [inputMode, engineerCalc.estimatedEquipmentUah, sizing.estimatedCostUah, activeEstimateUsd, effectiveFallbackRate]);

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: activeEstimateUah,
        termMonths: creditTermMonths,
        stateCompensationPct,
      }),
    [activeEstimateUah, creditTermMonths, stateCompensationPct],
  );

  function markTracked(meta: Record<string, unknown>) {
    if (trackedRef.current) return;
    trackedRef.current = true;
    trackEvent('calculator_used', {
      calculator_type: inputMode === 'appliances' ? 'engineer_loads' : 'battery_sizing',
      ...meta,
    });
  }

  function applyScenarioPreset(nextId: EngineerScenarioPresetId) {
    const preset = ENGINEER_SCENARIO_PRESETS[nextId];
    setScenarioPreset(nextId);
    setPhases(preset.phases);
    setAutonomyHours(preset.autonomyHours);
    setContinuousSelections(buildInitialContinuous(nextId));
    setShortCycleSelections(buildInitialShortCycles(nextId));
    markTracked({ preset: nextId });
  }

  function updateContinuousQty(id: string, delta: number) {
    setContinuousSelections((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, qty: Math.max(0, Math.min(10, item.qty + delta)) } : item,
      ),
    );
    markTracked({ appliance_id: id });
  }

  function updateContinuousHours(id: string, hours: number) {
    setContinuousSelections((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, hours: Math.max(0.5, Math.min(48, hours)) } : item,
      ),
    );
  }

  function updateShortCycleCount(id: string, delta: number) {
    setShortCycleSelections((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, cycles: Math.max(0, Math.min(20, item.cycles + delta)) } : item,
      ),
    );
    markTracked({ short_cycle_id: id });
  }

  const matchedCards = useMemo(() => {
    if (inputMode === 'appliances') {
      const list: Array<{ label: string; product: Product; badgeText: string }> = [];
      if (engineerCalc.matchedKit) {
        list.push({
          label: tr('Готовий комплект', 'Готовый комплект'),
          product: engineerCalc.matchedKit,
          badgeText: `${engineerCalc.recommendedInverterKw} кВт · АКБ`,
        });
      }
      if (engineerCalc.matchedInverter) {
        list.push({
          label: tr('Рекомендований інвертор', 'Рекомендований инвертор'),
          product: engineerCalc.matchedInverter,
          badgeText: `${engineerCalc.recommendedInverterKw} кВт (${engineerCalc.recommendedPhases}Ф)`,
        });
      }
      if (engineerCalc.matchedBattery) {
        list.push({
          label: 'LiFePO4 АКБ',
          product: engineerCalc.matchedBattery,
          badgeText: `${engineerCalc.matchedBatteryModules} × mod = ${engineerCalc.recommendedBatteryTier.nominalKwh} кВт·год`,
        });
      }
      return list;
    }
    return sizing.matchedOptions.map((opt) => ({
      label: tr('Збірка АКБ', 'Сборка АКБ'),
      product: opt.product,
      badgeText: `${opt.modulesCount} × ${opt.moduleKwh} ${tr('кВт·год', 'кВт·ч')} = ${opt.totalBankKwh} ${tr('кВт·год', 'кВт·ч')}`,
    }));
  }, [inputMode, engineerCalc, sizing.matchedOptions]);

  const gridClass =
    matchedCards.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-6'
      : matchedCards.length === 2
        ? 'grid grid-cols-1 md:grid-cols-2 gap-6'
        : 'grid grid-cols-1 md:grid-cols-3 gap-6';

  const primaryOption = sizing.matchedOptions[0] ?? null;
  const continuousMap = new Map(continuousSelections.map((s) => [s.id, s]));
  const shortCycleMap = new Map(shortCycleSelections.map((s) => [s.id, s]));
  const hasActiveAppliances =
    engineerCalc.activeContinuousCount + engineerCalc.activeShortCycleCount > 0;
  const perPhaseMaxKw = Math.round((engineerCalc.recommendedInverterKw / 3) * 10) / 10;

  return (
    <div id={embedded ? undefined : 'battery-sizing-calculator'} className="break-words hyphens-none">
      {/* Header Plate (rendered standalone; HomeView provides a unified switcher header when embedded) */}
      {!embedded && (
        <div
          className={`ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5 ${
            compactHeader ? 'mb-5' : ''
          }`}
        >
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">
              <BatteryCharging className="w-3.5 h-3.5" />
              <span>{tr('Інженерний підбір за приладами + Ощадбанк 0%', 'Инженерный подбор по приборам + Ощадбанк 0%')}</span>
            </div>
            <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-2">
              {tr('Калькулятор приладів, АКБ і розстрочки 0%', 'Калькулятор приборов, АКБ и рассрочки 0%')}
            </h2>
            <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed">
              {tr(
                'Позначте побутові прилади, пускові навантаження і час блекауту — отримайте точний підбір інвертора, LiFePO4 АКБ та платіж Ощадбанку 0%.',
                'Отметьте бытовые приборы, пусковые нагрузки и время блэкаута — получите точный подбор инвертора, LiFePO4 АКБ и платёж Ощадбанка 0%.',
              )}
            </p>
          </div>

          <div className="inline-flex p-1 bg-sky-100/80 border border-sky-200/80 rounded-xl self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setCriticalSharePct(100)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                criticalSharePct === 100
                  ? 'bg-[#0b66b2] text-white shadow-sm'
                  : 'text-[#1c3d5e] hover:text-[#07213e]'
              }`}
            >
              {tr('Весь обʼєкт (100%)', 'Весь объект (100%)')}
            </button>
            <button
              type="button"
              onClick={() => setCriticalSharePct(65)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                criticalSharePct === 65
                  ? 'bg-[#0b66b2] text-white shadow-sm'
                  : 'text-[#1c3d5e] hover:text-[#07213e]'
              }`}
            >
              {tr('Критична група (65%)', 'Критическая группа (65%)')}
            </button>
          </div>
        </div>
      )}

      {/* Main Calculator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch mb-6">
        {/* Left: Interactive Engineer Appliance Builder or Quick Daily Mode */}
        <div className="lg:col-span-6 ec-glass-card rounded-2xl p-4 sm:p-6 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-4">
            {/* Sub-mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-200/75">
              <div className="inline-flex p-1 rounded-xl bg-sky-100/90 border border-sky-200/80">
                <button
                  type="button"
                  onClick={() => setInputMode('appliances')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    inputMode === 'appliances'
                      ? 'bg-[#0b66b2] text-white shadow-xs'
                      : 'text-[#1c3d5e] hover:text-[#07213e]'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>{tr('За приладами (інженерний)', 'По приборам (инженерный)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('daily_kwh')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    inputMode === 'daily_kwh'
                      ? 'bg-[#0b66b2] text-white shadow-xs'
                      : 'text-[#1c3d5e] hover:text-[#07213e]'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>{tr('За лічильником кВт·год', 'По счётчику кВт·ч')}</span>
                </button>
              </div>

              {inputMode === 'appliances' && (
                <div className="inline-flex rounded-lg border border-sky-200 bg-white/85 p-0.5">
                  {([1, 3] as const).map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setPhases(ph)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer transition-colors ${
                        phases === ph
                          ? 'bg-[#07213e] text-white'
                          : 'text-[#1c3d5e] hover:text-[#07213e]'
                      }`}
                    >
                      {ph === 1 ? tr('1Ф · 220В', '1Ф · 220В') : tr('3Ф · 380В', '3Ф · 380В')}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {inputMode === 'appliances' ? (
              <div className="space-y-4">
                {/* Scenario Presets */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(Object.keys(ENGINEER_SCENARIO_PRESETS) as EngineerScenarioPresetId[]).map((id) => {
                    const p = ENGINEER_SCENARIO_PRESETS[id];
                    const active = scenarioPreset === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => applyScenarioPreset(id)}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#07213e] shadow-xs'
                            : 'bg-white/80 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                        }`}
                      >
                        <div className="truncate">{tr(p.titleUk, p.titleRu)}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Autonomy Hours + Concurrent Heavy Loads */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-white/75 border border-sky-200/75">
                  <div>
                    <div className="flex items-center justify-between text-xs font-extrabold text-[#07213e] mb-1.5">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#0b66b2]" />
                        {tr('Тривалість блекауту', 'Длительность блэкаута')}
                      </span>
                      <span className="font-mono text-[#0b66b2] tabular-nums">
                        {autonomyHours} {tr('год', 'ч')}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={24}
                      step={1}
                      aria-label={tr('Години автономної роботи', 'Часы автономной работы')}
                      value={autonomyHours}
                      onChange={(e) => {
                        const hrs = Number(e.target.value);
                        setAutonomyHours(hrs);
                        markTracked({ autonomy_hours: hrs });
                      }}
                      className="w-full accent-[#0b66b2] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-extrabold text-[#07213e] mb-1.5">
                      {tr('Мощні прилади одночасно', 'Мощные приборы одновременно')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConcurrentHeavyCount(1)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          concurrentHeavyCount === 1
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#07213e]'
                            : 'bg-white border-sky-200 text-[#1c3d5e]'
                        }`}
                      >
                        {tr('По черзі (1 шт.)', 'По очереди (1 шт.)')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConcurrentHeavyCount(2)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          concurrentHeavyCount === 2
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#07213e]'
                            : 'bg-white border-sky-200 text-[#1c3d5e]'
                        }`}
                      >
                        {tr('Разом (2+ шт.)', 'Вместе (2+ шт.)')}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Part 1 (Continuous) vs Part 2 (Short-Cycle) Switcher */}
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-sky-100/80 border border-sky-200/80 p-1">
                    <button
                      type="button"
                      onClick={() => setApplianceGroupTab('continuous')}
                      className={`px-3 py-1.5 rounded-lg text-[11.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                        applianceGroupTab === 'continuous'
                          ? 'bg-white text-[#07213e] shadow-xs'
                          : 'text-[#1c3d5e] hover:text-[#07213e]'
                      }`}
                    >
                      {tr('Тривалі (Вт·год/год)', 'Длительные (Вт·ч/ч)')} ({engineerCalc.activeContinuousCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setApplianceGroupTab('short')}
                      className={`px-3 py-1.5 rounded-lg text-[11.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                        applianceGroupTab === 'short'
                          ? 'bg-white text-[#07213e] shadow-xs'
                          : 'text-[#1c3d5e] hover:text-[#07213e]'
                      }`}
                    >
                      {tr('Короткі цикли (чайник/прання)', 'Короткие циклы (чайник/стирка)')} ({engineerCalc.activeShortCycleCount})
                    </button>
                  </div>

                  <span className="font-mono text-[11px] font-bold text-[#0b66b2] tabular-nums">
                    {engineerCalc.totalEnergyNeededKwh} {tr('кВт·год', 'кВт·ч')}
                  </span>
                </div>

                {/* Appliance Rows */}
                <div className="max-h-[340px] overflow-y-auto pr-1 space-y-2">
                  {applianceGroupTab === 'continuous'
                    ? ENGINEER_CONTINUOUS_APPLIANCES.map((spec) => {
                        const sel = continuousMap.get(spec.id) ?? { id: spec.id, qty: 0, hours: autonomyHours };
                        const active = sel.qty > 0;
                        return (
                          <div
                            key={spec.id}
                            className={`p-2.5 rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-2 ${
                              active
                                ? 'bg-sky-50/90 border-[#0b66b2]/45'
                                : 'bg-white/75 border-sky-100'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-[#07213e]">
                                  {tr(spec.nameUk, spec.nameRu)}
                                </span>
                                {spec.isInductiveSurge && (
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100/90 text-amber-900">
                                    {tr('пік', 'пик')} {spec.peakW} Вт
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-[#133659] mt-0.5">
                                {tr('сер.', 'ср.')} {spec.avgWhPerHour} {tr('Вт·год/год', 'Вт·ч/ч')}
                                {spec.noteUk ? ` · ${tr(spec.noteUk, spec.noteRu ?? spec.noteUk)}` : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {active && (
                                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#133659]">
                                  <input
                                    type="number"
                                    min={0.5}
                                    max={48}
                                    step={0.5}
                                    value={sel.hours}
                                    onChange={(e) =>
                                      updateContinuousHours(spec.id, Number(e.target.value) || 1)
                                    }
                                    className="w-12 text-center font-mono font-bold border border-sky-200 rounded-md px-1 py-0.5 bg-white text-[#07213e]"
                                  />
                                  <span>{tr('г', 'ч')}</span>
                                </label>
                              )}

                              <div className="inline-flex items-center rounded-lg border border-sky-200 bg-white overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => updateContinuousQty(spec.id, -1)}
                                  aria-label={`${tr('Зменшити', 'Уменьшить')}: ${tr(spec.nameUk, spec.nameRu)}`}
                                  className="px-2.5 py-1 text-xs font-bold text-[#133659] hover:bg-sky-50 cursor-pointer"
                                >
                                  −
                                </button>
                                <span className="px-2 text-xs font-mono font-extrabold text-[#07213e] min-w-[24px] text-center tabular-nums">
                                  {sel.qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateContinuousQty(spec.id, 1)}
                                  aria-label={`${tr('Збільшити', 'Увеличить')}: ${tr(spec.nameUk, spec.nameRu)}`}
                                  className="px-2.5 py-1 text-xs font-bold text-[#0b66b2] hover:bg-sky-50 cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    : ENGINEER_SHORT_CYCLE_APPLIANCES.map((spec) => {
                        const sel = shortCycleMap.get(spec.id) ?? { id: spec.id, cycles: 0 };
                        const active = sel.cycles > 0;
                        return (
                          <div
                            key={spec.id}
                            className={`p-2.5 rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-2 ${
                              active
                                ? 'bg-sky-50/90 border-[#0b66b2]/45'
                                : 'bg-white/75 border-sky-100'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-[#07213e]">
                                  {tr(spec.nameUk, spec.nameRu)}
                                </span>
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-100 text-[#07213e]">
                                  {spec.peakW} Вт
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-[#133659] mt-0.5">
                                {tr(spec.durationUk, spec.durationRu)} ·{' '}
                                <strong>
                                  {spec.whPerCycle} {tr('Вт·год / цикл', 'Вт·ч / цикл')}
                                </strong>
                              </div>
                            </div>

                            <div className="inline-flex items-center rounded-lg border border-sky-200 bg-white overflow-hidden shrink-0">
                              <button
                                type="button"
                                onClick={() => updateShortCycleCount(spec.id, -1)}
                                aria-label={`${tr('Менше циклів', 'Меньше циклов')}: ${tr(spec.nameUk, spec.nameRu)}`}
                                className="px-2.5 py-1 text-xs font-bold text-[#133659] hover:bg-sky-50 cursor-pointer"
                              >
                                −
                              </button>
                              <span className="px-2.5 text-xs font-mono font-extrabold text-[#07213e] min-w-[44px] text-center tabular-nums">
                                {sel.cycles}×
                              </span>
                              <button
                                type="button"
                                onClick={() => updateShortCycleCount(spec.id, 1)}
                                aria-label={`${tr('Більше циклів', 'Больше циклов')}: ${tr(spec.nameUk, spec.nameRu)}`}
                                className="px-2.5 py-1 text-xs font-bold text-[#0b66b2] hover:bg-sky-50 cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })}
                </div>
              </div>
            ) : (
              /* Daily kWh Quick Input Mode */
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label htmlFor="battery-daily-kwh" className="text-xs font-extrabold text-[#07213e]">
                      {tr('Добове споживання (кВт·год/день)', 'Суточное потребление (кВт·ч/день)')}
                    </label>
                    <span className="font-mono text-sm font-extrabold text-[#0b66b2] tabular-nums">
                      {sizing.safeDailyKwh.toLocaleString('uk-UA')} {tr('кВт·год', 'кВт·ч')}
                    </span>
                  </div>
                  <input
                    id="battery-daily-kwh"
                    name="dailyKwh"
                    type="number"
                    min={1}
                    max={500}
                    step={1}
                    value={dailyKwhInput}
                    onChange={(e) => {
                      setDailyKwhInput(e.target.value);
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next > 0) {
                        setDailyKwh(next);
                        markTracked({ daily_kwh: next });
                      }
                    }}
                    onBlur={() => setDailyKwhInput(String(sizing.safeDailyKwh))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-sky-200 bg-white/85 font-mono text-base font-bold text-[#07213e] focus:outline-none focus:border-[#0b66b2] mb-3"
                  />
                  <input
                    type="range"
                    aria-label={tr('Регулятор добового споживання у кВт·год', 'Регулятор суточного потребления в кВт·ч')}
                    min={2}
                    max={80}
                    step={1}
                    value={Math.min(80, Math.max(2, sizing.safeDailyKwh))}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setDailyKwh(next);
                      setDailyKwhInput(String(next));
                      markTracked({ daily_kwh: next });
                    }}
                    className="w-full accent-[#0b66b2] cursor-pointer"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {BATTERY_SIZING_DAILY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setDailyKwh(preset);
                          setDailyKwhInput(String(preset));
                          markTracked({ daily_kwh: preset });
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                          sizing.safeDailyKwh === preset
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#0b66b2]'
                            : 'bg-white/75 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                        }`}
                      >
                        {preset} {tr('кВт·год', 'кВт·ч')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="battery-backup-hours"
                      className="text-xs font-extrabold text-[#07213e] inline-flex items-center gap-1.5"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#0b66b2]" />
                      <span>{tr('Бажаний час резерву (годин)', 'Желаемое время резерва (часов)')}</span>
                    </label>
                    <span className="font-mono text-sm font-extrabold text-[#0b66b2] tabular-nums">
                      {sizing.safeBackupHours} {tr('год', 'ч')}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 mb-3">
                    {BATTERY_SIZING_DURATION_PRESETS.map((hrs) => (
                      <button
                        key={hrs}
                        type="button"
                        onClick={() => {
                          setBackupHours(hrs);
                          setBackupHoursInput(String(hrs));
                        }}
                        className={`py-2 px-1.5 rounded-xl border text-xs font-mono font-bold text-center transition-colors cursor-pointer ${
                          sizing.safeBackupHours === hrs
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#0b66b2] shadow-xs'
                            : 'bg-white/75 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                        }`}
                      >
                        {hrs} {tr('год', 'ч')}
                      </button>
                    ))}
                  </div>
                  <input
                    id="battery-backup-hours"
                    name="backupHours"
                    type="number"
                    min={1}
                    max={72}
                    step={1}
                    value={backupHoursInput}
                    onChange={(e) => {
                      setBackupHoursInput(e.target.value);
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next > 0) {
                        setBackupHours(next);
                      }
                    }}
                    onBlur={() => setBackupHoursInput(String(sizing.safeBackupHours))}
                    className="w-full px-3.5 py-2 rounded-xl border border-sky-200 bg-white/85 font-mono text-sm font-bold text-[#07213e] focus:outline-none focus:border-[#0b66b2]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5 pt-3 border-t border-sky-200/75">
            <p className="text-[11px] text-[#1c3d5e] font-medium leading-relaxed">
              {inputMode === 'appliances'
                ? tr(
                    `Враховано холостий хід інвертора (+${engineerCalc.inverterIdleRateWhPerHour} Вт·год/год для ${engineerCalc.recommendedInverterKw} кВт ${engineerCalc.recommendedPhases}Ф) та реальний запас LiFePO4 (5.12 ≈ 4.6 кВт·год, 10.24 ≈ 9.2 кВт·год, 16.0 ≈ 14.4 кВт·год).`,
                    `Учтён холостой ход инвертора (+${engineerCalc.inverterIdleRateWhPerHour} Вт·ч/ч для ${engineerCalc.recommendedInverterKw} кВт ${engineerCalc.recommendedPhases}Ф) и реальный запас LiFePO4 (5.12 ≈ 4.6 кВт·ч, 10.24 ≈ 9.2 кВт·ч, 16.0 ≈ 14.4 кВт·ч).`,
                  )
                : tr(
                    `Інженерний розрахунок LiFePO4: глибина розряду ${sizing.dodPct}% (DoD) × ККД інвертора ${sizing.inverterEfficiencyPct}% = 84.6% корисної ємності, ресурс ${sizing.cyclesRated.toLocaleString('uk-UA')}+ циклів.`,
                    `Инженерный расчёт LiFePO4: глубина разряда ${sizing.dodPct}% (DoD) × КПД инвертора ${sizing.inverterEfficiencyPct}% = 84.6% полезной ёмкости, ресурс ${sizing.cyclesRated.toLocaleString('uk-UA')}+ циклов.`,
                  )}
            </p>
            <div className="text-[11px] font-mono font-bold text-[#0b66b2]">
              {rateMeta?.source === 'nbu' && rateMeta.nbuRate
                ? `${tr('Курс НБУ (bank.gov.ua):', 'Курс НБУ (bank.gov.ua):')} ${rateMeta.nbuRate.toFixed(2)} ₴/$${rateMeta.nbuDate ? ` (${rateMeta.nbuDate})` : ''}`
                : rateMeta?.source === 'company' && usdUahRate
                  ? `${tr('Комерційний курс:', 'Коммерческий курс:')} ${usdUahRate.toFixed(2)} ₴/$`
                  : `${tr('Резервний курс:', 'Резервный курс:')} ${effectiveFallbackRate.toFixed(2)} ₴/$`}
            </div>
          </div>
        </div>

        {/* Right: Engineer Result + Oschadbank 0% Credit Calculator */}
        <div className="lg:col-span-6 ec-glass-sapphire text-white rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-4">
            {/* Hardware Verdict Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#fbbf24] uppercase tracking-wider">
                {inputMode === 'appliances'
                  ? tr('Інженерний підбір обладнання', 'Инженерный подбор оборудования')
                  : tr('Рекомендований LiFePO4 накопичувач', 'Рекомендуемый LiFePO4 накопитель')}
              </span>
              <span className="text-[11px] font-semibold text-sky-200/90 tabular-nums">
                {inputMode === 'appliances'
                  ? `${tr('Разом за відключення:', 'Итого за отключение:')} ${engineerCalc.totalEnergyNeededKwh} ${tr('кВт·год', 'кВт·ч')}`
                  : `${tr('Потреба за резервом:', 'Потребность на резерв:')} ${sizing.usableEnergyNeededKwh} ${tr('кВт·год', 'кВт·ч')}`}
              </span>
            </div>

            {/* 4 Key KPI Tiles */}
            {inputMode === 'appliances' ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 flex items-center gap-1 mb-1">
                    <Cpu className="w-3 h-3 text-[#fbbf24]" />
                    {tr('Інвертор', 'Инвертор')}
                  </div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {engineerCalc.recommendedInverterKw} кВт ({engineerCalc.recommendedPhases}Ф)
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5 tabular-nums">
                    {tr('пік:', 'пик:')} {(engineerCalc.simultaneousPeakW / 1000).toFixed(1)} кВт
                  </div>
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 flex items-center gap-1 mb-1">
                    <BatteryCharging className="w-3 h-3 text-emerald-300" />
                    {tr('Батарея LiFePO4', 'Батарея LiFePO4')}
                  </div>
                  <div className="font-mono text-lg font-extrabold text-emerald-300 tabular-nums">
                    {engineerCalc.recommendedBatteryTier.nominalKwh} {tr('кВт·год', 'кВт·ч')}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5 tabular-nums">
                    {tr('корисно', 'полезно')} ~{(engineerCalc.recommendedBatteryTier.usableWh / 1000).toFixed(1)} {tr('кВт·год', 'кВт·ч')}
                  </div>
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">
                    {tr('Тривалі + цикли', 'Длит. + циклы')}
                  </div>
                  <div className="font-mono text-base font-extrabold text-white tabular-nums">
                    {((engineerCalc.continuousWh + engineerCalc.shortCycleWh) / 1000).toFixed(2)} {tr('кВт·год', 'кВт·ч')}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5 font-mono tabular-nums">
                    +{Math.round(engineerCalc.inverterIdleWh)} {tr('Вт·год х.х.', 'Вт·ч х.х.')}
                  </div>
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">
                    {tr('Бюджет системи', 'Бюджет системы')}
                  </div>
                  <div className="font-mono text-base font-extrabold text-[#fbbf24] tabular-nums leading-tight">
                    ~{formatPlainUah(activeEstimateUah)}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5 font-mono">
                    ~${activeEstimateUsd.toLocaleString('uk-UA')}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">{tr('Ємність АКБ', 'Ёмкость АКБ')}</div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {sizing.recommendedCapacityKwh} {tr('кВт·год', 'кВт·ч')}
                  </div>
                  {sizing.primaryBattery && (
                    <div className="text-[10px] text-sky-200/85 mt-0.5 truncate">{sizing.primaryBattery.brand}</div>
                  )}
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">{tr('Корисна енергія', 'Полезная энергия')}</div>
                  <div className="font-mono text-lg font-extrabold text-emerald-300 tabular-nums">
                    {sizing.usableCapacityKwh} {tr('кВт·год', 'кВт·ч')}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5">90% DoD</div>
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">{tr('Модулі в збірці', 'Модули в сборке')}</div>
                  <div className="font-mono text-lg font-extrabold text-sky-200 tabular-nums">
                    {sizing.recommendedModules} × {primaryOption ? primaryOption.moduleKwh : 5}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5">6000+ {tr('циклів', 'циклов')}</div>
                </div>

                <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3">
                  <div className="text-[10.5px] text-sky-100/85 mb-1">{tr('Повна ціна', 'Полная цена')}</div>
                  <div className="font-mono text-base font-extrabold text-[#fbbf24] tabular-nums leading-tight">
                    ~{formatUahFromUsd(sizing.estimatedCostUsd, usdUahRate)}
                  </div>
                  <div className="text-[10px] text-sky-200/85 mt-0.5 font-mono">
                    ~${sizing.estimatedCostUsd.toLocaleString('uk-UA')}
                  </div>
                </div>
              </div>
            )}

            {/* Empty Appliance Selection Prompt */}
            {inputMode === 'appliances' && !hasActiveAppliances && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-300/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
                <AlertTriangle className="w-4 h-4 text-[#fbbf24] shrink-0 mt-0.5" />
                <span>
                  {tr(
                    'Зараз не обрано жодного приладу — нижче показано мінімальну базову систему (5.12 кВт·год). Додайте потрібні прилади ліворуч для точного розрахунку.',
                    'Сейчас не выбрано ни одного прибора — показана минимальная базовая система (5.12 кВт·ч). Добавьте нужные приборы слева для точного расчёта.',
                  )}
                </span>
              </div>
            )}

            {/* Engineer 3-Phase Balance Warning if applicable */}
            {inputMode === 'appliances' && hasActiveAppliances && engineerCalc.phaseBalanceWarning && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-300/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
                <AlertTriangle className="w-4 h-4 text-[#fbbf24] shrink-0 mt-0.5" />
                <span>
                  {tr(
                    `3-фазний інвертор ${engineerCalc.recommendedInverterKw} кВт видає до ~${perPhaseMaxKw} кВт на одну фазу: потужні прилади (чайник 2 кВт, бойлер, духовка) розподіляються інженером по різних фазах у щиті.`,
                    `3-фазный инвертор ${engineerCalc.recommendedInverterKw} кВт выдаёт до ~${perPhaseMaxKw} кВт на фазу: мощные приборы (чайник 2 кВт, бойлер, духовка) распределяются инженером по разным фазам в щите.`,
                  )}
                </span>
              </div>
            )}

            {/* Oschadbank 0% State Credit Module */}
            {creditPlan.eligible && (
              <div className="rounded-xl bg-white/10 border border-sky-200/25 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-extrabold text-[#fbbf24] uppercase tracking-wide">
                      {tr('Держпрограма Ощадбанк 0% («Моя енергонезалежність»)', 'Госпрограмма Ощадбанк 0% («Моя энергонезависимость»)')}
                    </div>
                    <div className="font-mono text-2xl sm:text-[26px] font-extrabold text-white tabular-nums mt-0.5">
                      {tr('Від', 'От')} {creditPlan.year1MonthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                      <span className="text-xs font-semibold text-emerald-300 ml-2">
                        {tr(`0% у 1-й рік · ${creditTermMonths} міс.`, `0% в 1-й год · ${creditTermMonths} мес.`)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Term & Compensation Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10.5px] text-sky-100/80 mr-1">{tr('Строк:', 'Срок:')}</span>
                    {OSCHAD_TERM_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCreditTermMonths(m)}
                        className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                          creditTermMonths === m
                            ? 'bg-[#f59e0b] text-[#07213e]'
                            : 'bg-[#07213e]/65 text-sky-100 hover:bg-[#07213e]'
                        }`}
                      >
                        {m} {tr('міс', 'мес')}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[10.5px] text-sky-100/80 mr-1">{tr('Компенсація:', 'Компенсация:')}</span>
                    {OSCHAD_STATE_COMPENSATION_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setStateCompensationPct(pct)}
                        className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                          stateCompensationPct === pct
                            ? 'bg-emerald-400 text-[#061c36]'
                            : 'bg-[#07213e]/65 text-sky-100 hover:bg-[#07213e]'
                        }`}
                      >
                        {pct === 0 ? tr('Ні', 'Нет') : `-${pct}%`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Stepped Rate Breakdown (0% -> 5% -> 7% -> UIRD+7%) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-lg bg-[#07213e]/55 border border-sky-200/15 px-2.5 py-1.5">
                    <div className="text-[10px] text-sky-200/80">{tr('1-й рік (0%)', '1-й год (0%)')}</div>
                    <div className="font-mono font-extrabold text-emerald-300 tabular-nums">
                      {formatPlainUah(creditPlan.year1MonthlyUah)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#07213e]/55 border border-sky-200/15 px-2.5 py-1.5">
                    <div className="text-[10px] text-sky-200/80">{tr('2-й рік (5%)', '2-й год (5%)')}</div>
                    <div className="font-mono font-bold text-white tabular-nums">
                      {creditPlan.year2MonthlyUah > 0 ? formatPlainUah(creditPlan.year2MonthlyUah) : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#07213e]/55 border border-sky-200/15 px-2.5 py-1.5">
                    <div className="text-[10px] text-sky-200/80">{tr('3-й рік (7%)', '3-й год (7%)')}</div>
                    <div className="font-mono font-bold text-white tabular-nums">
                      {creditPlan.year3MonthlyUah > 0 ? formatPlainUah(creditPlan.year3MonthlyUah) : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#07213e]/55 border border-sky-200/15 px-2.5 py-1.5">
                    <div className="text-[10px] text-sky-200/80">{tr('Комісія 1.5%', 'Комиссия 1.5%')}</div>
                    <div className="font-mono font-bold text-sky-100 tabular-nums">
                      {formatPlainUah(creditPlan.oneTimeCommissionUah)}
                    </div>
                  </div>
                </div>

                {(creditPlan.overMaxLimit || stateCompensationPct > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-100 pt-1">
                    {creditPlan.overMaxLimit && (
                      <span>
                        {tr('Власний внесок понад ліміт 480 тис. ₴:', 'Собственный взнос свыше лимита 480 тыс. ₴:')}{' '}
                        <strong className="font-mono text-[#fbbf24]">
                          {formatPlainUah(creditPlan.overLimitDownPaymentUah)}
                        </strong>
                      </span>
                    )}
                    {stateCompensationPct > 0 && (
                      <span className="text-emerald-300 font-semibold">
                        {tr(`Держкомпенсація ${stateCompensationPct}% тіла:`, `Госкомпенсация ${stateCompensationPct}% тела:`)}{' '}
                        <strong className="font-mono">-{formatPlainUah(creditPlan.stateCompensationAmountUah)}</strong>
                      </span>
                    )}
                  </div>
                )}
                <div className="pt-1 border-t border-white/10 text-right">
                  <a
                    href="/credit-terms"
                    onClick={(e) => {
                      if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        onNavigateCreditTerms();
                      }
                    }}
                    className="text-[11px] font-bold text-sky-200 hover:text-white underline decoration-sky-300/50"
                  >
                    {tr('Повні умови розстрочки та попередження банку →', 'Полные условия рассрочки и предупреждения банка →')}
                  </a>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-sky-200/15">
            <span className="text-xs text-sky-100/85 inline-flex items-center gap-1.5 max-w-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              {tr(
                'Офіційний рахунок-фактура та специфікація під вимоги Ощадбанку — без застави.',
                'Официальный счёт-фактура и спецификация под требования Ощадбанка — без залога.',
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                const activeContinuous = continuousSelections
                  .filter((s) => s.qty > 0)
                  .map((s) => {
                    const spec = ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === s.id);
                    return spec ? `${tr(spec.nameUk, spec.nameRu)} ×${s.qty} (${s.hours} год)` : null;
                  })
                  .filter(Boolean)
                  .join(', ');

                const activeShort = shortCycleSelections
                  .filter((s) => s.cycles > 0)
                  .map((s) => {
                    const spec = ENGINEER_SHORT_CYCLE_APPLIANCES.find((a) => a.id === s.id);
                    return spec ? `${tr(spec.nameUk, spec.nameRu)} (${s.cycles} циклів)` : null;
                  })
                  .filter(Boolean)
                  .join(', ');

                const summaryNote = [
                  inputMode === 'appliances'
                    ? `${tr('Інженерний розрахунок приладів', 'Инженерный расчёт приборов')}: ${engineerCalc.recommendedInverterKw} кВт (${engineerCalc.recommendedPhases}Ф) + АКБ ${engineerCalc.recommendedBatteryTier.nominalKwh} кВт·год`
                    : `${tr('Добове споживання', 'Суточное потребление')}: ${sizing.safeDailyKwh} кВт·год/день (${sizing.safeBackupHours} год) -> АКБ ${sizing.recommendedCapacityKwh} кВт·год`,
                  creditPlan.eligible
                    ? `${tr('Розстрочка Ощадбанк', 'Рассрочка Ощадбанк')}: ${creditTermMonths} міс., платіж 1-й рік 0% — ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс${creditPlan.overMaxLimit ? `, ${tr('внесок понад 480к', 'взнос свыше 480к')}: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)}` : ''}`
                    : '',
                  activeContinuous ? `${tr('Тривалі прилади', 'Длительные приборы')}: ${activeContinuous}` : '',
                  activeShort ? `${tr('Короткі цикли', 'Короткие циклы')}: ${activeShort}` : '',
                ]
                  .filter(Boolean)
                  .join('\n');

                track({ name: 'cta_click', placement: 'section', scenario: 'backup' });
                markTracked({ submitted: true });
                onOpenLeadModal(
                  inputMode === 'appliances'
                    ? `Розстрочка 0% (${creditTermMonths} міс.): ${engineerCalc.recommendedInverterKw} кВт + АКБ ${engineerCalc.recommendedBatteryTier.nominalKwh} кВт·год`
                    : `Розстрочка 0% АКБ LiFePO4: ${sizing.recommendedCapacityKwh} кВт·год (${creditTermMonths} міс.)`,
                  activeEstimateUsd,
                  'section',
                  summaryNote,
                );
              }}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Zap className="w-4 h-4 shrink-0" />
              {tr('Оформити у розстрочку 0%', 'Оформить в рассрочку 0%')}
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>

      {/* Matched Catalog Equipment */}
      {matchedCards.length > 0 && (
        <div>
          <div className="ec-glass-plate rounded-2xl px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-[#07213e]">
              {inputMode === 'appliances'
                ? tr('Підібране обладнання зі складу під ваш розрахунок', 'Подобранное оборудование со склада под ваш расчёт')
                : tr('Рекомендовані LiFePO4 акумулятори з каталогу під', 'Рекомендуемые LiFePO4 аккумуляторы из каталога под')}{' '}
              <span className="text-[#0b66b2]">
                {inputMode === 'appliances'
                  ? `${engineerCalc.recommendedInverterKw} кВт + ${engineerCalc.recommendedBatteryTier.nominalKwh} кВт·год`
                  : `${sizing.recommendedCapacityKwh} ${tr('кВт·год', 'кВт·ч')}`}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateShop(inputMode === 'appliances' ? 'kits' : 'batteries')}
              className="text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
            >
              {tr('Усі рішення в каталозі →', 'Все решения в каталоге →')}
            </button>
          </div>

          <div className={gridClass}>
            {matchedCards.map(({ label, product, badgeText }) => (
              <div key={`calc-card-${product.id}`} className="flex flex-col gap-2">
                <div className="ec-glass-plate rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#07213e] truncate">{label}</span>
                  <span className="text-[#0b66b2] font-mono font-extrabold shrink-0">{badgeText}</span>
                </div>
                <ProductCard
                  usdUahRate={usdUahRate}
                  product={product}
                  onSelect={onSelectProduct}
                  onQuickView={onQuickViewProduct}
                  isWishlisted={wishlistIds.includes(product.id)}
                  onToggleWishlist={onToggleWishlist}
                  isCompared={compareIds.includes(product.id)}
                  onToggleCompare={onToggleCompare}
                  onAddToCart={onAddToCart}
                  onCalculatePayback={onCalculatePayback}
                  onNavigateCreditTerms={onNavigateCreditTerms}
                  onRequestQuote={(p) =>
                    onOpenLeadModal(
                      `Розстрочка 0% (${creditTermMonths} міс.): ${p.title}`,
                      p.price,
                      'section',
                    )
                  }
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
