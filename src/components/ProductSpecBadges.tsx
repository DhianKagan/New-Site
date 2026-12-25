import { useState } from 'react';
import {
  Zap,
  BatteryCharging,
  Sun,
  Gauge,
  Layers,
  Cpu,
  RefreshCw,
  Info,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  ProductSpecBadge,
  ProductSpecBadgeIcon,
  ProductSpecBadgeTone,
} from '../lib/productSpecs.ts';
import { tr } from '../lib/i18n.ts';

export const SPEC_BADGE_TONES: Record<
  ProductSpecBadgeTone,
  { wrap: string; icon: string; label: string; value: string; overlayWrap: string; overlayIcon: string }
> = {
  sky: {
    wrap: 'bg-sky-50/90 border-sky-200/90',
    icon: 'bg-sky-100 text-[#0b66b2]',
    label: 'text-[#1c4b75]',
    value: 'text-[#07213e]',
    overlayWrap: 'bg-white/94 border-sky-200/95 text-[#07213e]',
    overlayIcon: 'text-[#0b66b2]',
  },
  emerald: {
    wrap: 'bg-emerald-50/90 border-emerald-200/90',
    icon: 'bg-emerald-100 text-[#0f766e]',
    label: 'text-[#115e59]',
    value: 'text-[#052e2b]',
    overlayWrap: 'bg-white/94 border-emerald-200/95 text-[#052e2b]',
    overlayIcon: 'text-[#0f766e]',
  },
  amber: {
    wrap: 'bg-amber-50/90 border-amber-200/90',
    icon: 'bg-amber-100 text-[#b45309]',
    label: 'text-[#92400e]',
    value: 'text-[#451a03]',
    overlayWrap: 'bg-white/94 border-amber-300/95 text-[#451a03]',
    overlayIcon: 'text-[#b45309]',
  },
  indigo: {
    wrap: 'bg-indigo-50/90 border-indigo-200/90',
    icon: 'bg-indigo-100 text-[#4338ca]',
    label: 'text-[#3730a3]',
    value: 'text-[#1e1b4b]',
    overlayWrap: 'bg-white/94 border-indigo-200/95 text-[#1e1b4b]',
    overlayIcon: 'text-[#4338ca]',
  },
  slate: {
    wrap: 'bg-slate-50/95 border-slate-200',
    icon: 'bg-slate-200/75 text-slate-700',
    label: 'text-slate-600',
    value: 'text-[#0d1f33]',
    overlayWrap: 'bg-white/94 border-slate-300/90 text-[#0d1f33]',
    overlayIcon: 'text-slate-600',
  },
};

export function SpecBadgeIcon({
  icon,
  className = 'w-4 h-4 shrink-0',
}: {
  icon: ProductSpecBadgeIcon;
  className?: string;
}) {
  switch (icon) {
    case 'power':
      return <Zap className={className} />;
    case 'battery':
      return <BatteryCharging className={className} />;
    case 'panel':
      return <Sun className={className} />;
    case 'voltage':
      return <Gauge className={className} />;
    case 'phases':
      return <Layers className={className} />;
    case 'tech':
    case 'mppt':
      return <Cpu className={className} />;
    case 'cycles':
      return <RefreshCw className={className} />;
    case 'type':
    case 'generic':
    default:
      return <Info className={className} />;
  }
}

