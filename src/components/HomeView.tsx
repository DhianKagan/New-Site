import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  CheckCircle2,
  ArrowRight,
  Info,
  PhoneCall,
  Send,
  ShieldCheck,
  Truck,
  Zap,
} from 'lucide-react';
import type { Deal, Product, ProductCategory, ProjectCase } from '../types.ts';
import { BRAND_PARTNERS, COMPANY_INFO } from '../data/siteContent.ts';
import { PerformanceProfiler } from './PerformanceProfiler.tsx';
import { ProductCardSkeleton } from './CatalogSkeletons.tsx';
import { ProductCard } from './ProductCard.tsx';
import { BatterySizingCalculator } from './BatterySizingCalculator.tsx';
import { SmartImage } from './SmartImage.tsx';
import { HowItWorks } from './HowItWorks.tsx';
import { OurTeamSection } from './OurTeamSection.tsx';
import { FaqSection } from './FaqSection.tsx';
import { VideoBackground } from './VideoBackground.tsx';
import { getAttributionSummary, resolveAnalyticsMoney, track, trackEvent, type Property, type Scenario } from '../lib/analytics.ts';
import { formatUahFromUsd, type ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  getProductMonthlyAnchor,
  OSCHAD_MAX_TERM_MONTHS,
  OSCHAD_STATE_COMPENSATION_PRESETS,
  OSCHAD_TERM_PRESETS,
} from '../lib/installment.ts';
import {
  calculateSolarPayback,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  ODESA_ANNUAL_YIELD_PER_KW,
  type PaybackSystemMode,
} from '../lib/calculators.ts';
import { getActiveLocale, tr } from '../lib/i18n.ts';
import { formatUaPhone, isValidUaPhone } from '../lib/leadForm.ts';

interface HomeViewProps {
  products: Product[];
  projects: ProjectCase[];
  telegramUrl?: string;
  isStaff?: boolean;
  wishlistIds?: string[];
  compareIds?: string[];
  onNavigateShop: (cat?: ProductCategory | 'all') => void;
  onNavigateServices: () => void;
  onNavigateProjects: () => void;
  onNavigateCreditTerms?: () => void;
  onOpenLeadModal: (
    topic: string,
    estimatedTotalUsd?: number,
    placement?: 'hero' | 'sticky' | 'section' | 'footer',
    initialNotes?: string,
  ) => void;
  onSelectProduct: (product: Product) => void;
  onQuickViewProduct?: (product: Product) => void;
  onToggleWishlist?: (product: Product) => void;
  onToggleCompare?: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onCalculatePayback?: (product: Product) => void;
  onSelectCase: (project: ProjectCase) => void;
  onLeadCreated: (deal: Deal) => void;
  onOpenCrm: () => void;
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
}

type ShowcaseTab = 'backup-kits' | 'solar-kits' | 'hardware';
type HomeCalculatorMode = 'solar' | 'battery';

const HOME_VIDEO_SEGMENTS = {
  hero: { start: 0, end: 6, tint: 'sky' },
  brands: { start: 6, end: 11, tint: 'daylight' },
  calculator: { start: 17, end: 23, tint: 'azure' },
  showcase: { start: 23, end: 29, tint: 'cobalt' },
  audit: { start: 29, end: 35, tint: 'indigo' },
  projects: { start: 35, end: 41, tint: 'sapphire' },
  process: { start: 41, end: 47, tint: 'ocean' },
  brief: { start: 53, end: 59, tint: 'sky' },
} as const;

const isKitProduct = (p: Product) => p.isKit || p.cat === 'kits';
const isSolarKitProduct = (p: Product) => {
  const titleLower = p.title.toLowerCase();
  return titleLower.includes('сес') || titleLower.includes('соняч');
};

