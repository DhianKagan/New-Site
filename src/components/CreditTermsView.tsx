import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  BatteryCharging,
  BookOpen,
  Building2,
  Calculator,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Home,
  Landmark,
  Maximize2,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Table2,
  Zap,
} from 'lucide-react';
import type { ProductCategory } from '../types.ts';
import type { ExchangeRateDisplayMeta } from '../lib/currency.ts';
import {
  buildOschadbankSchedule,
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  OSCHAD_MAX_LOAN_UAH,
  OSCHAD_MAX_TERM_MONTHS,
  OSCHAD_MIN_LOAN_UAH,
  OSCHAD_UIRD_3M_DEFAULT_PCT,
} from '../lib/installment.ts';
import { VideoBackground } from './VideoBackground.tsx';
import { ExpandableDetailModal, type ExpandableDetailItem } from './ExpandableDetailModal.tsx';
import { TableZoomModal } from './TableZoomModal.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import { tr } from '../lib/i18n.ts';

interface CreditTermsViewProps {
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
  onBackHome: () => void;
  onNavigateShop: (cat?: ProductCategory | 'all') => void;
  onNavigatePaymentDelivery?: () => void;
  onOpenCalculator: () => void;
  onOpenLeadModal: (
    topic: string,
    estimatedTotalUsd?: number,
    placement?: 'hero' | 'sticky' | 'section' | 'footer',
    initialNotes?: string,
  ) => void;
}

