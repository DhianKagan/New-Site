import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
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
  const [categoryFilter, setCategoryFilter] = useState<ServiceCategoryFilter>('all');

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
            {SERVICES_KEY_METRICS.map((metric) => (
              <div key={metric.valueUk} className="bg-white/75 rounded-xl border border-slate-200/90 px-4 py-3">
                <dt className="text-[11px] font-semibold text-[#355675] mb-1">
                  {isRussian ? metric.labelRu : metric.labelUk}
                </dt>
                <dd className="font-mono text-base sm:text-lg font-extrabold text-[#07213e] tabular-nums">
                  {isRussian ? metric.valueRu : metric.valueUk}
                </dd>
              </div>
            ))}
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
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-extrabold text-[#07213e]">
                      <th scope="col" className="py-3.5 px-4">{tr('Тип рішення', 'Тип решения')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Потужність / Ємність', 'Мощность / Ёмкость')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Перемикання', 'Переключение')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Обов’язковий захист DC/AC', 'Обязательная защита DC/AC')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Термін робіт', 'Срок работ')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Гарантія', 'Гарантия')}</th>
                      <th scope="col" className="py-3.5 px-4">{tr('Призначення', 'Назначение')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 text-xs text-[#133659]">
                    {SERVICE_COMPARISON_MATRIX.map((row) => (
                      <tr key={row.id} className="hover:bg-sky-50/40 transition-colors align-top">
                        <th scope="row" className="py-3.5 px-4 font-extrabold text-[#061c36] whitespace-nowrap">
                          {isRussian ? row.solutionRu : row.solutionUk}
                        </th>
                        <td className="py-3.5 px-4 font-mono font-semibold text-[#07213e] tabular-nums whitespace-nowrap">
                          {row.powerRange}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-[#0b66b2] tabular-nums whitespace-nowrap">
                          {row.switchTime}
                        </td>
                        <td className="py-3.5 px-4 font-medium min-w-[200px]">
                          {isRussian ? row.protectionRu : row.protectionUk}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-[#07213e] tabular-nums whitespace-nowrap">
                          {isRussian ? row.timelineRu : row.timelineUk}
                        </td>
                        <td className="py-3.5 px-4 font-medium whitespace-nowrap">
                          {isRussian ? row.warrantyRu : row.warrantyUk}
                        </td>
                        <td className="py-3.5 px-4 font-medium min-w-[210px]">
                          {isRussian ? row.bestForRu : row.bestForUk}
                        </td>
                      </tr>
                    ))}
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

            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              {COMMISSIONING_STEPS.map((step) => (
                <li
                  key={step.stepNumber}
                  className="ec-glass-card rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="font-mono text-xs font-extrabold text-[#0b66b2] tabular-nums mb-1.5">
                      {tr(`Етап ${step.stepNumber}`, `Этап ${step.stepNumber}`)}
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#061c36] leading-snug mb-2">
                      {isRussian ? step.titleRu : step.titleUk}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[#133659] font-medium leading-relaxed">
                      {isRussian ? step.summaryRu : step.summaryUk}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-200/80 text-[11px] font-mono font-semibold text-[#355675]">
                    {isRussian ? step.toolsAndNormsRu : step.toolsAndNormsUk}
                  </div>
                </li>
              ))}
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                {ENGINEERING_STANDARDS.map((item) => (
                  <article key={item.code} className="rounded-xl border border-slate-200/90 bg-white/85 p-4 sm:p-5">
                    <div className="font-mono text-xs font-extrabold text-[#0b66b2] mb-1">{item.code}</div>
                    <h3 className="text-base font-extrabold text-[#061c36] mb-1.5">
                      {isRussian ? item.titleRu : item.titleUk}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[#133659] font-medium leading-relaxed">
                      {isRussian ? item.scopeRu : item.scopeUk}
                    </p>
                  </article>
                ))}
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {SERVICES_FAQ_ITEMS.map((faq) => (
                <article key={faq.id} className="ec-glass-card rounded-2xl p-5 sm:p-6">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#061c36] mb-2 leading-snug">
                    {isRussian ? faq.qRu : faq.qUk}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#133659] font-medium leading-relaxed">
                    {isRussian ? faq.aRu : faq.aUk}
                  </p>
                </article>
              ))}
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

      <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
    </main>
  );
}
