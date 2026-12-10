import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CheckCircle2, X } from 'lucide-react';
import { SmartImage } from './SmartImage.tsx';
import { tr } from '../lib/i18n.ts';

export interface ExpandableDetailItem {
  kicker?: string;
  title: string;
  badge?: string;
  image?: string;
  imageAlt?: string;
  summary: string;
  details?: string[];
  specs?: Array<{ label: string; value: string }>;
  note?: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

interface ExpandableDetailModalProps {
  item: ExpandableDetailItem | null;
  onClose: () => void;
}

export function ExpandableDetailModal({ item, onClose }: ExpandableDetailModalProps) {
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const modalNode = (
    <div
      className="fixed inset-0 z-[120] bg-[#081421]/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expandable-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl text-[#07213e]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/95 backdrop-blur-sm px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {item.kicker && (
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0b66b2]">
                  {item.kicker}
                </span>
              )}
              {item.badge && (
                <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0b66b2]">
                  {item.badge}
                </span>
              )}
            </div>
            <h2 id="expandable-detail-title" className="text-lg sm:text-xl font-extrabold text-[#07213e] leading-snug">
              {item.title}
            </h2>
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

        <div className="p-5 sm:p-6 space-y-5">
          {item.image && (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-h-60 flex items-center justify-center">
              <SmartImage
                src={item.image}
                alt={item.imageAlt || item.title}
                className="w-full max-h-60 object-cover"
              />
            </div>
          )}

          <p className="text-sm sm:text-[15px] text-[#1c3d5e] leading-relaxed font-medium">
            {item.summary}
          </p>

          {item.specs && item.specs.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {item.specs.map((spec) => (
                <div
                  key={`${spec.label}-${spec.value}`}
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5"
                >
                  <div className="text-[11px] font-bold text-slate-500">{spec.label}</div>
                  <div className="font-mono text-sm font-extrabold text-[#07213e] mt-0.5 tabular-nums">
                    {spec.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {item.details && item.details.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/75 p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[#07213e]">
                {tr('Деталі та ключові параметри', 'Детали и ключевые параметры')}
              </div>
              <ul className="space-y-2 text-sm text-[#1c3d5e] leading-relaxed">
                {item.details.map((line, idx) => (
                  <li key={`${idx}-${line.slice(0, 16)}`} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {item.note && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs sm:text-sm text-amber-950 leading-relaxed font-medium">
              {item.note}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            {item.secondaryAction && (
              <button
                type="button"
                onClick={() => {
                  item.secondaryAction?.onClick();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-xs sm:text-sm font-bold text-[#0b66b2] transition-colors cursor-pointer"
              >
                {item.secondaryAction.label}
              </button>
            )}
            {item.primaryAction && (
              <button
                type="button"
                onClick={() => {
                  item.primaryAction?.onClick();
                  onClose();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0b66b2] hover:bg-[#08508e] text-white text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
              >
                <span>{item.primaryAction.label}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-bold text-[#07213e] transition-colors cursor-pointer"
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
