import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Cable,
  CalendarRange,
  CheckCircle2,
  Home,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Warehouse,
  X,
} from 'lucide-react';
import type { Product } from '../types.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import {
  applyEquipmentReplacement,
  computeSystem3DRecommendation,
  createInitialLoadStates,
  getCatalogReplacementOptions,
  getSystemProtectionScheme,
  SEASON_PROFILES_3D,
  simulateFacilitySystem,
  type ActiveFacilityLoadState,
  type EquipmentReplacementPatch,
  type FacilityMode3D,
  type Season3D,
  type ShieldElementId,
  type System3DConfig,
  type SystemNode3DId,
} from '../lib/system3dSimulation.ts';
import { lazyWithRetry } from '../lib/lazyWithRetry.ts';

const System3DVisualizerCanvas = lazyWithRetry(
  () => import('./System3DVisualizerCanvas.tsx').then((m) => ({ default: m.System3DVisualizerCanvas })),
  { componentName: 'System3DVisualizerCanvas' },
);

export interface System3DVisualizerModalProps {
  open: boolean;
  config: System3DConfig;
  products?: Product[];
  usdUahRate?: number | null;
  onClose: () => void;
  onRequestQuote?: (summary: string) => void;
}

type InspectorTab = 'consumers' | 'scheme' | 'seasons';
type SwapTargetType = 'inverter' | 'battery' | 'panels' | null;

