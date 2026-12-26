import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  Check,
  Loader2,
  MousePointerClick,
  RotateCcw,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog.tsx';
import {
  removeBackgroundEdgeFlood,
  renderCutoutToTrimmedCanvas,
  type BgRemovalSeed,
} from '../../lib/backgroundRemoval.ts';
import type { Locale } from '../../lib/i18n.ts';

interface BackgroundRemoverModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageUrl: string;
  productTitle: string;
  productCat?: string;
  locale: Locale;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onSavedUrl: (url: string) => void;
}

type PreviewMode = 'branded' | 'dark' | 'checker' | 'white';

const MAX_WORK_DIMENSION = 1200;

export function BackgroundRemoverModal({
  open,
  onOpenChange,
  imageUrl,
  productTitle,
  productCat = 'inverters',
  locale,
  authFetch,
  onSavedUrl,
}: BackgroundRemoverModalProps) {
  const t = (uk: string, ru: string) => (locale === 'ru' ? ru : uk);

  const [tolerance, setTolerance] = useState(24);
  const [feather, setFeather] = useState(18);
  const [edgeProtect, setEdgeProtect] = useState(14);
  const [autoTrim, setAutoTrim] = useState(true);
  const [showOriginal, setShowOriginal] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('branded');
  const [extraSeeds, setExtraSeeds] = useState<BgRemovalSeed[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [removedPct, setRemovedPct] = useState<number | null>(null);
  const [sourceSize, setSourceSize] = useState<{ width: number; height: number } | null>(null);

  const srcImageDataRef = useRef<{ data: Uint8ClampedArray; width: number; height: number } | null>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadSourceImage = useCallback(async (rawUrl: string) => {
    const trLocal = (uk: string, ru: string) => (locale === 'ru' ? ru : uk);
    setLoading(true);
    setError('');
    setRemovedPct(null);
    srcImageDataRef.current = null;

    try {
      let loadSrc = rawUrl.trim();
      if (!loadSrc) {
        setError(trLocal('Спочатку завантажте фото товару', 'Сначала загрузите фото товара'));
        return;
      }

      // If URL is external (e.g. separate S3 domain or web site), import same-origin first to avoid canvas CORS taint
      const isSameOrigin =
        loadSrc.startsWith('/') ||
        loadSrc.startsWith('data:') ||
        loadSrc.startsWith('blob:') ||
        loadSrc.startsWith(window.location.origin);

      if (!isSameOrigin) {
        const importResp = await authFetch('/api/crm/images/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: loadSrc }),
        });
        const imported = (await importResp.json()) as { url?: string; error?: string };
        if (!importResp.ok || !imported.url) {
          setError(
            imported.error ||
              trLocal(
                'Не вдалося підготувати зовнішнє фото для редагування',
                'Не удалось подготовить внешнее фото для редактирования',
              ),
          );
          return;
        }
        loadSrc = imported.url;
      }

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = loadSrc;
      });

      const scale = Math.min(1, MAX_WORK_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));

      const origCanvas = document.createElement('canvas');
      origCanvas.width = w;
      origCanvas.height = h;
      const octx = origCanvas.getContext('2d', { willReadFrequently: true });
      if (!octx) throw new Error('Canvas unavailable');
      octx.drawImage(img, 0, 0, w, h);

      const imageData = octx.getImageData(0, 0, w, h);
      origCanvasRef.current = origCanvas;
      srcImageDataRef.current = {
        data: new Uint8ClampedArray(imageData.data),
        width: w,
        height: h,
      };
      setSourceSize({ width: w, height: h });

      const workCanvas = document.createElement('canvas');
      workCanvas.width = w;
      workCanvas.height = h;
      workCanvasRef.current = workCanvas;
    } catch {
      const trLocal = (uk: string, ru: string) => (locale === 'ru' ? ru : uk);
      setError(
        trLocal(
          'Не вдалося відкрити зображення для видалення фону. Спробуйте перезавантажити файл.',
          'Не удалось открыть изображение для удаления фона. Попробуйте перезагрузить файл.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [authFetch, locale]);

  useEffect(() => {
    if (!open) return;
    setTolerance(24);
    setFeather(18);
    setEdgeProtect(14);
    setAutoTrim(true);
    setShowOriginal(false);
    setPreviewMode('branded');
    setExtraSeeds([]);
    void loadSourceImage(imageUrl);
  }, [open, imageUrl, loadSourceImage]);

  useEffect(() => {
    if (!open || !srcImageDataRef.current || !workCanvasRef.current || !displayCanvasRef.current) return;

    const { data, width, height } = srcImageDataRef.current;
    const workCanvas = workCanvasRef.current;
    const wctx = workCanvas.getContext('2d');
    if (!wctx) return;

    if (showOriginal && origCanvasRef.current) {
      const display = displayCanvasRef.current;
      display.width = width;
      display.height = height;
      const dctx = display.getContext('2d');
      if (dctx) {
        dctx.clearRect(0, 0, width, height);
        dctx.drawImage(origCanvasRef.current, 0, 0);
      }
      return;
    }

    const result = removeBackgroundEdgeFlood(data, width, height, {
      tolerance,
      feather,
      edgeProtect,
      extraSeeds,
    });
    const outImg = new ImageData(new Uint8ClampedArray(result.data), width, height);
    wctx.putImageData(outImg, 0, 0);
    setRemovedPct(Math.round(result.stats.removedRatio * 100));

    const trimmed = autoTrim
      ? renderCutoutToTrimmedCanvas(workCanvas, { autoTrim: true, paddingRatio: 0.06, maxDimension: MAX_WORK_DIMENSION })
      : workCanvas;

    const display = displayCanvasRef.current;
    display.width = trimmed.width;
    display.height = trimmed.height;
    const dctx = display.getContext('2d');
    if (dctx) {
      dctx.clearRect(0, 0, trimmed.width, trimmed.height);
      dctx.drawImage(trimmed, 0, 0);
    }
  }, [open, sourceSize, tolerance, feather, edgeProtect, extraSeeds, autoTrim, showOriginal]);

  function handleCanvasClick(e: MouseEvent<HTMLCanvasElement>) {
    if (showOriginal || autoTrim || !displayCanvasRef.current) return;
    const rect = displayCanvasRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setExtraSeeds((prev) => [...prev, { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }]);
  }

  async function handleSavePng() {
    if (!workCanvasRef.current) return;
    setSaving(true);
    setError('');
    try {
      const exportCanvas = renderCutoutToTrimmedCanvas(workCanvasRef.current, {
        autoTrim,
        paddingRatio: 0.06,
        maxDimension: MAX_WORK_DIMENSION,
      });

      const blob = await new Promise<Blob | null>((resolve) => exportCanvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG encoding failed');
      if (blob.size > 4 * 1024 * 1024) {
        setError(
          t(
            'PNG вийшов більшим за 4 МБ. Спробуйте зменшити розмір вихідного фото.',
            'PNG получился больше 4 МБ. Попробуйте уменьшить размер исходного фото.',
          ),
        );
        return;
      }

      const formData = new FormData();
      formData.append('file', blob, 'product-cutout.png');
      const resp = await authFetch('/api/crm/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setError(data.error || t('Помилка збереження PNG на сервер', 'Ошибка сохранения PNG на сервер'));
        return;
      }
      onSavedUrl(data.url);
      onOpenChange(false);
    } catch {
      setError(t('Не вдалося зберегти прозорий PNG', 'Не удалось сохранить прозрачный PNG'));
    } finally {
      setSaving(false);
    }
  }

  const stageBgClass =
    previewMode === 'branded'
      ? 'ec-product-stage'
      : previewMode === 'dark'
        ? 'bg-[#071f3b]'
        : previewMode === 'checker'
          ? 'bg-[repeating-conic-gradient(#cbd5e1_0%_25%,#f8fafc_0%_50%)_50%/18px_18px]'
          : 'bg-white';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-[#0b66b2]" />
            {t('Видалити білий фон → прозорий PNG', 'Удалить белый фон → прозрачный PNG')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Заливка йде тільки від країв фото й зупиняється на контурі — білі корпуси інверторів та АКБ залишаються цілими',
              'Заливка идёт только от краёв фото и останавливается на контуре — белые корпуса инверторов и АКБ остаются целыми',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-y-auto flex-1 items-start">
          {/* Preview Column */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
                {(
                  [
                    ['branded', t('Фірмовий', 'Фирменный')],
                    ['dark', t('Темний', 'Тёмный')],
                    ['checker', t('Сітка PNG', 'Сетка PNG')],
                    ['white', t('Білий', 'Белый')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewMode(id)}
                    className={`h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                      previewMode === id ? 'bg-white text-[#0b66b2] shadow-xs' : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className={`h-8 px-3 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  showOriginal
                    ? 'border-[#0b66b2] bg-[#0b66b2]/10 text-[#0b66b2]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {showOriginal ? t('Показати результат', 'Показать результат') : t('До / Оригінал', 'До / Оригинал')}
              </button>
            </div>

            <div
              data-stage-cat={previewMode === 'branded' ? productCat : undefined}
              className={`relative rounded-2xl border border-sky-200/80 aspect-square max-h-[420px] w-full flex items-center justify-center p-5 overflow-hidden ${stageBgClass}`}
            >
              {loading ? (
                <div className="relative z-[1] flex flex-col items-center gap-2 text-sm text-slate-600 bg-white/85 px-4 py-3 rounded-xl">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0b66b2]" />
                  {t('Завантажуємо зображення...', 'Загружаем изображение...')}
                </div>
              ) : (
                <canvas
                  ref={displayCanvasRef}
                  onClick={handleCanvasClick}
                  title={
                    !autoTrim && !showOriginal
                      ? t('Клікніть по замкнутій білій ділянці, щоб прибрати і її', 'Кликните по замкнутому белому участку, чтобы убрать и его')
                      : undefined
                  }
                  className={`relative z-[1] max-w-full max-h-full object-contain ${
                    !autoTrim && !showOriginal ? 'cursor-crosshair' : ''
                  } ${!showOriginal ? 'drop-shadow-[0_12px_20px_rgba(6,28,54,0.18)]' : ''}`}
                />
              )}
              {previewMode === 'branded' && !showOriginal && (
                <span className="ec-product-stage-mark" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]/80" />
                  Energo Comfort
                </span>
              )}
              {removedPct !== null && !showOriginal && !loading && (
                <span className="absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[11px] font-mono">
                  {t('Прибрано:', 'Убрано:')} {removedPct}%
                </span>
              )}
            </div>

            {productTitle && (
              <div className="text-xs text-slate-500 truncate">
                {productTitle}
              </div>
            )}
          </div>

          {/* Controls Column */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                  <label htmlFor="bg-tol">{t('Чутливість до білого', 'Чувствительность к белому')}</label>
                  <span className="font-mono text-[#0b66b2]">{tolerance}</span>
                </div>
                <input
                  id="bg-tol"
                  type="range"
                  min={4}
                  max={65}
                  value={tolerance}
                  onChange={(e) => setTolerance(Number(e.target.value))}
                  className="w-full"
                />
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t('Більше — прибирає сіруваті тіні навколо товару', 'Больше — убирает сероватые тени вокруг товара')}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                  <label htmlFor="bg-protect">{t('Захист білого корпусу', 'Защита белого корпуса')}</label>
                  <span className="font-mono text-[#0b66b2]">{edgeProtect}</span>
                </div>
                <input
                  id="bg-protect"
                  type="range"
                  min={4}
                  max={45}
                  value={edgeProtect}
                  onChange={(e) => setEdgeProtect(Number(e.target.value))}
                  className="w-full"
                />
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t('Менше — жорсткіше зупиняється на грані інвертора', 'Меньше — жёстче останавливается на грани инвертора')}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                  <label htmlFor="bg-feather">{t('Згладжування країв (анти-ореол)', 'Сглаживание краёв (анти-ореол)')}</label>
                  <span className="font-mono text-[#0b66b2]">{feather}</span>
                </div>
                <input
                  id="bg-feather"
                  type="range"
                  min={0}
                  max={40}
                  value={feather}
                  onChange={(e) => setFeather(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={autoTrim}
                  onChange={(e) => setAutoTrim(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  {t('Авто-обрізка полів і центрування', 'Авто-обрезка полей и центровка')}
                  <span className="block font-normal text-[11px] text-slate-500">
                    {t(
                      'Зніміть галочку, щоб клікати мишкою по замкнутих білих отворах',
                      'Снимите галочку, чтобы кликать мышкой по замкнутым белым отверстиям',
                    )}
                  </span>
                </span>
              </label>

              {!autoTrim && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-[#0b66b2]">
                  <MousePointerClick className="w-4 h-4 shrink-0" />
                  <span>
                    {t(
                      'Клікніть по замкнутій білій ділянці всередині ручки або кронштейна — вона теж стане прозорою.',
                      'Кликните по замкнутому белому участку внутри ручки или кронштейна — он тоже станет прозрачным.',
                    )}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={extraSeeds.length === 0}
                  onClick={() => setExtraSeeds((prev) => prev.slice(0, -1))}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  {t('Скасувати клік', 'Отменить клик')} ({extraSeeds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTolerance(24);
                    setFeather(18);
                    setEdgeProtect(14);
                    setExtraSeeds([]);
                    setShowOriginal(false);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('Скинути', 'Сбросить')}
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-medium">
                {error}
              </div>
            )}

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                {t(
                  'Перемикайте прев’ю «Темний» і «Фірмовий»: якщо не видно білої облямівки по краю — сміливо зберігайте. Файл збережеться на сервері як чистий PNG без водяних знаків.',
                  'Переключайте превью «Тёмный» и «Фирменный»: если не видно белой каймы по краю — смело сохраняйте. Файл сохранится на сервере как чистый PNG без водяных знаков.',
                )}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700 cursor-pointer"
              >
                {t('Скасувати', 'Отмена')}
              </button>
              <button
                type="button"
                disabled={loading || saving || !sourceSize}
                onClick={() => void handleSavePng()}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0b66b2] hover:bg-[#08508e] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {t('Зберегти прозорий PNG', 'Сохранить прозрачный PNG')}
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
