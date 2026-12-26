import { X, ShoppingBag, ArrowUpRight, CheckCircle2, ExternalLink, Heart, Scale } from 'lucide-react';
import type { Product } from '../types.ts';
import { SmartImage } from './SmartImage.tsx';
import { formatUahFromUsd } from '../lib/currency.ts';
import { formatPlainUah, getProductMonthlyAnchor, getSolarPanelConditionalAnchor } from '../lib/installment.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import { getProductKeySpecBadges, getSecondaryProductSpecs } from '../lib/productSpecs.ts';
import { ProductDescriptionCard, ProductKeySpecGrid } from './ProductSpecBadges.tsx';

const CAT_LABELS: Record<string, string> = {
  kits: 'Готове рішення під ключ',
  inverters: 'Інвертори',
  batteries: 'Акумуляторні батареї',
  panels: 'Сонячні панелі',
  parts: 'Комплектуючі та захист',
};

interface QuickViewModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product) => void;
  onRequestQuote: (product: Product) => void;
  onOpenFullDetails?: (product: Product) => void;
  isWishlisted?: boolean;
  onToggleWishlist?: (product: Product) => void;
  isCompared?: boolean;
  onToggleCompare?: (product: Product) => void;
  usdUahRate: number | null;
}

export function QuickViewModal({
  product,
  onClose,
  onAddToCart,
  onRequestQuote,
  onOpenFullDetails,
  isWishlisted = false,
  onToggleWishlist,
  isCompared = false,
  onToggleCompare,
  usdUahRate,
}: QuickViewModalProps) {
  if (!product) return null;

  const isRussian = getActiveLocale() === 'ru';
  const title = isRussian ? product.titleRu ?? localizeCatalogText(product.title) : product.title;
  const keySpecBadges = getProductKeySpecBadges(product, isRussian);
  const extraSpecs = getSecondaryProductSpecs(product, keySpecBadges, isRussian);
  const description = (
    isRussian
      ? product.descriptionRu?.trim()
        ? product.descriptionRu
        : localizeCatalogText(product.description)
      : product.description
  ).trim();

  const hasPrice = product.price > 0;
  const installment = getProductMonthlyAnchor(product.price, usdUahRate);
  const panelConditional =
    product.cat === 'panels' && hasPrice && !installment.eligibleForInstallment
      ? getSolarPanelConditionalAnchor(product.price, usdUahRate)
      : null;
  const discountPct =
    product.oldPrice > product.price && product.price > 0
      ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#081421]/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-view-modal-title"
    >
      <div
        className="ec-modal-surface rounded-2xl border w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl ec-modal-panel-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ec-modal-header sticky top-0 z-20 flex items-center justify-between px-5 sm:px-6 py-4 border-b gap-3">
          <div className="text-xs text-slate-500 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 leading-snug">
            <span>{tr(CAT_LABELS[product.cat] || product.cat)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#0d1f33]">{product.brand}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">SKU {product.sku}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onToggleCompare && (
              <button
                type="button"
                onClick={() => onToggleCompare(product)}
                aria-pressed={isCompared}
                aria-label={
                  isCompared
                    ? tr('Прибрати з порівняння', 'Убрать из сравнения')
                    : tr('Додати до порівняння', 'Добавить к сравнению')
                }
                title={
                  isCompared
                    ? tr('Прибрати з порівняння', 'Убрать из сравнения')
                    : tr('Додати до порівняння', 'Добавить к сравнению')
                }
                className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b66b2] ${
                  isCompared
                    ? 'bg-[#0b66b2] border-[#0b66b2] text-white hover:bg-[#08508e]'
                    : 'border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-[#0b66b2]'
                }`}
              >
                <Scale className="w-4 h-4" />
              </button>
            )}
            {onToggleWishlist && (
              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-pressed={isWishlisted}
                aria-label={
                  isWishlisted
                    ? tr('Прибрати зі списку бажань', 'Убрать из списка желаний')
                    : tr('Додати до списку бажань', 'Добавить в список желаний')
                }
                title={
                  isWishlisted
                    ? tr('Прибрати зі списку бажань', 'Убрать из списка желаний')
                    : tr('Додати до списку бажань', 'Добавить в список желаний')
                }
                className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500 ${
                  isWishlisted
                    ? 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                    : 'border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600'
                }`}
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-rose-500 text-rose-500' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Закрити', 'Закрыть')}
              className="w-10 h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1769aa]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 p-5 sm:p-6 items-start">
          <div className="md:col-span-5 flex flex-col gap-3.5 min-w-0">
            <div
              data-stage-cat={product.cat}
              className={`border border-sky-200/80 rounded-2xl h-64 md:h-72 overflow-hidden flex items-center justify-center relative shadow-xs ${
                product.isKit && product.id !== 'vysokovoltna-sistema-solax-x3-ies-p15b15'
                  ? 'bg-white ec-product-stage--cover'
                  : 'ec-product-stage'
              }`}
            >
              <SmartImage
                src={product.img}
                alt={title}
                progressive
                placeholderTone={product.cat}
                wrapperClassName="relative z-[1] w-full h-full"
                className={`w-full h-full ${
                  product.isKit && product.id !== 'vysokovoltna-sistema-solax-x3-ies-p15b15'
                    ? 'object-cover'
                    : 'object-contain p-6'
                }`}
              />
              {!(product.isKit && product.id !== 'vysokovoltna-sistema-solax-x3-ies-p15b15') && (
                <span className="ec-product-stage-mark" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]/70" />
                  Energo Comfort
                </span>
              )}
              {discountPct > 0 && (
                <span className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-mono text-xs font-extrabold tabular-nums shadow-xs">
                  -{discountPct}%
                </span>
              )}
            </div>

            {description && <ProductDescriptionCard description={description} compact />}
          </div>

          <div className="md:col-span-7 flex flex-col justify-between gap-4 min-w-0">
            <div className="space-y-3">
              <h2
                id="quick-view-modal-title"
                className="text-lg sm:text-xl font-extrabold text-[#07213e] leading-snug"
              >
                {title}
              </h2>

              {keySpecBadges.length > 0 && <ProductKeySpecGrid badges={keySpecBadges} compact />}

              <div>
                {hasPrice ? (
                  installment.eligibleForInstallment && installment.monthlyUah ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="font-mono text-2xl font-extrabold text-[#0b66b2] tabular-nums">
                          {tr('Від', 'От')} {installment.monthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                        </span>
                        <span className="font-mono text-sm font-bold text-[#0d1f33] tabular-nums">
                          ({tr('повна ціна:', 'полная цена:')} {formatUahFromUsd(product.price, usdUahRate)})
                        </span>
                        {product.oldPrice > product.price && (
                          <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                            {formatUahFromUsd(product.oldPrice, usdUahRate)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-semibold text-[#133659]">
                        {tr('Держпрограма Ощадбанк: 0% на 12 міс. (строк до 120 міс., без застави)', 'Госпрограмма Ощадбанк: 0% на 12 мес. (срок до 120 мес., без залога)')}
                        {installment.overMaxLimit && installment.overLimitDownPaymentUah
                          ? ` · + ${tr('внесок', 'взнос')} ${formatPlainUah(installment.overLimitDownPaymentUah)}`
                          : ''}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline gap-3">
                        <span className="font-mono text-2xl font-extrabold text-[#0d1f33] tabular-nums">
                          {formatUahFromUsd(product.price, usdUahRate)}
                        </span>
                        {product.oldPrice > product.price && (
                          <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                            {formatUahFromUsd(product.oldPrice, usdUahRate)}
                          </span>
                        )}
                      </div>
                      {panelConditional?.conditionalEligible && (
                        <div className="rounded-lg border border-sky-200 bg-[#eff6fc]/90 px-3 py-2 text-[11px] font-semibold text-[#133659]">
                          <span className="font-extrabold text-[#0b66b2]">
                            {tr('Розстрочка Ощадбанк 0% · від', 'Рассрочка Ощадбанк 0% · от')}{' '}
                            {panelConditional.thresholdMonthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                          </span>{' '}
                          {tr(
                            `(при покупці на суму > 10 000 ₴ — наприклад, від ${panelConditional.minUnitsForThreshold} шт. або з інвертором/АКБ, 120 міс.)`,
                            `(при покупке на сумму > 10 000 ₴ — например, от ${panelConditional.minUnitsForThreshold} шт. или с инвертором/АКБ, 120 мес.)`,
                          )}
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <span className="font-mono text-lg font-bold text-[#1769aa]">
                    {tr('Ціна за запитом', 'Цена по запросу')}
                  </span>
                )}
              </div>

              <div
                className={`flex items-center gap-1.5 text-xs font-semibold ${
                  product.inStock ? 'text-[#169374]' : 'text-amber-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {product.isKit
                    ? tr('Інженерний підбір під ключ', 'Инженерный подбор под ключ')
                    : product.inStock
                      ? tr('В наявності на складі в Одесі', 'В наличии на складе в Одессе')
                      : tr('Поставка під замовлення', 'Поставка под заказ')}
                  {' · '}
                  {tr('Офіційна гарантія', 'Официальная гарантия')}
                </span>
              </div>

              {extraSpecs.length > 0 && (
                <div className="border border-sky-200/75 rounded-xl px-3.5 py-2.5 bg-white/85 space-y-1.5">
                  {extraSpecs.slice(0, 4).map(([k, v]) => (
                    <div key={k} className="flex justify-between text-xs gap-3">
                      <span className="text-[#133659] font-medium">{k}</span>
                      <span className="font-bold text-[#07213e] text-right">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap gap-2.5">
                {hasPrice && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(product);
                      onClose();
                    }}
                    className="flex-1 min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-[#0d1f33] hover:text-white text-sm font-bold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d1f33]"
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    {tr('Додати в кошик', 'Добавить в корзину')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestQuote(product);
                  }}
                  className={`${
                    hasPrice
                      ? 'border border-sky-200 bg-[#eff6fc] hover:bg-[#e1effb] text-[#0b66b2]'
                      : 'flex-1 bg-[#1769aa] hover:bg-[#12568c] text-white'
                  } min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1769aa]`}
                >
                  {tr('Оформити в розстрочку 0%', 'Оформить в рассрочку 0%')}
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </button>
              </div>

              {onOpenFullDetails && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => onOpenFullDetails(product)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1769aa] hover:underline cursor-pointer py-1"
                  >
                    {tr('Детальна сторінка та відгуки', 'Подробная страница и отзывы')}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
