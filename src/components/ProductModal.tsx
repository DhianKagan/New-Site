import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  X,
  ShoppingBag,
  ArrowUpRight,
  CheckCircle2,
  Truck,
  ShieldCheck,
  PhoneCall,
  MessageSquarePlus,
  Heart,
  Scale,
  Share2,
  Check,
  Zap,
  BatteryCharging,
  Sun,
  Gauge,
  Layers,
  Cpu,
  RefreshCw,
  FileText,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import { buildProductShareUrl, shareOrCopyProductUrl } from '../lib/shareProduct.ts';
import type { Product, ProductReview } from '../types.ts';
import {
  getProductKeySpecBadges,
  getSecondaryProductSpecs,
  type ProductSpecBadgeIcon,
  type ProductSpecBadgeTone,
} from '../lib/productSpecs.ts';
import { resolveKitComponents } from '../lib/kitComponents.ts';
import { SmartImage } from './SmartImage.tsx';
import { formatUahFromUsd } from '../lib/currency.ts';
import {
  calculateOschadbankInstallment,
  formatPlainUah,
  getSolarPanelConditionalAnchor,
  OSCHAD_MAX_TERM_MONTHS,
  usdToUah,
} from '../lib/installment.ts';
import { getActiveLocale, localizeCatalogText, tr } from '../lib/i18n.ts';
import { COMPANY_INFO } from '../data/siteContent.ts';
import { track } from '../lib/analytics.ts';
import { getRuntimeFirebaseConfig, subscribeFirebaseAuthState } from '../lib/firebaseAuth.ts';
import { extractReadableReviewsErrorMessage, fetchProductReviews } from '../lib/reviewsApi.ts';
import {
  computeProductReviewStats,
  formatAverageRatingLabel,
  sortProductReviews,
} from '../lib/productReviews.ts';
import {
  formatReviewsCountLabel,
  ProductReviews,
  StarRow,
} from './ProductReviews.tsx';
import { VerifiedWarrantyBadge } from './VerifiedWarrantyBadge.tsx';

const CAT_LABELS: Record<string, string> = {
  kits: 'Готове рішення під ключ',
  inverters: 'Інвертори',
  batteries: 'Акумуляторні батареї',
  panels: 'Сонячні панелі',
  parts: 'Комплектуючі та захист',
};

const SPEC_BADGE_TONES: Record<ProductSpecBadgeTone, { wrap: string; icon: string; label: string; value: string }> = {
  sky: {
    wrap: 'bg-sky-50/90 border-sky-200/90',
    icon: 'bg-sky-100 text-[#0b66b2]',
    label: 'text-[#1c4b75]',
    value: 'text-[#07213e]',
  },
  emerald: {
    wrap: 'bg-emerald-50/90 border-emerald-200/90',
    icon: 'bg-emerald-100 text-[#0f766e]',
    label: 'text-[#115e59]',
    value: 'text-[#052e2b]',
  },
  amber: {
    wrap: 'bg-amber-50/90 border-amber-200/90',
    icon: 'bg-amber-100 text-[#b45309]',
    label: 'text-[#92400e]',
    value: 'text-[#451a03]',
  },
  indigo: {
    wrap: 'bg-indigo-50/90 border-indigo-200/90',
    icon: 'bg-indigo-100 text-[#4338ca]',
    label: 'text-[#3730a3]',
    value: 'text-[#1e1b4b]',
  },
  slate: {
    wrap: 'bg-slate-50/95 border-slate-200',
    icon: 'bg-slate-200/75 text-slate-700',
    label: 'text-slate-600',
    value: 'text-[#0d1f33]',
  },
};

function SpecBadgeIcon({ icon }: { icon: ProductSpecBadgeIcon }) {
  const cls = 'w-4 h-4 shrink-0';
  switch (icon) {
    case 'power':
      return <Zap className={cls} />;
    case 'battery':
      return <BatteryCharging className={cls} />;
    case 'panel':
      return <Sun className={cls} />;
    case 'voltage':
      return <Gauge className={cls} />;
    case 'phases':
      return <Layers className={cls} />;
    case 'tech':
    case 'mppt':
      return <Cpu className={cls} />;
    case 'cycles':
      return <RefreshCw className={cls} />;
    case 'type':
    case 'generic':
    default:
      return <Info className={cls} />;
  }
}

