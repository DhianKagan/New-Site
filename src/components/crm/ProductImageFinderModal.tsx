import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Search,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog.tsx';
import type { Locale } from '../../lib/i18n.ts';
import { BrandStageMark } from '../BrandStageMark.tsx';

interface WebImageCandidate {
  imageUrl: string;
  thumbnailUrl: string;
  title: string;
  sourcePageUrl: string;
  sourceDomain: string;
  width: number;
  height: number;
  isOfficial: boolean;
}

interface WebImageFallbackLink {
  label: string;
  url: string;
}

interface SearchApiResponse {
  query: string;
  effectiveQuery: string;
  provider: 'google_cse' | 'duckduckgo' | 'bing' | 'none';
  officialDomain: string | null;
  officialPortalUrl: string | null;
  results: WebImageCandidate[];
  fallbackLinks: WebImageFallbackLink[];
  warning?: string;
  error?: string;
}

interface ProductImageFinderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productTitle: string;
  productBrand: string;
  productCat?: string;
  locale: Locale;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onSelectUploadedUrl: (url: string) => void;
  onSelectAndRemoveBg?: (url: string) => void;
}

type PreviewBgMode = 'branded' | 'checker' | 'white';

function getFormatHint(url: string): 'PNG' | 'WEBP' | 'JPG' | null {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'PNG';
  if (clean.endsWith('.webp')) return 'WEBP';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'JPG';
  return null;
}

function buildInitialQuery(title: string, brand: string): string {
  const cleaned = String(title || '')
    .replace(
      /(?:^|\s)(?:гібридний|мережевий|автономний|трифазний|однофазний|високовольтний|низьковольтний|сонячна|сонячний|cонячна|акумуляторна|акумуляторний|акумулятор|готовий|комплект|модуль|блок|інвертор|панель|батарея|резервного|живлення|під\s+ключ|квт·год|квт\*год|квт|аг|вт|гибридный|сетевой|автономный|трехфазный|однофазный|инвертор|аккумулятор)(?=\s|$|[.,/()])/gi,
      ' ',
    )
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 70);
  const safeBrand = String(brand || '').trim();
  if (
    safeBrand &&
    safeBrand.toLowerCase() !== 'energo comfort' &&
    !cleaned.toLowerCase().includes(safeBrand.toLowerCase())
  ) {
    return `${safeBrand} ${cleaned}`.trim();
  }
  return cleaned || safeBrand;
}

function isSafeDisplayUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function ProductImageFinderModal({
  open,
  onOpenChange,
  productTitle,
  productBrand,
  productCat = 'inverters',
  locale,
  authFetch,
  onSelectUploadedUrl,
  onSelectAndRemoveBg,
}: ProductImageFinderModalProps) {
  const t = (uk: string, ru: string) => (locale === 'ru' ? ru : uk);

  const [mode, setMode] = useState<'search' | 'url'>('search');
  const [previewBg, setPreviewBg] = useState<PreviewBgMode>('branded');
  const [query, setQuery] = useState('');
  const [officialOnly, setOfficialOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WebImageCandidate[]>([]);
  const [provider, setProvider] = useState<SearchApiResponse['provider']>('none');
  const [officialDomain, setOfficialDomain] = useState<string | null>(null);
  const [fallbackLinks, setFallbackLinks] = useState<WebImageFallbackLink[]>([]);
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const [pageOrImageUrl, setPageOrImageUrl] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [importingUrl, setImportingUrl] = useState<string | null>(null);
  const [thumbStage, setThumbStage] = useState<Record<string, 'orig' | 'thumb' | 'broken'>>({});
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial = buildInitialQuery(productTitle, productBrand);
    setQuery(initial);
    setMode('search');
    setError('');
    setWarning('');
    setPageOrImageUrl('');
    setThumbStage({});
    setHasSearched(false);
    setResults([]);
    if (initial.length >= 2) {
      void runSearch(initial, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, productTitle, productBrand]);

  async function runSearch(nextQuery: string, nextOfficialOnly: boolean) {
    const trimmed = nextQuery.trim();
    if (trimmed.length < 2) {
      setError(t('Введіть пошуковий запит (мінімум 2 символи)', 'Введите поисковый запрос (минимум 2 символа)'));
      return;
    }
    setSearching(true);
    setError('');
    setWarning('');
    setThumbStage({});
    try {
      const params = new URLSearchParams({
        q: trimmed,
        brand: productBrand || '',
        officialOnly: nextOfficialOnly ? '1' : '0',
      });
      const resp = await authFetch(`/api/crm/images/search?${params.toString()}`);
      const data = (await resp.json()) as SearchApiResponse;
      if (!resp.ok) {
        setError(data.error || t('Не вдалося виконати пошук фото', 'Не удалось выполнить поиск фото'));
        setResults([]);
      } else {
        setResults(Array.isArray(data.results) ? data.results : []);
        setProvider(data.provider || 'none');
        setOfficialDomain(data.officialDomain || null);
        setFallbackLinks(Array.isArray(data.fallbackLinks) ? data.fallbackLinks : []);
        setWarning(data.warning || '');
      }
    } catch {
      setError(t('Помилка з’єднання з сервером при пошуку фото', 'Ошибка соединения с сервером при поиске фото'));
      setResults([]);
    } finally {
      setSearching(false);
      setHasSearched(true);
    }
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    await runSearch(query, officialOnly);
  }

  async function handleExtractFromUrl(e: FormEvent) {
    e.preventDefault();
    const target = pageOrImageUrl.trim();
    if (!isSafeDisplayUrl(target)) {
      setError(t('Вставте коректне посилання https://...', 'Вставьте корректную ссылку https://...'));
      return;
    }
    setExtracting(true);
    setError('');
    setWarning('');
    setThumbStage({});
    try {
      const resp = await authFetch('/api/crm/images/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, brand: productBrand || '' }),
      });
      const data = (await resp.json()) as { results?: WebImageCandidate[]; error?: string };
      if (!resp.ok) {
        setError(data.error || t('Не вдалося дістати фото зі сторінки', 'Не удалось извлечь фото со страницы'));
        setResults([]);
      } else {
        const list = Array.isArray(data.results) ? data.results : [];
        setResults(list);
        if (list.length === 0) {
          setWarning(
            t(
              'На цій сторінці не знайдено підходящих фото товару. Спробуйте вставити пряме посилання на картинку.',
              'На этой странице не найдено подходящих фото товара. Попробуйте вставить прямую ссылку на картинку.',
            ),
          );
        }
      }
    } catch {
      setError(t('Помилка при отриманні фото зі сторінки', 'Ошибка при получении фото со страницы'));
    } finally {
      setExtracting(false);
      setHasSearched(true);
    }
  }

  async function handleImportImage(imageUrl: string, openBgRemover = false) {
    if (!isSafeDisplayUrl(imageUrl)) {
      setError(t('Некоректне посилання на зображення', 'Некорректная ссылка на изображение'));
      return;
    }
    setImportingUrl(imageUrl);
    setError('');
    try {
      const resp = await authFetch('/api/crm/images/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: imageUrl }),
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setError(data.error || t('Не вдалося завантажити фото на сервер', 'Не удалось загрузить фото на сервер'));
        return;
      }
      if (openBgRemover && onSelectAndRemoveBg) {
        onOpenChange(false);
        onSelectAndRemoveBg(data.url);
      } else {
        onSelectUploadedUrl(data.url);
        onOpenChange(false);
      }
    } catch {
      setError(t('Помилка при збереженні фото на сервер', 'Ошибка при сохранении фото на сервер'));
    } finally {
      setImportingUrl(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#1769aa]" />
            {t('Пошук та завантаження фото з інтернету', 'Поиск и загрузка фото из интернета')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Оберіть фото — воно автоматично скачається на ваш сервер (S3 / uploads) без зовнішніх залежностей',
              'Выберите фото — оно автоматически скачается на ваш сервер (S3 / uploads) без внешних зависимостей',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Mode Switch + Preview Background Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('search');
                  setError('');
                }}
                className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-sm font-bold cursor-pointer transition-colors ${
                  mode === 'search'
                    ? 'bg-[#0d1f33] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Search className="w-4 h-4" />
                {t('Пошук по моделі', 'Поиск по модели')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('url');
                  setError('');
                }}
                className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-sm font-bold cursor-pointer transition-colors ${
                  mode === 'url'
                    ? 'bg-[#0d1f33] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Link2 className="w-4 h-4" />
                {t('За посиланням (сторінка або фото)', 'По ссылке (страница или фото)')}
              </button>
            </div>

            <div
              role="group"
              aria-label={t('Фон прев’ю', 'Фон превью')}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold"
            >
              {(
                [
                  ['branded', t('Фірмовий', 'Фирменный')],
                  ['checker', t('PNG-сітка', 'PNG-сетка')],
                  ['white', t('Білий', 'Белый')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPreviewBg(id)}
                  className={`h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                    previewBg === id
                      ? 'bg-white text-[#0b66b2] shadow-xs'
                      : 'text-slate-600 hover:text-[#0d1f33]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mode === 'search' ? (
            <form onSubmit={handleSearchSubmit} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('Наприклад: Deye SUN-10K-SG04LP3', 'Например: Deye SUN-10K-SG04LP3')}
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer shrink-0"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  {t('Знайти фото', 'Найти фото')}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={officialOnly}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setOfficialOnly(next);
                      if (query.trim().length >= 2) void runSearch(query, next);
                    }}
                    className="rounded border-slate-300"
                  />
                  <span>
                    {officialDomain
                      ? t(`Тільки офіційний сайт (${officialDomain})`, `Только официальный сайт (${officialDomain})`)
                      : t('Шукати переважно на офіційних сайтах', 'Искать преимущественно на официальных сайтах')}
                  </span>
                </label>
                {provider !== 'none' && (
                  <span className="font-mono text-[11px] text-slate-500">
                    {t('Джерело:', 'Источник:')}{' '}
                    {provider === 'google_cse' ? 'Google Images' : provider === 'duckduckgo' ? 'DuckDuckGo' : 'Bing'}
                  </span>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={handleExtractFromUrl} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={pageOrImageUrl}
                  onChange={(e) => setPageOrImageUrl(e.target.value)}
                  placeholder="https://www.deyeinverter.com/... або https://.../photo.png"
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm bg-white"
                />
                <button
                  type="submit"
                  disabled={extracting}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer shrink-0"
                >
                  {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                  {t('Отримати фото', 'Извлечь фото')}
                </button>
                <button
                  type="button"
                  disabled={Boolean(importingUrl) || !pageOrImageUrl.trim()}
                  onClick={() => void handleImportImage(pageOrImageUrl.trim())}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 text-sm font-bold cursor-pointer shrink-0"
                >
                  {importingUrl === pageOrImageUrl.trim() ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {t('Скачати напряму', 'Скачать напрямую')}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                {t(
                  'Можна вставити посилання на офіційну сторінку товару (скрипт збере всі картинки) або прямий URL до JPG/PNG/WebP.',
                  'Можно вставить ссылку на официальную страницу товара (скрипт соберёт все картинки) или прямой URL на JPG/PNG/WebP.',
                )}
              </p>
            </form>
          )}

          {/* Quick Official / Search Links */}
          {fallbackLinks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">
                {t('Швидкі посилання:', 'Быстрые ссылки:')}
              </span>
              {fallbackLinks.map((link) =>
                isSafeDisplayUrl(link.url) ? (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#1769aa]"
                  >
                    {link.label}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : null,
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm font-medium">
              {error}
            </div>
          )}
          {warning && (
            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-sm">
              {warning}
            </div>
          )}

          {/* Results Grid */}
          {searching || extracting ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-[#1769aa]" />
              <span>{t('Шукаємо відповідні зображення...', 'Ищем подходящие изображения...')}</span>
            </div>
          ) : results.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {results.map((item) => {
                const isImporting = importingUrl === item.imageUrl;
                const formatHint = getFormatHint(item.imageUrl);
                // Only load original PNG/WEBP directly in checker mode when dimensions are safely small (<= 1000px)
                // to avoid decoding dozens of 4K-5K bitmaps simultaneously and crashing the browser tab.
                const safeForDirectOriginal =
                  previewBg === 'checker' &&
                  (formatHint === 'PNG' || formatHint === 'WEBP') &&
                  item.width > 0 &&
                  item.height > 0 &&
                  item.width <= 1000 &&
                  item.height <= 1000;
                const hasThumb = Boolean(item.thumbnailUrl && item.thumbnailUrl !== item.imageUrl);
                const stage =
                  thumbStage[item.imageUrl] ?? (safeForDirectOriginal || !hasThumb ? 'orig' : 'thumb');
                const activeSrc = stage === 'orig' ? item.imageUrl : item.thumbnailUrl;
                const isBroken = stage === 'broken';
                const stageClass =
                  previewBg === 'branded'
                    ? 'ec-product-stage'
                    : previewBg === 'checker'
                      ? 'bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)_50%/16px_16px]'
                      : 'bg-white';

                return (
                  <div
                    key={item.imageUrl}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col hover:border-[#1769aa] transition-colors"
                  >
                    <div
                      data-stage-cat={previewBg === 'branded' ? productCat : undefined}
                      className={`relative aspect-square flex items-center justify-center p-2.5 border-b border-sky-200/60 overflow-hidden ${stageClass}`}
                    >
                      {isBroken ? (
                        <div className="relative z-[1] text-center text-xs text-slate-500 px-2">
                          <ImageIcon className="w-7 h-7 mx-auto mb-1 opacity-50" />
                          {t('Прев’ю заблоковано сайтом', 'Превью заблокировано сайтом')}
                        </div>
                      ) : (
                        <img
                          src={activeSrc}
                          alt={item.title || productTitle}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setThumbStage((prev) => ({
                              ...prev,
                              [item.imageUrl]:
                                stage === 'orig' && hasThumb ? 'thumb' : 'broken',
                            }))
                          }
                          className="relative z-[1] w-full h-full object-contain"
                        />
                      )}
                      {item.isOfficial && (
                        <span className="absolute top-1.5 left-1.5 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold shadow-xs">
                          <ShieldCheck className="w-3 h-3" />
                          {t('Офіційний', 'Официальный')}
                        </span>
                      )}
                      {formatHint && (
                        <span
                          className={`absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold shadow-xs ${
                            formatHint === 'PNG'
                              ? 'bg-[#0b66b2] text-white'
                              : formatHint === 'WEBP'
                                ? 'bg-teal-600 text-white'
                                : 'bg-slate-700/80 text-white'
                          }`}
                        >
                          {formatHint}
                        </span>
                      )}
                      {previewBg === 'branded' && (
                        <BrandStageMark compact />
                      )}
                      {item.width > 0 && item.height > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-mono">
                          {item.width}×{item.height}
                        </span>
                      )}
                    </div>
                    <div className="p-2 flex-1 flex flex-col justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-slate-700 truncate" title={item.title}>
                          {item.title || t('Зображення товару', 'Изображение товара')}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate" title={item.sourceDomain}>
                          {item.sourceDomain || 'web'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(importingUrl)}
                          onClick={() => void handleImportImage(item.imageUrl, false)}
                          className="flex-1 inline-flex items-center justify-center gap-1 h-8 px-2 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                        >
                          {isImporting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {t('Взяти', 'Взять')}
                        </button>
                        {onSelectAndRemoveBg && (
                          <button
                            type="button"
                            disabled={Boolean(importingUrl)}
                            onClick={() => void handleImportImage(item.imageUrl, true)}
                            title={t('Взяти і прибрати білий фон', 'Взять и убрать белый фон')}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-emerald-600/40 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-emerald-700 cursor-pointer shrink-0"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isSafeDisplayUrl(item.imageUrl) && (
                          <a
                            href={item.imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t('Відкрити оригінал', 'Открыть оригинал')}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : hasSearched && !warning && !error ? (
            <div className="py-10 text-center text-sm text-slate-500">
              {t('Нічого не знайдено. Спробуйте скоротити запит або вставити посилання на сторінку товару.', 'Ничего не найдено. Попробуйте сократить запрос или вставить ссылку на страницу товара.')}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
