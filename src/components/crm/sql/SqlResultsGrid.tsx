import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  KeyRound,
  Link2,
  PanelRightOpen,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { DbColumnMeta } from '../../../types.ts';
import { tr } from '../../../lib/i18n.ts';
import { Badge } from '../../ui/badge.tsx';
import { JsonTreeViewer } from './JsonTreeViewer.tsx';
import {
  buildPkKey,
  formatCellPreview,
  isJsonLikeColumn,
  parseJsonSafe,
  type StagedRowChange,
} from './sqlUtils.ts';

export type GridViewMode = 'table' | 'cards' | 'json';
export type GridDensity = 'compact' | 'normal';

interface SqlResultsGridProps {
  columns: DbColumnMeta[];
  rows: Array<Record<string, unknown>>;
  primaryKey: string[];
  writable: boolean;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  onToggleSort?: (colName: string) => void;
  selectedRowKeys?: Set<string>;
  onToggleRowKey?: (key: string) => void;
  onToggleAllKeys?: (allKeys: string[]) => void;
  activeRowKey: string | null;
  onSelectActiveRow: (rowKey: string, row: Record<string, unknown>) => void;
  stagedChanges?: Record<string, StagedRowChange>;
  onStageEdit?: (row: Record<string, unknown>, colName: string, nextVal: string | null) => void;
  onRevertCell?: (rowKey: string, colName: string) => void;
  onDeleteRow?: (row: Record<string, unknown>) => void;
  viewMode: GridViewMode;
  density: GridDensity;
  hiddenColumns: Set<string>;
  quickFilter: string;
  loading?: boolean;
  emptyText?: string;
}

const DEFAULT_COL_WIDTH = 175;
const MIN_COL_WIDTH = 92;
const MAX_COL_WIDTH = 680;

function getDefaultWidth(col: DbColumnMeta): number {
  if (col.isPrimaryKey && (col.name === 'id' || col.name === 'pk')) return 96;
  if (col.name === 'id') return 96;
  if (col.name === 'price' || col.name === 'old_price' || col.name === 'in_stock' || col.name === 'sort') return 110;
  if (col.name === 'title' || col.name === 'title_ru' || col.name === 'name') return 250;
  if (col.name === 'description' || col.name === 'description_ru') return 280;
  if (isJsonLikeColumn(col)) return 230;
  return DEFAULT_COL_WIDTH;
}

