import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BatteryCharging, Calculator, Check, Sun, X, Zap } from 'lucide-react';
import type { Product } from '../types.ts';
import {
  calculateProductPayback,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  getDefaultConsumptionForProduct,
  isFullSolarKit,
  ODESA_ANNUAL_YIELD_PER_KW,
  type PaybackTariffType,
  type ProductPaybackCapexBasis,
} from '../lib/calculators.ts';
import { formatUahFromUsd, type ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  getProductMonthlyAnchor,
  OSCHAD_MAX_TERM_MONTHS,
} from '../lib/installment.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import { track, trackEvent } from '../lib/analytics.ts';
import { SmartImage } from './SmartImage.tsx';

interface ProductPaybackModalProps {
  product: Product | null;
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
  onClose: () => void;
  onNavigateCreditTerms?: () => void;
  onRequestQuote: (product: Product, calculationSummary: string, estimatedCapexUsd?: number) => void;
}

const CAPEX_BASIS_LABELS: Record<ProductPaybackCapexBasis, { uk: string; ru: string }> = {
  kit_price: {
    uk: 'за фактичною ціною цього готового сонячного комплекту під ключ',
    ru: 'по фактической цене этого готового солнечного комплекта под ключ',
  },
  kit_plus_panels: {
    uk: 'комплект резерву + орієнтовне поле сонячних панелей під потужність системи',
    ru: 'комплект резерва + ориентировочное поле солнечных панелей под мощность системы',
  },
  kit_backup_only: {
    uk: 'фактична ціна цього комплекту резервного живлення ДБЖ (без сонячних панелей)',
    ru: 'фактическая цена этого комплекта резервного питания ИБП (без солнечных панелей)',
  },
  turnkey_station: {
    uk: 'орієнтовна вартість СЕС під ключ на базі цього інвертора',
    ru: 'ориентировочная стоимость СЭС под ключ на базе этого инвертора',
  },
  battery_station: {
    uk: 'орієнтовна вартість гібридної СЕС під ключ із цією АКБ',
    ru: 'ориентировочная стоимость гибридной СЭС под ключ с этой АКБ',
  },
  battery_backup_only: {
    uk: 'фактична ціна цієї АКБ для системи резервного живлення (без сонячних панелей)',
    ru: 'фактическая цена этой АКБ для системы резервного питания (без солнечных панелей)',
  },
  panel_array: {
    uk: 'орієнтовна вартість гібридної СЕС під ключ під ваше споживання',
    ru: 'ориентировочная стоимость гибридной СЭС под ключ под ваше потребление',
  },
};

