import { useState } from 'react';
import { ArrowRight, Check, Maximize2 } from 'lucide-react';
import { COMPANY_INFO, EXTRA_SERVICES, MONTAGE_SERVICES } from '../data/siteContent.ts';
import {
  COMMISSIONING_STEPS,
  ENGINEERING_STANDARDS,
  SERVICE_AUTHORITY_SPECS,
  SERVICE_COMPARISON_MATRIX,
  SERVICES_FAQ_ITEMS,
  SERVICES_KEY_METRICS,
  SERVICES_LAST_UPDATED_ISO,
  SERVICES_LAST_UPDATED_RU,
  SERVICES_LAST_UPDATED_UK,
} from '../data/servicesAuthority.ts';
import { formatUahFromUsd } from '../lib/currency.ts';
import { SmartImage } from './SmartImage.tsx';
import { VideoBackground } from './VideoBackground.tsx';
import { ExpandableDetailModal, type ExpandableDetailItem } from './ExpandableDetailModal.tsx';
import { TableZoomModal } from './TableZoomModal.tsx';
import { getActiveLocale, tr } from '../lib/i18n.ts';

interface ServicesViewProps {
  onBackHome?: () => void;
  onOrderService: (topic: string) => void;
  onNavigateCreditTerms?: () => void;
  usdUahRate: number | null;
}

type ServiceCategoryFilter = 'all' | 'montage' | 'extra';

