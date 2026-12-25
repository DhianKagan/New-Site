import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  Link2,
  Lock,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { DbColumnMeta } from '../../../types.ts';
import { tr } from '../../../lib/i18n.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Input } from '../../ui/input.tsx';
import { JsonTreeViewer } from './JsonTreeViewer.tsx';
import {
  formatCellPreview,
  isJsonLikeColumn,
  isLongTextColumn,
  parseJsonSafe,
  type StagedRowChange,
} from './sqlUtils.ts';

interface RecordInspectorProps {
  open: boolean;
  onClose: () => void;
  tableName: string;
  columns: DbColumnMeta[];
  row: Record<string, unknown> | null;
  primaryKey: string[];
  writable: boolean;
  stagedChange?: StagedRowChange;
  onStageField?: (colName: string, nextVal: string | null) => void;
  onRevertField?: (colName: string) => void;
  onDeleteRow?: (row: Record<string, unknown>) => void;
}

export function RecordInspector({
  open,
  onClose,
  tableName,
  columns,
  row,
  primaryKey,
  writable,
  stagedChange,
  onStageField,
  onRevertField,
  onDeleteRow,
}: RecordInspectorProps) {
  const [fieldFilter, setFieldFilter] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [jsonEditModes, setJsonEditModes] = useState<Record<string, 'tree' | 'raw'>>({});
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});

  const filteredColumns = useMemo(() => {
    const q = fieldFilter.trim().toLowerCase();
    if (!q) return columns;
    return columns.filter((col) => {
      const val = stagedChange && col.name in stagedChange.updates ? stagedChange.updates[col.name] : row?.[col.name];
      return col.name.toLowerCase().includes(q) || formatCellPreview(val).toLowerCase().includes(q);
    });
  }, [columns, fieldFilter, row, stagedChange]);

  if (!open || !row) return null;

  const stagedCount = stagedChange ? Object.keys(stagedChange.updates).length : 0;
  const pkSummary =
    primaryKey.length > 0 ? primaryKey.map((k) => `${k}: ${formatCellPreview(row[k])}`).join(' · ') : '';

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(id);
      window.setTimeout(() => setCopiedField((c) => (c === id ? null : c)), 1400);
    } catch {
      // ignore
    }
  }

  function handleCopyRowJson() {
    const merged = stagedChange ? { ...row, ...stagedChange.updates } : row;
    void copyText('__row_json__', JSON.stringify(merged, null, 2));
  }

  function handleRawJsonChange(col: DbColumnMeta, nextStr: string) {
    onStageField?.(col.name, nextStr);
    if (!nextStr.trim()) {
      setJsonErrors((prev) => ({ ...prev, [col.name]: '' }));
      return;
    }
    try {
      JSON.parse(nextStr);
      setJsonErrors((prev) => ({ ...prev, [col.name]: '' }));
    } catch {
      setJsonErrors((prev) => ({
        ...prev,
        [col.name]: tr('Некоректний синтаксис JSON', 'Некорректный синтаксис JSON'),
      }));
    }
  }

  function formatJsonField(col: DbColumnMeta, currentStr: string) {
    try {
      const parsed = JSON.parse(currentStr);
      onStageField?.(col.name, JSON.stringify(parsed, null, 2));
      setJsonErrors((prev) => ({ ...prev, [col.name]: '' }));
    } catch {
      setJsonErrors((prev) => ({
        ...prev,
        [col.name]: tr('Не вдалося відформатувати: некоректний JSON', 'Не удалось отформатировать: некорректный JSON'),
      }));
    }
  }

  return (
    <aside
      aria-label={tr('Інспектор запису', 'Инспектор записи')}
      className="w-full xl:w-[400px] xl:shrink-0 rounded-xl border border-slate-200 bg-white flex flex-col max-h-[680px] shadow-xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50/90 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-extrabold text-[#0d1f33] truncate">{tableName}</span>
            {writable && onStageField ? (
              <Badge variant="success" className="text-[10px] px-1.5 py-0">
                {tr('Редагування', 'Редактирование')}
              </Badge>
            ) : (
              <Badge variant="default" className="text-[10px] px-1.5 py-0 inline-flex items-center gap-1">
                <Lock className="w-2.5 h-2.5" />
                Read-only
              </Badge>
            )}
            {stagedCount > 0 && (
              <Badge variant="warning" className="text-[10px] px-1.5 py-0">
                {tr(`Змінено: ${stagedCount}`, `Изменено: ${stagedCount}`)}
              </Badge>
            )}
          </div>
          {pkSummary && <p className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">{pkSummary}</p>}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopyRowJson}
            title={tr('Копіювати рядок як JSON', 'Копировать строку как JSON')}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[#0d1f33] hover:bg-slate-200/70 cursor-pointer"
          >
            {copiedField === '__row_json__' ? (
              <Check className="w-3.5 h-3.5 text-[#169374]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          {onDeleteRow && writable && primaryKey.length > 0 && (
            <button
              type="button"
              onClick={() => onDeleteRow(row)}
              title={tr('Видалити запис', 'Удалить запись')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title={tr('Закрити інспектор', 'Закрыть инспектор')}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[#0d1f33] hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Field search */}
      {columns.length > 6 && (
        <div className="px-3 py-2 border-b border-slate-100 bg-white">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={fieldFilter}
              onChange={(e) => setFieldFilter(e.target.value)}
              placeholder={tr('Фільтр полів або значень...', 'Фильтр полей или значений...')}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      )}

      {/* Fields */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1">
        {filteredColumns.map((col) => {
          const hasStaged = Boolean(stagedChange && col.name in stagedChange.updates);
          const originalVal = hasStaged ? stagedChange!.originals[col.name] : row[col.name];
          const currentVal = hasStaged ? stagedChange!.updates[col.name] : row[col.name];
          const isNull = currentVal === null || currentVal === undefined;
          const stringVal = isNull
            ? ''
            : typeof currentVal === 'object'
              ? JSON.stringify(currentVal, null, 2)
              : String(currentVal);

          const parsedJson = parseJsonSafe(currentVal);
          const isJsonField = isJsonLikeColumn(col) || parsedJson.ok;
          const jsonView = jsonEditModes[col.name] ?? (parsedJson.ok ? 'tree' : 'raw');
          const canEdit = writable && primaryKey.length > 0 && !col.isPrimaryKey && Boolean(onStageField);
          const isLong = isLongTextColumn(col) || stringVal.length > 80 || stringVal.includes('\n');

          return (
            <div
              key={col.name}
              className={`rounded-lg p-2.5 transition-colors ${
                hasStaged ? 'bg-amber-50/80 border border-amber-300' : 'border border-transparent hover:bg-slate-50/70'
              }`}
            >
              {/* Field label row */}
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  {col.isPrimaryKey && <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />}
                  {col.foreignKey && <Link2 className="w-3 h-3 text-[#1769aa] shrink-0" />}
                  <span className="font-mono text-xs font-bold text-[#0d1f33] truncate">{col.name}</span>
                  <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                    {col.udtName}
                  </span>
                  {hasStaged && <span className="w-2 h-2 rounded-full bg-amber-500" title={tr('Змінено', 'Изменено')} />}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isJsonField && parsedJson.ok && (
                    <button
                      type="button"
                      onClick={() =>
                        setJsonEditModes((prev) => ({
                          ...prev,
                          [col.name]: jsonView === 'tree' ? 'raw' : 'tree',
                        }))
                      }
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:text-[#1769aa] cursor-pointer"
                    >
                      <Code2 className="w-3 h-3" />
                      {jsonView === 'tree' ? 'Raw' : 'Tree'}
                    </button>
                  )}
                  {canEdit && isJsonField && jsonView === 'raw' && !isNull && (
                    <button
                      type="button"
                      onClick={() => formatJsonField(col, stringVal)}
                      title={tr('Форматувати JSON', 'Форматировать JSON')}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:text-[#169374] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                    </button>
                  )}
                  {canEdit && col.nullable && (
                    <label className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 cursor-pointer select-none px-1">
                      <input
                        type="checkbox"
                        checked={isNull}
                        onChange={(e) => onStageField?.(col.name, e.target.checked ? null : '')}
                        className="rounded border-slate-300 text-slate-700"
                      />
                      NULL
                    </label>
                  )}
                  {hasStaged && onRevertField && (
                    <button
                      type="button"
                      onClick={() => onRevertField(col.name)}
                      title={tr(`Скасувати (було: ${formatCellPreview(originalVal)})`, `Отменить (было: ${formatCellPreview(originalVal)})`)}
                      className="p-1 rounded bg-amber-200/80 text-amber-900 hover:bg-amber-300 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void copyText(col.name, stringVal)}
                    title={tr('Копіювати поле', 'Копировать поле')}
                    className="p-1 rounded text-slate-400 hover:text-[#0d1f33] hover:bg-slate-200/60 cursor-pointer"
                  >
                    {copiedField === col.name ? (
                      <Check className="w-3 h-3 text-[#169374]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>

              {/* Field value / editor */}
              {isJsonField && parsedJson.ok && jsonView === 'tree' ? (
                <JsonTreeViewer data={parsedJson.data} initialExpandDepth={2} className="max-h-60" />
              ) : isNull && !canEdit ? (
                <div className="font-mono text-xs italic text-slate-400 bg-slate-100/70 rounded px-2 py-1.5">NULL</div>
              ) : !canEdit ? (
                <div
                  className={`font-mono text-xs text-[#0d1f33] bg-slate-50 border border-slate-200/80 rounded px-2 py-1.5 whitespace-pre-wrap break-words ${
                    isLong ? 'max-h-48 overflow-y-auto' : ''
                  }`}
                >
                  {stringVal}
                </div>
              ) : isJsonField ? (
                <div className="space-y-1">
                  <textarea
                    rows={5}
                    value={isNull ? '' : stringVal}
                    disabled={isNull}
                    placeholder={isNull ? 'NULL' : '{}'}
                    onChange={(e) => handleRawJsonChange(col, e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-[#0d1f33] focus:outline-none focus:ring-2 focus:ring-[#1769aa]/30 focus:border-[#1769aa] disabled:bg-slate-100 disabled:italic"
                  />
                  {jsonErrors[col.name] && (
                    <p className="text-[11px] font-medium text-rose-600">{jsonErrors[col.name]}</p>
                  )}
                </div>
              ) : isLong ? (
                <textarea
                  rows={col.name === 'description' || col.name === 'description_ru' ? 6 : 4}
                  value={isNull ? '' : stringVal}
                  disabled={isNull}
                  placeholder={isNull ? 'NULL' : ''}
                  onChange={(e) => onStageField?.(col.name, e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#0d1f33] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1769aa]/30 focus:border-[#1769aa] disabled:bg-slate-100 disabled:italic"
                />
              ) : (
                <Input
                  value={isNull ? '' : stringVal}
                  disabled={isNull}
                  placeholder={isNull ? 'NULL' : ''}
                  onChange={(e) => onStageField?.(col.name, e.target.value)}
                  className="h-8 font-mono text-xs bg-white"
                />
              )}

              {hasStaged && (
                <p className="mt-1 text-[10px] font-mono text-amber-800 truncate" title={formatCellPreview(originalVal)}>
                  {tr('Було:', 'Было:')} {formatCellPreview(originalVal)}
                </p>
              )}
              {col.foreignKey && (
                <p className="mt-1 text-[10px] font-mono text-slate-400">
                  FK → {col.foreignKey.table}.{col.foreignKey.column}
                </p>
              )}
            </div>
          );
        })}

        {filteredColumns.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">
            {tr('Поля не знайдено', 'Поля не найдены')}
          </div>
        )}
      </div>

      {/* Footer note */}
      <div className="px-3.5 py-2 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500">
        <span>{tr(`Полів: ${columns.length}`, `Полей: ${columns.length}`)}</span>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-7 px-2 text-xs">
          {tr('Сховати', 'Скрыть')}
        </Button>
      </div>
    </aside>
  );
}
