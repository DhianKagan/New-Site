import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import {
  AlertTriangle,
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { Product, ProductCategory } from '../../types.ts';
import { tr } from '../../lib/i18n.ts';
import { SmartImage } from '../SmartImage.tsx';
import { badgeVariants } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx';
import { SortDirectionIcon, TablePagination } from './TablePagination.tsx';

export type CatalogStockFilter = 'all' | 'in_stock' | 'on_order';
export type CatalogVisibilityFilter = 'all' | 'visible' | 'hidden';

export interface BulkProductPatchPayload {
  ids: string[];
  inStock?: boolean;
  statusLabel?: string;
  isVisible?: boolean;
}

const BULK_STATUS_OPTIONS = [
  { value: 'in_stock', labelUk: 'В наявності', labelRu: 'В наличии', inStock: true, statusLabel: 'В наявності' },
  { value: 'expected', labelUk: 'Очікується', labelRu: 'Ожидается', inStock: false, statusLabel: 'Очікується' },
  { value: 'on_order', labelUk: 'Під замовлення', labelRu: 'Под заказ', inStock: false, statusLabel: 'Під замовлення' },
  {
    value: 'out_of_stock',
    labelUk: 'Немає в наявності',
    labelRu: 'Нет в наличии',
    inStock: false,
    statusLabel: 'Немає в наявності',
  },
] as const;

function SelectAllCheckbox({
  checked,
  indeterminate,
  disabled,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      aria-label={tr('Обрати всі товари на сторінці', 'Выбрать все товары на странице')}
      className="w-4 h-4 rounded accent-[#1769aa] cursor-pointer disabled:opacity-50"
    />
  );
}

interface CatalogDataTableProps {
  products: Product[];
  catQuery: string;
  onCatQueryChange: (val: string) => void;
  catFilter: 'all' | ProductCategory;
  onCatFilterChange: (val: 'all' | ProductCategory) => void;
  stockFilter: CatalogStockFilter;
  onStockFilterChange: (val: CatalogStockFilter) => void;
  visibilityFilter: CatalogVisibilityFilter;
  onVisibilityFilterChange: (val: CatalogVisibilityFilter) => void;
  quickEditId: string | null;
  quickTitle: string;
  quickPrice: string;
  quickOldPrice: string;
  quickInStock: boolean;
  quickIsVisible: boolean;
  savingQuickId: string | null;
  onQuickTitleChange: (val: string) => void;
  onQuickPriceChange: (val: string) => void;
  onQuickOldPriceChange: (val: string) => void;
  onQuickInStockChange: (val: boolean) => void;
  onQuickIsVisibleChange: (val: boolean) => void;
  onStartQuickEdit: (product: Product) => void;
  onCancelQuickEdit: () => void;
  onSaveQuickEdit: (product: Product) => void;
  onToggleStockQuick: (product: Product) => void;
  onToggleVisibleQuick: (product: Product) => void;
  onOpenEditModal: (product: Product) => void;
  onOpenCreateModal: () => void;
  onExportExcel?: () => void;
  onImportExcelFile?: (file: File) => void;
  onOpenAudit?: () => void;
  auditIssuesCount?: number;
  exportingExcel?: boolean;
  importingExcel?: boolean;
  hiddenCount?: number;
  totalCatalogCount?: number;
  isFetching?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onBulkUpdateProducts?: (payload: BulkProductPatchPayload) => Promise<void>;
  bulkUpdating?: boolean;
}

const CAT_NAMES: Record<ProductCategory, string> = {
  kits: 'Готові рішення',
  inverters: 'Інвертори',
  batteries: 'Акумулятори',
  panels: 'Сонячні панелі',
  parts: 'Комплектуючі',
};

const catalogTableFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
  },
});

const columnHelper = createColumnHelper<typeof catalogTableFeatures, Product>();

