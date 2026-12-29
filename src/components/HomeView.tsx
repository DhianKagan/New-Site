import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  BatteryCharging,
  Box,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Info,
  Maximize2,
  PhoneCall,
  Send,
  ShieldCheck,
  Sun,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import type { Deal, Product, ProductCategory, ProjectCase } from '../types.ts';
import { BRAND_PARTNERS, COMPANY_INFO } from '../data/siteContent.ts';
import { PerformanceProfiler } from './PerformanceProfiler.tsx';
import { ProductCardSkeleton } from './CatalogSkeletons.tsx';
import { ProductCard } from './ProductCard.tsx';
import type { ExpandableDetailItem } from './ExpandableDetailModal.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import { SmartImage } from './SmartImage.tsx';
import { VideoBackground } from './VideoBackground.tsx';
import { BelowFoldLazy } from './BelowFoldLazy.tsx';
import { getAttributionSummary, resolveAnalyticsMoney, track, trackEvent, type Property, type Scenario } from '../lib/analytics.ts';
import { type ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  getProductMonthlyAnchor,
  OSCHAD_MAX_TERM_MONTHS,
} from '../lib/installment.ts';
import {
  calculateUnifiedBrandOptions,
  calculateUnifiedSystemEstimate,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  isProductVisible,
} from '../lib/calculators.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import { formatUaPhone, isValidUaPhone } from '../lib/leadForm.ts';
import { lazyWithRetry } from '../lib/lazyWithRetry.ts';
import type { System3DConfig } from '../lib/system3dSimulation.ts';

const System3DVisualizerModal = lazyWithRetry(
  () => import('./System3DVisualizerModal.tsx').then((m) => ({ default: m.System3DVisualizerModal })),
  { componentName: 'System3DVisualizerModal' },
);
const CALC_BRAND_LOGOS: Record<string, { src: string; imgClass?: string }> = {
  deye: { src: '/assets/energocomfort/brand_deye-sm.webp', imgClass: 'h-9 max-w-none w-auto object-contain' },
  solax: { src: '/assets/energocomfort/brand_solax-sm.webp', imgClass: 'h-3.5 max-w-[68px] w-auto object-contain' },
  dyness: { src: '/assets/energocomfort/brand_dyness.svg', imgClass: 'h-3.5 max-w-[68px] w-auto object-contain' },
  huawei: { src: '/assets/energocomfort/brand_huawei.png.webp', imgClass: 'h-3.5 max-w-[68px] w-auto object-contain' },
  solis: { src: '/assets/energocomfort/brand_solis.png.webp', imgClass: 'h-3.5 max-w-[68px] w-auto object-contain' },
  jinko: { src: '/assets/energocomfort/brand_jinko.svg', imgClass: 'h-3.5 max-w-[68px] w-auto object-contain' },
};

