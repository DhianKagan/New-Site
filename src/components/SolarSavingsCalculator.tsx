import { Suspense, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Box, Calculator, Check, Sun, X, Zap } from 'lucide-react';
import type { Product, ProductCategory } from '../types.ts';
import {
  calculateSolarPayback,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  isProductVisible,
  ODESA_ANNUAL_YIELD_PER_KW,
  type PaybackSystemMode,
  type PaybackTariffType,
} from '../lib/calculators.ts';
import { formatUahFromUsd, type ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  OSCHAD_MAX_TERM_MONTHS,
} from '../lib/installment.ts';
import { track, trackEvent } from '../lib/analytics.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import { SmartImage } from './SmartImage.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import { lazyWithRetry } from '../lib/lazyWithRetry.ts';
import type { System3DConfig } from '../lib/system3dSimulation.ts';

const System3DVisualizerModal = lazyWithRetry(
  () => import('./System3DVisualizerModal.tsx').then((m) => ({ default: m.System3DVisualizerModal })),
  { componentName: 'System3DVisualizerModal' },
);

export interface SolarSavingsCalculatorProps {
  products: Product[];
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
  initialMonthlyKwh?: number;
  onSelectProduct?: (product: Product) => void;
  onNavigateCategory?: (cat: ProductCategory | 'all') => void;
  onOpenCustomRequest?: (topic: string, notes?: string) => void;
  onNavigateCreditTerms?: () => void;
  onClose?: () => void;
}