export function CreditTermsView({
  usdUahRate,
  rateMeta: _rateMeta,
  onBackHome,
  onNavigateShop,
  onNavigatePaymentDelivery,
  onOpenCalculator,
  onOpenLeadModal,
}: CreditTermsViewProps) {
  const [amountUah, setAmountUah] = useState<number>(320_000);
  const [termMonths, setTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const [compensationPct, setCompensationPct] = useState<number>(0);
  const [expandedDetail, setExpandedDetail] = useState<ExpandableDetailItem | null>(null);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleTab, setScheduleTab] = useState<'years' | 'months'>('years');
  const [ratesModalOpen, setRatesModalOpen] = useState(false);

  const safeAmountUah = Number.isFinite(amountUah)
    ? Math.max(OSCHAD_MIN_LOAN_UAH, Math.min(2_000_000, Math.round(amountUah)))
    : OSCHAD_MIN_LOAN_UAH;

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: safeAmountUah,
        termMonths,
        stateCompensationPct: compensationPct,
      }),
    [safeAmountUah, termMonths, compensationPct],
  );

  const schedule = useMemo(
    () =>
      buildOschadbankSchedule({
        priceUah: safeAmountUah,
        termMonths,
        stateCompensationPct: compensationPct,
      }),
    [safeAmountUah, termMonths, compensationPct],
  );

  const businessSample = useMemo(
    () =>
      calculateBusiness579Financing({
        priceUah: Math.max(safeAmountUah, 600_000),
        termMonths: 60,
        annualRatePct: 7,
      }),
    [safeAmountUah],
  );

  const estUsdForLead =
    usdUahRate && usdUahRate > 0 ? Math.round(safeAmountUah / usdUahRate) : undefined;

  const openInvoiceLead = () =>
    onOpenLeadModal(
      `Рахунок-фактура Ощадбанк 0%: ${formatPlainUah(safeAmountUah)} (${termMonths} міс.)`,
      estUsdForLead,
      'section',
      [
        `${tr('Вартість системи', 'Стоимость системы')}: ${formatPlainUah(safeAmountUah)}`,
        `${tr('Строк', 'Срок')}: ${termMonths} міс.`,
        `${tr('Кредит банку', 'Кредит банка')}: ${formatPlainUah(creditPlan.creditPrincipalUah)}`,
        `${tr('Платіж у 1-й рік (0%)', 'Платёж в 1-й год (0%)')}: ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс`,
        creditPlan.overMaxLimit
          ? `${tr('Аванс понад 480к', 'Аванс свыше 480к')}: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );

  const rateTiers = useMemo(() => {
    const y1 = schedule.years.find((y) => y.year === 1);
    const y2 = schedule.years.find((y) => y.year === 2);
    const y3 = schedule.years.find((y) => y.year === 3);
    const y4 = schedule.years.find((y) => y.year >= 4);
    return [
      {
        id: 'y1',
        period: tr('1-й рік (міс. 1–12)', '1-й год (мес. 1–12)'),
        rate: '0%',
        rateTone: 'text-[#0d9488]',
        monthlyUah: creditPlan.year1MonthlyUah,
        shortNote: tr('Лише тіло кредиту без переплати', 'Только тело кредита без переплаты'),
        fullNote: tr(
          'У перші 12 місяців держава через ФРП повністю компенсує відсоткову ставку — ви сплачуєте виключно рівну частку тіла кредиту без відсотків.',
          'В первые 12 месяцев государство через ФРП полностью компенсирует процентную ставку — вы платите исключительно равную часть тела кредита без процентов.',
        ),
        range: y1
          ? `${formatPlainUah(y1.firstPaymentUah)} – ${formatPlainUah(y1.lastPaymentUah)}`
          : '—',
        interestTotal: y1 ? formatPlainUah(y1.totalInterestUah) : '0 ₴',
      },
      {
        id: 'y2',
        period: tr('2-й рік (міс. 13–24)', '2-й год (мес. 13–24)'),
        rate: '5%',
        rateTone: 'text-[#0b66b2]',
        monthlyUah: creditPlan.year2MonthlyUah,
        shortNote: tr('Пільгова ставка на залишок тіла', 'Льготная ставка на остаток тела'),
        fullNote: tr(
          'Починаючи з 13-го місяця діє знижена фіксована ставка 5% річних на залишок заборгованості за підтримки Фонду розвитку підприємництва (ФРП).',
          'Начиная с 13-го месяца действует сниженная фиксированная ставка 5% годовых на остаток задолженности при поддержке Фонда развития предпринимательства (ФРП).',
        ),
        range: y2
          ? `${formatPlainUah(y2.firstPaymentUah)} → ${formatPlainUah(y2.lastPaymentUah)}`
          : '—',
        interestTotal: y2 ? formatPlainUah(y2.totalInterestUah) : '0 ₴',
      },
      {
        id: 'y3',
        period: tr('3-й рік (міс. 25–36)', '3-й год (мес. 25–36)'),
        rate: '7%',
        rateTone: 'text-[#0b66b2]',
        monthlyUah: creditPlan.year3MonthlyUah,
        shortNote: tr('Фіксована ставка на залишок', 'Фиксированная ставка на остаток'),
        fullNote: tr(
          'З 25-го по 36-й місяць ставка фіксується на рівні 7% річних на зменшуваний залишок тіла. Щомісячний платіж плавно знижується разом із боргом.',
          'С 25-го по 36-й месяц ставка фиксируется на уровне 7% годовых на уменьшающийся остаток тела. Ежемесячный платёж плавно снижается вместе с долгом.',
        ),
        range: y3
          ? `${formatPlainUah(y3.firstPaymentUah)} → ${formatPlainUah(y3.lastPaymentUah)}`
          : '—',
        interestTotal: y3 ? formatPlainUah(y3.totalInterestUah) : '0 ₴',
      },
      {
        id: 'y4',
        period: tr('4+ рік (міс. 37–120)', '4+ год (мес. 37–120)'),
        rate: `UIRD 3м + 7%`,
        rateTone: 'text-[#07213e]',
        monthlyUah: creditPlan.year4PlusMonthlyUah,
        shortNote: tr(
          `~${creditPlan.year4PlusRatePct}% (UIRD ~${OSCHAD_UIRD_3M_DEFAULT_PCT}% + 7%)`,
          `~${creditPlan.year4PlusRatePct}% (UIRD ~${OSCHAD_UIRD_3M_DEFAULT_PCT}% + 7%)`,
        ),
        fullNote: tr(
          `З 4-го року застосовується плаваюча ставка UIRD 3м + 7% (орієнтовно ${creditPlan.year4PlusRatePct}% при індексі UIRD ~${OSCHAD_UIRD_3M_DEFAULT_PCT}%). Ставка переглядається кожні 3 місяці; дострокове погашення безкоштовне в будь-який момент.`,
          `С 4-го года применяется плавающая ставка UIRD 3м + 7% (ориентировочно ${creditPlan.year4PlusRatePct}% при индексе UIRD ~${OSCHAD_UIRD_3M_DEFAULT_PCT}%). Ставка пересматривается каждые 3 месяца; досрочное погашение бесплатно в любой момент.`,
        ),
        range: y4
          ? `${formatPlainUah(y4.firstPaymentUah)} → ${formatPlainUah(y4.lastPaymentUah)}`
          : '—',
        interestTotal: y4
          ? formatPlainUah(
              schedule.years
                .filter((y) => y.year >= 4)
                .reduce((acc, y) => acc + y.totalInterestUah, 0),
            )
          : '0 ₴',
      },
    ];
  }, [creditPlan, schedule.years]);

  const openRateTierModal = (tier: (typeof rateTiers)[number]) =>
    setExpandedDetail({
      kicker: tr('Поетапна ставка · КМУ №673', 'Поэтапная ставка · КМУ №673'),
      title: tier.period,
      badge: `${tier.rate}`,
      summary: tier.fullNote,
      specs: [
        {
          label: tr('Сума системи', 'Сумма системы'),
          value: formatPlainUah(safeAmountUah),
        },
        {
          label: tr('Строк кредиту', 'Срок кредита'),
          value: `${termMonths} ${tr('міс.', 'мес.')}`,
        },
        {
          label: tr('Середній платіж / міс.', 'Средний платёж / мес.'),
          value: tier.monthlyUah > 0 ? formatPlainUah(tier.monthlyUah) : tr('Не застосовується', 'Не применяется'),
        },
        {
          label: tr('Діапазон платежів', 'Диапазон платежей'),
          value: tier.range,
        },
        {
          label: tr('Нараховані % за період', 'Начисленные % за период'),
          value: tier.interestTotal,
        },
      ],
      primaryAction: {
        label: tr('Відкрити повний графік платежів', 'Открыть полный график платежей'),
        onClick: () => setScheduleModalOpen(true),
      },
      secondaryAction: {
        label: tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру'),
        onClick: openInvoiceLead,
      },
    });

  return (
    <div>
      {/* Banner Header */}
      <section className="ec-banner text-[#07213e] break-words hyphens-none">
        <div className="ec-container space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b66b2]/10 border border-[#0b66b2]/20 px-3 py-1 text-xs font-extrabold text-[#0b66b2]">
              <Landmark className="w-3.5 h-3.5 shrink-0" />
              {tr(
                'Державна програма Ощадбанк · Постанова КМУ №673 (ФРП)',
                'Государственная программа Ощадбанк · Постановление КМУ №673 (ФРП)',
              )}
            </span>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="max-w-3xl">
              <h1 className="text-[clamp(1.35rem,4.8vw,2.15rem)] font-extrabold text-[#07213e] leading-tight mb-2">
                {tr('Умови розстрочки та кредиту', 'Условия рассрочки и кредита')}
              </h1>
              <p className="text-sm sm:text-[15px] text-[#1c3d5e] font-medium leading-relaxed">
                {tr(
                  'Енергонезалежність тут і зараз без накопичення всієї суми: купуйте сонячні електростанції, гібридні інвертори та акумулятори LiFePO4 потужністю 1–10 кВт за держпрограмою Ощадбанку «Моя енергонезалежність» — від 10 000 до 480 000 ₴ під 0% у 1-й рік на строк до 120 місяців.',
                  'Энергонезависимость здесь и сейчас без накопления всей суммы: приобретайте солнечные электростанции, гибридные инверторы и аккумуляторы LiFePO4 мощностью 1–10 кВт по госпрограмме Ощадбанка «Моя энергонезависимость» — от 10 000 до 480 000 ₴ под 0% в 1-й год на срок до 120 месяцев.',
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onOpenLeadModal(
                    tr('Заявка на держрозстрочку Ощадбанк 0%', 'Заявка на госрассрочку Ощадбанк 0%'),
                    estUsdForLead,
                    'section',
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <Zap className="w-4 h-4 shrink-0" />
                {tr('Подати заявку на 0%', 'Подать заявку на 0%')}
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onOpenCalculator}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/90 hover:bg-white border border-sky-300 text-[#0b66b2] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Calculator className="w-4 h-4 shrink-0" />
                {tr('Калькулятор окупності СЕС', 'Калькулятор окупаемости СЭС')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area with Subtle Blue-Tinted Video Background */}
      <section className="relative overflow-hidden isolate ec-section">
        <VideoBackground position="absolute" tone="light" tint="daylight" start={20} end={36} brightness={0.55} />
        <div className="relative ec-container space-y-8 break-words hyphens-none">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {[
              {
                label: tr('Сума державного кредиту', 'Сумма государственного кредита'),
                value: tr('10 000 – 480 000 ₴', '10 000 – 480 000 ₴'),
                sub: tr('Якщо система дорожча — різниця авансом', 'Если система дороже — разница авансом'),
              },
              {
                label: tr('Строк фінансування', 'Срок финансирования'),
                value: tr('12 – 120 місяців', '12 – 120 месяцев'),
                sub: tr('Дострокове погашення — без комісій 0%', 'Досрочное погашение — без комиссий 0%'),
              },
              {
                label: tr('Пільгова ставка 1-го року', 'Льготная ставка 1-го года'),
                value: tr('0% річних (міс. 1–12)', '0% годовых (мес. 1–12)'),
                sub: tr('Далі 5% (2-й р.) → 7% (3-й р.) → UIRD 3м+7%', 'Далее 5% (2-й г.) → 7% (3-й г.) → UIRD 3м+7%'),
              },
              {
                label: tr('Забезпечення та разова комісія', 'Обеспечение и разовая комиссия'),
                value: tr('Без застави · 1.5%', 'Без залога · 1.5%'),
                sub: tr('Безготівково за рахунком-фактурою', 'Безналично по счёту-фактуре'),
              },
            ].map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Держпрограма Ощадбанк · КМУ №673', 'Госпрограмма Ощадбанк · КМУ №673'),
                    title: kpi.label,
                    badge: kpi.value,
                    summary: kpi.sub,
                    primaryAction: {
                      label: tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру'),
                      onClick: () =>
                        onOpenLeadModal(
                          tr('Заявка на держрозстрочку Ощадбанк 0%', 'Заявка на госрассрочку Ощадбанк 0%'),
                          estUsdForLead,
                          'section',
                        ),
                    },
                  })
                }
                className="group ec-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between text-left hover:shadow-lg hover:border-[#0b66b2]/60 transition-all cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <span className="text-[11px] font-bold text-[#0b66b2]">{kpi.label}</span>
                  <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 transition-colors" aria-hidden="true" />
                </div>
                <div className="font-mono text-base sm:text-lg font-extrabold text-[#07213e] tabular-nums leading-snug">
                  {kpi.value}
                </div>
                <div className="text-[11.5px] text-[#1c3d5e] font-medium mt-1.5 leading-snug">{kpi.sub}</div>
              </button>
            ))}
          </div>

          {/* Interactive Oschadbank Credit Simulator */}
          <div className="rounded-3xl bg-gradient-to-br from-[#062144]/95 via-[#0a366a]/95 to-[#062144]/95 border border-sky-300/30 shadow-2xl p-5 sm:p-7 text-white">
            <div className="pb-5 border-b border-sky-200/15">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#fbbf24] mb-1">
                <Calculator className="w-3.5 h-3.5" />
                {tr('Калькулятор графіка платежів за умовами Ощадбанку', 'Калькулятор графика платежей по условиям Ощадбанка')}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                {tr('Розрахуйте щомісячний платіж під 0% на 12–120 міс.', 'Рассчитайте ежемесячный платёж под 0% на 12–120 мес.')}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 space-y-5">
                <SliderNumberField
                  id="credit-terms-amount-input"
                  label={tr('Вартість обладнання з монтажем', 'Стоимость оборудования с монтажом')}
                  unit="₴"
                  min={OSCHAD_MIN_LOAN_UAH}
                  max={2000000}
                  sliderMin={OSCHAD_MIN_LOAN_UAH}
                  sliderMax={1000000}
                  step={5000}
                  value={safeAmountUah}
                  onChange={setAmountUah}
                  variant="dark"
                  minLabel="10 000 ₴"
                  midLabel={`480 000 ₴ (${tr('ліміт позики', 'лимит займа')})`}
                  maxLabel="1 000 000 ₴"
                />

                <SliderNumberField
                  id="credit-terms-months-input"
                  label={tr('Строк кредитування', 'Срок кредитования')}
                  unit={tr('міс', 'мес')}
                  min={12}
                  max={120}
                  step={6}
                  value={termMonths}
                  onChange={setTermMonths}
                  variant="dark"
                  minLabel={`12 ${tr('міс', 'мес')}`}
                  midLabel={`60 ${tr('міс', 'мес')}`}
                  maxLabel={`120 ${tr('міс', 'мес')}`}
                />

                <SliderNumberField
                  id="credit-terms-compensation-input"
                  label={tr('Додаткова держкомпенсація тіла', 'Дополнительная госкомпенсация тела')}
                  unit="%"
                  min={0}
                  max={50}
                  step={5}
                  value={compensationPct}
                  onChange={setCompensationPct}
                  variant="dark"
                  minLabel="0%"
                  midLabel="25%"
                  maxLabel="50%"
                />
              </div>

              {/* Output Breakdown */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {rateTiers.map((tier, idx) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => openRateTierModal(tier)}
                      className={`group rounded-xl bg-white/10 hover:bg-white/16 border ${
                        idx === 0
                          ? 'border-emerald-300/40 hover:border-emerald-300/80'
                          : 'border-sky-200/20 hover:border-sky-200/55'
                      } p-3 text-left transition-all cursor-pointer`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span
                          className={`text-[10.5px] font-bold ${
                            idx === 0 ? 'text-emerald-300' : 'text-sky-200'
                          }`}
                        >
                          {idx === 0
                            ? tr('1-й рік · 0%', '1-й год · 0%')
                            : idx === 1
                              ? tr('2-й рік · 5%', '2-й год · 5%')
                              : idx === 2
                                ? tr('3-й рік · 7%', '3-й год · 7%')
                                : tr(
                                    `4+ рік · ${creditPlan.year4PlusRatePct}%`,
                                    `4+ год · ${creditPlan.year4PlusRatePct}%`,
                                  )}
                        </span>
                        <Maximize2
                          className="w-3 h-3 text-sky-200/45 group-hover:text-white shrink-0 mt-0.5 transition-colors"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums mt-0.5">
                        {tier.monthlyUah > 0 ? formatPlainUah(tier.monthlyUah) : '—'}
                      </div>
                      <div className="text-[10px] text-sky-200/80">
                        {idx === 0
                          ? tr('на місяць', 'в месяц')
                          : idx === 3
                            ? `UIRD 3м (${OSCHAD_UIRD_3M_DEFAULT_PCT}%) + 7%`
                            : tr('середній міс.', 'средний мес.')}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="rounded-2xl bg-[#041731]/75 border border-sky-200/20 p-2 grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Структура фінансування', 'Структура финансирования'),
                        title: tr('Тіло кредиту в банку', 'Тело кредита в банке'),
                        badge: formatPlainUah(creditPlan.creditPrincipalUah),
                        summary: tr(
                          `Державна програма фінансує до ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)} на одне домогосподарство. Для обраної вартості ${formatPlainUah(safeAmountUah)} банк перераховує постачальнику ${formatPlainUah(creditPlan.creditPrincipalUah)}.`,
                          `Государственная программа финансирует до ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)} на одно домохозяйство. Для выбранной стоимости ${formatPlainUah(safeAmountUah)} банк перечисляет поставщику ${formatPlainUah(creditPlan.creditPrincipalUah)}.`,
                        ),
                        specs: [
                          { label: tr('Вартість системи', 'Стоимость системы'), value: formatPlainUah(safeAmountUah) },
                          { label: tr('Тіло кредиту', 'Тело кредита'), value: formatPlainUah(creditPlan.creditPrincipalUah) },
                          ...(compensationPct > 0
                            ? [
                                {
                                  label: tr(`Компенсація тіла (${compensationPct}%)`, `Компенсация тела (${compensationPct}%)`),
                                  value: `-${formatPlainUah(creditPlan.stateCompensationAmountUah)}`,
                                },
                                {
                                  label: tr('До погашення клієнтом', 'К погашению клиентом'),
                                  value: formatPlainUah(creditPlan.netPrincipalAfterCompensationUah),
                                },
                              ]
                            : []),
                          { label: tr('Строк', 'Срок'), value: `${termMonths} ${tr('міс.', 'мес.')}` },
                        ],
                        primaryAction: {
                          label: tr('Відкрити детальний графік', 'Открыть подробный график'),
                          onClick: () => setScheduleModalOpen(true),
                        },
                      })
                    }
                    className="group rounded-xl p-2.5 text-left hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1 text-sky-200/75">
                      <span>{tr('Тіло кредиту в банку', 'Тело кредита в банке')}</span>
                      <Maximize2 className="w-3 h-3 text-sky-200/40 group-hover:text-white shrink-0 transition-colors" aria-hidden="true" />
                    </div>
                    <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                      {formatPlainUah(creditPlan.creditPrincipalUah)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Одноразовий платіж при видачі', 'Разовый платёж при выдаче'),
                        title: tr('Разова комісія банку 1.5%', 'Разовая комиссия банка 1.5%'),
                        badge: formatPlainUah(creditPlan.oneTimeCommissionUah),
                        summary: tr(
                          `Сплачується один раз власними коштами в момент видачі кредиту: 1.5% × ${formatPlainUah(creditPlan.creditPrincipalUah)} = ${formatPlainUah(creditPlan.oneTimeCommissionUah)}. Комісія не нараховується на суму власного авансу понад 480 000 ₴.`,
                          `Оплачивается один раз собственными средствами в момент выдачи кредита: 1.5% × ${formatPlainUah(creditPlan.creditPrincipalUah)} = ${formatPlainUah(creditPlan.oneTimeCommissionUah)}. Комиссия не начисляется на сумму собственного аванса свыше 480 000 ₴.`,
                        ),
                        specs: [
                          { label: tr('База нарахування', 'База начисления'), value: formatPlainUah(creditPlan.creditPrincipalUah) },
                          { label: tr('Ставка разової комісії', 'Ставка разовой комиссии'), value: '1.5%' },
                          { label: tr('Сума комісії', 'Сумма комиссии'), value: formatPlainUah(creditPlan.oneTimeCommissionUah) },
                          { label: tr('Штраф за дострокове закриття', 'Штраф за досрочное закрытие'), value: '0 ₴ (0%)' },
                        ],
                      })
                    }
                    className="group rounded-xl p-2.5 text-left hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1 text-sky-200/75">
                      <span>{tr('Разова комісія 1.5%', 'Разовая комиссия 1.5%')}</span>
                      <Maximize2 className="w-3 h-3 text-sky-200/40 group-hover:text-white shrink-0 transition-colors" aria-hidden="true" />
                    </div>
                    <div className="font-mono text-sm font-extrabold text-white tabular-nums mt-0.5">
                      {formatPlainUah(creditPlan.oneTimeCommissionUah)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Власний внесок клієнта', 'Собственный взнос клиента'),
                        title: creditPlan.overMaxLimit
                          ? tr('Доплата понад ліміт 480 000 ₴', 'Доплата свыше лимита 480 000 ₴')
                          : tr('Обов’язковий аванс не потрібен', 'Обязательный аванс не требуется'),
                        badge: creditPlan.overMaxLimit
                          ? formatPlainUah(creditPlan.overLimitDownPaymentUah)
                          : '0 ₴',
                        summary: creditPlan.overMaxLimit
                          ? tr(
                              `Вартість комплекту (${formatPlainUah(safeAmountUah)}) перевищує ліміт держкредиту (${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}). Банк фінансує ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}, а різницю ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} ви сплачуєте постачальнику власними коштами.`,
                              `Стоимость комплекта (${formatPlainUah(safeAmountUah)}) превышает лимит госкредита (${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}). Банк финансирует ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}, а разницу ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} вы оплачиваете поставщику собственными средствами.`,
                            )
                          : tr(
                              `Вартість системи (${formatPlainUah(safeAmountUah)}) повністю вкладається в ліміт ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}. У вас залишається ще ${formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah))} запасу — можна додати монтаж або додаткову АКБ.`,
                              `Стоимость системы (${formatPlainUah(safeAmountUah)}) полностью укладывается в лимит ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}. У вас остаётся ещё ${formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah))} запаса — можно добавить монтаж или дополнительную АКБ.`,
                            ),
                        specs: [
                          { label: tr('Вартість системи', 'Стоимость системы'), value: formatPlainUah(safeAmountUah) },
                          { label: tr('Ліміт Ощадбанку', 'Лимит Ощадбанка'), value: formatPlainUah(OSCHAD_MAX_LOAN_UAH) },
                          {
                            label: creditPlan.overMaxLimit
                              ? tr('Власний внесок', 'Собственный взнос')
                              : tr('Запас ліміту', 'Запас лимита'),
                            value: creditPlan.overMaxLimit
                              ? formatPlainUah(creditPlan.overLimitDownPaymentUah)
                              : formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah)),
                          },
                        ],
                        primaryAction: {
                          label: tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру'),
                          onClick: openInvoiceLead,
                        },
                      })
                    }
                    className="group rounded-xl p-2.5 text-left hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1 text-sky-200/75">
                      <span>
                        {creditPlan.overMaxLimit
                          ? tr('Власний внесок > 480 000 ₴', 'Собственный взнос > 480 000 ₴')
                          : tr('Обов’язковий аванс', 'Обязательный аванс')}
                      </span>
                      <Maximize2 className="w-3 h-3 text-sky-200/40 group-hover:text-white shrink-0 transition-colors" aria-hidden="true" />
                    </div>
                    <div
                      className={`font-mono text-sm font-extrabold tabular-nums mt-0.5 ${
                        creditPlan.overMaxLimit ? 'text-[#fbbf24]' : 'text-emerald-300'
                      }`}
                    >
                      {creditPlan.overMaxLimit
                        ? formatPlainUah(creditPlan.overLimitDownPaymentUah)
                        : '0 ₴'}
                    </div>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-sky-100/85 space-y-0.5 max-w-xl">
                    <div>
                      {tr(
                        `Нараховані відсотки за весь строк (${termMonths} міс.):`,
                        `Начисленные проценты за весь срок (${termMonths} мес.):`,
                      )}{' '}
                      <strong className="font-mono text-white">~{formatPlainUah(creditPlan.totalInterestUah)}</strong>
                      {compensationPct > 0 && (
                        <span className="text-emerald-300 ml-2">
                          ({tr('компенсація тіла:', 'компенсация тела:')} -{formatPlainUah(creditPlan.stateCompensationAmountUah)})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-sky-200/70">
                      {tr(
                        'Порада: можна оформити 120 міс. для мінімального обов’язкового платежу і погасити достроково за 1–3 роки без штрафів.',
                        'Совет: можно оформить 120 мес. для минимального обязательного платежа и погасить досрочно за 1–3 года без штрафов.',
                      )}
                    </div>
                    <div className="text-[11px] text-amber-200/90">
                      {tr(
                        'Монтажні роботи та додаткове обладнання (визначаються після виїзду спеціаліста) також можна включити в кредит, якщо загальна сума не перевищує 480 000 ₴.',
                        'Монтажные работы и дополнительное оборудование (определяются после выезда специалиста) также можно включить в кредит, если общая сумма не превышает 480 000 ₴.',
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScheduleModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 border border-sky-200/35 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Table2 className="w-4 h-4 shrink-0 text-sky-200" />
                      {tr('Детальний графік платежів', 'Подробный график платежей')}
                    </button>

                    <button
                      type="button"
                      onClick={openInvoiceLead}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#fbbf24] text-[#07213e] text-xs font-extrabold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру')}
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Stepped Interest Rate Schedule & Limits */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <article className="lg:col-span-7 ec-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 text-[#0b66b2] min-w-0">
                    <Percent className="w-4.5 h-4.5 shrink-0" />
                    <h2 className="text-base sm:text-lg font-extrabold text-[#07213e]">
                      {tr('Поетапна ставка та умови погашення (Ощадбанк)', 'Поэтапная ставка и условия погашения (Ощадбанк)')}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRatesModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0b66b2]/30 bg-white/90 hover:bg-sky-50 px-2.5 py-1.5 text-[11.5px] font-extrabold text-[#0b66b2] transition-colors cursor-pointer shrink-0"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    {tr('Розгорнути', 'Развернуть')}
                  </button>
                </div>
                <p className="text-xs sm:text-[13px] text-[#1c3d5e] font-medium leading-snug mb-3">
                  {tr(
                    'Натисніть на рядок для детального розрахунку або розгорніть таблицю у великому вікні.',
                    'Нажмите на строку для подробного расчёта или разверните таблицу в большом окне.',
                  )}
                </p>

                <div className="overflow-x-auto rounded-xl border border-sky-200/80 bg-white/90">
                  <table className="w-full text-left text-[11.5px] leading-snug">
                    <thead className="bg-sky-50/95 text-[#07213e] border-b border-sky-200/80">
                      <tr>
                        <th className="py-2 px-2.5 font-extrabold sticky left-0 bg-sky-50/95 z-10">
                          {tr('Період', 'Период')}
                        </th>
                        <th className="py-2 px-2.5 font-extrabold whitespace-nowrap">
                          {tr('Ставка', 'Ставка')}
                        </th>
                        <th className="py-2 px-2.5 font-extrabold whitespace-nowrap">
                          {tr('Ваш платіж/міс', 'Ваш платёж/мес')}
                        </th>
                        <th className="py-2 px-2.5 font-extrabold">
                          {tr('Особливість', 'Особенность')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100 text-[#1c3d5e]">
                      {rateTiers.map((tier) => (
                        <tr
                          key={tier.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openRateTierModal(tier)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openRateTierModal(tier);
                            }
                          }}
                          className="group hover:bg-sky-50/90 focus-visible:bg-sky-50/90 focus-visible:outline-none cursor-pointer transition-colors"
                        >
                          <td className="py-2 px-2.5 font-bold text-[#07213e] sticky left-0 bg-white/95 group-hover:bg-sky-50/95 z-10 whitespace-nowrap">
                            {tier.period}
                          </td>
                          <td className={`py-2 px-2.5 font-mono font-extrabold whitespace-nowrap ${tier.rateTone}`}>
                            {tier.rate}
                          </td>
                          <td className="py-2 px-2.5 font-mono font-extrabold text-[#07213e] tabular-nums whitespace-nowrap">
                            {tier.monthlyUah > 0 ? formatPlainUah(tier.monthlyUah) : '—'}
                          </td>
                          <td className="py-2 px-2.5">{tier.shortNote}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Споживча інформація · КМУ №673', 'Потребительская информация · КМУ №673'),
                    title: tr('Реальна річна процентна ставка (РРПС)', 'Реальная годовая процентная ставка (РРПС)'),
                    badge: tr('до ~25.52% (на 120 міс.)', 'до ~25.52% (на 120 мес.)'),
                    summary: tr(
                      'Орієнтовна РРПС при максимальному строку 120 місяців становить до ~25.52% (враховуючи разову комісію 1.5% і плаваючу ставку UIRD 3м + 7% з 4-го року). Якщо закрити кредит за 12–36 місяців, фактична переплата суттєво менша, адже дострокове погашення безкоштовне.',
                      'Ориентировочная РРПС при максимальном сроке 120 месяцев составляет до ~25.52% (с учётом разовой комиссии 1.5% и плавающей ставки UIRD 3м + 7% с 4-го года). При досрочном закрытии за 12–36 месяцев фактическая переплата заметно ниже, так как досрочное погашение бесплатно.',
                    ),
                    specs: [
                      { label: tr('Обраний строк', 'Выбранный срок'), value: `${termMonths} ${tr('міс.', 'мес.')}` },
                      { label: tr('Сума відсотків (оцінка)', 'Сумма процентов (оценка)'), value: `~${formatPlainUah(creditPlan.totalInterestUah)}` },
                      { label: tr('Разова комісія (1.5%)', 'Разовая комиссия (1.5%)'), value: formatPlainUah(creditPlan.oneTimeCommissionUah) },
                      { label: tr('Разом банку за весь строк', 'Итого банку за весь срок'), value: `~${formatPlainUah(creditPlan.totalPaidBankUah)}` },
                    ],
                    primaryAction: {
                      label: tr('Дивитися графік по місяцях', 'Смотреть график по месяцам'),
                      onClick: () => {
                        setScheduleTab('months');
                        setScheduleModalOpen(true);
                      },
                    },
                  })
                }
                className="group mt-3 w-full text-left rounded-xl bg-sky-50/90 hover:bg-sky-50 border border-sky-200/80 hover:border-[#0b66b2]/50 p-3 text-xs text-[#1c3d5e] leading-snug transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <strong className="text-[#07213e]">
                      {tr('Реальна річна процентна ставка (РРПС):', 'Реальная годовая процентная ставка (РРПС):')}
                    </strong>{' '}
                    {tr(
                      'до ~25.52% на максимальному строку 120 міс. (з комісією 1.5%). При достроковому погашенні переплата значно нижча.',
                      'до ~25.52% на максимальном сроке 120 мес. (с комиссией 1.5%). При досрочном погашении переплата значительно ниже.',
                    )}
                  </div>
                  <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 mt-0.5 transition-colors" aria-hidden="true" />
                </div>
              </button>
            </article>

            <article className="lg:col-span-5 ec-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-3.5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#0b66b2]">
                    <Banknote className="w-5 h-5 shrink-0" />
                    <h2 className="text-base sm:text-lg font-extrabold text-[#07213e]">
                      {tr('Ліміт 480 000 ₴ та доплата авансом', 'Лимит 480 000 ₴ и доплата авансом')}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Розрахунок для вашої суми', 'Расчёт для вашей суммы'),
                        title: tr('Ліміт 480 000 ₴ та розподіл оплати', 'Лимит 480 000 ₴ и распределение оплаты'),
                        badge: formatPlainUah(safeAmountUah),
                        summary: creditPlan.overMaxLimit
                          ? tr(
                              `При вартості ${formatPlainUah(safeAmountUah)} Ощадбанк фінансує рівно ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}, а залишок ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} сплачується напряму постачальнику (Energo Comfort).`,
                              `При стоимости ${formatPlainUah(safeAmountUah)} Ощадбанк финансирует ровно ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)}, а остаток ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} оплачивается напрямую поставщику (Energo Comfort).`,
                            )
                          : tr(
                              `Ваша поточна сума (${formatPlainUah(safeAmountUah)}) повністю покривається кредитом без авансу. Доступний резерв ліміту: ${formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah))}.`,
                              `Ваша текущая сумма (${formatPlainUah(safeAmountUah)}) полностью покрывается кредитом без аванса. Доступный резерв лимита: ${formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah))}.`,
                            ),
                        specs: [
                          { label: tr('Мінімум / максимум банку', 'Минимум / максимум банка'), value: '10 000 – 480 000 ₴' },
                          { label: tr('Вартість системи', 'Стоимость системы'), value: formatPlainUah(safeAmountUah) },
                          { label: tr('Фінансує банк', 'Финансирует банк'), value: formatPlainUah(creditPlan.creditPrincipalUah) },
                          {
                            label: tr('Власний аванс', 'Собственный аванс'),
                            value: creditPlan.overMaxLimit
                              ? formatPlainUah(creditPlan.overLimitDownPaymentUah)
                              : '0 ₴',
                          },
                          { label: tr('Разова комісія 1.5%', 'Разовая комиссия 1.5%'), value: formatPlainUah(creditPlan.oneTimeCommissionUah) },
                        ],
                        primaryAction: {
                          label: tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру'),
                          onClick: openInvoiceLead,
                        },
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0b66b2]/30 bg-white/90 hover:bg-sky-50 px-2 py-1 text-[11px] font-extrabold text-[#0b66b2] transition-colors cursor-pointer shrink-0"
                  >
                    <Maximize2 className="w-3 h-3" />
                    {tr('Деталі', 'Детали')}
                  </button>
                </div>

                <p className="text-xs sm:text-[13px] text-[#1c3d5e] leading-snug">
                  {tr(
                    `Максимум на одне домогосподарство — ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)} без застави (від ${formatPlainUah(OSCHAD_MIN_LOAN_UAH)}). Початковий внесок — від 0%.`,
                    `Максимум на одно домохозяйство — ${formatPlainUah(OSCHAD_MAX_LOAN_UAH)} без залога (от ${formatPlainUah(OSCHAD_MIN_LOAN_UAH)}). Первоначальный взнос — от 0%.`,
                  )}
                </p>

                <button
                  type="button"
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Розподіл вашого замовлення', 'Распределение вашего заказа'),
                      title: creditPlan.overMaxLimit
                        ? tr('Як розподіляється оплата > 480 000 ₴', 'Как распределяется оплата > 480 000 ₴')
                        : tr('Замовлення повністю в межах ліміту', 'Заказ полностью в пределах лимита'),
                      badge: formatPlainUah(safeAmountUah),
                      summary: tr(
                        `Приклад для обраної вами суми ${formatPlainUah(safeAmountUah)}: банк сплачує ${formatPlainUah(creditPlan.creditPrincipalUah)} безготівково за рахунком-фактурою, а клієнт доплачує ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} власними коштами (+ разова комісія ${formatPlainUah(creditPlan.oneTimeCommissionUah)}).`,
                        `Пример для выбранной вами суммы ${formatPlainUah(safeAmountUah)}: банк оплачивает ${formatPlainUah(creditPlan.creditPrincipalUah)} безналично по счёту-фактуре, а клиент доплачивает ${formatPlainUah(creditPlan.overLimitDownPaymentUah)} собственными средствами (+ разовая комиссия ${formatPlainUah(creditPlan.oneTimeCommissionUah)}).`,
                      ),
                      primaryAction: {
                        label: tr('Замовити рахунок-фактуру', 'Заказать счёт-фактуру'),
                        onClick: openInvoiceLead,
                      },
                    })
                  }
                  className="group w-full text-left rounded-xl bg-white/90 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2]/60 p-3 space-y-1.5 text-xs text-[#1c3d5e] transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 font-extrabold text-[#07213e]">
                    <span>
                      {tr('Розподіл для вашої суми:', 'Распределение для вашей суммы:')}{' '}
                      <span className="font-mono text-[#0b66b2]">{formatPlainUah(safeAmountUah)}</span>
                    </span>
                    <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 transition-colors" aria-hidden="true" />
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-0.5 font-mono text-[12px]">
                    <div className="rounded-lg bg-sky-50/90 px-2.5 py-1.5">
                      <div className="font-sans text-[10.5px] font-semibold text-[#355675]">
                        {tr('Банк фінансує', 'Банк финансирует')}
                      </div>
                      <div className="font-extrabold text-[#07213e] tabular-nums">
                        {formatPlainUah(creditPlan.creditPrincipalUah)}
                      </div>
                    </div>
                    <div
                      className={`rounded-lg px-2.5 py-1.5 ${
                        creditPlan.overMaxLimit ? 'bg-amber-50' : 'bg-emerald-50/85'
                      }`}
                    >
                      <div className="font-sans text-[10.5px] font-semibold text-[#355675]">
                        {creditPlan.overMaxLimit
                          ? tr('Аванс клієнта', 'Аванс клиента')
                          : tr('Запас ліміту', 'Запас лимита')}
                      </div>
                      <div
                        className={`font-extrabold tabular-nums ${
                          creditPlan.overMaxLimit ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {creditPlan.overMaxLimit
                          ? formatPlainUah(creditPlan.overLimitDownPaymentUah)
                          : formatPlainUah(Math.max(0, OSCHAD_MAX_LOAN_UAH - safeAmountUah))}
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              <ul className="space-y-1.5 text-xs text-[#1c3d5e] border-t border-sky-200/75 pt-3">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[#07213e]">{tr('Комісія 1.5%', 'Комиссия 1.5%')}</strong>{' '}
                    {tr('від виданого кредиту сплачується при видачі.', 'от выданного кредита оплачивается при выдаче.')}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[#07213e]">{tr('Безготівковий розрахунок', 'Безналичный расчёт')}</strong>{' '}
                    {tr('на офіційний рахунок Energo Comfort.', 'на официальный счёт Energo Comfort.')}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[#07213e]">{tr('Без нав’язаних послуг', 'Без навязанных услуг')}</strong>{' '}
                    {tr('та примусового страхування.', 'и принудительного страхования.')}
                  </span>
                </li>
              </ul>
            </article>
          </div>

          {/* Equipment Packages Covered */}
          <div className="ec-glass-card rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wide text-[#0b66b2] mb-1">
                  {tr('Дозволені комплектації (1–10 кВт)', 'Разрешённые комплектации (1–10 кВт)')}
                </div>
                <h2 className="text-xl font-extrabold text-[#07213e]">
                  {tr('Яке обладнання фінансується за програмою Ощадбанку', 'Какое оборудование финансируется по программе Ощадбанка')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateShop('kits')}
                className="text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
              >
                {tr('Підібрати в каталозі →', 'Подобрать в каталоге →')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="relative rounded-xl bg-white/85 border border-sky-200/80 hover:border-[#0b66b2] p-4 flex flex-col justify-between transition-colors">
                <div>
                  <div className="flex items-center gap-2 text-[#0b66b2] font-extrabold text-sm mb-2">
                    <Zap className="w-4 h-4 shrink-0" />
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Дозволені комплектації 1–10 кВт', 'Разрешённые комплектации 1–10 кВт'),
                          title: tr('Пакет G — Генерація (резервна)', 'Пакет G — Генерация (резервная)'),
                          summary: tr(
                            'Дизельні, бензинові, газові або двопаливні генератори електроенергії для автономного живлення домогосподарства, у т.ч. разом із монтажними матеріалами та проєктом.',
                            'Дизельные, бензиновые, газовые или двухтопливные генераторы электроэнергии для автономного питания домохозяйства, в т.ч. с монтажными материалами.',
                          ),
                          primaryAction: {
                            label: tr('Комплектуючі й автоматика', 'Комплектующие и автоматика'),
                            onClick: () => onNavigateShop('parts'),
                          },
                        })
                      }
                      className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                    >
                      {tr('Пакет G — Генерація (резервна)', 'Пакет G — Генерация (резервная)')}
                    </button>
                  </div>
                  <p className="text-xs text-[#1c3d5e] leading-relaxed">
                    {tr(
                      'Дизельні, бензинові, газові або двопаливні генератори електроенергії для автономного живлення домогосподарства, у т.ч. разом із монтажними матеріалами та проєктом.',
                      'Дизельные, бензиновые, газовые или двухтопливные генераторы электроэнергии для автономного питания домохозяйства, в т.ч. с монтажными материалами.',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateShop('parts')}
                  className="relative z-10 mt-3 text-left text-xs font-bold text-[#0b66b2] hover:underline cursor-pointer"
                >
                  {tr('Комплектуючі й автоматика →', 'Комплектующие и автоматика →')}
                </button>
              </div>

              <div className="relative rounded-xl bg-white/95 border-2 border-[#0b66b2]/35 hover:border-[#0b66b2] p-4 flex flex-col justify-between shadow-sm transition-colors">
                <div>
                  <div className="flex items-center gap-2 text-[#0b66b2] font-extrabold text-sm mb-2">
                    <Sun className="w-4 h-4 shrink-0 text-[#f59e0b]" />
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Основний сценарій Energo Comfort', 'Основной сценарий Energo Comfort'),
                          title: tr('Пакет GB — СЕС / ВЕС + Гібрид + АКБ', 'Пакет GB — СЭС / ВЭС + Гибрид + АКБ'),
                          summary: tr(
                            'Сонячні фотоелектричні або вітрові установки потужністю 1–10 кВт у комплекті з гібридним інвертором (Deye, SolaX, Solis), акумуляторами LiFePO4, системою кріплень, захисту та монтажем під ключ.',
                            'Солнечные или ветровые установки мощностью 1–10 кВт в комплекте с гибридным инвертором (Deye, SolaX, Solis), аккумуляторами LiFePO4, креплениями, защитой и монтажом под ключ.',
                          ),
                          primaryAction: {
                            label: tr('Готові комплекти СЕС', 'Готовые комплекты СЭС'),
                            onClick: () => onNavigateShop('kits'),
                          },
                        })
                      }
                      className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                    >
                      {tr('Пакет GB — СЕС / ВЕС + Гібрид + АКБ', 'Пакет GB — СЭС / ВЭС + Гибрид + АКБ')}
                    </button>
                  </div>
                  <p className="text-xs text-[#1c3d5e] leading-relaxed">
                    {tr(
                      'Основний сценарій Energo Comfort: сонячні фотоелектричні або вітрові установки потужністю 1–10 кВт у комплекті з гібридним інвертором (Deye, SolaX, Solis), акумуляторами LiFePO4, системою кріплень, захисту та монтажем під ключ.',
                      'Основной сценарий Energo Comfort: солнечные или ветровые установки мощностью 1–10 кВт в комплекте с гибридным инвертором (Deye, SolaX, Solis), аккумуляторами LiFePO4, креплениями, защитой и монтажом под ключ.',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateShop('kits')}
                  className="relative z-10 mt-3 text-left text-xs font-extrabold text-[#0b66b2] hover:underline cursor-pointer"
                >
                  {tr('Готові комплекти СЕС →', 'Готовые комплекты СЭС →')}
                </button>
              </div>

              <div className="relative rounded-xl bg-white/85 border border-sky-200/80 hover:border-[#0b66b2] p-4 flex flex-col justify-between transition-colors">
                <div>
                  <div className="flex items-center gap-2 text-[#0b66b2] font-extrabold text-sm mb-2">
                    <BatteryCharging className="w-4 h-4 shrink-0 text-[#0f766e]" />
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Максимальна автономність 3-в-1', 'Максимальная автономность 3-в-1'),
                          title: tr('Пакет SGB — Гібридний комплекс 3-в-1', 'Пакет SGB — Гибридный комплекс 3-в-1'),
                          summary: tr(
                            'Сонячна електростанція (до 10 кВт) + система накопичення енергії LiFePO4 + резервний генератор (із підтримкою автозапуску через порт інвертора).',
                            'Солнечная электростанция (до 10 кВт) + накопитель LiFePO4 + резервный генератор (с автозапуском через порт инвертора).',
                          ),
                          primaryAction: {
                            label: tr('Акумулятори LiFePO4 та інвертори', 'Аккумуляторы LiFePO4 и инверторы'),
                            onClick: () => onNavigateShop('batteries'),
                          },
                        })
                      }
                      className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
                    >
                      {tr('Пакет SGB — Гібридний комплекс 3-в-1', 'Пакет SGB — Гибридный комплекс 3-в-1')}
                    </button>
                  </div>
                  <p className="text-xs text-[#1c3d5e] leading-relaxed">
                    {tr(
                      'Максимальна автономність: сонячна електростанція (до 10 кВт) + система накопичення енергії LiFePO4 + резервний генератор (із підтримкою автозапуску через порт інвертора).',
                      'Максимальная автономность: солнечная электростанция (до 10 кВт) + накопитель LiFePO4 + резервный генератор (с автозапуском через порт инвертора).',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateShop('batteries')}
                  className="relative z-10 mt-3 text-left text-xs font-bold text-[#0b66b2] hover:underline cursor-pointer"
                >
                  {tr('Акумулятори LiFePO4 та інвертори →', 'Аккумуляторы LiFePO4 и инверторы →')}
                </button>
              </div>
            </div>
          </div>

          {/* Eligibility Criteria + Alternatives */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <article className="lg:col-span-6 ec-glass-card rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-[#0b66b2]">
                <Home className="w-5 h-5 shrink-0" />
                <h2 className="text-lg font-extrabold text-[#07213e]">
                  {tr('Вимоги до позичальника та будинку', 'Требования к заёмщику и дому')}
                </h2>
              </div>
              <div className="space-y-2 text-xs sm:text-[13px] text-[#1c3d5e] leading-relaxed">
                {[
                  {
                    title: tr('Громадянство та вік:', 'Гражданство и возраст:'),
                    desc: tr('громадянин України віком від 21 року на момент видачі та до 65 років на дату остаточного погашення.', 'гражданин Украины от 21 года на момент выдачи и до 65 лет на дату окончания кредита.'),
                  },
                  {
                    title: tr('Тип нерухомості (≤ 250 м²):', 'Тип недвижимости (≤ 250 м²):'),
                    desc: tr('приватний житловий будинок, садовий/дачний будинок чи таунхаус (не квартира) загальною площею не більше 250 м² у власності або співвласності позичальника / подружжя.', 'частный жилой дом, садовый/дачный дом или таунхаус (не квартира) общей площадью не более 250 м² в собственности или совладении заёмщика / супруга.'),
                  },
                  {
                    title: tr('Особовий рахунок ОСР:', 'Лицевой счёт ОСР:'),
                    desc: tr('наявний договір на розподіл та постачання електроенергії (приватний побут) за адресою встановлення.', 'действующий договор на распределение и поставку электроэнергии по адресу установки.'),
                  },
                  {
                    title: tr('1 кредит на домогосподарство:', '1 кредит на домохозяйство:'),
                    desc: tr('дозволяється одночасно мати не більше одного чинного пільгового кредиту за цією постановою на одне домогосподарство/особовий рахунок.', 'допускается иметь не более одного действующего льготного кредита по постановлению на одно домохозяйство.'),
                  },
                  {
                    title: tr('Встановлена потужність 1–10 кВт:', 'Установленная мощность 1–10 кВт:'),
                    desc: tr('генеруючі установки мають відповідати діапазону від 1 кВт до 10 кВт.', 'генерирующие установки должны соответствовать диапазону от 1 кВт до 10 кВт.'),
                  },
                ].map((req) => (
                  <button
                    key={req.title}
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Вимога КМУ №673', 'Требование КМУ №673'),
                        title: req.title.replace(/:$/, ''),
                        summary: req.desc,
                        primaryAction: {
                          label: tr('Перевірити відповідність об’єкта', 'Проверить соответствие объекта'),
                          onClick: () => onOpenLeadModal(`Перевірка відповідності: ${req.title}`, estUsdForLead, 'section'),
                        },
                      })
                    }
                    className="w-full flex items-start gap-2 text-left rounded-xl p-2 -mx-2 hover:bg-sky-50/75 transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#07213e]">{req.title}</strong> {req.desc}
                    </span>
                  </button>
                ))}
              </div>
            </article>

            <article className="lg:col-span-6 ec-glass-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 text-[#0b66b2]">
                <Building2 className="w-5 h-5 shrink-0" />
                <h2 className="text-lg font-extrabold text-[#07213e]">
                  {tr('Альтернативи, якщо об’єкт не підпадає під КМУ №673', 'Альтернативы, если объект не подходит под КМУ №673')}
                </h2>
              </div>

              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Альтернативна програма Ощадбанку', 'Альтернативная программа Ощадбанка'),
                    title: tr('«Моя нова енергія» (квартири, ДБЖ, > 250 м²)', '«Моя новая энергия» (квартиры, ИБП, > 250 м²)'),
                    badge: tr('50 000 – 400 000 ₴ · до 60 міс.', '50 000 – 400 000 ₴ · до 60 мес.'),
                    summary: tr(
                      'Спеціальна програма банку для квартир у багатоквартирних будинках, приватних будинків площею понад 250 м², а також систем безперебійного живлення (інвертор + LiFePO4) без сонячних панелей.',
                      'Специальная программа банка для квартир в многоквартирных домах, домов свыше 250 м², а также ИБП (инвертор + LiFePO4) без солнечных панелей.',
                    ),
                    primaryAction: {
                      label: tr('Підібрати систему для квартири', 'Подобрать систему для квартиры'),
                      onClick: () => onOpenLeadModal('Програма Моя нова енергія (квартира/ДБЖ)', estUsdForLead, 'section'),
                    },
                  })
                }
                className="w-full text-left rounded-xl bg-white/85 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-4 space-y-1.5 text-xs text-[#1c3d5e] transition-colors cursor-pointer"
              >
                <div className="font-extrabold text-[#07213e] text-sm">
                  {tr('Програма Ощадбанку «Моя нова енергія» (квартири, ДБЖ, > 250 м²)', 'Программа Ощадбанка «Моя новая энергия» (квартиры, ИБП, > 250 м²)')}
                </div>
                <p className="leading-relaxed">
                  {tr(
                    'Спеціальна програма банку для квартир у багатоквартирних будинках, приватних будинків площею понад 250 м², а також систем безперебійного живлення (інвертор + LiFePO4) без сонячних панелей. Сума фінансування — 50 000 – 400 000 ₴ на строк до 60 місяців.',
                    'Специальная программа банка для квартир в многоквартирных домах, домов свыше 250 м², а также ИБП (инвертор + LiFePO4) без солнечных панелей. Сумма — 50 000 – 400 000 ₴ на срок до 60 месяцев.',
                  )}
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  setExpandedDetail({
                    kicker: tr('Для підприємців та компаній', 'Для предпринимателей и компаний'),
                    title: tr('«Доступні кредити 5–7–9%» (ФОП та ТОВ)', '«Доступные кредиты 5–7–9%» (ФЛП и ООО)'),
                    badge: tr('До 60 міс. · без ліміту 480 тис. ₴', 'До 60 мес. · без лимита 480 тыс. ₴'),
                    summary: tr(
                      `Для СТО, готелів, виробництв, складів і комерційних СЕС потужністю понад 10 кВт (без ліміту 480 000 ₴). При проєкті ${formatPlainUah(businessSample.priceUah)} під ~7% орієнтовний платіж — ${formatPlainUah(businessSample.monthlyPaymentUah)}/міс.`,
                      `Для СТО, отелей, производств, складов и коммерческих СЭС мощностью свыше 10 кВт (без лимита 480 000 ₴). При проекте ${formatPlainUah(businessSample.priceUah)} под ~7% платёж — ${formatPlainUah(businessSample.monthlyPaymentUah)}/мес.`,
                    ),
                    primaryAction: {
                      label: tr('Запросити комерційний кошторис 5–7–9%', 'Запросить коммерческую смету 5–7–9%'),
                      onClick: () => onOpenLeadModal('Комерційний проєкт 5-7-9% (ФОП/ТОВ)', estUsdForLead, 'section'),
                    },
                  })
                }
                className="w-full text-left rounded-xl bg-white/85 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-4 space-y-1.5 text-xs text-[#1c3d5e] transition-colors cursor-pointer"
              >
                <div className="font-extrabold text-[#07213e] text-sm">
                  {tr('Держпрограма для бізнесу «Доступні кредити 5–7–9%» (ФОП та ТОВ)', 'Госпрограмма для бизнеса «Доступные кредиты 5–7–9%» (ФЛП и ООО)')}
                </div>
                <p className="leading-relaxed">
                  {tr(
                    `Для СТО, готелів, виробництв, складів і комерційних СЕС потужністю понад 10 кВт (без ліміту 480 000 ₴). Строк до 60 місяців. Наприклад, при проєкті ${formatPlainUah(businessSample.priceUah)} під ~7% орієнтовний платіж — ${formatPlainUah(businessSample.monthlyPaymentUah)}/міс.`,
                    `Для СТО, отелей, производств, складов и коммерческих СЭС мощностью свыше 10 кВт (без лимита 480 000 ₴). Срок до 60 месяцев. Например, при проекте ${formatPlainUah(businessSample.priceUah)} под ~7% платёж — ${formatPlainUah(businessSample.monthlyPaymentUah)}/мес.`,
                  )}
                </p>
              </button>
            </article>
          </div>

          {/* 6 Documents + 4-Step Energo Comfort Workflow */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <article className="lg:col-span-6 ec-glass-card rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-[#0b66b2]">
                <FileCheck2 className="w-5 h-5 shrink-0" />
                <h2 className="text-lg font-extrabold text-[#07213e]">
                  {tr('6 необхідних документів для оформлення', '6 необходимых документов для оформления')}
                </h2>
              </div>
              <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#1c3d5e]">
                {[
                  { n: '01', text: tr('Паспорт громадянина України (книжечка або ID-картка + витяг про реєстрацію)', 'Паспорт гражданина Украины (книжка или ID-карта + выписка о прописке)') },
                  { n: '02', text: tr('Реєстраційний номер облікової картки платника податків (РНОКПП / ІПН)', 'Идентификационный налоговый код (РНОКПП / ИНН)') },
                  { n: '03', text: tr('Документ про доходи за останні 6 місяців (довідка ОК-5/ОК-7, з Дії або від роботодавця)', 'Документ о доходах за последние 6 месяцев (справка ОК-5/ОК-7, из Дії или с работы)') },
                  { n: '04', text: tr('Документ про право власності на житловий будинок (витяг з ДРРП із площею ≤ 250 м²)', 'Документ о праве собственности на частный дом (выписка из ДРРП с площадью ≤ 250 м²)') },
                  { n: '05', text: tr('Договір про розподіл електроенергії або остання квитанція ОСР з ЕІС-кодом / о/р', 'Договор о распределении электроэнергии или последняя квитанция ОСР с ЕІС-кодом') },
                  { n: '06', text: tr('Офіційний рахунок-фактура та специфікація від постачальника (готує Energo Comfort)', 'Официальный счёт-фактура и спецификация от поставщика (готовит Energo Comfort)') },
                ].map((doc) => (
                  <li key={doc.n}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: `${tr('Документ', 'Документ')} ${doc.n}`,
                          title: doc.text,
                          summary: tr(
                            'Цей документ подається до банку під час оформлення заявки на пільгове енергокредитування за постановою КМУ №673.',
                            'Этот документ подаётся в банк при оформлении заявки на льготное энергокредитование по постановлению КМУ №673.',
                          ),
                          primaryAction: {
                            label: tr('Замовити рахунок-фактуру (документ 06)', 'Заказать счёт-фактуру (документ 06)'),
                            onClick: () => onOpenLeadModal('Рахунок-фактура для Ощадбанку 0%', estUsdForLead, 'section'),
                          },
                        })
                      }
                      className="w-full h-full rounded-xl bg-white/85 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-3 flex items-start gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <span className="font-mono text-xs font-extrabold text-[#0b66b2] bg-sky-100 rounded-md px-1.5 py-0.5 shrink-0">
                        {doc.n}
                      </span>
                      <span className="leading-snug font-medium">{doc.text}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </article>

            <article className="lg:col-span-6 ec-glass-card rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-[#0b66b2]">
                <ShieldCheck className="w-5 h-5 shrink-0" />
                <h2 className="text-lg font-extrabold text-[#07213e]">
                  {tr('Як ми оформлюємо кредит з Energo Comfort (4 кроки)', 'Как мы оформляем кредит с Energo Comfort (4 шага)')}
                </h2>
              </div>
              <div className="space-y-2.5 text-xs text-[#1c3d5e]">
                {[
                  {
                    step: tr('Крок 1. Аудит і специфікація', 'Шаг 1. Аудит и спецификация'),
                    desc: tr('Інженер підбирає інвертор, АКБ LiFePO4 та панелі під ваш бюджет/прилади й перевіряє відповідність лімітам 1–10 кВт.', 'Инженер подбирает инвертор, АКБ LiFePO4 и панели под ваши приборы и проверяет соответствие лимитам 1–10 кВт.'),
                  },
                  {
                    step: tr('Крок 2. Офіційний рахунок-фактура', 'Шаг 2. Официальный счёт-фактура'),
                    desc: tr('Формуємо рахунок-фактуру з ПДВ/ФОП із правильними формулюваннями пакету G / GB / SGB для банку (включно з монтажем).', 'Формируем счёт-фактуру с правильными формулировками пакета G / GB / SGB для банка (включая монтаж).'),
                  },
                  {
                    step: tr('Крок 3. Погодження та оплата в банку', 'Шаг 3. Согласование и оплата в банке'),
                    desc: tr('Ви подаєте заявку в Ощадбанк, сплачуєте 1.5% комісії (і власний внесок, якщо сума > 480 тис. ₴), банк переказує тіло нам.', 'Вы подаёте заявку в Ощадбанк, оплачиваете 1.5% комиссии (и разницу свыше 480 тыс. ₴ при наличии), банк перечисляет нам средства.'),
                  },
                  {
                    step: tr('Крок 4. Монтаж та акт для банку', 'Шаг 4. Монтаж и акт для банка'),
                    desc: tr('Монтуємо обладнання за 2–5 днів та передаємо видаткову накладну й акт виконаних робіт для подання в банк у строк до 180 днів.', 'Монтируем оборудование за 2–5 дней и передаём накладную с актом работ для закрытия подтверждения в банке до 180 дней.'),
                  },
                ].map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Процес оформлення 0%', 'Процесс оформления 0%'),
                        title: s.step,
                        summary: s.desc,
                        primaryAction: {
                          label: tr('Розпочати з аудиту й рахунку', 'Начать с аудита и счёта'),
                          onClick: () => onOpenLeadModal(`Оформлення Ощадбанк 0%: ${s.step}`, estUsdForLead, 'section'),
                        },
                      })
                    }
                    className="w-full text-left rounded-xl bg-white/85 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-3 transition-colors cursor-pointer"
                  >
                    <div className="font-extrabold text-[#07213e] mb-0.5">{s.step}</div>
                    <div className="leading-snug">{s.desc}</div>
                  </button>
                ))}
              </div>
            </article>
          </div>

          {/* Official Bank Warnings («Попередження») */}
          <div role="note" aria-label={tr('Офіційні попередження банку', 'Официальные предупреждения банка')} className="rounded-2xl border-2 border-amber-300 bg-amber-50/95 p-5 sm:p-6 shadow-md text-amber-950 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-amber-200/80 text-amber-900 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-amber-950">
                    {tr('Офіційні попередження банку («Попередження»)', 'Официальные предупреждения банка («Попередження»)')}
                  </h2>
                  <p className="text-xs font-medium text-amber-900/85">
                    {tr('Обов’язкова споживча інформація перед підписанням кредитного договору з АТ «Ощадбанк»', 'Обязательная потребительская информация перед подписанием кредитного договора с АО «Ощадбанк»')}
                  </p>
                </div>
              </div>
              <a
                href="https://www.oschadbank.ua/credit/energoefektivnist-domogospodarstv"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 hover:bg-white border border-amber-300 px-3 py-1.5 text-xs font-extrabold text-amber-950 transition-colors"
              >
                <span>{tr('Першоджерело на oschadbank.ua', 'Первоисточник на oschadbank.ua')}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
              {[
                {
                  title: tr('1. Підтвердження введення в експлуатацію за 180 днів', '1. Подтверждение ввода в эксплуатацию за 180 дней'),
                  desc: tr(
                    'Протягом не більше ніж 180 календарних днів з моменту отримання кредитних коштів позичальник зобов’язаний надати банку документи, що підтверджують цільове придбання та введення обладнання в експлуатацію (видаткові документи, акт виконаних робіт, фото монтажу та серійні номери).',
                    'В течение не более 180 календарных дней с момента выдачи кредита заёмщик обязан предоставить банку документы о целевой покупке и вводе оборудования в эксплуатацию (накладные, акт работ, фото монтажа и серийные номера).',
                  ),
                },
                {
                  title: tr('2. Наслідки порушення умов або прострочення платежу', '2. Последствия нарушения условий или просрочки'),
                  desc: tr(
                    'У разі нецільового використання кредиту, ненадання підтвердження встановлення у 180-денний термін або прострочення планових платежів державна компенсація відсотків припиняється, і надалі застосовується базова плаваюча ставка UIRD 3м + 7% річних.',
                    'При нецелевом использовании кредита, непредоставлении подтверждения установки за 180 дней или просрочке платежей государственная компенсация прекращается, и применяется базовая плавающая ставка UIRD 3м + 7% годовых.',
                  ),
                },
                {
                  title: tr('3. Право на відмову протягом 14 календарних днів', '3. Право на отказ в течение 14 календарних дней'),
                  desc: tr(
                    'Згідно зі ст. 15 Закону України «Про споживче кредитування», ви маєте право відмовитися від кредитного договору протягом 14 календарних днів з дня його укладення (за умови повернення основної суми та сплати відсотків за фактичний час користування, за наявності).',
                    'Согласно ст. 15 Закона Украины «О потребительском кредитовании», вы вправе отказаться от кредитного договора в течение 14 календарных дней со дня заключения (с возвратом основной суммы и процентов за фактический срок пользования).',
                  ),
                },
                {
                  title: tr('4. Паспорт споживчого кредиту та відсутність нав’язаних послуг', '4. Паспорт потребительского кредита и отсутствие навязанных услуг'),
                  desc: tr(
                    'Уся інформація про загальну вартість кредиту, РРПС та детальний графік погашення надається банком у Паспорті споживчого кредиту до укладення договору. Забороняється примушувати позичальника купувати додаткові платні послуги; дострокове погашення безкоштовне.',
                    'Полная информация об общей стоимости кредита, РРПС и графике погашения предоставляется банком в Паспорте потребительского кредита до подписания. Навязывание платных допуслуг запрещено; досрочное погашение бесплатно.',
                  ),
                },
              ].map((warn) => (
                <button
                  key={warn.title}
                  type="button"
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Офіційне попередження банку', 'Официальное предупреждение банка'),
                      title: warn.title,
                      summary: warn.desc,
                    })
                  }
                  className="text-left rounded-xl bg-white/75 hover:bg-white border border-amber-200/90 hover:border-amber-400 p-3.5 flex items-start gap-2.5 transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-amber-950 mb-0.5">{warn.title}</strong>
                    {warn.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Glossary Cards */}
          <div className="ec-glass-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0b66b2]">
              <BookOpen className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-extrabold text-[#07213e]">
                {tr('Терміни та довідник позичальника', 'Термины и справочник заёмщика')}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-[#1c3d5e]">
              {[
                {
                  term: 'UIRD 3м',
                  desc: tr(
                    'Український індекс ставок за депозитами фізичних осіб на строк 3 місяці (публікується НБУ щоденно). Використовується як індикатор для розрахунку плаваючої ставки з 4-го року користування кредитом (UIRD 3м + 7%).',
                    'Украинский индекс ставок по депозитам физических лиц на 3 месяца (публикуется НБУ ежедневно). Используется для расчёта плавающей ставки с 4-го года кредита (UIRD 3м + 7%).',
                  ),
                },
                {
                  term: 'РРПС',
                  desc: tr(
                    'Реальна річна процентна ставка — стандартизований показник вартості кредиту в процентах річних, що враховує всі відсотки та обов’язкові разові комісії (1.5%). Точна РРПС зазначається в Паспорті споживчого кредиту.',
                    'Реальная годовая процентная ставка — стандартизированный показатель стоимости кредита в процентах годовых, учитывающий проценты и разовую комиссию (1.5%). Точная РРПС указана в Паспорте кредита.',
                  ),
                },
                {
                  term: 'ФРП · КМУ №673',
                  desc: tr(
                    'Фонд розвитку підприємництва, через який держава за Постановою Кабінету Міністрів України №673 частково або повністю компенсує банкам-партнерам відсоткову ставку за кредитами на енергоефективність домогосподарств.',
                    'Фонд развития предпринимательства, через который государство по Постановлению КМУ №673 компенсирует банкам-партнёрам процентную ставку по кредитам на энергоэффективность домохозяйств.',
                  ),
                },
              ].map((term) => (
                <button
                  key={term.term}
                  type="button"
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Довідник позичальника', 'Справочник заёмщика'),
                      title: term.term,
                      summary: term.desc,
                    })
                  }
                  className="text-left rounded-xl bg-white/85 hover:bg-white border border-sky-200/80 hover:border-[#0b66b2] p-4 transition-colors cursor-pointer"
                >
                  <div className="font-mono text-sm font-extrabold text-[#07213e] mb-1">{term.term}</div>
                  <p className="leading-relaxed">{term.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Navigation Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onBackHome}
                className="ec-glass-plate inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#07213e] hover:bg-white/95 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                {tr('На головну', 'На главную')}
              </button>
              {onNavigatePaymentDelivery && (
                <a
                  href="/payment-delivery"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigatePaymentDelivery();
                    }
                  }}
                  className="ec-glass-plate inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#0b66b2] hover:bg-white/95"
                >
                  {tr('Оплата і доставка', 'Оплата и доставка')}
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateShop('kits')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] px-4 py-2.5 text-sm font-bold text-white transition-colors cursor-pointer"
              >
                {tr('Перейти до каталогу СЕС', 'Перейти в каталог СЭС')}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <TableZoomModal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        kicker={tr('Детальний розрахунок · Ощадбанк 0%', 'Подробный расчёт · Ощадбанк 0%')}
        title={tr('Графік платежів за кредитом', 'График платежей по кредиту')}
        subtitle={`${tr('Вартість системи', 'Стоимость системы')}: ${formatPlainUah(safeAmountUah)} · ${tr('Тіло кредиту', 'Тело кредита')}: ${formatPlainUah(creditPlan.creditPrincipalUah)} · ${termMonths} ${tr('міс.', 'мес.')}${compensationPct > 0 ? ` · ${tr('Компенсація тіла', 'Компенсация тела')}: ${compensationPct}%` : ''}`}
        headerExtra={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs"
              role="tablist"
              aria-label={tr('Режим графіка платежів', 'Режим графика платежей')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={scheduleTab === 'years'}
                onClick={() => setScheduleTab('years')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  scheduleTab === 'years'
                    ? 'bg-[#0b66b2] text-white'
                    : 'text-[#355675] hover:bg-slate-100 hover:text-[#07213e]'
                }`}
              >
                {tr('По роках', 'По годам')} ({schedule.years.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scheduleTab === 'months'}
                onClick={() => setScheduleTab('months')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  scheduleTab === 'months'
                    ? 'bg-[#0b66b2] text-white'
                    : 'text-[#355675] hover:bg-slate-100 hover:text-[#07213e]'
                }`}
              >
                {tr('По місяцях', 'По месяцам')} ({schedule.months.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#1c3d5e]">
              <span>
                {tr('Комісія 1.5%:', 'Комиссия 1.5%:')}{' '}
                <strong className="font-mono text-[#07213e]">{formatPlainUah(creditPlan.oneTimeCommissionUah)}</strong>
              </span>
              <span>
                {tr('Відсотки:', 'Проценты:')}{' '}
                <strong className="font-mono text-[#07213e]">~{formatPlainUah(creditPlan.totalInterestUah)}</strong>
              </span>
              {creditPlan.overMaxLimit && (
                <span className="text-amber-700">
                  {tr('Аванс:', 'Аванс:')}{' '}
                  <strong className="font-mono">{formatPlainUah(creditPlan.overLimitDownPaymentUah)}</strong>
                </span>
              )}
            </div>
          </div>
        }
        footerNote={tr(
          'Орієнтовний графік рівними частинами тіла кредиту. Точні суми фіксуються в Паспорті споживчого кредиту АТ «Ощадбанк».',
          'Ориентировочный график равными частями тела кредита. Точные суммы фиксируются в Паспорте потребительского кредита АО «Ощадбанк».',
        )}
        footerAction={{
          label: tr('Отримати рахунок-фактуру', 'Получить счёт-фактуру'),
          onClick: openInvoiceLead,
        }}
      >
        {(zoom) =>
          scheduleTab === 'years' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className={`w-full text-left border-collapse ${zoom.tableText}`}>
                <thead className="bg-sky-50 text-[#07213e] border-b border-slate-200 sticky top-0 z-20">
                  <tr>
                    <th className={`${zoom.headCell} font-extrabold sticky left-0 bg-sky-50 z-30 whitespace-nowrap`}>
                      {tr('Рік / місяці', 'Год / месяцы')}
                    </th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Ставка', 'Ставка')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Середній / міс.', 'Средний / мес.')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Діапазон платежу', 'Диапазон платежа')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Тіло за рік', 'Тело за год')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Відсотки за рік', 'Проценты за год')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Залишок боргу', 'Остаток долга')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[#1c3d5e]">
                  {schedule.years.map((row) => (
                    <tr key={row.year} className="hover:bg-sky-50/70 transition-colors">
                      <td className={`${zoom.bodyCell} font-bold text-[#07213e] sticky left-0 bg-white z-10 whitespace-nowrap`}>
                        {row.year}-{tr('й рік', 'й год')}{' '}
                        <span className="font-normal text-[#355675]">
                          ({row.monthFrom}–{row.monthTo})
                        </span>
                      </td>
                      <td className={`${zoom.bodyCell} font-mono font-extrabold whitespace-nowrap ${row.ratePct === 0 ? 'text-[#0d9488]' : 'text-[#0b66b2]'}`}>
                        {row.ratePct}%
                      </td>
                      <td className={`${zoom.bodyCell} font-mono font-extrabold text-[#07213e] tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.avgPaymentUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.firstPaymentUah)} → {formatPlainUah(row.lastPaymentUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.totalPrincipalUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.totalInterestUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.endBalanceUah)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className={`w-full text-left border-collapse ${zoom.tableText}`}>
                <thead className="bg-sky-50 text-[#07213e] border-b border-slate-200 sticky top-0 z-20">
                  <tr>
                    <th className={`${zoom.headCell} font-extrabold sticky left-0 bg-sky-50 z-30 whitespace-nowrap`}>
                      {tr('Місяць', 'Месяц')}
                    </th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Рік', 'Год')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Ставка', 'Ставка')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Платіж усього', 'Платёж всего')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Тіло', 'Тело')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Відсотки', 'Проценты')}</th>
                    <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Залишок', 'Остаток')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[#1c3d5e]">
                  {schedule.months.map((row) => (
                    <tr key={row.month} className="hover:bg-sky-50/70 transition-colors">
                      <td className={`${zoom.bodyCell} font-mono font-bold text-[#07213e] sticky left-0 bg-white z-10 whitespace-nowrap`}>
                        #{row.month}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>{row.year}</td>
                      <td className={`${zoom.bodyCell} font-mono font-bold whitespace-nowrap ${row.ratePct === 0 ? 'text-[#0d9488]' : 'text-[#0b66b2]'}`}>
                        {row.ratePct}%
                      </td>
                      <td className={`${zoom.bodyCell} font-mono font-extrabold text-[#07213e] tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.paymentUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.principalUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.interestUah)}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>
                        {formatPlainUah(row.remainingUah)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </TableZoomModal>

      <TableZoomModal
        open={ratesModalOpen}
        onClose={() => setRatesModalOpen(false)}
        kicker={tr('Держпрограма Ощадбанк · КМУ №673', 'Госпрограмма Ощадбанк · КМУ №673')}
        title={tr('Поетапна ставка та умови погашення', 'Поэтапная ставка и условия погашения')}
        subtitle={`${tr('Живий розрахунок для суми', 'Живой расчёт для суммы')} ${formatPlainUah(safeAmountUah)} ${tr('на строк', 'на срок')} ${termMonths} ${tr('міс.', 'мес.')}`}
        footerNote={tr(
          'Натисніть на будь-який період, щоб переглянути детальний розбір. Дострокове погашення без комісій.',
          'Нажмите на любой период, чтобы открыть подробный разбор. Досрочное погашение без комиссий.',
        )}
        footerAction={{
          label: tr('Відкрити графік платежів', 'Открыть график платежей'),
          onClick: () => setScheduleModalOpen(true),
        }}
      >
        {(zoom) => (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className={`w-full text-left border-collapse ${zoom.tableText}`}>
              <thead className="bg-sky-50 text-[#07213e] border-b border-slate-200">
                <tr>
                  <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Період дії кредиту', 'Период действия кредита')}</th>
                  <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Річна ставка', 'Годовая ставка')}</th>
                  <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Ваш платіж / міс.', 'Ваш платёж / мес.')}</th>
                  <th className={`${zoom.headCell} font-extrabold whitespace-nowrap`}>{tr('Діапазон', 'Диапазон')}</th>
                  <th className={`${zoom.headCell} font-extrabold`}>{tr('Пояснення', 'Пояснение')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#1c3d5e]">
                {rateTiers.map((tier) => (
                  <tr
                    key={tier.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setRatesModalOpen(false);
                      openRateTierModal(tier);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setRatesModalOpen(false);
                        openRateTierModal(tier);
                      }
                    }}
                    className="hover:bg-sky-50/80 focus-visible:bg-sky-50/80 focus-visible:outline-none cursor-pointer transition-colors"
                  >
                    <td className={`${zoom.bodyCell} font-bold text-[#07213e] whitespace-nowrap`}>{tier.period}</td>
                    <td className={`${zoom.bodyCell} font-mono font-extrabold whitespace-nowrap ${tier.rateTone}`}>{tier.rate}</td>
                    <td className={`${zoom.bodyCell} font-mono font-extrabold text-[#07213e] tabular-nums whitespace-nowrap`}>
                      {tier.monthlyUah > 0 ? formatPlainUah(tier.monthlyUah) : '—'}
                    </td>
                    <td className={`${zoom.bodyCell} font-mono tabular-nums whitespace-nowrap`}>{tier.range}</td>
                    <td className={`${zoom.bodyCell} min-w-[240px]`}>{tier.fullNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TableZoomModal>

      <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
    </div>
  );
}