export function CatalogDataTable({
  products,
  catQuery,
  onCatQueryChange,
  catFilter,
  onCatFilterChange,
  stockFilter,
  onStockFilterChange,
  visibilityFilter,
  onVisibilityFilterChange,
  quickEditId,
  quickTitle,
  quickPrice,
  quickOldPrice,
  quickInStock,
  quickIsVisible,
  savingQuickId,
  onQuickTitleChange,
  onQuickPriceChange,
  onQuickOldPriceChange,
  onQuickInStockChange,
  onQuickIsVisibleChange,
  onStartQuickEdit,
  onCancelQuickEdit,
  onSaveQuickEdit,
  onToggleStockQuick,
  onToggleVisibleQuick,
  onOpenEditModal,
  onOpenCreateModal,
  onExportExcel,
  onImportExcelFile,
  onOpenAudit,
  auditIssuesCount = 0,
  exportingExcel = false,
  importingExcel = false,
  hiddenCount,
  totalCatalogCount,
  isFetching = false,
  isError = false,
  onRetry,
  onResetFilters,
  onBulkUpdateProducts,
  bulkUpdating = false,
}: CatalogDataTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkStatusValue, setBulkStatusValue] = useState<string>('in_stock');

  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [catQuery, catFilter, stockFilter, visibilityFilter]);

  useEffect(() => {
    const validIds = new Set(products.map((p) => p.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [products]);

  const toggleRowSelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const togglePageSelection = useCallback((pageIds: string[]) => {
    if (pageIds.length === 0) return;
    setSelectedIds((prev) => {
      const allSelected = pageIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }, []);

  const handleBulkApply = useCallback(
    async (patch: Omit<BulkProductPatchPayload, 'ids'>) => {
      if (!onBulkUpdateProducts || selectedIds.size === 0) return;
      try {
        await onBulkUpdateProducts({
          ids: Array.from(selectedIds),
          ...patch,
        });
        setSelectedIds(new Set());
      } catch {
        // Error notification is handled by parent; keep selection so user can retry.
      }
    },
    [onBulkUpdateProducts, selectedIds],
  );

  const inStockCount = useMemo(() => products.filter((p) => p.inStock).length, [products]);
  const computedHiddenCount = useMemo(
    () => (typeof hiddenCount === 'number' ? hiddenCount : products.filter((p) => p.isVisible === false).length),
    [hiddenCount, products],
  );

  const columns = useMemo(
    () =>
      columnHelper.columns([
        ...(onBulkUpdateProducts
          ? [
              columnHelper.display({
                id: 'select',
                header: (info) => {
                  const pageIds = info.table.getRowModel().rows.map((row) => row.original.id);
                  const selectedOnPage = pageIds.filter((id) => selectedIds.has(id)).length;
                  const allSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;
                  const someSelected = selectedOnPage > 0 && selectedOnPage < pageIds.length;
                  return (
                    <SelectAllCheckbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      disabled={pageIds.length === 0 || bulkUpdating}
                      onChange={() => togglePageSelection(pageIds)}
                    />
                  );
                },
                cell: (info) => {
                  const p = info.row.original;
                  const isChecked = selectedIds.has(p.id);
                  return (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={bulkUpdating}
                      onChange={() => toggleRowSelection(p.id)}
                      aria-label={`${tr('Обрати', 'Выбрать')} ${p.title}`}
                      className="w-4 h-4 rounded accent-[#1769aa] cursor-pointer disabled:opacity-50"
                    />
                  );
                },
              }),
            ]
          : []),
        columnHelper.accessor('sku', {
          header: () => <span>{tr('Фото / SKU', 'Фото / SKU')}</span>,
          cell: (info) => {
            const p = info.row.original;
            return (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenEditModal(p)}
                  title={tr('Змінити фото та характеристики', 'Изменить фото и характеристики')}
                  className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center hover:border-[#1769aa] cursor-pointer"
                >
                  <SmartImage src={p.img} alt={p.title} className="w-full h-full object-contain" />
                </button>
                <span className="font-mono text-xs font-semibold text-slate-500">{p.sku || '—'}</span>
              </div>
            );
          },
        }),
        columnHelper.accessor('title', {
          header: () => <span>{tr('Товар та категорія', 'Товар и категория')}</span>,
          cell: (info) => {
            const p = info.row.original;
            const isQuick = quickEditId === p.id;
            if (isQuick) {
              return (
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => onQuickTitleChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSaveQuickEdit(p);
                    if (e.key === 'Escape') onCancelQuickEdit();
                  }}
                  className="w-full min-w-[140px] h-9 px-3 rounded-lg border border-[#1769aa] text-sm font-semibold text-[#0d1f33] bg-white"
                />
              );
            }
            return (
              <div className="min-w-0 max-w-sm">
                <button
                  type="button"
                  onClick={() => onOpenEditModal(p)}
                  className="font-semibold text-sm text-[#0d1f33] hover:text-[#1769aa] text-left break-words cursor-pointer leading-snug"
                >
                  {p.title}
                </button>
                <div className="text-xs text-slate-500 mt-0.5">
                  <span className="2xl:hidden font-medium text-slate-600">{p.brand} · </span>
                  {CAT_NAMES[p.cat]}
                  {p.specs.length > 0 ? ` · ${p.specs.length} ${tr('хар-к', 'хар-к')}` : ''}
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor('brand', {
          header: () => <span>{tr('Бренд')}</span>,
          cell: (info) => <span className="text-sm font-medium text-slate-700 whitespace-nowrap">{info.getValue()}</span>,
        }),
        columnHelper.accessor((row) => (row.inStock ? 1 : 0), {
          id: 'inStock',
          header: () => <span>{tr('Наявність', 'Наличие')}</span>,
          cell: (info) => {
            const p = info.row.original;
            const isQuick = quickEditId === p.id;
            const isBusy = savingQuickId === p.id;
            if (isQuick) {
              return (
                <label className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#0d1f33] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={quickInStock}
                    onChange={(e) => onQuickInStockChange(e.target.checked)}
                    className="w-4 h-4 accent-[#1769aa]"
                  />
                  {tr('В наявності', 'В наличии')}
                </label>
              );
            }
            const rawStatus = String(p.statusLabel || '').toLowerCase();
            const isOut = !p.inStock && (rawStatus.includes('немає') || rawStatus.includes('нет'));
            return (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onToggleStockQuick(p)}
                title={tr('Натисніть, щоб швидко перемкнути наявність', 'Нажмите, чтобы быстро изменить наличие')}
                className={
                  isOut
                    ? 'inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 cursor-pointer hover:brightness-95 disabled:opacity-60 whitespace-nowrap'
                    : badgeVariants({
                        variant: p.inStock ? 'success' : 'warning',
                        className: 'cursor-pointer hover:brightness-95 disabled:opacity-60 whitespace-nowrap',
                      })
                }
              >
                {p.statusLabel || (p.inStock ? tr('В наявності', 'В наличии') : tr('Очікується', 'Ожидается'))}
              </button>
            );
          },
        }),
        columnHelper.accessor((row) => (row.isVisible === false ? 0 : 1), {
          id: 'isVisible',
          header: () => <span>{tr('На сайті', 'На сайте')}</span>,
          cell: (info) => {
            const p = info.row.original;
            const isQuick = quickEditId === p.id;
            const isBusy = savingQuickId === p.id;
            const visible = p.isVisible !== false;
            if (isQuick) {
              return (
                <label className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#0d1f33] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={quickIsVisible}
                    onChange={(e) => onQuickIsVisibleChange(e.target.checked)}
                    className="w-4 h-4 accent-[#169374]"
                  />
                  {tr('Відображати', 'Отображать')}
                </label>
              );
            }
            return (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onToggleVisibleQuick(p)}
                title={
                  visible
                    ? tr('Товар видно на сайті. Натисніть, щоб приховати.', 'Товар виден на сайте. Нажмите, чтобы скрыть.')
                    : tr('Товар приховано з сайту. Натисніть, щоб показати.', 'Товар скрыт с сайта. Нажмите, чтобы показать.')
                }
                className={
                  visible
                    ? 'inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-[#169374] cursor-pointer hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap'
                    : 'inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 cursor-pointer hover:bg-slate-200 disabled:opacity-60 whitespace-nowrap'
                }
              >
                {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {visible ? tr('Відображати', 'Отображать') : tr('Не відображати', 'Не отображать')}
              </button>
            );
          },
        }),
        columnHelper.accessor('price', {
          header: () => <span className="ml-auto">{tr('Ціна USD', 'Цена USD')}</span>,
          cell: (info) => {
            const p = info.row.original;
            const isQuick = quickEditId === p.id;
            if (isQuick) {
              return (
                <div className="inline-flex items-center justify-end gap-1.5">
                  <input
                    type="number"
                    min="0"
                    value={quickPrice}
                    onChange={(e) => onQuickPriceChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSaveQuickEdit(p);
                      if (e.key === 'Escape') onCancelQuickEdit();
                    }}
                    placeholder={tr('Ціна', 'Цена')}
                    className="w-20 h-9 px-2 rounded-lg border border-[#1769aa] text-right font-mono text-sm bg-white"
                  />
                  <input
                    type="number"
                    min="0"
                    value={quickOldPrice}
                    onChange={(e) => onQuickOldPriceChange(e.target.value)}
                    placeholder={tr('Стара', 'Старая')}
                    title={tr('Стара ціна (закреслена)', 'Старая цена (зачёркнута)')}
                    className="w-16 h-9 px-2 rounded-lg border border-slate-300 text-right font-mono text-xs text-slate-500 bg-white"
                  />
                </div>
              );
            }
            return (
              <div className="text-right font-mono tabular-nums whitespace-nowrap">
                <div className="text-sm font-bold text-[#0d1f33]">
                  {p.price > 0 ? `$${p.price.toLocaleString('uk-UA')}` : tr('За запитом', 'По запросу')}
                </div>
                {p.oldPrice > p.price && (
                  <div className="text-xs text-slate-400 line-through font-normal">
                    ${p.oldPrice.toLocaleString('uk-UA')}
                  </div>
                )}
              </div>
            );
          },
        }),
        columnHelper.display({
          id: 'actions',
          header: () => <span className="ml-auto">{tr('Дії', 'Действия')}</span>,
          cell: (info) => {
            const p = info.row.original;
            const isQuick = quickEditId === p.id;
            const isBusy = savingQuickId === p.id;
            if (isQuick) {
              return (
                <div className="inline-flex items-center justify-end gap-1.5 w-full">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onSaveQuickEdit(p)}
                    className="bg-[#169374] hover:bg-[#127a60] text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {tr('Ок', 'Ок')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onCancelQuickEdit}
                    aria-label={tr('Скасувати', 'Отмена')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              );
            }
            return (
              <div className="inline-flex items-center justify-end gap-1 w-full">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onStartQuickEdit(p)}
                >
                  {tr('Швидко', 'Быстро')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenEditModal(p)}
                  className="border-[#1769aa]/30 bg-sky-50/50 hover:bg-sky-50 text-[#1769aa]"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{tr('Фото / Картка', 'Фото / Карточка')}</span>
                  <span className="xl:hidden">{tr('Картка', 'Карточка')}</span>
                </Button>
              </div>
            );
          },
        }),
      ]),
    [
      quickEditId,
      quickTitle,
      quickPrice,
      quickOldPrice,
      quickInStock,
      quickIsVisible,
      savingQuickId,
      onQuickTitleChange,
      onQuickPriceChange,
      onQuickOldPriceChange,
      onQuickInStockChange,
      onQuickIsVisibleChange,
      onStartQuickEdit,
      onCancelQuickEdit,
      onSaveQuickEdit,
      onToggleStockQuick,
      onToggleVisibleQuick,
      onOpenEditModal,
      onBulkUpdateProducts,
      selectedIds,
      bulkUpdating,
      toggleRowSelection,
      togglePageSelection,
    ],
  );

  const table = useTable({
    features: catalogTableFeatures,
    data: products,
    columns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getRowId: (row) => row.id,
  });

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              value={catQuery}
              onChange={(e) => onCatQueryChange(e.target.value)}
              placeholder={tr('Пошук товару, SKU або бренду...', 'Поиск товара, SKU или бренда...')}
              className="pl-9 pr-8"
            />
            {isFetching && (
              <Loader2
                className="w-3.5 h-3.5 text-[#1769aa] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-label={tr('Оновлення списку...', 'Обновление списка...')}
              />
            )}
          </div>
          <Select
            value={catFilter}
            onChange={(e) => onCatFilterChange(e.target.value as 'all' | ProductCategory)}
            aria-label={tr('Категорія обладнання', 'Категория оборудования')}
          >
            <option value="all">{tr('Усі категорії', 'Все категории')}</option>
            <option value="kits">{tr('Готові рішення')}</option>
            <option value="inverters">{tr('Інвертори')}</option>
            <option value="batteries">{tr('Акумулятори')}</option>
            <option value="panels">{tr('Сонячні панелі')}</option>
            <option value="parts">{tr('Комплектуючі')}</option>
          </Select>
          <Select
            value={stockFilter}
            onChange={(e) => onStockFilterChange(e.target.value as CatalogStockFilter)}
            aria-label={tr('Статус наявності', 'Статус наличия')}
          >
            <option value="all">{tr('Будь-яка наявність', 'Любое наличие')}</option>
            <option value="in_stock">{tr('В наявності', 'В наличии')}</option>
            <option value="on_order">{tr('Очікується / Немає', 'Ожидается / Нет')}</option>
          </Select>
          <Select
            value={visibilityFilter}
            onChange={(e) => onVisibilityFilterChange(e.target.value as CatalogVisibilityFilter)}
            aria-label={tr('Відображення на сайті', 'Отображение на сайте')}
          >
            <option value="all">{tr('Усі (видимі й приховані)', 'Все (видимые и скрытые)')}</option>
            <option value="visible">{tr('Відображати', 'Отображать')}</option>
            <option value="hidden">{tr('Не відображати', 'Не отображать')}</option>
          </Select>
          {onResetFilters && (catQuery.trim() !== '' || catFilter !== 'all' || stockFilter !== 'all' || visibilityFilter !== 'all') && (
            <Button type="button" size="sm" variant="ghost" onClick={onResetFilters} className="text-slate-600">
              <RotateCcw className="w-3.5 h-3.5" />
              {tr('Скинути', 'Сбросить')}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="text-xs sm:text-sm font-semibold text-slate-500 tabular-nums flex items-center gap-1.5 mr-1">
            <span>
              {tr('Позицій:', 'Позиций:')}{' '}
              <strong className="text-[#0d1f33]">
                {products.length}
                {typeof totalCatalogCount === 'number' && totalCatalogCount > products.length ? ` / ${totalCatalogCount}` : ''}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {tr('В наявності:', 'В наличии:')} <strong className="text-[#169374]">{inStockCount}</strong>
            </span>
            {computedHiddenCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {tr('Приховані:', 'Скрыты:')} <strong className="text-slate-700">{computedHiddenCount}</strong>
                </span>
              </>
            )}
          </div>
          {onOpenAudit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onOpenAudit}
              className={
                auditIssuesCount > 0
                  ? 'border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70'
                  : 'border-emerald-200 bg-emerald-50/50 text-[#169374] hover:bg-emerald-100/60'
              }
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {tr('Перевірка каталогу', 'Проверка каталога')}
              {auditIssuesCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[11px] font-bold tabular-nums">
                  {auditIssuesCount}
                </span>
              )}
            </Button>
          )}
          {onExportExcel && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={exportingExcel}
              onClick={onExportExcel}
              className="border-[#1D5453]/30 text-[#1D5453] hover:bg-[#1D5453]/5"
            >
              {exportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              {tr('Експорт Excel', 'Экспорт Excel')}
            </Button>
          )}
          {onImportExcelFile && (
            <label
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[#1769aa]/30 bg-sky-50/70 hover:bg-sky-100/70 text-xs sm:text-sm font-semibold text-[#1769aa] transition-colors cursor-pointer whitespace-nowrap ${
                importingExcel ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              {importingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {importingExcel ? tr('Перевірка...', 'Проверка...') : tr('Імпорт Excel', 'Импорт Excel')}
              <input
                type="file"
                accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                className="hidden"
                disabled={importingExcel}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportExcelFile(file);
                  e.target.value = '';
                }}
              />
            </label>
          )}
          <Button type="button" size="sm" onClick={onOpenCreateModal}>
            <Plus className="w-4 h-4" />
            {tr('Додати товар', 'Добавить товар')}
          </Button>
        </div>
      </Card>

      {isError && (
        <div className="px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {tr('Не вдалося оновити каталог із сервера. Показано локально кешовані позиції.', 'Не удалось обновить каталог с сервера. Показаны локально кэшированные позиции.')}
          </span>
          {onRetry && (
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>
              {tr('Повторити', 'Повторить')}
            </Button>
          )}
        </div>
      )}

      {onBulkUpdateProducts && selectedIds.size > 0 && (
        <Card className="p-3.5 sm:p-4 border-sky-200 bg-sky-50/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#1769aa] px-2.5 py-1 text-xs sm:text-sm font-bold text-white tabular-nums">
              {tr('Обрано:', 'Выбрано:')} {selectedIds.size}
            </span>
            {products.length > selectedIds.size && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkUpdating}
                onClick={() => setSelectedIds(new Set(products.map((p) => p.id)))}
                className="bg-white border-sky-200 text-[#1769aa] hover:bg-sky-100/70"
              >
                {tr(`Обрати всі відфільтровані (${products.length})`, `Выбрать все отфильтрованные (${products.length})`)}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={bulkUpdating}
              onClick={() => setSelectedIds(new Set())}
              className="text-slate-600 hover:text-[#0d1f33]"
            >
              <X className="w-3.5 h-3.5" />
              {tr('Скинути вибір', 'Снять выбор')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Select
                value={bulkStatusValue}
                disabled={bulkUpdating}
                onChange={(e) => setBulkStatusValue(e.target.value)}
                aria-label={tr('Статус для обраних товарів', 'Статус для выбранных товаров')}
                className="h-9 bg-white text-xs sm:text-sm"
              >
                {BULK_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {tr(opt.labelUk, opt.labelRu)}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                size="sm"
                disabled={bulkUpdating}
                onClick={() => {
                  const chosen = BULK_STATUS_OPTIONS.find((opt) => opt.value === bulkStatusValue);
                  if (!chosen) return;
                  void handleBulkApply({
                    inStock: chosen.inStock,
                    statusLabel: chosen.statusLabel,
                  });
                }}
                className="bg-[#1769aa] hover:bg-[#12558a] text-white"
              >
                {bulkUpdating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {tr('Застосувати статус', 'Применить статус')}
              </Button>
            </div>

            <div className="h-6 w-px bg-sky-200 hidden sm:block" aria-hidden="true" />

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={bulkUpdating}
              onClick={() => void handleBulkApply({ isVisible: true })}
              className="bg-white border-emerald-200 text-[#169374] hover:bg-emerald-50"
            >
              <Eye className="w-3.5 h-3.5" />
              {tr('Відображати', 'Отображать')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={bulkUpdating}
              onClick={() => void handleBulkApply({ isVisible: false })}
              className="bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              <EyeOff className="w-3.5 h-3.5" />
              {tr('Приховати', 'Скрыть')}
            </Button>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  return (
                    <TableHead
                      key={header.id}
                      className={
                        header.column.id === 'brand'
                          ? 'hidden 2xl:table-cell'
                          : header.column.id === 'select'
                            ? 'w-10 pr-0'
                            : undefined
                      }
                    >
                      {canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1.5 font-bold hover:text-[#1769aa] cursor-pointer w-full"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <SortDirectionIcon sorted={header.column.getIsSorted()} />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={onBulkUpdateProducts ? 8 : 7} className="py-10 text-center text-sm text-slate-500">
                  {tr('За вашим запитом товарів не знайдено', 'По вашему запросу товаров не найдено')}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => {
                const isSelected = selectedIds.has(row.original.id);
                const isHidden = row.original.isVisible === false;
                return (
                  <TableRow
                    key={row.id}
                    className={
                      isSelected
                        ? 'bg-sky-50/70'
                        : isHidden
                          ? 'bg-slate-50/70 opacity-75'
                          : undefined
                    }
                  >
                    {row.getAllCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={
                          cell.column.id === 'brand'
                            ? 'hidden 2xl:table-cell'
                            : cell.column.id === 'select'
                              ? 'w-10 pr-0'
                              : undefined
                        }
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        <TablePagination
          pageIndex={pagination.pageIndex}
          pageSize={pagination.pageSize}
          pageCount={table.getPageCount()}
          totalRows={table.getRowCount()}
          canPreviousPage={table.getCanPreviousPage()}
          canNextPage={table.getCanNextPage()}
          onPreviousPage={() => table.previousPage()}
          onNextPage={() => table.nextPage()}
          onPageIndexChange={(idx) => table.setPageIndex(idx)}
          onPageSizeChange={(size) => table.setPageSize(size)}
          pageSizeOptions={[15, 25, 50, 100]}
        />
      </Card>
    </div>
  );
}