export function ServicesView({ onOrderService, onNavigateCreditTerms, usdUahRate }: ServicesViewProps) {
  const isRussian = getActiveLocale() === 'ru';
  const [expandedDetail, setExpandedDetail] = useState<ExpandableDetailItem | null>(null);
  const [matrixModalOpen, setMatrixModalOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<ServiceCategoryFilter>('all');

  const openMatrixRowModal = (row: (typeof SERVICE_COMPARISON_MATRIX)[number]) => {
    const solution = isRussian ? row.solutionRu : row.solutionUk;
    const timeline = isRussian ? row.timelineRu : row.timelineUk;
    const warranty = isRussian ? row.warrantyRu : row.warrantyUk;
    const protection = isRussian ? row.protectionRu : row.protectionUk;
    const bestFor = isRussian ? row.bestForRu : row.bestForUk;

    setExpandedDetail({
      kicker: tr('Порівняльна матриця рішень', 'Сравнительная матрица решений'),
      title: solution,
      badge: row.powerRange,
      summary: bestFor,
      specs: [
        { label: tr('Потужність / Ємність', 'Мощность / Ёмкость'), value: row.powerRange },
        { label: tr('Час перемикання', 'Время переключения'), value: row.switchTime },
        { label: tr('Термін робіт', 'Срок работ'), value: timeline },
        { label: tr('Гарантія', 'Гарантия'), value: warranty },
      ],
      details: [
        `${tr('Обов’язковий захист DC/AC', 'Обязательная защита DC/AC')}: ${protection}`,
        `${tr('Рекомендовано для', 'Рекомендовано для')}: ${bestFor}`,
      ],
      primaryAction: {
        label: tr('Замовити розрахунок під об’єкт', 'Заказать расчёт под объект'),
        onClick: () => onOrderService(`${tr('Консультація', 'Консультация')}: ${solution}`),
      },
      secondaryAction: onNavigateCreditTerms
        ? {
            label: tr('Розстрочка 0%', 'Рассрочка 0%'),
            onClick: onNavigateCreditTerms,
          }
        : undefined,
    });
  };

  const formatPriceLabel = (label: string) =>
    label.replace(/\$(\d+(?:[.,]\d+)?)/g, (_match, amount: string) =>
      formatUahFromUsd(Number(amount.replace(',', '.')), usdUahRate),
    );

  const openServiceModal = (
    svc: (typeof MONTAGE_SERVICES)[number] | (typeof EXTRA_SERVICES)[number],
    orderPrefix: string,
    actionLabel: string,
  ) => {
    const spec = SERVICE_AUTHORITY_SPECS[svc.id];
    const kicker = isRussian ? svc.kickerRu ?? svc.kicker : svc.kicker;
    const title = isRussian ? svc.titleRu ?? svc.title : svc.title;
    const summary = isRussian ? svc.summaryRu ?? svc.summary : svc.summary;
    const bullets = isRussian ? svc.bulletsRu ?? svc.bullets : svc.bullets;
    const deliverables = spec ? (isRussian ? spec.deliverablesRu : spec.deliverablesUk) : [];
    const priceLabel = formatPriceLabel(isRussian ? svc.priceLabelRu ?? svc.priceLabel : svc.priceLabel);

    const modalNote = spec
      ? isRussian
        ? `Код услуги: ${spec.code} · Диапазон: ${spec.powerRangeRu} · Срок: ${spec.slaRu} · Гарантия: ${spec.warrantyRu} · Нормативы: ${spec.standards.join(', ')}.`
        : `Код послуги: ${spec.code} · Діапазон: ${spec.powerRangeUk} · Термін: ${spec.slaUk} · Гарантія: ${spec.warrantyUk} · Нормативи: ${spec.standards.join(', ')}.`
      : tr(
          'Інженер виконує вимірювання пускових струмів, перевіряє фазність і формує фінальний кошторис у гривнях до початку робіт.',
          'Инженер выполняет замеры пусковых токов, проверяет фазность и формирует итоговую смету в гривнах до начала работ.',
        );

    setExpandedDetail({
      kicker,
      title,
      badge: priceLabel,
      image: svc.image,
      imageAlt: svc.imageAlt ?? title,
      summary,
      details: [...bullets, ...deliverables],
      note: modalNote,
      primaryAction: {
        label: actionLabel,
        onClick: () => onOrderService(`${orderPrefix}: ${title}`),
      },
      secondaryAction: onNavigateCreditTerms
        ? {
            label: tr('Оплата частинами 0%', 'Рассрочка 0%'),
            onClick: onNavigateCreditTerms,
          }
        : undefined,
    });
  };

  const showMontage = categoryFilter === 'all' || categoryFilter === 'montage';
  const showExtra = categoryFilter === 'all' || categoryFilter === 'extra';

  const renderServiceCard = (
    svc: (typeof MONTAGE_SERVICES)[number] | (typeof EXTRA_SERVICES)[number],
    orderPrefix: string,
    modalActionLabel: string,
    ctaLabel: string,
    ctaVariant: 'primary' | 'amber',
  ) => {
    const spec = SERVICE_AUTHORITY_SPECS[svc.id];
    const title = isRussian ? svc.titleRu ?? svc.title : svc.title;
    const summary = isRussian ? svc.summaryRu ?? svc.summary : svc.summary;
    const bullets = isRussian ? svc.bulletsRu ?? svc.bullets : svc.bullets;
    const priceLabel = formatPriceLabel(isRussian ? svc.priceLabelRu ?? svc.priceLabel : svc.priceLabel);
    const powerLabel = spec ? (isRussian ? spec.powerRangeRu : spec.powerRangeUk) : '';
    const slaLabel = spec ? (isRussian ? spec.slaRu : spec.slaUk) : '';
    const warrantyLabel = spec ? (isRussian ? spec.warrantyRu : spec.warrantyUk) : '';

    return (
      <article
        key={svc.id}
        id={svc.id}
        className="relative ec-glass-card rounded-2xl overflow-hidden h-full flex flex-col justify-between hover:shadow-xl hover:border-[#0b66b2]/60 transition-[border-color,box-shadow]"
      >
        <div>
          {svc.image && (
            <div className="h-48 bg-white/80 overflow-hidden">
              <SmartImage
                src={svc.image}
                alt={svc.imageAlt ?? title}
                width={1280}
                height={720}
                sizes="(max-width: 768px) 95vw, 480px"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-[#0b66b2] mb-1.5 font-mono tabular-nums">
              {spec && <span>{spec.code}</span>}
              {powerLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{powerLabel}</span>
                </>
              )}
              {slaLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{slaLabel}</span>
                </>
              )}
            </div>

            <h3 className="text-lg font-extrabold text-[#061c36] mb-2 text-balance">
              <button
                type="button"
                onClick={() => openServiceModal(svc, orderPrefix, modalActionLabel)}
                className="text-left hover:underline after:absolute after:inset-0 cursor-pointer"
              >
                {title}
              </button>
            </h3>
            <p className="text-sm text-[#133659] font-medium leading-[1.65] mb-4">{summary}</p>

            <ul className="space-y-2 text-[13px] text-[#061c36] font-medium mb-4">
              {bullets.map((b) => (
                <li key={b} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            {spec && (
              <dl className="pt-3 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                <div>
                  <dt className="text-[#4a6683] font-semibold">{tr('Нормативи', 'Нормативы')}</dt>
                  <dd className="font-mono font-semibold text-[#061c36] tabular-nums">{spec.standards.join(' · ')}</dd>
                </div>
                <div>
                  <dt className="text-[#4a6683] font-semibold">{tr('Гарантія та результат', 'Гарантия и результат')}</dt>
                  <dd className="font-semibold text-[#061c36]">{warrantyLabel}</dd>
                </div>
              </dl>
            )}
          </div>
        </div>

        <div className="mx-5 sm:mx-6 pt-4 pb-5 sm:pb-6 border-t border-sky-100 flex items-center justify-between gap-3">
          <span className="font-mono text-xs font-bold text-[#07213e] tabular-nums">{priceLabel}</span>
          <button
            type="button"
            onClick={() => onOrderService(`${orderPrefix}: ${title}`)}
            className={
              ctaVariant === 'primary'
                ? 'relative z-10 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors'
                : 'relative z-10 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-[#07213e] hover:text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors'
            }
          >
            {ctaLabel}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <main>
      <header className="ec-banner text-[#07213e] break-words hyphens-none">
        <div className="ec-container space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[#0b66b2] mb-2">
                <span>{COMPANY_INFO.name}</span>
                <span aria-hidden="true">·</span>
                <span>{tr('Одеса та Одеська область', 'Одесса и Одесская область')}</span>
                <span aria-hidden="true">·</span>
                <span>{tr('Стандарти IEC 62446-1 / ПУЕ', 'Стандарты IEC 62446-1 / ПУЭ')}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={SERVICES_LAST_UPDATED_ISO}>
                  {tr(`Актуально: ${SERVICES_LAST_UPDATED_UK}`, `Актуально: ${SERVICES_LAST_UPDATED_RU}`)}
                </time>
              </div>
              <h1 className="text-[clamp(1.45rem,4vw,2.25rem)] font-extrabold text-[#07213e] leading-[1.15] mb-3 text-balance">
                {tr(
                  'Інженерні послуги та монтаж сонячних електростанцій під ключ в Одесі',
                  'Инженерные услуги и монтаж солнечных электростанций под ключ в Одессе',
                )}
              </h1>
              <p className="text-sm sm:text-base text-[#133659] font-medium leading-relaxed max-w-3xl">
                {tr(
                  'Власний монтажно-інженерний підрозділ Energo Comfort (м. Одеса, вул. Європейська 93) виконує проєктування, монтаж гібридних і мережевих СЕС (3–150 кВт), систем резервного живлення LiFePO4, інструментальний енергоаудит, сервісне ТО та супровід підключення «Активного споживача» (Net Billing). Усі роботи регламентовані ПУЕ та IEC 62446-1 з офіційною гарантією 5 років на електромонтаж.',
                  'Собственное монтажно-инженерное подразделение Energo Comfort (г. Одесса, ул. Европейская 93) выполняет проектирование, монтаж гибридных и сетевых СЭС (3–150 кВт), систем резервного питания LiFePO4, инструментальный энергоаудит, сервисное ТО и сопровождение подключения «Активного потребителя» (Net Billing). Все работы выполняются по ПУЭ и IEC 62446-1 с официальной гарантией 5 лет на электромонтаж.',
                )}
              </p>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() =>
                  onOrderService(
                    tr(
                      'Інженерний аудит та кошторис монтажу СЕС/ДБЖ',
                      'Инженерный аудит и смета монтажа СЭС/ИБП',
                    ),
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] px-5 py-3 text-xs sm:text-sm font-extrabold text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                {tr('Замовити інженерний розрахунок', 'Заказать инженерный расчёт')}
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>

          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-300/60">
            {SERVICES_KEY_METRICS.map((metric) => {
              const label = isRussian ? metric.labelRu : metric.labelUk;
              const value = isRussian ? metric.valueRu : metric.valueUk;
              return (
                <button
                  key={metric.valueUk}
                  type="button"
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Ключові показники Energo Comfort', 'Ключевые показатели Energo Comfort'),
                      title: label,
                      badge: value,
                      summary: tr(
                        'Підтверджені інженерні нормативи нашої власної монтажної служби в Одесі та Одеській області.',
                        'Подтверждённые инженерные нормативы нашей собственной монтажной службы в Одессе и Одесской области.',
                      ),
                      primaryAction: {
                        label: tr('Замовити інженерний розрахунок', 'Заказать инженерный расчёт'),
                        onClick: () => onOrderService(tr('Інженерний розрахунок СЕС/ДБЖ', 'Инженерный расчёт СЭС/ИБП')),
                      },
                    })
                  }
                  className="group text-left bg-white/80 hover:bg-white rounded-xl border border-slate-200/90 hover:border-[#0b66b2]/60 px-4 py-3 transition-colors cursor-pointer"
                >
                  <dt className="flex items-start justify-between gap-2 text-[11px] font-semibold text-[#355675] mb-1">
                    <span>{label}</span>
                    <Maximize2 className="w-3 h-3 text-[#0b66b2]/55 group-hover:text-[#0b66b2] shrink-0 mt-0.5 transition-colors" />
                  </dt>
                  <dd className="font-mono text-base sm:text-lg font-extrabold text-[#07213e] tabular-nums">
                    {value}
                  </dd>
                </button>
              );
            })}
          </dl>
        </div>
      </header>

      <section className="relative overflow-hidden isolate ec-section">
        <VideoBackground position="absolute" tone="light" tint="ocean" start={20} end={32} brightness={0.56} />
        <div className="relative ec-container space-y-12 break-words hyphens-none">
          <div className="ec-glass-plate rounded-2xl p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 rounded-xl w-fit" role="tablist" aria-label={tr('Фільтр напрямків послуг', 'Фильтр направлений услуг')}>
              <button
                type="button"
                role="tab"
                aria-selected={categoryFilter === 'all'}
                onClick={() => setCategoryFilter('all')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  categoryFilter === 'all' ? 'bg-[#0b66b2] text-white' : 'text-[#133659] hover:text-[#061c36]'
                }`}
              >
                {tr('Усі послуги (8)', 'Все услуги (8)')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={categoryFilter === 'montage'}
                onClick={() => setCategoryFilter('montage')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  categoryFilter === 'montage' ? 'bg-[#0b66b2] text-white' : 'text-[#133659] hover:text-[#061c36]'
                }`}
              >
                {tr('01. Монтаж під ключ (4)', '01. Монтаж под ключ (4)')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={categoryFilter === 'extra'}
                onClick={() => setCategoryFilter('extra')}
                className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  categoryFilter === 'extra' ? 'bg-[#0b66b2] text-white' : 'text-[#133659] hover:text-[#061c36]'
                }`}
              >
                {tr('02. Інжиніринг і сервіс (4)', '02. Инжиниринг и сервис (4)')}
              </button>
            </div>

            <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#133659]" aria-label={tr('Швидкі переходи по розділу', 'Быстрые переходы по разделу')}>
              <a href="#services-matrix" className="hover:text-[#0b66b2] hover:underline whitespace-nowrap shrink-0">
                {tr('Матриця параметрів', 'Матрица параметров')}
              </a>
              <a href="#services-standard" className="hover:text-[#0b66b2] hover:underline whitespace-nowrap shrink-0">
                {tr('5 етапів пусконаладки', '5 этапов пусконаладки')}
              </a>
              <a href="#services-standards" className="hover:text-[#0b66b2] hover:underline whitespace-nowrap shrink-0">
                {tr('Нормативи IEC / ПУЕ', 'Нормативы IEC / ПУЭ')}
              </a>
              <a href="#services-faq" className="hover:text-[#0b66b2] hover:underline whitespace-nowrap shrink-0">
                {tr('Технічні питання', 'Технические вопросы')}
              </a>
            </nav>
          </div>

          {showMontage && (
            <section aria-labelledby="services-montage-heading">
              <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 mb-7">
                <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                  {tr('01. Електромонтажні послуги під ключ', '01. Электромонтажные услуги под ключ')}
                </div>
                <h2
                  id="services-montage-heading"
                  className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance mb-2"
                >
                  {tr(
                    'Встановлення гібридних, мережевих СЕС та систем резервного живлення',
                    'Установка гибридных, сетевых СЭС и систем резервного питания',
                  )}
                </h2>
                <p className="text-sm text-[#133659] font-medium max-w-3xl">
                  {tr(
                    'Штатні сертифіковані бригади виконують повний комплекс робіт в Одесі та Одеській області: від кріплення покрівельного профілю та силової обв’язки до тестування захисту та передачі об’єкта в експлуатацію.',
                    'Штатные сертифицированные бригады выполняют полный комплекс работ в Одессе и Одесской области: от крепления кровельного профиля и силовой обвязки до тестирования защиты и ввода объекта в эксплуатацию.',
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
                {MONTAGE_SERVICES.map((svc) =>
                  renderServiceCard(
                    svc,
                    'Послуга',
                    tr('Замовити монтаж', 'Заказать монтаж'),
                    tr('Замовити', 'Заказать'),
                    'primary',
                  ),
                )}
              </div>
            </section>
          )}

          {showExtra && (
            <section aria-labelledby="services-engineering-heading" className={showMontage ? 'pt-8 border-t border-white/40' : ''}>
              <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 mb-7">
                <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                  {tr('02. Проєктування, аудит, сервіс і мережеве оформлення', '02. Проектирование, аудит, сервис и сетевое оформление')}
                </div>
                <h2
                  id="services-engineering-heading"
                  className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance mb-2"
                >
                  {tr(
                    'Додаткові інженерні послуги та технічний супровід СЕС',
                    'Дополнительные инженерные услуги и техническое сопровождение СЭС',
                  )}
                </h2>
                <p className="text-sm text-[#133659] font-medium max-w-3xl">
                  {tr(
                    'Інструментальні вимірювання перед проєктуванням, розробка проєктної документації ДБН/IEC, тепловізійне ТО діючих станцій та оформлення договору «Активний споживач» (Net Billing).',
                    'Инструментальные измерения перед проектированием, разработка проектной документации ДБН/IEC, тепловизионное ТО действующих станций и оформление договора «Активный потребитель» (Net Billing).',
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
                {EXTRA_SERVICES.map((svc) =>
                  renderServiceCard(
                    svc,
                    'Додаткова послуга',
                    tr('Залишити заявку', 'Оставить заявку'),
                    tr('Залишити заявку', 'Оставить заявку'),
                    'amber',
                  ),
                )}
              </div>
            </section>
          )}

          <section id="services-matrix" aria-labelledby="services-matrix-heading" className="pt-8 border-t border-white/40">
            <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 mb-6">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                {tr('03. Порівняльна технічна специфікація', '03. Сравнительная техническая спецификация')}
              </div>
              <h2
                id="services-matrix-heading"
                className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance mb-2"
              >
                {tr(
                  'Порівняльна матриця інженерних рішень, строків і гарантій',
                  'Сравнительная матрица инженерных решений, сроков и гарантий',
                )}
              </h2>
              <p className="text-sm text-[#133659] font-medium max-w-3xl">
                {tr(
                  'Фактичні технічні нормативи перемикання, обов’язкової автоматики захисту DC/AC та строків здачі об’єкта в експлуатацію.',
                  'Фактические технические нормативы переключения, обязательной автоматики защиты DC/AC и сроков сдачи объекта в эксплуатацию.',
                )}
              </p>
            </div>

            <div className="ec-glass-card rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200/80 bg-white/80">
                <span className="text-[11px] sm:text-xs font-semibold text-[#355675]">
                  {tr(
                    'Натисніть на будь-який рядок, щоб відкрити деталі, або розгорніть усю таблицю',
                    'Нажмите на любую строку для деталей или разверните всю таблицу',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setMatrixModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0b66b2]/30 bg-sky-50/90 hover:bg-[#0b66b2] hover:text-white px-3 py-1.5 text-xs font-extrabold text-[#0b66b2] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr('Розгорнути таблицю', 'Развернуть таблицу')}</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse table-auto">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/95 text-[10.5px] font-extrabold text-[#07213e] leading-tight">
                      <th scope="col" className="py-2 px-2.5 sm:px-3 sticky left-0 bg-slate-50/95 z-[1] min-w-[140px]">
                        {tr('Тип рішення', 'Тип решения')}
                      </th>
                      <th scope="col" className="py-2 px-2.5 whitespace-nowrap">
                        {tr('Потужність', 'Мощность')}
                      </th>
                      <th scope="col" className="py-2 px-2 whitespace-nowrap">
                        {tr('Перемик.', 'Перекл.')}
                      </th>
                      <th scope="col" className="py-2 px-2.5 min-w-[165px]">
                        {tr('Захист DC/AC', 'Защита DC/AC')}
                      </th>
                      <th scope="col" className="py-2 px-2 whitespace-nowrap">
                        {tr('Термін', 'Срок')}
                      </th>
                      <th scope="col" className="py-2 px-2.5 min-w-[120px]">
                        {tr('Гарантія', 'Гарантия')}
                      </th>
                      <th scope="col" className="py-2 px-2.5 min-w-[165px]">
                        {tr('Призначення', 'Назначение')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 text-[11.5px] leading-snug text-[#133659]">
                    {SERVICE_COMPARISON_MATRIX.map((row) => {
                      const solution = isRussian ? row.solutionRu : row.solutionUk;
                      return (
                        <tr
                          key={row.id}
                          tabIndex={0}
                          role="button"
                          aria-label={`${tr('Відкрити деталі', 'Открыть детали')}: ${solution}`}
                          onClick={() => openMatrixRowModal(row)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openMatrixRowModal(row);
                            }
                          }}
                          className="group hover:bg-sky-50/80 focus-visible:bg-sky-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0b66b2] transition-colors align-middle cursor-pointer"
                        >
                          <th
                            scope="row"
                            className="py-2 px-2.5 sm:px-3 font-extrabold text-[#061c36] sticky left-0 bg-white/95 group-hover:bg-sky-50/95 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <span>{solution}</span>
                              <Maximize2 className="w-3 h-3 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0" />
                            </span>
                          </th>
                          <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#07213e] tabular-nums whitespace-nowrap">
                            {row.powerRange}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] font-bold text-[#0b66b2] tabular-nums">
                            {row.switchTime}
                          </td>
                          <td className="py-2 px-2.5 font-medium">
                            {isRussian ? row.protectionRu : row.protectionUk}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] font-semibold text-[#07213e] tabular-nums whitespace-nowrap">
                            {isRussian ? row.timelineRu : row.timelineUk}
                          </td>
                          <td className="py-2 px-2.5 font-medium">
                            {isRussian ? row.warrantyRu : row.warrantyUk}
                          </td>
                          <td className="py-2 px-2.5 font-medium">
                            {isRussian ? row.bestForRu : row.bestForUk}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section id="services-standard" aria-labelledby="services-standard-heading" className="pt-8 border-t border-white/40">
            <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 mb-6">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                {tr('04. Регламент виконання робіт (HowTo)', '04. Регламент выполнения работ (HowTo)')}
              </div>
              <h2
                id="services-standard-heading"
                className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance mb-2"
              >
                {tr(
                  '5 обов’язкових етапів монтажу та пусконалагодження СЕС і ДБЖ',
                  '5 обязательных этапов монтажа и пусконаладки СЭС и ИБП',
                )}
              </h2>
              <p className="text-sm text-[#133659] font-medium max-w-3xl">
                {tr(
                  'Кожен об’єкт проходить стандартизовану процедуру інженерної перевірки за міжнародним протоколом IEC 62446-1 перед підписанням акта приймання-здачі.',
                  'Каждый объект проходит стандартизированную процедуру инженерной проверки по международному протоколу IEC 62446-1 перед подписанием акта сдачи-приёмки.',
                )}
              </p>
            </div>

            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
              {COMMISSIONING_STEPS.map((step) => {
                const title = isRussian ? step.titleRu : step.titleUk;
                const summary = isRussian ? step.summaryRu : step.summaryUk;
                const tools = isRussian ? step.toolsAndNormsRu : step.toolsAndNormsUk;
                return (
                  <li key={step.stepNumber}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr(`Регламент пусконалагодження · Етап ${step.stepNumber}`, `Регламент пусконаладки · Этап ${step.stepNumber}`),
                          title,
                          badge: `${tr('Етап', 'Этап')} ${step.stepNumber}`,
                          summary,
                          note: `${tr('Прилади та нормативи', 'Приборы и нормативы')}: ${tools}`,
                          primaryAction: {
                            label: tr('Замовити виїзд інженера', 'Заказать выезд инженера'),
                            onClick: () => onOrderService(`${tr('Етап', 'Этап')} ${step.stepNumber}: ${title}`),
                          },
                        })
                      }
                      className="group w-full h-full text-left ec-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 hover:border-[#0b66b2]/60 hover:shadow-lg transition-all cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="font-mono text-xs font-extrabold text-[#0b66b2] tabular-nums">
                            {tr(`Етап ${step.stepNumber}`, `Этап ${step.stepNumber}`)}
                          </span>
                          <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 transition-colors" />
                        </div>
                        <h3 className="text-sm sm:text-[15px] font-extrabold text-[#061c36] leading-snug mb-1.5">
                          {title}
                        </h3>
                        <p className="text-xs text-[#133659] font-medium leading-relaxed line-clamp-4">
                          {summary}
                        </p>
                      </div>
                      <div className="pt-2.5 border-t border-slate-200/80 text-[11px] font-mono font-semibold text-[#355675]">
                        {tools}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>

          <section id="services-standards" aria-labelledby="services-standards-heading" className="pt-8 border-t border-white/40 space-y-6">
            <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                {tr('05. Нормативна база та підтверджена експертиза', '05. Нормативная база и подтверждённая экспертиза')}
              </div>
              <h2
                id="services-standards-heading"
                className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance mb-5"
              >
                {tr(
                  'Стандарти безпеки, сертифікація та офіційне фінансування',
                  'Стандарты безопасности, сертификация и официальное финансирование',
                )}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-6">
                {ENGINEERING_STANDARDS.map((item) => {
                  const title = isRussian ? item.titleRu : item.titleUk;
                  const scope = isRussian ? item.scopeRu : item.scopeUk;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Нормативна база Energo Comfort', 'Нормативная база Energo Comfort'),
                          title,
                          badge: item.code,
                          summary: scope,
                          primaryAction: {
                            label: tr('Отримати консультацію інженера', 'Получить консультацию инженера'),
                            onClick: () => onOrderService(`${item.code}: ${title}`),
                          },
                        })
                      }
                      className="group text-left rounded-xl border border-slate-200/90 hover:border-[#0b66b2]/60 bg-white/85 hover:bg-white p-4 sm:p-5 transition-all cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-mono text-xs font-extrabold text-[#0b66b2]">{item.code}</span>
                        <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 transition-colors" />
                      </div>
                      <h3 className="text-base font-extrabold text-[#061c36] mb-1.5">{title}</h3>
                      <p className="text-xs sm:text-[13px] text-[#133659] font-medium leading-relaxed">
                        {scope}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-sky-200/90 bg-sky-50/75 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                    {tr('Фінансування робіт та обладнання під 0% (КМУ №673)', 'Финансирование работ и оборудования под 0% (КМУ №673)')}
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-[#1c3d5e] max-w-2xl">
                    {tr(
                      'Монтаж під ключ разом із комплектом СЕС/ДБЖ 1–10 кВт можна включити в єдиний рахунок-фактуру за держпрограмою Ощадбанку 0% (до 480 000 ₴ без застави на 12–120 міс.).',
                      'Монтаж под ключ вместе с комплектом СЭС/ИБП 1–10 кВт можно включить в единый счёт-фактуру по госпрограмме Ощадбанка 0% (до 480 000 ₴ без залога на 12–120 мес.).',
                    )}
                  </p>
                </div>
                <a
                  href="/credit-terms"
                  onClick={(e) => {
                    if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigateCreditTerms();
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] px-4 py-2.5 text-xs font-extrabold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {tr('Умови розстрочки та кредиту', 'Условия рассрочки и кредита')}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>
          </section>

          <section id="services-faq" aria-labelledby="services-faq-heading" className="pt-8 border-t border-white/40">
            <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 lg:p-7 mb-6">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                {tr('06. Технічна довідка та відповіді інженерів', '06. Техническая справка и ответы инженеров')}
              </div>
              <h2
                id="services-faq-heading"
                className="text-[clamp(1.25rem,3.6vw,1.875rem)] font-extrabold text-[#07213e] leading-tight text-balance"
              >
                {tr(
                  'Часті запитання щодо монтажу, захисту та оформлення СЕС',
                  'Частые вопросы по монтажу, защите и оформлению СЭС',
                )}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {SERVICES_FAQ_ITEMS.map((faq) => {
                const q = isRussian ? faq.qRu : faq.qUk;
                const a = isRussian ? faq.aRu : faq.aUk;
                return (
                  <button
                    key={faq.id}
                    type="button"
                    onClick={() =>
                      setExpandedDetail({
                        kicker: tr('Відповідь інженера Energo Comfort', 'Ответ инженера Energo Comfort'),
                        title: q,
                        summary: a,
                        primaryAction: {
                          label: tr('Задати питання інженеру', 'Задать вопрос инженеру'),
                          onClick: () => onOrderService(`${tr('Питання', 'Вопрос')}: ${q}`),
                        },
                      })
                    }
                    className="group text-left ec-glass-card rounded-2xl p-4 sm:p-5 hover:border-[#0b66b2]/60 hover:shadow-lg transition-all cursor-pointer flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm sm:text-base font-extrabold text-[#061c36] leading-snug">{q}</h3>
                      <Maximize2 className="w-3.5 h-3.5 text-[#0b66b2]/45 group-hover:text-[#0b66b2] shrink-0 mt-1 transition-colors" />
                    </div>
                    <p className="text-xs sm:text-sm text-[#133659] font-medium leading-relaxed line-clamp-3">
                      {a}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <footer className="ec-glass-plate rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#133659]">
            <div className="space-y-1">
              <div className="font-extrabold text-[#07213e]">
                {tr('Інженерна служба та офіційний склад Energo Comfort', 'Инженерная служба и официальный склад Energo Comfort')}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                <span>{COMPANY_INFO.address}</span>
                <span aria-hidden="true">·</span>
                <span>{COMPANY_INFO.schedule}</span>
                <span aria-hidden="true">·</span>
                <a href={COMPANY_INFO.phone1Href} className="font-mono font-bold text-[#0b66b2] hover:underline">
                  {COMPANY_INFO.phone1}
                </a>
                <span aria-hidden="true">·</span>
                <a href={`mailto:${COMPANY_INFO.email}`} className="font-mono font-semibold text-[#0b66b2] hover:underline">
                  {COMPANY_INFO.email}
                </a>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onOrderService(
                  tr('Консультація головного інженера Energo Comfort', 'Консультация главного инженера Energo Comfort'),
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#07213e] hover:bg-[#0b66b2] px-4 py-2.5 text-xs font-extrabold text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Зв’язатися з інженером', 'Связаться с инженером')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </footer>
        </div>
      </section>

      <TableZoomModal
        open={matrixModalOpen}
        onClose={() => setMatrixModalOpen(false)}
        kicker={tr('03. Порівняльна технічна специфікація', '03. Сравнительная техническая спецификация')}
        title={tr(
          'Порівняльна матриця інженерних рішень, строків і гарантій',
          'Сравнительная матрица инженерных решений, сроков и гарантий',
        )}
        subtitle={tr(
          'Використовуйте перемикач A-/A/A+ у правому верхньому кутку для зручного читання',
          'Используйте переключатель A-/A/A+ в правом верхнем углу для удобного чтения',
        )}
        defaultZoom="normal"
        footerNote={tr(
          'Натисніть на будь-який рядок, щоб відкрити картку конкретного рішення',
          'Нажмите на любую строку, чтобы открыть карточку конкретного решения',
        )}
        footerAction={{
          label: tr('Замовити інженерний розрахунок', 'Заказать инженерный расчёт'),
          onClick: () =>
            onOrderService(
              tr('Інженерний аудит та кошторис монтажу СЕС/ДБЖ', 'Инженерный аудит и смета монтажа СЭС/ИБП'),
            ),
        }}
      >
        {(zoom) => (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className={`w-full text-left border-collapse ${zoom.tableText}`}>
              <thead>
                <tr className="border-b border-slate-200 bg-sky-50/90 font-extrabold text-[#07213e]">
                  <th scope="col" className={`${zoom.headCell} sticky left-0 bg-sky-50/95 z-[1]`}>
                    {tr('Тип рішення', 'Тип решения')}
                  </th>
                  <th scope="col" className={zoom.headCell}>{tr('Потужність / Ємність', 'Мощность / Ёмкость')}</th>
                  <th scope="col" className={zoom.headCell}>{tr('Перемикання', 'Переключение')}</th>
                  <th scope="col" className={zoom.headCell}>{tr('Обов’язковий захист DC/AC', 'Обязательная защита DC/AC')}</th>
                  <th scope="col" className={zoom.headCell}>{tr('Термін робіт', 'Срок работ')}</th>
                  <th scope="col" className={zoom.headCell}>{tr('Гарантія', 'Гарантия')}</th>
                  <th scope="col" className={zoom.headCell}>{tr('Призначення', 'Назначение')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-[#133659]">
                {SERVICE_COMPARISON_MATRIX.map((row) => {
                  const solution = isRussian ? row.solutionRu : row.solutionUk;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setMatrixModalOpen(false);
                        openMatrixRowModal(row);
                      }}
                      className="hover:bg-sky-50/75 transition-colors cursor-pointer align-top"
                    >
                      <th scope="row" className={`${zoom.bodyCell} font-extrabold text-[#061c36] sticky left-0 bg-white`}>
                        {solution}
                      </th>
                      <td className={`${zoom.bodyCell} font-mono font-semibold text-[#07213e] tabular-nums whitespace-nowrap`}>
                        {row.powerRange}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono font-bold text-[#0b66b2] tabular-nums whitespace-nowrap`}>
                        {row.switchTime}
                      </td>
                      <td className={`${zoom.bodyCell} font-medium min-w-[220px]`}>
                        {isRussian ? row.protectionRu : row.protectionUk}
                      </td>
                      <td className={`${zoom.bodyCell} font-mono font-semibold text-[#07213e] tabular-nums whitespace-nowrap`}>
                        {isRussian ? row.timelineRu : row.timelineUk}
                      </td>
                      <td className={`${zoom.bodyCell} font-medium whitespace-nowrap`}>
                        {isRussian ? row.warrantyRu : row.warrantyUk}
                      </td>
                      <td className={`${zoom.bodyCell} font-medium min-w-[220px]`}>
                        {isRussian ? row.bestForRu : row.bestForUk}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </TableZoomModal>

      <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
    </main>
  );
}