export function SqlResultsGrid({
  columns,
  rows,
  primaryKey,
  writable,
  sortBy,
  sortDir,
  onToggleSort,
  selectedRowKeys,
  onToggleRowKey,
  onToggleAllKeys,
  activeRowKey,
  onSelectActiveRow,
  stagedChanges = {},
  onStageEdit,
  onRevertCell,
  onDeleteRow,
  viewMode,
  density,
  hiddenColumns,
  quickFilter,
  loading = false,
  emptyText,
}: SqlResultsGridProps) {
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{
    rowKey: string;
    row: Record<string, unknown>;
    colName: string;
    value: string;
    isNull: boolean;
  } | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const resizeStateRef = useRef<{ colName: string; startX: number; startW: number } | null>(null);

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumns.has(col.name)),
    [columns, hiddenColumns],
  );

  const getRowKey = (row: Record<string, unknown>, idx: number): string => {
    if (primaryKey.length > 0) return buildPkKey(row, primaryKey);
    return `__row_${idx}`;
  };

  const indexedRows = useMemo(() => {
    const q = quickFilter.trim().toLowerCase();
    return rows
      .map((row, idx) => ({ row, idx, rowKey: getRowKey(row, idx) }))
      .filter(({ row }) => {
        if (!q) return true;
        return columns.some((col) => formatCellPreview(row[col.name]).toLowerCase().includes(q));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, primaryKey, quickFilter]);

  useEffect(() => {
    if (editingCell) {
      window.setTimeout(() => editInputRef.current?.focus(), 0);
    }
  }, [editingCell]);

  useEffect(() => {
    function handleMove(e: MouseEvent) {
      const state = resizeStateRef.current;
      if (!state) return;
      const next = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, state.startW + (e.clientX - state.startX)));
      setColWidths((prev) => ({ ...prev, [state.colName]: next }));
    }
    function handleUp() {
      resizeStateRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, []);

  function startResize(col: DbColumnMeta, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    resizeStateRef.current = {
      colName: col.name,
      startX: e.clientX,
      startW: colWidths[col.name] ?? getDefaultWidth(col),
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  function resetColWidth(col: DbColumnMeta, e: React.MouseEvent) {
    e.stopPropagation();
    setColWidths((prev) => {
      const next = { ...prev };
      delete next[col.name];
      return next;
    });
  }

  async function copyCellValue(cellId: string, val: unknown, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      const text = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
      await navigator.clipboard.writeText(text);
      setCopiedCellKey(cellId);
      window.setTimeout(() => setCopiedCellKey((curr) => (curr === cellId ? null : curr)), 1300);
    } catch {
      // Clipboard unavailable
    }
  }

  function beginInlineEdit(rowKey: string, row: Record<string, unknown>, col: DbColumnMeta) {
    if (!writable || primaryKey.length === 0 || col.isPrimaryKey || !onStageEdit) return;
    const stagedVal = stagedChanges[rowKey]?.updates[col.name];
    const hasStaged = stagedChanges[rowKey]?.updates !== undefined && col.name in stagedChanges[rowKey].updates;
    const current = hasStaged ? stagedVal : row[col.name];
    setEditingCell({
      rowKey,
      row,
      colName: col.name,
      value:
        current === null || current === undefined
          ? ''
          : typeof current === 'object'
            ? JSON.stringify(current)
            : String(current),
      isNull: current === null || current === undefined,
    });
  }

  function commitInlineEdit() {
    if (!editingCell || !onStageEdit) return;
    onStageEdit(editingCell.row, editingCell.colName, editingCell.isNull ? null : editingCell.value);
    setEditingCell(null);
  }

  const showSelection = Boolean(selectedRowKeys && onToggleRowKey && onToggleAllKeys && primaryKey.length > 0);
  const allFilteredKeys = indexedRows.map((item) => item.rowKey);
  const allSelected =
    showSelection && allFilteredKeys.length > 0 && allFilteredKeys.every((k) => selectedRowKeys?.has(k));

  const cellPad = density === 'compact' ? 'px-2.5 py-1.5 text-[12px]' : 'px-3 py-2.5 text-[13px]';
  const headerPad = density === 'compact' ? 'px-2.5 py-2' : 'px-3 py-2.5';

  if (loading && rows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm font-medium text-slate-500">
        {tr('Завантаження даних...', 'Загрузка данных...')}
      </div>
    );
  }

  if (indexedRows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm font-medium text-slate-500">
        {quickFilter.trim()
          ? tr('Серед завантажених рядків нічого не знайдено за фільтром', 'Среди загруженных строк ничего не найдено по фильтру')
          : emptyText || tr('Записів не знайдено', 'Записи не найдены')}
      </div>
    );
  }

  if (viewMode === 'json') {
    const projectedRows = indexedRows.map(({ row, rowKey }) => {
      const staged = stagedChanges[rowKey];
      if (!staged) return row;
      return { ...row, ...staged.updates };
    });
    return (
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500 font-semibold">
          <span>{tr(`JSON-перегляд (${projectedRows.length} рядків)`, `JSON-просмотр (${projectedRows.length} строк)`)}</span>
          <span className="font-mono text-[11px]">{visibleColumns.length} cols</span>
        </div>
        <div className="p-2 max-h-[620px] overflow-auto">
          <JsonTreeViewer data={projectedRows} initialExpandDepth={1} className="border-0 bg-transparent p-2" />
        </div>
      </div>
    );
  }

  if (viewMode === 'cards') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
        {indexedRows.map(({ row, rowKey }) => {
          const staged = stagedChanges[rowKey];
          const isStagedRow = Boolean(staged && Object.keys(staged.updates).length > 0);
          const isActive = activeRowKey === rowKey;
          const pkSummary =
            primaryKey.length > 0 ? primaryKey.map((k) => `${k}=${formatCellPreview(row[k])}`).join(', ') : `#${rowKey.replace('__row_', '')}`;
          const previewCols = visibleColumns.filter((c) => !primaryKey.includes(c.name)).slice(0, 7);

          return (
            <div
              key={rowKey}
              onClick={() => onSelectActiveRow(rowKey, row)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectActiveRow(rowKey, row);
                }
              }}
              className={`rounded-xl border bg-white p-3.5 text-left transition-all cursor-pointer ${
                isActive
                  ? 'border-[#1769aa] ring-2 ring-[#1769aa]/20 shadow-sm'
                  : isStagedRow
                    ? 'border-amber-400 bg-amber-50/40 hover:border-amber-500'
                    : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="font-mono text-xs font-bold text-[#0d1f33] truncate">{pkSummary}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isStagedRow && (
                    <Badge variant="warning" className="text-[10px] px-1.5 py-0">
                      {tr('Змінено', 'Изменено')}
                    </Badge>
                  )}
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1769aa]">
                    <PanelRightOpen className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
              <dl className="space-y-1.5">
                {previewCols.map((col) => {
                  const hasStaged = Boolean(staged && col.name in staged.updates);
                  const displayVal = hasStaged ? staged!.updates[col.name] : row[col.name];
                  const isNull = displayVal === null || displayVal === undefined;
                  return (
                    <div key={col.name} className={`grid grid-cols-[110px_1fr] gap-2 text-xs rounded px-1 -mx-1 ${hasStaged ? 'bg-amber-100/70' : ''}`}>
                      <dt className="font-mono text-[11px] text-slate-500 truncate">{col.name}</dt>
                      <dd className={`truncate font-mono ${isNull ? 'italic text-slate-400' : 'text-[#0d1f33]'}`}>
                        {formatCellPreview(displayVal)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
      <div className="overflow-auto max-h-[640px] relative">
        <table className="w-max min-w-full border-collapse text-left">
          <thead className="sticky top-0 z-20 bg-slate-100/95 backdrop-blur-xs border-b border-slate-200">
            <tr>
              <th className={`sticky left-0 z-30 bg-slate-100 border-r border-slate-200 ${headerPad} w-[88px]`}>
                <div className="flex items-center gap-2">
                  {showSelection && (
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() => onToggleAllKeys?.(allFilteredKeys)}
                      className="rounded border-slate-300 text-[#1769aa] focus:ring-[#1769aa]"
                      aria-label={tr('Вибрати всі рядки', 'Выбрать все строки')}
                    />
                  )}
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {tr('Дії', 'Действия')}
                  </span>
                </div>
              </th>
              {visibleColumns.map((col) => {
                const width = colWidths[col.name] ?? getDefaultWidth(col);
                const isSorted = sortBy === col.name;
                return (
                  <th
                    key={col.name}
                    style={{ width: `${width}px`, minWidth: `${MIN_COL_WIDTH}px`, maxWidth: `${width}px` }}
                    className={`relative group border-r border-slate-200/80 font-mono text-[11px] font-bold text-[#0d1f33] select-none ${headerPad}`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleSort?.(col.name)}
                      disabled={!onToggleSort}
                      className={`w-full flex items-center gap-1.5 text-left ${onToggleSort ? 'cursor-pointer hover:text-[#1769aa]' : 'cursor-default'}`}
                    >
                      {col.isPrimaryKey && <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />}
                      {col.foreignKey && <Link2 className="w-3 h-3 text-[#1769aa] shrink-0" />}
                      <span className="truncate">{col.name}</span>
                      <span className="text-[10px] font-normal text-slate-400 shrink-0 hidden sm:inline">
                        {col.udtName}
                      </span>
                      {isSorted &&
                        (sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-[#1769aa] shrink-0 ml-auto" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-[#1769aa] shrink-0 ml-auto" />
                        ))}
                    </button>
                    {/* Column drag resize handle */}
                    <div
                      onMouseDown={(e) => startResize(col, e)}
                      onDoubleClick={(e) => resetColWidth(col, e)}
                      title={tr('Перетягніть для зміни ширини (подвійний клік — скидання)', 'Перетащите для изменения ширины (двойной клик — сброс)')}
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-[#1769aa]/60 transition-colors"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {indexedRows.map(({ row, rowKey }) => {
              const staged = stagedChanges[rowKey];
              const isStagedRow = Boolean(staged && Object.keys(staged.updates).length > 0);
              const isActive = activeRowKey === rowKey;
              const isSelected = Boolean(selectedRowKeys?.has(rowKey));

              const rowBg = isActive
                ? 'bg-sky-50/75'
                : isStagedRow
                  ? 'bg-amber-50/35'
                  : isSelected
                    ? 'bg-blue-50/50'
                    : 'bg-white hover:bg-slate-50/80';

              return (
                <tr key={rowKey} className={`transition-colors ${rowBg}`}>
                  <td className={`sticky left-0 z-10 border-r border-slate-200 ${cellPad} ${rowBg}`}>
                    <div className="flex items-center gap-1.5">
                      {showSelection && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleRowKey?.(rowKey)}
                          className="rounded border-slate-300 text-[#1769aa] focus:ring-[#1769aa]"
                          aria-label={tr('Вибрати рядок', 'Выбрать строку')}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectActiveRow(rowKey, row)}
                        title={tr('Відкрити інспектор запису', 'Открыть инспектор записи')}
                        className={`p-1 rounded hover:bg-sky-100 cursor-pointer transition-colors ${
                          isActive ? 'text-[#1769aa] bg-sky-100' : 'text-slate-500 hover:text-[#1769aa]'
                        }`}
                      >
                        <PanelRightOpen className="w-3.5 h-3.5" />
                      </button>
                      {onDeleteRow && writable && primaryKey.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteRow(row);
                          }}
                          title={tr('Видалити рядок', 'Удалить строку')}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>

                  {visibleColumns.map((col) => {
                    const width = colWidths[col.name] ?? getDefaultWidth(col);
                    const hasStaged = Boolean(staged && col.name in staged.updates);
                    const originalVal = hasStaged ? staged!.originals[col.name] : row[col.name];
                    const effectiveVal = hasStaged ? staged!.updates[col.name] : row[col.name];
                    const isNull = effectiveVal === null || effectiveVal === undefined;
                    const preview = formatCellPreview(effectiveVal);
                    const isEditing = editingCell?.rowKey === rowKey && editingCell?.colName === col.name;
                    const cellId = `${rowKey}::${col.name}`;
                    const isCopied = copiedCellKey === cellId;
                    const canInlineEdit = writable && primaryKey.length > 0 && !col.isPrimaryKey && Boolean(onStageEdit);
                    const isJsonValue = !isNull && (isJsonLikeColumn(col) || parseJsonSafe(effectiveVal).ok);

                    return (
                      <td
                        key={col.name}
                        style={{ width: `${width}px`, minWidth: `${MIN_COL_WIDTH}px`, maxWidth: `${width}px` }}
                        onClick={() => onSelectActiveRow(rowKey, row)}
                        onDoubleClick={() => beginInlineEdit(rowKey, row, col)}
                        title={
                          hasStaged
                            ? `${formatCellPreview(originalVal)}  →  ${preview}`
                            : canInlineEdit
                              ? tr('Подвійний клік — редагувати', 'Двойной клик — редактировать')
                              : preview
                        }
                        className={`relative group border-r border-slate-100 font-mono align-middle ${cellPad} ${
                          hasStaged ? 'bg-amber-100/75 shadow-[inset_3px_0_0_#d97706]' : ''
                        } ${canInlineEdit ? 'cursor-text' : 'cursor-pointer'}`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              ref={editInputRef}
                              type="text"
                              value={editingCell.isNull ? '' : editingCell.value}
                              disabled={editingCell.isNull}
                              placeholder={editingCell.isNull ? 'NULL' : ''}
                              onChange={(e) =>
                                setEditingCell((prev) =>
                                  prev ? { ...prev, value: e.target.value, isNull: false } : prev,
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingCell(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-[#1769aa] bg-white px-1.5 py-0.5 text-xs font-mono text-[#0d1f33] focus:outline-none focus:ring-2 focus:ring-[#1769aa]/30 disabled:bg-slate-100 disabled:italic"
                            />
                            {col.nullable && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCell((prev) => (prev ? { ...prev, isNull: !prev.isNull } : prev))
                                }
                                title="NULL"
                                className={`px-1 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                                  editingCell.isNull
                                    ? 'bg-slate-700 text-white border-slate-700'
                                    : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-100'
                                }`}
                              >
                                N
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={commitInlineEdit}
                              title={tr('Застосувати до чернетки', 'Сохранить в черновик')}
                              className="p-0.5 rounded bg-[#169374] text-white hover:bg-[#127a60] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCell(null)}
                              title={tr('Скасувати', 'Отмена')}
                              className="p-0.5 rounded bg-slate-200 text-slate-600 hover:bg-slate-300 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className={`truncate flex-1 ${
                                isNull
                                  ? 'italic text-slate-400'
                                  : isJsonValue
                                    ? 'text-[#0f766e]'
                                    : typeof effectiveVal === 'number'
                                      ? 'text-sky-800 font-semibold'
                                      : 'text-[#0d1f33]'
                              }`}
                            >
                              {isJsonValue && !isNull && (
                                <span className="inline-block mr-1 px-1 rounded bg-teal-50 text-[9px] font-sans font-bold text-teal-700 border border-teal-200 align-middle">
                                  JSON
                                </span>
                              )}
                              {preview}
                            </span>

                            <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 shrink-0 transition-opacity">
                              {hasStaged && onRevertCell && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRevertCell(rowKey, col.name);
                                  }}
                                  title={tr(`Скасувати зміну (було: ${formatCellPreview(originalVal)})`, `Отменить изменение (было: ${formatCellPreview(originalVal)})`)}
                                  className="p-0.5 rounded bg-amber-200/80 text-amber-900 hover:bg-amber-300 cursor-pointer"
                                >
                                  <Undo2 className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => void copyCellValue(cellId, effectiveVal, e)}
                                title={tr('Копіювати значення', 'Копировать значение')}
                                className="p-0.5 rounded bg-white/90 border border-slate-200 text-slate-500 hover:text-[#0d1f33] cursor-pointer"
                              >
                                {isCopied ? <Check className="w-3 h-3 text-[#169374]" /> : <Copy className="w-3 h-3" />}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