export function ProductKeySpecGrid({
  badges,
  compact = false,
}: {
  badges: ProductSpecBadge[];
  compact?: boolean;
}) {
  if (badges.length === 0) return null;
  return (
    <div
      aria-label={tr('Ключові характеристики', 'Ключевые характеристики')}
      className="grid grid-cols-2 gap-2"
    >
      {badges.map((badge) => {
        const tone = SPEC_BADGE_TONES[badge.tone];
        return (
          <div
            key={badge.id}
            className={`flex items-center gap-2.5 rounded-xl border ${
              compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
            } ${tone.wrap}`}
          >
            <span
              className={`${
                compact ? 'w-7 h-7' : 'w-8 h-8'
              } rounded-lg flex items-center justify-center shrink-0 ${tone.icon}`}
            >
              <SpecBadgeIcon icon={badge.icon} className={compact ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'} />
            </span>
            <div className="min-w-0">
              <div className={`text-[10.5px] font-semibold leading-tight truncate ${tone.label}`}>
                {badge.label}
              </div>
              <div
                className={`${
                  compact ? 'text-[13px]' : 'text-sm'
                } font-extrabold leading-tight truncate tabular-nums mt-0.5 ${tone.value}`}
              >
                {badge.value}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ProductDescriptionCard({
  description,
  compact = false,
}: {
  description: string;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const text = description.trim();
  if (!text) return null;

  const isLong = text.length > (compact ? 260 : 420);

  return (
    <section
      aria-label={tr('Опис товару', 'Описание товара')}
      className={`rounded-2xl border border-sky-200/85 bg-white shadow-xs space-y-2.5 ${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'
      }`}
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
        className={`${compact ? 'text-[13px]' : 'text-sm'} text-[#0f2740] leading-relaxed whitespace-pre-line ${
          isLong && !expanded ? (compact ? 'line-clamp-5' : 'line-clamp-6') : ''
        }`}
      >
        {text}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#0b66b2] hover:text-[#084d8a] cursor-pointer pt-0.5"
        >
          {expanded ? (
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
  );
}

function compactOverlayValue(value: string): string {
  return value
    .replace(/\s*\(380\s*В\)/i, '')
    .replace(/\s*\(220\s*В\)/i, '')
    .replace(/Високовольтна\s*\(HV\)/i, 'HV')
    .replace(/Высоковольтная\s*\(HV\)/i, 'HV')
    .replace(/Низьковольтна\s*\(LV\)/i, 'LV')
    .replace(/Низковольтная\s*\(LV\)/i, 'LV')
    .replace(/(\d+)\s*шт\.\s*панелей/i, '$1 панелей')
    .replace(/циклів/i, 'цикл.')
    .replace(/циклов/i, 'цикл.')
    .replace(/\s*трекер\.?/i, ' MPPT')
    .trim();
}

export function ProductCardOverlayBadges({ badges }: { badges: ProductSpecBadge[] }) {
  if (badges.length === 0) return null;

  // Split badges across the two photo overlay zones without repeating:
  // - top-left vertical stack: 1–2 primary hero metrics
  // - bottom horizontal strip: remaining key parameters (up to 3)
  const topCount = badges.length >= 3 ? 2 : 1;
  const topBadges = badges.slice(0, topCount);
  const bottomBadges = badges.slice(topCount, topCount + 3);

  const renderChip = (badge: ProductSpecBadge) => {
    const tone = SPEC_BADGE_TONES[badge.tone];
    const displayVal = compactOverlayValue(badge.value);
    return (
      <span
        key={badge.id}
        title={`${badge.label}: ${badge.value}`}
        className={`inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-lg border backdrop-blur-sm shadow-xs text-[10.5px] font-extrabold leading-none tabular-nums ${tone.overlayWrap}`}
      >
        <SpecBadgeIcon icon={badge.icon} className={`w-3 h-3 shrink-0 ${tone.overlayIcon}`} />
        <span className="truncate">{displayVal}</span>
      </span>
    );
  };

  return (
    <>
      <div
        aria-label={tr('Основні параметри', 'Основные параметры')}
        className="absolute top-2.5 left-2.5 z-10 flex flex-col items-start gap-1.5 max-w-[calc(100%-8.75rem)] pointer-events-none"
      >
        {topBadges.map(renderChip)}
      </div>

      {bottomBadges.length > 0 && (
        <div
          aria-label={tr('Додаткові ключові параметри', 'Дополнительные ключевые параметры')}
          className="absolute bottom-2.5 left-2.5 right-2.5 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none"
        >
          {bottomBadges.map(renderChip)}
        </div>
      )}
    </>
  );
}
