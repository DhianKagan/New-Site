import { useEffect, useMemo, useState } from 'react';
import {
  AlignJustify,
  BatteryCharging,
  Calculator,
  Check,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  Hash,
  LayoutGrid,
  List,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react';
import type { Contact, CrmCustomer, Product, ProductCategory } from '../../types.ts';
import { SmartImage } from '../SmartImage.tsx';
import {
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
} from '../../lib/calculators.ts';
import {
  OSCHAD_STATE_COMPENSATION_PRESETS,
  OSCHAD_TERM_PRESETS,
} from '../../lib/installment.ts';
import {
  MANAGER_SERVICE_PRESETS,
  buildManagerQuickPresetItems,
  calculateManagerQuote,
  formatManagerQuoteForMessenger,
  resolveSkuBatchFromCatalog,
  type ManagerClientSegment,
  type ManagerDiscountMode,
  type ManagerEquipmentLine,
  type ManagerPaymentMode,
  type ManagerPresetScenarioId,
  type ManagerServiceLine,
} from '../../lib/managerCalculator.ts';
import { filterAndRankProductsBySearch, matchesProductCategory } from '../../lib/shopSearch.ts';
import { formatUaPhone } from '../../lib/leadForm.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../../lib/i18n.ts';

export interface ManagerCalculatorDealDraft {
  client?: {
    customerName: string;
    phone: string;
    city: string;
    customerEmail: string;
  } | null;
  topic: string;
  taskType: string;
  notes: string;
  totalUsd: number;
  items: Array<{ productId: string; qty: number }>;
}

interface ManagerCalculatorTabProps {
  products: Product[];
  contacts: Contact[];
  customers: CrmCustomer[];
  storeUsdUahRate: number | null;
  canCreateDeal: boolean;
  onCreateDealFromQuote: (draft: ManagerCalculatorDealDraft) => void;
}

const CAT_TABS: Array<{ id: 'all' | ProductCategory; uk: string; ru: string }> = [
  { id: 'all', uk: 'Усі', ru: 'Все' },
  { id: 'kits', uk: 'Комплекти', ru: 'Комплекты' },
  { id: 'inverters', uk: 'Інвертори', ru: 'Инверторы' },
  { id: 'batteries', uk: 'Акумулятори', ru: 'Аккумуляторы' },
  { id: 'panels', uk: 'Панелі', ru: 'Панели' },
  { id: 'parts', uk: 'Комплектуючі', ru: 'Комплектующие' },
];

export function ManagerCalculatorTab({
  products,
  contacts,
  customers,
  storeUsdUahRate,
  canCreateDeal,
  onCreateDealFromQuote,
}: ManagerCalculatorTabProps) {
  const isRu = getActiveLocale() === 'ru';
  const defaultRate =
    storeUsdUahRate && Number.isFinite(storeUsdUahRate) && storeUsdUahRate > 0
      ? Math.round(storeUsdUahRate * 100) / 100
      : 42;

  // Catalog search & SKU batch picker state
  const [searchQuery, setSearchQuery] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | ProductCategory>('all');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [catalogViewMode, setCatalogViewMode] = useState<'names' | 'compact' | 'grid'>('compact');
  const [catalogHeightScale, setCatalogHeightScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [skuBatchOpen, setSkuBatchOpen] = useState(false);
  const [skuBatchInput, setSkuBatchInput] = useState('');
  const [skuBatchFeedback, setSkuBatchFeedback] = useState<{
    addedCount: number;
    unmatched: string[];
  } | null>(null);

  // Quote line items & services
  const [items, setItems] = useState<ManagerEquipmentLine[]>([]);
  const [services, setServices] = useState<ManagerServiceLine[]>([]);
  const [customServiceLabel, setCustomServiceLabel] = useState('');
  const [customServicePriceUah, setCustomServicePriceUah] = useState('');

  // Pricing & rate overrides
  const [rateOverride, setRateOverride] = useState<number>(defaultRate);
  const [rateTouched, setRateTouched] = useState(false);
  const [discountMode, setDiscountMode] = useState<ManagerDiscountMode>('pct');
  const [discountValue, setDiscountValue] = useState<number>(0);

  // Client & object parameters
  const [selectedClientKey, setSelectedClientKey] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientCity, setClientCity] = useState('Одеса');
  const [clientEmail, setClientEmail] = useState('');
  const [quoteTitle, setQuoteTitle] = useState('');
  const [clientSegment, setClientSegment] = useState<ManagerClientSegment>('home');

  // Financing & payback parameters
  const [paymentMode, setPaymentMode] = useState<ManagerPaymentMode>('oschad_0');
  const [oschadTermMonths, setOschadTermMonths] = useState<number>(120);
  const [oschadDownPaymentUah, setOschadDownPaymentUah] = useState<number>(0);
  const [oschadCompensationPct, setOschadCompensationPct] = useState<number>(0);
  const [businessTermMonths, setBusinessTermMonths] = useState<number>(60);
  const [businessRatePct, setBusinessRatePct] = useState<number>(7);
  const [businessDownPaymentPct, setBusinessDownPaymentPct] = useState<number>(0);

  const [monthlyConsumptionKwh, setMonthlyConsumptionKwh] = useState<number>(600);
  const [tariffUah, setTariffUah] = useState<number>(DEFAULT_RESIDENTIAL_TARIFF_UAH);
  const [hourlyLoadW, setHourlyLoadW] = useState<number>(600);
  const [manualSystemKw, setManualSystemKw] = useState<string>('');
  const [manualBatteryKwh, setManualBatteryKwh] = useState<string>('');

  // Online presentation & clipboard feedback
  const [clientViewMode, setClientViewMode] = useState(false);
  const [copiedQuote, setCopiedQuote] = useState(false);

  useEffect(() => {
    if (!rateTouched) {
      setRateOverride(defaultRate);
    }
  }, [defaultRate, rateTouched]);

  const clientPickerOptions = useMemo(() => {
    const options: Array<{
      key: string;
      label: string;
      name: string;
      phone: string;
      city: string;
      email: string;
    }> = [];
    const seenPhones = new Set<string>();
    const seenEmails = new Set<string>();

    for (const c of customers) {
      const cleanPhone = c.phone.replace(/\D/g, '').slice(-9);
      const cleanEmail = c.email.trim().toLowerCase();
      if (cleanPhone.length === 9) seenPhones.add(cleanPhone);
      if (cleanEmail) seenEmails.add(cleanEmail);
      options.push({
        key: `cust-${c.id}`,
        label: `${c.name}${c.phone ? ` · ${c.phone}` : ''}`,
        name: c.name,
        phone: c.phone,
        city: c.city,
        email: c.email,
      });
    }

    for (const ct of contacts) {
      const cleanPhone = ct.phone.replace(/\D/g, '').slice(-9);
      const cleanEmail = ct.email.trim().toLowerCase();
      if ((cleanPhone.length === 9 && seenPhones.has(cleanPhone)) || (cleanEmail && seenEmails.has(cleanEmail))) {
        continue;
      }
      options.push({
        key: `cont-${ct.id}`,
        label: `${ct.name}${ct.company ? ` (${ct.company})` : ''}${ct.phone ? ` · ${ct.phone}` : ''}`,
        name: ct.name,
        phone: ct.phone,
        city: ct.city,
        email: ct.email,
      });
    }

    return options;
  }, [customers, contacts]);

  const catalogMatches = useMemo(() => {
    const byCategoryAndStock = products.filter((p) => {
      if (p.isVisible === false) return false;
      if (!matchesProductCategory(p, catFilter)) return false;
      if (onlyInStock && !p.inStock) return false;
      return true;
    });
    const ranked = searchQuery.trim()
      ? filterAndRankProductsBySearch(byCategoryAndStock, searchQuery, true)
      : [...byCategoryAndStock].sort((a, b) => Number(b.inStock) - Number(a.inStock));
    return ranked.slice(0, 36);
  }, [products, catFilter, onlyInStock, searchQuery]);

  const parsedManualKw = manualSystemKw.trim() !== '' ? Number(manualSystemKw.replace(',', '.')) : null;
  const parsedManualBat = manualBatteryKwh.trim() !== '' ? Number(manualBatteryKwh.replace(',', '.')) : null;

  const quoteResult = useMemo(
    () =>
      calculateManagerQuote({
        items,
        services,
        usdUahRate: rateOverride,
        discountMode,
        discountValue,
        clientSegment,
        paymentMode,
        oschadTermMonths,
        oschadDownPaymentUah,
        oschadCompensationPct,
        businessTermMonths,
        businessRatePct,
        businessDownPaymentPct,
        monthlyConsumptionKwh,
        tariffUah,
        hourlyLoadW,
        manualSystemKw: parsedManualKw,
        manualBatteryKwh: parsedManualBat,
      }),
    [
      items,
      services,
      rateOverride,
      discountMode,
      discountValue,
      clientSegment,
      paymentMode,
      oschadTermMonths,
      oschadDownPaymentUah,
      oschadCompensationPct,
      businessTermMonths,
      businessRatePct,
      businessDownPaymentPct,
      monthlyConsumptionKwh,
      tariffUah,
      hourlyLoadW,
      parsedManualKw,
      parsedManualBat,
    ],
  );

  function addProductToQuote(product: Product, qtyToAdd = 1) {
    setItems((prev) => {
      const existing = prev.find((line) => line.product.id === product.id);
      if (existing) {
        return prev.map((line) =>
          line.product.id === product.id
            ? { ...line, qty: Math.min(99, line.qty + qtyToAdd) }
            : line,
        );
      }
      return [...prev, { product, qty: Math.max(1, Math.min(99, qtyToAdd)) }];
    });
  }

  function updateItemQty(productId: string, nextQty: number) {
    if (nextQty <= 0) {
      setItems((prev) => prev.filter((line) => line.product.id !== productId));
      return;
    }
    const clamped = Math.max(1, Math.min(99, Math.round(nextQty)));
    setItems((prev) =>
      prev.map((line) => (line.product.id === productId ? { ...line, qty: clamped } : line)),
    );
  }

  function updateItemCustomPrice(productId: string, rawVal: string) {
    if (rawVal.trim() === '') {
      setItems((prev) =>
        prev.map((line) =>
          line.product.id === productId ? { ...line, customUnitUsd: null } : line,
        ),
      );
      return;
    }
    const num = Math.max(0, Number(rawVal));
    if (!Number.isFinite(num)) return;
    setItems((prev) =>
      prev.map((line) =>
        line.product.id === productId ? { ...line, customUnitUsd: num } : line,
      ),
    );
  }

  function handleApplySkuBatch() {
    const resolved = resolveSkuBatchFromCatalog(skuBatchInput, products);
    if (resolved.matched.length > 0) {
      setItems((prev) => {
        const next = [...prev];
        for (const m of resolved.matched) {
          const existingIdx = next.findIndex((line) => line.product.id === m.product.id);
          if (existingIdx >= 0) {
            next[existingIdx] = {
              ...next[existingIdx],
              qty: Math.min(99, next[existingIdx].qty + m.qty),
            };
          } else {
            next.push({ product: m.product, qty: m.qty });
          }
        }
        return next;
      });
    }
    setSkuBatchFeedback({
      addedCount: resolved.matched.length,
      unmatched: resolved.unmatched,
    });
    if (resolved.unmatched.length === 0 && resolved.matched.length > 0) {
      setSkuBatchInput('');
    }
  }

  function handleQuickScenario(scenarioId: ManagerPresetScenarioId) {
    const presetItems = buildManagerQuickPresetItems(scenarioId, products);
    setItems(presetItems);
    setManualSystemKw('');
    setManualBatteryKwh('');
    if (scenarioId === 'apartment_backup') {
      setClientSegment('home');
      setPaymentMode('oschad_0');
      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
      setMonthlyConsumptionKwh(350);
      setHourlyLoadW(450);
      setQuoteTitle(tr('Резервне живлення для квартири 5–6 кВт', 'Резервное питание для квартиры 5–6 кВт'));
      setServices([
        {
          id: `srv-${Date.now()}-1`,
          label: tr('Монтаж та підключення щита АВР / ДБЖ', 'Монтаж и подключение щита АВР / ИБП'),
          unitPriceUah: 9500,
          qty: 1,
        },
      ]);
    } else if (scenarioId === 'house_hybrid_solar') {
      setClientSegment('home');
      setPaymentMode('oschad_0');
      setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
      setMonthlyConsumptionKwh(900);
      setHourlyLoadW(850);
      setQuoteTitle(tr('Гібридна СЕС для приватного будинку під ключ', 'Гибридная СЭС для частного дома под ключ'));
      setServices([
        {
          id: `srv-${Date.now()}-1`,
          label: tr('Монтаж СЕС, щит захисту AC/DC та пусконаладка', 'Монтаж СЭС, щит защиты AC/DC и пусконаладка'),
          unitPriceUah: 22500,
          qty: 1,
        },
      ]);
    } else {
      setClientSegment('business');
      setPaymentMode('business_579');
      setTariffUah(DEFAULT_BUSINESS_TARIFF_UAH);
      setMonthlyConsumptionKwh(3500);
      setHourlyLoadW(3500);
      setQuoteTitle(tr('Трифазна СЕС 380 В для бізнесу / виробництва', 'Трёхфазная СЭС 380 В для бизнеса / производства'));
      setServices([
        {
          id: `srv-${Date.now()}-1`,
          label: tr('Трифазний монтаж, автоматика 380 В та СІП/DC траса', 'Трёхфазный монтаж, автоматика 380 В и СИП/DC трасса'),
          unitPriceUah: 38000,
          qty: 1,
        },
      ]);
    }
  }

  function handleResetQuote() {
    setItems([]);
    setServices([]);
    setDiscountValue(0);
    setQuoteTitle('');
    setManualSystemKw('');
    setManualBatteryKwh('');
    setSkuBatchFeedback(null);
  }

  function handleAddPresetService(presetId: string) {
    const spec = MANAGER_SERVICE_PRESETS.find((p) => p.id === presetId);
    if (!spec) return;
    setServices((prev) => [
      ...prev,
      {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: tr(spec.labelUk, spec.labelRu),
        unitPriceUah: spec.defaultPriceUah,
        qty: 1,
      },
    ]);
  }

  function handleAddCustomService() {
    const label = customServiceLabel.trim();
    const price = Math.max(0, Math.round(Number(customServicePriceUah) || 0));
    if (!label || price <= 0) return;
    setServices((prev) => [
      ...prev,
      {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        unitPriceUah: price,
        qty: 1,
      },
    ]);
    setCustomServiceLabel('');
    setCustomServicePriceUah('');
  }

  function handleSelectClient(key: string) {
    setSelectedClientKey(key);
    if (!key) return;
    const hit = clientPickerOptions.find((o) => o.key === key);
    if (!hit) return;
    setClientName(hit.name);
    setClientPhone(hit.phone ? formatUaPhone(hit.phone) : '');
    setClientCity(hit.city || 'Одеса');
    setClientEmail(hit.email || '');
  }

  async function handleCopyQuote() {
    const text = formatManagerQuoteForMessenger({
      locale: isRu ? 'ru' : 'uk',
      clientName,
      clientPhone,
      quoteTitle,
      items,
      services,
      result: quoteResult,
      paymentMode,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuote(true);
      window.setTimeout(() => setCopiedQuote(false), 2400);
    } catch {
      setCopiedQuote(false);
    }
  }

  function handlePushToCreateDeal() {
    const notes = formatManagerQuoteForMessenger({
      locale: isRu ? 'ru' : 'uk',
      clientName,
      clientPhone,
      quoteTitle,
      items,
      services,
      result: quoteResult,
      paymentMode,
    });

    onCreateDealFromQuote({
      client:
        clientName || clientPhone || clientEmail
          ? {
              customerName: clientName.trim(),
              phone: clientPhone.trim(),
              city: clientCity.trim() || 'Одеса',
              customerEmail: clientEmail.trim(),
            }
          : null,
      topic:
        quoteTitle.trim() ||
        (items.length > 0
          ? `${tr('КП по артикулах', 'КП по артикулам')} (${items.map((i) => i.product.sku).slice(0, 3).join(', ')})`
          : tr('Комерційна пропозиція з калькулятора CRM', 'Коммерческое предложение из калькулятора CRM')),
      taskType:
        clientSegment === 'business'
          ? 'Рішення для бізнесу / СТО (380 В)'
          : quoteResult.engineering.hasSolarGeneration
            ? 'Сонячна електростанція (СЕС)'
            : 'Резервне живлення (квартира / дім)',
      notes,
      totalUsd: quoteResult.finalTotalUsd,
      items: items.map((line) => ({ productId: line.product.id, qty: line.qty })),
    });
  }

  // Client Presentation Screen (Online Screen-Share / Print Mode)
  if (clientViewMode) {
    return (
      <div className="space-y-4">
        <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm print:hidden">
          <div className="flex items-center gap-2.5">
            <Eye className="w-5 h-5 text-[#1769aa]" />
            <div>
              <div className="text-sm font-extrabold text-[#0d1f33]">
                {tr('Режим наочного онлайн-показу для клієнта', 'Режим наглядного онлайн-показа для клиента')}
              </div>
              <div className="text-xs text-slate-500">
                {tr('Приховані службові знижки, підбір артикулів і нотатки — готово до демонстрації або друку', 'Скрыты служебные скидки, подбор артикулов и заметки — готово к демонстрации или печати')}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyQuote()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0d1f33] cursor-pointer whitespace-nowrap"
            >
              {copiedQuote ? <Check className="w-4 h-4 text-[#169374]" /> : <Copy className="w-4 h-4" />}
              {copiedQuote ? tr('Скопійовано КП', 'Скопировано КП') : tr('Копіювати текст КП', 'Копировать текст КП')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0d1f33] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {tr('Друк / PDF', 'Печать / PDF')}
            </button>
            {canCreateDeal && (
              <button
                type="button"
                onClick={handlePushToCreateDeal}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#169374] hover:bg-[#11785e] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4" />
                {tr('Оформити угоду в CRM', 'Оформить сделку в CRM')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setClientViewMode(false)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0d1f33] hover:bg-[#16324f] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <EyeOff className="w-4 h-4" />
              {tr('Повернутись до редактора', 'Вернуться в редактор')}
            </button>
          </div>
        </div>

        {/* Clean Client-Facing Proposal Card */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-md">
          <div className="bg-gradient-to-r from-[#071f3b] via-[#0b427a] to-[#0a6d7a] text-white p-6 sm:p-8 flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-1.5 max-w-2xl">
              <div className="text-xs font-bold text-amber-300 tracking-wide">
                ENERGO COMFORT · {tr('ОФІЦІЙНИЙ ОНЛАЙН-РОЗРАХУНОК', 'ОФИЦИАЛЬНЫЙ ОНЛАЙН-РАСЧЁТ')}
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight text-balance">
                {quoteTitle.trim() ||
                  (clientSegment === 'business'
                    ? tr('Комерційна пропозиція для підприємства', 'Коммерческое предложение для предприятия')
                    : tr('Персональне рішення енергонезалежності', 'Персональное решение энергонезависимости'))}
              </h2>
              <div className="text-sm text-sky-100 flex flex-wrap items-center gap-x-2 gap-y-1">
                {clientName && <span>{tr('Клієнт', 'Клиент')}: <strong>{clientName}</strong></span>}
                {clientCity && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{clientCity}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{tr('Курс розрахунку', 'Курс расчёта')}: <strong className="font-mono tabular-nums">{quoteResult.safeRate} ₴/$</strong></span>
              </div>
            </div>

            <div className="bg-white/10 border border-white/20 rounded-xl px-5 py-4 text-right shrink-0">
              <div className="text-xs font-semibold text-sky-200">
                {tr('Фінальна вартість проєкту', 'Финальная стоимость проекта')}
              </div>
              <div className="font-mono text-3xl sm:text-4xl font-extrabold text-white tabular-nums mt-1">
                {quoteResult.finalTotalUah.toLocaleString('uk-UA')} ₴
              </div>
              <div className="font-mono text-xs text-amber-300 font-bold mt-1 tabular-nums">
                ~${quoteResult.finalTotalUsd.toLocaleString('uk-UA')}
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Key Client Benefits Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {paymentMode === 'oschad_0' && quoteResult.oschad.eligible && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="text-xs font-bold text-emerald-800">{tr('Ощадбанк 0% · 1-й рік', 'Ощадбанк 0% · 1-й год')}</div>
                  <div className="font-mono text-2xl font-extrabold text-[#0d1f33] tabular-nums mt-1">
                    {quoteResult.oschad.year1MonthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </div>
                  <div className="text-xs text-slate-600 mt-1 tabular-nums">
                    {tr('Термін', 'Срок')} {quoteResult.oschad.termMonths} {tr('міс.', 'мес.')} · {tr('1-й внесок', '1-й взнос')} {quoteResult.oschad.totalDownPaymentUah.toLocaleString('uk-UA')} ₴
                  </div>
                </div>
              )}
              {paymentMode === 'business_579' && quoteResult.business579.eligible && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                  <div className="text-xs font-bold text-[#1769aa]">{tr('Програма 5–7–9%', 'Программа 5–7–9%')}</div>
                  <div className="font-mono text-2xl font-extrabold text-[#0d1f33] tabular-nums mt-1">
                    {quoteResult.business579.monthlyPaymentUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                  </div>
                  <div className="text-xs text-slate-600 mt-1 tabular-nums">
                    {quoteResult.business579.termMonths} {tr('міс.', 'мес.')} · {quoteResult.business579.annualRatePct}% {tr('річних', 'годовых')}
                  </div>
                </div>
              )}
              {quoteResult.engineering.effectiveBatteryKwh > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="text-xs font-bold text-slate-600">{tr('Автономність при блекауті', 'Автономность при блэкауте')}</div>
                  <div className="font-mono text-2xl font-extrabold text-[#0d1f33] tabular-nums mt-1">
                    ~{quoteResult.engineering.backupHours ?? '—'} {tr('год', 'ч')}
                  </div>
                  <div className="text-xs text-slate-600 mt-1 tabular-nums">
                    {tr('АКБ', 'АКБ')} {quoteResult.engineering.effectiveBatteryKwh} {tr('кВт·год', 'кВт·ч')} · {tr('навант.', 'нагр.')} {hourlyLoadW} {tr('Вт', 'Вт')}
                  </div>
                </div>
              )}
              {quoteResult.payback.annualSavingsUah > 0 && (
                <>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                    <div className="text-xs font-bold text-amber-800">{tr('Середня економія', 'Средняя экономия')}</div>
                    <div className="font-mono text-2xl font-extrabold text-[#0d1f33] tabular-nums mt-1">
                      ~{quoteResult.payback.monthlySavingsUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                    </div>
                    <div className="text-xs text-slate-600 mt-1 tabular-nums">
                      ~{quoteResult.payback.annualSavingsUah.toLocaleString('uk-UA')} ₴/{tr('рік', 'год')} ({quoteResult.payback.coveragePct}%)
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                    <div className="text-xs font-bold text-slate-600">{tr('Окупність інвестиції', 'Окупаемость инвестиции')}</div>
                    <div className="font-mono text-2xl font-extrabold text-[#1769aa] tabular-nums mt-1">
                      {quoteResult.payback.paybackMonths ? `~${quoteResult.payback.paybackMonths} ${tr('міс.', 'мес.')}` : '—'}
                    </div>
                    <div className="text-xs text-slate-600 mt-1 tabular-nums">
                      {quoteResult.payback.paybackYears ? `~${quoteResult.payback.paybackYears} ${tr('р.', 'г.')} · PVGIS Одеса` : 'PVGIS Одеса'}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Clean Equipment Breakdown */}
            <div className="space-y-3">
              <h3 className="text-base font-extrabold text-[#0d1f33]">
                {tr('Специфікація обладнання та послуг', 'Спецификация оборудования и услуг')}
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                    <tr>
                      <th className="py-3 px-4">{tr('Артикул / Позиція', 'Артикул / Позиция')}</th>
                      <th className="py-3 px-3 text-right">{tr('К-ть', 'Кол-во')}</th>
                      <th className="py-3 px-3 text-right">{tr('Ціна / од.', 'Цена / ед.')}</th>
                      <th className="py-3 px-4 text-right">{tr('Сума', 'Сумма')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map(({ product, qty, customUnitUsd }) => {
                      const unitUsd =
                        customUnitUsd !== undefined && customUnitUsd !== null ? customUnitUsd : product.price;
                      const unitUah = Math.round(unitUsd * quoteResult.safeRate);
                      const lineUah = Math.round(unitUsd * qty * quoteResult.safeRate);
                      return (
                        <tr key={product.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-lg border border-slate-200 bg-white shrink-0 overflow-hidden p-1 flex items-center justify-center">
                                <SmartImage
                                  src={product.img}
                                  alt={product.title}
                                  progressive
                                  placeholderTone={product.cat}
                                  wrapperClassName="w-full h-full"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-[#0d1f33]">
                                  {isRu ? product.titleRu ?? localizeCatalogText(product.title) : product.title}
                                </div>
                                <div className="font-mono text-xs text-slate-500">
                                  SKU {product.sku} · {product.brand}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">{qty}</td>
                          <td className="py-3 px-3 text-right font-mono text-slate-600 tabular-nums">
                            {unitUah.toLocaleString('uk-UA')} ₴
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-extrabold text-[#0d1f33] tabular-nums">
                            {lineUah.toLocaleString('uk-UA')} ₴
                          </td>
                        </tr>
                      );
                    })}
                    {services.map((srv) => (
                      <tr key={srv.id} className="bg-sky-50/35">
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0d1f33]">{srv.label}</div>
                          <div className="text-xs text-slate-500">{tr('Монтаж / матеріали', 'Монтаж / материалы')}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">{srv.qty}</td>
                        <td className="py-3 px-3 text-right font-mono text-slate-600 tabular-nums">
                          {Math.round(srv.unitPriceUah).toLocaleString('uk-UA')} ₴
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-extrabold text-[#0d1f33] tabular-nums">
                          {Math.round(srv.unitPriceUah * srv.qty).toLocaleString('uk-UA')} ₴
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Scenarios + Exchange Rate + Quick Actions */}
      <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Calculator className="w-5 h-5 text-[#1769aa]" />
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0d1f33]">
              {tr('Калькулятор менеджера та підбір по артикулу', 'Калькулятор менеджера и подбор по артикулу')}
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600">
            {tr(
              'Швидкий збір кошторису по SKU, миттєвий прорахунок Ощадбанку 0% / окупності та передача в угоду CRM',
              'Быстрый сбор сметы по SKU, мгновенный просчёт Ощадбанка 0% / окупаемости и передача в сделку CRM',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
            <span className="text-xs font-bold text-slate-600">{tr('Курс $', 'Курс $')}:</span>
            <input
              type="number"
              min="20"
              max="100"
              step="0.05"
              value={rateOverride}
              onChange={(e) => {
                setRateTouched(true);
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val > 0) setRateOverride(val);
              }}
              aria-label={tr('Курс USD/UAH для прорахунку', 'Курс USD/UAH для просчёта')}
              className="w-16 font-mono text-sm font-extrabold text-[#0d1f33] bg-white border border-slate-300 rounded-md px-2 py-0.5 text-center tabular-nums"
            />
            <span className="text-xs font-bold text-slate-500">₴</span>
            {rateTouched && (
              <button
                type="button"
                onClick={() => {
                  setRateTouched(false);
                  setRateOverride(defaultRate);
                }}
                title={tr(`Скинути на курс сайту (${defaultRate} ₴)`, `Сбросить на курс сайта (${defaultRate} ₴)`)}
                className="text-slate-500 hover:text-[#1769aa] p-0.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setClientViewMode(true)}
            disabled={items.length === 0 && services.length === 0}
            className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 disabled:opacity-50 text-[#0b66b2] text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Eye className="w-4 h-4" />
            {tr('Екран клієнта', 'Экран клиента')}
          </button>

          <button
            type="button"
            onClick={handleResetQuote}
            disabled={items.length === 0 && services.length === 0}
            className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr('Очистити', 'Очистить')}
          </button>
        </div>
      </div>

      {/* Quick Scenario Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-slate-600 mr-1">
          {tr('Готові шаблони:', 'Готовые шаблоны:')}
        </span>
        <button
          type="button"
          onClick={() => handleQuickScenario('apartment_backup')}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white/95 hover:border-[#1769aa] hover:bg-sky-50/70 text-xs font-bold text-[#0d1f33] cursor-pointer transition-colors whitespace-nowrap"
        >
          {tr('Квартира · резерв 5–6 кВт', 'Квартира · резерв 5–6 кВт')}
        </button>
        <button
          type="button"
          onClick={() => handleQuickScenario('house_hybrid_solar')}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white/95 hover:border-[#1769aa] hover:bg-sky-50/70 text-xs font-bold text-[#0d1f33] cursor-pointer transition-colors whitespace-nowrap"
        >
          {tr('Будинок · гібрид СЕС 8–10 кВт', 'Дом · гибрид СЭС 8–10 кВт')}
        </button>
        <button
          type="button"
          onClick={() => handleQuickScenario('business_3phase')}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white/95 hover:border-[#1769aa] hover:bg-sky-50/70 text-xs font-bold text-[#0d1f33] cursor-pointer transition-colors whitespace-nowrap"
        >
          {tr('Бізнес / СТО · 380 В 15–30 кВт', 'Бизнес / СТО · 380 В 15–30 кВт')}
        </button>
      </div>

      {/* Main Split Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7/12): SKU Search, Batch Picker, BOM Table, Services & Discount */}
        <div className="xl:col-span-7 space-y-4">
          {/* Card 1: Catalog & SKU Picker */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Hash className="w-4 h-4 text-[#1769aa]" />
                <h3 className="text-sm sm:text-base font-extrabold text-[#0d1f33]">
                  {tr('Підбір обладнання по артикулу (SKU) або моделі', 'Подбор оборудования по артикулу (SKU) или модели')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSkuBatchOpen((v) => !v)}
                className="text-xs font-bold text-[#1769aa] hover:underline cursor-pointer whitespace-nowrap"
              >
                {skuBatchOpen
                  ? tr('Сховати пакетний ввід SKU', 'Скрыть пакетный ввод SKU')
                  : tr('Ввести списком артикулів (напр. 10018*2)', 'Ввести списком артикулов (напр. 10018*2)')}
              </button>
            </div>

            {skuBatchOpen && (
              <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2.5">
                <label htmlFor="crm-calc-sku-batch" className="block text-xs font-bold text-[#0d1f33]">
                  {tr(
                    'Вставте артикули через кому або з нового рядка (формат: 10018, 10025*2, арт. 10040 8):',
                    'Вставьте артикулы через запятую или с новой строки (формат: 10018, 10025*2, арт. 10040 8):',
                  )}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    id="crm-calc-sku-batch"
                    rows={2}
                    value={skuBatchInput}
                    onChange={(e) => setSkuBatchInput(e.target.value)}
                    placeholder="10018*1, 10024*2, 10052*12"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleApplySkuBatch}
                    disabled={!skuBatchInput.trim()}
                    className="h-auto sm:min-w-[150px] px-4 py-2 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    + {tr('Додати по SKU', 'Добавить по SKU')}
                  </button>
                </div>
                {skuBatchFeedback && (
                  <div className="text-xs font-semibold flex flex-wrap gap-3">
                    {skuBatchFeedback.addedCount > 0 && (
                      <span className="text-[#169374]">
                        {tr('Додано позицій:', 'Добавлено позиций:')} {skuBatchFeedback.addedCount}
                      </span>
                    )}
                    {skuBatchFeedback.unmatched.length > 0 && (
                      <span className="text-rose-700">
                        {tr('Не знайдено у каталозі:', 'Не найдено в каталоге:')}{' '}
                        <span className="font-mono">{skuBatchFeedback.unmatched.join(', ')}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Instant Search + Enter-to-add exact SKU */}
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="crm-calc-sku-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim() && catalogMatches.length > 0) {
                      e.preventDefault();
                      addProductToQuote(catalogMatches[0], 1);
                      setSearchQuery('');
                    }
                  }}
                  placeholder={tr(
                    'Введіть артикул SKU (напр. 10018), бренд або потужність (Enter — додати першу)...',
                    'Введите артикул SKU (напр. 10018), бренд или мощность (Enter — добавить первую)...',
                  )}
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </div>
              <label className="inline-flex items-center gap-2 px-3 h-10 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-[#0d1f33] cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={onlyInStock}
                  onChange={(e) => setOnlyInStock(e.target.checked)}
                  className="w-4 h-4 accent-[#1769aa]"
                />
                {tr('В наявності', 'В наличии')}
              </label>
            </div>

            {/* Category Filter + View Scale Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
                {CAT_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCatFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      catFilter === tab.id
                        ? 'bg-white text-[#0d1f33] shadow-2xs'
                        : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    {tr(tab.uk, tab.ru)}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Layout mode: Names only / Compact List / Tile Grid */}
                <div
                  role="group"
                  aria-label={tr('Режим відображення товарів', 'Режим отображения товаров')}
                  className="inline-flex items-center gap-0.5 p-1 bg-slate-100 rounded-xl border border-slate-200"
                >
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('names')}
                    title={tr('Тільки назви та артикули (без фото)', 'Только названия и артикулы (без фото)')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      catalogViewMode === 'names'
                        ? 'bg-white text-[#0d1f33] shadow-2xs'
                        : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    <AlignJustify className="w-3.5 h-3.5" />
                    <span>{tr('Назви', 'Названия')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('compact')}
                    title={tr('Компактний список із мініатюрами', 'Компактный список с миниатюрами')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      catalogViewMode === 'compact'
                        ? 'bg-white text-[#0d1f33] shadow-2xs'
                        : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>{tr('Список', 'Список')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('grid')}
                    title={tr('Плитка карток', 'Плитка карточек')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      catalogViewMode === 'grid'
                        ? 'bg-white text-[#0d1f33] shadow-2xs'
                        : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{tr('Плитка', 'Плитка')}</span>
                  </button>
                </div>

                {/* Height scale: S / M / L */}
                <div
                  role="group"
                  aria-label={tr('Масштаб висоти списку', 'Масштаб высоты списка')}
                  className="inline-flex items-center gap-0.5 p-1 bg-slate-100 rounded-xl border border-slate-200"
                >
                  {(
                    [
                      { id: 'sm', labelUk: 'Вузько', labelRu: 'Узко' },
                      { id: 'md', labelUk: 'Норма', labelRu: 'Норма' },
                      { id: 'lg', labelUk: 'Широко', labelRu: 'Широко' },
                    ] as const
                  ).map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setCatalogHeightScale(sz.id)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        catalogHeightScale === sz.id
                          ? 'bg-white text-[#0d1f33] shadow-2xs'
                          : 'text-slate-600 hover:text-[#0d1f33]'
                      }`}
                    >
                      {tr(sz.labelUk, sz.labelRu)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Search Results List / Grid */}
            <div
              className={`overflow-y-auto border border-slate-200 rounded-xl bg-white ${
                catalogHeightScale === 'sm'
                  ? 'max-h-48'
                  : catalogHeightScale === 'lg'
                    ? 'max-h-[520px]'
                    : 'max-h-72'
              }`}
            >
              {catalogMatches.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  {tr('Товарів за цим запитом не знайдено. Спробуйте інший артикул або скиньте фільтр.', 'Товаров по этому запросу не найдено. Попробуйте другой артикул или сбросьте фильтр.')}
                </div>
              ) : catalogViewMode === 'grid' ? (
                <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {catalogMatches.map((product) => {
                    const inQuote = items.find((i) => i.product.id === product.id);
                    const priceUah = Math.round(product.price * quoteResult.safeRate);
                    const displayTitle = isRu
                      ? product.titleRu ?? localizeCatalogText(product.title)
                      : product.title;
                    return (
                      <div
                        key={product.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-[#1769aa]/50 p-2.5 flex flex-col justify-between gap-2 transition-colors min-w-0"
                      >
                        <div className="space-y-2 min-w-0">
                          <div className="w-full h-24 rounded-lg border border-slate-200 bg-white overflow-hidden p-1.5 flex items-center justify-center">
                            <SmartImage
                              src={product.img}
                              alt={displayTitle}
                              progressive
                              placeholderTone={product.cat}
                              wrapperClassName="w-full h-full"
                              className="w-full h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#0d1f33] break-words leading-snug" title={displayTitle}>
                              {displayTitle}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5">
                              <span className="font-mono font-bold text-[#1769aa]">SKU {product.sku}</span>
                              <span aria-hidden="true">·</span>
                              <span className={product.inStock ? 'text-[#169374] font-semibold' : 'text-amber-700'}>
                                {product.inStock ? tr('в наявності', 'в наличии') : tr('під замовл.', 'под заказ')}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-xs sm:text-sm font-extrabold text-[#0d1f33] tabular-nums">
                              {product.price > 0 ? `${priceUah.toLocaleString('uk-UA')} ₴` : tr('Запит', 'Запрос')}
                            </div>
                            {product.price > 0 && (
                              <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                                ${product.price.toLocaleString('uk-UA')}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => addProductToQuote(product, 1)}
                            className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                              inQuote
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-[#1769aa] hover:bg-[#12568c] text-white'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {inQuote ? `(${inQuote.qty})` : tr('Додати', 'Добавить')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : catalogViewMode === 'names' ? (
                <div className="divide-y divide-slate-100">
                  {catalogMatches.map((product) => {
                    const inQuote = items.find((i) => i.product.id === product.id);
                    const priceUah = Math.round(product.price * quoteResult.safeRate);
                    const displayTitle = isRu
                      ? product.titleRu ?? localizeCatalogText(product.title)
                      : product.title;
                    return (
                      <div
                        key={product.id}
                        className="px-3 py-1.5 flex items-center justify-between gap-2.5 hover:bg-sky-50/55 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-mono text-[11px] font-bold text-[#1769aa] shrink-0 min-w-[4rem] break-all">
                            {product.sku}
                          </span>
                          <span
                            className="text-xs sm:text-sm font-semibold text-[#0d1f33] leading-snug break-words flex-1"
                            title={displayTitle}
                          >
                            {displayTitle}
                          </span>
                          <span
                            className={`hidden sm:inline text-[11px] shrink-0 ${
                              product.inStock ? 'text-[#169374] font-semibold' : 'text-amber-700'
                            }`}
                          >
                            {product.inStock ? tr('є', 'есть') : tr('замовл.', 'заказ')}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono text-xs sm:text-sm font-extrabold text-[#0d1f33] tabular-nums">
                            {product.price > 0
                              ? `${priceUah.toLocaleString('uk-UA')} ₴ ($${product.price.toLocaleString('uk-UA')})`
                              : tr('Запит', 'Запрос')}
                          </span>
                          <button
                            type="button"
                            onClick={() => addProductToQuote(product, 1)}
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                              inQuote
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-[#1769aa] hover:bg-[#12568c] text-white'
                            }`}
                          >
                            <Plus className="w-3 h-3" />
                            {inQuote ? `${inQuote.qty}` : tr('Додати', 'Добавить')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {catalogMatches.map((product) => {
                    const inQuote = items.find((i) => i.product.id === product.id);
                    const priceUah = Math.round(product.price * quoteResult.safeRate);
                    const displayTitle = isRu
                      ? product.titleRu ?? localizeCatalogText(product.title)
                      : product.title;
                    return (
                      <div
                        key={product.id}
                        className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-sky-50/55 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-lg border border-slate-200 bg-white shrink-0 overflow-hidden p-1 flex items-center justify-center">
                            <SmartImage
                              src={product.img}
                              alt={displayTitle}
                              progressive
                              placeholderTone={product.cat}
                              wrapperClassName="w-full h-full"
                              className="w-full h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs sm:text-sm font-bold text-[#0d1f33] leading-snug break-words" title={displayTitle}>
                              {displayTitle}
                            </div>
                            <div className="text-[11px] sm:text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                              <span className="font-mono font-bold text-[#1769aa]">SKU {product.sku}</span>
                              <span aria-hidden="true">·</span>
                              <span>{product.brand}</span>
                              <span aria-hidden="true">·</span>
                              <span className={product.inStock ? 'text-[#169374] font-semibold' : 'text-amber-700'}>
                                {product.inStock ? tr('в наявності', 'в наличии') : tr('під замовлення', 'под заказ')}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <div className="font-mono text-xs sm:text-sm font-extrabold text-[#0d1f33] tabular-nums">
                              {product.price > 0 ? `${priceUah.toLocaleString('uk-UA')} ₴` : tr('Запит', 'Запрос')}
                            </div>
                            {product.price > 0 && (
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                ${product.price.toLocaleString('uk-UA')}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => addProductToQuote(product, 1)}
                            className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                              inQuote
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-[#1769aa] hover:bg-[#12568c] text-white'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {inQuote ? `${tr('У кошторисі', 'В смете')} (${inQuote.qty})` : tr('Додати', 'Добавить')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Selected Equipment BOM Table */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#1769aa]" />
                <h3 className="text-sm sm:text-base font-extrabold text-[#0d1f33]">
                  {tr('Обране обладнання у кошторисі', 'Выбранное оборудование в смете')} ({items.length})
                </h3>
              </div>
              {items.length > 0 && (
                <span className="font-mono text-xs font-bold text-[#0d1f33] tabular-nums">
                  {quoteResult.equipmentUah.toLocaleString('uk-UA')} ₴ · ${quoteResult.equipmentUsd.toLocaleString('uk-UA')}
                </span>
              )}
            </div>

            {items.length === 0 ? (
              <div className="py-8 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-sm text-slate-500">
                {tr(
                  'Кошторис порожній. Додайте обладнання за артикулом вище або оберіть готовий шаблон.',
                  'Смета пуста. Добавьте оборудование по артикулу выше или выберите готовый шаблон.',
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                {items.map(({ product, qty, customUnitUsd }) => {
                  const hasCustomPrice = customUnitUsd !== undefined && customUnitUsd !== null;
                  const unitUsd = hasCustomPrice ? customUnitUsd! : product.price;
                  const lineUah = Math.round(unitUsd * qty * quoteResult.safeRate);
                  const lineUsd = Math.round(unitUsd * qty);
                  return (
                    <div key={product.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-[#0d1f33] leading-snug">
                          {isRu ? product.titleRu ?? localizeCatalogText(product.title) : product.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[#1769aa]">SKU {product.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {tr('Прайс', 'Прайс')}: ${product.price.toLocaleString('uk-UA')}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        {/* Custom USD Unit Price */}
                        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                          <span className="text-xs font-bold text-slate-500">$</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={hasCustomPrice ? customUnitUsd : product.price}
                            onChange={(e) => updateItemCustomPrice(product.id, e.target.value)}
                            aria-label={tr('Ціна за одиницю USD', 'Цена за единицу USD')}
                            className="w-16 font-mono text-xs font-bold text-[#0d1f33] bg-white border border-slate-200 rounded px-1.5 py-0.5 text-right tabular-nums"
                          />
                          {hasCustomPrice && (
                            <button
                              type="button"
                              onClick={() => updateItemCustomPrice(product.id, '')}
                              title={tr('Повернути прайсову ціну', 'Вернуть прайсовую цену')}
                              className="text-slate-500 hover:text-[#1769aa] cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {/* Qty Stepper */}
                        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                          <button
                            type="button"
                            onClick={() => updateItemQty(product.id, qty - 1)}
                            aria-label={tr('Зменшити кількість', 'Уменьшить количество')}
                            className="w-8 h-8 flex items-center justify-center text-slate-600 hover:text-[#0d1f33] cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={qty}
                            onChange={(e) => updateItemQty(product.id, Number(e.target.value) || 1)}
                            aria-label={tr('Кількість позиції', 'Количество позиции')}
                            className="w-10 text-center font-mono text-sm font-bold text-[#0d1f33] bg-transparent focus:outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => updateItemQty(product.id, qty + 1)}
                            aria-label={tr('Збільшити кількість', 'Увеличить количество')}
                            className="w-8 h-8 flex items-center justify-center text-slate-600 hover:text-[#0d1f33] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="w-24 text-right">
                          <div className="font-mono text-sm font-extrabold text-[#0d1f33] tabular-nums">
                            {lineUah.toLocaleString('uk-UA')} ₴
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            ${lineUsd.toLocaleString('uk-UA')}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => updateItemQty(product.id, 0)}
                          aria-label={tr('Видалити з кошторису', 'Удалить из сметы')}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 3: Extra Mounting Services & Discount */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#1769aa]" />
                <h3 className="text-sm sm:text-base font-extrabold text-[#0d1f33]">
                  {tr('Монтаж, автоматика та додаткові витрати', 'Монтаж, автоматика и доп. работы')}
                </h3>
              </div>
              {services.length > 0 && (
                <span className="font-mono text-xs font-bold text-[#169374] tabular-nums">
                  +{quoteResult.servicesUah.toLocaleString('uk-UA')} ₴
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MANAGER_SERVICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleAddPresetService(preset.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-[#1769aa] hover:bg-sky-50 text-xs font-semibold text-[#0d1f33] cursor-pointer transition-colors"
                >
                  <Plus className="w-3 h-3 text-[#1769aa]" />
                  <span>{tr(preset.labelUk, preset.labelRu)}</span>
                  <span className="font-mono text-slate-500">({preset.defaultPriceUah.toLocaleString('uk-UA')} ₴)</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                value={customServiceLabel}
                onChange={(e) => setCustomServiceLabel(e.target.value)}
                placeholder={tr('Назва роботи або матеріалу (напр. Кабель ПВ3 16 мм²)', 'Название работы или материала (напр. Кабель ПВ3 16 мм²)')}
                className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
              />
              <input
                type="number"
                min="0"
                step="50"
                value={customServicePriceUah}
                onChange={(e) => setCustomServicePriceUah(e.target.value)}
                placeholder={tr('Сума ₴', 'Сумма ₴')}
                className="w-28 h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm tabular-nums"
              />
              <button
                type="button"
                onClick={handleAddCustomService}
                disabled={!customServiceLabel.trim() || !(Number(customServicePriceUah) > 0)}
                className="h-9 px-3.5 rounded-lg bg-[#0d1f33] hover:bg-[#16324f] disabled:opacity-45 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                + {tr('Додати', 'Добавить')}
              </button>
            </div>

            {services.length > 0 && (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                {services.map((srv) => (
                  <div key={srv.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-[#0d1f33] min-w-0 flex-1">{srv.label}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min="0"
                        step="50"
                        value={srv.unitPriceUah}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.target.value) || 0);
                          setServices((prev) =>
                            prev.map((row) => (row.id === srv.id ? { ...row, unitPriceUah: next } : row)),
                          );
                        }}
                        className="w-24 h-8 px-2 rounded border border-slate-300 font-mono text-xs font-bold text-right tabular-nums"
                      />
                      <span className="text-xs text-slate-500">₴ ×</span>
                      <input
                        type="number"
                        min="1"
                        max="99"
                        value={srv.qty}
                        onChange={(e) => {
                          const nextQty = Math.max(1, Math.min(99, Math.round(Number(e.target.value) || 1)));
                          setServices((prev) =>
                            prev.map((row) => (row.id === srv.id ? { ...row, qty: nextQty } : row)),
                          );
                        }}
                        className="w-12 h-8 px-1 rounded border border-slate-300 font-mono text-xs font-bold text-center tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setServices((prev) => prev.filter((row) => row.id !== srv.id))}
                        aria-label={tr('Видалити роботу', 'Удалить работу')}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Manager Discount Control */}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-bold text-slate-600">
                {tr('Персональна знижка клієнту', 'Персональная скидка клиенту')}:
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountMode('pct');
                      setDiscountValue(0);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      discountMode === 'pct' ? 'bg-white text-[#0d1f33] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountMode('uah');
                      setDiscountValue(0);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      discountMode === 'uah' ? 'bg-white text-[#0d1f33] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    ₴
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  max={discountMode === 'pct' ? 50 : quoteResult.grossTotalUah}
                  step={discountMode === 'pct' ? 1 : 500}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                  aria-label={tr('Розмір знижки', 'Размер скидки')}
                  className="w-24 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-right tabular-nums"
                />
                <span className="text-xs font-bold text-slate-500">
                  {discountMode === 'pct' ? '%' : '₴'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5/12): Online Visual Client Quote, Oschadbank 0% / 5-7-9%, Payback & Export */}
        <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-4">
          {/* Client Summary Card */}
          <div className="bg-gradient-to-br from-[#071f3b] via-[#0c3f73] to-[#0a6375] text-white rounded-2xl p-5 shadow-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-amber-300">
                  {tr('ОНЛАЙН-ПРОРАХУНОК ДЛЯ КЛІЄНТА', 'ОНЛАЙН-ПРОСЧЁТ ДЛЯ КЛИЕНТА')}
                </div>
                <div className="font-mono text-3xl sm:text-4xl font-extrabold tabular-nums mt-1">
                  {quoteResult.finalTotalUah.toLocaleString('uk-UA')} ₴
                </div>
                <div className="text-xs sm:text-sm text-sky-100 font-mono tabular-nums mt-1 flex flex-wrap items-center gap-x-2">
                  <span>~${quoteResult.finalTotalUsd.toLocaleString('uk-UA')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{tr('курс', 'курс')} {quoteResult.safeRate} ₴/$</span>
                  {quoteResult.discountUah > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-300 font-bold">
                        {tr('знижка', 'скидка')} -{quoteResult.discountUah.toLocaleString('uk-UA')} ₴
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="inline-flex rounded-lg bg-white/10 border border-white/15 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setClientSegment('home');
                    setPaymentMode('oschad_0');
                    setTariffUah(DEFAULT_RESIDENTIAL_TARIFF_UAH);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    clientSegment === 'home' ? 'bg-white text-[#0d1f33]' : 'text-sky-100'
                  }`}
                >
                  {tr('Дім', 'Дом')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClientSegment('business');
                    setPaymentMode('business_579');
                    setTariffUah(DEFAULT_BUSINESS_TARIFF_UAH);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    clientSegment === 'business' ? 'bg-white text-[#0d1f33]' : 'text-sky-100'
                  }`}
                >
                  {tr('Бізнес', 'Бизнес')}
                </button>
              </div>
            </div>

            {/* Instant Metrics Tiles */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-white/10 border border-white/15 p-2.5">
                <div className="text-[11px] text-sky-200">
                  {paymentMode === 'oschad_0'
                    ? tr('Ощад 0% (1 рік)', 'Ощад 0% (1 год)')
                    : paymentMode === 'business_579'
                      ? tr('Кредит 5–7–9%', 'Кредит 5–7–9%')
                      : tr('Обладнання', 'Оборудование')}
                </div>
                <div className="font-mono text-base font-extrabold text-emerald-300 tabular-nums mt-0.5">
                  {paymentMode === 'oschad_0'
                    ? quoteResult.oschad.eligible
                      ? `${quoteResult.oschad.year1MonthlyUah.toLocaleString('uk-UA')} ₴`
                      : '—'
                    : paymentMode === 'business_579'
                      ? quoteResult.business579.eligible
                        ? `${quoteResult.business579.monthlyPaymentUah.toLocaleString('uk-UA')} ₴`
                        : '—'
                      : `${quoteResult.equipmentUah.toLocaleString('uk-UA')} ₴`}
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-white/15 p-2.5">
                <div className="text-[11px] text-sky-200">{tr('Автономія АКБ', 'Автономия АКБ')}</div>
                <div className="font-mono text-base font-extrabold text-sky-200 tabular-nums mt-0.5">
                  {quoteResult.engineering.backupHours ? `~${quoteResult.engineering.backupHours} ${tr('год', 'ч')}` : '—'}
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-white/15 p-2.5">
                <div className="text-[11px] text-sky-200">{tr('Окупність', 'Окупаемость')}</div>
                <div className="font-mono text-base font-extrabold text-amber-300 tabular-nums mt-0.5">
                  {quoteResult.payback.paybackMonths ? `~${quoteResult.payback.paybackMonths} ${tr('міс.', 'мес.')}` : '—'}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {canCreateDeal && (
                <button
                  type="button"
                  onClick={handlePushToCreateDeal}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#071f3b] text-xs sm:text-sm font-extrabold cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4 shrink-0" />
                  {tr('Створити угоду в CRM', 'Создать сделку в CRM')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyQuote()}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                {copiedQuote ? <Check className="w-4 h-4 text-emerald-300 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                {copiedQuote ? tr('Скопійовано в буфер!', 'Скопировано!') : tr('КП для Telegram / Viber', 'КП для Telegram / Viber')}
              </button>
            </div>
          </div>

          {/* Client Quick Info Card */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#0d1f33]">
              <UserCheck className="w-4 h-4 text-[#1769aa]" />
              {tr('Клієнт та назва розрахунку', 'Клиент и название расчёта')}
            </div>

            {clientPickerOptions.length > 0 && (
              <select
                value={selectedClientKey}
                onChange={(e) => handleSelectClient(e.target.value)}
                aria-label={tr('Підставити клієнта з бази CRM', 'Подставить клиента из базы CRM')}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-[#0d1f33]"
              >
                <option value="">{tr('— Або оберіть існуючого клієнта CRM —', '— Или выберите существующего клиента CRM —')}</option>
                {clientPickerOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <input
              type="text"
              value={quoteTitle}
              onChange={(e) => setQuoteTitle(e.target.value)}
              placeholder={tr('Назва КП (напр. Гібрид 8 кВт для будинку в Совіньйоні)', 'Название КП (напр. Гибрид 8 кВт для дома)')}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder={tr('Ім’я клієнта', 'Имя клиента')}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
              />
              <input
                type="tel"
                value={clientPhone}
                onChange={(e) => setClientPhone(formatUaPhone(e.target.value))}
                placeholder="+380 XX XXX XX XX"
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm"
              />
            </div>
          </div>

          {/* Financing Calculator Card (Oschadbank 0% / Business 5-7-9%) */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#0d1f33]">
                {tr('Фінансування / Розстрочка', 'Финансирование / Рассрочка')}
              </span>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                {(
                  [
                    ['oschad_0', tr('Ощад 0%', 'Ощад 0%')],
                    ['business_579', tr('5–7–9%', '5–7–9%')],
                    ['cash', tr('Повна оплата', 'Полная оплата')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPaymentMode(id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                      paymentMode === id ? 'bg-white text-[#0d1f33] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {paymentMode === 'oschad_0' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {OSCHAD_TERM_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOschadTermMonths(m)}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold cursor-pointer ${
                        oschadTermMonths === m
                          ? 'bg-[#1769aa] border-[#1769aa] text-white'
                          : 'bg-white border-slate-200 text-[#0d1f33] hover:border-[#1769aa]'
                      }`}
                    >
                      {m} {tr('міс.', 'мес.')}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {tr('Перший внесок (₴)', 'Первый взнос (₴)')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="5000"
                      value={oschadDownPaymentUah}
                      onChange={(e) => setOschadDownPaymentUah(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {tr('Держкомпенсація', 'Госкомпенсация')}
                    </label>
                    <div className="flex gap-1">
                      {OSCHAD_STATE_COMPENSATION_PRESETS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setOschadCompensationPct(pct)}
                          className={`flex-1 h-8 rounded-lg border font-mono text-xs font-bold cursor-pointer ${
                            oschadCompensationPct === pct
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-200 text-[#0d1f33]'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {quoteResult.oschad.eligible ? (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">{tr('Тіло кредиту (ліміт 480 тис. ₴)', 'Тело кредита (лимит 480 тыс. ₴)')}:</span>
                      <span className="font-mono font-bold text-[#0d1f33] tabular-nums">
                        {quoteResult.oschad.creditPrincipalUah.toLocaleString('uk-UA')} ₴
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">{tr('Перший внесок (разом)', 'Первый взнос (итого)')}:</span>
                      <span className="font-mono font-bold text-[#0d1f33] tabular-nums">
                        {quoteResult.oschad.totalDownPaymentUah.toLocaleString('uk-UA')} ₴
                      </span>
                    </div>
                    {quoteResult.oschad.yearlyBreakdown.map((yr) => (
                      <div key={yr.periodLabelUk} className="flex justify-between">
                        <span className="text-slate-600">
                          {tr(yr.periodLabelUk, yr.periodLabelRu)} ({yr.ratePct}%):
                        </span>
                        <span className="font-mono font-extrabold text-[#1769aa] tabular-nums">
                          ~{yr.avgMonthlyPaymentUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">
                    {tr('Для розстрочки Ощадбанк 0% сума замовлення має бути від 10 000 ₴.', 'Для рассрочки Ощадбанк 0% сумма заказа должна быть от 10 000 ₴.')}
                  </div>
                )}
              </div>
            )}

            {paymentMode === 'business_579' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {tr('Термін (міс.)', 'Срок (мес.)')}
                    </label>
                    <input
                      type="number"
                      min="12"
                      max="60"
                      step="12"
                      value={businessTermMonths}
                      onChange={(e) => setBusinessTermMonths(Math.max(12, Math.min(60, Number(e.target.value) || 60)))}
                      className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {tr('Ставка (%)', 'Ставка (%)')}
                    </label>
                    <select
                      value={businessRatePct}
                      onChange={(e) => setBusinessRatePct(Number(e.target.value))}
                      className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold"
                    >
                      <option value={5}>5%</option>
                      <option value={7}>7%</option>
                      <option value={9}>9%</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {tr('Аванс (%)', 'Аванс (%)')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="5"
                      value={businessDownPaymentPct}
                      onChange={(e) => setBusinessDownPaymentPct(Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
                      className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>
                {quoteResult.business579.eligible && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">{tr('Тіло фінансування', 'Тело финансирования')}:</span>
                      <span className="font-mono font-bold text-[#0d1f33] tabular-nums">
                        {quoteResult.business579.creditPrincipalUah.toLocaleString('uk-UA')} ₴
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">{tr('Щомісячний платіж', 'Ежемесячный платёж')}:</span>
                      <span className="font-mono font-extrabold text-[#1769aa] tabular-nums">
                        ~{quoteResult.business579.monthlyPaymentUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {paymentMode === 'cash' && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                {tr(
                  'Рахунок-фактура для ТОВ/ФОП (з ПДВ або без ПДВ), безготівковий розрахунок або оплата при відвантаженні.',
                  'Счёт-фактура для ООО/ФЛП (с НДС или без НДС), безналичный расчёт или оплата при отгрузке.',
                )}
              </div>
            )}
          </div>

          {/* Engineering Autonomy & PVGIS Payback Inputs */}
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#0d1f33]">
                <Sun className="w-4 h-4 text-amber-500" />
                {tr('Економіка СЕС (PVGIS) та автономність АКБ', 'Экономика СЭС (PVGIS) и автономия АКБ')}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {tr('Потужність СЕС (кВт)', 'Мощность СЭС (кВт)')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={manualSystemKw}
                  onChange={(e) => setManualSystemKw(e.target.value)}
                  placeholder={`${quoteResult.engineering.detectedSystemKw} (${tr('авто', 'авто')})`}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {tr('Ємність АКБ (кВт·год)', 'Ёмкость АКБ (кВт·ч)')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={manualBatteryKwh}
                  onChange={(e) => setManualBatteryKwh(e.target.value)}
                  placeholder={`${quoteResult.engineering.detectedBatteryKwh} (${tr('авто', 'авто')})`}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {tr('Навант. блекауту (Вт)', 'Нагр. блэкаута (Вт)')}
                </label>
                <input
                  type="number"
                  min="50"
                  step="50"
                  value={hourlyLoadW}
                  onChange={(e) => setHourlyLoadW(Math.max(50, Number(e.target.value) || 500))}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {tr('Споживання клієнта (кВт·год/міс)', 'Потребление клиента (кВт·ч/мес)')}
                </label>
                <input
                  type="number"
                  min="50"
                  step="50"
                  value={monthlyConsumptionKwh}
                  onChange={(e) => setMonthlyConsumptionKwh(Math.max(50, Number(e.target.value) || 600))}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {tr('Тариф (₴/кВт·год)', 'Тариф (₴/кВт·ч)')}
                </label>
                <input
                  type="number"
                  min="1"
                  max="35"
                  step="0.1"
                  value={tariffUah}
                  onChange={(e) => setTariffUah(Math.max(1, Number(e.target.value) || 4.32))}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-2.5">
                <div className="text-amber-900 font-bold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  {tr('Річна генерація', 'Годовая генерация')}
                </div>
                <div className="font-mono font-extrabold text-[#0d1f33] mt-0.5 tabular-nums">
                  {quoteResult.payback.annualGenKwh > 0
                    ? `~${quoteResult.payback.annualGenKwh.toLocaleString('uk-UA')} ${tr('кВт·год', 'кВт·ч')}`
                    : '—'}
                </div>
                <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                  {quoteResult.payback.annualSavingsUah > 0
                    ? `~${quoteResult.payback.monthlySavingsUah.toLocaleString('uk-UA')} ₴/${tr('міс', 'мес')}`
                    : tr('Додайте СЕС/кВт', 'Добавьте СЭС/кВт')}
                </div>
              </div>

              <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-2.5">
                <div className="text-[#1769aa] font-bold flex items-center gap-1">
                  <BatteryCharging className="w-3.5 h-3.5" />
                  {tr('Резерв батареї', 'Резерв батареи')}
                </div>
                <div className="font-mono font-extrabold text-[#0d1f33] mt-0.5 tabular-nums">
                  {quoteResult.engineering.effectiveBatteryKwh > 0
                    ? `${quoteResult.engineering.effectiveBatteryKwh} ${tr('кВт·год', 'кВт·ч')}`
                    : '—'}
                </div>
                <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                  {quoteResult.engineering.backupHours
                    ? `~${quoteResult.engineering.backupHours} ${tr('год при', 'ч при')} ${hourlyLoadW} ${tr('Вт', 'Вт')}`
                    : tr('Додайте АКБ', 'Добавьте АКБ')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