export function ProductPaybackModal({
  product,
  usdUahRate,
  rateMeta,
  onClose,
  onNavigateCreditTerms,
  onRequestQuote,
}: ProductPaybackModalProps) {
  const isRussian = getActiveLocale() === 'ru';
  const productId = product?.id ?? null;

  const isOptionalPanelsProduct = Boolean(
    product && !isFullSolarKit(product) && (product.isKit || product.cat === 'kits' || product.cat === 'batteries'),
  );

  const [monthlyKwh, setMonthlyKwh] = useState(500);
  const [monthlyKwhInput, setMonthlyKwhInput] = useState('500');
  const [tariffType, setTariffType] = useState<PaybackTariffType>('home');
  const [tariffUah, setTariffUah] = useState(DEFAULT_RESIDENTIAL_TARIFF_UAH);
  const [tariffInput, setTariffInput] = useState(String(DEFAULT_RESIDENTIAL_TARIFF_UAH));
  const [includeSolarPanels, setIncludeSolarPanels] = useState(true);

  useEffect(() => {
    if (!product) return;
    const defaults = getDefaultConsumptionForProduct(product);
    const defaultWithPanels = !(
      !isFullSolarKit(product) && (product.isKit || product.cat === 'kits' || product.cat === 'batteries')
    );
    setIncludeSolarPanels(defaultWithPanels);
    setMonthlyKwh(defaults.monthlyKwh);
    setMonthlyKwhInput(String(defaults.monthlyKwh));
    setTariffType(defaults.tariffType);
    setTariffUah(defaults.tariffUah);
    setTariffInput(String(defaults.tariffUah));
  }, [productId, product]);

  const result = useMemo(() => {
    if (!product) return null;
    return calculateProductPayback({
      product,
      monthlyKwh,
      tariffType,
      tariffUah,
      usdUahRate,
      includeSolarPanels,
    });
  }, [product, monthlyKwh, tariffType, tariffUah, usdUahRate, includeSolarPanels]);

  const creditPlan = useMemo(() => {
    if (!result?.indicativeCapexUah || tariffType !== 'home') return null;
    return calculateOschadbankInstallment({
      priceUah: result.indicativeCapexUah,
      termMonths: OSCHAD_MAX_TERM_MONTHS,
    });
  }, [result, tariffType]);

  const businessPlan = useMemo(() => {
    if (!result?.indicativeCapexUah || tariffType !== 'business') return null;
    return calculateBusiness579Financing({
      priceUah: result.indicativeCapexUah,
      termMonths: 60,
      annualRatePct: 7,
    });
  }, [result, tariffType]);

  const positionCreditAnchor = useMemo(() => {
    if (!product || product.price <= 0) return null;
    return getProductMonthlyAnchor(product.price, usdUahRate, OSCHAD_MAX_TERM_MONTHS);
  }, [product, usdUahRate]);

  if (!product || !result) return null;

  const title = isRussian ? product.titleRu ?? localizeCatalogText(product.title) : product.title;
  const sliderMax = Math.max(
    3000,
    result.systemKw >= 60 ? 20000 : result.safeMonthlyKwh > 3000 ? 10000 : 3000,
  );
  const basisLabel = CAPEX_BASIS_LABELS[result.capexBasis];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#081421]/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-payback-modal-title"
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-[#d97706] flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="product-payback-modal-title"
                className="text-sm sm:text-base font-extrabold text-[#0d1f33] truncate"
              >
                {tr('Розрахунок окупності системи', 'Расчёт окупаемости системы')}
              </h2>
              <div className="text-[11px] text-slate-500 truncate">
                {product.brand} · SKU {product.sku}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Закрити', 'Закрыть')}
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1769aa]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Selected Product Strip */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[#f8fafc] border border-slate-200">
            <SmartImage
              src={product.img}
              alt={title}
              className={`w-14 h-14 rounded-lg border border-slate-200 bg-white shrink-0 ${
                product.isKit ? 'object-cover' : 'object-contain p-1.5'
              }`}
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-bold text-[#0d1f33] line-clamp-2">{title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span>
                  {tr('Потужність розрахунку:', 'Расчётная мощность:')}{' '}
                  <strong className="font-mono text-[#0d1f33]">{result.systemKw} кВт</strong>
                </span>
                {product.price > 0 && (
                  <span>
                    {tr('Ціна позиції:', 'Цена позиции:')}{' '}
                    <strong className="font-mono text-[#1769aa]">
                      {formatUahFromUsd(product.price, usdUahRate)}
                    </strong>
                  </span>
                )}
                {usdUahRate && (
                  <span className="font-mono text-[10.5px] text-slate-400">
                    ({rateMeta?.source === 'nbu' ? tr('НБУ', 'НБУ') : tr('Курс', 'Курс')}: {usdUahRate.toFixed(2)} ₴/$)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            {/* Interactive Inputs */}
            <div className="md:col-span-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="modal-payback-kwh"
                    className="text-xs font-extrabold text-[#0d1f33]"
                  >
                    {tr('Середнє споживання (кВт·год/міс)', 'Среднее потребление (кВт·ч/мес)')}
                  </label>
                  <span className="font-mono text-xs font-extrabold text-[#1769aa] tabular-nums">
                    {result.safeMonthlyKwh.toLocaleString('uk-UA')} {tr('кВт·год', 'кВт·ч')}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    id="modal-payback-kwh-range"
                    type="range"
                    min={100}
                    max={sliderMax}
                    step={50}
                    value={Math.min(sliderMax, result.safeMonthlyKwh)}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setMonthlyKwh(next);
                      setMonthlyKwhInput(String(next));
                    }}
                    aria-label={tr('Середнє споживання електроенергії слайдер', 'Слайдер среднего потребления')}
                    className="flex-1 accent-[#1769aa] cursor-pointer"
                  />
                  <input
                    id="modal-payback-kwh"
                    type="number"
                    min={50}
                    max={50000}
                    step={50}
                    value={monthlyKwhInput}
                    onChange={(e) => {
                      setMonthlyKwhInput(e.target.value);
                      const parsed = Number(e.target.value);
                      if (Number.isFinite(parsed) && parsed > 0) {
                        setMonthlyKwh(parsed);
                      }
                    }}
                    onBlur={() => setMonthlyKwhInput(String(result.safeMonthlyKwh))}
                    className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-sm font-bold text-[#0d1f33] text-right focus:outline-none focus:border-[#1769aa]"
                  />
                </div>
                <div className="flex justify-between text-[10.5px] text-slate-400 font-mono mt-1">
                  <span>100</span>
                  <span>{Math.round(sliderMax / 2).toLocaleString('uk-UA')}</span>
                  <span>{sliderMax.toLocaleString('uk-UA')} {tr('кВт·год', 'кВт·ч')}</span>
                </div>
              </div>

              <div>
                <span className="block text-xs font-extrabold text-[#0d1f33] mb-1.5">
                  {tr('Тип об’єкта та тариф', 'Тип объекта и тариф')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTariffType('home');
                      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                      setTariffInput(String(DEFAULT_RESIDENTIAL_TARIFF_UAH));
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-bold text-left transition-colors cursor-pointer ${
                      tariffType === 'home'
                        ? 'bg-[#eff6fc] border-[#1769aa] text-[#0d1f33]'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div>{tr('Дім / Квартира', 'Дом / Квартира')}</div>
                    <div className="text-[10.5px] font-mono text-slate-500">4.32 ₴</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTariffType('business');
                      setTariffUah(DEFAULT_BUSINESS_TARIFF_UAH);
                      setTariffInput(String(DEFAULT_BUSINESS_TARIFF_UAH));
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-bold text-left transition-colors cursor-pointer ${
                      tariffType === 'business'
                        ? 'bg-[#eff6fc] border-[#1769aa] text-[#0d1f33]'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div>{tr('Бізнес (380 В)', 'Бизнес (380 В)')}</div>
                    <div className="text-[10.5px] font-mono text-slate-500">~9.60 ₴</div>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="modal-payback-tariff"
                  className="block text-xs font-extrabold text-[#0d1f33] mb-1.5"
                >
                  {tr('Тариф електроенергії (грн/кВт·год)', 'Тариф электроэнергии (грн/кВт·ч)')}
                </label>
                <input
                  id="modal-payback-tariff"
                  type="number"
                  min={1}
                  max={30}
                  step={0.1}
                  value={tariffInput}
                  onChange={(e) => {
                    setTariffInput(e.target.value);
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      setTariffUah(parsed);
                    }
                  }}
                  onBlur={() => setTariffInput(String(result.safeTariffUah))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm font-bold text-[#0d1f33] focus:outline-none focus:border-[#1769aa]"
                />
              </div>

              {isOptionalPanelsProduct && (
                <div className="pt-2 border-t border-slate-200">
                  <span className="block text-xs font-extrabold text-[#0d1f33] mb-1.5">
                    {tr('Конфігурація системи', 'Конфигурация системы')}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIncludeSolarPanels(false)}
                      className={`px-3 py-2 rounded-lg border text-xs font-bold text-left transition-colors cursor-pointer ${
                        !includeSolarPanels
                          ? 'bg-[#eff6fc] border-[#1769aa] text-[#0d1f33]'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <BatteryCharging className="w-3.5 h-3.5 text-[#1769aa] shrink-0" />
                        <span>{tr('Тільки резерв ДБЖ', 'Только резерв ИБП')}</span>
                      </div>
                      <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                        {tr('Без сонячних панелей', 'Без солнечных панелей')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncludeSolarPanels(true)}
                      className={`px-3 py-2 rounded-lg border text-xs font-bold text-left transition-colors cursor-pointer ${
                        includeSolarPanels
                          ? 'bg-amber-50 border-[#d97706] text-[#0d1f33]'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Sun className="w-3.5 h-3.5 text-[#d97706] shrink-0" />
                        <span>{tr('+ Сонячні панелі', '+ Солнечные панели')}</span>
                      </div>
                      <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                        {tr('Розрахунок СЕС і окупності', 'Расчёт СЭС и окупаемости')}
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Live Calculation Output */}
            <div className="md:col-span-6 rounded-xl bg-[#0d1f33] text-white p-4 sm:p-5 flex flex-col justify-between gap-4">
              {result.hasSolarPanels ? (
                <div>
                  <div className="text-[11px] font-bold text-[#f59e0b] uppercase tracking-wide mb-3">
                    {tr('Орієнтовна окупність (Одеса PVGIS)', 'Ориентировочная окупаемость (Одесса PVGIS)')}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-white/[0.07] border border-white/10 p-3">
                      <div className="text-[11px] text-slate-300 mb-1">
                        {tr('Термін окупності', 'Срок окупаемости')}
                      </div>
                      <div className="font-mono text-2xl font-extrabold text-sky-300 tabular-nums">
                        {result.paybackMonths ? `~${result.paybackMonths} ${tr('міс.', 'мес.')}` : '—'}
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/[0.07] border border-white/10 p-3">
                      <div className="text-[11px] text-slate-300 mb-1">
                        {tr('Економія / міс (середня)', 'Экономия / мес (средняя)')}
                      </div>
                      <div className="font-mono text-xl font-extrabold text-emerald-300 tabular-nums">
                        ~{result.monthlySavingsUah.toLocaleString('uk-UA')} ₴
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/[0.07] border border-white/10 p-3">
                      <div className="text-[11px] text-slate-300 mb-1">
                        {tr('Вигода за рік', 'Выгода за год')}
                      </div>
                      <div className="font-mono text-lg font-extrabold text-[#fbbf24] tabular-nums">
                        ~{result.annualSavingsUah.toLocaleString('uk-UA')} ₴
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/[0.07] border border-white/10 p-3">
                      <div className="text-[11px] text-slate-300 mb-1">
                        {tr('База окупності', 'База окупаемости')}
                      </div>
                      <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                        {result.indicativeCapexUah
                          ? `~${result.indicativeCapexUah.toLocaleString('uk-UA')} ₴`
                          : `~$${result.capexUsd.toLocaleString('en-US')}`}
                      </div>
                    </div>
                  </div>

                  {/* Seasonal Generation & Savings Strip */}
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-amber-400/12 border border-amber-300/25 px-2.5 py-2">
                      <div className="text-[10px] font-bold text-amber-200">{tr('Літо (чер–сер)', 'Лето (июн–авг)')}</div>
                      <div className="font-mono text-xs font-extrabold text-white tabular-nums mt-0.5">
                        ~{result.seasonalBreakdown.summer.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('м', 'м')}
                      </div>
                      <div className="font-mono text-[10px] text-amber-100/80">
                        {result.seasonalBreakdown.summer.monthlyGenKwh} {tr('кВт·г', 'кВт·ч')} · {result.seasonalBreakdown.summer.coveragePct}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-sky-400/12 border border-sky-300/25 px-2.5 py-2">
                      <div className="text-[10px] font-bold text-sky-200">{tr('Весна / Осінь', 'Весна / Осень')}</div>
                      <div className="font-mono text-xs font-extrabold text-white tabular-nums mt-0.5">
                        ~{result.seasonalBreakdown.springAutumn.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('м', 'м')}
                      </div>
                      <div className="font-mono text-[10px] text-sky-100/80">
                        {result.seasonalBreakdown.springAutumn.monthlyGenKwh} {tr('кВт·г', 'кВт·ч')} · {result.seasonalBreakdown.springAutumn.coveragePct}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/[0.06] border border-white/15 px-2.5 py-2">
                      <div className="text-[10px] font-bold text-slate-300">{tr('Зима (гру–лют)', 'Зима (дек–фев)')}</div>
                      <div className="font-mono text-xs font-extrabold text-white tabular-nums mt-0.5">
                        ~{result.seasonalBreakdown.winter.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('м', 'м')}
                      </div>
                      <div className="font-mono text-[10px] text-slate-300/80">
                        {result.seasonalBreakdown.winter.monthlyGenKwh} {tr('кВт·г', 'кВт·ч')} · {result.seasonalBreakdown.winter.coveragePct}%
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs text-slate-200">
                    <div className="flex items-center gap-2">
                      <Zap className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
                      <span>
                        {tr('Річна генерація:', 'Годовая генерация:')}{' '}
                        <strong className="font-mono text-white">
                          ~{result.estimatedAnnualGenKwh.toLocaleString('uk-UA')} {tr('кВт·год/рік', 'кВт·ч/год')}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        {tr('Середньорічне покриття:', 'Среднегодовое покрытие:')}{' '}
                        <strong className="font-mono text-white">{result.coveragePct}%</strong>
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-[11px] font-bold text-sky-300 uppercase tracking-wide mb-2">
                    {tr('Резервна система без сонячних панелей', 'Резервная система без солнечных панелей')}
                  </div>
                  <div className="rounded-xl bg-white/[0.07] border border-sky-300/20 p-3.5 space-y-2 text-xs text-slate-200 leading-relaxed">
                    <p>
                      {tr(
                        'У цьому комплекті немає сонячних панелей — він забезпечує автоматичне живлення під час відключень світла (до 10 мс), але не генерує безкоштовну сонячну енергію й не окупає платіж генерацією.',
                        'В этом комплекте нет солнечных панелей — он обеспечивает автоматическое питание при отключениях света (до 10 мс), но не генерирует бесплатную солнечную энергию и не окупает платёж генерацией.',
                      )}
                    </p>
                    <p className="text-sky-200 text-[11px]">
                      {tr(
                        '• При двозонному лічильнику «День/Ніч» (ніч 2.16 ₴ vs день 4.32 ₴) нічна зарядка АКБ може заощаджувати ~300–700 ₴/міс, але головна цінність — безперервна робота дому або бізнесу при блекаутах.',
                        '• При двухзонном счётчике «День/Ночь» (ночь 2.16 ₴ vs день 4.32 ₴) ночная зарядка АКБ экономит ~300–700 ₴/мес, но главная ценность — бесперебойная работа дома или бизнеса при блэкаутах.',
                      )}
                    </p>
                  </div>
                </div>
              )}

              {tariffType === 'home' && creditPlan && creditPlan.eligible && (
                <div className="mt-2 rounded-xl bg-white/[0.09] border border-sky-200/20 p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[10.5px] font-bold text-[#fbbf24]">
                        {tr('Розстрочка Ощадбанк 0% (ліміт до 480 000 ₴ · 120 міс.)', 'Рассрочка Ощадбанк 0% (лимит до 480 000 ₴ · 120 мес.)')}
                      </div>
                      <div className="text-sky-100 mt-0.5">
                        {tr('Платіж у 1-й рік (0%):', 'Платёж в 1-й год (0%):')}{' '}
                        <strong className="font-mono text-white">
                          {formatPlainUah(creditPlan.year1MonthlyUah)}/{tr('міс', 'мес')}
                        </strong>
                        {creditPlan.overMaxLimit && (
                          <span className="text-amber-200">
                            {' '}· {tr('власний внесок понад 480к:', 'собственный взнос свыше 480к:')}{' '}
                            <strong className="font-mono">{formatPlainUah(creditPlan.overLimitDownPaymentUah)}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                    {result.hasSolarPanels ? (
                      <div className="font-mono font-extrabold text-emerald-300 text-xs">
                        {result.monthlySavingsUah >= creditPlan.year1MonthlyUah
                          ? result.seasonalBreakdown.winter.monthlySavingsUah >= creditPlan.year1MonthlyUah
                            ? tr('Окупає платіж цілий рік!', 'Окупает платёж круглый год!')
                            : tr('Середньорічна економія перекриває платіж (пік улітку · взимку доплата)', 'Среднегодовая экономия перекрывает платёж (пик летом · зимой доплата)')
                          : `${tr('Середньорічне покриття:', 'Среднегодовое покрытие:')} ${Math.round((result.monthlySavingsUah / Math.max(1, creditPlan.year1MonthlyUah)) * 100)}%`}
                      </div>
                    ) : (
                      <div className="font-mono font-bold text-sky-200 text-[11px]">
                        {tr('Резерв ДБЖ · без генерації СЕС', 'Резерв ИБП · без генерации СЭС')}
                      </div>
                    )}
                  </div>
                  {creditPlan.overMaxLimit &&
                    !product.isKit &&
                    positionCreditAnchor?.eligibleForInstallment &&
                    positionCreditAnchor.monthlyUah &&
                    !positionCreditAnchor.overMaxLimit && (
                      <div className="text-[10.5px] text-sky-200/90 pt-1 border-t border-white/10">
                        {tr('Окремо сама позиція', 'Отдельно сама позиция')} ({formatUahFromUsd(product.price, usdUahRate)}):{' '}
                        <strong className="font-mono text-white">
                          {tr('від', 'от')} {formatPlainUah(positionCreditAnchor.monthlyUah)}/{tr('міс', 'мес')}
                        </strong>{' '}
                        {tr('без авансу під 0%', 'без аванса под 0%')}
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
                      {tr('Повні умови Ощадбанку 0% та попередження →', 'Полные условия Ощадбанка 0% и предупреждения →')}
                    </a>
                  </div>
                </div>
              )}

              {tariffType === 'business' && businessPlan && businessPlan.eligible && (
                <div className="mt-2 rounded-xl bg-white/[0.09] border border-sky-200/20 p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[10.5px] font-bold text-[#fbbf24]">
                        {tr('Фінансування бізнесу «5–7–9%» (60 міс., без ліміту 480к)', 'Финансирование бизнеса «5–7–9%» (60 мес., без лимита 480к)')}
                      </div>
                      <div className="text-sky-100 mt-0.5">
                        {tr('Орієнтовний платіж (~7% річних):', 'Ориентировочный платёж (~7% годовых):')}{' '}
                        <strong className="font-mono text-white">
                          ~{formatPlainUah(businessPlan.monthlyPaymentUah)}/{tr('міс', 'мес')}
                        </strong>
                      </div>
                    </div>
                    {result.hasSolarPanels && (
                      <div className="font-mono font-extrabold text-emerald-300 text-xs">
                        {result.monthlySavingsUah >= businessPlan.monthlyPaymentUah
                          ? tr('Середньорічна економія перекриває 5–7–9%!', 'Среднегодовая экономия перекрывает 5–7–9%!')
                          : `${tr('Покриття кредиту економією:', 'Покрытие кредита экономией:')} ${Math.round((result.monthlySavingsUah / Math.max(1, businessPlan.monthlyPaymentUah)) * 100)}%`}
                      </div>
                    )}
                  </div>
                  <div className="text-[10.5px] text-sky-200/80">
                    {tr('Для юридичних осіб і ФОП діє держпрограма 5–7–9% (розстрочка 0% до 480 тис. ₴ лише для домогосподарств).', 'Для юрлиц и ФЛП действует госпрограмма 5–7–9% (рассрочка 0% до 480 тыс. ₴ только для домохозяйств).')}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-300 leading-relaxed pt-3 border-t border-white/10">
                {result.hasSolarPanels
                  ? tr(
                      `Розраховано ${basisLabel.uk} (~${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·год/кВт·рік, власне споживання ${result.directSelfPct}% + Net Billing з урахуванням сезонів).`,
                      `Рассчитано ${basisLabel.ru} (~${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·ч/кВт·год, собственное потребление ${result.directSelfPct}% + Net Billing с учётом сезонов).`,
                    )
                  : tr(
                      `Розраховано ${basisLabel.uk}. Щоб побачити генерацію та окупність з панелями — перемкніть режим ліворуч на «+ Сонячні панелі».`,
                      `Рассчитано ${basisLabel.ru}. Чтобы увидеть генерацию и окупаемость с панелями — переключите режим слева на «+ Солнечные панели».`,
                    )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0d1f33] cursor-pointer"
            >
              {tr('Закрити', 'Закрыть')}
            </button>

            <button
              type="button"
              onClick={() => {
                const summary = [
                  `${tr('Товар', 'Товар')}: ${title} (SKU ${product.sku})`,
                  `${tr('Споживання', 'Потребление')}: ${result.safeMonthlyKwh} ${tr('кВт·год/міс', 'кВт·ч/мес')}`,
                  `${tr('Тариф', 'Тариф')}: ${result.safeTariffUah} грн/кВт·год (${tariffType === 'business' ? tr('Бізнес 380 В', 'Бизнес 380 В') : tr('Дім / Квартира', 'Дом / Квартира')})`,
                  result.hasSolarPanels
                    ? `${tr('Орієнтовна економія', 'Ориентировочная экономия')}: ~${result.annualSavingsUah.toLocaleString('uk-UA')} грн/рік (${tr('літо', 'лето')} ~${result.seasonalBreakdown.summer.monthlySavingsUah} ₴/м, ${tr('зима', 'зима')} ~${result.seasonalBreakdown.winter.monthlySavingsUah} ₴/м)${result.paybackMonths ? ` · ${tr('окупність', 'окупаемость')} ~${result.paybackMonths} ${tr('міс.', 'мес.')}` : ''}`
                    : tr('Режим: резервне живлення ДБЖ без сонячних панелей', 'Режим: резервное питание ИБП без солнечных панелей'),
                  tariffType === 'business' && businessPlan?.eligible
                    ? `${tr('Програма 5-7-9%', 'Программа 5-7-9%')}: ~${formatPlainUah(businessPlan.monthlyPaymentUah)}/міс (60 міс., 7%)`
                    : creditPlan?.eligible
                      ? `${tr('Ощадбанк 0%', 'Ощадбанк 0%')}: ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс${creditPlan.overMaxLimit ? ` (внесок понад 480к: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)})` : ''}`
                      : '',
                ]
                  .filter(Boolean)
                  .join('\n');

                track({ name: 'cta_click', placement: 'section', scenario: 'solar' });
                trackEvent('calculator_used', {
                  tariff_type: tariffType,
                  monthly_kwh: result.safeMonthlyKwh,
                  recommended_kw: result.systemKw,
                  submitted: true,
                });

                onClose();
                onRequestQuote(product, summary, result.capexUsd);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-[#0d1f33] hover:text-white text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
            >
              {tr('Отримати точний кошторис', 'Получить точную смету')}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
