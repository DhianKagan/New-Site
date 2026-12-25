import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  Globe,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { SearchIndexFileStatus, SearchIndexStatusReport, SearchIndexTrigger } from '../../types.ts';
import { tr } from '../../lib/i18n.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';

interface SearchIndexManagerProps {
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const TRIGGER_LABELS: Record<SearchIndexTrigger, { uk: string; ru: string }> = {
  manual: { uk: 'Ручне оновлення', ru: 'Ручное обновление' },
  startup: { uk: 'Запуск сервера', ru: 'Запуск сервера' },
  product_mutation: { uk: 'Зміна товару / опису', ru: 'Изменение товара / описания' },
  excel_import: { uk: 'Імпорт Excel', ru: 'Импорт Excel' },
  project_mutation: { uk: 'Зміна проєкту', ru: 'Изменение проекта' },
  rate_change: { uk: 'Зміна курсу USD/UAH', ru: 'Изменение курса USD/UAH' },
  social_change: { uk: 'Зміна соцмереж', ru: 'Изменение соцсетей' },
  sql_mutation: { uk: 'Зміна через SQL', ru: 'Изменение через SQL' },
};

function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return '—';
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  return kb < 100 ? `${kb.toFixed(1)} КБ` : `${Math.round(kb)} КБ`;
}

function fileIcon(id: SearchIndexFileStatus['id']) {
  switch (id) {
    case 'robots':
      return Bot;
    case 'sitemap':
    case 'feed':
      return FileCode2;
    case 'llms':
    case 'llms-full':
      return FileText;
    case 'ard':
      return Sparkles;
    case 'ssr':
      return Globe;
  }
}

