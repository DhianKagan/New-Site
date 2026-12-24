import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Eye,
  EyeOff,
  FileText,
  ImageOff,
  Pencil,
  Search,
  CheckCircle2,
} from 'lucide-react';
import type { Product } from '../../types.ts';
import type { CatalogAuditReport, CatalogDuplicateGroup } from '../../lib/catalogAudit.ts';
import { tr } from '../../lib/i18n.ts';
import { SmartImage } from '../SmartImage.tsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog.tsx';
import { Input } from '../ui/input.tsx';
import { Button } from '../ui/button.tsx';

export type CatalogAuditTab = 'all' | 'duplicates' | 'no_photo' | 'no_description';

interface CatalogAuditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: CatalogAuditReport;
  initialTab?: CatalogAuditTab;
  onEditProduct: (product: Product) => void;
}

export function CatalogAuditModal({
  open,
  onOpenChange,
  report,
  initialTab = 'all',
  onEditProduct,
}: CatalogAuditModalProps) {
  const [tab, setTab] = useState<CatalogAuditTab>(initialTab);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  const q = search.trim().toLowerCase();

  const matchesSearch = (p: Product) => {
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q)
    );
  };

  const filteredSkuGroups = useMemo(
    () =>
      report.duplicateSkuGroups
        .map((g) => ({ ...g, products: g.products.filter(matchesSearch) }))
        .filter((g) => g.products.length > 0),
    [report.duplicateSkuGroups, q],
  );

  const filteredTitleGroups = useMemo(
    () =>
      report.duplicateTitleGroups
        .map((g) => ({ ...g, products: g.products.filter(matchesSearch) }))
        .filter((g) => g.products.length > 0),
    [report.duplicateTitleGroups, q],
  );

  const filteredMissingPhoto = useMemo(
    () => report.missingPhoto.filter(matchesSearch),
    [report.missingPhoto, q],
  );

  const filteredMissingDescription = useMemo(
    () => report.missingDescription.filter(matchesSearch),
    [report.missingDescription, q],
  );

  const showDuplicates = tab === 'all' || tab === 'duplicates';
  const showMissingPhoto = tab === 'all' || tab === 'no_photo';
  const showMissingDesc = tab === 'all' || tab === 'no_description';

  const renderDuplicateGroups = (groups: CatalogDuplicateGroup[], titleText: string, emptyText: string) => {
    if (groups.length === 0) {
      return (
        <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {emptyText}
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="text-xs font-extrabold uppercase tracking-wide text-slate-600 flex items-center gap-2">
          <Copy className="w-3.5 h-3.5 text-red-600" />
          <span>
            {titleText}: {groups.length}
          </span>
        </div>
        <div className="space-y-2">
          {groups.map((group) => (
            <div
              key={`${group.kind}-${group.key}`}
              className="rounded-xl border border-red-200 bg-red-50/40 overflow-hidden"
            >
              <div className="px-3 py-1.5 bg-red-100/70 border-b border-red-200 flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-red-800 break-words">
                  {group.kind === 'sku' ? `SKU: ${group.label}` : group.label}
                </span>
                <span className="font-semibold text-red-700 whitespace-nowrap">
                  {group.products.length} {tr('поз.', 'поз.')}
                </span>
              </div>
              <div className="divide-y divide-red-100 bg-white/90">
                {group.products.map((p) => (
                  <div key={p.id} className="px-3 py-2 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                      {p.img ? (
                        <SmartImage src={p.img} alt={p.title} className="w-full h-full object-contain" />
                      ) : (
                        <ImageOff className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-[#0d1f33] truncate" title={p.title}>
                        {p.title}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        <span className="font-mono">SKU: {p.sku || '—'}</span>
                        <span>${p.price}</span>
                        <span className="inline-flex items-center gap-1">
                          {p.isVisible === false ? (
                            <>
                              <EyeOff className="w-3 h-3" /> {tr('Приховано', 'Скрыт')}
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3 text-[#169374]" /> {tr('На сайті', 'На сайте')}
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onEditProduct(p)}
                      className="shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      {tr('Редагувати', 'Изменить')}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderProductList = (
    items: Product[],
    label: string,
    actionLabel: string,
    icon: 'photo' | 'desc',
    emptyText: string,
  ) => {
    if (items.length === 0) {
      return (
        <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {emptyText}
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="text-xs font-extrabold uppercase tracking-wide text-slate-600 flex items-center gap-2">
          {icon === 'photo' ? (
            <ImageOff className="w-3.5 h-3.5 text-amber-600" />
          ) : (
            <FileText className="w-3.5 h-3.5 text-sky-600" />
          )}
          <span>
            {label}: {items.length}
          </span>
        </div>
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
          {items.slice(0, 150).map((p) => (
            <div key={`${icon}-${p.id}`} className="px-3 py-2 flex items-center gap-3 hover:bg-slate-50/80">
              <div className="w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                {p.img ? (
                  <SmartImage src={p.img} alt={p.title} className="w-full h-full object-contain" />
                ) : (
                  <ImageOff className="w-4 h-4 text-amber-500" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-semibold text-[#0d1f33] truncate" title={p.title}>
                  {p.title}
                </div>
                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                  <span className="font-mono">SKU: {p.sku || '—'}</span>
                  <span>{p.brand}</span>
                  <span>${p.price}</span>
                  {!p.img?.trim() && (
                    <span className="text-amber-700 font-semibold">{tr('Без фото', 'Без фото')}</span>
                  )}
                  {!p.description?.trim() && (
                    <span className="text-sky-700 font-semibold">{tr('Без опису', 'Без описания')}</span>
                  )}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onEditProduct(p)}
                className="shrink-0 border-[#1769aa]/30 text-[#1769aa] hover:bg-sky-50"
              >
                <Pencil className="w-3.5 h-3.5" />
                {actionLabel}
              </Button>
            </div>
          ))}
        </div>
        {items.length > 150 && (
          <div className="text-xs text-slate-500">
            {tr(`Показано перші 150 із ${items.length}. Скористайтесь пошуком.`, `Показаны первые 150 из ${items.length}. Воспользуйтесь поиском.`)}
          </div>
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="pb-3 border-b border-slate-200">
          <DialogTitle className="text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            {tr('Перевірка якості каталогу', 'Проверка качества каталога')}
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-500">
            {tr(
              `Перевірено весь каталог (${report.totalProducts} поз., включно з прихованими) на дублікати SKU/назв, відсутність фото та опису.`,
              `Проверен весь каталог (${report.totalProducts} поз., включая скрытые) на дубликаты SKU/названий, отсутствие фото и описания.`,
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-3">
          {/* Interactive Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                tab === 'all' ? 'bg-[#1D5453] text-white border-[#1D5453]' : 'bg-slate-50 text-[#0d1f33] border-slate-200 hover:bg-slate-100'
              }`}
            >
              <div className="text-lg font-extrabold tabular-nums">{report.totalIssuesCount}</div>
              <div className={`text-xs ${tab === 'all' ? 'text-white/80' : 'text-slate-500'}`}>
                {tr('Усі проблеми', 'Все проблемы')}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setTab('duplicates')}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                tab === 'duplicates' ? 'bg-red-600 text-white border-red-600' : 'bg-red-50 text-red-900 border-red-200 hover:bg-red-100/70'
              }`}
            >
              <div className="text-lg font-extrabold tabular-nums">
                {report.duplicateSkuGroups.length + report.duplicateTitleGroups.length}
              </div>
              <div className={`text-xs ${tab === 'duplicates' ? 'text-white/85' : 'text-red-700'}`}>
                {tr('Груп дублікатів', 'Групп дубликатов')}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setTab('no_photo')}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                tab === 'no_photo' ? 'bg-amber-600 text-white border-amber-600' : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
              }`}
            >
              <div className="text-lg font-extrabold tabular-nums">{report.missingPhoto.length}</div>
              <div className={`text-xs ${tab === 'no_photo' ? 'text-white/85' : 'text-amber-700'}`}>
                {tr('Без фото', 'Без фото')}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setTab('no_description')}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                tab === 'no_description' ? 'bg-[#1769aa] text-white border-[#1769aa]' : 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100/70'
              }`}
            >
              <div className="text-lg font-extrabold tabular-nums">{report.missingDescription.length}</div>
              <div className={`text-xs ${tab === 'no_description' ? 'text-white/85' : 'text-sky-700'}`}>
                {tr('Без опису', 'Без описания')}
              </div>
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Фільтр по SKU, назві або бренду...', 'Фильтр по SKU, названию или бренду...')}
              className="pl-9"
            />
          </div>

          {/* Sections */}
          <div className="space-y-5">
            {showDuplicates && (
              <>
                {renderDuplicateGroups(
                  filteredSkuGroups,
                  tr('Дублікати SKU', 'Дубликаты SKU'),
                  tr('Дублікатів SKU не знайдено', 'Дубликатов SKU не найдено'),
                )}
                {renderDuplicateGroups(
                  filteredTitleGroups,
                  tr('Дублікати назв', 'Дубликаты названий'),
                  tr('Дублікатів назв не знайдено', 'Дубликатов названий не найдено'),
                )}
              </>
            )}

            {showMissingPhoto &&
              renderProductList(
                filteredMissingPhoto,
                tr('Товари без фото', 'Товары без фото'),
                tr('Додати фото', 'Добавить фото'),
                'photo',
                tr('Усі товари мають зображення', 'У всех товаров есть изображение'),
              )}

            {showMissingDesc &&
              renderProductList(
                filteredMissingDescription,
                tr('Товари без опису', 'Товары без описания'),
                tr('Додати опис', 'Добавить описание'),
                'desc',
                tr('Усі товари мають опис', 'У всех товаров есть описание'),
              )}
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-200">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tr('Закрити', 'Закрыть')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
