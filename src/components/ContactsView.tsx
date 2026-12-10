import { useState } from 'react';
import { Building2, Clock, FileText, Mail, MapPin, Phone, RotateCcw, ShieldCheck, Truck, Wrench, Zap } from 'lucide-react';
import { COMPANY_INFO } from '../data/siteContent.ts';
import { tr } from '../lib/i18n.ts';
import { track, trackEvent } from '../lib/analytics.ts';
import { SocialIcons } from './SocialIcons.tsx';
import { VideoBackground } from './VideoBackground.tsx';
import { ExpandableDetailModal, type ExpandableDetailItem } from './ExpandableDetailModal.tsx';
import type { SocialLinksConfig } from '../types.ts';

interface ContactsViewProps {
  onBackHome?: () => void;
  onOpenLeadModal: (topic: string) => void;
  onNavigateCreditTerms?: () => void;
  socialLinks: SocialLinksConfig;
}

export function ContactsView({ onOpenLeadModal, onNavigateCreditTerms, socialLinks }: ContactsViewProps) {
  const [expandedDetail, setExpandedDetail] = useState<ExpandableDetailItem | null>(null);

  return (
    <div>
      <section className="ec-banner text-[#07213e] break-words hyphens-none">
        <div className="ec-container">
          <h1 className="text-[clamp(1.25rem,4.8vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-2">
            {tr('Ми на зв’язку та раді відповісти на ваші питання')}
          </h1>
          <p className="text-sm text-[#1c3d5e] font-medium max-w-2xl">
            {tr('Головний офіс, склад обладнання та інженерний відділ компанії Energo Comfort в Одесі.')}
          </p>
        </div>
      </section>

      <section className="relative overflow-hidden isolate ec-section">
        <VideoBackground position="absolute" tone="light" tint="azure" start={14} end={26} brightness={0.56} />
        <div className="relative ec-container grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch break-words hyphens-none">
          <div className="lg:col-span-5 ec-glass-card rounded-2xl p-4 sm:p-6 lg:p-7 h-full flex flex-col justify-between">
            <div>
              <div className="mb-6">
                <div className="text-xs font-extrabold text-[#0b66b2] mb-1">{tr('Контакти')}</div>
                <h2 className="text-2xl font-extrabold text-[#061c36]">{tr('Зв’яжіться з нами')}</h2>
                <p className="mt-2 text-sm text-[#133659] font-medium leading-[1.6]">{tr('Проконсультуємо щодо обладнання, монтажу та підбору системи.')}</p>
              </div>

              <div className="space-y-3">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Локація в Одесі', 'Локация в Одессе'),
                      title: tr('Головний офіс та склад Energo Comfort', 'Главный офис и склад Energo Comfort'),
                      badge: tr('Самовивіз і шоурум', 'Самовывоз и шоурум'),
                      summary: tr(COMPANY_INFO.address, 'Украина, г. Одесса, ул. Европейская, 93'),
                      details: [
                        tr('Шоурум із демонстраційними стендами гібридних інверторів Deye/SolaX та LiFePO4 АКБ.', 'Шоурум с демонстрационными стендами гибридных инверторов Deye/SolaX и LiFePO4 АКБ.'),
                        tr('Самовивіз оплачених чи зарезервованих комплектів зі складу в Одесі за погодженням часу.', 'Самовывоз оплаченных или зарезервированных комплектов со склада в Одессе по согласованию времени.'),
                      ],
                      primaryAction: {
                        label: tr('Записатися на візит', 'Записаться на визит'),
                        onClick: () => onOpenLeadModal('Візит до офісу Energo Comfort (Одеса)'),
                      },
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                  className="flex items-start gap-3 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e6f3ff] text-[#0b66b2]"><MapPin className="h-5 w-5" /></span>
                  <div>
                    <p className="text-xs font-bold text-[#133659]">{tr('Головний офіс')}</p>
                    <p className="mt-1 text-sm font-bold text-[#061c36]">{tr(COMPANY_INFO.address, 'Украина, г. Одесса, ул. Европейская, 93')}</p>
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Гаряча лінія та інженерний відділ', 'Горячая линия и инженерный отдел'),
                      title: tr('Контактні телефони', 'Контактные телефоны'),
                      summary: `${COMPANY_INFO.phone1} · ${COMPANY_INFO.phone2}`,
                      details: [
                        tr('Консультація щодо наявності на складі в Одесі та термінів доставки Новою Поштою.', 'Консультация по наличию на складе в Одессе и срокам доставки Новой Почтой.'),
                        tr('Підбір інвертора, АКБ і захисної автоматики за параметрами вашої мережі.', 'Подбор инвертора, АКБ и защитной автоматики по параметрам вашей сети.'),
                      ],
                      primaryAction: {
                        label: tr('Замовити зворотний дзвінок', 'Заказать обратный звонок'),
                        onClick: () => onOpenLeadModal('Зворотний дзвінок зі сторінки Контакти'),
                      },
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                  className="flex items-start gap-3 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e6f3ff] text-[#0b66b2]"><Phone className="h-5 w-5" /></span>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-[#133659]">{tr('Телефони')}</p>
                    <a
                      href={COMPANY_INFO.phone1Href}
                      onClick={(e) => {
                        e.stopPropagation();
                        track({ name: 'phone_click', placement: 'section', scenario: 'unspecified' });
                      }}
                      className="block text-sm font-bold text-[#0b66b2] hover:underline"
                    >
                      {COMPANY_INFO.phone1}
                    </a>
                    <a
                      href={COMPANY_INFO.phone2Href}
                      onClick={(e) => {
                        e.stopPropagation();
                        track({ name: 'phone_click', placement: 'section', scenario: 'unspecified' });
                      }}
                      className="block text-sm font-bold text-[#0b66b2] hover:underline"
                    >
                      {COMPANY_INFO.phone2}
                    </a>
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Офіційне листування', 'Официальная переписка'),
                      title: tr('Електронна пошта', 'Электронная почта'),
                      summary: COMPANY_INFO.email,
                      details: [
                        tr('Надсилайте однолінійні схеми, проєктну документацію чи запити на комерційну пропозицію B2B.', 'Отправляйте однолинейные схемы, проектную документацию или запросы на коммерческое предложение B2B.'),
                        tr('Оперативна підготовка рахунків-фактур для Ощадбанку 0% або оплати з ПДВ / ФОП.', 'Оперативная подготовка счетов-фактур для Ощадбанка 0% или оплаты с НДС / ФЛП.'),
                      ],
                      primaryAction: {
                        label: tr('Надіслати запит менеджеру', 'Отправить запрос менеджеру'),
                        onClick: () => onOpenLeadModal('Запит КП на email'),
                      },
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                  className="flex items-start gap-3 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e6f3ff] text-[#0b66b2]"><Mail className="h-5 w-5" /></span>
                  <div>
                    <p className="text-xs font-bold text-[#133659]">{tr('Електронна пошта')}</p>
                    <a
                      href={`mailto:${COMPANY_INFO.email}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        trackEvent('contact', { channel: 'email', placement: 'section' });
                      }}
                      className="mt-1 block break-all text-sm font-bold text-[#0b66b2] hover:underline"
                    >
                      {COMPANY_INFO.email}
                    </a>
                  </div>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedDetail({
                      kicker: tr('Графік прийому та відвантаження', 'График приёма и отгрузки'),
                      title: tr('Режим роботи Energo Comfort', 'Режим работы Energo Comfort'),
                      summary: COMPANY_INFO.schedule,
                      details: [
                        tr('Онлайн-кошик, калькулятор та заявки на зворотний дзвінок працюють цілодобово 24/7.', 'Онлайн-корзина, калькулятор и заявки на обратный звонок работают круглосуточно 24/7.'),
                        tr('Виїзди монтажних бригад по Одесі та області — за узгодженим графіком.', 'Выезды монтажных бригад по Одессе и области — по согласованному графику.'),
                      ],
                      primaryAction: {
                        label: tr('Замовити зворотний дзвінок', 'Заказать обратный звонок'),
                        onClick: () => onOpenLeadModal('Консультація за графіком роботи'),
                      },
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                  className="flex items-center gap-3 border-t border-sky-200/75 pt-4 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e6f3ff] text-[#0b66b2]"><Clock className="h-5 w-5" /></span>
                  <div>
                    <p className="text-xs font-bold text-[#133659]">{tr('Графік роботи')}</p>
                    <p className="mt-1 text-sm font-bold text-[#061c36]">{COMPANY_INFO.schedule}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-sky-200/75 pt-5">
              <SocialIcons links={socialLinks} variant="light" />
              <div className="flex flex-wrap gap-2">
                <a href={COMPANY_INFO.phone1Href} onClick={() => track({ name: 'phone_click', placement: 'section', scenario: 'unspecified' })} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#0b66b2] px-4 text-sm font-bold text-white hover:bg-[#08508e] whitespace-nowrap">{tr('Зателефонувати')}</a>
                <button type="button" onClick={() => onOpenLeadModal('Консультація зі сторінки Контакти')} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-sky-200 bg-white/90 px-4 text-sm font-bold text-[#061c36] hover:bg-white whitespace-nowrap cursor-pointer">{tr('Замовити дзвінок')}</button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 min-h-[380px] h-full overflow-hidden rounded-2xl border border-white/75 bg-sky-100/70 shadow-lg sm:min-h-[440px]">
            <iframe
              title={tr('Google Maps — Energo Comfort, Одеса, вулиця Європейська, 93', 'Google Maps — Energo Comfort, Одесса, улица Европейская, 93')}
              src={`https://maps.google.com/maps?q=${encodeURIComponent(COMPANY_INFO.address)}&z=16&output=embed`}
              className="h-full min-h-[380px] w-full border-0 sm:min-h-[440px]"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden isolate border-t border-white/25 ec-section">
        <VideoBackground position="absolute" tone="light" tint="sapphire" start={44} end={56} brightness={0.56} />
        <div className="relative ec-container">
          <div className="ec-glass-card rounded-2xl p-6 sm:p-8 break-words hyphens-none">
            <div className="pb-5 border-b border-sky-200/75 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
              <div>
                <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                  {tr('Про компанію та умови')}
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#061c36]">
                  {tr('Energo Comfort — сонячна енергетика, гарантія та сервіс', 'Energo Comfort — солнечная энергетика, гарантия и сервис')}
                </h2>
                <p className="mt-2 text-sm text-[#133659] font-medium leading-[1.65] max-w-3xl">
                  {tr(
                    'Спеціалізований інтернет-магазин та інженерна компанія в Одесі (energocomfort.shop). Забезпечуємо приватні будинки, квартири та комерційні об’єкти сонячними електростанціями, системами резервного живлення й накопичення енергії під ключ — від аудиту та підбору обладнання до монтажу, оформлення «зеленого тарифу» та сервісного супроводу.',
                    'Специализированный интернет-магазин и инженерная компания в Одессе (energocomfort.shop). Обеспечиваем частные дома, квартиры и коммерческие объекты солнечными электростанциями, системами резервного питания и накопления энергии под ключ — от аудита и подбора оборудования до монтажа, оформления «зелёного тарифа» и сервисного сопровождения.',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <a
                  href="/credit-terms"
                  onClick={(e) => {
                    if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onNavigateCreditTerms();
                    }
                  }}
                  className="inline-flex min-h-9 items-center justify-center rounded-lg border border-sky-300 bg-[#e6f2fc] px-3.5 text-xs font-extrabold text-[#0b66b2] hover:bg-[#d7ebfb] transition-colors"
                >
                  {tr('Умови розстрочки 0%', 'Условия рассрочки 0%')}
                </a>
                <a
                  href="/payment-delivery"
                  className="inline-flex min-h-9 items-center justify-center rounded-lg border border-sky-200 bg-white/85 px-3.5 text-xs font-bold text-[#061c36] hover:bg-white transition-colors"
                >
                  {tr('Оплата і доставка')}
                </a>
                <a
                  href="/public-offer"
                  className="inline-flex min-h-9 items-center justify-center rounded-lg border border-sky-200 bg-white/85 px-3.5 text-xs font-bold text-[#061c36] hover:bg-white transition-colors"
                >
                  {tr('Публічна оферта')}
                </a>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
              <div className="space-y-4">
                <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0b66b2]">
                  {tr('Про компанію та інженерний підхід', 'О компании и инженерном подходе')}
                </h3>
                <div className="space-y-2.5 text-sm text-[#133659] font-medium leading-[1.65]">
                  {[
                    {
                      Icon: Building2,
                      titleUk: 'Досвід і команда в Одесі:',
                      titleRu: 'Опыт и команда в Одессе:',
                      bodyUk:
                        'сертифіковані інженери та монтажні бригади реалізують проєкти B2C (квартири, котеджі, дачі) і B2B (СТО, заводи, готелі, навчальні заклади, офісні центри) в Одесі та Одеській області.',
                      bodyRu:
                        'сертифицированные инженеры и монтажные бригады реализуют проекты B2C (квартиры, коттеджи, дачи) и B2B (СТО, заводы, отели, учебные заведения, офисные центры) в Одессе и Одесской области.',
                    },
                    {
                      Icon: Zap,
                      titleUk: 'Повний цикл робіт «під ключ»:',
                      titleRu: 'Полный цикл работ «под ключ»:',
                      bodyUk:
                        'інструментальний аудит споживання й пускових струмів, розрахунок окупності, 3D-проєктування на скатних/плоских покрівлях і наземних конструкціях, монтаж захисту AC/DC та грозозахисту (резервне живлення за 1–2 дні, СЕС за 2–5 днів).',
                      bodyRu:
                        'инструментальный аудит потребления и пусковых токов, расчёт окупаемости, 3D-проектирование на скатных/плоских кровлях и наземных конструкциях, монтаж защиты AC/DC и грозозащиты (резервное питание за 1–2 дня, СЭС за 2–5 дней).',
                    },
                    {
                      Icon: Wrench,
                      titleUk: 'Сертифіковане обладнання та сервіс:',
                      titleRu: 'Сертифицированное оборудование и сервис:',
                      bodyUk:
                        'прямі поставки інверторів Deye, SolaX Power, Solis, Huawei, MUST, сонячних панелей Jinko Solar, JA Solar, TW Solar і безпечних LiFePO4 АКБ Deye, Dyness, BYD, Pylontech. Допомога в оформленні «зеленого тарифу» чи статусу «активного споживача», підключення хмарного моніторингу та планове ТО.',
                      bodyRu:
                        'прямые поставки инверторов Deye, SolaX Power, Solis, Huawei, MUST, солнечных панелей Jinko Solar, JA Solar, TW Solar и безопасных LiFePO4 АКБ Deye, Dyness, BYD, Pylontech. Помощь в оформлении «зелёного тарифа» или статуса «активного потребителя», подключение облачного мониторинга и плановое ТО.',
                    },
                  ].map(({ Icon, titleUk, titleRu, bodyUk, bodyRu }) => (
                    <button
                      key={titleUk}
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Інженерний підхід', 'Инженерный подход'),
                          title: tr(titleUk, titleRu).replace(/:$/, ''),
                          summary: tr(bodyUk, bodyRu),
                          primaryAction: {
                            label: tr('Замовити консультацію інженера', 'Заказать консультацию инженера'),
                            onClick: () => onOpenLeadModal(tr(titleUk, titleRu)),
                          },
                        })
                      }
                      className="w-full flex items-start gap-3 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors text-left cursor-pointer"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e6f3ff] text-[#0b66b2] mt-0.5">
                        <Icon className="w-4 h-4" />
                      </span>
                      <p>
                        <strong className="text-[#061c36]">{tr(titleUk, titleRu)}</strong>{' '}
                        {tr(bodyUk, bodyRu)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0b66b2]">
                  {tr('Гарантія, повернення та оферта')}
                </h3>
                <div className="space-y-2.5 text-sm text-[#133659] font-medium leading-[1.65]">
                  {[
                    {
                      Icon: ShieldCheck,
                      titleUk: 'Офіційна гарантія на техніку і монтаж:',
                      titleRu: 'Официальная гарантия на технику и монтаж:',
                      bodyUk:
                        'заводська гарантія на інвертори та СНЕ (5–12 років), LiFePO4 акумулятори (до 10 років, ресурс понад 6 000 циклів), генерацію сонячних панелей (до 25 років) та гарантія на монтажні роботи від 2 років.',
                      bodyRu:
                        'заводская гарантия на инверторы и СНЭ (5–12 лет), LiFePO4 аккумуляторы (до 10 лет, ресурс свыше 6 000 циклов), генерацию солнечных панелей (до 25 лет) и гарантия на монтажные работы от 2 лет.',
                    },
                    {
                      Icon: Truck,
                      titleUk: 'Оплата та доставка по Україні:',
                      titleRu: 'Оплата и доставка по Украине:',
                      bodyUk:
                        'самовивіз зі складу в Одесі (вул. Європейська, 93) або доставка «Новою Поштою» на відділення чи адресно у посиленому пакуванні / на палеті зі страхуванням повної вартості. Доступний розрахунок за реквізитами (ФОП/ТОВ з ПДВ), переказом або післяплатою після перевірки сумісності інженером.',
                      bodyRu:
                        'самовывоз со склада в Одессе (ул. Европейская, 93) или доставка «Новой Почтой» в отделение либо адресно в усиленной упаковке / на паллете со страхованием полной стоимости. Доступна оплата по реквизитам (ФЛП/ООО с НДС), переводом или наложенным платежом после проверки совместимости инженером.',
                    },
                    {
                      Icon: RotateCcw,
                      titleUk: 'Повернення та обмін (14 днів):',
                      titleRu: 'Возврат и обмен (14 дней):',
                      bodyUk:
                        'згідно із Законом України «Про захист прав споживачів» за збереження пломб, заводської упаковки, товарного вигляду та повної комплектації. У разі виявлення виробничого браку витрати на логістику компенсує компанія.',
                      bodyRu:
                        'в соответствии с Законом Украины «О защите прав потребителей» при сохранении пломб, заводской упаковки, товарного вида и полной комплектации. При выявлении производственного брака расходы на логистику компенсирует компания.',
                    },
                    {
                      Icon: FileText,
                      titleUk: 'Конфіденційність та публічна оферта:',
                      titleRu: 'Конфиденциальность и публичная оферта:',
                      bodyUk:
                        'продаж і сервіс регулюються публічною офертою; персональні дані використовуються виключно для інженерного розрахунку, оформлення замовлень, доставки та гарантійного супроводу.',
                      bodyRu:
                        'продажа и сервис регулируются публичной офертой; персональные данные используются исключительно для инженерного расчёта, оформления заказов, доставки и гарантийного сопровождения.',
                    },
                  ].map(({ Icon, titleUk, titleRu, bodyUk, bodyRu }) => (
                    <button
                      key={titleUk}
                      type="button"
                      onClick={() =>
                        setExpandedDetail({
                          kicker: tr('Умови та гарантії', 'Условия и гарантии'),
                          title: tr(titleUk, titleRu).replace(/:$/, ''),
                          summary: tr(bodyUk, bodyRu),
                          primaryAction: {
                            label: tr('Задати питання менеджеру', 'Задать вопрос менеджеру'),
                            onClick: () => onOpenLeadModal(tr(titleUk, titleRu)),
                          },
                        })
                      }
                      className="w-full flex items-start gap-3 p-2.5 -mx-2.5 rounded-xl hover:bg-white/70 transition-colors text-left cursor-pointer"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0d9488] mt-0.5">
                        <Icon className="w-4 h-4" />
                      </span>
                      <p>
                        <strong className="text-[#061c36]">{tr(titleUk, titleRu)}</strong>{' '}
                        {tr(bodyUk, bodyRu)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
    </div>
  );
}