export function System3DVisualizerModal({
  open,
  config,
  products = [],
  usdUahRate = 42,
  onClose,
  onRequestQuote,
}: System3DVisualizerModalProps) {
  const [facilityMode, setFacilityMode] = useState<FacilityMode3D>(config.facilityMode);
  const [season, setSeason] = useState<Season3D>('summer');
  const [selectedHour, setSelectedHour] = useState<number>(13);
  const [blackout, setBlackout] = useState<boolean>(false);
  const [selectedNodeId, setSelectedNodeId] = useState<SystemNode3DId | null>(null);
  const [selectedShieldElementId, setSelectedShieldElementId] = useState<ShieldElementId | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('consumers');
  const [localConfig, setLocalConfig] = useState<System3DConfig>(config);
  const [hasCustomEdits, setHasCustomEdits] = useState<boolean>(false);
  const [swapTarget, setSwapTarget] = useState<SwapTargetType>(null);
  const [swapQuery, setSwapQuery] = useState<string>('');

  const [homeLoadStates, setHomeLoadStates] = useState<Record<string, ActiveFacilityLoadState>>(() =>
    createInitialLoadStates('home', config.monthlyKwh),
  );
  const [warehouseLoadStates, setWarehouseLoadStates] = useState<Record<string, ActiveFacilityLoadState>>(() =>
    createInitialLoadStates('warehouse', config.monthlyKwh),
  );

  const wasOpenRef = useRef(false);

  // Sync facility default, equipment & load presets strictly on the closed -> open transition
  // so parent re-renders (e.g. timers, FX updates) never collapse pickers or overwrite swaps.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setFacilityMode(config.facilityMode);
    setLocalConfig(config);
    setHasCustomEdits(false);
    setSwapTarget(null);
    setSwapQuery('');
    setHomeLoadStates(createInitialLoadStates('home', config.monthlyKwh));
    setWarehouseLoadStates(createInitialLoadStates('warehouse', config.monthlyKwh));
    setSelectedNodeId(null);
    setSelectedShieldElementId(null);
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeLoadStates = facilityMode === 'warehouse' ? warehouseLoadStates : homeLoadStates;
  const setActiveLoadStates =
    facilityMode === 'warehouse' ? setWarehouseLoadStates : setHomeLoadStates;

  const effectiveConfig = useMemo<System3DConfig>(
    () => ({
      ...localConfig,
      facilityMode,
    }),
    [localConfig, facilityMode],
  );

  const protectionScheme = useMemo(
    () => getSystemProtectionScheme(effectiveConfig),
    [effectiveConfig],
  );

  const simulation = useMemo(
    () =>
      simulateFacilitySystem({
        config: effectiveConfig,
        facilityMode,
        season,
        selectedHour,
        blackout,
        loadStates: activeLoadStates,
      }),
    [effectiveConfig, facilityMode, season, selectedHour, blackout, activeLoadStates],
  );

  const recommendation = useMemo(
    () =>
      computeSystem3DRecommendation({
        config: effectiveConfig,
        simulation,
        outageHours: effectiveConfig.outageHours,
        products,
        usdUahRate,
      }),
    [effectiveConfig, simulation, products, usdUahRate],
  );

  const catalogOptions = useMemo(
    () => getCatalogReplacementOptions(products, effectiveConfig, usdUahRate),
    [products, effectiveConfig, usdUahRate],
  );

  if (!open) return null;

  const isRussian = getActiveLocale() === 'ru';
  const formatProductTitle = (p: Product | null | undefined, fallback: string) =>
    p ? (isRussian ? p.titleRu ?? localizeCatalogText(p.title) : p.title) : fallback;

  const handlePatchEquipment = (patch: EquipmentReplacementPatch) => {
    setLocalConfig((prev) => applyEquipmentReplacement(prev, patch, usdUahRate));
    setHasCustomEdits(true);
  };

  const handleApplyRecommendation = () => {
    setLocalConfig({
      ...recommendation.suggestedConfig,
      facilityMode,
    });
    setHasCustomEdits(true);
    setSwapTarget(null);
  };

  const handleResetToCalculator = () => {
    setLocalConfig({ ...config, facilityMode });
    setHasCustomEdits(false);
    setSwapTarget(null);
  };

  const updateLoadState = (id: string, patch: Partial<ActiveFacilityLoadState>) => {
    setActiveLoadStates((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: { ...cur, ...patch },
      };
    });
  };

  const pt = simulation.selectedHourPoint;
  const maxChartKw = Math.max(
    1,
    ...simulation.hourly.map((h) => Math.max(h.pvKw, h.loadKw)),
  );

  const nodeTitleMap: Record<SystemNode3DId, { uk: string; ru: string }> = {
    panels: { uk: 'Сонячне поле PV + УЗІП DC', ru: 'Солнечное поле PV + УЗИП DC' },
    inverter: { uk: 'Гібридний інвертор', ru: 'Гибридный инвертор' },
    battery: { uk: 'Акумуляторний банк LiFePO4', ru: 'Аккумуляторный банк LiFePO4' },
    shield: { uk: 'Щит захисту, автоматів і АВР', ru: 'Щит защиты, автоматов и АВР' },
    grid: { uk: 'Зовнішня мережа та лічильник Net Billing', ru: 'Внешняя сеть и счётчик Net Billing' },
    facility: {
      uk: facilityMode === 'warehouse' ? 'Бізнес-обʼєкт: Склад' : 'Житловий обʼєкт: Дім',
      ru: facilityMode === 'warehouse' ? 'Бизнес-объект: Склад' : 'Жилой объект: Дом',
    },
  };

  const modalNode = (
    <div
      id="system-3d-visualizer-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-3d-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-[120] bg-[#04111f]/85 flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ec-modal-surface-dark w-full max-w-[1400px] h-[calc(100dvh-1rem)] sm:h-[calc(100dvh-2rem)] rounded-2xl border text-white shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Engineering Modal Header */}
        <div className="ec-modal-header-dark flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-sky-300/20 shrink-0">
          <div className="min-w-0">
            <h2
              id="system-3d-modal-title"
              className="text-sm sm:text-base font-extrabold text-white leading-snug break-words"
            >
              {tr('3D-модель обраної системи, електричної схеми та споживачів', '3D-модель выбранной системы, электрической схемы и потребителей')}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-sky-200/90 tabular-nums">
              {effectiveConfig.includeInverter && (
                <span>
                  {tr('Інвертор', 'Инвертор')} {effectiveConfig.recommendedInverterKw} кВт ({effectiveConfig.phases}Ф)
                </span>
              )}
              {effectiveConfig.includeBattery && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    АКБ {effectiveConfig.recommendedBatteryKwh} {tr('кВт·год', 'кВт·ч')}
                  </span>
                </>
              )}
              {effectiveConfig.includePanels && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    PV {effectiveConfig.recommendedPanelsKw} кВт ({effectiveConfig.panelsCount} × {effectiveConfig.panelWatts} Вт)
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 font-bold">
                ~{effectiveConfig.totalCostUah.toLocaleString('uk-UA')} ₴
              </span>
              {hasCustomEdits && (
                <button
                  type="button"
                  onClick={handleResetToCalculator}
                  className="ml-1 inline-flex items-center gap-1 rounded bg-white/10 hover:bg-white/20 px-1.5 py-0.5 text-[10px] font-sans font-bold text-sky-100 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  {tr('Скинути підбір', 'Сбросить подбор')}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Object Switcher: Home vs Warehouse */}
            <div
              role="group"
              aria-label={tr('Тип обʼєкта', 'Тип объекта')}
              className="inline-flex items-center p-1 rounded-lg bg-white/10 border border-white/15"
            >
              <button
                id="visualizer-facility-home"
                type="button"
                onClick={() => setFacilityMode('home')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  facilityMode === 'home'
                    ? 'bg-white text-[#07213e] shadow-xs'
                    : 'text-sky-100 hover:text-white'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>{tr('Дім (таблиця)', 'Дом (таблица)')}</span>
              </button>
              <button
                id="visualizer-facility-warehouse"
                type="button"
                onClick={() => setFacilityMode('warehouse')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  facilityMode === 'warehouse'
                    ? 'bg-[#f59e0b] text-[#07213e] shadow-xs'
                    : 'text-sky-100 hover:text-white'
                }`}
              >
                <Warehouse className="w-3.5 h-3.5" />
                <span>{tr('Бізнес · Склад', 'Бизнес · Склад')}</span>
              </button>
            </div>

            {/* 4 Seasons Switcher */}
            <div
              role="group"
              aria-label={tr('Пора року', 'Время года')}
              className="inline-flex items-center p-1 rounded-lg bg-white/10 border border-white/15"
            >
              {(['winter', 'spring', 'summer', 'autumn'] as Season3D[]).map((sKey) => {
                const prof = SEASON_PROFILES_3D[sKey];
                const active = season === sKey;
                return (
                  <button
                    key={sKey}
                    id={`visualizer-season-${sKey}`}
                    type="button"
                    onClick={() => setSeason(sKey)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#0b66b2] text-white shadow-xs'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    {tr(prof.labelUk, prof.labelRu)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Закрити 3D-модель', 'Закрыть 3D-модель')}
              className="w-9 h-9 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Body: 3D Viewport (left) + Structured Engineering Inspector (right) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* 3D Viewport */}
          <div className="lg:col-span-7 xl:col-span-8 min-h-[380px] lg:min-h-0 relative">
            <Suspense
              fallback={
                <div className="w-full h-full min-h-[380px] flex items-center justify-center bg-[#061830] text-sky-200/80 text-xs font-bold">
                  {tr('Завантаження 3D-візуалізатора…', 'Загрузка 3D-визуализатора…')}
                </div>
              }
            >
              <System3DVisualizerCanvas
                config={effectiveConfig}
                facilityMode={facilityMode}
                season={season}
                selectedHour={selectedHour}
                blackout={blackout}
                selectedNodeId={selectedNodeId}
                selectedShieldElementId={selectedShieldElementId}
                simulation={simulation}
                loadStates={activeLoadStates}
                onSelectNode={(id) => {
                  setSelectedNodeId(id);
                  if (id !== 'shield') {
                    setSelectedShieldElementId(null);
                  }
                  if (id === 'inverter' || id === 'battery' || id === 'panels') {
                    setActiveTab('scheme');
                    setSwapTarget(id);
                    setSwapQuery('');
                  } else if (id === 'shield') {
                    setActiveTab('scheme');
                    setSwapTarget(null);
                  } else if (id === 'facility') {
                    setActiveTab('consumers');
                  }
                }}
                onSelectShieldElement={(elId) => {
                  setSelectedShieldElementId(elId);
                  if (elId) {
                    setSelectedNodeId('shield');
                    setActiveTab('scheme');
                    setSwapTarget(null);
                  }
                }}
                onChangeHour={setSelectedHour}
                onToggleBlackout={() => setBlackout((v) => !v)}
              />
            </Suspense>
          </div>

          {/* Right Engineering Inspector */}
          <div className="ec-modal-surface lg:col-span-5 xl:col-span-4 text-[#07213e] border-t lg:border-t-0 lg:border-l border-sky-200/60 flex flex-col min-h-0">
            {/* Live Telemetry 4-Tile Strip */}
            <div className="p-3.5 sm:p-4 bg-white/55 border-b border-sky-200/70 shrink-0 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                  <div className="text-[10.5px] font-bold text-slate-500">
                    {tr('Генерація / Навант.', 'Генерация / Нагр.')} ({String(selectedHour).padStart(2, '0')}:00)
                  </div>
                  <div className="font-mono text-sm font-extrabold text-[#07213e] tabular-nums mt-0.5">
                    <span className="text-amber-600">{pt.pvKw.toFixed(1)}</span>
                    {' / '}
                    <span className="text-[#0b66b2]">{pt.loadKw.toFixed(1)} кВт</span>
                  </div>
                </div>

                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                  <div className="text-[10.5px] font-bold text-slate-500">
                    {tr('Споживання за добу', 'Потребление за сутки')}
                  </div>
                  <div className="font-mono text-sm font-extrabold text-[#07213e] tabular-nums mt-0.5">
                    {simulation.totalDailyLoadKwh} {tr('кВт·год', 'кВт·ч')}
                    <span className="text-[11px] text-slate-500 font-semibold ml-1">
                      ({tr('пік', 'пик')} {simulation.peakSimultaneousLoadKw})
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                  <div className="text-[10.5px] font-bold text-slate-500">
                    {tr('АКБ / Інвертор', 'АКБ / Инвертор')}
                  </div>
                  <div className="font-mono text-sm font-extrabold text-[#07213e] tabular-nums mt-0.5">
                    {effectiveConfig.includeBattery ? `${pt.batterySocPct}% (${simulation.autonomyHoursAtSelectedLoad}${tr('г', 'ч')})` : '—'}
                    <span className={`ml-1.5 text-[11px] ${simulation.breakerWarning ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {simulation.inverterLoadPct}%
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                  <div className="text-[10.5px] font-bold text-slate-500">
                    {tr('Сезон', 'Сезон')}: {tr(simulation.season.labelUk, simulation.season.labelRu)}
                  </div>
                  <div className="font-mono text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    {simulation.dailyCoveragePct}% · ~{simulation.dailySavingsUah} ₴/{tr('д', 'д')}
                  </div>
                </div>
              </div>

              {simulation.breakerWarning && (
                <div className="flex items-center gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 text-[11px] font-bold text-rose-800">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                  <span>
                    {tr(
                      `Поточне навантаження (${pt.loadKw.toFixed(1)} кВт) близьке до межі інвертора/автомата — зменшіть активні групи або скористайтесь автопідбором.`,
                      `Текущая нагрузка (${pt.loadKw.toFixed(1)} кВт) близка к пределу инвертора/автомата — уменьшите активные группы или примените автоподбор.`,
                    )}
                  </span>
                </div>
              )}

              {/* Compact Smart Recommendation & Auto-Pick Strip */}
              <div
                id="visualizer-recommendation-box"
                className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                  recommendation.status === 'upgrade_needed'
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : recommendation.status === 'resize_recommended'
                      ? 'bg-sky-50 border-sky-300 text-[#07213e]'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
                    {recommendation.status === 'optimal' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span className="leading-snug break-words">
                      {tr(recommendation.headlineUk, recommendation.headlineRu)}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-700 leading-snug break-words mt-0.5 tabular-nums">
                    {tr('Підбір:', 'Подбор:')} {recommendation.recommendedInverterKw} кВт ({recommendation.recommendedPhases}Ф) · АКБ {recommendation.recommendedBatteryKwh} {tr('кВт·год', 'кВт·ч')} · PV {recommendation.recommendedPanelsKw} кВт (~{recommendation.estimatedTotalUah.toLocaleString('uk-UA')} ₴)
                  </div>
                </div>
                <button
                  id="visualizer-apply-recommendation-btn"
                  type="button"
                  onClick={handleApplyRecommendation}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] text-white text-[11px] font-extrabold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{tr('Автопідбір', 'Автоподбор')}</span>
                </button>
              </div>

              {/* Inspector Navigation Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-200/80">
                {(
                  [
                    { id: 'consumers', icon: Building2, labelUk: 'Споживачі', labelRu: 'Потребители' },
                    { id: 'scheme', icon: ShieldCheck, labelUk: 'Обладнання і схема', labelRu: 'Оборудование и схема' },
                    { id: 'seasons', icon: CalendarRange, labelUk: 'Сезони · 24 год', labelRu: 'Сезоны · 24 ч' },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] sm:text-[11.5px] font-bold leading-tight text-center transition-colors cursor-pointer ${
                        active ? 'bg-white text-[#07213e] shadow-xs' : 'text-slate-600 hover:text-[#07213e]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr(t.labelUk, t.labelRu)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Inspector Tab Content */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
              {activeTab === 'consumers' && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600 pb-1 border-b border-slate-100">
                    <span className="font-bold text-[#07213e]">
                      {facilityMode === 'warehouse'
                        ? tr('Типові споживачі бізнес-складу', 'Типовые потребители бизнес-склада')
                        : tr('Споживачі дому з інженерної таблиці', 'Потребители дома из инженерной таблицы')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveLoadStates(createInitialLoadStates(facilityMode, config.monthlyKwh))}
                      className="text-[11px] font-bold text-[#0b66b2] hover:underline cursor-pointer"
                    >
                      {tr('Скинути', 'Сбросить')}
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {simulation.loadBreakdown.map(({ item, enabled, qty, hoursPerDay, currentHourKw, dailyKwh }) => (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-3 transition-colors ${
                          enabled
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50 border-slate-200/60 opacity-65'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex items-start gap-2 cursor-pointer select-none min-w-0">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={(e) => updateLoadState(item.id, { enabled: e.target.checked })}
                              className="w-4 h-4 mt-0.5 rounded accent-[#0b66b2] cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-[#07213e] leading-snug">
                                {tr(item.nameUk, item.nameRu)}
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-slate-500 font-mono tabular-nums">
                                {item.breakerLabel} · {item.cableSpec}
                                {item.critical && (
                                  <span className="text-emerald-700 font-bold ml-1.5">
                                    · {tr('Критична', 'Критическая')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>

                          <div className="text-right font-mono shrink-0 tabular-nums">
                            <div className="text-xs font-extrabold text-[#0b66b2]">
                              {currentHourKw.toFixed(2)} кВт
                            </div>
                            <div className="text-[10.5px] text-slate-500">
                              {dailyKwh.toFixed(1)} {tr('кВт·г/д', 'кВт·ч/д')}
                            </div>
                          </div>
                        </div>

                        {enabled && (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 grid grid-cols-2 gap-3 text-[11px]">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-slate-600 font-semibold">
                                <span>{tr('К-сть', 'Кол-во')}</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={item.maxQty}
                                  value={qty}
                                  onChange={(e) =>
                                    updateLoadState(item.id, {
                                      qty: Math.max(1, Math.min(item.maxQty, Number(e.target.value) || 1)),
                                    })
                                  }
                                  className="w-12 rounded border border-slate-300 px-1.5 py-0.5 text-right font-mono font-bold text-[#07213e]"
                                />
                              </div>
                              <input
                                type="range"
                                min={1}
                                max={item.maxQty}
                                step={1}
                                value={qty}
                                onChange={(e) => updateLoadState(item.id, { qty: Number(e.target.value) })}
                                className="w-full ec-range-slider cursor-pointer"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-slate-600 font-semibold">
                                <span>{tr('Год/добу', 'Час/сут')}</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={24}
                                  value={hoursPerDay}
                                  onChange={(e) =>
                                    updateLoadState(item.id, {
                                      hoursPerDay: Math.max(1, Math.min(24, Number(e.target.value) || 1)),
                                    })
                                  }
                                  className="w-12 rounded border border-slate-300 px-1.5 py-0.5 text-right font-mono font-bold text-[#07213e]"
                                />
                              </div>
                              <input
                                type="range"
                                min={1}
                                max={24}
                                step={1}
                                value={hoursPerDay}
                                onChange={(e) =>
                                  updateLoadState(item.id, { hoursPerDay: Number(e.target.value) })
                                }
                                className="w-full ec-range-slider cursor-pointer"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {activeTab === 'scheme' && (
                <div className="space-y-3.5">
                  {selectedNodeId && (
                    <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10.5px] font-bold text-[#0b66b2]">
                          {tr('Виділений вузол на 3D-сцені', 'Выделенный узел на 3D-сцене')}
                        </div>
                        <div className="text-xs font-extrabold text-[#07213e]">
                          {tr(nodeTitleMap[selectedNodeId].uk, nodeTitleMap[selectedNodeId].ru)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(null)}
                        className="text-xs font-bold text-[#0b66b2] hover:underline cursor-pointer"
                      >
                        {tr('Огляд усіх', 'Обзор всех')}
                      </button>
                    </div>
                  )}

                  {/* Engineering Analysis & 1-Click Auto-Selection Card */}
                  <div className="rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#07213e]">
                        <Sparkles className="w-3.5 h-3.5 text-[#0b66b2]" />
                        {tr('Інженерна рекомендація під обраних споживачів', 'Инженерная рекомендация под выбранных потребителей')}
                      </span>
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-700 list-disc pl-4 leading-snug">
                      {(isRussian ? recommendation.reasonsRu : recommendation.reasonsUk).map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10.5px] font-mono text-slate-600">
                        {recommendation.matchedInverter
                          ? formatProductTitle(recommendation.matchedInverter, `${recommendation.recommendedInverterKw} кВт`)
                          : `${recommendation.recommendedInverterKw} кВт (${recommendation.recommendedPhases}Ф)`}
                      </span>
                      <button
                        type="button"
                        onClick={handleApplyRecommendation}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] text-white text-[11px] font-extrabold cursor-pointer transition-colors"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{tr('Застосувати підбір до 3D', 'Применить подбор к 3D')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Equipment Cards with Replace & Custom Sizing */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#07213e]">
                        <Layers className="w-3.5 h-3.5 text-[#0b66b2]" />
                        <span>{tr('Елементи системи (заміна та налаштування)', 'Элементы системы (замена и настройка)')}</span>
                      </div>
                    </div>

                    {/* 1. INVERTER CARD + SWAP PICKER */}
                    <div
                      className={`rounded-xl border p-3 transition-colors space-y-2.5 ${
                        effectiveConfig.includeInverter
                          ? selectedNodeId === 'inverter'
                            ? 'border-[#0b66b2] bg-sky-50/70'
                            : 'border-slate-200 bg-white'
                          : 'border-slate-200/70 bg-slate-50 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId('inverter')}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-extrabold text-[#07213e] leading-snug">
                            {tr('1. Інвертор', '1. Инвертор')}:{' '}
                            {formatProductTitle(
                              effectiveConfig.matchedInverter,
                              `${effectiveConfig.recommendedInverterKw} кВт (${effectiveConfig.phases}Ф)`,
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {effectiveConfig.includeInverter
                              ? `${effectiveConfig.recommendedInverterKw} кВт · ${effectiveConfig.phases}Ф ${effectiveConfig.phases === 3 ? '400V' : '230V'}`
                              : tr('Вимкнено на сцені', 'Отключён на сцене')}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            id="swap-open-inverter"
                            type="button"
                            onClick={() => {
                              setSwapQuery('');
                              setSwapTarget((cur) => (cur === 'inverter' ? null : 'inverter'));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[#0b66b2] text-[10.5px] font-extrabold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{tr('Замінити', 'Заменить')}</span>
                          </button>
                          <button
                            id="swap-toggle-inverter"
                            type="button"
                            onClick={() => handlePatchEquipment({ includeInverter: !effectiveConfig.includeInverter })}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-extrabold cursor-pointer ${
                              effectiveConfig.includeInverter
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {effectiveConfig.includeInverter ? tr('Увімкн.', 'Вкл.') : tr('Вимкн.', 'Выкл.')}
                          </button>
                        </div>
                      </div>

                      {effectiveConfig.includeInverter && (
                        <div className="pt-2 border-t border-slate-100 grid grid-cols-12 gap-2 items-center text-[11px]">
                          <div className="col-span-7 space-y-1">
                            <div className="flex justify-between font-semibold text-slate-600">
                              <span>{tr('Потужність', 'Мощность')}</span>
                              <span className="font-mono font-bold text-[#07213e]">{effectiveConfig.recommendedInverterKw} кВт</span>
                            </div>
                            <input
                              type="range"
                              min={3}
                              max={50}
                              step={1}
                              value={Math.min(50, Math.round(effectiveConfig.recommendedInverterKw))}
                              onChange={(e) => handlePatchEquipment({ recommendedInverterKw: Number(e.target.value) })}
                              className="w-full ec-range-slider cursor-pointer"
                            />
                          </div>
                          <div className="col-span-5 flex justify-end gap-1">
                            <button
                              id="swap-phase-1"
                              type="button"
                              onClick={() => handlePatchEquipment({ phases: 1 })}
                              className={`px-2 py-1 rounded text-[10.5px] font-bold cursor-pointer ${
                                effectiveConfig.phases === 1
                                  ? 'bg-[#0b66b2] text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              1Ф 230V
                            </button>
                            <button
                              id="swap-phase-3"
                              type="button"
                              onClick={() => handlePatchEquipment({ phases: 3 })}
                              className={`px-2 py-1 rounded text-[10.5px] font-bold cursor-pointer ${
                                effectiveConfig.phases === 3
                                  ? 'bg-[#0b66b2] text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              3Ф 400V
                            </button>
                          </div>
                        </div>
                      )}

                      {swapTarget === 'inverter' && (
                        <div id="swap-picker-inverter" className="pt-2 border-t border-sky-100 space-y-2">
                          <input
                            type="search"
                            value={swapQuery}
                            onChange={(e) => setSwapQuery(e.target.value)}
                            placeholder={tr('Пошук інвертора (Deye, SolaX, кВт)...', 'Поиск инвертора (Deye, SolaX, кВт)...')}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#07213e] focus:border-[#0b66b2] focus:outline-none"
                          />
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {catalogOptions.inverters
                              .filter((o) =>
                                !swapQuery.trim()
                                  ? true
                                  : `${o.product.title} ${o.product.brand} ${o.kw}`.toLowerCase().includes(swapQuery.trim().toLowerCase()),
                              )
                              .slice(0, 14)
                              .map((opt) => {
                                const isSelected = effectiveConfig.matchedInverter?.id === opt.product.id;
                                return (
                                  <button
                                    key={opt.product.id}
                                    type="button"
                                    onClick={() => {
                                      handlePatchEquipment({ inverterProduct: opt.product });
                                      setSwapTarget(null);
                                    }}
                                    className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'border-[#0b66b2] bg-sky-50'
                                        : 'border-slate-200 hover:border-sky-300 bg-white'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11.5px] font-bold text-[#07213e] leading-snug break-words">
                                        {formatProductTitle(opt.product, opt.product.title)}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-500">
                                        {opt.kw} кВт · {opt.phases}Ф · {opt.isHybrid ? tr('Гібрид', 'Гибрид') : tr('Мереж.', 'Сетев.')} · {opt.isHv ? 'HV' : 'LV'}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0 font-mono">
                                      <div className="text-[11px] font-extrabold text-[#0b66b2]">
                                        {opt.priceUah.toLocaleString('uk-UA')} ₴
                                      </div>
                                      <div className="text-[9.5px] text-emerald-700 font-bold">
                                        {isSelected ? tr('Обрано', 'Выбрано') : tr('Обрати', 'Выбрать')}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. BATTERY CARD + SWAP PICKER */}
                    <div
                      className={`rounded-xl border p-3 transition-colors space-y-2.5 ${
                        effectiveConfig.includeBattery
                          ? selectedNodeId === 'battery'
                            ? 'border-emerald-600 bg-emerald-50/70'
                            : 'border-slate-200 bg-white'
                          : 'border-slate-200/70 bg-slate-50 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId('battery')}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-extrabold text-[#07213e] leading-snug">
                            2. АКБ LiFePO4:{' '}
                            {formatProductTitle(
                              effectiveConfig.matchedBattery,
                              `${effectiveConfig.recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')}`,
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {effectiveConfig.includeBattery
                              ? `${effectiveConfig.batteryModules} ${tr('мод.', 'мод.')} · ${effectiveConfig.recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')}`
                              : tr('Вимкнено на сцені', 'Отключена на сцене')}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            id="swap-open-battery"
                            type="button"
                            onClick={() => {
                              setSwapQuery('');
                              setSwapTarget((cur) => (cur === 'battery' ? null : 'battery'));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10.5px] font-extrabold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{tr('Замінити', 'Заменить')}</span>
                          </button>
                          <button
                            id="swap-toggle-battery"
                            type="button"
                            onClick={() => handlePatchEquipment({ includeBattery: !effectiveConfig.includeBattery })}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-extrabold cursor-pointer ${
                              effectiveConfig.includeBattery
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {effectiveConfig.includeBattery ? tr('Увімкн.', 'Вкл.') : tr('Вимкн.', 'Выкл.')}
                          </button>
                        </div>
                      </div>

                      {effectiveConfig.includeBattery && (
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                          <div className="flex justify-between font-semibold text-slate-600">
                            <span>{tr('Модулів АКБ у стеку', 'Модулей АКБ в стеке')}</span>
                            <span className="font-mono font-bold text-[#07213e]">
                              {effectiveConfig.batteryModules} {tr('шт.', 'шт.')} ({effectiveConfig.recommendedBatteryKwh} {tr('кВт·год', 'кВт·ч')})
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={10}
                            step={1}
                            value={Math.max(1, Math.min(10, effectiveConfig.batteryModules || 1))}
                            onChange={(e) => handlePatchEquipment({ batteryModules: Number(e.target.value) })}
                            className="w-full ec-range-slider cursor-pointer"
                          />
                        </div>
                      )}

                      {swapTarget === 'battery' && (
                        <div id="swap-picker-battery" className="pt-2 border-t border-emerald-100 space-y-2">
                          <input
                            type="search"
                            value={swapQuery}
                            onChange={(e) => setSwapQuery(e.target.value)}
                            placeholder={tr('Пошук АКБ (Deye, Pylontech, SolaX)...', 'Поиск АКБ (Deye, Pylontech, SolaX)...')}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#07213e] focus:border-emerald-600 focus:outline-none"
                          />
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {catalogOptions.batteries
                              .filter((o) =>
                                !swapQuery.trim()
                                  ? true
                                  : `${o.product.title} ${o.product.brand} ${o.moduleKwh}`.toLowerCase().includes(swapQuery.trim().toLowerCase()),
                              )
                              .slice(0, 14)
                              .map((opt) => {
                                const isSelected = effectiveConfig.matchedBattery?.id === opt.product.id;
                                return (
                                  <button
                                    key={opt.product.id}
                                    type="button"
                                    onClick={() => {
                                      handlePatchEquipment({ batteryProduct: opt.product });
                                      setSwapTarget(null);
                                    }}
                                    className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'border-emerald-600 bg-emerald-50'
                                        : 'border-slate-200 hover:border-emerald-300 bg-white'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11.5px] font-bold text-[#07213e] leading-snug break-words">
                                        {formatProductTitle(opt.product, opt.product.title)}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-500">
                                        {opt.moduleKwh} {tr('кВт·год/мод.', 'кВт·ч/мод.')} ·{' '}
                                        {opt.voltageClass === 'HV'
                                          ? 'HV'
                                          : opt.voltageClass === '24V'
                                            ? 'LV 24/25.6V'
                                            : 'LV 48/51.2V'}{' '}
                                        ·{' '}
                                        <span className={opt.compatibleWithInverter ? 'text-emerald-700 font-bold' : 'text-amber-700'}>
                                          {opt.compatibleWithInverter
                                            ? tr('Сумісна', 'Совместима')
                                            : opt.incompatibilityReason === 'brand_mismatch'
                                              ? tr('Інший бренд', 'Другой бренд')
                                              : opt.incompatibilityReason === 'ongrid_inverter'
                                                ? tr('Мереж. інвертор', 'Сетев. инвертор')
                                                : opt.incompatibilityReason === 'slave_battery'
                                                  ? tr('Тільки Slave', 'Только Slave')
                                                  : tr('Інша напруга', 'Другое напряж.')}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0 font-mono">
                                      <div className="text-[11px] font-extrabold text-emerald-700">
                                        {opt.unitPriceUah.toLocaleString('uk-UA')} ₴
                                      </div>
                                      <div className="text-[9.5px] text-slate-600 font-bold">
                                        {isSelected ? tr('Обрано', 'Выбрано') : tr('Обрати', 'Выбрать')}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 3. SOLAR PANELS CARD + SWAP PICKER */}
                    <div
                      className={`rounded-xl border p-3 transition-colors space-y-2.5 ${
                        effectiveConfig.includePanels
                          ? selectedNodeId === 'panels'
                            ? 'border-amber-500 bg-amber-50/70'
                            : 'border-slate-200 bg-white'
                          : 'border-slate-200/70 bg-slate-50 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId('panels')}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-extrabold text-[#07213e] leading-snug">
                            {tr('3. Сонячні панелі', '3. Солнечные панели')}:{' '}
                            {formatProductTitle(effectiveConfig.matchedPanel, `${effectiveConfig.panelWatts} Вт`)}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {effectiveConfig.includePanels
                              ? `${effectiveConfig.panelsCount} ${tr('шт.', 'шт.')} × ${effectiveConfig.panelWatts} Вт = ${effectiveConfig.recommendedPanelsKw} кВт`
                              : tr('Вимкнено на сцені', 'Отключены на сцене')}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            id="swap-open-panels"
                            type="button"
                            onClick={() => {
                              setSwapQuery('');
                              setSwapTarget((cur) => (cur === 'panels' ? null : 'panels'));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10.5px] font-extrabold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{tr('Замінити', 'Заменить')}</span>
                          </button>
                          <button
                            id="swap-toggle-panels"
                            type="button"
                            onClick={() => handlePatchEquipment({ includePanels: !effectiveConfig.includePanels })}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-extrabold cursor-pointer ${
                              effectiveConfig.includePanels
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {effectiveConfig.includePanels ? tr('Увімкн.', 'Вкл.') : tr('Вимкн.', 'Выкл.')}
                          </button>
                        </div>
                      </div>

                      {effectiveConfig.includePanels && (
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                          <div className="flex justify-between font-semibold text-slate-600">
                            <span>{tr('Кількість фотомодулів', 'Количество фотомодулей')}</span>
                            <span className="font-mono font-bold text-[#07213e]">
                              {effectiveConfig.panelsCount} {tr('шт.', 'шт.')} ({effectiveConfig.recommendedPanelsKw} кВт)
                            </span>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={60}
                            step={1}
                            value={Math.max(4, Math.min(60, effectiveConfig.panelsCount || 10))}
                            onChange={(e) => handlePatchEquipment({ panelsCount: Number(e.target.value) })}
                            className="w-full ec-range-slider cursor-pointer"
                          />
                        </div>
                      )}

                      {swapTarget === 'panels' && (
                        <div id="swap-picker-panels" className="pt-2 border-t border-amber-100 space-y-2">
                          <input
                            type="search"
                            value={swapQuery}
                            onChange={(e) => setSwapQuery(e.target.value)}
                            placeholder={tr('Пошук панелей (Trina, Longi, Risen)...', 'Поиск панелей (Trina, Longi, Risen)...')}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#07213e] focus:border-amber-500 focus:outline-none"
                          />
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {catalogOptions.panels
                              .filter((o) =>
                                !swapQuery.trim()
                                  ? true
                                  : `${o.product.title} ${o.product.brand} ${o.watts}`.toLowerCase().includes(swapQuery.trim().toLowerCase()),
                              )
                              .slice(0, 14)
                              .map((opt) => {
                                const isSelected = effectiveConfig.matchedPanel?.id === opt.product.id;
                                return (
                                  <button
                                    key={opt.product.id}
                                    type="button"
                                    onClick={() => {
                                      handlePatchEquipment({ panelProduct: opt.product });
                                      setSwapTarget(null);
                                    }}
                                    className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'border-amber-500 bg-amber-50'
                                        : 'border-slate-200 hover:border-amber-300 bg-white'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11.5px] font-bold text-[#07213e] leading-snug break-words">
                                        {formatProductTitle(opt.product, opt.product.title)}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-500">
                                        {opt.watts} Вт · {opt.product.brand}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0 font-mono">
                                      <div className="text-[11px] font-extrabold text-amber-700">
                                        {opt.unitPriceUah.toLocaleString('uk-UA')} ₴
                                      </div>
                                      <div className="text-[9.5px] text-slate-600 font-bold">
                                        {isSelected ? tr('Обрано', 'Выбрано') : tr('Обрати', 'Выбрать')}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Protection Shield, MCBs, Relays, and Wiring Specs */}
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-[#07213e]">
                      <div className="flex items-center gap-1.5">
                        <Cable className="w-3.5 h-3.5 text-[#0b66b2]" />
                        <span>{tr('Щит, автомати, УЗІП і кабельні траси', 'Щит, автоматы, УЗИП и кабельные трассы')}</span>
                      </div>
                      {selectedNodeId === 'shield' && selectedShieldElementId && (
                        <button
                          type="button"
                          onClick={() => setSelectedShieldElementId(null)}
                          className="text-[10.5px] font-bold text-[#0b66b2] hover:text-[#07213e] px-2 py-0.5 rounded bg-sky-50 border border-sky-200 cursor-pointer shrink-0"
                        >
                          {tr('Увесь щит', 'Весь щит')}
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {protectionScheme.map((el) => {
                        const isFocused = selectedNodeId === 'shield' && selectedShieldElementId === el.id;
                        return (
                          <button
                            key={el.id}
                            id={`shield-scheme-card-${el.id}`}
                            type="button"
                            onClick={() => {
                              setSelectedNodeId('shield');
                              setSelectedShieldElementId(el.id);
                            }}
                            className={`w-full text-left rounded-xl border p-2.5 transition-all cursor-pointer ${
                              isFocused
                                ? 'border-[#0b66b2] bg-sky-50/90 ring-2 ring-[#0b66b2]/25 shadow-xs'
                                : el.active
                                  ? 'border-slate-200 bg-white hover:border-sky-300'
                                  : 'border-slate-200/60 bg-slate-50 opacity-55 hover:opacity-80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-[#07213e] inline-flex items-center gap-1.5">
                                <span
                                  className="inline-block w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: el.colorHex }}
                                />
                                <span>{tr(el.titleUk, el.titleRu)}</span>
                              </span>
                              <span
                                className={`font-mono text-[10.5px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                  isFocused
                                    ? 'bg-[#0b66b2] text-white'
                                    : 'bg-slate-100 text-[#07213e]'
                                }`}
                              >
                                {el.rating}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-1">
                              <span className="text-[11px] font-mono text-[#0b66b2]">
                                {el.cableSpec}
                              </span>
                              <span className="text-[10px] font-bold text-slate-500">
                                {isFocused ? tr('У фокусі 3D', 'В фокусе 3D') : tr('Показати у 3D →', 'Показать в 3D →')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                              {tr(el.purposeUk, el.purposeRu)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'seasons' && (
                <div className="space-y-4">
                  {/* Interactive 24h Bar Chart */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#07213e] inline-flex items-center gap-1.5">
                        <Sun className="w-3.5 h-3.5 text-amber-500" />
                        {tr('Добовий графік: Генерація vs Споживання', 'Суточный график: Генерация vs Потребление')}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {String(selectedHour).padStart(2, '0')}:00
                      </span>
                    </div>

                    <div className="flex items-end gap-1 h-28 pt-2">
                      {simulation.hourly.map((ptHour) => {
                        const pvPct = Math.round((ptHour.pvKw / maxChartKw) * 100);
                        const loadPct = Math.round((ptHour.loadKw / maxChartKw) * 100);
                        const isSel = ptHour.hour === selectedHour;
                        return (
                          <button
                            key={ptHour.hour}
                            type="button"
                            onClick={() => setSelectedHour(ptHour.hour)}
                            title={`${String(ptHour.hour).padStart(2, '0')}:00 — PV ${ptHour.pvKw} кВт / Навант. ${ptHour.loadKw} кВт`}
                            className={`flex-1 h-full flex items-end justify-center gap-0.5 rounded-t cursor-pointer transition-colors ${
                              isSel ? 'bg-sky-200/80 ring-1 ring-[#0b66b2]' : 'hover:bg-slate-200/70'
                            }`}
                          >
                            <div
                              className="w-1.5 bg-amber-400 rounded-t-xs"
                              style={{ height: `${Math.max(2, pvPct)}%` }}
                            />
                            <div
                              className="w-1.5 bg-[#0b66b2] rounded-t-xs"
                              style={{ height: `${Math.max(4, loadPct)}%` }}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>00:00</span>
                      <span>06:00</span>
                      <span>12:00</span>
                      <span>18:00</span>
                      <span>23:00</span>
                    </div>
                  </div>

                  {/* 4 Seasons Comparison Matrix */}
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-[#07213e]">
                      {tr('Порівняння по 4 порах року (Одеса PVGIS)', 'Сравнение по 4 временам года (Одесса PVGIS)')}
                    </div>
                    <div className="space-y-1.5">
                      {simulation.seasonalSummary.map((s) => {
                        const isCur = s.season === season;
                        return (
                          <button
                            key={s.season}
                            type="button"
                            onClick={() => setSeason(s.season)}
                            className={`w-full text-left rounded-xl border p-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isCur
                                ? 'border-[#0b66b2] bg-sky-50'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div>
                              <div className="text-xs font-extrabold text-[#07213e]">
                                {tr(s.labelUk, s.labelRu)}
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-500">
                                {tr('Сонце', 'Солнце')}: {s.dailyPvKwh} {tr('кВт·г/д', 'кВт·ч/д')} · {tr('Спожив.', 'Потребл.')}: {s.dailyLoadKwh} {tr('кВт·г/д', 'кВт·ч/д')}
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <div className="text-xs font-extrabold text-emerald-700">
                                {s.coveragePct}%
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {tr('покриття', 'покрытия')}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Action Button */}
            {onRequestQuote && (
              <div className="p-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const activeNames = simulation.loadBreakdown
                      .filter((x) => x.enabled)
                      .map((x) => `${tr(x.item.nameUk, x.item.nameRu)} (${x.qty}×, ${x.hoursPerDay}г)`)
                      .join(', ');
                    const summary = [
                      `${tr('Обʼєкт 3D-моделі', 'Объект 3D-модели')}: ${facilityMode === 'warehouse' ? tr('Бізнес · Склад', 'Бизнес · Склад') : tr('Дім (інженерна таблиця)', 'Дом (инженерная таблица)')}`,
                      `${tr('Сезон симуляції', 'Сезон симуляции')}: ${tr(simulation.season.labelUk, simulation.season.labelRu)}`,
                      `${tr('Добове споживання', 'Суточное потребление')}: ${simulation.totalDailyLoadKwh} кВт·год/добу (пік ${simulation.peakSimultaneousLoadKw} кВт)`,
                      `${tr('Склад системи', 'Состав системы')}: ${effectiveConfig.includeInverter ? `Інвертор ${formatProductTitle(effectiveConfig.matchedInverter, `${effectiveConfig.recommendedInverterKw} кВт`)} (${effectiveConfig.phases}Ф)` : tr('Без інвертора', 'Без инвертора')}${effectiveConfig.includeBattery ? `, АКБ ${formatProductTitle(effectiveConfig.matchedBattery, `${effectiveConfig.recommendedBatteryKwh} кВт·год`)} (${effectiveConfig.batteryModules} мод. / ${effectiveConfig.recommendedBatteryKwh} кВт·год)` : ''}${effectiveConfig.includePanels ? `, PV ${formatProductTitle(effectiveConfig.matchedPanel, `${effectiveConfig.panelWatts} Вт`)} (${effectiveConfig.panelsCount} шт. = ${effectiveConfig.recommendedPanelsKw} кВт)` : ''}`,
                      `${tr('Орієнтовний бюджет обладнання', 'Ориентировочный бюджет оборудования')}: ~${effectiveConfig.totalCostUah.toLocaleString('uk-UA')} ₴`,
                      `${tr('Споживачі', 'Потребители')}: ${activeNames}`,
                    ].join('\n');
                    onClose();
                    onRequestQuote(summary);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#d97706] text-[#07213e] hover:text-white text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <span>{tr('Отримати точний кошторис за 3D-схемою', 'Получить точную смету по 3D-схеме')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