interface ProductModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product) => void;
  onRequestQuote: (product: Product) => void;
  usdUahRate: number | null;
  clientToken?: string | null;
  adminToken?: string | null;
  clientCustomerName?: string | null;
  onRequireLogin?: () => void;
  isWishlisted?: boolean;
  onToggleWishlist?: (product: Product) => void;
  isCompared?: boolean;
  onToggleCompare?: (product: Product) => void;
  onNavigateCreditTerms?: () => void;
  catalog?: Product[];
  onSelectProduct?: (product: Product) => void;
}

export function ProductModal({
  product,
  onClose,
  onAddToCart,
  onRequestQuote,
  usdUahRate,
  clientToken = null,
  adminToken = null,
  clientCustomerName = null,
  onRequireLogin,
  isWishlisted = false,
  onToggleWishlist,
  isCompared = false,
  onToggleCompare,
  onNavigateCreditTerms,
  catalog,
  onSelectProduct,
}: ProductModalProps) {
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);
  const isRussian = getActiveLocale() === 'ru';
  const productId = product?.id ?? null;

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [viewerUid, setViewerUid] = useState<string | null>(null);
  const [isModerator, setIsModerator] = useState(false);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsLoadError, setReviewsLoadError] = useState('');
  const [reviewsReloadNonce, setReviewsReloadNonce] = useState(0);
  const [composeNonce, setComposeNonce] = useState(0);
  const [shareStatus, setShareStatus] = useState<'idle' | 'shared' | 'copied' | 'failed'>('idle');
  const [descExpanded, setDescExpanded] = useState(false);
  const shareResetTimerRef = useRef<number | null>(null);
  const reviewsSectionRef = useRef<HTMLDivElement | null>(null);

  const preferredSessionToken = adminToken || clientToken || null;

  useEffect(() => {
    void getRuntimeFirebaseConfig();
    const unsub = subscribeFirebaseAuthState((user) => {
      setAuthUser(user);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    setComposeNonce(0);
    setShareStatus('idle');
    setDescExpanded(false);
    if (shareResetTimerRef.current !== null) {
      window.clearTimeout(shareResetTimerRef.current);
      shareResetTimerRef.current = null;
    }
  }, [productId]);

  useEffect(() => {
    return () => {
      if (shareResetTimerRef.current !== null) {
        window.clearTimeout(shareResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!productId) {
      setReviews([]);
      setViewerUid(null);
      setIsModerator(false);
      setReviewsLoading(false);
      setReviewsLoadError('');
      return;
    }

    const controller = new AbortController();
    setReviewsLoading(true);
    setReviewsLoadError('');

    void fetchProductReviews(productId, {
      signal: controller.signal,
      authToken: preferredSessionToken,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setReviews(result.reviews);
        setViewerUid(result.viewerUid);
        setIsModerator(result.isModerator);
        setReviewsLoading(false);
        setReviewsLoadError('');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setReviewsLoadError(extractReadableReviewsErrorMessage(error, isRussian));
        setReviewsLoading(false);
      });

    return () => controller.abort();
  }, [productId, reviewsReloadNonce, isRussian, preferredSessionToken, authUser?.uid]);

  useEffect(() => {
    if (!productId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [productId, onClose]);

  const reviewStats = useMemo(() => computeProductReviewStats(reviews), [reviews]);
  const kitComponents = useMemo(
    () => (product && (product.isKit || product.cat === 'kits') && catalog ? resolveKitComponents(product, catalog) : []),
    [product, catalog],
  );

  if (!product) return null;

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
  const isLongDescription = description.length > 420;
  const canBuyDirect = product.price > 0;
  const discountPct =
    product.oldPrice > product.price && product.price > 0
      ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
      : 0;
  const averageRatingLabel = formatAverageRatingLabel(reviewStats);

  function handleScrollToReviews() {
    reviewsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleAddReviewClick() {
    setComposeNonce((n) => n + 1);
    reviewsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleShareProduct() {
    if (!product) return;
    const shareUrl = buildProductShareUrl(product.id);
    const outcome = await shareOrCopyProductUrl({
      title: `${title} · Energo Comfort`,
      text: `${title} (SKU ${product.sku})`,
      url: shareUrl,
    });
    if (outcome === 'cancelled') return;

    setShareStatus(outcome);
    if (shareResetTimerRef.current !== null) {
      window.clearTimeout(shareResetTimerRef.current);
    }
    shareResetTimerRef.current = window.setTimeout(() => {
      setShareStatus('idle');
      shareResetTimerRef.current = null;
    }, 2500);
  }

  return (
    <div
      key={product.id}
      className="fixed inset-0 z-50 bg-[#081421]/70 backdrop-blur-xs flex items-center justify-center p-4 ec-modal-backdrop-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div
        className="ec-modal-surface rounded-2xl border w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl ec-modal-panel-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ec-modal-header sticky top-0 z-20 flex items-center justify-between px-6 py-4 border-b">
          <div className="text-xs text-slate-500 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
            <span>{tr(CAT_LABELS[product.cat] || product.cat)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#0d1f33]">{product.brand}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">SKU {product.sku}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleShareProduct()}
              aria-label={tr('Поділитися товаром', 'Поделиться товаром')}
              title={tr('Поділитися посиланням на товар', 'Поделиться ссылкой на товар')}
              className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                shareStatus === 'copied' || shareStatus === 'shared'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : shareStatus === 'failed'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-[#0b66b2]'
              }`}
            >
              {shareStatus === 'copied' || shareStatus === 'shared' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {shareStatus === 'copied'
                  ? tr('Скопійовано', 'Скопировано')
                  : shareStatus === 'shared'
                    ? tr('Надіслано', 'Отправлено')
                    : shareStatus === 'failed'
                      ? tr('Помилка', 'Ошибка')
                      : tr('Поділитися', 'Поделиться')}
              </span>
            </button>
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
                className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  isCompared
                    ? 'bg-[#0b66b2] border-[#0b66b2] text-white hover:bg-[#08508e]'
                    : 'border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-[#0b66b2]'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isCompared ? tr('У порівнянні', 'В сравнении') : tr('Порівняти', 'Сравнить')}
                </span>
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
                className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  isWishlisted
                    ? 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                    : 'border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span className="hidden sm:inline">
                  {isWishlisted ? tr('У бажаннях', 'В желаниях') : tr('Зберегти', 'Сохранить')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Закрити')}
              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-5 sm:p-6 items-start">
          {/* Left Column: Photo + High-contrast Description Card */}
          <div className="md:col-span-5 flex flex-col gap-4">
            <div
              data-stage-cat={product.cat}
              className={`border border-sky-200/80 rounded-2xl h-64 sm:h-72 overflow-hidden flex items-center justify-center relative shadow-xs ${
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
                <span className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-mono text-xs font-extrabold shadow-xs">
                  -{discountPct}%
                </span>
              )}
            </div>

            {description && (
              <section
                aria-label={tr('Опис товару', 'Описание товара')}
                className="rounded-2xl border border-sky-200/85 bg-white p-4 sm:p-5 shadow-xs space-y-2.5"
              >
                <div className="flex items-center gap-2 pb-2 border-b border-sky-100">
                  <span className="w-7 h-7 rounded-lg bg-sky-50 text-[#0b66b2] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </span>
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#07213e]">
                    {tr('Опис товару', 'Описание товара')}
                  </h3>
                </div>
                <p
                  className={`text-sm text-[#0f2740] leading-relaxed whitespace-pre-line ${
                    isLongDescription && !descExpanded ? 'line-clamp-6' : ''
                  }`}
                >
                  {description}
                </p>
                {isLongDescription && (
                  <button
                    type="button"
                    onClick={() => setDescExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0b66b2] hover:text-[#084d8a] cursor-pointer pt-0.5"
                  >
                    {descExpanded ? (
                      <>
                        {tr('Згорнути', 'Свернуть')}
                        <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        {tr('Читати повністю', 'Читать полностью')}
                        <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </section>
            )}
          </div>

          {/* Right Column: Title, Key Specs Badges, Price/Installment, CTAs, Extra Specs & Warranty */}
          <div className="md:col-span-7 flex flex-col gap-4">
            <div className="space-y-3">
              <div>
                <h2 id="product-modal-title" className="text-xl sm:text-2xl font-extrabold text-[#07213e] leading-snug mb-2.5">
                  {title}
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleScrollToReviews}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs transition-colors cursor-pointer"
                  >
                    <StarRow rating={reviewStats.count > 0 ? reviewStats.averageRating : 0} size="sm" />
                    <span className="font-mono font-extrabold text-[#0d1f33] tabular-nums">
                      {averageRatingLabel}
                    </span>
                    <span className="text-slate-600">
                      ({reviewsLoading && reviewStats.count === 0
                        ? tr('завантаження...', 'загрузка...')
                        : formatReviewsCountLabel(reviewStats.count, isRussian)})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleAddReviewClick}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-200 bg-sky-50/80 hover:bg-sky-100 text-[#0b66b2] text-xs font-bold transition-colors cursor-pointer"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    {tr('Додати відгук', 'Добавить отзыв')}
                  </button>
                </div>
              </div>

              {keySpecBadges.length > 0 && (
                <div
                  aria-label={tr('Ключові характеристики', 'Ключевые характеристики')}
                  className="grid grid-cols-2 sm:grid-cols-2 gap-2"
                >
                  {keySpecBadges.map((badge) => {
                    const tone = SPEC_BADGE_TONES[badge.tone];
                    return (
                      <div
                        key={badge.id}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border ${tone.wrap}`}
                      >
                        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tone.icon}`}>
                          <SpecBadgeIcon icon={badge.icon} />
                        </span>
                        <div className="min-w-0">
                          <div className={`text-[10.5px] font-semibold leading-tight ${tone.label}`}>
                            {badge.label}
                          </div>
                          <div className={`text-sm font-extrabold leading-tight truncate tabular-nums mt-0.5 ${tone.value}`}>
                            {badge.value}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                {product.price > 0 ? (
                  (() => {
                    const priceUah = usdToUah(product.price, usdUahRate);
                    const credit = priceUah
                      ? calculateOschadbankInstallment({ priceUah, termMonths: creditTermMonths })
                      : null;
                    const panelConditional =
                      product.cat === 'panels' && (!credit || !credit.eligible)
                        ? getSolarPanelConditionalAnchor(product.price, usdUahRate, creditTermMonths)
                        : null;
                    return (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-baseline gap-2.5">
                          {credit && credit.eligible ? (
                            <span className="font-mono text-2xl font-extrabold text-[#0b66b2] tabular-nums">
                              {tr('Від', 'От')} {credit.year1MonthlyUah.toLocaleString('uk-UA')} ₴/{tr('міс', 'мес')}
                            </span>
                          ) : (
                            <span className="font-mono text-2xl font-extrabold text-[#07213e] tabular-nums">
                              {formatUahFromUsd(product.price, usdUahRate)}
                            </span>
                          )}
                          {credit && credit.eligible && (
                            <span className="font-mono text-sm font-bold text-[#0f2740] tabular-nums">
                              ({tr('повна ціна:', 'полная цена:')} {formatUahFromUsd(product.price, usdUahRate)})
                            </span>
                          )}
                          {product.oldPrice > product.price && (
                            <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                              {formatUahFromUsd(product.oldPrice, usdUahRate)}
                            </span>
                          )}
                        </div>

                        {credit && credit.eligible ? (
                          <div className="rounded-xl border border-sky-200 bg-[#eff6fc]/95 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-extrabold text-[#07213e]">
                                {tr('Держпрограма Ощадбанк · 0% у 1-й рік', 'Госпрограмма Ощадбанк · 0% в 1-й год')}
                              </span>
                              <div className="inline-flex rounded-lg border border-sky-200 bg-white p-0.5">
                                {([12, 36, 60, 120] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setCreditTermMonths(m)}
                                    className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                                      creditTermMonths === m
                                        ? 'bg-[#0b66b2] text-white'
                                        : 'text-[#1c3d5e] hover:text-[#07213e]'
                                    }`}
                                  >
                                    {m} {tr('м', 'м')}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                              <div className="rounded-lg bg-white px-2.5 py-1.5 border border-sky-100">
                                <div className="text-[10px] text-[#1c3d5e] font-sans">{tr('1-й рік (0%)', '1-й год (0%)')}</div>
                                <div className="font-extrabold text-[#0b66b2] tabular-nums">{formatPlainUah(credit.year1MonthlyUah)}</div>
                              </div>
                              <div className="rounded-lg bg-white px-2.5 py-1.5 border border-sky-100">
                                <div className="text-[10px] text-[#1c3d5e] font-sans">
                                  {credit.year2MonthlyUah > 0 ? tr('2-й рік (5%)', '2-й год (5%)') : tr('Комісія 1.5%', 'Комиссия 1.5%')}
                                </div>
                                <div className="font-bold text-[#07213e] tabular-nums">
                                  {credit.year2MonthlyUah > 0
                                    ? formatPlainUah(credit.year2MonthlyUah)
                                    : formatPlainUah(credit.oneTimeCommissionUah)}
                                </div>
                              </div>
                              <div className="rounded-lg bg-white px-2.5 py-1.5 border border-sky-100">
                                <div className="text-[10px] text-[#1c3d5e] font-sans">
                                  {credit.overMaxLimit ? tr('Внесок понад 480к', 'Взнос свыше 480к') : tr('Сума кредиту', 'Сумма кредита')}
                                </div>
                                <div className="font-bold text-[#07213e] tabular-nums">
                                  {credit.overMaxLimit
                                    ? formatPlainUah(credit.overLimitDownPaymentUah)
                                    : formatPlainUah(credit.creditPrincipalUah)}
                                </div>
                              </div>
                            </div>
                            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/70">
                              <span className="text-[10.5px] text-[#1c3d5e]">
                                {tr('Без застави · дострокове погашення 0%', 'Без залога · досрочное погашение 0%')}
                              </span>
                              <a
                                href="/credit-terms"
                                onClick={(e) => {
                                  if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                    e.preventDefault();
                                    onNavigateCreditTerms();
                                  }
                                }}
                                className="text-[11px] font-extrabold text-[#0b66b2] hover:underline"
                              >
                                {tr('Умови розстрочки та попередження →', 'Условия рассрочки и предупреждения →')}
                              </a>
                            </div>
                          </div>
                        ) : panelConditional?.conditionalEligible ? (
                          <div className="rounded-xl border border-sky-200 bg-[#eff6fc]/95 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-extrabold text-[#07213e]">
                                {tr('Розстрочка Ощадбанк 0% · при покупці > 10 000 ₴', 'Рассрочка Ощадбанк 0% · при покупке > 10 000 ₴')}
                              </span>
                              <div className="inline-flex rounded-lg border border-sky-200 bg-white p-0.5">
                                {([12, 36, 60, 120] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setCreditTermMonths(m)}
                                    className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold cursor-pointer transition-colors ${
                                      creditTermMonths === m
                                        ? 'bg-[#0b66b2] text-white'
                                        : 'text-[#1c3d5e] hover:text-[#07213e]'
                                    }`}
                                  >
                                    {m} {tr('м', 'м')}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <p className="text-[11px] text-[#1c3d5e] leading-snug">
                              {tr(
                                `Сонячні панелі оформлюються у держрозстрочку 0% при сумі замовлення від 10 000 ₴ (від ${panelConditional.thresholdMonthlyUah.toLocaleString('uk-UA')} ₴/міс) — наприклад, комплектом від ${panelConditional.minUnitsForThreshold} шт. (${panelConditional.minBatchTotalUah ? formatPlainUah(panelConditional.minBatchTotalUah) : ''} ≈ ${panelConditional.minBatchMonthlyUah ? formatPlainUah(panelConditional.minBatchMonthlyUah) : ''}/міс) або разом з інвертором чи АКБ.`,
                                `Солнечные панели оформляются в госрассрочку 0% при сумме заказа от 10 000 ₴ (от ${panelConditional.thresholdMonthlyUah.toLocaleString('uk-UA')} ₴/мес) — например, комплектом от ${panelConditional.minUnitsForThreshold} шт. (${panelConditional.minBatchTotalUah ? formatPlainUah(panelConditional.minBatchTotalUah) : ''} ≈ ${panelConditional.minBatchMonthlyUah ? formatPlainUah(panelConditional.minBatchMonthlyUah) : ''}/мес) или вместе с инвертором и АКБ.`,
                              )}
                            </p>
                            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/70">
                              <span className="text-[10.5px] text-[#1c3d5e]">
                                {tr('Без застави · дострокове погашення 0%', 'Без залога · досрочное погашение 0%')}
                              </span>
                              <a
                                href="/credit-terms"
                                onClick={(e) => {
                                  if (onNavigateCreditTerms && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                    e.preventDefault();
                                    onNavigateCreditTerms();
                                  }
                                }}
                                className="text-[11px] font-extrabold text-[#0b66b2] hover:underline"
                              >
                                {tr('Умови розстрочки та попередження →', 'Условия рассрочки и предупреждения →')}
                              </a>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })()
                ) : (
                  <span className="font-mono text-lg font-bold text-[#1769aa]">{tr('Ціна за запитом', 'Цена по запросу')}</span>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs font-bold text-[#0f766e]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {isRussian ? product.statusLabelRu ?? (product.inStock ? 'В наличии на складе в Одессе' : 'Поставка под заказ') : product.inStock ? 'В наявності на складі в Одесі' : 'Поставка під замовлення'} · {tr('Офіційна гарантія')}
                </span>
              </div>

              {/* Primary CTAs right below price & availability */}
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-2.5">
                  {canBuyDirect && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddToCart(product);
                        onClose();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#f59e0b] hover:bg-[#d97706] text-[#0d1f33] hover:text-white text-sm font-bold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      {tr('Додати в кошик', 'Добавить в корзину')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestQuote(product);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] text-white text-sm font-bold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {tr('Оформити в розстрочку 0%', 'Оформить в рассрочку 0%')}
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-center text-[11px] text-slate-600">
                  <a
                    href={COMPANY_INFO.phone1Href}
                    onClick={() => track({ name: 'phone_click', placement: 'section', scenario: 'unspecified' })}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#0b66b2] hover:underline"
                  >
                    <PhoneCall className="w-3 h-3" />
                    {tr('Швидке уточнення по телефону:', 'Быстрое уточнение по телефону:')} {COMPANY_INFO.phone1}
                  </a>
                </div>
              </div>

              {kitComponents.length > 0 && (
                <section
                  aria-label={tr('Склад комплекту та артикули', 'Состав комплекта и артикулы')}
                  className="rounded-xl border border-sky-200/90 bg-sky-50/55 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#07213e]">
                      {tr('Склад комплекту (SKU комплектуючих)', 'Состав комплекта (SKU комплектующих)')}
                    </div>
                    <span className="text-[10.5px] font-mono font-semibold text-[#0b66b2]">
                      {tr('SKU комплекту:', 'SKU комплекта:')} {product.sku}
                    </span>
                  </div>
                  <div className="divide-y divide-sky-100 rounded-lg border border-sky-100 bg-white overflow-hidden">
                    {kitComponents.map((comp) => {
                      const compTitle = isRussian
                        ? comp.product.titleRu ?? localizeCatalogText(comp.product.title)
                        : comp.product.title;
                      const roleLabel =
                        comp.role === 'inverter'
                          ? tr('Інвертор', 'Инвертор')
                          : comp.role === 'battery'
                            ? tr('АКБ', 'АКБ')
                            : tr('Панелі', 'Панели');
                      return (
                        <div
                          key={`${comp.role}-${comp.product.id}`}
                          className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-wide text-[#0b66b2] shrink-0">
                                {roleLabel}{comp.qty > 1 ? ` ×${comp.qty}` : ''}
                              </span>
                              {onSelectProduct ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectProduct(comp.product)}
                                  className="font-semibold text-[#07213e] hover:text-[#0b66b2] hover:underline truncate text-left cursor-pointer"
                                  title={compTitle}
                                >
                                  {compTitle}
                                </button>
                              ) : (
                                <span className="font-semibold text-[#07213e] truncate" title={compTitle}>
                                  {compTitle}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="font-mono text-[11px] font-bold text-[#0f2740] bg-slate-100 border border-slate-200 rounded px-2 py-0.5 whitespace-nowrap shrink-0">
                            SKU {comp.sku || '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {extraSpecs.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white/95 p-3.5 space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                    {tr('Додаткові характеристики', 'Дополнительные характеристики')}
                  </div>
                  {extraSpecs.map(([k, v]) => (
                    <div key={k} className="flex justify-between text-xs gap-3 pt-1.5 border-t border-slate-100 first:border-t-0 first:pt-0">
                      <span className="text-slate-600">{k}</span>
                      <span className="font-bold text-[#07213e] text-right">{v}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-slate-200/90 bg-white/80 p-3 space-y-1.5 text-xs text-slate-700">
                <div className="flex items-start gap-2">
                  <Truck className="w-3.5 h-3.5 text-[#0b66b2] shrink-0 mt-0.5" />
                  <span>{tr('Самовивіз в Одесі (вул. Європейська, 93) або Нова Пошта по Україні', 'Самовывоз в Одессе (ул. Европейская, 93) или Новая Почта по Украине')}</span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0f766e] shrink-0 mt-0.5" />
                  <span>{tr('Безкоштовна перевірка сумісності інвертора/АКБ · Оплата: готівка, ФОП, ТОВ з ПДВ', 'Бесплатная проверка совместимости инвертора/АКБ · Оплата: наличные, ФЛП, ООО с НДС')}</span>
                </div>
              </div>

              <VerifiedWarrantyBadge
                variant="product"
                brand={product.brand}
              />
            </div>
          </div>
        </div>

        <div ref={reviewsSectionRef} className="border-t border-slate-200 px-6 py-5 bg-slate-50/40">
          <ProductReviews
            product={product}
            reviews={reviews}
            stats={reviewStats}
            loading={reviewsLoading}
            loadError={reviewsLoadError}
            authUser={authUser}
            clientToken={clientToken}
            adminToken={adminToken}
            clientCustomerName={clientCustomerName}
            viewerUid={viewerUid}
            isModerator={isModerator}
            composeNonce={composeNonce}
            onRequireLogin={onRequireLogin}
            onRetryLoad={() => setReviewsReloadNonce((n) => n + 1)}
            onReviewCreated={(created) => {
              setViewerUid((prev) => prev ?? created.authorUid);
              setReviews((prev) => sortProductReviews([created, ...prev.filter((r) => r.id !== created.id)]));
            }}
            onReviewUpdated={(updated) =>
              setReviews((prev) =>
                sortProductReviews(prev.map((r) => (r.id === updated.id ? updated : r))),
              )
            }
            onReviewDeleted={(deletedId) =>
              setReviews((prev) => prev.filter((r) => r.id !== deletedId))
            }
          />
        </div>
      </div>
    </div>
  );
}
