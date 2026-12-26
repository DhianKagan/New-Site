import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Maximize2, X } from 'lucide-react';
import { tr } from '../lib/i18n.ts';

export type TableZoomLevel = 'compact' | 'normal' | 'large';

export interface TableZoomStyles {
  level: TableZoomLevel;
  tableText: string;
  headCell: string;
  bodyCell: string;
}

const ZOOM_STYLES: Record<TableZoomLevel, TableZoomStyles> = {
  compact: {
    level: 'compact',
    tableText: 'text-xs leading-snug',
    headCell: 'py-2 px-2.5 text-[11px]',
    bodyCell: 'py-2 px-2.5',
  },
  normal: {
    level: 'normal',
    tableText: 'text-sm leading-relaxed',
    headCell: 'py-3 px-3.5 text-xs',
    bodyCell: 'py-3 px-3.5',
  },
  large: {
    level: 'large',
    tableText: 'text-[15.5px] leading-relaxed',
    headCell: 'py-3.5 px-4 text-[13px]',
    bodyCell: 'py-3.5 px-4',
  },
};

interface TableZoomModalProps {
  open: boolean;
  onClose: () => void;
  kicker?: string;
  title: string;
  subtitle?: string;
  defaultZoom?: TableZoomLevel;
  headerExtra?: ReactNode;
  footerNote?: ReactNode;
  footerAction?: {
    label: string;
    onClick: () => void;
  };
  maxWidthClass?: string;
  children: (zoom: TableZoomStyles) => ReactNode;
}

export function TableZoomModal({
  open,
  onClose,
  kicker,
  title,
  subtitle,
  defaultZoom = 'normal',
  headerExtra,
  footerNote,
  footerAction,
  maxWidthClass = 'max-w-6xl',
  children,
}: TableZoomModalProps) {
  const [zoom, setZoom] = useState<TableZoomLevel>(defaultZoom);

  useEffect(() => {
    if (open) {
      setZoom(defaultZoom);
    }
  }, [open, defaultZoom]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const zoomOptions: Array<{ id: TableZoomLevel; label: string; title: string }> = [
    { id: 'compact', label: 'A-', title: tr('Компактний шрифт', 'Компактный шрифт') },
    { id: 'normal', label: 'A', title: tr('Звичайний шрифт', 'Обычный шрифт') },
    { id: 'large', label: 'A+', title: tr('Великий шрифт', 'Крупный шрифт') },
  ];

  const modalNode = (
    <div
      className="fixed inset-0 z-[120] bg-[#081421]/78 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="table-zoom-modal-title"
      onClick={onClose}
    >
      <div
        className={`ec-modal-surface w-full ${maxWidthClass} max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-2xl border shadow-2xl text-[#07213e] overflow-hidden ec-modal-panel-in`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ec-modal-header shrink-0 border-b px-4 sm:px-6 py-3.5 sm:py-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              {kicker && (
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0b66b2]">
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{kicker}</span>
                </div>
              )}
              <h2
                id="table-zoom-modal-title"
                className="text-base sm:text-xl font-extrabold text-[#07213e] leading-snug"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs sm:text-sm text-[#355675] font-medium leading-snug">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs"
                role="group"
                aria-label={tr('Масштаб тексту таблиці', 'Масштаб текста таблицы')}
              >
                {zoomOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.title}
                    aria-pressed={zoom === opt.id}
                    onClick={() => setZoom(opt.id)}
                    className={`px-2 sm:px-2.5 py-1 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                      zoom === opt.id
                        ? 'bg-[#0b66b2] text-white'
                        : 'text-[#355675] hover:bg-slate-100 hover:text-[#07213e]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={tr('Закрити', 'Закрыть')}
                className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-[#07213e] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {headerExtra}
        </div>

        <div className="flex-1 overflow-auto p-3 sm:p-5 bg-white/60">
          {children(ZOOM_STYLES[zoom])}
        </div>

        <div className="shrink-0 border-t border-slate-200 bg-white/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#355675] font-medium min-w-0">
            {footerNote}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
            {footerAction && (
              <button
                type="button"
                onClick={() => {
                  footerAction.onClick();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
              >
                <span>{footerAction.label}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-bold text-[#07213e] transition-colors cursor-pointer"
            >
              {tr('Закрити', 'Закрыть')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
