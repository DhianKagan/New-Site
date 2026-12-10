import { useState } from 'react';
import { Check, ArrowRight } from 'lucide-react';
import { EXTRA_SERVICES, MONTAGE_SERVICES } from '../data/siteContent.ts';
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

export function ServicesView({ onOrderService, onNavigateCreditTerms, usdUahRate }: ServicesViewProps) {
  const isRussian = getActiveLocale() === 'ru';
  const [expandedDetail, setExpandedDetail] = useState<ExpandableDetailItem | null>(null);

  const formatPriceLabel = (label: string) =>
    label.replace(/\$(\d+(?:[.,]\d+)?)/g, (_match, amount: string) =>
      formatUahFromUsd(Number(amount.replace(',', '.')), usdUahRate),
    );

  const openServiceModal = (
    svc: (typeof MONTAGE_SERVICES)[number] | (typeof EXTRA_SERVICES)[number],
    orderPrefix: string,
    actionLabel: string,
  ) => {
    const kicker = isRussian ? svc.kickerRu ?? svc.kicker : svc.kicker;
    const title = isRussian ? svc.titleRu ?? svc.title : svc.title;
    const summary = isRussian ? svc.summaryRu ?? svc.summary : svc.summary;
    const bullets = isRussian ? svc.bulletsRu ?? svc.bullets : svc.bullets;
    const priceLabel = formatPriceLabel(isRussian ? svc.priceLabelRu ?? svc.priceLabel : svc.priceLabel);

    setExpandedDetail({
      kicker,
      title,
      badge: priceLabel,
      image: svc.image,
      imageAlt: svc.imageAlt ?? title,
      summary,
      details: bullets,
      note: tr(
        'Інженер виконує вимірювання пускових струмів, перевіряє фазність і формує фінальний кошторис у гривнях до початку робіт.',
        'Инженер выполняет замеры пусковых токов, проверяет фазность и формирует итоговую смету в гривнах до начала работ.',
      ),
      primaryAction: {
        label: actionLabel,
        onClick: () => onOrderService(`${orderPrefix}: ${svc.title}`),
      },
      secondaryAction: onNavigateCreditTerms
        ? {
            label: tr('Оплата частинами 0%', 'Рассрочка 0%'),
            onClick: onNavigateCreditTerms,
          }
        : undefined,
    });
  };

  return (
    <div>
      <section className="ec-banner text-[#07213e] break-words hyphens-none">
        <div className="ec-container">
          <h1 className="text-[clamp(1.25rem,4.8vw,1.875rem)] font-extrabold text-[#07213e] leading-tight mb-2">
            {tr('Послуги монтажу СЕС та додатковий інженерний сервіс')}
          </h1>
          <p className="text-sm text-[#1c3d5e] font-medium max-w-2xl">
            {tr('Власний монтажний підрозділ в Одесі та Одеській області. Від аудиту електромережі до пусконалагодження і юридичного супроводу «зеленого тарифу».', 'Своя монтажная команда в Одессе и области: от аудита электросети и пусконаладки до сопровождения оформления «зелёного тарифа».')}
          </p>
        </div>
      </section>

      <section className="relative overflow-hidden isolate ec-section">
        <VideoBackground position="absolute" tone="light" tint="ocean" start={20} end={32} brightness={0.56} />
        <div className="relative ec-container space-y-12 break-words hyphens-none">
          <div>
            <div className="ec-glass-plate rounded-2xl p-4 sm:p-6 lg:p-7 mb-7">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">{tr('Напрямок 01')}</div>
              <h2 className="text-[clamp(1.2rem,4.5vw,1.875rem)] font-extrabold text-[#07213e] leading-tight">{tr('Послуги монтажу під ключ')}</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              {MONTAGE_SERVICES.map((svc) => (
                <article
                  key={svc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openServiceModal(svc, 'Послуга', tr('Замовити монтаж', 'Заказать монтаж'))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openServiceModal(svc, 'Послуга', tr('Замовити монтаж', 'Заказать монтаж'));
                    }
                  }}
                  className="ec-glass-card rounded-2xl overflow-hidden h-full flex flex-col justify-between cursor-pointer hover:shadow-xl hover:border-[#0b66b2]/60 transition-all"
                >
                  <div>
                    {svc.image && (
                      <div className="h-48 bg-white/80 overflow-hidden">
                        <SmartImage src={svc.image} alt={svc.imageAlt ?? svc.title} loading="lazy" className="w-full h-full object-cover" />
                      </div>
                    )}
                    <div className="p-5 sm:p-6">
                      <div className="text-[11px] font-bold text-[#0b66b2] mb-1">{isRussian ? svc.kickerRu ?? svc.kicker : svc.kicker}</div>
                      <h3 className="text-lg font-extrabold text-[#061c36] mb-2">{isRussian ? svc.titleRu ?? svc.title : svc.title}</h3>
                      <p className="text-sm text-[#133659] font-medium leading-[1.65] mb-4">{isRussian ? svc.summaryRu ?? svc.summary : svc.summary}</p>
                      <ul className="space-y-2 text-[13px] text-[#061c36] font-medium">
                        {(isRussian ? svc.bulletsRu ?? svc.bullets : svc.bullets).map((b) => (
                          <li key={b} className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mx-5 sm:mx-6 pt-4 pb-5 sm:pb-6 border-t border-sky-100 flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-bold text-[#07213e]">{formatPriceLabel(isRussian ? svc.priceLabelRu ?? svc.priceLabel : svc.priceLabel)}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOrderService(`Послуга: ${svc.title}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      {tr('Замовити', 'Заказать')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="pt-8 border-t border-white/40">
            <div className="ec-glass-plate rounded-2xl p-6 sm:p-7 mb-7">
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">{tr('Напрямок 02')}</div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#07213e]">{tr('Додаткові інженерні послуги')}</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              {EXTRA_SERVICES.map((svc) => (
                <article
                  key={svc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openServiceModal(svc, 'Додаткова послуга', tr('Залишити заявку', 'Оставить заявку'))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openServiceModal(svc, 'Додаткова послуга', tr('Залишити заявку', 'Оставить заявку'));
                    }
                  }}
                  className="ec-glass-card rounded-2xl overflow-hidden h-full flex flex-col justify-between cursor-pointer hover:shadow-xl hover:border-[#0b66b2]/60 transition-all"
                >
                  <div>
                    {svc.image && (
                      <div className="h-48 bg-white/80 overflow-hidden">
                        <SmartImage src={svc.image} alt={svc.imageAlt ?? svc.title} loading="lazy" className="w-full h-full object-cover" />
                      </div>
                    )}
                    <div className="p-5 sm:p-6">
                      <div className="text-[11px] font-bold text-[#0b66b2] mb-1">{isRussian ? svc.kickerRu ?? svc.kicker : svc.kicker}</div>
                      <h3 className="text-lg font-extrabold text-[#061c36] mb-2">{isRussian ? svc.titleRu ?? svc.title : svc.title}</h3>
                      <p className="text-sm text-[#133659] font-medium leading-[1.65] mb-4">{isRussian ? svc.summaryRu ?? svc.summary : svc.summary}</p>
                      <ul className="space-y-2 text-[13px] text-[#061c36] font-medium">
                        {(isRussian ? svc.bulletsRu ?? svc.bullets : svc.bullets).map((b) => (
                          <li key={b} className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" strokeWidth={2.5} />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mx-5 sm:mx-6 pt-4 pb-5 sm:pb-6 border-t border-sky-100 flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-bold text-[#07213e]">{formatPriceLabel(isRussian ? svc.priceLabelRu ?? svc.priceLabel : svc.priceLabel)}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOrderService(`Додаткова послуга: ${svc.title}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-[#07213e] hover:text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {tr('Залишити заявку', 'Оставить заявку')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="ec-glass-plate rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-extrabold text-[#0b66b2] mb-1">
                {tr('Фінансування робіт та обладнання під 0%', 'Финансирование работ и оборудования под 0%')}
              </div>
              <p className="text-xs sm:text-sm font-medium text-[#1c3d5e] max-w-2xl">
                {tr(
                  'Монтаж під ключ разом із комплектом СЕС/ДБЖ 1–10 кВт можна включити в єдиний рахунок-фактуру за держпрограмою Ощадбанку 0%.',
                  'Монтаж под ключ вместе с комплектом СЭС/ИБП 1–10 кВт можно включить в единый счёт-фактуру по госпрограмме Ощадбанка 0%.',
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

      <ExpandableDetailModal item={expandedDetail} onClose={() => setExpandedDetail(null)} />
    </div>
  );
}