export function SolarSavingsCalculator({
  products,
  usdUahRate,
  rateMeta,
  initialMonthlyKwh = 600,
  onSelectProduct,
  onNavigateCategory,
  onOpenCustomRequest,
  onNavigateCreditTerms,
  onClose,
}: SolarSavingsCalculatorProps) {
  const [monthlyKwh, setMonthlyKwh] = useState<number>(initialMonthlyKwh);
  const [tariffType, setTariffType] = useState<PaybackTariffType>('home');
  const [systemMode, setSystemMode] = useState<PaybackSystemMode>('hybrid');
  const [tariffUah, setTariffUah] = useState<number>(DEFAULT_RESIDENTIAL_TARIFF_UAH);
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const [show3DModal, setShow3DModal] = useState(false);
  const trackedRef = useRef(false);

  const isRussian = getActiveLocale() === 'ru';
  const effectiveMonthlyKwh =
    Number.isFinite(monthlyKwh) && monthlyKwh > 0 ? monthlyKwh : 600;

  const visibleProducts = useMemo(() => products.filter(isProductVisible), [products]);

  const result = useMemo(
    () =>
      calculateSolarPayback({
        monthlyKwh: effectiveMonthlyKwh,
        tariffType,
        systemMode,
        tariffUah,
        usdUahRate,
        products: visibleProducts,
      }),
    [effectiveMonthlyKwh, tariffType, systemMode, tariffUah, usdUahRate, visibleProducts],
  );

  const effectiveRate = usdUahRate && usdUahRate > 0 ? usdUahRate : rateMeta?.nbuRate && rateMeta.nbuRate > 0 ? rateMeta.nbuRate : 42;
  const capexUah = result.indicativeCapexUah ?? Math.round(result.recommendedKw * result.capexPerKwUsd * effectiveRate);

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: capexUah,
        termMonths: creditTermMonths,
      }),
    [capexUah, creditTermMonths],
  );

  const businessPlan = useMemo(
    () =>
      calculateBusiness579Financing({
        priceUah: capexUah,
        termMonths: Math.min(60, Math.max(12, creditTermMonths)),
        annualRatePct: 7,
      }),
    [capexUah, creditTermMonths],
  );

  const system3DConfig = useMemo<System3DConfig>(() => {
    const isHybrid = systemMode === 'hybrid';
    const phases: 1 | 3 =
      tariffType === 'business' || result.recommendedKw >= 10 || result.safeMonthlyKwh >= 1500 ? 3 : 1;
    const batteryKwh = isHybrid ? Math.max(5, Math.round(result.recommendedKw * 1.5)) : 0;
    const batteryModules = isHybrid ? Math.max(1, Math.min(6, Math.ceil(batteryKwh / 5))) : 0;
    const panelWatts = 585;
    const panelsCount = Math.ceil((result.recommendedKw * 1000) / panelWatts);
    const matchedKit = result.matchedProducts.find((p) => p.isKit || p.cat === 'kits') ?? null;
    const matchedInverter = result.matchedProducts.find((p) => p.cat === 'inverters') ?? null;

    return {
      facilityMode: tariffType === 'business' ? 'warehouse' : 'home',
      includeInverter: true,
      includeBattery: isHybrid,
      includePanels: true,
      phases,
      recommendedInverterKw: result.recommendedKw,
      recommendedBatteryKwh: batteryKwh,
      batteryModules,
      recommendedPanelsKw: result.recommendedKw,
      panelsCount,
      panelWatts,
      monthlyKwh: result.safeMonthlyKwh,
      tariffUah: result.safeTariffUah,
      outageHours: isHybrid ? 8 : 1,
      totalCostUah: capexUah,
      matchedInverter,
      matchedBattery: null,
      matchedPanel: null,
      matchedKit,
    };
  }, [systemMode, tariffType, result, capexUah]);

  function recordInteraction(nextKwh: number, nextTariffType = tariffType) {
    if (trackedRef.current) return;
    trackedRef.current = true;
    trackEvent('calculator_used', {
      calculator_type: 'solar_savings',
      tariff_type: nextTariffType,
      monthly_kwh: nextKwh,
      recommended_kw: result.recommendedKw,
    });
  }

  function handleTariffTypeChange(nextType: PaybackTariffType) {
    const nextTariff =
      nextType === 'business' ? DEFAULT_BUSINESS_TARIFF_UAH : DEFAULT_RESIDENTIAL_TARIFF_UAH;
    setTariffType(nextType);
    setTariffUah(nextTariff);
    if (nextType === 'business' && creditTermMonths > 60) {
      setCreditTermMonths(60);
    }
    recordInteraction(result.safeMonthlyKwh, nextType);
  }

  function handleMonthlyChange(nextValue: number) {
    const clamped = Math.max(50, Math.min(50000, Math.round(nextValue)));
    setMonthlyKwh(clamped);
    recordInteraction(clamped);
  }

  const paybackYearsLabel = result.paybackYears
    ? `${result.paybackYears.toLocaleString('uk-UA', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${tr('р.', 'г.')}`
    : '—';

  const paybackMonthsLabel = result.paybackMonths
    ? `~${result.paybackMonths} ${tr('міс.', 'мес.')}`
    : '—';

  return (
    <section
      id="solar-savings-calculator"
      aria-labelledby="solar-savings-calc-heading"
      className={`${onClose ? 'ec-modal-surface ec-modal-panel-in' : 'ec-glass-plate mb-7'} rounded-2xl border p-5 sm:p-7 break-words hyphens-none`}
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-5 mb-6 border-b border-sky-200/80">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0b66b2] mb-1.5">
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Калькулятор окупності СЕС · PVGIS Одеса', 'Калькулятор окупаемости СЭС · PVGIS Одесса')}</span>
          </div>
          <h2
            id="solar-savings-calc-heading"
            className="text-xl sm:text-2xl font-extrabold text-[#07213e] leading-tight text-balance"
          >
            {tr(
              'Розрахуйте орієнтовний термін окупності сонячної станції',
              'Рассчитайте ориентировочный срок окупаемости солнечной станции',
            )}
          </h2>
          <p className="mt-1.5 text-sm text-[#1c3d5e] font-medium leading-relaxed">
            {tr(
              'Вкажіть ваше середньомісячне споживання електроенергії у кВт·год, щоб оцінити оптимальну потужність СЕС, річну економію та строк повернення інвестицій.',
              'Укажите ваше среднемесячное потребление электроэнергии в кВт·ч, чтобы оценить оптимальную мощность СЭС, годовую экономию и срок возврата инвестиций.',
            )}
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Згорнути калькулятор', 'Свернуть калькулятор')}
            title={tr('Згорнути калькулятор', 'Свернуть калькулятор')}
            className="w-10 h-10 rounded-xl border border-sky-200 bg-white/90 hover:bg-white text-[#1c3d5e] hover:text-[#07213e] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b66b2]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Controls */}
        <div className="lg:col-span-5 bg-white/85 rounded-2xl border border-sky-200/80 p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-5">
            <SliderNumberField
              id="solar-savings-kwh-input"
              label={tr('Середнє споживання', 'Среднее потребление')}
              unit={tr('кВт·год', 'кВт·ч')}
              min={50}
              max={50000}
              sliderMin={100}
              sliderMax={tariffType === 'business' ? 20000 : 6000}
              step={50}
              value={result.safeMonthlyKwh}
              onChange={handleMonthlyChange}
              minLabel="100"
              midLabel={tariffType === 'business' ? '10 000' : '3 000'}
              maxLabel={tariffType === 'business' ? '20 000' : '6 000'}
            />

            <div className="pt-3 border-t border-sky-100 space-y-2.5">
              <SliderNumberField
                id="solar-savings-tariff-input"
                label={tr('Тариф на електроенергію', 'Тариф на электроэнергию')}
                unit="₴"
                min={1}
                max={30}
                sliderMin={1.5}
                sliderMax={15}
                step={0.1}
                value={result.safeTariffUah}
                onChange={(nextVal) => {
                  setTariffUah(nextVal);
                  const nextType: PaybackTariffType = nextVal >= 7 ? 'business' : 'home';
                  setTariffType(nextType);
                  if (nextType === 'business' && creditTermMonths > 60) {
                    setCreditTermMonths(60);
                  }
                }}
                minLabel="1.5 ₴"
                midLabel={`4.32 ${tr('дім', 'дом')} · 9.60 ${tr('бізнес', 'бизнес')}`}
                maxLabel="15.0 ₴"
              />

              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1c3d5e] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={tariffType === 'business'}
                  onChange={(e) => handleTariffTypeChange(e.target.checked ? 'business' : 'home')}
                  className="w-4 h-4 rounded accent-[#0b66b2] cursor-pointer"
                />
                <span>{tr('Бізнес-обʼєкт 380 В (програма 5–7–9%)', 'Бизнес-объект 380 В (программа 5–7–9%)')}</span>
              </label>
            </div>

            <div className="pt-3 border-t border-sky-100">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={systemMode === 'hybrid'}
                  onChange={(e) => {
                    setSystemMode(e.target.checked ? 'hybrid' : 'ongrid');
                    recordInteraction(result.safeMonthlyKwh);
                  }}
                  className="w-4 h-4 mt-0.5 rounded accent-[#0b66b2] cursor-pointer shrink-0"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#07213e]">
                    {tr('Гібридна СЕС з АКБ LiFePO4', 'Гибридная СЭС с АКБ LiFePO4')}
                  </span>
                  <span className="block text-[11px] font-medium text-[#1c3d5e]/80 mt-0.5">
                    {systemMode === 'hybrid'
                      ? tr('Резерв під час блекауту + вечірнє споживання', 'Резерв при блэкауте + вечернее потребление')
                      : tr('Мережева станція без АКБ (швидша окупність)', 'Сетевая станция без АКБ (быстрее окупаемость)')}
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5 pt-3 border-t border-sky-100">
            <p className="text-xs text-[#1c3d5e] font-medium leading-relaxed">
              {tr(
                `Розрахунок за PVGIS для Одеси (${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·год/рік з 1 кВт), пряме заміщення ${result.directSelfPct}% та залік надлишків за Net Billing.`,
                `Расчёт по PVGIS для Одессы (${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·ч/год с 1 кВт), прямое замещение ${result.directSelfPct}% и зачёт излишков по Net Billing.`,
              )}
            </p>
          </div>
        </div>

        {/* Right: Results & Recommended System */}
        <div className="lg:col-span-7 ec-glass-sapphire text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#fbbf24]">
                <Sun className="w-4 h-4 shrink-0" />
                <span>{tr('Результат прогнозу окупності', 'Результат прогноза окупаемости')}</span>
              </div>
              <span className="text-xs text-sky-100/90 font-medium tabular-nums">
                {tr('Покриття рахунків:', 'Покрытие счетов:')}{' '}
                <strong className="font-mono text-white">{result.coveragePct}%</strong>
              </span>
            </div>

            {/* 4 Key KPI Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                <div className="text-xs text-sky-100/85 mb-1">
                  {tr('Термін окупності', 'Срок окупаемости')}
                </div>
                <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#fbbf24] tabular-nums leading-tight">
                  {paybackYearsLabel}
                </div>
                <div className="font-mono text-xs text-sky-100/85 tabular-nums mt-0.5">
                  {paybackMonthsLabel}
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                <div className="text-xs text-sky-100/85 mb-1">
                  {tr('Потужність СЕС', 'Мощность СЭС')}
                </div>
                <div className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight">
                  {result.recommendedKw} {tr('кВт', 'кВт')}
                </div>
                <div className="font-mono text-xs text-sky-100/85 tabular-nums mt-0.5">
                  ~{result.estimatedAnnualGenKwh.toLocaleString('uk-UA')} {tr('кВт·год/р.', 'кВт·ч/г.')}
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                <div className="text-xs text-sky-100/85 mb-1">
                  {tr('Економія / місяць', 'Экономия / месяц')}
                </div>
                <div className="font-mono text-xl sm:text-2xl font-extrabold text-emerald-300 tabular-nums leading-tight">
                  ~{result.monthlySavingsUah.toLocaleString('uk-UA')} ₴
                </div>
                <div className="text-xs text-sky-100/85 mt-0.5">
                  {tr('середня за рік', 'средняя за год')}
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                <div className="text-xs text-sky-100/85 mb-1">
                  {tr('Вигода за рік', 'Выгода за год')}
                </div>
                <div className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight">
                  ~{result.annualSavingsUah.toLocaleString('uk-UA')} ₴
                </div>
                <div className="font-mono text-xs text-sky-100/85 tabular-nums mt-0.5">
                  {tr('Орієнт. обладнання ~', 'Ориент. оборудование ~')}{capexUah.toLocaleString('uk-UA')} ₴
                </div>
              </div>
            </div>

            {/* Seasonal Breakdown (Summer / Spring-Autumn / Winter) */}
            <div className="mt-3.5 grid grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-amber-400/12 border border-amber-300/25 px-3 py-2">
                <div className="text-[10.5px] font-bold text-amber-200">{tr('Літо (черв–серп)', 'Лето (июн–авг)')}</div>
                <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                  ~{result.seasonalBreakdown.summer.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                </div>
                <div className="font-mono text-[10.5px] text-amber-100/80">
                  {result.seasonalBreakdown.summer.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {result.seasonalBreakdown.summer.coveragePct}%
                </div>
              </div>
              <div className="rounded-xl bg-sky-400/12 border border-sky-300/25 px-3 py-2">
                <div className="text-[10.5px] font-bold text-sky-200">{tr('Весна / Осінь', 'Весна / Осень')}</div>
                <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                  ~{result.seasonalBreakdown.springAutumn.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                </div>
                <div className="font-mono text-[10.5px] text-sky-100/80">
                  {result.seasonalBreakdown.springAutumn.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {result.seasonalBreakdown.springAutumn.coveragePct}%
                </div>
              </div>
              <div className="rounded-xl bg-white/8 border border-white/15 px-3 py-2">
                <div className="text-[10.5px] font-bold text-sky-100/80">{tr('Зима (груд–лют)', 'Зима (дек–фев)')}</div>
                <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                  ~{result.seasonalBreakdown.winter.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                </div>
                <div className="font-mono text-[10.5px] text-sky-100/75">
                  {result.seasonalBreakdown.winter.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {result.seasonalBreakdown.winter.coveragePct}%
                </div>
              </div>
            </div>

            {/* Oschadbank 0% (Home) vs Business 5-7-9% vs Solar Savings Comparison */}
            {tariffType === 'home' && creditPlan.eligible && (
              <div className="mt-4 rounded-xl bg-white/10 border border-sky-200/20 p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold text-[#fbbf24]">
                  {tr('Держпрограма Ощадбанк 0% (до 480 тис. ₴ · до 120 міс.)', 'Госпрограмма Ощадбанк 0% (до 480 тыс. ₴ · до 120 мес.)')}
                </div>
                <SliderNumberField
                  id="solar-savings-credit-term"
                  label={tr('Строк розстрочки 0%', 'Срок рассрочки 0%')}
                  unit={tr('міс', 'мес')}
                  min={12}
                  max={120}
                  step={6}
                  value={creditTermMonths}
                  onChange={setCreditTermMonths}
                  variant="dark"
                  minLabel={`12 ${tr('міс', 'мес')}`}
                  maxLabel={`120 ${tr('міс', 'мес')}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-sky-100/85">{tr('Платіж (1-й рік 0%):', 'Платёж (1-й год 0%):')} </span>
                    <strong className="font-mono text-white">
                      {formatPlainUah(creditPlan.year1MonthlyUah)}/{tr('міс', 'мес')}
                    </strong>
                    {creditPlan.overMaxLimit && (
                      <span className="text-[11px] text-amber-200 ml-1.5">
                        (+ {formatPlainUah(creditPlan.overLimitDownPaymentUah)} {tr('власн. внесок понад 480к', 'собств. взнос сверх 480к')})
                      </span>
                    )}
                  </div>
                  <div className="font-mono font-extrabold text-emerald-300">
                    {result.monthlySavingsUah >= creditPlan.year1MonthlyUah
                      ? result.seasonalBreakdown.winter.monthlySavingsUah >= creditPlan.year1MonthlyUah
                        ? tr('Окупає платіж цілий рік!', 'Окупает платёж круглый год!')
                        : tr('Середньорічна економія перекриває платіж (пік улітку · взимку доплата)', 'Среднегодовая экономия перекрывает платёж (пик летом · зимой доплата)')
                      : `${tr('Покриття в середньому за рік:', 'Покрытие в среднем за год:')} ${Math.round((result.monthlySavingsUah / Math.max(1, creditPlan.year1MonthlyUah)) * 100)}%`}
                  </div>
                </div>
                <div className="pt-1 text-right">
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
                    {tr('Повні умови Ощадбанку 0% та попередження →', 'Полные условия Ощадбанка 0% и предупреждения →')}
                  </a>
                </div>
              </div>
            )}

            {tariffType === 'business' && businessPlan.eligible && (
              <div className="mt-4 rounded-xl bg-white/10 border border-sky-200/20 p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold text-[#fbbf24]">
                  {tr('Фінансування бізнесу «5–7–9%» (~7% річних · без ліміту 480к)', 'Финансирование бизнеса «5–7–9%» (~7% годовых · без лимита 480к)')}
                </div>
                <SliderNumberField
                  id="solar-savings-business-term"
                  label={tr('Строк фінансування бізнесу', 'Срок финансирования бизнеса')}
                  unit={tr('міс', 'мес')}
                  min={12}
                  max={60}
                  step={6}
                  value={Math.min(60, creditTermMonths)}
                  onChange={setCreditTermMonths}
                  variant="dark"
                  minLabel={`12 ${tr('міс', 'мес')}`}
                  maxLabel={`60 ${tr('міс', 'мес')}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-sky-100/85">
                      {tr(`Платіж (${businessPlan.termMonths} міс.):`, `Платёж (${businessPlan.termMonths} мес.):`)}{' '}
                    </span>
                    <strong className="font-mono text-white">
                      ~{formatPlainUah(businessPlan.monthlyPaymentUah)}/{tr('міс', 'мес')}
                    </strong>
                  </div>
                  <div className="font-mono font-extrabold text-emerald-300">
                    {result.monthlySavingsUah >= businessPlan.monthlyPaymentUah
                      ? tr('Економія СЕС перекриває кредит 5–7–9%!', 'Экономия СЭС перекрывает кредит 5–7–9%!')
                      : `${tr('Покриття кредиту економією:', 'Покрытие кредита экономией:')} ${Math.round((result.monthlySavingsUah / Math.max(1, businessPlan.monthlyPaymentUah)) * 100)}%`}
                  </div>
                </div>
              </div>
            )}

            {/* Matched Recommendations from Catalog */}
            {result.matchedProducts.length > 0 && (
              <div className="mt-5 pt-4 border-t border-sky-200/15">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-bold text-sky-100">
                    {tr('Підібрані позиції з каталогу під ваше споживання', 'Подобранные позиции из каталога под ваше потребление')}
                  </span>
                  {onNavigateCategory && (
                    <button
                      type="button"
                      onClick={() => onNavigateCategory(systemMode === 'hybrid' ? 'kits' : 'inverters')}
                      className="text-xs font-bold text-[#fbbf24] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {systemMode === 'hybrid'
                        ? tr('Усі готові рішення', 'Все готовые решения')
                        : tr('Усі інвертори', 'Все инверторы')}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {result.matchedProducts.slice(0, 2).map((item) => {
                    const itemTitle = isRussian
                      ? item.titleRu ?? localizeCatalogText(item.title)
                      : item.title;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectProduct?.(item)}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-white/10 hover:bg-white/16 border border-sky-200/20 text-left transition-colors cursor-pointer group"
                      >
                        <div className="w-12 h-12 rounded-lg bg-white overflow-hidden shrink-0">
                          <SmartImage
                            src={item.img}
                            alt={itemTitle}
                            width={48}
                            height={48}
                            progressive
                            placeholderTone={item.cat}
                            className={`w-full h-full ${
                              item.isKit && item.id !== 'vysokovoltna-sistema-solax-x3-ies-p15b15'
                                ? 'object-cover'
                                : 'object-contain p-1'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white group-hover:text-[#fbbf24] break-words leading-snug transition-colors">
                            {itemTitle}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-sky-100/90 font-mono tabular-nums">
                            <span>{formatUahFromUsd(item.price, usdUahRate)}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {/* Honest Approximate Calculation & Credit Coverage Disclaimer */}
            <div
              role="note"
              className="mt-4 rounded-xl bg-amber-400/14 border border-amber-300/40 px-3.5 py-2.5 flex items-start gap-2.5 text-[11.5px] text-amber-50 leading-snug"
            >
              <AlertTriangle className="w-4 h-4 text-[#fbbf24] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-[#fbbf24]">
                  {tr(
                    'Орієнтовний розрахунок — лише основне обладнання (без монтажу та дод. обладнання).',
                    'Ориентировочный расчёт — только основное оборудование (без монтажа и доп. оборудования).',
                  )}
                </p>
                <p className="text-sky-100/95">
                  {tr(
                    'Монтажні роботи та комплектуючі (автоматика, кабелі, кріплення, щиток тощо) визначаються лише після виїзду спеціаліста. Їх також можна покрити кредитом/розстрочкою, якщо загальна сума не перевищує ліміт (480 000 ₴ за Ощадбанк 0%).',
                    'Монтажные работы и комплектующие (автоматика, кабели, крепления, щиток и т. д.) определяются только после выезда специалиста. Их также можно покрыть кредитом/рассрочкой, если общая сумма не превышает лимит (480 000 ₴ по Ощадбанк 0%).',
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-sky-200/15">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-sky-100/90">
              <span className="inline-flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[#fbbf24]" />
                <span>{tr('Генерація:', 'Генерация:')} ~{result.effectiveOffsetKwh.toLocaleString('uk-UA')} {tr('кВт·год/рік', 'кВт·ч/год')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>{result.usedCatalogKitPrice ? tr('За орієнт. ціною комплекту з каталогу', 'По ориент. цене комплекта из каталога') : tr('Орієнтовна ціна обладнання (без монтажу)', 'Ориентировочная цена оборудования (без монтажа)')}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                id="solar-savings-open-3d-btn"
                type="button"
                onClick={() => setShow3DModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-300/45 bg-sky-400/18 hover:bg-sky-400/30 text-[#eef8ff] text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer"
              >
                <Box className="w-4 h-4" />
                <span>{tr('3D-модель і схема', '3D-модель и схема')}</span>
              </button>

              {onOpenCustomRequest && (
                <button
                  type="button"
                  onClick={() => {
                    const notes = [
                      `Споживання: ${result.safeMonthlyKwh} кВт·год/міс.`,
                      `Режим: ${systemMode === 'hybrid' ? 'Гібридна СЕС з АКБ' : 'Мережева СЕС'}`,
                      `Тариф: ${result.safeTariffUah.toFixed(2)} грн/кВт·год (${tariffType === 'business' ? 'Бізнес' : 'Дім'})`,
                      `Рекомендована потужність: ${result.recommendedKw} кВт`,
                      `Орієнтовна окупність: ${paybackYearsLabel} (${paybackMonthsLabel})`,
                      tariffType === 'business' && businessPlan.eligible
                        ? `Програма 5–7–9%: ~${formatPlainUah(businessPlan.monthlyPaymentUah)}/міс (${businessPlan.termMonths} міс., 7%)`
                        : creditPlan.eligible
                          ? `Ощадбанк 0% (${creditTermMonths} міс.): ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс${creditPlan.overMaxLimit ? ` (понад ліміт 480к: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)})` : ''}`
                          : '',
                    ]
                      .filter(Boolean)
                      .join('\n');
                    track({ name: 'cta_click', placement: 'section', scenario: systemMode === 'hybrid' ? 'hybrid' : 'solar' });
                    onOpenCustomRequest(
                      `Розрахунок окупності СЕС ${result.recommendedKw} кВт (${result.safeMonthlyKwh} кВт·год/міс.)`,
                      notes,
                    );
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#d97706] text-[#07213e] hover:text-white text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fbbf24]"
                >
                  <span>{tr('Замовити виїзд і точний кошторис', 'Заказать выезд и точную смету')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {show3DModal && (
        <Suspense fallback={null}>
          <System3DVisualizerModal
            open={show3DModal}
            products={visibleProducts}
            usdUahRate={effectiveRate}
            config={system3DConfig}
            onClose={() => setShow3DModal(false)}
            onRequestQuote={
              onOpenCustomRequest
                ? (summary) =>
                    onOpenCustomRequest(
                      `3D-конфігурація СЕС ${result.recommendedKw} кВт (${result.safeMonthlyKwh} кВт·год/міс.)`,
                      summary,
                    )
                : undefined
            }
          />
        </Suspense>
      )}
    </section>
  );
}