export function SearchIndexManager({ authFetch }: SearchIndexManagerProps) {
  const [report, setReport] = useState<SearchIndexStatusReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const resp = await authFetch('/api/crm/data/search-index/status');
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(
          (data as { error?: string }).error ||
            tr('Не вдалося отримати статус пошукових файлів.', 'Не удалось получить статус поисковых файлов.'),
        );
        return;
      }
      setReport(data as SearchIndexStatusReport);
    } catch {
      setErrorMsg(
        tr('Помилка з’єднання при завантаженні статусу індексу.', 'Ошибка соединения при загрузке статуса индекса.'),
      );
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRebuild = useCallback(async () => {
    setRebuilding(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const resp = await authFetch('/api/crm/data/search-index/rebuild', {
        method: 'POST',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(
          (data as { error?: string }).error ||
            tr('Не вдалося оновити пошукові файли.', 'Не удалось обновить поисковые файлы.'),
        );
        return;
      }
      const next = data as SearchIndexStatusReport;
      setReport(next);
      setSuccessMsg(
        tr(
          `Усі пошукові файли й індекс успішно оновлено за ${next.lastDurationMs} мс (${next.stats.visibleProducts} видимих товарів, описів UA: ${next.stats.withDescriptionUk}, RU: ${next.stats.withDescriptionRu}).`,
          `Все поисковые файлы и индекс успешно обновлены за ${next.lastDurationMs} мс (${next.stats.visibleProducts} видимых товаров, описаний UA: ${next.stats.withDescriptionUk}, RU: ${next.stats.withDescriptionRu}).`,
        ),
      );
    } catch {
      setErrorMsg(
        tr('Помилка мережі під час перебудови індексу.', 'Ошибка сети при перестроении индекса.'),
      );
    } finally {
      setRebuilding(false);
    }
  }, [authFetch]);

  const handleToggleAutoSync = useCallback(async () => {
    if (!report) return;
    setSavingToggle(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const nextEnabled = !report.autoSyncEnabled;
      const resp = await authFetch('/api/crm/data/search-index/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoSyncEnabled: nextEnabled }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(
          (data as { error?: string }).error ||
            tr('Не вдалося зберегти налаштування автооновлення.', 'Не удалось сохранить настройку автообновления.'),
        );
        return;
      }
      setReport(data as SearchIndexStatusReport);
      setSuccessMsg(
        nextEnabled
          ? tr(
              'Автооновлення увімкнено: при зміні товарів, описів, Excel, курсу або проєктів усі пошукові файли оновлюються автоматично.',
              'Автообновление включено: при изменении товаров, описаний, Excel, курса или проектов все поисковые файлы обновляются автоматически.',
            )
          : tr(
              'Автооновлення вимкнено: перезібрати файли можна вручну кнопкою нижче.',
              'Автообновление выключено: пересобрать файлы можно вручную кнопкой ниже.',
            ),
      );
    } catch {
      setErrorMsg(
        tr('Не вдалося змінити режим автооновлення.', 'Не удалось изменить режим автообновления.'),
      );
    } finally {
      setSavingToggle(false);
    }
  }, [authFetch, report]);

  const handleCopyUrl = useCallback(async (filePath: string) => {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : report?.baseUrl || '';
      await navigator.clipboard.writeText(`${origin}${filePath}`);
      setCopiedKey(filePath);
      window.setTimeout(() => setCopiedKey((prev) => (prev === filePath ? null : prev)), 2000);
    } catch {
      // Clipboard API can be unavailable in restricted contexts
    }
  }, [report?.baseUrl]);

  const visibleCount = report?.stats.visibleProducts ?? 0;
  const ukPct = visibleCount > 0 ? Math.round(((report?.stats.withDescriptionUk ?? 0) / visibleCount) * 100) : 0;
  const ruPct = visibleCount > 0 ? Math.round(((report?.stats.withDescriptionRu ?? 0) / visibleCount) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Control Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
                <Search className="w-5 h-5 text-[#1769aa] shrink-0" />
                {tr(
                  'Оновлення пошукової логіки, SEO та ШІ-файлів',
                  'Обновление поисковой логики, SEO и ИИ-файлов',
                )}
              </h3>
              {report && (
                <Badge variant={report.autoSyncEnabled ? 'success' : 'warning'}>
                  {report.autoSyncEnabled
                    ? tr('Автооновлення увімкнено', 'Автообновление включено')
                    : tr('Ручний режим', 'Ручной режим')}
                </Badge>
              )}
            </div>
            <p className="text-sm text-[#52657a] leading-relaxed max-w-3xl">
              {tr(
                'Перезбирає й прогріває всі файли, які використовують пошуковики та ШІ-агенти (robots.txt, sitemap.xml, feed.xml, llms.txt, llms-full.txt, ard.json і SSR-знімок JSON-LD), з урахуванням актуальних UA/RU описів, характеристик, цін і наявності товарів.',
                'Пересобирает и прогревает все файлы, которые используют поисковики и ИИ-агенты (robots.txt, sitemap.xml, feed.xml, llms.txt, llms-full.txt, ard.json и SSR-снимок JSON-LD), с учётом актуальных UA/RU описаний, характеристик, цен и наличия товаров.',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              disabled={loading || rebuilding || savingToggle}
              onClick={() => void loadStatus()}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              {tr('Статус', 'Статус')}
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={rebuilding}
              onClick={() => void handleRebuild()}
            >
              <RefreshCw className={`w-4 h-4 text-[#f59e0b] ${rebuilding ? 'animate-spin' : ''}`} />
              {rebuilding
                ? tr('Оновлюємо індекс...', 'Обновляем индекс...')
                : tr('Оновити всі файли пошуку', 'Обновить все файлы поиска')}
            </Button>
          </div>
        </div>

        {/* Auto-sync toggle + Last rebuild meta */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-3 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
            <span>
              {tr('Останнє оновлення:', 'Последнее обновление:')}{' '}
              <strong className="text-[#0d1f33] font-mono">
                {report?.lastRebuiltAt ? new Date(report.lastRebuiltAt).toLocaleString('uk-UA') : '—'}
              </strong>
            </span>
            {report?.lastTrigger && (
              <span>
                {tr('Тригер:', 'Триггер:')}{' '}
                <strong className="text-[#0d1f33]">
                  {tr(TRIGGER_LABELS[report.lastTrigger].uk, TRIGGER_LABELS[report.lastTrigger].ru)}
                </strong>
              </span>
            )}
            {report && report.lastDurationMs > 0 && (
              <span className="font-mono text-slate-500">{report.lastDurationMs} мс</span>
            )}
            {report?.usdUahRate && (
              <span className="font-mono text-slate-500">
                {tr('Курс:', 'Курс:')} {report.usdUahRate.toFixed(2)} ₴
              </span>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={Boolean(report?.autoSyncEnabled)}
            disabled={!report || savingToggle}
            onClick={() => void handleToggleAutoSync()}
            className="inline-flex items-center gap-2 font-bold text-[#0d1f33] cursor-pointer disabled:opacity-60"
          >
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                report?.autoSyncEnabled ? 'bg-[#169374]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                  report?.autoSyncEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            {tr('Автооновлення при змінах', 'Автообновление при изменениях')}
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>

      {/* Live Catalog Description Coverage Stats */}
      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <div className="text-xs sm:text-sm font-bold text-slate-500">
              {tr('Видимі товари / приховані', 'Видимые товары / скрытые')}
            </div>
            <div className="font-mono text-xl font-extrabold text-[#0d1f33] tabular-nums">
              {report.stats.visibleProducts}{' '}
              <span className="text-sm font-semibold text-slate-400">/ {report.stats.hiddenProducts}</span>
            </div>
            <div className="text-xs text-slate-500">
              {tr('В наявності:', 'В наличии:')} {report.stats.inStockProducts} ·{' '}
              {tr('Проєктів:', 'Проектов:')} {report.stats.projectsCount}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-slate-500">
              <span>{tr('Опис UA в індексі', 'Описание UA в индексе')}</span>
              <span className="font-mono text-[#1769aa]">{ukPct}%</span>
            </div>
            <div className="font-mono text-xl font-extrabold text-[#1769aa] tabular-nums">
              {report.stats.withDescriptionUk} / {visibleCount}
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-[#1769aa] rounded-full transition-all" style={{ width: `${ukPct}%` }} />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-slate-500">
              <span>{tr('Опис RU в індексі', 'Описание RU в индексе')}</span>
              <span className="font-mono text-[#169374]">{ruPct}%</span>
            </div>
            <div className="font-mono text-xl font-extrabold text-[#169374] tabular-nums">
              {report.stats.withDescriptionRu} / {visibleCount}
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-[#169374] rounded-full transition-all" style={{ width: `${ruPct}%` }} />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <div className="text-xs sm:text-sm font-bold text-slate-500">
              {tr('Без опису (UA і RU)', 'Без описания (UA и RU)')}
            </div>
            <div
              className={`font-mono text-xl font-extrabold tabular-nums ${
                report.stats.missingBothDescriptions > 0 ? 'text-amber-700' : 'text-[#169374]'
              }`}
            >
              {report.stats.missingBothDescriptions}
            </div>
            <div className="text-xs text-slate-500">
              {tr('З характеристиками:', 'С характеристиками:')} {report.stats.withSpecsCount}
            </div>
          </div>
        </div>
      )}

      {/* All Search & AI Discovery Files */}
      {report && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h4 className="text-base font-extrabold text-[#0d1f33]">
              {tr(
                'Усі файли, які використовуються для пошуку (Google, Bing, Google Shopping і ШІ-пошуковики)',
                'Все файлы, которые используются для поиска (Google, Bing, Google Shopping и ИИ-поисковики)',
              )}
            </h4>
            <p className="text-xs sm:text-sm text-[#52657a] mt-1">
              {tr(
                'Крім robots.txt сайт автоматично формує та оновлює ще 5 файлів пошукової/ШІ-індексації та SSR-знімок розмітки Schema.org.',
                'Кроме robots.txt сайт автоматически формирует и обновляет ещё 5 файлов поисковой/ИИ-индексации и SSR-снимок разметки Schema.org.',
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {report.files.map((file) => {
              const Icon = fileIcon(file.id);
              const isOpenable = file.id !== 'ssr';
              return (
                <div
                  key={file.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3 min-w-0"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-4 h-4 text-[#1769aa] shrink-0" />
                        <span className="font-bold text-sm text-[#0d1f33] leading-snug">
                          {tr(file.titleUk, file.titleRu)}
                        </span>
                      </div>
                      <Badge variant={file.warmed ? 'success' : 'default'}>
                        {file.warmed
                          ? tr('В кеші / актуальний', 'В кэше / актуален')
                          : tr('Згенерується за запитом', 'Сгенерируется по запросу')}
                      </Badge>
                    </div>

                    <div className="font-mono text-xs text-[#1769aa] break-all">
                      {file.path}
                      {file.aliases.length > 0 && (
                        <span className="text-slate-500"> · {file.aliases.join(', ')}</span>
                      )}
                    </div>

                    <p className="text-xs text-[#52657a] leading-relaxed">
                      {tr(file.purposeUk, file.purposeRu)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-xs">
                    <div className="font-mono text-slate-600 tabular-nums space-x-2">
                      <span>
                        {file.itemCount} {tr('поз.', 'поз.')}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(file.sizeBytes)}</span>
                      {file.updatedAt && (
                        <>
                          <span>·</span>
                          <span>{new Date(file.updatedAt).toLocaleTimeString('uk-UA')}</span>
                        </>
                      )}
                    </div>

                    {isOpenable && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(file.path)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-[#0d1f33] cursor-pointer"
                        >
                          {copiedKey === file.path ? (
                            <Check className="w-3.5 h-3.5 text-[#169374]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedKey === file.path ? tr('OK', 'OK') : tr('URL', 'URL')}
                        </button>
                        <a
                          href={file.path}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-[#1769aa]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {tr('Відкрити', 'Открыть')}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Internal Site Search Explanation */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 text-sm text-[#52657a] space-y-1.5">
        <div className="font-extrabold text-[#0d1f33] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#169374]" />
          {tr('Внутрішній пошук на сайті синхронізовано', 'Внутренний поиск на сайте синхронизирован')}
        </div>
        <p className="leading-relaxed">
          {tr(
            'Пошук у каталозі (/api/catalog?q=... та живі підказки) індексує назви (UA/RU), артикул (SKU), бренд, технічні характеристики та обидва описи (UA і RU). При збереженні товарів, імпорті Excel або ручному оновленні вище всі кеші каталогу, SSR і SEO-файлів миттєво скидаються та прогріваються.',
            'Поиск в каталоге (/api/catalog?q=... и живые подсказки) индексирует названия (UA/RU), артикул (SKU), бренд, технические характеристики и оба описания (UA и RU). При сохранении товаров, импорте Excel или ручном обновлении выше все кэши каталога, SSR и SEO-файлов мгновенно сбрасываются и прогреваются.',
          )}
        </p>
      </div>

      {/* Missing Descriptions Audit */}
      {report && report.missingDescriptions.length > 0 && (
        <details className="bg-white border border-amber-200 rounded-xl p-4 sm:p-5">
          <summary className="cursor-pointer font-extrabold text-sm sm:text-base text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {tr(
              `Товари з неповним описом UA/RU (показано ${report.missingDescriptions.length}) — рекомендується заповнити для кращого пошуку`,
              `Товары с неполным описанием UA/RU (показано ${report.missingDescriptions.length}) — рекомендуется заполнить для лучшего поиска`,
            )}
          </summary>
          <div className="mt-3 max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs sm:text-sm">
            {report.missingDescriptions.map((item) => (
              <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-slate-500 mr-2">{item.sku}</span>
                  <span className="font-semibold text-[#0d1f33] break-words">{item.title}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.missingUk && <Badge variant="warning">{tr('Немає UA', 'Нет UA')}</Badge>}
                  {item.missingRu && <Badge variant="warning">{tr('Немає RU', 'Нет RU')}</Badge>}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