export function HomeView({
  products,
  projects,
  telegramUrl,
  isStaff = false,
  wishlistIds = [],
  compareIds = [],
  onNavigateShop,
  onNavigateServices,
  onNavigateProjects,
  onNavigateCreditTerms,
  onOpenLeadModal,
  onSelectProduct,
  onQuickViewProduct,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onCalculatePayback,
  onSelectCase,
  onLeadCreated,
  onOpenCrm,
  usdUahRate,
  rateMeta,
}: HomeViewProps) {
  const isRussian = getActiveLocale() === 'ru';
  const [showcaseTab, setShowcaseTab] = useState<ShowcaseTab>('backup-kits');
  const [showBankDetails, setShowBankDetails] = useState(false);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [caseSeg, setCaseSeg] = useState<'all' | 'b2b' | 'b2c'>('all');

  const safeHeroIdx = projects.length > 0 ? ((heroIdx % projects.length) + projects.length) % projects.length : 0;
  const activeHeroCase = projects[safeHeroIdx];

  useEffect(() => {
    if (heroPaused || projects.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % projects.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [heroPaused, projects.length]);

  // Unified Home Calculator state
  const [calculatorMode, setCalculatorMode] = useState<HomeCalculatorMode>(() =>
    typeof window !== 'undefined' && window.location.hash === '#battery-sizing-calculator' ? 'battery' : 'solar',
  );
  const [batteryCriticalSharePct, setBatteryCriticalSharePct] = useState<65 | 100>(100);
  const [monthlyKwh, setMonthlyKwh] = useState(600);
  const [monthlyKwhInput, setMonthlyKwhInput] = useState('600');
  const [calcTariffType, setCalcTariffType] = useState<'home' | 'business'>('home');
  const [calcSystemMode, setCalcSystemMode] = useState<PaybackSystemMode>('hybrid');
  const [tariffUah, setTariffUah] = useState(DEFAULT_RESIDENTIAL_TARIFF_UAH);
  const [tariffInput, setTariffInput] = useState(String(DEFAULT_RESIDENTIAL_TARIFF_UAH));
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const [stateCompensationPct, setStateCompensationPct] = useState<number>(0);

  useEffect(() => {
    const syncCalcModeFromHash = () => {
      if (window.location.hash === '#battery-sizing-calculator') {
        setCalculatorMode('battery');
        document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
      } else if (window.location.hash === '#payback-calculator') {
        setCalculatorMode('solar');
      }
    };
    window.addEventListener('hashchange', syncCalcModeFromHash);
    return () => window.removeEventListener('hashchange', syncCalcModeFromHash);
  }, []);

  // Engineering Brief Form state
  const [taskType, setTaskType] = useState('Резервне живлення (квартира / дім)');
  const [loads, setLoads] = useState<string[]>(['Газовий котел', 'Холодильник']);
  const [city, setCity] = useState('Одеса (Таїрова / Фонтан / Центр)');
  const [channel, setChannel] = useState('Telegram');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdBrief, setCreatedBrief] = useState<Deal | null>(null);
  const briefFormStarted = useRef(false);
  const calcTrackedRef = useRef(false);

  function getFormScenario(topic: string): Scenario {
    if (/сес|соняч|solar/i.test(topic)) return 'solar';
    if (/гібрид|гибрид|hybrid/i.test(topic)) return 'hybrid';
    if (/резерв|backup|живлен/i.test(topic)) return 'backup';
    return 'unspecified';
  }

  function getFormProperty(topic: string): Property {
    if (/бізнес|бизнес|сто|business/i.test(topic)) return 'business';
    if (/дім|дом|house/i.test(topic)) return 'house';
    return 'apartment';
  }

  const { backupKits, solarKits, popularHardware, fallbackKits } = useMemo(() => {
    const allKits = products.filter(isKitProduct);
    const backupCandidates = allKits.filter((p) => !isSolarKitProduct(p));
    const solarCandidates = allKits.filter(isSolarKitProduct);
    return {
      backupKits: [
        ...backupCandidates.filter((p) => p.price > 0),
        ...backupCandidates.filter((p) => p.price <= 0),
      ].slice(0, 3),
      solarKits: [
        ...solarCandidates.filter((p) => p.price > 0),
        ...solarCandidates.filter((p) => p.price <= 0),
      ].slice(0, 3),
      popularHardware: products
        .filter(
          (p) =>
            !p.isKit &&
            p.price > 0 &&
            (p.cat === 'inverters' || p.cat === 'batteries') &&
            (p.brand === 'Deye' || p.brand === 'SolaX'),
        )
        .slice(0, 3),
      fallbackKits: allKits.slice(0, 3),
    };
  }, [products]);

  const activeShowcase =
    showcaseTab === 'backup-kits'
      ? backupKits.length
        ? backupKits
        : fallbackKits
      : showcaseTab === 'solar-kits'
        ? solarKits.length
          ? solarKits
          : fallbackKits
        : popularHardware;

  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);
  const compareSet = useMemo(() => new Set(compareIds), [compareIds]);

  const showcaseGridClass =
    activeShowcase.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-6'
      : activeShowcase.length === 2
        ? 'grid grid-cols-1 md:grid-cols-2 gap-6'
        : 'grid grid-cols-1 md:grid-cols-3 gap-6';

  const visibleCases = useMemo(
    () => projects.filter((p) => caseSeg === 'all' || p.seg === caseSeg).slice(0, 6),
    [projects, caseSeg],
  );

  // Payback Calculator math (PVGIS Odesa ~1230 kWh/year per 1 kW PV + self-consumption & Net Billing)
  const payback = useMemo(
    () =>
      calculateSolarPayback({
        monthlyKwh,
        tariffType: calcTariffType,
        systemMode: calcSystemMode,
        tariffUah,
        usdUahRate,
        products,
      }),
    [monthlyKwh, calcTariffType, calcSystemMode, tariffUah, usdUahRate, products],
  );
  const {
    safeMonthlyKwh,
    safeTariffUah,
    recommendedKw,
    estimatedAnnualGenKwh,
    annualSavingsUah,
    monthlySavingsUah,
    coveragePct,
    directSelfPct,
    matchedProducts: matchedCalculatorProducts,
    primaryKit: primaryCalcKit,
    indicativeCapexUah,
    paybackMonths,
  } = payback;

  const resolvedUsdRate =
    usdUahRate && usdUahRate > 0
      ? usdUahRate
      : rateMeta?.nbuRate && rateMeta.nbuRate > 0
        ? rateMeta.nbuRate
        : 42;

  const fxBadgeText = useMemo(() => {
    if (rateMeta?.source === 'nbu' && rateMeta.nbuRate) {
      return `${tr('Курс НБУ (bank.gov.ua):', 'Курс НБУ (bank.gov.ua):')} ${rateMeta.nbuRate.toFixed(2)} ₴/$${rateMeta.nbuDate ? ` (${rateMeta.nbuDate})` : ''}`;
    }
    if (rateMeta?.source === 'company' && usdUahRate) {
      return `${tr('Комерційний курс:', 'Коммерческий курс:')} ${usdUahRate.toFixed(2)} ₴/$`;
    }
    return `${tr('Резервний курс:', 'Резервный курс:')} ${resolvedUsdRate.toFixed(2)} ₴/$`;
  }, [rateMeta, usdUahRate, resolvedUsdRate]);

  const heroMonthlyAnchors = useMemo(() => {
    const effRate = resolvedUsdRate;
    const backupKit = backupKits[0] ?? fallbackKits[0];
    const solar6Kit = solarKits.find((p) => /5\s*кВт|6\s*кВт/i.test(p.title)) ?? solarKits[0];
    const solar10Kit = solarKits.find((p) => /10\s*кВт|12\s*кВт/i.test(p.title)) ?? solarKits[1] ?? solarKits[0];

    const backupPriceUsd = backupKit && backupKit.price > 0 ? backupKit.price : 2600;
    const solar6PriceUsd = solar6Kit && solar6Kit.price > 0 ? solar6Kit.price : 5200;
    const solar10PriceUsd = solar10Kit && solar10Kit.price > 0 ? solar10Kit.price : 8200;

    return {
      backupMonthly: getProductMonthlyAnchor(backupPriceUsd, effRate, OSCHAD_MAX_TERM_MONTHS).monthlyUah ?? 910,
      solar6KwMonthly: getProductMonthlyAnchor(solar6PriceUsd, effRate, OSCHAD_MAX_TERM_MONTHS).monthlyUah ?? 1820,
      solar10KwMonthly: getProductMonthlyAnchor(solar10PriceUsd, effRate, OSCHAD_MAX_TERM_MONTHS).monthlyUah ?? 2870,
    };
  }, [backupKits, fallbackKits, solarKits, resolvedUsdRate]);

  const effectiveCalcCapexUah = useMemo(() => {
    const effRate = resolvedUsdRate;
    return (
      indicativeCapexUah ??
      (payback.usedCatalogKitPrice && primaryCalcKit && primaryCalcKit.price > 0
        ? Math.round(primaryCalcKit.price * effRate)
        : Math.round(recommendedKw * payback.capexPerKwUsd * effRate))
    );
  }, [indicativeCapexUah, payback.usedCatalogKitPrice, payback.capexPerKwUsd, primaryCalcKit, recommendedKw, resolvedUsdRate]);

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: effectiveCalcCapexUah,
        termMonths: creditTermMonths,
        stateCompensationPct,
      }),
    [effectiveCalcCapexUah, creditTermMonths, stateCompensationPct],
  );

  const businessPlan = useMemo(
    () =>
      calculateBusiness579Financing({
        priceUah: effectiveCalcCapexUah,
        termMonths: Math.min(60, Math.max(12, creditTermMonths)),
        annualRatePct: 7,
      }),
    [effectiveCalcCapexUah, creditTermMonths],
  );

  const calcGridClass =
    matchedCalculatorProducts.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-6'
      : matchedCalculatorProducts.length === 2
        ? 'grid grid-cols-1 md:grid-cols-2 gap-6'
        : 'grid grid-cols-1 md:grid-cols-3 gap-6';

  function toggleLoad(val: string) {
    setLoads((prev) => (prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val]));
  }

  async function handleBriefSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const scenario = getFormScenario(taskType);
    if (!isValidUaPhone(phone)) {
      setFormError(
        tr('Вкажіть номер телефону у форматі +380 XX XXX XX XX', 'Укажите номер телефона в формате +380 XX XXX XX XX'),
      );
      track({ name: 'form_error', field: 'phone', placement: 'section', scenario });
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim() || 'Клієнт із головної форми',
          phone,
          city,
          channel,
          topic: taskType,
          taskType,
          loads,
          website,
          attribution: getAttributionSummary(),
          consent: true,
        }),
      });
      const data = (await resp.json()) as { deal?: Deal; error?: string };
      if (!resp.ok || !data.deal) {
        setFormError(data.error || tr('Помилка відправки заявки', 'Ошибка отправки заявки'));
        track({ name: 'form_error', field: 'phone', placement: 'section', scenario });
      } else {
        setCreatedBrief(data.deal);
        const leadMoney = resolveAnalyticsMoney(0, usdUahRate);
        track({ name: 'lead_submit', property: getFormProperty(taskType), placement: 'section', scenario });
        trackEvent('generate_lead', {
          lead_topic: taskType,
          placement: 'section',
          scenario,
          value: leadMoney.value,
          currency: leadMoney.currency,
        });
        onLeadCreated(data.deal);
        setPhone('');
        setCustomerName('');
      }
    } catch {
      setFormError(
        tr(
          'Сервер заявок зараз недоступний. Зателефонуйте нам напряму: +38 (050) 777-71-72.',
          'Сервер заявок временно недоступен. Позвоните нам напрямую: +38 (050) 777-71-72.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {/* Hero + 3-Scenario Fork */}
      <section className="relative overflow-hidden isolate border-b border-sky-200/45 py-10 sm:py-12">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.hero.tint}
          start={HOME_VIDEO_SEGMENTS.hero.start}
          end={HOME_VIDEO_SEGMENTS.hero.end}
          autoPlay
          loop
          muted
          playsInline
          brightness={0.56}
        />
        <div className="relative ec-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch mb-6">
            <div className="lg:col-span-7 min-w-0 flex flex-col justify-center ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 break-words hyphens-none">
              <div className="text-[11px] sm:text-xs font-extrabold text-[#0b66b2] uppercase tracking-[0.06em] mb-2">
                {tr('Держпрограма «Моя енергонезалежність» · Ощадбанк 0% · Одеса', 'Госпрограмма «Моя энергонезависимость» · Ощадбанк 0% · Одесса')}
              </div>
              <h1 className="text-[clamp(1.4rem,3.1vw,2.2rem)] font-bold text-[#07213e] leading-[1.15] tracking-[-0.02em] mb-3.5">
                {tr('Сонячні станції та резерв світла', 'Солнечные станции и резерв света')}{' '}
                <span className="text-[#0b66b2]">
                  {tr(
                    `від ${heroMonthlyAnchors.backupMonthly.toLocaleString('uk-UA')} ₴/міс під 0%`,
                    `от ${heroMonthlyAnchors.backupMonthly.toLocaleString('uk-UA')} ₴/мес под 0%`,
                  )}
                </span>
              </h1>
              <p className="text-[14.5px] sm:text-[15px] text-[#1c3d5e] font-medium leading-[1.55] mb-3 max-w-[62ch]">
                {tr(
                  'Енергонезалежність тут і зараз без років очікування накопичень: Deye, SolaX, Solis і Dyness під ключ у держрозстрочку Ощадбанку — до 480 000 ₴ без застави, 0% у 1-й рік та до 120 місяців.',
                  'Энергонезависимость здесь и сейчас без лет ожидания накоплений: Deye, SolaX, Solis и Dyness под ключ в госрассрочку Ощадбанка — до 480 000 ₴ без залога, 0% в 1-й год и до 120 месяцев.',
                )}
              </p>
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono font-bold text-[#0b66b2]">
                <span>{fxBadgeText}</span>
                <span className="text-[#1c3d5e]/75">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowBankDetails(true);
                    document.getElementById('oschad-program-details')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="font-sans underline decoration-[#0b66b2]/45 hover:text-[#07213e] cursor-pointer"
                >
                  {tr('Умови 1–10 кВт, ліміт 480к та попередження банку', 'Условия 1–10 кВт, лимит 480к и предупреждения банка')}
                </button>
                <span className="text-[#1c3d5e]/75">·</span>
                <a
                  href="/credit-terms"
                  onClick={(e) => {
                    if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigateCreditTerms();
                    }
                  }}
                  className="font-sans underline decoration-[#0b66b2]/45 hover:text-[#07213e]"
                >
                  {tr('Повні умови розстрочки та кредиту →', 'Полные условия рассрочки и кредита →')}
                </a>
              </div>

              {/* Quick Interactive Credit Estimator Presets in Hero */}
              <div className="grid grid-cols-3 gap-2 mb-5">
                {[
                  {
                    id: 'backup',
                    title: tr('Резерв ДБЖ 6 кВт', 'Резерв ИБП 6 кВт'),
                    monthly: heroMonthlyAnchors.backupMonthly,
                    action: () => {
                      setCalculatorMode('battery');
                      document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                    },
                  },
                  {
                    id: 'solar6',
                    title: tr('СЕС 6 кВт + АКБ', 'СЭС 6 кВт + АКБ'),
                    monthly: heroMonthlyAnchors.solar6KwMonthly,
                    action: () => {
                      setCalculatorMode('solar');
                      setCalcTariffType('home');
                      setCalcSystemMode('hybrid');
                      setMonthlyKwh(600);
                      document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                    },
                  },
                  {
                    id: 'solar10',
                    title: tr('СЕС 10 кВт + 10 кВт·год', 'СЭС 10 кВт + 10 кВт·ч'),
                    monthly: heroMonthlyAnchors.solar10KwMonthly,
                    action: () => {
                      setCalculatorMode('solar');
                      setCalcTariffType('home');
                      setCalcSystemMode('hybrid');
                      setMonthlyKwh(1000);
                      document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                    },
                  },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={preset.action}
                    className="rounded-xl border border-sky-200/85 bg-white/85 hover:bg-white hover:border-[#0b66b2] px-3 py-2 text-left transition-colors cursor-pointer shadow-2xs"
                  >
                    <div className="text-[11px] font-bold text-[#133659] truncate">{preset.title}</div>
                    <div className="font-mono text-sm sm:text-[15px] font-extrabold text-[#0b66b2] tabular-nums mt-0.5">
                      {tr('Від', 'От')} {preset.monthly.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCalculatorMode('battery');
                    document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex min-h-12 items-center gap-2 px-5 py-3 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07213e]"
                >
                  {tr('Розрахувати платіж 0%', 'Рассчитать платёж 0%')}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    track({ name: 'cta_click', placement: 'hero', scenario: 'unspecified' });
                    onOpenLeadModal('Оформлення держрозстрочки 0% (Ощадбанк) з першого екрана', undefined, 'hero');
                  }}
                  className="inline-flex min-h-12 items-center gap-2 px-4 py-3 rounded-xl bg-white/85 hover:bg-white border border-sky-200/85 text-[#07213e] text-sm font-bold transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                >
                  <ShieldCheck className="w-4 h-4 text-[#0d9488]" />
                  {tr('Подати заявку на 0%', 'Подать заявку на 0%')}
                </button>
                <a
                  href={COMPANY_INFO.phone1Href}
                  onClick={() => track({ name: 'phone_click', placement: 'hero', scenario: 'unspecified' })}
                  className="inline-flex min-h-12 items-center gap-2 px-4 py-3 rounded-xl bg-white/80 hover:bg-white border border-sky-200/80 text-[#07213e] text-sm font-bold transition-colors whitespace-nowrap shadow-xs"
                >
                  <PhoneCall className="w-4 h-4 text-[#0b66b2]" />
                  {tr('Подзвонити', 'Позвонить')}
                </a>
                {telegramUrl && (
                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      track({ name: 'messenger_click', placement: 'hero', scenario: 'unspecified', channel: 'telegram' });
                    }}
                    className="inline-flex min-h-12 items-center gap-1.5 px-3.5 py-3 rounded-xl border border-[#0b66b2]/25 bg-[#e6f2fc]/90 hover:bg-[#d7ebfb] text-[#0b66b2] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {tr('Telegram')}
                  </a>
                )}
              </div>

              <div className="flex flex-wrap gap-x-6 gap-y-2 mt-5 pt-4 border-t border-sky-200/75 text-xs font-bold text-[#07213e]">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#0d9488]" strokeWidth={2.5} />
                  {tr('0% у 1-й рік · 5% (2-й) · 7% (3-й)', '0% в 1-й год · 5% (2-й) · 7% (3-й)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#0d9488]" strokeWidth={2.5} />
                  {tr('До 480 000 ₴ без застави до 120 міс.', 'До 480 000 ₴ без залога до 120 мес.')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#0d9488]" strokeWidth={2.5} />
                  {tr('Рахунок-фактура для банку за 1 день', 'Счёт-фактура для банка за 1 день')}
                </span>
              </div>
            </div>

            <div className="lg:col-span-5 flex items-stretch">
              {activeHeroCase && (
                <div
                  className="relative w-full min-h-[290px] sm:min-h-[320px] h-full rounded-2xl overflow-hidden border border-white/60 bg-[#07213e] shadow-xl group"
                  onMouseEnter={() => setHeroPaused(true)}
                  onMouseLeave={() => setHeroPaused(false)}
                >
                  <button
                    type="button"
                    onClick={() => onSelectCase(activeHeroCase)}
                    aria-label={`${tr('Детальніше про об’єкт', 'Подробнее об объекте')}: ${isRussian ? activeHeroCase.titleRu ?? activeHeroCase.title : activeHeroCase.title}`}
                    className="block relative w-full h-full text-left cursor-pointer"
                  >
                    <SmartImage
                      key={`${activeHeroCase.id}-${activeHeroCase.img}`}
                      src={activeHeroCase.img}
                      alt={`${isRussian ? activeHeroCase.titleRu ?? activeHeroCase.title : activeHeroCase.title} — ${isRussian ? activeHeroCase.specsRu ?? activeHeroCase.specs : activeHeroCase.specs} | Energo Comfort Одеса`}
                      priority
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#041830]/92 via-[#041830]/25 to-[#041830]/15 flex flex-col justify-between p-4 sm:p-5 text-white">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-[#07213e]/75 backdrop-blur-sm border border-sky-200/25 text-[11px] font-bold text-sky-100">
                          {isRussian ? activeHeroCase.tagRu ?? activeHeroCase.tag : activeHeroCase.tag}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#07213e]/75 backdrop-blur-sm border border-sky-200/25 font-mono text-[11px] font-bold text-white tabular-nums">
                          {safeHeroIdx + 1} / {projects.length}
                        </span>
                      </div>

                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-sky-200 mb-0.5 line-clamp-1">
                            {isRussian ? activeHeroCase.titleRu ?? activeHeroCase.title : activeHeroCase.title}
                          </div>
                          <div className="text-[13.5px] sm:text-[15px] font-bold leading-snug line-clamp-2">
                            {(isRussian ? activeHeroCase.specsRu ?? activeHeroCase.specs : activeHeroCase.specs) || activeHeroCase.solution}
                          </div>
                        </div>
                        <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-sky-200 whitespace-nowrap shrink-0 group-hover:text-white">
                          {tr('Деталі')} →
                        </span>
                      </div>
                    </div>
                  </button>

                  {projects.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHeroIdx((prev) => (prev - 1 + projects.length) % projects.length);
                        }}
                        aria-label={tr('Попередній об’єкт', 'Предыдущий объект')}
                        className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-[#07213e]/75 hover:bg-[#0b66b2] text-white border border-white/30 backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer shadow-md"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHeroIdx((prev) => (prev + 1) % projects.length);
                        }}
                        aria-label={tr('Наступний об’єкт', 'Следующий объект')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-[#07213e]/75 hover:bg-[#0b66b2] text-white border border-white/30 backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer shadow-md"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch break-words hyphens-none">
            <div className="ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('01. Квартира та дім', '01. Квартира и дом')}</span>
                  <span className="font-mono text-xs font-extrabold text-[#fbbf24]">
                    {tr('Від', 'От')} {heroMonthlyAnchors.backupMonthly.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </span>
                </div>
                <h3 className="text-[17px] font-extrabold text-white mb-2">{tr('Резервне живлення 0%', 'Резервное питание 0%')}</h3>
                <p className="text-[13px] text-sky-50/90 leading-[1.6]">
                  {tr('Інвертор + АКБ LiFePO4: котел, холодильник, роутер та світло працюють автоматично при блекауті. Розстрочка до 120 міс.', 'Инвертор и аккумулятор LiFePO4 автоматически питают котёл, холодильник, роутер и свет при отключении. Рассрочка до 120 мес.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCalculatorMode('battery');
                  document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
              >
                {tr('Підібрати за приладами та кредитом →', 'Подобрать по приборам и кредиту →')}
              </button>
            </div>

            <div className="ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('02. Приватний сектор', '02. Частный сектор')}</span>
                  <span className="font-mono text-xs font-extrabold text-[#fbbf24]">
                    {tr('Від', 'От')} {heroMonthlyAnchors.solar6KwMonthly.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </span>
                </div>
                <h3 className="text-[17px] font-extrabold text-white mb-2">{tr('Сонячні станції під 0%', 'Солнечные станции под 0%')}</h3>
                <p className="text-[13px] text-sky-50/90 leading-[1.6]">
                  {tr('Гібридні СЕС 6–12 кВт за держпрограмою Ощадбанку: середньорічна економія на тарифі 4.32 ₴ допомагає перекривати щомісячний платіж.', 'Гибридные СЭС 6–12 кВт по госпрограмме Ощадбанка: среднегодовая экономия по тарифу 4.32 ₴ помогает перекрывать ежемесячный платёж.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowcaseTab('solar-kits');
                  document.getElementById('home-kits')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
              >
                {tr('Дивитись готові СЕС (ціни /міс) →', 'Посмотреть готовые СЭС (цены /мес) →')}
              </button>
            </div>

            <div className="ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('03. Бізнес 380 В і магазин', '03. Бизнес 380 В и магазин')}</span>
                  <span className="font-mono text-xs font-extrabold text-emerald-300">5–7–9% / Net Billing</span>
                </div>
                <h3 className="text-[17px] font-extrabold text-white mb-2">{tr('Станції 30–110 кВт та каталог', 'Станции 30–110 кВт и каталог')}</h3>
                <p className="text-[13px] text-sky-50/90 leading-[1.6]">
                  {tr('Рішення для СТО, готелів, заводів (окупність ~2 роки) або окремі інвертори, панелі й АКБ зі складу в Одесі.', 'Решения для СТО, гостиниц и заводов (окупаемость ~2 года), а также отдельные инверторы, панели и АКБ со склада в Одессе.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateShop('inverters')}
                className="text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
              >
                {tr('Відкрити каталог (від ₴/міс) →', 'Открыть каталог (от ₴/мес) →')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Official Brand Partners + Oschadbank 3-Step State Program Strip */}
      <section className="relative overflow-hidden isolate border-b border-sky-200/45 py-6">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.brands.tint}
          start={HOME_VIDEO_SEGMENTS.brands.start}
          end={HOME_VIDEO_SEGMENTS.brands.end}
          brightness={0.56}
        />
        <div className="relative ec-container space-y-4">
          <div className="ec-glass-plate rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#07213e] shrink-0 whitespace-nowrap">
              {tr('Офіційні бренди обладнання')}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 flex-1">
              {BRAND_PARTNERS.map((b) => (
                <div
                  key={b.name}
                  title={b.name}
                  className="h-14 px-3 rounded-xl border border-sky-100/90 bg-white/85 flex items-center justify-center overflow-hidden"
                >
                  <SmartImage
                    src={b.logo}
                    alt={`${b.name} — офіційне обладнання Energo Comfort`}
                    loading="lazy"
                    className={`${b.sizeClass} object-contain`}
                  />
                </div>
              ))}
            </div>
          </div>

          <div id="oschad-program-details" className="ec-glass-plate rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
              <div className="rounded-xl bg-white/80 border border-sky-200/80 p-3.5">
                <div className="text-[11px] font-extrabold text-[#0b66b2] mb-1">
                  {tr('01. Інженерний підбір та рахунок', '01. Инженерный подбор и счёт')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('Готуємо специфікацію під ваші прилади', 'Готовим спецификацию под ваши приборы')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('Перевіряємо фази, пускові струми й виставляємо офіційний рахунок-фактуру під вимоги банку (у т.ч. якщо вартість > 480 тис. ₴).', 'Проверяем фазы, пусковые токи и выставляем официальный счёт-фактуру для банка (в т.ч. если стоимость > 480 тыс. ₴).')}
                </p>
              </div>
              <div className="rounded-xl bg-white/80 border border-sky-200/80 p-3.5">
                <div className="text-[11px] font-extrabold text-[#0b66b2] mb-1">
                  {tr('02. Погодження Ощадбанком під 0%', '02. Согласование Ощадбанком под 0%')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('10 000 – 480 000 ₴ до 120 міс. без застави', '10 000 – 480 000 ₴ до 120 мес. без залога')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('1-й рік 0%, 2-й — 5%, 3-й — 7%, з 4-го — UIRD 3м + 7% (комісія 1.5%). Дострокове погашення без штрафів у будь-який момент.', '1-й год 0%, 2-й — 5%, 3-й — 7%, с 4-го — UIRD 3м + 7% (комиссия 1.5%). Досрочное погашение без штрафов в любой момент.')}
                </p>
              </div>
              <div className="rounded-xl bg-white/80 border border-sky-200/80 p-3.5">
                <div className="text-[11px] font-extrabold text-[#0d9488] mb-1">
                  {tr('03. Монтаж за 2–5 днів і запуск до 180 дн.', '03. Монтаж за 2–5 дней и ввод до 180 дн.')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('Акти введення та гарантія від Energo Comfort', 'Акты ввода и гарантия от Energo Comfort')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('Власна бригада в Одесі монтує СЕС/ДБЖ та передає акт для підтвердження цільового використання в банку.', 'Своя бригада в Одессе монтирует СЭС/ИБП и передаёт акт для подтверждения целевого использования в банке.')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-sky-200/75 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#1c3d5e] font-medium">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#07213e]">
                  <Info className="w-3.5 h-3.5 text-[#0b66b2]" />
                  {tr('Постанова КМУ №673: приватний будинок ≤ 250 м², обладнання 1–10 кВт', 'Постановление КМУ №673: частный дом ≤ 250 м², оборудование 1–10 кВт')}
                </span>
                <span>{tr('Для квартир або >10 кВт — «Моя нова енергія» чи бізнес «5–7–9%»', 'Для квартир или >10 кВт — «Моя новая энергия» или бизнес «5–7–9%»')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/credit-terms"
                  onClick={(e) => {
                    if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigateCreditTerms();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs font-extrabold transition-colors"
                >
                  <span>{tr('Усі умови кредиту та графік платежів →', 'Все условия кредита и график платежей →')}</span>
                </a>
                <button
                  type="button"
                  aria-expanded={showBankDetails}
                  onClick={() => setShowBankDetails((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e6f2fc] hover:bg-[#d7ebfb] border border-[#0b66b2]/25 text-[#0b66b2] text-xs font-extrabold cursor-pointer transition-colors"
                >
                  <span>
                    {showBankDetails
                      ? tr('Згорнути умови й попередження', 'Свернуть условия и предупреждения')
                      : tr('Детальні умови та офіційні попередження банку', 'Детальные условия и официальные предупреждения банка')}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showBankDetails ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {showBankDetails && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                <div className="rounded-xl bg-white/90 border border-sky-200/85 p-4 space-y-2.5 text-xs text-[#1c3d5e]">
                  <div className="font-extrabold text-[#07213e] text-[13px]">
                    {tr('Ключові правила держпрограми Ощадбанку «Моя енергонезалежність»', 'Ключевые правила госпрограммы Ощадбанка «Моя энергонезависимость»')}
                  </div>
                  <ul className="list-disc pl-4 space-y-1.5 leading-relaxed">
                    <li>
                      <strong className="text-[#07213e]">{tr('Сума понад 480 000 ₴:', 'Сумма свыше 480 000 ₴:')}</strong>{' '}
                      {tr('ліміт державної позики становить 480 000 ₴. Якщо кошторис станції вищий (наприклад 650 000 ₴), банк перераховує до 480 000 ₴, а різницю ви сплачуєте постачальнику власними коштами.', 'лимит госзайма составляет 480 000 ₴. Если смета станции выше (например 650 000 ₴), банк перечисляет до 480 000 ₴, а разницу вы оплачиваете поставщику своими средствами.')}
                    </li>
                    <li>
                      <strong className="text-[#07213e]">{tr('Пільгова ставка та дострокове погашення:', 'Льготная ставка и досрочное погашение:')}</strong>{' '}
                      {tr('0% — 1-й рік, 5% — 2-й рік, 7% — 3-й рік, UIRD 3м + 7% — з 4-го року; разова комісія 1.5% (орієнтовна РРПС на повний строк до 25.52%). Зручно оформити 120 міс. для мінімального платежу й погасити достроково за 1–3 роки без штрафів.', '0% — 1-й год, 5% — 2-й год, 7% — 3-й год, UIRD 3м + 7% — с 4-го года; разовая комиссия 1.5% (ориентир РРПС на полный срок до 25.52%). Удобно взять 120 мес. для минимального платежа и закрыть досрочно за 1–3 года без штрафов.')}
                    </li>
                    <li>
                      <strong className="text-[#07213e]">{tr('Вимоги до об’єкта й позичальника:', 'Требования к объекту и заёмщику:')}</strong>{' '}
                      {tr('громадянин України 21–65 років, власник/співвласник приватного будинку чи таунхауса загальною площею до 250 м², особистий рахунок ОСР, обладнання СЕС/гібрид/АКБ потужністю 1–10 кВт (1 кредит на домогосподарство).', 'гражданин Украины 21–65 лет, владелец/совладелец частного дома или таунхауса общей площадью до 250 м², личный счёт ОСР, оборудование СЭС/гибрид/АКБ мощностью 1–10 кВт (1 кредит на домохозяйство).')}
                    </li>
                    <li>
                      <strong className="text-[#07213e]">{tr('Альтернативи для квартир і бізнесу:', 'Альтернативы для квартир и бизнеса:')}</strong>{' '}
                      {tr('для квартир, таунхаусів >250 м² або чистих ДБЖ діє програма Ощадбанку «Моя нова енергія» (50–400 тис. ₴ до 60 міс.), а для ФОП/ТОВ — «5–7–9%» без ліміту 480 тис. ₴.', 'для квартир, таунхаусов >250 м² или чистых ИБП действует программа Ощадбанка «Моя новая энергия» (50–400 тыс. ₴ до 60 мес.), а для ФЛП/ООО — «5–7–9%» без лимита 480 тыс. ₴.')}
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl bg-amber-50/90 border border-amber-300/80 p-4 space-y-2.5 text-xs text-amber-950">
                  <div className="flex items-center gap-2 font-extrabold text-amber-950 text-[13px]">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{tr('Офіційні попередження банку («Попередження»)', 'Официальные предупреждения банка («Попередження»)')}</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-1.5 leading-relaxed">
                    <li>
                      <strong>{tr('Підтвердження за 180 днів:', 'Подтверждение за 180 дней:')}</strong>{' '}
                      {tr('протягом до 180 календарних днів з дати видачі кредиту потрібно надати банку документи на введення обладнання в експлуатацію (рахунок, акт монтажу, фото).', 'в течение до 180 календарных дней с даты выдачи кредита нужно передать банку документы о вводе оборудования в эксплуатацию (счёт, акт монтажа, фото).')}
                    </li>
                    <li>
                      <strong>{tr('Наслідки порушення умов:', 'Последствия нарушения условий:')}</strong>{' '}
                      {tr('у разі нецільового використання, непідтвердження встановлення у строк або прострочення платежів державна компенсація відсотків припиняється і ставка становить UIRD 3м + 7% річних.', 'при нецелевом использовании, неподтверждении установки в срок или просрочке платежей госкомпенсация процентов прекращается и ставка составляет UIRD 3м + 7% годовых.')}
                    </li>
                    <li>
                      <strong>{tr('Право на відмову та паспорт кредиту:', 'Право на отказ и паспорт кредита:')}</strong>{' '}
                      {tr('ви маєте право відмовитися від кредитного договору протягом 14 календарних днів з моменту укладення (ст. 15 Закону «Про споживче кредитування»). Остаточна РРПС і графік платежів фіксуються в Паспорті споживчого кредиту без примусових дод. послуг.', 'вы вправе отказаться от кредитного договора в течение 14 календарных дней с даты заключения (ст. 15 Закона «О потребительском кредитовании»). Итоговая РРПС и график платежей фиксируются в Паспорте потребительского кредита без навязанных допуслуг.')}
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Interactive 3D How It Works Section */}
      <HowItWorks onOpenLeadModal={onOpenLeadModal} />

      {/* Unified Interactive Calculator (Solar Payback / LiFePO4 Battery Sizing) + Matched Catalog Solutions */}
      <section id="payback-calculator" className="relative overflow-hidden isolate ec-section border-b border-sky-200/45">
        <span id="battery-sizing-calculator" className="sr-only" aria-hidden="true" />
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.calculator.tint}
          start={HOME_VIDEO_SEGMENTS.calculator.start}
          end={HOME_VIDEO_SEGMENTS.calculator.end}
          brightness={0.54}
        />
        <div className="relative ec-container break-words hyphens-none">
          <div className="ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-6 flex flex-col gap-5">
            {/* Top Mode Switcher Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-200/70">
              <div
                role="tablist"
                aria-label={tr('Вибір режиму калькулятора', 'Выбор режима калькулятора')}
                className="inline-flex p-1 bg-sky-100/90 border border-sky-200/90 rounded-xl self-start max-w-full overflow-x-auto"
              >
                <button
                  id="calc-tab-solar"
                  role="tab"
                  type="button"
                  aria-selected={calculatorMode === 'solar'}
                  aria-controls="calc-panel-solar"
                  tabIndex={calculatorMode === 'solar' ? 0 : -1}
                  onClick={() => setCalculatorMode('solar')}
                  onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setCalculatorMode('battery');
                      document.getElementById('calc-tab-battery')?.focus();
                    }
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b66b2] ${
                    calculatorMode === 'solar'
                      ? 'bg-[#0b66b2] text-white shadow-sm'
                      : 'text-[#1c3d5e] hover:text-[#07213e] hover:bg-white/60'
                  }`}
                >
                  <Calculator className="w-4 h-4 shrink-0" />
                  <span>{tr('Окупність СЕС і кредит 0%', 'Окупаемость СЭС и кредит 0%')}</span>
                </button>
                <button
                  id="calc-tab-battery"
                  role="tab"
                  type="button"
                  aria-selected={calculatorMode === 'battery'}
                  aria-controls="calc-panel-battery"
                  tabIndex={calculatorMode === 'battery' ? 0 : -1}
                  onClick={() => setCalculatorMode('battery')}
                  onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setCalculatorMode('solar');
                      document.getElementById('calc-tab-solar')?.focus();
                    }
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b66b2] ${
                    calculatorMode === 'battery'
                      ? 'bg-[#0b66b2] text-white shadow-sm'
                      : 'text-[#1c3d5e] hover:text-[#07213e] hover:bg-white/60'
                  }`}
                >
                  <BatteryCharging className="w-4 h-4 shrink-0" />
                  <span>{tr('Прилади, АКБ і платіж 0%', 'Приборы, АКБ и платёж 0%')}</span>
                </button>
              </div>

              <span className="text-[11px] font-bold text-[#1c3d5e]/85">
                {calculatorMode === 'solar'
                  ? tr('Перемикайтесь на інженерний підбір за приладами в один клік', 'Переключайтесь на инженерный подбор по приборам в один клик')
                  : tr('Перемикайтесь на розрахунок окупності СЕС в один клік', 'Переключайтесь на расчёт окупаемости СЭС в один клик')}
              </span>
            </div>

            {/* Active Mode Description & Contextual Sub-Toggle */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">
                  {calculatorMode === 'solar' ? (
                    <>
                      <Calculator className="w-3.5 h-3.5" />
                      <span>{tr('Держпрограма 0% + PVGIS Одеса', 'Госпрограмма 0% + PVGIS Одесса')}</span>
                    </>
                  ) : (
                    <>
                      <BatteryCharging className="w-3.5 h-3.5" />
                      <span>{tr('Інженерна таблиця навантажень + Ощадбанк 0%', 'Инженерная таблица нагрузок + Ощадбанк 0%')}</span>
                    </>
                  )}
                </div>
                <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-2">
                  {calculatorMode === 'solar'
                    ? tr('Калькулятор розстрочки 0% та окупності СЕС', 'Калькулятор рассрочки 0% и окупаемости СЭС')
                    : tr('Підбір інвертора й АКБ за побутовими приладами', 'Подбор инвертора и АКБ по бытовым приборам')}
                </h2>
                <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed">
                  {calculatorMode === 'solar'
                    ? tr(
                        'Вкажіть споживання у кВт·год, щоб порівняти щомісячний платіж Ощадбанку 0% (до 120 міс.) з економією від генерації сонця.',
                        'Укажите потребление в кВт·ч, чтобы сравнить ежемесячный платёж Ощадбанка 0% (до 120 мес.) с экономией от генерации солнца.',
                      )
                    : tr(
                        'Позначте тривалі та короткочасні прилади (чайник, насос, котел, пральна) — алгоритм підбере інвертор, ємність LiFePO4 та платіж під 0%.',
                        'Отметьте длительные и кратковременные приборы (чайник, насос, котёл, стиральная) — алгоритм подберёт инвертор, ёмкость LiFePO4 и платёж под 0%.',
                      )}
                </p>
              </div>

              {calculatorMode === 'solar' ? (
                <div className="inline-flex p-1 bg-sky-100/80 border border-sky-200/80 rounded-xl self-start lg:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setCalcTariffType('home');
                      setCalcSystemMode('hybrid');
                      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                      setTariffInput(String(DEFAULT_RESIDENTIAL_TARIFF_UAH));
                      if (!calcTrackedRef.current) {
                        calcTrackedRef.current = true;
                        trackEvent('calculator_used', { tariff_type: 'home', monthly_kwh: safeMonthlyKwh, recommended_kw: recommendedKw });
                      }
                    }}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      calcTariffType === 'home' ? 'bg-[#0b66b2] text-white shadow-sm' : 'text-[#1c3d5e] hover:text-[#07213e]'
                    }`}
                  >
                    {tr('Дім / Квартира (4.32 ₴)', 'Дом / Квартира (4.32 ₴)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalcTariffType('business');
                      setCalcSystemMode('ongrid');
                      setTariffUah(DEFAULT_BUSINESS_TARIFF_UAH);
                      setTariffInput(String(DEFAULT_BUSINESS_TARIFF_UAH));
                      if (creditTermMonths > 60) {
                        setCreditTermMonths(60);
                      }
                      if (!calcTrackedRef.current) {
                        calcTrackedRef.current = true;
                        trackEvent('calculator_used', { tariff_type: 'business', monthly_kwh: safeMonthlyKwh, recommended_kw: recommendedKw });
                      }
                    }}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      calcTariffType === 'business' ? 'bg-[#0b66b2] text-white shadow-sm' : 'text-[#1c3d5e] hover:text-[#07213e]'
                    }`}
                  >
                    {tr('Бізнес 380 В (9.60 ₴)', 'Бизнес 380 В (9.60 ₴)')}
                  </button>
                </div>
              ) : (
                <div className="inline-flex p-1 bg-sky-100/80 border border-sky-200/80 rounded-xl self-start lg:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setBatteryCriticalSharePct(100)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      batteryCriticalSharePct === 100
                        ? 'bg-[#0b66b2] text-white shadow-sm'
                        : 'text-[#1c3d5e] hover:text-[#07213e]'
                    }`}
                  >
                    {tr('Весь обʼєкт (100%)', 'Весь объект (100%)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatteryCriticalSharePct(65)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      batteryCriticalSharePct === 65
                        ? 'bg-[#0b66b2] text-white shadow-sm'
                        : 'text-[#1c3d5e] hover:text-[#07213e]'
                    }`}
                  >
                    {tr('Критична група (65%)', 'Критическая группа (65%)')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {calculatorMode === 'solar' ? (
            <div id="calc-panel-solar" role="tabpanel" aria-labelledby="calc-tab-solar">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch mb-6">
            <div className="lg:col-span-5 ec-glass-card rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label htmlFor="calc-monthly-kwh" className="text-xs font-extrabold text-[#07213e]">
                      {tr('Середньомісячне споживання (кВт·год)', 'Среднемесячное потребление (кВт·ч)')}
                    </label>
                    <span className="font-mono text-sm font-extrabold text-[#0b66b2] tabular-nums">
                      {safeMonthlyKwh.toLocaleString('uk-UA')} {tr('кВт·год/міс', 'кВт·ч/мес')}
                    </span>
                  </div>
                  <input
                    id="calc-monthly-kwh"
                    name="monthlyKwh"
                    type="number"
                    min={50}
                    max={50000}
                    step={50}
                    value={monthlyKwhInput}
                    onChange={(e) => {
                      setMonthlyKwhInput(e.target.value);
                      const nextVal = Number(e.target.value);
                      if (Number.isFinite(nextVal) && nextVal > 0) {
                        setMonthlyKwh(nextVal);
                        if (!calcTrackedRef.current) {
                          calcTrackedRef.current = true;
                          trackEvent('calculator_used', { tariff_type: calcTariffType, monthly_kwh: nextVal, recommended_kw: recommendedKw });
                        }
                      }
                    }}
                    onBlur={() => setMonthlyKwhInput(String(safeMonthlyKwh))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-sky-200 bg-white/85 font-mono text-base font-bold text-[#07213e] focus:outline-none focus:border-[#0b66b2] mb-3"
                  />
                  <input
                    type="range"
                    aria-label={tr('Регулятор споживання у кВт·год на місяць', 'Регулятор потребления в кВт·ч в месяц')}
                    min={100}
                    max={calcTariffType === 'business' ? 20000 : 6000}
                    step={50}
                    value={Math.min(calcTariffType === 'business' ? 20000 : 6000, Math.max(100, safeMonthlyKwh))}
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      setMonthlyKwh(nextVal);
                      setMonthlyKwhInput(String(nextVal));
                      if (!calcTrackedRef.current) {
                        calcTrackedRef.current = true;
                        trackEvent('calculator_used', { tariff_type: calcTariffType, monthly_kwh: nextVal, recommended_kw: recommendedKw });
                      }
                    }}
                    className="w-full accent-[#0b66b2] cursor-pointer"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {[300, 600, 1000, 2500, 5000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setMonthlyKwh(preset);
                          setMonthlyKwhInput(String(preset));
                          if (!calcTrackedRef.current) {
                            calcTrackedRef.current = true;
                            trackEvent('calculator_used', { tariff_type: calcTariffType, monthly_kwh: preset, recommended_kw: recommendedKw });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                          safeMonthlyKwh === preset
                            ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#0b66b2]'
                            : 'bg-white/75 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                        }`}
                      >
                        {preset.toLocaleString('uk-UA')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-extrabold text-[#07213e] mb-1.5">
                    {tr('Тип станції', 'Тип станции')}
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setCalcSystemMode('hybrid')}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-bold text-left transition-colors cursor-pointer ${
                        calcSystemMode === 'hybrid'
                          ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#07213e]'
                          : 'bg-white/75 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                      }`}
                    >
                      <div>{tr('Гібридна з АКБ', 'Гибридная с АКБ')}</div>
                      <div className="text-[10px] font-medium text-[#1c3d5e]/75">
                        {tr('Резерв + вечір', 'Резерв + вечер')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalcSystemMode('ongrid')}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-bold text-left transition-colors cursor-pointer ${
                        calcSystemMode === 'ongrid'
                          ? 'bg-[#e6f2fc] border-[#0b66b2] text-[#07213e]'
                          : 'bg-white/75 border-sky-200/80 text-[#1c3d5e] hover:border-sky-300'
                      }`}
                    >
                      <div>{tr('Мережева (без АКБ)', 'Сетевая (без АКБ)')}</div>
                      <div className="text-[10px] font-medium text-[#1c3d5e]/75">
                        {tr('Швидша окупність', 'Быстрее окупаемость')}
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="calc-tariff" className="block text-xs font-extrabold text-[#07213e] mb-1.5">
                    {tr('Ваш тариф на електроенергію (грн/кВт·год)', 'Ваш тариф на электроэнергию (грн/кВт·ч)')}
                  </label>
                  <input
                    id="calc-tariff"
                    name="tariffUah"
                    type="number"
                    min={1}
                    max={30}
                    step={0.1}
                    value={tariffInput}
                    onChange={(e) => {
                      setTariffInput(e.target.value);
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next > 0) {
                        setTariffUah(next);
                      }
                    }}
                    onBlur={() => setTariffInput(String(safeTariffUah))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-sky-200 bg-white/85 font-mono text-sm font-bold text-[#07213e] focus:outline-none focus:border-[#0b66b2]"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-3 border-t border-sky-200/75">
                <p className="text-[11px] text-[#1c3d5e] font-medium leading-relaxed">
                  {tr(
                    `Розрахунок за даними PVGIS для Одеси (~${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·год/рік з 1 кВт панелей) з урахуванням сезонів (літо / міжсезоння / зима), прямого споживання (${directSelfPct}%) та заліку надлишків за Net Billing.`,
                    `Расчёт по данным PVGIS для Одессы (~${ODESA_ANNUAL_YIELD_PER_KW.toLocaleString('uk-UA')} кВт·ч/год с 1 кВт панелей) с учётом сезонов (лето / межсезонье / зима), прямого потребления (${directSelfPct}%) и зачёта излишков по Net Billing.`,
                  )}
                </p>
                <div className="text-[11px] font-mono font-bold text-[#0b66b2]">{fxBadgeText}</div>
              </div>
            </div>

            <div className="lg:col-span-7 ec-glass-sapphire text-white rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-[#fbbf24] uppercase tracking-wider">
                    {calcTariffType === 'business'
                      ? tr('Фінансування бізнесу 5–7–9% vs Економія СЕС', 'Финансирование бизнеса 5–7–9% vs Экономия СЭС')
                      : tr('Розстрочка Ощадбанк 0% vs Економія СЕС', 'Рассрочка Ощадбанк 0% vs Экономия СЭС')}
                  </span>
                  {calcTariffType === 'business' ? (
                    businessPlan.eligible && (
                      <span className="text-[11px] font-mono font-bold text-emerald-300 tabular-nums">
                        {monthlySavingsUah >= businessPlan.monthlyPaymentUah
                          ? tr('Економія СЕС перекриває кредит 5–7–9%!', 'Экономия СЭС перекрывает кредит 5–7–9%!')
                          : `${tr('Покриття кредиту:', 'Покрытие кредита:')} ${Math.round((monthlySavingsUah / Math.max(1, businessPlan.monthlyPaymentUah)) * 100)}%`}
                      </span>
                    )
                  ) : (
                    creditPlan.eligible && (
                      <span className="text-[11px] font-mono font-bold text-emerald-300 tabular-nums">
                        {monthlySavingsUah >= creditPlan.year1MonthlyUah
                          ? payback.seasonalBreakdown.winter.monthlySavingsUah >= creditPlan.year1MonthlyUah
                            ? tr('Економія перекриває платіж цілий рік!', 'Экономия перекрывает платёж круглый год!')
                            : creditPlan.overMaxLimit
                              ? tr('Середньорічна економія перекриває платіж (ліміт 480к)', 'Среднегодовая экономия перекрывает платёж (лимит 480к)')
                              : tr('Середньорічна економія ≥ платежу (взимку доплата)', 'Среднегодовая экономия ≥ платежа (зимой доплата)')
                          : creditPlan.overMaxLimit
                            ? `${tr('Середнє покриття за 480к:', 'Среднее покрытие по 480к:')} ${Math.round((monthlySavingsUah / Math.max(1, creditPlan.year1MonthlyUah)) * 100)}%`
                            : `${tr('Покриття в середньому за рік:', 'Покрытие в среднем за год:')} ${Math.round((monthlySavingsUah / Math.max(1, creditPlan.year1MonthlyUah)) * 100)}%`}
                      </span>
                    )
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mt-3">
                  <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                    <div className="text-[11px] text-sky-100/85 mb-1">
                      {calcTariffType === 'business'
                        ? tr(`Кредит 5–7–9% (${businessPlan.termMonths} м.)`, `Кредит 5–7–9% (${businessPlan.termMonths} м.)`)
                        : tr(`Платіж (${creditTermMonths} міс.)`, `Платёж (${creditTermMonths} мес.)`)}
                    </div>
                    <div className="font-mono text-xl font-extrabold text-[#fbbf24] tabular-nums">
                      {calcTariffType === 'business'
                        ? businessPlan.eligible
                          ? `~${formatPlainUah(businessPlan.monthlyPaymentUah)}`
                          : '—'
                        : creditPlan.eligible
                          ? `${formatPlainUah(creditPlan.year1MonthlyUah)}`
                          : '—'}
                    </div>
                    <div className="text-[10px] text-sky-200/85 mt-0.5">
                      {calcTariffType === 'business' ? tr('~7% річних без ліміту', '~7% годовых без лимита') : tr('0% у 1-й рік', '0% в 1-й год')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                    <div className="text-[11px] text-sky-100/85 mb-1">{tr('Економія / місяць', 'Экономия / месяц')}</div>
                    <div className="font-mono text-xl font-extrabold text-emerald-300 tabular-nums">
                      ~{monthlySavingsUah.toLocaleString('uk-UA')} ₴
                    </div>
                    <div className="text-[10px] text-sky-200/85 mt-0.5">
                      ~{annualSavingsUah.toLocaleString('uk-UA')} ₴/{tr('рік', 'год')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                    <div className="text-[11px] text-sky-100/85 mb-1">{tr('Потужність СЕС', 'Мощность СЭС')}</div>
                    <div className="font-mono text-xl font-extrabold text-white tabular-nums">
                      {recommendedKw} {tr('кВт', 'кВт')}
                    </div>
                    <div className="text-[10px] text-sky-200/85 mt-0.5 tabular-nums">
                      ~{estimatedAnnualGenKwh.toLocaleString('uk-UA')} {tr('кВт·год/р.', 'кВт·ч/г.')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 border border-sky-200/20 p-3.5">
                    <div className="text-[11px] text-sky-100/85 mb-1">{tr('Окупність (орієнт.)', 'Окупаемость (ориент.)')}</div>
                    <div className="font-mono text-xl font-extrabold text-sky-200 tabular-nums">
                      {paybackMonths ? `~${paybackMonths} ${tr('міс.', 'мес.')}` : '—'}
                    </div>
                    <div className="text-[10px] text-sky-200/85 mt-0.5">
                      {coveragePct}% {tr('покриття', 'покрытия')}
                    </div>
                  </div>
                </div>

                {/* Seasonal Generation & Savings Breakdown */}
                <div className="mt-3.5 grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl bg-amber-400/12 border border-amber-300/25 px-3 py-2">
                    <div className="text-[10.5px] font-bold text-amber-200">{tr('Літо (черв–серп)', 'Лето (июн–авг)')}</div>
                    <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                      ~{payback.seasonalBreakdown.summer.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                    </div>
                    <div className="font-mono text-[10px] text-amber-100/80">
                      {payback.seasonalBreakdown.summer.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {payback.seasonalBreakdown.summer.coveragePct}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-sky-400/12 border border-sky-300/25 px-3 py-2">
                    <div className="text-[10.5px] font-bold text-sky-200">{tr('Весна / Осінь', 'Весна / Осень')}</div>
                    <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                      ~{payback.seasonalBreakdown.springAutumn.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                    </div>
                    <div className="font-mono text-[10px] text-sky-100/80">
                      {payback.seasonalBreakdown.springAutumn.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {payback.seasonalBreakdown.springAutumn.coveragePct}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/8 border border-white/15 px-3 py-2">
                    <div className="text-[10.5px] font-bold text-sky-100/85">{tr('Зима (груд–лют)', 'Зима (дек–фев)')}</div>
                    <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                      ~{payback.seasonalBreakdown.winter.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                    </div>
                    <div className="font-mono text-[10px] text-sky-100/75">
                      {payback.seasonalBreakdown.winter.monthlyGenKwh} {tr('кВт·год', 'кВт·ч')} · {payback.seasonalBreakdown.winter.coveragePct}%
                    </div>
                  </div>
                </div>

                {/* Interactive Oschadbank Term & Compensation Selector (Home) vs Business 5-7-9% */}
                {calcTariffType === 'home' && creditPlan.eligible && (
                  <div className="mt-4 rounded-xl bg-white/10 border border-sky-200/20 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10.5px] text-sky-100/80 mr-1">{tr('Строк:', 'Срок:')}</span>
                        {OSCHAD_TERM_PRESETS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setCreditTermMonths(m)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                              creditTermMonths === m
                                ? 'bg-[#f59e0b] text-[#07213e]'
                                : 'bg-[#07213e]/65 text-sky-100 hover:bg-[#07213e]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-[10.5px] text-sky-100/80 mr-1">{tr('Компенс.:', 'Компенс.:')}</span>
                        {OSCHAD_STATE_COMPENSATION_PRESETS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setStateCompensationPct(pct)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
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

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-mono text-sky-100">
                      <span>1-й р. (0%): <strong className="text-emerald-300">{formatPlainUah(creditPlan.year1MonthlyUah)}</strong></span>
                      {creditPlan.year2MonthlyUah > 0 && (
                        <span>2-й р. (5%): <strong className="text-white">{formatPlainUah(creditPlan.year2MonthlyUah)}</strong></span>
                      )}
                      {creditPlan.year3MonthlyUah > 0 && (
                        <span>3-й р. (7%): <strong className="text-white">{formatPlainUah(creditPlan.year3MonthlyUah)}</strong></span>
                      )}
                      <span>{tr('Комісія 1.5%:', 'Комиссия 1.5%:')} <strong className="text-white">{formatPlainUah(creditPlan.oneTimeCommissionUah)}</strong></span>
                      {creditPlan.overMaxLimit && (
                        <span className="text-[#fbbf24]">
                          {tr('Власний внесок понад 480к:', 'Собственный взнос свыше 480к:')} <strong>{formatPlainUah(creditPlan.overLimitDownPaymentUah)}</strong>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-sky-100/80 leading-snug">
                      <p>
                        {tr(
                          'Умови програми: 1–10 кВт, приватний будинок ≤ 250 м², підтвердження монтажу в банку до 180 дн., дострокове погашення без штрафів (з 4-го року UIRD 3м + 7%).',
                          'Условия программы: 1–10 кВт, частный дом ≤ 250 м², подтверждение монтажа в банке до 180 дн., досрочное погашение без штрафов (с 4-го года UIRD 3м + 7%).',
                        )}
                      </p>
                      <a
                        href="/credit-terms"
                        onClick={(e) => {
                          if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            onNavigateCreditTerms();
                          }
                        }}
                        className="font-bold text-[#fbbf24] hover:text-amber-200 underline decoration-amber-300/60 shrink-0"
                      >
                        {tr('Повні умови розстрочки →', 'Полные условия рассрочки →')}
                      </a>
                    </div>
                  </div>
                )}

                {calcTariffType === 'business' && businessPlan.eligible && (
                  <div className="mt-4 rounded-xl bg-white/10 border border-sky-200/20 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#fbbf24]">
                        {tr('Держпрограма для бізнесу «5–7–9%» (без обмеження 480 тис. ₴)', 'Госпрограмма для бизнеса «5–7–9%» (без ограничения 480 тыс. ₴)')}
                      </span>
                      <div className="flex items-center gap-1">
                        <span className="text-[10.5px] text-sky-100/80 mr-1">{tr('Строк:', 'Срок:')}</span>
                        {([12, 24, 36, 60] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setCreditTermMonths(m)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                              Math.min(60, creditTermMonths) === m
                                ? 'bg-[#f59e0b] text-[#07213e]'
                                : 'bg-[#07213e]/65 text-sky-100 hover:bg-[#07213e]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-mono text-sky-100">
                      <span>{tr('Тіло кредиту:', 'Тело кредита:')} <strong className="text-white">{formatPlainUah(businessPlan.creditPrincipalUah)}</strong></span>
                      <span>{tr('Ставка:', 'Ставка:')} <strong className="text-emerald-300">~7% / рік</strong></span>
                      <span>{tr('Аванс:', 'Аванс:')} <strong className="text-white">0 ₴</strong></span>
                    </div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-sky-100">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[#fbbf24]" />
                    {tr('Генерація станції:', 'Генерация станции:')}{' '}
                    <strong className="font-mono text-white">~{estimatedAnnualGenKwh.toLocaleString('uk-UA')} {tr('кВт·год/рік', 'кВт·ч/год')}</strong>
                  </span>
                  {indicativeCapexUah && (
                    <span className="inline-flex items-center gap-1.5 text-sky-100/90">
                      {tr('Повна вартість під ключ:', 'Полная стоимость под ключ:')}{' '}
                      <strong className="font-mono text-white">~{indicativeCapexUah.toLocaleString('uk-UA')} ₴</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-sky-200/15">
                <span className="text-xs text-sky-100/85 max-w-md">
                  {calcTariffType === 'business'
                    ? tr(
                        'Підготуємо ТЕО, проєкт під 380 В і пакет документів для фінансування за програмою 5–7–9%.',
                        'Подготовим ТЭО, проект под 380 В и пакет документов для финансирования по программе 5–7–9%.',
                      )
                    : tr(
                        'Інженер перевірить ваш щит, фазність (220/380 В) та підготує рахунок-фактуру для Ощадбанку.',
                        'Инженер проверит ваш щит, фазность (220/380 В) и подготовит счёт-фактуру для Ощадбанка.',
                      )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const summaryNote = [
                      `${tr('Споживання', 'Потребление')}: ${safeMonthlyKwh} ${tr('кВт·год/міс', 'кВт·ч/мес')}`,
                      `${tr('Тариф', 'Тариф')}: ${safeTariffUah} грн/кВт·год (${calcTariffType === 'business' ? tr('Бізнес 380 В', 'Бизнес 380 В') : tr('Дім / Квартира', 'Дом / Квартира')}) · ${calcSystemMode === 'hybrid' ? tr('Гібридна з АКБ', 'Гибридная с АКБ') : tr('Мережева без АКБ', 'Сетевая без АКБ')}`,
                      `${tr('Рекомендована СЕС', 'Рекомендованная СЭС')}: ${recommendedKw} кВт (~${annualSavingsUah.toLocaleString('uk-UA')} грн/рік${paybackMonths ? `, ${tr('окупність', 'окупаемость')} ~${paybackMonths} ${tr('міс.', 'мес.')}` : ''})`,
                      calcTariffType === 'business' && businessPlan.eligible
                        ? `${tr('Програма 5–7–9%', 'Программа 5–7–9%')}: ${businessPlan.termMonths} міс., платіж ~${formatPlainUah(businessPlan.monthlyPaymentUah)}/міс`
                        : creditPlan.eligible
                          ? `${tr('Розстрочка Ощадбанк', 'Рассрочка Ощадбанк')}: ${creditTermMonths} міс., платіж 0% (1-й рік) — ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс${creditPlan.overMaxLimit ? `, внесок понад 480к: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)}` : ''}`
                          : '',
                      primaryCalcKit ? `${tr('Підібраний комплект', 'Подобранный комплект')}: ${primaryCalcKit.title} (SKU ${primaryCalcKit.sku}, ${formatUahFromUsd(primaryCalcKit.price, usdUahRate)})` : '',
                    ]
                      .filter(Boolean)
                      .join('\n');
                    track({ name: 'cta_click', placement: 'section', scenario: 'solar' });
                    trackEvent('calculator_used', { tariff_type: calcTariffType, monthly_kwh: safeMonthlyKwh, recommended_kw: recommendedKw, submitted: true });
                    onOpenLeadModal(
                      calcTariffType === 'business'
                        ? `Бізнес 5–7–9%: СЕС ${recommendedKw} кВт (${safeMonthlyKwh} кВт·год/міс)`
                        : `Розстрочка 0% (${creditTermMonths} міс.): СЕС ${recommendedKw} кВт (${safeMonthlyKwh} кВт·год/міс)`,
                      indicativeCapexUah && usdUahRate ? Math.round(indicativeCapexUah / usdUahRate) : primaryCalcKit?.price,
                      'section',
                      summaryNote,
                    );
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {calcTariffType === 'business'
                    ? tr('Отримати розрахунок 5–7–9%', 'Получить расчёт 5–7–9%')
                    : tr('Оформити СЕС під 0%', 'Оформить СЭС под 0%')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {matchedCalculatorProducts.length > 0 && (
            <div>
              <div className="ec-glass-plate rounded-2xl px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-[#07213e]">
                  {tr('Підібрані комплекти та рішення з каталогу під', 'Подобранные комплекты и решения из каталога под')}{' '}
                  <span className="text-[#0b66b2]">{recommendedKw} кВт</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateShop(recommendedKw <= 15 ? 'kits' : 'inverters')}
                  className="text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
                >
                  {tr('Переглянути всі рішення →', 'Посмотреть все решения →')}
                </button>
              </div>
              <PerformanceProfiler id="HomeView.CalculatorProducts" itemCount={matchedCalculatorProducts.length}>
                <div className={calcGridClass}>
                  {matchedCalculatorProducts.map((prod) => (
                    <ProductCard
                      usdUahRate={usdUahRate}
                      key={`calc-${prod.id}`}
                      product={prod}
                      onSelect={onSelectProduct}
                      onQuickView={onQuickViewProduct}
                      isWishlisted={wishlistSet.has(prod.id)}
                      onToggleWishlist={onToggleWishlist}
                      isCompared={compareSet.has(prod.id)}
                      onToggleCompare={onToggleCompare}
                      onAddToCart={onAddToCart}
                      onCalculatePayback={onCalculatePayback}
                      onNavigateCreditTerms={onNavigateCreditTerms}
                      onRequestQuote={(p) =>
                        onOpenLeadModal(
                          `Розрахунок (${recommendedKw} кВт): ${p.title}`,
                          p.price,
                          'section',
                          `${tr('Споживання', 'Потребление')}: ${safeMonthlyKwh} ${tr('кВт·год/міс', 'кВт·ч/мес')} · ${tr('Тариф', 'Тариф')}: ${safeTariffUah} грн`,
                        )
                      }
                    />
                  ))}
                </div>
                  </PerformanceProfiler>
                </div>
              )}
            </div>
          ) : (
            <div id="calc-panel-battery" role="tabpanel" aria-labelledby="calc-tab-battery">
              <BatterySizingCalculator
                embedded
                criticalSharePct={batteryCriticalSharePct}
                onCriticalShareChange={setBatteryCriticalSharePct}
                products={products}
                usdUahRate={usdUahRate}
                rateMeta={rateMeta}
                wishlistIds={wishlistIds}
                compareIds={compareIds}
                onNavigateShop={onNavigateShop}
                onSelectProduct={onSelectProduct}
                onQuickViewProduct={onQuickViewProduct}
                onToggleWishlist={onToggleWishlist}
                onToggleCompare={onToggleCompare}
                onAddToCart={onAddToCart}
                onCalculatePayback={onCalculatePayback}
                onNavigateCreditTerms={onNavigateCreditTerms}
                onOpenLeadModal={onOpenLeadModal}
              />
            </div>
          )}
        </div>
      </section>

      {/* Featured Solutions & Hardware Showcase */}
      <section id="home-kits" className="relative overflow-hidden isolate ec-section">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.showcase.tint}
          start={HOME_VIDEO_SEGMENTS.showcase.start}
          end={HOME_VIDEO_SEGMENTS.showcase.end}
          brightness={0.54}
        />
        <div className="relative ec-container break-words hyphens-none">
          <div className="ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-6 flex flex-col gap-4">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">
                {tr('Ціни вказано від платежу за держрозстрочкою 0% · 120 міс.', 'Цены указаны от платежа по госрассрочке 0% · 120 мес.')}
              </div>
              <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-1.5">
                {tr('Популярні конфігурації та обладнання в розстрочку', 'Популярные конфигурации и оборудование в рассрочку')}
              </h2>
              <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed max-w-3xl">
                {tr('Оберіть готовий комплект або окремий інвертор чи АКБ LiFePO4: на картках показано мінімальний платіж у 1-й рік під 0% (120 міс.) та повну вартість.', 'Выберите готовый комплект или отдельный инвертор и АКБ LiFePO4: на карточках показан минимальный платёж в 1-й год под 0% (120 мес.) и полная стоимость.')}
              </p>
            </div>

            <div className="inline-flex flex-wrap gap-1 p-1 bg-sky-100/80 border border-sky-200/80 rounded-xl self-start">
              <button
                type="button"
                onClick={() => setShowcaseTab('backup-kits')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  showcaseTab === 'backup-kits'
                    ? 'bg-[#0b66b2] text-white shadow-sm'
                    : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Готові системи резерву', 'Готовые системы резервного питания')}
              </button>
              <button
                type="button"
                onClick={() => setShowcaseTab('solar-kits')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  showcaseTab === 'solar-kits'
                    ? 'bg-[#0b66b2] text-white shadow-sm'
                    : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Готові СЕС з панелями', 'Готовые СЭС с панелями')}
              </button>
              <button
                type="button"
                onClick={() => setShowcaseTab('hardware')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  showcaseTab === 'hardware'
                    ? 'bg-[#0b66b2] text-white shadow-sm'
                    : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Популярні інвертори та АКБ', 'Популярные инверторы и аккумуляторы')}
              </button>
            </div>
          </div>

          <PerformanceProfiler id="HomeView.ProductShowcase" itemCount={activeShowcase.length}>
            <div className={showcaseGridClass}>
              {activeShowcase.length === 0
                ? [0, 1, 2].map((idx) => <ProductCardSkeleton key={`showcase-skeleton-${idx}`} />)
                : activeShowcase.map((prod) => (
                    <ProductCard
                      usdUahRate={usdUahRate}
                      key={prod.id}
                      product={prod}
                      onSelect={onSelectProduct}
                      onQuickView={onQuickViewProduct}
                      isWishlisted={wishlistSet.has(prod.id)}
                      onToggleWishlist={onToggleWishlist}
                      isCompared={compareSet.has(prod.id)}
                      onToggleCompare={onToggleCompare}
                      onAddToCart={onAddToCart}
                      onCalculatePayback={onCalculatePayback}
                      onNavigateCreditTerms={onNavigateCreditTerms}
                      onRequestQuote={(p) => onOpenLeadModal(`Розрахунок: ${p.title}`, p.price)}
                    />
                  ))}
            </div>
          </PerformanceProfiler>

          <div className="mt-7 text-center">
            <a
              href="/shop"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigateShop('all');
                }
              }}
              className="ec-glass-plate inline-flex items-center gap-2 px-5 py-3 rounded-xl hover:bg-white/95 text-xs font-extrabold text-[#07213e] transition-colors"
            >
              {tr('Відкрити весь каталог обладнання', 'Открыть весь каталог оборудования')} ({products.length} {tr('позицій', 'позиций')})
              <ArrowRight className="w-3.5 h-3.5 text-[#0b66b2]" />
            </a>
          </div>
        </div>
      </section>

      {/* Engineering Audit Split */}
      <section className="relative overflow-hidden isolate ec-section border-y border-sky-200/45">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.audit.tint}
          start={HOME_VIDEO_SEGMENTS.audit.start}
          end={HOME_VIDEO_SEGMENTS.audit.end}
          autoPlay
          loop
          muted
          playsInline
          brightness={0.52}
        />
        <div className="relative ec-container grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 flex">
            <div className="ec-glass-sapphire rounded-2xl overflow-hidden flex flex-col justify-between w-full">
              <SmartImage
                src="/assets/energocomfort/kit_battery_30kwh_real.jpg"
                alt={tr("Дисплей інвертора Deye на реальному об'єкті Energo Comfort", 'Дисплей инвертора Deye на реальном объекте Energo Comfort')}
                loading="lazy"
                className="w-full flex-1 min-h-[280px] object-cover"
              />
              <div className="px-5 py-3.5 text-xs text-sky-100 border-t border-sky-200/20">
                {tr('Реальна телеметрія монтажу Energo Comfort: PV 4,87 кВт · АКБ 100% · Статус ON', 'Телеметрия Energo Comfort в реальном времени: PV 4,87 кВт · АКБ 100% · Статус ON')}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0 ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 flex flex-col justify-center break-words hyphens-none">
            <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">{tr('Інженерний підхід')}</div>
            <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-3">
              {tr('Аудит, підбір сумісного обладнання та безпечний монтаж')}
            </h2>
            <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed mb-5">
              {tr('Беремо на себе повний цикл впровадження — від вимірювання реальних пускових струмів та поділу щита до пусконалагодження й віддаленого моніторингу:', 'Берём на себя весь цикл: измеряем пусковые токи, разделяем нагрузки в щите, запускаем систему и настраиваем удалённый мониторинг.')}
            </p>
            <ul className="space-y-2.5 mb-6 text-sm text-[#07213e] font-medium">
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                <span>{tr('Аналіз споживання та виділення критичної групи навантаження в електрощиті.', 'Анализируем потребление и выделяем критические нагрузки в электрощите.')}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                <span>{tr('Розрахунок пускових струмів насосів, компресорів і холодильного обладнання.', 'Рассчитываем пусковые токи насосов, компрессоров и холодильного оборудования.')}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                <span>{tr('Підбір сумісних інверторів (Deye, SolaX, Solis) і LiFePO4 АКБ без ризику помилки.', 'Подбираем совместимые инверторы (Deye, SolaX, Solis) и аккумуляторы LiFePO4.')}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                <span>{tr('Власний монтажний підрозділ в Одесі та офіційне гарантійне обслуговування.', 'Своя монтажная команда в Одессе и официальное гарантийное обслуживание.')}</span>
              </li>
            </ul>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onOpenLeadModal('Замовити аудит споживання')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs font-extrabold cursor-pointer transition-colors"
              >
                {tr('Запросити інженера')}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <a
                href="/services"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onNavigateServices();
                  }
                }}
                className="px-4 py-2.5 rounded-xl border border-sky-200/80 bg-white/80 hover:bg-white text-xs font-bold text-[#07213e] transition-colors"
              >
                {tr('Усі послуги та тарифи')}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Realized Projects Collection */}
      <section className="relative overflow-hidden isolate ec-section border-b border-sky-200/45">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.projects.tint}
          start={HOME_VIDEO_SEGMENTS.projects.start}
          end={HOME_VIDEO_SEGMENTS.projects.end}
          brightness={0.54}
        />
        <div className="relative ec-container break-words hyphens-none">
          <div className="ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="max-w-xl">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">{tr('Портфоліо компанії')}</div>
              <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-2">
                {tr('Реалізовані об’єкти в Одесі та області')}
              </h2>
              <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed">
                {tr('Інсталяції від приватних будинків 6 кВт до промислових СЕС 110 кВт. Натисніть на об’єкт, щоб переглянути параметри рішення.', 'Наши проекты — от домашних систем 6 кВт до промышленных СЭС 110 кВт. Откройте объект, чтобы увидеть параметры решения.')}
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-sky-100/80 border border-sky-200/80 rounded-xl self-start lg:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setCaseSeg('all')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  caseSeg === 'all' ? 'bg-[#0b66b2] text-white shadow-sm' : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Обрані проєкти', 'Избранные проекты')} ({visibleCases.length})
              </button>
              <button
                type="button"
                onClick={() => setCaseSeg('b2b')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  caseSeg === 'b2b' ? 'bg-[#0b66b2] text-white shadow-sm' : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Для бізнесу B2B', 'Для бизнеса B2B')}
              </button>
              <button
                type="button"
                onClick={() => setCaseSeg('b2c')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  caseSeg === 'b2c' ? 'bg-[#0b66b2] text-white shadow-sm' : 'text-[#1c3d5e] hover:text-[#07213e]'
                }`}
              >
                {tr('Для дому B2C', 'Для дома B2C')}
              </button>
              <a
                href="/projects"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onNavigateProjects();
                  }
                }}
                className="px-3.5 py-2 text-xs font-bold text-[#0b66b2] hover:underline whitespace-nowrap"
              >
                {tr('Усі проєкти', 'Все проекты')} →
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {visibleCases.map((c) => (
              <article
                key={c.id}
                onClick={() => onSelectCase(c)}
                className="ec-glass-card rounded-2xl overflow-hidden h-full min-w-0 flex flex-col cursor-pointer hover:shadow-xl hover:-translate-y-0.5 transition-all duration-150"
              >
                <div className="relative h-48 bg-[#061c36]">
                  <SmartImage src={c.img} alt={isRussian ? c.titleRu ?? c.title : c.title} loading="lazy" className="w-full h-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-[#041830]/85 to-transparent text-[11px] font-bold text-white">
                    {isRussian ? c.tagRu ?? c.tag : c.tag}
                  </div>
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-3 min-w-0">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[#061c36] mb-1.5 leading-snug line-clamp-2 overflow-hidden text-ellipsis">
                      {isRussian ? c.titleRu ?? c.title : c.title}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[#133659] font-medium line-clamp-2 leading-[1.55]">
                      {isRussian ? c.taskRu ?? c.task : c.task}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-sky-200/75 flex items-center justify-between gap-2 text-[11px] font-bold">
                    <span className="font-mono text-[#061c36] truncate">{isRussian ? c.specsRu ?? c.specs : c.specs}</span>
                    <span className="text-[#0b66b2] shrink-0 whitespace-nowrap">{tr('Деталі')} →</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Process & FAQ */}
      <section className="relative overflow-hidden isolate ec-section">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.process.tint}
          start={HOME_VIDEO_SEGMENTS.process.start}
          end={HOME_VIDEO_SEGMENTS.process.end}
          autoPlay
          loop
          muted
          playsInline
          brightness={0.52}
        />
        <div className="relative ec-container break-words hyphens-none">
          <div className="ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">
                {tr('Порядок співпраці')}
              </div>
              <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight">
                {tr('Як ми працюємо: від розрахунку до запуску')}
              </h2>
            </div>
            <p className="max-w-sm text-sm font-medium leading-relaxed text-[#1c3d5e]">
              {tr('Один інженерний маршрут — від першої розмови до системи, готової до роботи.', 'Один понятный путь — от первого разговора до готовой к работе системы.')}
            </p>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 items-stretch">
            {[
              {
                number: '01',
                title: 'Консультація',
                desc: 'Уточнюємо вашу задачу, прилади та тип електромережі.',
                detail: 'Знайомимось із вашим об’єктом',
                Icon: PhoneCall,
              },
              {
                number: '02',
                title: 'Розрахунок і проєкт',
                desc: 'Підбираємо сумісне обладнання та готуємо зрозумілий кошторис.',
                detail: 'Погоджуємо конфігурацію',
                Icon: Calculator,
              },
              {
                number: '03',
                title: 'Поставка і монтаж',
                desc: 'Комплектуємо систему та встановлюємо її на об’єкті.',
                detail: 'Працюємо за погодженим планом',
                Icon: Truck,
              },
              {
                number: '04',
                title: 'Запуск і сервіс',
                desc: 'Перевіряємо систему, налаштовуємо моніторинг і гарантійний супровід.',
                detail: 'Передаємо готову систему',
                Icon: Zap,
              },
            ].map(({ number, title, desc, detail, Icon }) => (
              <article
                key={number}
                className="group ec-glass-sapphire rounded-2xl p-5 sm:p-6 h-full flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-300/60"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-400/20 text-sky-200 border border-sky-300/25 transition-colors group-hover:bg-[#0b66b2] group-hover:text-white">
                      <Icon className="h-5 w-5" strokeWidth={2.2} />
                    </span>
                    <span className="font-mono text-2xl font-extrabold tracking-tight text-white/30 group-hover:text-sky-200/70">
                      {number}
                    </span>
                  </div>
                  <h3 className="mb-1.5 text-[16px] font-bold text-white">{tr(title)}</h3>
                  <p className="text-[13px] leading-[1.55] text-sky-50/90">{tr(desc)}</p>
                </div>
                <div className="mt-5 border-t border-sky-200/15 pt-3 text-[11px] font-bold text-sky-200">
                  {tr(detail)}
                </div>
              </article>
            ))}
          </div>

          <div className="ec-glass-plate rounded-2xl p-5 sm:px-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-extrabold text-[#07213e]">{tr('Є питання щодо вашого об’єкта?', 'Есть вопросы по вашему объекту?')}</p>
              <p className="mt-1 text-xs text-[#1c3d5e] font-medium">{tr('Почнемо з короткої консультації та підкажемо наступний крок.', 'Начнём с короткой консультации и подскажем следующий шаг.')}</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenLeadModal('Консультація щодо вашого об’єкта')}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#f59e0b] px-5 text-sm font-extrabold text-[#07213e] transition-colors hover:bg-[#fbbf24] cursor-pointer"
            >
              {tr('Обговорити проєкт')} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Engineering Team & Certifications */}
      <OurTeamSection
        onOpenLeadModal={onOpenLeadModal}
        onNavigateProjects={onNavigateProjects}
      />

      {/* Dedicated FAQ Accordion Section */}
      <FaqSection onOpenLeadModal={onOpenLeadModal} />

      {/* Engineering Brief -> Direct CRM & Telegram */}
      <section id="home-request" className="relative overflow-hidden isolate border-t border-sky-200/45 ec-section">
        <VideoBackground
          position="absolute"
          tone="light"
          tint={HOME_VIDEO_SEGMENTS.brief.tint}
          start={HOME_VIDEO_SEGMENTS.brief.start}
          end={HOME_VIDEO_SEGMENTS.brief.end}
          autoPlay
          loop
          muted
          playsInline
          brightness={0.52}
        />
        <div className="relative ec-container grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch break-words hyphens-none">
          <div className="lg:col-span-5 min-w-0 ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-8 flex flex-col justify-between gap-6 h-full">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-2">{tr('Швидкий інженерний бриф', 'Краткий бриф для инженера')}</div>
              <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#061c36] leading-tight mb-3">
                {tr('Отримайте інженерний розрахунок під ваш об’єкт', 'Получите инженерный расчёт для вашего объекта')}
              </h2>
              <p className="text-[15px] text-[#133659] font-medium leading-[1.65] max-w-[44ch]">
                {tr('Заявка автоматично створює картку угоди та надсилає сповіщення менеджеру.', 'Заявка автоматически создаёт карточку сделки и отправляет уведомление менеджеру.')}
              </p>
            </div>
            <ul className="space-y-2.5 text-xs sm:text-[13px] font-semibold text-[#061c36] pt-5 border-t border-sky-200/80">
              <li>→ {tr('Офіс:', 'Офис:')} {tr(COMPANY_INFO.address, 'Украина, г. Одесса, ул. Европейская, 93')}</li>
              <li>
                → {tr('Телефони:', 'Телефоны:')} {COMPANY_INFO.phone1} · {COMPANY_INFO.phone2}
              </li>
              <li>→ Email: {COMPANY_INFO.email}</li>
            </ul>
          </div>

          <form
            onSubmit={handleBriefSubmit}
            onFocus={() => {
              if (!briefFormStarted.current) {
                briefFormStarted.current = true;
                track({ name: 'form_start', placement: 'section', scenario: getFormScenario(taskType) });
              }
            }}
            className="lg:col-span-7 ec-glass-sapphire text-white rounded-2xl p-6 sm:p-8 h-full flex flex-col justify-between gap-4"
          >
            <div className="hidden" aria-hidden="true">
              <label htmlFor="brief-website">Website</label>
              <input
                id="brief-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="brief-task" className="block text-[11px] font-bold text-sky-200 mb-1.5">{tr('Тип задачі', 'Тип задачи')}</label>
                <select
                  id="brief-task"
                  name="taskType"
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-sky-200/30 bg-[#07213e]/75 text-white text-xs font-semibold focus:outline-none focus:border-sky-300"
                >
                  <option value="Резервне живлення (квартира / дім)">{tr('Резервне живлення (квартира / дім)', 'Резервное питание (квартира / дом)')}</option>
                  <option value="Сонячна електростанція для дому">{tr('Сонячна електростанція для дому', 'Солнечная электростанция для дома')}</option>
                  <option value="Рішення для бізнесу / СТО (380 В)">{tr('Рішення для бізнесу / СТО (380 В)', 'Решение для бизнеса / СТО (380 В)')}</option>
                  <option value="Підбір комплектуючих із каталогу">{tr('Підбір комплектуючих із каталогу', 'Подбор комплектующих из каталога')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="brief-city" className="block text-[11px] font-bold text-sky-200 mb-1.5">{tr('Район або місто', 'Район или город')}</label>
                <input
                  id="brief-city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-sky-200/30 bg-[#07213e]/75 text-white text-xs font-semibold focus:outline-none focus:border-sky-300"
                />
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold text-sky-200 mb-1.5">{tr('Критичні прилади')}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {['Газовий котел', 'Холодильник', 'Насос води', 'Кондиціонер'].map((item) => {
                  const checked = loads.includes(item);
                  return (
                    <label
                      key={item}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-sky-400/25 border-sky-300 text-white font-semibold'
                          : 'bg-[#07213e]/55 border-sky-200/20 text-sky-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLoad(item)}
                        className="accent-[#f59e0b]"
                      />
                      <span className="truncate">{tr(item)}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="brief-name" className="block text-[11px] font-bold text-sky-200 mb-1.5">{tr('Ваше ім’я')}</label>
                <input
                  id="brief-name"
                  name="customerName"
                  type="text"
                  autoComplete="name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={tr('Олексій', 'Алексей')}
                  className="w-full px-3 py-2.5 rounded-xl border border-sky-200/30 bg-[#07213e]/75 text-white text-xs placeholder:text-sky-200/55 focus:outline-none focus:border-sky-300"
                />
              </div>
              <div>
                <label htmlFor="brief-phone" className="block text-[11px] font-bold text-sky-200 mb-1.5">{tr('Телефон *', 'Телефон *')}</label>
                <input
                  id="brief-phone"
                  name="phone"
                  type="tel"
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  aria-invalid={Boolean(formError)}
                  value={phone}
                  onChange={(e) => setPhone(formatUaPhone(e.target.value))}
                  placeholder="+380 XX XXX XX XX"
                  className="w-full px-3 py-2.5 rounded-xl border border-sky-200/30 bg-[#07213e]/75 text-white text-xs placeholder:text-sky-200/55 focus:outline-none focus:border-sky-300"
                />
              </div>
              <div>
                <label htmlFor="brief-channel" className="block text-[11px] font-bold text-sky-200 mb-1.5">{tr('Канал зв’язку', 'Канал связи')}</label>
                <select
                  id="brief-channel"
                  name="channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-sky-200/30 bg-[#07213e]/75 text-white text-xs font-semibold focus:outline-none focus:border-sky-300"
                >
                  <option value="Telegram">Telegram</option>
                  <option value="Viber">Viber</option>
                  <option value="Телефон">{tr('Дзвінок')}</option>
                </select>
              </div>
            </div>

            {formError && <div className="text-xs font-semibold text-red-300" role="alert" aria-live="polite">{formError}</div>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-5 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] disabled:opacity-60 text-[#07213e] text-sm font-extrabold transition-colors cursor-pointer"
            >
              {submitting ? tr('Створюємо угоду в CRM...', 'Создаём сделку в CRM…') : tr('Надіслати інженеру та отримати розрахунок', 'Отправить инженеру и получить расчёт')}
            </button>
            <p className="text-[11px] text-sky-100/75 leading-relaxed">
              {tr('Надсилаючи форму, ви погоджуєтесь на обробку контактних даних для підготовки інженерного розрахунку.', 'Отправляя форму, вы соглашаетесь на обработку контактных данных для подготовки инженерного расчёта.')}
            </p>

            {createdBrief && (
              <div className="p-3.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>
                    {tr('Заявку', 'Заявка')} <strong className="font-mono">{createdBrief.dealNumber}</strong>{' '}
                    {tr('прийнято! Інженер зв’яжеться протягом 15 хвилин у робочий час.', 'принята! Инженер свяжется в течение 15 минут в рабочее время.')}
                  </span>
                </div>
                {isStaff && (
                  <button
                    type="button"
                    onClick={onOpenCrm}
                    className="px-3 py-1.5 rounded-lg bg-white text-[#07213e] font-bold hover:bg-sky-50 cursor-pointer"
                  >
                    {tr('Відкрити в CRM →', 'Открыть в CRM →')}
                  </button>
                )}
              </div>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}