const HowItWorks = lazyWithRetry(
  () => import('./HowItWorks.tsx').then((m) => ({ default: m.HowItWorks })),
  { componentName: 'HowItWorks' },
);
const OurTeamSection = lazyWithRetry(
  () => import('./OurTeamSection.tsx').then((m) => ({ default: m.OurTeamSection })),
  { componentName: 'OurTeamSection' },
);
const FaqSection = lazyWithRetry(
  () => import('./FaqSection.tsx').then((m) => ({ default: m.FaqSection })),
  { componentName: 'FaqSection' },
);
const ExpandableDetailModal = lazyWithRetry(
  () => import('./ExpandableDetailModal.tsx').then((m) => ({ default: m.ExpandableDetailModal })),
  { componentName: 'ExpandableDetailModal' },
);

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
  rateMeta: _rateMeta,
}: HomeViewProps) {
  const isRussian = getActiveLocale() === 'ru';
  const [showcaseTab, setShowcaseTab] = useState<ShowcaseTab>('backup-kits');
  const [showBankDetails, setShowBankDetails] = useState(false);
  const [expandedDetail, setExpandedDetail] = useState<ExpandableDetailItem | null>(null);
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

  // Unified Single-Tab 3-Block Calculator state
  const [calcModalOpen, setCalcModalOpen] = useState(false);
  const [show3DModal, setShow3DModal] = useState(false);
  const [includeInverter, setIncludeInverter] = useState(true);
  const [includeBattery, setIncludeBattery] = useState(true);
  const [includePanels, setIncludePanels] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === '#battery-sizing-calculator' ? false : true,
  );
  const [blockGuardNotice, setBlockGuardNotice] = useState(false);
  const [outageHours, setOutageHours] = useState(8);
  const [criticalSharePct, setCriticalSharePct] = useState<number>(100);
  const [monthlyKwh, setMonthlyKwh] = useState(600);
  const [calcTariffType, setCalcTariffType] = useState<'home' | 'business'>('home');
  const [tariffUah, setTariffUah] = useState(DEFAULT_RESIDENTIAL_TARIFF_UAH);
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const [stateCompensationPct, setStateCompensationPct] = useState<number>(0);
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);

  useEffect(() => {
    const syncCalcFromHash = () => {
      if (window.location.hash === '#battery-sizing-calculator') {
        setIncludeInverter(true);
        setIncludeBattery(true);
        setIncludePanels(false);
        document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
      }
    };
    window.addEventListener('hashchange', syncCalcFromHash);
    return () => window.removeEventListener('hashchange', syncCalcFromHash);
  }, []);

  useEffect(() => {
    if (!calcModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCalcModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [calcModalOpen]);

  function toggleComponentBlock(block: 'inverter' | 'battery' | 'panels') {
    const activeCount = [includeInverter, includeBattery, includePanels].filter(Boolean).length;
    const isCurrentlyOn =
      block === 'inverter' ? includeInverter : block === 'battery' ? includeBattery : includePanels;

    if (isCurrentlyOn && activeCount <= 1) {
      setBlockGuardNotice(true);
      window.setTimeout(() => setBlockGuardNotice(false), 2800);
      return;
    }

    setBlockGuardNotice(false);
    if (block === 'inverter') setIncludeInverter((v) => !v);
    if (block === 'battery') setIncludeBattery((v) => !v);
    if (block === 'panels') setIncludePanels((v) => !v);
    if (!calcTrackedRef.current) {
      calcTrackedRef.current = true;
      trackEvent('calculator_used', { tariff_type: calcTariffType, block_toggled: block });
    }
  }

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

  const visibleProducts = useMemo(() => products.filter(isProductVisible), [products]);

  const { backupKits, solarKits, popularHardware, fallbackKits } = useMemo(() => {
    const allKits = visibleProducts.filter(isKitProduct);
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
      popularHardware: visibleProducts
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
  }, [visibleProducts]);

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

  // Unified 3-Block System Estimator (strictly UAH pricing, no FX exposure)
  const resolvedUsdRate = usdUahRate && usdUahRate > 0 ? usdUahRate : 42;

  const brandOptions = useMemo(
    () =>
      calculateUnifiedBrandOptions({
        includeInverter,
        includeBattery,
        includePanels,
        tariffType: calcTariffType,
        monthlyKwh,
        tariffUah,
        outageHours,
        criticalSharePct,
        usdUahRate: resolvedUsdRate,
        products: visibleProducts,
      }),
    [
      includeInverter,
      includeBattery,
      includePanels,
      calcTariffType,
      monthlyKwh,
      tariffUah,
      outageHours,
      criticalSharePct,
      resolvedUsdRate,
      visibleProducts,
    ],
  );

  const activeBrandOption = useMemo(() => {
    if (brandOptions.length === 0) return null;
    if (selectedBrand) {
      const matched = brandOptions.find((opt) => opt.brandKey === selectedBrand);
      if (matched) return matched;
    }
    return brandOptions.find((opt) => opt.isRecommended) ?? brandOptions[0];
  }, [brandOptions, selectedBrand]);

  const unified = useMemo(
    () =>
      activeBrandOption?.estimate ??
      calculateUnifiedSystemEstimate({
        includeInverter,
        includeBattery,
        includePanels,
        tariffType: calcTariffType,
        monthlyKwh,
        tariffUah,
        outageHours,
        criticalSharePct,
        usdUahRate: resolvedUsdRate,
        products: visibleProducts,
      }),
    [
      activeBrandOption,
      includeInverter,
      includeBattery,
      includePanels,
      calcTariffType,
      monthlyKwh,
      tariffUah,
      outageHours,
      criticalSharePct,
      resolvedUsdRate,
      visibleProducts,
    ],
  );

  const {
    safeMonthlyKwh,
    safeTariffUah,
    safeOutageHours,
    recommendedInverterKw,
    recommendedBatteryKwh,
    usableBatteryKwh,
    recommendedPanelsKw,
    panelsCount,
    totalCostUah,
    matchedProducts: matchedCalculatorProducts,
  } = unified;

  const recommendedKw = includePanels ? recommendedPanelsKw : recommendedInverterKw;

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

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: totalCostUah,
        termMonths: creditTermMonths,
        stateCompensationPct,
      }),
    [totalCostUah, creditTermMonths, stateCompensationPct],
  );

  const businessPlan = useMemo(
    () =>
      calculateBusiness579Financing({
        priceUah: totalCostUah,
        termMonths: Math.min(60, Math.max(12, creditTermMonths)),
        annualRatePct: 7,
      }),
    [totalCostUah, creditTermMonths],
  );

  const homeSystem3DConfig = useMemo<System3DConfig>(
    () => ({
      facilityMode: calcTariffType === 'business' ? 'warehouse' : 'home',
      includeInverter,
      includeBattery,
      includePanels,
      phases: unified.phases,
      recommendedInverterKw,
      recommendedBatteryKwh,
      batteryModules: unified.batteryModules,
      recommendedPanelsKw,
      panelsCount,
      panelWatts: unified.panelWatts,
      monthlyKwh: safeMonthlyKwh,
      tariffUah: safeTariffUah,
      outageHours: safeOutageHours,
      totalCostUah,
      matchedInverter: unified.matchedInverter,
      matchedBattery: unified.matchedBattery,
      matchedPanel: unified.matchedPanel,
      matchedKit: unified.matchedKit,
    }),
    [
      calcTariffType,
      includeInverter,
      includeBattery,
      includePanels,
      unified.phases,
      recommendedInverterKw,
      recommendedBatteryKwh,
      unified.batteryModules,
      recommendedPanelsKw,
      panelsCount,
      unified.panelWatts,
      safeMonthlyKwh,
      safeTariffUah,
      safeOutageHours,
      totalCostUah,
      unified.matchedInverter,
      unified.matchedBattery,
      unified.matchedPanel,
      unified.matchedKit,
    ],
  );

  const calcGridClass =
    matchedCalculatorProducts.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-6'
      : matchedCalculatorProducts.length === 2
        ? 'grid grid-cols-1 md:grid-cols-2 gap-6'
        : matchedCalculatorProducts.length >= 4
          ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6'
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
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-[#0b66b2]">
                <button
                  type="button"
                  onClick={() => {
                    setShowBankDetails(true);
                    document.getElementById('oschad-program-details')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="underline decoration-[#0b66b2]/45 hover:text-[#07213e] cursor-pointer"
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
                  className="underline decoration-[#0b66b2]/45 hover:text-[#07213e]"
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
                      setIncludeInverter(true);
                      setIncludeBattery(true);
                      setIncludePanels(false);
                      setMonthlyKwh(450);
                      setOutageHours(8);
                      document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                    },
                  },
                  {
                    id: 'solar6',
                    title: tr('СЕС 6 кВт + АКБ', 'СЭС 6 кВт + АКБ'),
                    monthly: heroMonthlyAnchors.solar6KwMonthly,
                    action: () => {
                      setIncludeInverter(true);
                      setIncludeBattery(true);
                      setIncludePanels(true);
                      setCalcTariffType('home');
                      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                      setMonthlyKwh(600);
                      document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                    },
                  },
                  {
                    id: 'solar10',
                    title: tr('СЕС 10 кВт + 10 кВт·год', 'СЭС 10 кВт + 10 кВт·ч'),
                    monthly: heroMonthlyAnchors.solar10KwMonthly,
                    action: () => {
                      setIncludeInverter(true);
                      setIncludeBattery(true);
                      setIncludePanels(true);
                      setCalcTariffType('home');
                      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                      setMonthlyKwh(1000);
                      setOutageHours(10);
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
                    <div className="text-[11px] font-bold text-[#133659] leading-snug">{preset.title}</div>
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
                    className="block relative w-full h-full text-left cursor-pointer"
                  >
                    <span className="sr-only">{tr('Детальніше про об’єкт', 'Подробнее об объекте')}: </span>
                    <SmartImage
                      key={`${activeHeroCase.id}-${activeHeroCase.img}`}
                      src={activeHeroCase.img}
                      alt={`${isRussian ? activeHeroCase.titleRu ?? activeHeroCase.title : activeHeroCase.title} — ${isRussian ? activeHeroCase.specsRu ?? activeHeroCase.specs : activeHeroCase.specs} | Energo Comfort Одеса`}
                      width={1280}
                      height={720}
                      sizes="(max-width: 1024px) 95vw, 520px"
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
                          <div className="text-[11px] font-semibold text-sky-200 mb-0.5 leading-snug">
                            {isRussian ? activeHeroCase.titleRu ?? activeHeroCase.title : activeHeroCase.title}
                          </div>
                          <div className="text-[13.5px] sm:text-[15px] font-bold leading-snug">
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
            <div className="relative ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors text-left">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('01. Квартира та дім', '01. Квартира и дом')}</span>
                  <span className="font-mono text-xs font-extrabold text-[#fbbf24]">
                    {tr('Від', 'От')} {heroMonthlyAnchors.backupMonthly.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </span>
                </div>
                <h2 className="text-[17px] font-extrabold text-white mb-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('01. Квартира та дім · B2C', '01. Квартира и дом · B2C'),
                        title: tr('Резервне живлення 0%', 'Резервное питание 0%'),
                        badge: `${tr('Від', 'От')} ${heroMonthlyAnchors.backupMonthly.toLocaleString('uk-UA')} ₴/${tr('міс', 'мес')}`,
                        summary: tr(
                          'Гібридний інвертор та LiFePO4 акумулятор забезпечують автоматичне перемикання за ≤ 10 мс: опалення, холодильник, зв’язок і світло працюють безперебійно без шуму генератора.',
                          'Гибридный инвертор и LiFePO4 аккумулятор обеспечивают автоматическое переключение за ≤ 10 мс: отопление, холодильник, связь и свет работают без перебоев и без шума генератора.',
                        ),
                        details: [
                          tr('Перемикання ДБЖ до 10 мс — двоконтурний газовий котел, насоси та Wi-Fi не перезавантажуються.', 'Переключение ИБП до 10 мс — газовый котёл, насосы и Wi-Fi не перезагружаются.'),
                          tr('Можна почати з Інвертора + АКБ, а сонячні панелі підключити пізніше без заміни інвертора.', 'Можно начать с Инвертора + АКБ, а солнечные панели добавить позже без замены инвертора.'),
                          tr('Доступне оформлення за держпрограмою Ощадбанк 0% (1-й рік) до 120 місяців.', 'Доступно оформление по госпрограмме Ощадбанк 0% (1-й год) до 120 месяцев.'),
                        ],
                        primaryAction: {
                          label: tr('Відкрити в калькуляторі (Інвертор + АКБ)', 'Открыть в калькуляторе (Инвертор + АКБ)'),
                          onClick: () => {
                            setIncludeInverter(true);
                            setIncludeBattery(true);
                            setIncludePanels(false);
                            document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                          },
                        },
                      })
                    }
                    className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                  >
                    {tr('Резервне живлення 0%', 'Резервное питание 0%')}
                  </button>
                </h2>
                <p className="text-[13px] text-sky-50/90 leading-[1.6]">
                  {tr('Інвертор + АКБ LiFePO4: котел, холодильник, роутер та світло працюють автоматично при блекауті. Розстрочка до 120 міс.', 'Инвертор и аккумулятор LiFePO4 автоматически питают котёл, холодильник, роутер и свет при отключении. Рассрочка до 120 мес.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIncludeInverter(true);
                  setIncludeBattery(true);
                  setIncludePanels(false);
                  document.getElementById('payback-calculator')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="relative z-10 text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
              >
                {tr('Підібрати Інвертор + АКБ в калькуляторі →', 'Подобрать Инвертор + АКБ в калькуляторе →')}
              </button>
            </div>

            <div className="relative ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors text-left">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('02. Приватний сектор', '02. Частный сектор')}</span>
                  <span className="font-mono text-xs font-extrabold text-[#fbbf24]">
                    {tr('Від', 'От')} {heroMonthlyAnchors.solar6KwMonthly.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </span>
                </div>
                <h2 className="text-[17px] font-extrabold text-white mb-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('02. Приватний сектор · B2C', '02. Частный сектор · B2C'),
                        title: tr('Сонячні станції під 0%', 'Солнечные станции под 0%'),
                        badge: `${tr('Від', 'От')} ${heroMonthlyAnchors.solar6KwMonthly.toLocaleString('uk-UA')} ₴/${tr('міс', 'мес')}`,
                        summary: tr(
                          'Гібридні СЕС 6–12 кВт з інвертором, АКБ LiFePO4 та сонячними панелями N-type дають власну генерацію вдень і повний резерв уночі.',
                          'Гибридные СЭС 6–12 кВт с инвертором, АКБ LiFePO4 и солнечными панелями N-type дают собственную генерацию днём и полный резерв ночью.',
                        ),
                        details: [
                          tr('Середньорічна економія за тарифом 4.32 ₴/кВт·год допомагає перекривати щомісячний платіж.', 'Среднегодовая экономия по тарифу 4.32 ₴/кВт·ч помогает перекрывать ежемесячный платёж.'),
                          tr('Сума держкредиту до 480 000 ₴ під 0% у 1-й рік, без застави до 120 місяців.', 'Сумма госкредита до 480 000 ₴ под 0% в 1-й год, без залога до 120 месяцев.'),
                          tr('Повний комплект рахунку-фактури для банку та монтаж за 2–5 днів.', 'Полный пакет счёта-фактуры для банка и монтаж за 2–5 дней.'),
                        ],
                        primaryAction: {
                          label: tr('Переглянути готові СЕС', 'Посмотреть готовые СЭС'),
                          onClick: () => {
                            setShowcaseTab('solar-kits');
                            document.getElementById('home-kits')?.scrollIntoView({ behavior: 'smooth' });
                          },
                        },
                      })
                    }
                    className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                  >
                    {tr('Сонячні станції під 0%', 'Солнечные станции под 0%')}
                  </button>
                </h2>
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
                className="relative z-10 text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
              >
                {tr('Дивитись готові СЕС (ціни /міс) →', 'Посмотреть готовые СЭС (цены /мес) →')}
              </button>
            </div>

            <div className="relative ec-glass-sapphire rounded-2xl p-6 flex flex-col justify-between gap-4 h-full min-w-0 hover:border-sky-300/60 transition-colors text-left">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-sky-200">{tr('03. Бізнес 380 В і магазин', '03. Бизнес 380 В и магазин')}</span>
                  <span className="font-mono text-xs font-extrabold text-emerald-300">5–7–9% / Net Billing</span>
                </div>
                <h2 className="text-[17px] font-extrabold text-white mb-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('03. Бізнес 380 В і магазин · B2B', '03. Бизнес 380 В и магазин · B2B'),
                        title: tr('Станції 30–110 кВт та каталог', 'Станции 30–110 кВт и каталог'),
                        badge: '5–7–9% / Net Billing',
                        summary: tr(
                          'Комерційні СЕС для підприємств, СТО, готелів, офісів і баз відпочинку на тарифі 9.60 ₴/кВт·год з окупністю від 2 років, а також прямий продаж інверторів, панелей і АКБ зі складу.',
                          'Коммерческие СЭС для предприятий, СТО, отелей, офисов и баз отдыха на тарифе 9.60 ₴/кВт·ч с окупаемостью от 2 лет, а также прямая продажа инверторов, панелей и АКБ со склада.',
                        ),
                        details: [
                          tr('Програма «5–7–9%» без обмеження 480 000 ₴ — до 60 місяців на основні засоби.', 'Программа «5–7–9%» без ограничения 480 000 ₴ — до 60 месяцев на основные средства.'),
                          tr('Мережеві та гібридні рішення 380 В з балансуванням фаз і контролем перетоків Zero Export.', 'Сетевые и гибридные решения 380 В с балансировкой фаз и контролем перетоков Zero Export.'),
                          tr('Повний каталог окремого обладнання в наявності в Одесі з офіційною гарантією.', 'Полный каталог отдельного оборудования в наличии в Одессе с официальной гарантией.'),
                        ],
                        primaryAction: {
                          label: tr('Відкрити каталог обладнання', 'Открыть каталог оборудования'),
                          onClick: () => onNavigateShop('inverters'),
                        },
                      })
                    }
                    className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                  >
                    {tr('Станції 30–110 кВт та каталог', 'Станции 30–110 кВт и каталог')}
                  </button>
                </h2>
                <p className="text-[13px] text-sky-50/90 leading-[1.6]">
                  {tr('Рішення для СТО, готелів, заводів (окупність ~2 роки) або окремі інвертори, панелі й АКБ зі складу в Одесі.', 'Решения для СТО, гостиниц и заводов (окупаемость ~2 года), а также отдельные инверторы, панели и АКБ со склада в Одессе.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateShop('inverters')}
                className="relative z-10 text-xs font-extrabold text-[#fbbf24] hover:underline text-left cursor-pointer pt-2 border-t border-sky-200/15"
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
                <button
                  key={b.name}
                  type="button"
                  title={b.name}
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Офіційний партнер бренду', 'Официальный партнёр бренда'),
                      title: b.name,
                      badge: tr('Офіційна гарантія', 'Официальная гарантия'),
                      summary: tr(
                        `Energo Comfort постачає та монтує сертифіковане обладнання ${b.name} із гарантійною та сервісною підтримкою в Україні.`,
                        `Energo Comfort поставляет и монтирует сертифицированное оборудование ${b.name} с гарантийной и сервисной поддержкой в Украине.`,
                      ),
                      details: [
                        tr(`Оригінальні інвертори, АКБ або фотомодулі ${b.name} із перевіреною сумісністю.`, `Оригинальные инверторы, АКБ или фотомодули ${b.name} с проверенной совместимостью.`),
                        tr('Повна підтримка офіційного гарантійного супроводу та оновлень моніторингу.', 'Полная поддержка официального гарантийного сопровождения и обновлений мониторинга.'),
                        tr('Наявність позицій на складі в Одесі або швидка поставка під об’єкт.', 'Наличие позиций на складе в Одессе или быстрая поставка под объект.'),
                      ],
                      primaryAction: {
                        label: tr('Дивитись обладнання в каталозі', 'Смотреть оборудование в каталоге'),
                        onClick: () => onNavigateShop('all'),
                      },
                    })
                  }
                  className="h-14 px-3 rounded-xl border border-sky-100/90 bg-white/85 hover:bg-white hover:border-[#0b66b2] flex items-center justify-center overflow-hidden transition-colors cursor-pointer"
                >
                  <SmartImage
                    src={b.logo}
                    alt={`${b.name} — офіційне обладнання Energo Comfort`}
                    width={b.width}
                    height={b.height}
                    loading="lazy"
                    className={`${b.sizeClass} object-contain`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div id="oschad-program-details" className="ec-glass-plate rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Держпрограма 0% · Етап 01', 'Госпрограмма 0% · Этап 01'),
                    title: tr('Інженерний підбір та рахунок-фактура', 'Инженерный подбор и счёт-фактура'),
                    summary: tr(
                      'Інженер перевіряє фазність вашого вводу, пускові струми та готує офіційний рахунок-фактуру під вимоги Ощадбанку за 1 день.',
                      'Инженер проверяет фазность вашего ввода, пусковые токи и готовит официальный счёт-фактуру под требования Ощадбанка за 1 день.',
                    ),
                    details: [
                      tr('Складаємо специфікацію сумісного обладнання 1–10 кВт (СЕС, гібридний інвертор, LiFePO4 АКБ).', 'Составляем спецификацию совместимого оборудования 1–10 кВт (СЭС, гибридный инвертор, LiFePO4 АКБ).'),
                      tr('Якщо вартість станції перевищує ліміт 480 000 ₴ — готуємо рахунок із прозорим виділенням суми кредиту та власного внеску.', 'Если стоимость станции превышает лимит 480 000 ₴ — готовим счёт с прозрачным выделением суммы кредита и собственного взноса.'),
                    ],
                    primaryAction: {
                      label: tr('Запросити рахунок для банку', 'Запросить счёт для банка'),
                      onClick: () => onOpenLeadModal('Рахунок-фактура для Ощадбанк 0%'),
                    },
                  })
                }
                className="rounded-xl bg-white/80 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-extrabold text-[#0b66b2] mb-1">
                  {tr('01. Інженерний підбір та рахунок', '01. Инженерный подбор и счёт')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('Готуємо специфікацію під ваші прилади', 'Готовим спецификацию под ваши приборы')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('Перевіряємо фази, пускові струми й виставляємо офіційний рахунок-фактуру під вимоги банку (у т.ч. якщо вартість > 480 тис. ₴).', 'Проверяем фазы, пусковые токи и выставляем официальный счёт-фактуру для банка (в т.ч. если стоимость > 480 тыс. ₴).')}
                </p>
              </button>
              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Держпрограма 0% · Етап 02', 'Госпрограмма 0% · Этап 02'),
                    title: tr('Погодження Ощадбанком під 0%', 'Согласование Ощадбанком под 0%'),
                    summary: tr(
                      'Фінансування від 10 000 до 480 000 ₴ без застави на строк до 120 місяців за Постановою КМУ №673.',
                      'Финансирование от 10 000 до 480 000 ₴ без залога на срок до 120 месяцев по Постановлению КМУ №673.',
                    ),
                    details: [
                      tr('Пільгова ставка: 0% у 1-й рік, 5% у 2-й рік, 7% у 3-й рік, далі UIRD 3м + 7%.', 'Льготная ставка: 0% в 1-й год, 5% во 2-й год, 7% в 3-й год, далее UIRD 3м + 7%.'),
                      tr('Разова комісія за видачу — 1.5%; дострокове погашення без будь-яких штрафів у будь-який момент.', 'Разовая комиссия за выдачу — 1.5%; досрочное погашение без каких-либо штрафов в любой момент.'),
                    ],
                    primaryAction: {
                      label: tr('Повні умови розстрочки', 'Полные условия рассрочки'),
                      onClick: () => onNavigateCreditTerms?.(),
                    },
                  })
                }
                className="rounded-xl bg-white/80 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-extrabold text-[#0b66b2] mb-1">
                  {tr('02. Погодження Ощадбанком під 0%', '02. Согласование Ощадбанком под 0%')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('10 000 – 480 000 ₴ до 120 міс. без застави', '10 000 – 480 000 ₴ до 120 мес. без залога')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('1-й рік 0%, 2-й — 5%, 3-й — 7%, з 4-го — UIRD 3м + 7% (комісія 1.5%). Дострокове погашення без штрафів у будь-який момент.', '1-й год 0%, 2-й — 5%, 3-й — 7%, с 4-го — UIRD 3м + 7% (комиссия 1.5%). Досрочное погашение без штрафов в любой момент.')}
                </p>
              </button>
              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Держпрограма 0% · Етап 03', 'Госпрограмма 0% · Этап 03'),
                    title: tr('Монтаж за 2–5 днів і підтвердження в банку', 'Монтаж за 2–5 дней и подтверждение в банке'),
                    summary: tr(
                      'Власна монтажна бригада Energo Comfort в Одесі та області виконує встановлення системи, пусконалагодження та надає повний пакет актів для банку.',
                      'Своя монтажная бригада Energo Comfort в Одессе и области выполняет установку системы, пусконаладку и предоставляет полный пакет актов для банка.',
                    ),
                    details: [
                      tr('Дотримання строку введення в експлуатацію до 180 днів з дати видачі кредиту.', 'Соблюдение срока ввода в эксплуатацию до 180 дней с даты выдачи кредита.'),
                      tr('Передача фотофіксації, актів виконаних робіт та підключення хмарного моніторингу.', 'Передача фотофиксации, актов выполненных работ и подключение облачного мониторинга.'),
                    ],
                    primaryAction: {
                      label: tr('Замовити монтаж під ключ', 'Заказать монтаж под ключ'),
                      onClick: () => onOpenLeadModal('Монтаж по держпрограмі 0%'),
                    },
                  })
                }
                className="rounded-xl bg-white/80 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-3.5 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-extrabold text-[#0d9488] mb-1">
                  {tr('03. Монтаж за 2–5 днів і запуск до 180 дн.', '03. Монтаж за 2–5 дней и ввод до 180 дн.')}
                </div>
                <div className="text-xs font-bold text-[#07213e] mb-1">
                  {tr('Акти введення та гарантія від Energo Comfort', 'Акты ввода и гарантия от Energo Comfort')}
                </div>
                <p className="text-[11.5px] text-[#1c3d5e] leading-snug">
                  {tr('Власна бригада в Одесі монтує СЕС/ДБЖ та передає акт для підтвердження цільового використання в банку.', 'Своя бригада в Одессе монтирует СЭС/ИБП и передаёт акт для подтверждения целевого использования в банке.')}
                </p>
              </button>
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
      <BelowFoldLazy minHeight={520}>
        <Suspense fallback={null}>
          <HowItWorks onOpenLeadModal={onOpenLeadModal} />
        </Suspense>
      </BelowFoldLazy>

      {/* Single-Tab Unified 3-Block Calculator + Matched Catalog Solutions */}
      {(() => {
        const handleOpenLeadFromCalculator = () => {
          const activeParts = [
            includeInverter ? `${tr('Інвертор', 'Инвертор')}: ${recommendedInverterKw} кВт (${unified.inverterCostUah.toLocaleString('uk-UA')} ₴)` : '',
            includeBattery ? `${tr('АКБ', 'АКБ')}: ${recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')} (${unified.batteryCostUah.toLocaleString('uk-UA')} ₴)` : '',
            includePanels ? `${tr('Сонячні батареї', 'Солнечные батареи')}: ${recommendedPanelsKw} кВт / ${panelsCount} шт. (${unified.panelsCostUah.toLocaleString('uk-UA')} ₴)` : '',
          ].filter(Boolean);
          const paymentNote =
            calcTariffType === 'business' && businessPlan.eligible
              ? `${tr('Кредит 5–7–9%', 'Кредит 5–7–9%')}: ~${formatPlainUah(businessPlan.monthlyPaymentUah)}/${tr('міс', 'мес')} (${businessPlan.termMonths} ${tr('міс', 'мес')})`
              : creditPlan.eligible
                ? `${tr('Розстрочка 0%', 'Рассрочка 0%')}: 1-й р. ${formatPlainUah(creditPlan.year1MonthlyUah)}/${tr('міс', 'мес')} (${creditTermMonths} ${tr('міс', 'мес')})`
                : '';
          const summaryNote = [
            activeBrandOption ? `${tr('Обраний бренд', 'Выбранный бренд')}: ${activeBrandOption.brandLabel}` : '',
            `${tr('Обрані блоки', 'Выбранные блоки')}: ${activeParts.join('; ')}`,
            `${tr('Орієнт. вартість обладнання (без монтажу та дод. обладнання)', 'Ориент. стоимость оборудования (без монтажа и доп. оборудования)')}: ~${totalCostUah.toLocaleString('uk-UA')} ₴`,
            `${tr('Споживання', 'Потребление')}: ${safeMonthlyKwh} ${tr('кВт·год/міс', 'кВт·ч/мес')} · ${tr('Резерв', 'Резерв')}: ${safeOutageHours} ${tr('год', 'ч')} (${unified.safeCriticalSharePct}%)`,
            paymentNote,
            tr('Потрібен виїзд спеціаліста для точного кошторису робіт і комплектуючих.', 'Требуется выезд специалиста для точной сметы работ и комплектующих.'),
          ]
            .filter(Boolean)
            .join('\n');
          track({ name: 'cta_click', placement: 'section', scenario: includePanels ? 'solar' : 'backup' });
          trackEvent('calculator_used', { tariff_type: calcTariffType, monthly_kwh: safeMonthlyKwh, total_uah: totalCostUah, submitted: true });
          setCalcModalOpen(false);
          onOpenLeadModal(
            `Розрахунок (${[includeInverter && 'Інвертор', includeBattery && 'АКБ', includePanels && 'СЕС'].filter(Boolean).join('+')}) — ~${totalCostUah.toLocaleString('uk-UA')} ₴`,
            Math.round(totalCostUah / resolvedUsdRate),
            'section',
            summaryNote,
          );
        };

        const renderComponentBlocks = (inModal: boolean) => (
          <>
            <div
              id={inModal ? 'calc-modal-component-toggles' : 'calc-component-toggles'}
              role="group"
              aria-label={tr('Компоненти системи для розрахунку', 'Компоненты системы для расчёта')}
              className="grid grid-cols-1 md:grid-cols-3 gap-2.5"
            >
              {[
                {
                  key: 'inverter' as const,
                  id: inModal ? 'calc-modal-block-inverter' : 'calc-block-inverter',
                  active: includeInverter,
                  title: tr('1. Інвертор', '1. Инвертор'),
                  subtitle: includeInverter
                    ? `${recommendedInverterKw} кВт · ${unified.phases}Ф`
                    : tr('Вимкнено', 'Выключен'),
                  costUah: unified.inverterCostUah,
                  matchedModel: includeInverter && unified.matchedInverter
                    ? (isRussian ? unified.matchedInverter.titleRu ?? localizeCatalogText(unified.matchedInverter.title) : unified.matchedInverter.title)
                    : '',
                  imageSrc:
                    unified.matchedInverter?.img ||
                    '/assets/products/dyness-d5-0k-ls-5kw-48v-hybrid-inverter.png.webp',
                  imageAlt: tr('Гібридний інвертор', 'Гибридный инвертор'),
                  placeholderTone: 'inverters' as const,
                  Icon: Cpu,
                },
                {
                  key: 'battery' as const,
                  id: inModal ? 'calc-modal-block-battery' : 'calc-block-battery',
                  active: includeBattery,
                  title: tr('2. АКБ LiFePO4', '2. АКБ LiFePO4'),
                  subtitle: includeBattery
                    ? `${recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')} · ${safeOutageHours} ${tr('год', 'ч')}`
                    : tr('Вимкнено', 'Выключен'),
                  costUah: unified.batteryCostUah,
                  matchedModel: includeBattery && unified.matchedBattery
                    ? (isRussian ? unified.matchedBattery.titleRu ?? localizeCatalogText(unified.matchedBattery.title) : unified.matchedBattery.title)
                    : '',
                  imageSrc:
                    unified.matchedBattery?.img ||
                    '/assets/products/felicity-fla48200-eu-10kwh-48v-lifepo4.png.webp',
                  imageAlt: tr('Акумуляторна батарея LiFePO4', 'Аккумуляторная батарея LiFePO4'),
                  placeholderTone: 'batteries' as const,
                  Icon: BatteryCharging,
                },
                {
                  key: 'panels' as const,
                  id: inModal ? 'calc-modal-block-panels' : 'calc-block-panels',
                  active: includePanels,
                  title: tr('3. Сонячні батареї', '3. Солнечные батареи'),
                  subtitle: includePanels
                    ? `${recommendedPanelsKw} кВт · ~${panelsCount} ${tr('шт.', 'шт.')}`
                    : tr('Вимкнено', 'Выключены'),
                  costUah: unified.panelsCostUah,
                  matchedModel: includePanels && unified.matchedPanel
                    ? (isRussian ? unified.matchedPanel.titleRu ?? localizeCatalogText(unified.matchedPanel.title) : unified.matchedPanel.title)
                    : '',
                  imageSrc:
                    unified.matchedPanel?.img ||
                    '/assets/products/hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type.png.webp',
                  imageAlt: tr('Сонячні фотомодулі', 'Солнечные фотомодули'),
                  placeholderTone: 'panels' as const,
                  Icon: Sun,
                },
              ].map(({ key, id, active, title, subtitle, costUah, matchedModel, imageSrc, imageAlt, placeholderTone, Icon }) => (
                <button
                  key={id}
                  id={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleComponentBlock(key)}
                  className={`rounded-xl border-2 px-3 py-2 text-left transition-[border-color,background-color,opacity] cursor-pointer flex items-center gap-2.5 ${
                    active
                      ? 'border-[#0b66b2] bg-white shadow-xs'
                      : 'border-sky-200/70 bg-white/60 opacity-75 hover:opacity-100 hover:border-sky-300'
                  }`}
                >
                  <div className="w-11 h-11 rounded-lg border border-sky-200/80 bg-white p-0.5 shrink-0 overflow-hidden">
                    <SmartImage
                      src={imageSrc}
                      alt={imageAlt}
                      width={44}
                      height={44}
                      loading="lazy"
                      progressive
                      placeholderTone={placeholderTone}
                      wrapperClassName="w-full h-full"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-extrabold text-[#07213e] leading-tight">
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#0b66b2]' : 'text-slate-500'}`} />
                        <span>{title}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-extrabold ${
                          active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {active ? tr('Увімкн.', 'Вкл.') : tr('Вимкн.', 'Выкл.')}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-semibold text-[#1c3d5e]">{subtitle}</span>
                      <span className="font-mono font-extrabold text-[#0b66b2] tabular-nums">
                        {active ? `~${costUah.toLocaleString('uk-UA')} ₴` : '0 ₴'}
                      </span>
                    </div>
                    {active && matchedModel && (
                      <div className="mt-0.5 text-[10.5px] text-slate-500 truncate" title={matchedModel}>
                        {matchedModel}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {blockGuardNotice && (
              <div role="status" className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2">
                {tr('Для прорахунку має бути активований хоча б один блок (Інвертор, АКБ або Сонячні батареї).', 'Для расчёта должен быть активен хотя бы один блок (Инвертор, АКБ или Солнечные батареи).')}
              </div>
            )}
          </>
        );

        const backupScopeOptions = [
          {
            pct: 25,
            title: tr('Базове (25%)', 'Базовое (25%)'),
            desc: tr('Світло, Wi-Fi, котел, холодильник', 'Свет, Wi-Fi, котёл, холодильник'),
          },
          {
            pct: 65,
            title: tr('Комфорт (65%)', 'Комфорт (65%)'),
            desc: tr('+ ТВ, розетки, ПК, насос', '+ ТВ, розетки, ПК, насос'),
          },
          {
            pct: 100,
            title: tr('Весь дім (100%)', 'Весь дом (100%)'),
            desc: tr('+ бойлер, плита, кондиціонер', '+ бойлер, плита, кондиционер'),
          },
        ] as const;

        const renderCalculatorPanels = (inModal: boolean) => {
          const prefix = inModal ? 'calc-modal' : 'calc';
          const netAfterCompUah = Math.max(0, totalCostUah - creditPlan.stateCompensationAmountUah);
          const isCustomBrandSelected = Boolean(
            activeBrandOption && !activeBrandOption.isRecommended && selectedBrand === activeBrandOption.brandKey,
          );

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* Left Controls: 2 clear sliders + 1 object type toggle + plain-language backup presets */}
              <div className="lg:col-span-5 ec-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  {/* Object & financing mode switch */}
                  <div>
                    <div className="text-xs font-extrabold text-[#07213e] mb-1.5">
                      {tr('Тип обʼєкта та умови оплати', 'Тип объекта и условия оплаты')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-sky-100/80 p-1 border border-sky-200/70">
                      <button
                        type="button"
                        onClick={() => {
                          setCalcTariffType('home');
                          setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                        }}
                        className={`rounded-lg px-2.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                          calcTariffType === 'home'
                            ? 'bg-[#0b66b2] text-white shadow-xs'
                            : 'text-[#1c3d5e] hover:bg-white/70'
                        }`}
                      >
                        {tr('Дім 220 В · 0%', 'Дом 220 В · 0%')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCalcTariffType('business');
                          setTariffUah(DEFAULT_BUSINESS_TARIFF_UAH);
                          if (creditTermMonths > 60) {
                            setCreditTermMonths(60);
                          }
                        }}
                        className={`rounded-lg px-2.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                          calcTariffType === 'business'
                            ? 'bg-[#0b66b2] text-white shadow-xs'
                            : 'text-[#1c3d5e] hover:bg-white/70'
                        }`}
                      >
                        {tr('Бізнес 380 В · 5–7–9%', 'Бизнес 380 В · 5–7–9%')}
                      </button>
                    </div>
                  </div>

                  <SliderNumberField
                    id={`${prefix}-monthly-kwh`}
                    label={tr('Скільки світла витрачаєте на місяць', 'Сколько света тратите в месяц')}
                    unit={tr('кВт·год', 'кВт·ч')}
                    min={50}
                    max={50000}
                    sliderMin={100}
                    sliderMax={calcTariffType === 'business' ? 20000 : 6000}
                    step={50}
                    value={safeMonthlyKwh}
                    onChange={(nextVal) => setMonthlyKwh(nextVal)}
                    minLabel="100"
                    midLabel={calcTariffType === 'business' ? '10 000' : '3 000'}
                    maxLabel={calcTariffType === 'business' ? '20 000' : '6 000'}
                  />

                  {(includeBattery || includeInverter) && (
                    <>
                      <div className="pt-3 border-t border-sky-200/70">
                        <SliderNumberField
                          id={`${prefix}-outage-hours`}
                          label={tr('Скільки годин потрібно тримати без світла', 'Сколько часов нужно держать без света')}
                          unit={tr('год', 'ч')}
                          min={1}
                          max={48}
                          sliderMin={1}
                          sliderMax={36}
                          step={1}
                          value={safeOutageHours}
                          onChange={(nextVal) => setOutageHours(nextVal)}
                          minLabel={`1 ${tr('год', 'ч')}`}
                          midLabel={`12 ${tr('год', 'ч')}`}
                          maxLabel={`36 ${tr('год', 'ч')}`}
                        />
                      </div>

                      <div className="pt-3 border-t border-sky-200/70 space-y-2">
                        <div>
                          <div className="text-xs sm:text-[13px] font-extrabold text-[#07213e]">
                            {tr('Що має працювати при відключенні?', 'Что должно работать при отключении?')}
                          </div>
                          <p className="text-[11px] text-[#1c3d5e] leading-snug mt-0.5">
                            {tr(
                              'Оберіть потрібні прилади — так система не буде занадто дорогою з зайвим запасом.',
                              'Выберите нужные приборы — так система не будет лишне дорогой с избыточным запасом.',
                            )}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          {backupScopeOptions.map((opt) => {
                            const selected = Math.abs(unified.safeCriticalSharePct - opt.pct) <= 10;
                            return (
                              <button
                                key={opt.pct}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setCriticalSharePct(opt.pct)}
                                className={`rounded-xl border p-2 text-left transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-[#0b66b2] bg-[#e6f2fc] text-[#07213e] shadow-2xs ring-1 ring-[#0b66b2]/30'
                                    : 'border-sky-200/80 bg-white/80 text-[#1c3d5e] hover:border-sky-300'
                                }`}
                              >
                                <div className="text-[11.5px] font-extrabold leading-tight text-[#07213e]">
                                  {opt.title}
                                </div>
                                <div className="text-[10.5px] leading-snug mt-0.5 text-[#1c3d5e]">
                                  {opt.desc}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="pt-2.5 border-t border-sky-200/75 text-[11px] text-[#1c3d5e] font-medium leading-snug">
                  {tr(
                    'Усі суми у гривнях (₴) є орієнтовними — лише за основне обладнання. Приховані позиції виключено з підбору.',
                    'Все суммы в гривнах (₴) ориентировочные — только за основное оборудование. Скрытые позиции исключены из подбора.',
                  )}
                </div>
              </div>

              {/* Right Payment & System Summary Card */}
              <div
                onClick={
                  !inModal
                    ? (e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest('button, input, a, select, label')) return;
                        setCalcModalOpen(true);
                      }
                    : undefined
                }
                title={!inModal ? tr('Натисніть, щоб відкрити розрахунок у розгорнутому вікні', 'Нажмите, чтобы открыть расчёт в развёрнутом окне') : undefined}
                className={`lg:col-span-7 ec-glass-sapphire text-white rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  !inModal ? 'cursor-pointer hover:ring-2 hover:ring-sky-300/60 transition-[box-shadow]' : ''
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#fbbf24] uppercase tracking-wider">
                      {[
                        includeInverter && tr('Інвертор', 'Инвертор'),
                        includeBattery && tr('АКБ', 'АКБ'),
                        includePanels && tr('Сонячні батареї', 'Солнечные батареи'),
                      ]
                        .filter(Boolean)
                        .join(' + ')}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <div className="text-right">
                        <span className="text-[11px] text-sky-200 mr-1.5">{tr('Орієнт. вартість обладнання:', 'Ориент. стоимость оборудования:')}</span>
                        <span
                          id={inModal ? 'calc-modal-total-uah' : 'calc-total-uah'}
                          className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums"
                        >
                          ~{totalCostUah.toLocaleString('uk-UA')} ₴
                        </span>
                      </div>
                      {!inModal && (
                        <button
                          type="button"
                          onClick={() => setCalcModalOpen(true)}
                          aria-label={tr('Відкрити калькулятор у розгорнутому вікні', 'Открыть калькулятор в развёрнутом окне')}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200/35 bg-white/12 hover:bg-white/22 px-2.5 py-1 text-[11px] font-bold text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{tr('У вікні', 'В окне')}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Crystal-Clear Monthly Payment Spotlight */}
                  {calcTariffType === 'home' && creditPlan.eligible ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="rounded-xl bg-amber-400/18 border border-amber-300/45 p-3">
                          <div className="text-[11px] font-bold text-amber-200">
                            {tr(`1-й рік · 0% (${creditTermMonths} міс.)`, `1-й год · 0% (${creditTermMonths} мес.)`)}
                          </div>
                          <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#fbbf24] tabular-nums mt-0.5">
                            {formatPlainUah(creditPlan.year1MonthlyUah)}
                            <span className="text-xs font-bold text-amber-100">/{tr('міс', 'мес')}</span>
                          </div>
                          <div className="text-[11px] text-sky-100/90 mt-0.5">
                            {tr('Без переплати по відсотках', 'Без переплаты по процентам')}
                          </div>
                        </div>

                        <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3">
                          <div className="text-[11px] font-semibold text-sky-200">
                            {tr('2-й рік · ставка 5%', '2-й год · ставка 5%')}
                          </div>
                          <div className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums mt-0.5">
                            {creditPlan.year2MonthlyUah > 0 ? (
                              <>
                                {formatPlainUah(creditPlan.year2MonthlyUah)}
                                <span className="text-xs font-semibold text-sky-200">/{tr('міс', 'мес')}</span>
                              </>
                            ) : (
                              tr('Сплачено', 'Выплачено')
                            )}
                          </div>
                          <div className="text-[11px] text-sky-200/85 mt-0.5">
                            {tr('На залишок боргу', 'На остаток долга')}
                          </div>
                        </div>

                        <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3">
                          <div className="text-[11px] font-semibold text-sky-200">
                            {tr('3-й рік · ставка 7%', '3-й год · ставка 7%')}
                          </div>
                          <div className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums mt-0.5">
                            {creditPlan.year3MonthlyUah > 0 ? (
                              <>
                                {formatPlainUah(creditPlan.year3MonthlyUah)}
                                <span className="text-xs font-semibold text-sky-200">/{tr('міс', 'мес')}</span>
                              </>
                            ) : (
                              tr('Сплачено', 'Выплачено')
                            )}
                          </div>
                          <div className="text-[11px] text-sky-200/85 mt-0.5">
                            {tr('Достроково без комісій', 'Досрочно без комиссий')}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3.5 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <SliderNumberField
                            id={`${prefix}-credit-term`}
                            label={tr('Строк розстрочки 0%', 'Срок рассрочки 0%')}
                            unit={tr('міс', 'мес')}
                            min={12}
                            max={120}
                            step={6}
                            value={creditTermMonths}
                            onChange={(nextVal) => setCreditTermMonths(nextVal)}
                            variant="dark"
                            minLabel={`12 ${tr('міс', 'мес')}`}
                            maxLabel={`120 ${tr('міс', 'мес')}`}
                          />
                          <SliderNumberField
                            id={`${prefix}-state-comp`}
                            label={tr('Держпідтримка (знижка держави)', 'Господдержка (скидка государства)')}
                            unit="%"
                            min={0}
                            max={50}
                            step={5}
                            value={stateCompensationPct}
                            onChange={(nextVal) => setStateCompensationPct(nextVal)}
                            variant="dark"
                            minLabel="0%"
                            maxLabel="50%"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] font-mono text-sky-100 pt-2 border-t border-white/15">
                          <span>
                            {tr('До сплати з урахуванням підтримки:', 'К оплате с учётом поддержки:')}{' '}
                            <strong className="text-emerald-300">{formatPlainUah(netAfterCompUah)}</strong>
                          </span>
                          {creditPlan.stateCompensationAmountUah > 0 && (
                            <span>
                              {tr('Держава гасить:', 'Государство гасит:')}{' '}
                              <strong className="text-[#fbbf24]">−{formatPlainUah(creditPlan.stateCompensationAmountUah)}</strong>
                            </span>
                          )}
                          <span>
                            {tr('Разова комісія 1.5%:', 'Разовая комиссия 1.5%:')}{' '}
                            <strong className="text-white">{formatPlainUah(creditPlan.oneTimeCommissionUah)}</strong>
                          </span>
                          {creditPlan.overMaxLimit && (
                            <span className="text-[#fbbf24]">
                              {tr('Аванс понад ліміт 480 тис. ₴:', 'Аванс свыше лимита 480 тыс. ₴:')}{' '}
                              <strong>{formatPlainUah(creditPlan.overLimitDownPaymentUah)}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </>
                  ) : calcTariffType === 'business' && businessPlan.eligible ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="rounded-xl bg-amber-400/18 border border-amber-300/45 p-3">
                          <div className="text-[11px] font-bold text-amber-200">
                            {tr(`Платіж по 5–7–9% (${businessPlan.termMonths} міс.)`, `Платёж по 5–7–9% (${businessPlan.termMonths} мес.)`)}
                          </div>
                          <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#fbbf24] tabular-nums mt-0.5">
                            ~{formatPlainUah(businessPlan.monthlyPaymentUah)}
                            <span className="text-xs font-bold text-amber-100">/{tr('міс', 'мес')}</span>
                          </div>
                          <div className="text-[11px] text-sky-100/90 mt-0.5">
                            {tr('Перший внесок: 0 ₴', 'Первый взнос: 0 ₴')}
                          </div>
                        </div>

                        <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3">
                          <div className="text-[11px] font-semibold text-sky-200">{tr('Тіло кредиту', 'Тело кредита')}</div>
                          <div className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums mt-0.5">
                            {formatPlainUah(businessPlan.creditPrincipalUah)}
                          </div>
                          <div className="text-[11px] text-sky-200/85 mt-0.5">{tr('Без ліміту 480 тис.', 'Без лимита 480 тыс.')}</div>
                        </div>

                        <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3">
                          <div className="text-[11px] font-semibold text-sky-200">{tr('Ставка для бізнесу', 'Ставка для бизнеса')}</div>
                          <div className="font-mono text-lg sm:text-xl font-extrabold text-emerald-300 tabular-nums mt-0.5">
                            ~7% {tr('річних', 'годовых')}
                          </div>
                          <div className="text-[11px] text-sky-200/85 mt-0.5">{tr('До 60 місяців', 'До 60 месяцев')}</div>
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3.5 space-y-2.5">
                        <SliderNumberField
                          id={`${prefix}-business-term`}
                          label={tr('Строк фінансування бізнесу', 'Срок финансирования бизнеса')}
                          unit={tr('міс', 'мес')}
                          min={12}
                          max={60}
                          step={6}
                          value={Math.min(60, creditTermMonths)}
                          onChange={(nextVal) => setCreditTermMonths(nextVal)}
                          variant="dark"
                          minLabel={`12 ${tr('міс', 'мес')}`}
                          maxLabel={`60 ${tr('міс', 'мес')}`}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl bg-white/10 border border-sky-200/25 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>{tr('Для суми від 10 000 ₴ діє державна розстрочка 0% до 120 місяців.', 'Для суммы от 10 000 ₴ действует государственная рассрочка 0% до 120 месяцев.')}</span>
                      <strong className="font-mono text-base text-[#fbbf24]">~{totalCostUah.toLocaleString('uk-UA')} ₴</strong>
                    </div>
                  )}

                  {/* Brand Switcher Mini-Banners (directly between installment sliders and live matched equipment) */}
                  {brandOptions.length > 0 && (
                    <div
                      id={inModal ? 'calc-modal-brand-switcher' : 'calc-brand-switcher'}
                      className="rounded-xl bg-[#04182e]/45 border border-sky-200/20 p-2.5 sm:p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-200">
                            {brandOptions.length > 1
                              ? tr('Порівняти за брендами', 'Сравнить по брендам')
                              : tr('Бренд системи', 'Бренд системы')}
                          </span>
                          <span className="rounded bg-white/12 border border-sky-200/20 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            {brandOptions.length}{' '}
                            {brandOptions.length === 1
                              ? tr('варіант', 'вариант')
                              : brandOptions.length < 5
                                ? tr('варіанти', 'варианта')
                                : tr('варіантів', 'вариантов')}
                          </span>
                        </div>
                        {isCustomBrandSelected && (
                          <button
                            type="button"
                            onClick={() => setSelectedBrand(null)}
                            className="text-[10.5px] font-bold text-[#fbbf24] hover:underline cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fbbf24] rounded"
                          >
                            {tr('Скинути на оптимальний', 'Сбросить на оптимальный')}
                          </button>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label={tr('Доступні сумісні бренди', 'Доступные совместимые бренды')}
                        className="flex gap-2 overflow-x-auto pb-1 snap-x snap-mandatory sm:grid sm:grid-cols-2 xl:grid-cols-4 sm:overflow-visible sm:pb-0"
                      >
                        {brandOptions.map((opt) => {
                          const isSelected = activeBrandOption?.brandKey === opt.brandKey;
                          const logoMeta = CALC_BRAND_LOGOS[opt.brandKey];
                          const optMonthly =
                            calcTariffType === 'business'
                              ? calculateBusiness579Financing({
                                  priceUah: opt.totalCostUah,
                                  termMonths: Math.min(60, Math.max(12, creditTermMonths)),
                                  annualRatePct: 7,
                                })
                              : calculateOschadbankInstallment({
                                  priceUah: opt.totalCostUah,
                                  termMonths: creditTermMonths,
                                  stateCompensationPct,
                                });
                          const monthlyUah =
                            'year1MonthlyUah' in optMonthly
                              ? optMonthly.eligible
                                ? optMonthly.year1MonthlyUah
                                : 0
                              : optMonthly.eligible
                                ? optMonthly.monthlyPaymentUah
                                : 0;
                          const specParts = [
                            includeInverter && opt.inverterKw > 0 ? `${opt.inverterKw} кВт` : '',
                            includeBattery && opt.batteryKwh > 0
                              ? `${opt.batteryKwh} ${tr('кВт·год', 'кВт·ч')}`
                              : '',
                            !includeInverter && !includeBattery && includePanels && opt.panelsKw > 0
                              ? `${opt.panelsKw} кВт`
                              : '',
                          ].filter(Boolean);

                          return (
                            <button
                              key={opt.brandKey}
                              id={`${prefix}-brand-${opt.brandKey}`}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                setSelectedBrand(opt.brandKey);
                                trackEvent('calculator_used', {
                                  brand: opt.brandKey,
                                  action: 'brand_switch',
                                  tariff_type: calcTariffType,
                                  total_uah: opt.totalCostUah,
                                });
                              }}
                              className={`shrink-0 w-[148px] sm:w-auto snap-start rounded-lg border px-2 py-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fbbf24] ${
                                isSelected
                                  ? 'border-[#fbbf24] bg-amber-400/18 text-white shadow-sm ring-1 ring-[#fbbf24]/50'
                                  : 'border-sky-200/22 bg-white/8 hover:bg-white/15 hover:border-sky-200/45 text-white'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <div className="h-6 min-w-0 max-w-[82px] rounded bg-white px-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                                  {logoMeta ? (
                                    <img
                                      src={logoMeta.src}
                                      alt={opt.brandLabel}
                                      loading="lazy"
                                      decoding="async"
                                      className={logoMeta.imgClass ?? 'h-3.5 max-w-[68px] w-auto object-contain'}
                                    />
                                  ) : (
                                    <span className="text-[10px] font-black tracking-tight text-[#07213e] uppercase whitespace-nowrap">
                                      {opt.brandLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {opt.isRecommended && (
                                    <span
                                      className={`rounded px-1 py-0.5 text-[9px] font-extrabold leading-none whitespace-nowrap ${
                                        isSelected
                                          ? 'bg-[#fbbf24] text-[#07213e]'
                                          : 'bg-amber-300/25 text-amber-200 border border-amber-300/35'
                                      }`}
                                    >
                                      {tr('Топ', 'Топ')}
                                    </span>
                                  )}
                                  <span
                                    title={
                                      opt.inStockAll
                                        ? tr('Усе в наявності', 'Всё в наличии')
                                        : tr('Частина або все під замовлення', 'Часть или всё под заказ')
                                    }
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      opt.inStockAll ? 'bg-emerald-400' : 'bg-amber-400'
                                    }`}
                                  />
                                </div>
                              </div>

                              <div className="space-y-0.5">
                                <div className="flex items-baseline justify-between gap-1">
                                  <span
                                    className={`font-mono text-xs font-extrabold tabular-nums whitespace-nowrap ${
                                      isSelected ? 'text-[#fbbf24]' : 'text-white'
                                    }`}
                                  >
                                    ~{opt.totalCostUah.toLocaleString('uk-UA')} ₴
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 text-[9.5px] leading-tight">
                                  <span className="text-sky-200/90 font-medium whitespace-nowrap">
                                    {specParts.join(' · ')}
                                  </span>
                                  {monthlyUah > 0 && (
                                    <span
                                      className={`font-mono tabular-nums whitespace-nowrap shrink-0 font-bold ${
                                        isSelected ? 'text-amber-100' : 'text-sky-200'
                                      }`}
                                    >
                                      {formatPlainUah(monthlyUah)}/{tr('міс', 'мес')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Live Matched Equipment Preview (updates immediately with sliders) */}
                  <div
                    id={inModal ? 'calc-modal-live-equipment' : 'calc-live-equipment'}
                    className="rounded-xl bg-[#04182e]/55 border border-sky-200/20 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-200">
                        {tr('Пропоноване обладнання зараз', 'Предлагаемое оборудование сейчас')}
                      </span>
                      {!inModal && matchedCalculatorProducts.length > 0 && (
                        <a
                          href="#calc-matched-equipment"
                          onClick={(e) => {
                            e.preventDefault();
                            document.getElementById('calc-matched-equipment')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className="text-[11px] font-bold text-[#fbbf24] hover:underline"
                        >
                          {tr('Порівняти / додати в кошик ↓', 'Сравнить / добавить в корзину ↓')}
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2">
                      {[
                        includeInverter
                          ? {
                              key: 'inv',
                              role: tr('Інвертор', 'Инвертор'),
                              product: unified.matchedInverter,
                              fallbackTitle: `${tr('Гібридний інвертор', 'Гибридный инвертор')} ${recommendedInverterKw} кВт (${unified.phases}Ф)`,
                              fallbackImg: '/assets/products/dyness-d5-0k-ls-5kw-48v-hybrid-inverter.png.webp',
                              spec: `${recommendedInverterKw} кВт · ${unified.phases}Ф`,
                              costUah: unified.inverterCostUah,
                              tone: 'inverters' as const,
                            }
                          : null,
                        includeBattery
                          ? {
                              key: 'bat',
                              role: tr('АКБ LiFePO4', 'АКБ LiFePO4'),
                              product: unified.matchedBattery,
                              fallbackTitle: `${tr('Акумулятор LiFePO4', 'Аккумулятор LiFePO4')} ${recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')}`,
                              fallbackImg: '/assets/products/felicity-fla48200-eu-10kwh-48v-lifepo4.png.webp',
                              spec: `${unified.batteryModules > 1 ? `${unified.batteryModules} шт. · ` : ''}${recommendedBatteryKwh} ${tr('кВт·год', 'кВт·ч')} (${usableBatteryKwh} ${tr('корисн.', 'полезн.')})`,
                              costUah: unified.batteryCostUah,
                              tone: 'batteries' as const,
                            }
                          : null,
                        includePanels
                          ? {
                              key: 'pv',
                              role: tr('Сонячні панелі', 'Солнечные панели'),
                              product: unified.matchedPanel,
                              fallbackTitle: `${tr('Фотомодулі', 'Фотомодули')} ${unified.panelWatts} Вт`,
                              fallbackImg: '/assets/products/hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type.png.webp',
                              spec: `${panelsCount} × ${unified.panelWatts} Вт (${recommendedPanelsKw} кВт)`,
                              costUah: unified.panelsCostUah,
                              tone: 'panels' as const,
                            }
                          : null,
                      ]
                        .filter((x): x is NonNullable<typeof x> => x !== null)
                        .map((item) => {
                          const title = item.product
                            ? (isRussian ? item.product.titleRu ?? localizeCatalogText(item.product.title) : item.product.title)
                            : item.fallbackTitle;
                          const body = (
                            <>
                              <div className="w-11 h-11 rounded-lg bg-white p-0.5 shrink-0 overflow-hidden">
                                <SmartImage
                                  src={item.product?.img || item.fallbackImg}
                                  alt={title}
                                  width={44}
                                  height={44}
                                  loading="lazy"
                                  progressive
                                  placeholderTone={item.tone}
                                  wrapperClassName="w-full h-full"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-sky-200/90">
                                    {item.role}
                                  </span>
                                  {item.product && (
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                                        item.product.inStock
                                          ? 'bg-emerald-500/20 text-emerald-200'
                                          : 'bg-amber-500/20 text-amber-200'
                                      }`}
                                    >
                                      {item.product.inStock ? tr('В наявності', 'В наличии') : tr('Під замовлення', 'Под заказ')}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-bold text-white leading-snug truncate" title={title}>
                                  {title}
                                </div>
                                <div className="text-[10.5px] text-sky-200/85 font-mono tabular-nums">
                                  {item.spec}
                                </div>
                              </div>
                              <div className="text-right shrink-0 pl-2">
                                <div className="font-mono text-xs sm:text-sm font-extrabold text-[#fbbf24] tabular-nums whitespace-nowrap">
                                  ~{item.costUah.toLocaleString('uk-UA')} ₴
                                </div>
                                {item.product && (
                                  <div className="text-[10px] text-sky-200/75 whitespace-nowrap">
                                    {tr('Детальніше →', 'Подробнее →')}
                                  </div>
                                )}
                              </div>
                            </>
                          );

                          return item.product ? (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => {
                                setCalcModalOpen(false);
                                onSelectProduct(item.product!);
                              }}
                              className="w-full text-left flex items-center gap-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-sky-200/15 hover:border-sky-200/35 px-2.5 py-2 transition-colors cursor-pointer"
                            >
                              {body}
                            </button>
                          ) : (
                            <div
                              key={item.key}
                              className="flex items-center gap-2.5 rounded-lg bg-white/6 border border-sky-200/15 px-2.5 py-2"
                            >
                              {body}
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  {/* Honest Approximate Calculation & Credit Coverage Disclaimer */}
                  <div
                    role="note"
                    className="rounded-xl bg-amber-400/14 border border-amber-300/40 px-3.5 py-2.5 flex items-start gap-2.5 text-[11.5px] text-amber-50 leading-snug"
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
                          'У вартість не включено монтажні роботи та комплектуючі (захисна автоматика, кабелі, кріплення, щиток тощо) — точний кошторис визначається лише після виїзду спеціаліста на об’єкт. Роботи та додаткове обладнання також можна включити в кредит/розстрочку, якщо загальна сума не перевищує ліміт кредиту (480 000 ₴ за Ощадбанк 0%).',
                          'В стоимость не включены монтажные работы и комплектующие (защитная автоматика, кабели, крепления, щиток и т. д.) — точная смета определяется только после выезда специалиста на объект. Работы и дополнительное оборудование также можно включить в кредит/рассрочку, если общая сумма не превышает лимит кредита (480 000 ₴ по Ощадбанк 0%).',
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-sky-200/15">
                  <span className="text-[11.5px] text-sky-100/90">
                    {tr(
                      'Виїзд інженера, точний кошторис та рахунок для банку — за 1 день.',
                      'Выезд инженера, точная смета и счёт для банка — за 1 день.',
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      id={inModal ? 'open-3d-modal-calc-modal-btn' : 'open-3d-panel-btn'}
                      type="button"
                      onClick={() => {
                        setCalcModalOpen(false);
                        setShow3DModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-sky-300/45 bg-sky-400/18 hover:bg-sky-400/30 text-[#eef8ff] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Box className="w-3.5 h-3.5" />
                      {tr('3D-модель та схема', '3D-модель и схема')}
                    </button>
                    {!inModal && (
                      <button
                        type="button"
                        onClick={() => setCalcModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-sky-200/35 bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        {tr('У вікні', 'В окне')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenLeadFromCalculator}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {tr('Замовити виїзд і точний кошторис', 'Заказать выезд и точную смету')}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        };

        return (
          <>
            <section id="payback-calculator" className="relative overflow-hidden isolate ec-section ec-cv-auto border-b border-sky-200/45">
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
                  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                    <div className="max-w-2xl">
                      <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1.5">
                        <Calculator className="w-3.5 h-3.5" />
                        <span>{tr('Єдиний інженерний калькулятор · Ціни в ₴', 'Единый инженерный калькулятор · Цены в ₴')}</span>
                      </div>
                      <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-1.5">
                        {tr('Конфігуратор системи, вартості та розстрочки 0%', 'Конфигуратор системы, стоимости и рассрочки 0%')}
                      </h2>
                      <p className="text-sm text-[#1c3d5e] font-medium leading-relaxed">
                        {tr(
                          'Увімкніть потрібні компоненти, налаштуйте параметри повзунками чи вручну — або відкрийте калькулятор у розгорнутому інтерактивному вікні.',
                          'Включите нужные компоненты, настройте параметры ползунками или вручную — или откройте калькулятор в развёрнутом интерактивном окне.',
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
                      <button
                        id="open-3d-modal-btn"
                        type="button"
                        onClick={() => setShow3DModal(true)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-xs sm:text-sm font-extrabold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Box className="w-4 h-4 shrink-0" />
                        <span>{tr('3D-модель та схема', '3D-модель и схема')}</span>
                      </button>
                      <button
                        id="open-calculator-modal-btn"
                        type="button"
                        onClick={() => setCalcModalOpen(true)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs sm:text-sm font-extrabold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Maximize2 className="w-4 h-4 shrink-0" />
                        <span>{tr('Відкрити калькулятор у вікні', 'Открыть калькулятор в окне')}</span>
                      </button>
                    </div>
                  </div>

                  {renderComponentBlocks(false)}
                </div>

                <div className="mb-6">
                  {renderCalculatorPanels(false)}
                </div>

                {matchedCalculatorProducts.length > 0 && (
                  <div id="calc-matched-equipment" className="scroll-mt-24">
                    <div className="ec-glass-plate rounded-2xl px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold text-[#07213e]">
                        {activeBrandOption
                          ? tr(
                              `Підібране обладнання та комплекти (${activeBrandOption.brandLabel})`,
                              `Подобранное оборудование и комплекты (${activeBrandOption.brandLabel})`,
                            )
                          : tr(
                              'Підібране обладнання та комплекти під обрані компоненти',
                              'Подобранное оборудование и комплекты под выбранные компоненты',
                            )}
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateShop(
                            includeInverter && includeBattery
                              ? 'kits'
                              : includeInverter
                                ? 'inverters'
                                : includeBattery
                                  ? 'batteries'
                                  : 'panels',
                          )
                        }
                        className="text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
                      >
                        {tr('Переглянути весь каталог →', 'Посмотреть весь каталог →')}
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
                                `${tr('Споживання', 'Потребление')}: ${safeMonthlyKwh} ${tr('кВт·год/міс', 'кВт·ч/мес')}`,
                              )
                            }
                          />
                        ))}
                      </div>
                    </PerformanceProfiler>
                  </div>
                )}
              </div>
            </section>

            {/* Expanded Interactive Calculator Modal */}
            {calcModalOpen &&
              (() => {
                const modalNode = (
                  <div
                    id="unified-calculator-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="unified-calculator-modal-title"
                    onClick={() => setCalcModalOpen(false)}
                    className="fixed inset-0 z-[120] bg-[#06182c]/80 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5"
                  >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="ec-modal-surface w-full max-w-6xl max-h-[calc(100dvh-1.25rem)] overflow-y-auto rounded-3xl border shadow-[0_28px_80px_rgba(4,18,36,0.55)] text-[#07213e] ec-modal-panel-in"
                >
                  <div className="ec-modal-header sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0b66b2]">
                          <Calculator className="w-3.5 h-3.5" />
                          {tr('Інтерактивний калькулятор Energo Comfort · ₴', 'Интерактивный калькулятор Energo Comfort · ₴')}
                        </span>
                        <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#0b66b2] tabular-nums">
                          ~{totalCostUah.toLocaleString('uk-UA')} ₴
                        </span>
                      </div>
                      <h2
                        id="unified-calculator-modal-title"
                        className="text-base sm:text-lg font-extrabold text-[#07213e] leading-snug break-words"
                      >
                        {tr('Конфігуратор системи, вартості та розстрочки 0%', 'Конфигуратор системы, стоимости и рассрочки 0%')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCalcModalOpen(false)}
                      aria-label={tr('Закрити вікно калькулятора', 'Закрыть окно калькулятора')}
                      className="w-9 h-9 rounded-xl border border-sky-200/80 bg-white/85 flex items-center justify-center text-[#07213e] hover:bg-white cursor-pointer shrink-0 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-3.5 sm:p-5 space-y-3.5">
                    <div className="rounded-2xl bg-white/65 border border-sky-200/80 p-3 space-y-2">
                      {renderComponentBlocks(true)}
                    </div>

                    {renderCalculatorPanels(true)}

                    {matchedCalculatorProducts.length > 0 && (
                      <div className="space-y-3 pt-2 border-t border-sky-200/80">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-[#07213e]">
                            {activeBrandOption
                              ? tr(
                                  `Підібране обладнання (${activeBrandOption.brandLabel})`,
                                  `Подобранное оборудование (${activeBrandOption.brandLabel})`,
                                )
                              : tr('Підібране обладнання під ваш розрахунок', 'Подобранное оборудование под ваш расчёт')}
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              setCalcModalOpen(false);
                              onNavigateShop(
                                includeInverter && includeBattery
                                  ? 'kits'
                                  : includeInverter
                                    ? 'inverters'
                                    : includeBattery
                                      ? 'batteries'
                                      : 'panels',
                              );
                            }}
                            className="text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
                          >
                            {tr('Відкрити у каталозі →', 'Открыть в каталоге →')}
                          </button>
                        </div>
                        <div
                          className={
                            matchedCalculatorProducts.length === 1
                              ? 'grid grid-cols-1 max-w-sm gap-3'
                              : matchedCalculatorProducts.length === 2
                                ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                                : matchedCalculatorProducts.length === 3
                                  ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
                                  : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3'
                          }
                        >
                          {matchedCalculatorProducts.map((prod) => {
                            const prodTitle = isRussian ? prod.titleRu ?? prod.title : prod.title;
                            const useCover = prod.isKit && prod.id !== 'vysokovoltna-sistema-solax-x3-ies-p15b15';
                            const prodInstallment = getProductMonthlyAnchor(prod.price, resolvedUsdRate);
                            return (
                              <button
                                key={`calc-modal-prod-${prod.id}`}
                                type="button"
                                onClick={() => {
                                  setCalcModalOpen(false);
                                  onSelectProduct(prod);
                                }}
                                className="group rounded-2xl border border-sky-200/90 bg-white hover:border-[#0b66b2] hover:shadow-md transition-[border-color,box-shadow] cursor-pointer overflow-hidden flex flex-col text-left min-w-0"
                              >
                                <div className="relative h-28 w-full bg-slate-50/90 border-b border-sky-100/80 overflow-hidden shrink-0">
                                  <SmartImage
                                    src={prod.img}
                                    alt={prodTitle}
                                    width={240}
                                    height={112}
                                    progressive
                                    placeholderTone={prod.cat}
                                    wrapperClassName="w-full h-full"
                                    className={`w-full h-full transition-transform duration-200 group-hover:scale-[1.03] ${
                                      useCover ? 'object-cover' : 'object-contain p-2'
                                    }`}
                                  />
                                  {prod.brand && (
                                    <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-white/95 border border-sky-100 text-[10px] font-extrabold text-[#0b66b2] shadow-2xs">
                                      {prod.brand}
                                    </span>
                                  )}
                                  <span
                                    className={`absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded-md text-[10px] font-bold border shadow-2xs ${
                                      prod.inStock
                                        ? 'bg-emerald-50/95 text-emerald-800 border-emerald-200'
                                        : 'bg-amber-50/95 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {prod.inStock ? tr('В наявності', 'В наличии') : tr('Під замовлення', 'Под заказ')}
                                  </span>
                                </div>
                                <div className="p-3 flex-1 flex flex-col justify-between gap-2 min-w-0 w-full">
                                  <div className="text-[12.5px] font-bold text-[#07213e] leading-snug line-clamp-2 break-words group-hover:text-[#0b66b2] transition-colors">
                                    {prodTitle}
                                  </div>
                                  <div className="pt-2 border-t border-sky-100/80 flex items-end justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="font-mono text-[13px] font-extrabold text-[#0b66b2] tabular-nums leading-tight">
                                        {prod.price > 0
                                          ? `${Math.round(prod.price * resolvedUsdRate).toLocaleString('uk-UA')} ₴`
                                          : tr('За запитом', 'По запросу')}
                                      </div>
                                      {prodInstallment.eligibleForInstallment && prodInstallment.monthlyUah !== null && (
                                        <div className="text-[10.5px] font-semibold text-emerald-700 tabular-nums mt-0.5">
                                          0% · {tr('від', 'от')} {prodInstallment.monthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                                        </div>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-extrabold text-[#0b66b2] shrink-0 whitespace-nowrap">
                                      {tr('Деталі', 'Детали')} →
                                    </span>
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
                  </div>
                );
                return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
              })()}

            {show3DModal && (
              <Suspense fallback={null}>
                <System3DVisualizerModal
                  open={show3DModal}
                  products={visibleProducts}
                  usdUahRate={resolvedUsdRate}
                  config={homeSystem3DConfig}
                  onClose={() => setShow3DModal(false)}
                  onRequestQuote={(summary) => {
                    setShow3DModal(false);
                    onOpenLeadModal(
                      `3D-конфігурація (${[includeInverter && 'Інвертор', includeBattery && 'АКБ', includePanels && 'СЕС'].filter(Boolean).join('+')}) — ~${totalCostUah.toLocaleString('uk-UA')} ₴`,
                      Math.round(totalCostUah / resolvedUsdRate),
                      'section',
                      summary,
                    );
                  }}
                />
              </Suspense>
            )}
          </>
        );
      })()}

      {/* Featured Solutions & Hardware Showcase */}
      <section id="home-kits" className="relative overflow-hidden isolate ec-section ec-cv-auto">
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
      <section className="relative overflow-hidden isolate ec-section ec-cv-auto border-y border-sky-200/45">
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
                src="/assets/energocomfort/kit_battery_30kwh_real.jpg.webp"
                alt={tr("Дисплей інвертора Deye на реальному об'єкті Energo Comfort", 'Дисплей инвертора Deye на реальном объекте Energo Comfort')}
                width={960}
                height={1280}
                sizes="(max-width: 1024px) 95vw, 480px"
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
            <div className="space-y-2 mb-6 text-sm text-[#07213e] font-medium">
              {[
                {
                  title: tr('Аналіз споживання та виділення критичної групи навантаження в електрощиті.', 'Анализируем потребление и выделяем критические нагрузки в электрощите.'),
                  detail: tr('Перевіряємо ввідний щит (220/380 В), розподіляємо лінії на резервовані (котел, насос, холодильник, роутер, світло) та некритичні, встановлюємо АВР та захисну автоматику.', 'Проверяем вводной щит (220/380 В), разделяем линии на резервируемые (котёл, насос, холодильник, роутер, свет) и некритичные, устанавливаем АВР и защитную автоматику.'),
                },
                {
                  title: tr('Розрахунок пускових струмів насосів, компресорів і холодильного обладнання.', 'Рассчитываем пусковые токи насосов, компрессоров и холодильного оборудования.'),
                  detail: tr('Враховуємо коефіцієнти пуску (до 3×–5× від номіналу) для свердловинних насосів, кондиціонерів і компресорів, щоб інвертор не йшов у захист при старті.', 'Учитываем пусковые коэффициенты (до 3×–5× от номинала) для скважинных насосов, кондиционеров и компрессоров, чтобы инвертор не уходил в защиту при старте.'),
                },
                {
                  title: tr('Підбір сумісних інверторів (Deye, SolaX, Solis) і LiFePO4 АКБ без ризику помилки.', 'Подбираем совместимые инверторы (Deye, SolaX, Solis) и аккумуляторы LiFePO4.'),
                  detail: tr('Узгоджуємо напругу шини (48 В або HV), протокол зв’язку BMS, струми заряду/розряду та перетин кабелю під реальну потужність об’єкта.', 'Согласовываем напряжение шины (48 В или HV), протокол связи BMS, токи заряда/разряда и сечение кабеля под реальную мощность объекта.'),
                },
                {
                  title: tr('Власний монтажний підрозділ в Одесі та офіційне гарантійне обслуговування.', 'Своя монтажная команда в Одессе и официальное гарантийное обслуживание.'),
                  detail: tr('Монтаж під ключ за 2–5 днів без сторонніх підрядників, запуск моніторингу та повний гарантійний супровід в Одесі й області.', 'Монтаж под ключ за 2–5 дней без сторонних подрядчиков, запуск мониторинга и полное гарантийное сопровождение в Одессе и области.'),
                },
              ].map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Інженерний підхід · Енергоаудит', 'Инженерный подход · Энергоаудит'),
                      title: item.title,
                      summary: item.detail,
                      primaryAction: {
                        label: tr('Запросити інженера', 'Пригласить инженера'),
                        onClick: () => onOpenLeadModal(`Аудит: ${item.title}`),
                      },
                    })
                  }
                  className="w-full flex items-start justify-between gap-2.5 rounded-xl px-3 py-2 bg-white/55 hover:bg-white border border-sky-100/90 hover:border-[#0b66b2] text-left transition-colors cursor-pointer"
                >
                  <span className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>{item.title}</span>
                  </span>
                  <span className="text-[11px] font-bold text-[#0b66b2] shrink-0 mt-0.5">{tr('Деталі →', 'Детали →')}</span>
                </button>
              ))}
            </div>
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
      <section className="relative overflow-hidden isolate ec-section ec-cv-auto border-b border-sky-200/45">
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
            {visibleCases.map((c) => {
              const caseTitle = isRussian ? c.titleRu ?? c.title : c.title;
              return (
                <article
                  key={c.id}
                  className="relative ec-glass-card rounded-2xl overflow-hidden h-full min-w-0 flex flex-col hover:shadow-xl hover:-translate-y-0.5 transition-[transform,box-shadow] duration-150"
                >
                  <div className="relative h-48 bg-[#061c36]">
                    <SmartImage
                      src={c.img}
                      alt={caseTitle}
                      width={1280}
                      height={720}
                      sizes="(max-width: 768px) 95vw, 380px"
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-[#041830]/85 to-transparent text-[11px] font-bold text-white">
                      {isRussian ? c.tagRu ?? c.tag : c.tag}
                    </div>
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between gap-3 min-w-0">
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-[#061c36] mb-1.5 leading-snug break-words">
                        {caseTitle}
                      </h3>
                      <p className="text-xs sm:text-[13px] text-[#133659] font-medium leading-[1.55] break-words">
                        {isRussian ? c.taskRu ?? c.task : c.task}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-sky-200/75 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="font-mono text-[#061c36] leading-snug break-words">{isRussian ? c.specsRu ?? c.specs : c.specs}</span>
                      <button
                        type="button"
                        onClick={() => onSelectCase(c)}
                        className="text-[#0b66b2] shrink-0 whitespace-nowrap hover:underline after:absolute after:inset-0 cursor-pointer"
                      >
                        {tr('Деталі')} →<span className="sr-only">: {caseTitle}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Process & FAQ */}
      <section className="relative overflow-hidden isolate ec-section ec-cv-auto">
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
                expandedUk: 'Збираємо базові параметри об’єкта: 1 чи 3 фази, добове споживання, потрібний час автономії, перелік приладів та особливості даху або щитової.',
                expandedRu: 'Собираем базовые параметры объекта: 1 или 3 фазы, суточное потребление, нужное время автономии, список приборов и особенности крыши или щитовой.',
                Icon: PhoneCall,
              },
              {
                number: '02',
                title: 'Розрахунок і проєкт',
                desc: 'Підбираємо сумісне обладнання та готуємо зрозумілий кошторис.',
                detail: 'Погоджуємо конфігурацію',
                expandedUk: 'Розраховуємо потужність інвертора, ємність АКБ та сонячне поле. Перевіряємо сумісність BMS, кабелів, захисту AC/DC та готуємо прозорий кошторис у гривнях.',
                expandedRu: 'Рассчитываем мощность инвертора, ёмкость АКБ и солнечное поле. Проверяем совместимость BMS, кабелей, защиты AC/DC и готовим прозрачную смету в гривнах.',
                Icon: Calculator,
              },
              {
                number: '03',
                title: 'Поставка і монтаж',
                desc: 'Комплектуємо систему та встановлюємо її на об’єкті.',
                detail: 'Працюємо за погодженим планом',
                expandedUk: 'Привозимо обладнання зі складу в Одесі, монтуємо інвертор, АКБ, панелі та щитову автоматику за стандартами ПУЕ за 1–5 днів.',
                expandedRu: 'Привозим оборудование со склада в Одессе, монтируем инвертор, АКБ, панели и щитовую автоматику по стандартам ПУЭ за 1–5 дней.',
                Icon: Truck,
              },
              {
                number: '04',
                title: 'Запуск і сервіс',
                desc: 'Перевіряємо систему, налаштовуємо моніторинг і гарантійний супровід.',
                detail: 'Передаємо готову систему',
                expandedUk: 'Тестуємо перемикання живлення під навантаженням, підключаємо хмарний застосунок на телефон, передаємо акти та гарантійний талон.',
                expandedRu: 'Тестируем переключение питания под нагрузкой, подключаем облачное приложение на телефон, передаём акты и гарантийный талон.',
                Icon: Zap,
              },
            ].map(({ number, title, desc, detail, expandedUk, expandedRu, Icon }) => (
              <button
                key={number}
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: `${tr('Порядок співпраці', 'Этапы работы')} · ${number}`,
                    title: tr(title),
                    badge: tr(detail),
                    summary: tr(expandedUk, expandedRu),
                    primaryAction: {
                      label: tr('Обговорити проєкт', 'Обсудить проект'),
                      onClick: () => onOpenLeadModal(`Етап ${number}: ${title}`),
                    },
                  })
                }
                className="group ec-glass-sapphire rounded-2xl p-5 sm:p-6 h-full flex flex-col justify-between transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-sky-300/60 text-left cursor-pointer"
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
                <div className="mt-5 border-t border-sky-200/15 pt-3 text-[11px] font-bold text-sky-200 flex items-center justify-between">
                  <span>{tr(detail)}</span>
                  <span className="text-[#fbbf24]">→</span>
                </div>
              </button>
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
      <BelowFoldLazy minHeight={480}>
        <Suspense fallback={null}>
          <OurTeamSection
            onOpenLeadModal={onOpenLeadModal}
            onNavigateProjects={onNavigateProjects}
          />
        </Suspense>
      </BelowFoldLazy>

      {/* Dedicated FAQ Accordion Section */}
      <BelowFoldLazy minHeight={420}>
        <Suspense fallback={null}>
          <FaqSection onOpenLeadModal={onOpenLeadModal} />
        </Suspense>
      </BelowFoldLazy>

      {/* Engineering Brief -> Direct CRM & Telegram */}
      <section id="home-request" className="relative overflow-hidden isolate border-t border-sky-200/45 ec-section ec-cv-auto">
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
                      <span className="leading-snug break-words">{tr(item)}</span>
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

      {expandedDetail && (
        <Suspense fallback={null}>
          <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
        </Suspense>
      )}
    </div>
  );
}
