import { useEffect, useState, type CSSProperties } from 'react';

interface SliderNumberFieldProps {
  id: string;
  label: string;
  unit?: string;
  min: number;
  max: number;
  sliderMin?: number;
  sliderMax?: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  variant?: 'light' | 'dark';
  minLabel?: string;
  midLabel?: string;
  maxLabel?: string;
  hint?: string;
}

export function SliderNumberField({
  id,
  label,
  unit,
  min,
  max,
  sliderMin,
  sliderMax,
  step = 1,
  value,
  onChange,
  variant = 'light',
  minLabel,
  midLabel,
  maxLabel,
  hint,
}: SliderNumberFieldProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const effectiveSliderMin = sliderMin ?? min;
  const effectiveSliderMax = sliderMax ?? max;
  const clampedForSlider = Math.min(effectiveSliderMax, Math.max(effectiveSliderMin, value));
  const span = Math.max(0.0001, effectiveSliderMax - effectiveSliderMin);
  const progressPct = Math.min(100, Math.max(0, ((clampedForSlider - effectiveSliderMin) / span) * 100));

  const isDark = variant === 'dark';
  const sliderStyle = {
    '--ec-range-pct': `${progressPct.toFixed(1)}%`,
  } as CSSProperties;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2.5">
        <label
          htmlFor={id}
          className={`text-xs sm:text-[13px] font-extrabold leading-snug ${
            isDark ? 'text-sky-100' : 'text-[#07213e]'
          }`}
        >
          {label}
        </label>
        <div
          className={`shrink-0 inline-flex items-center rounded-xl border transition-colors ${
            isDark
              ? 'border-sky-300/45 bg-[#041731] focus-within:border-[#fbbf24]'
              : 'border-sky-200 bg-white focus-within:border-[#0b66b2]'
          }`}
        >
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            inputMode="decimal"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed) && parsed >= min) {
                onChange(Math.min(max, parsed));
              }
            }}
            onBlur={() => {
              const parsed = Number(draft);
              const clamped = Number.isFinite(parsed)
                ? Math.max(min, Math.min(max, parsed))
                : value;
              onChange(clamped);
              setDraft(String(clamped));
            }}
            className={`w-[4.5rem] sm:w-20 bg-transparent py-1 pl-2.5 text-right font-mono text-sm font-extrabold tabular-nums focus:outline-none ${
              unit ? 'pr-1' : 'pr-2.5'
            } ${isDark ? 'text-white' : 'text-[#07213e]'}`}
          />
          {unit && (
            <span
              className={`pr-2.5 pl-0.5 text-[11px] font-bold whitespace-nowrap select-none ${
                isDark ? 'text-sky-200/90' : 'text-[#1c3d5e]/80'
              }`}
            >
              {unit}
            </span>
          )}
        </div>
      </div>

      <input
        id={`${id}-slider`}
        type="range"
        aria-label={label}
        min={effectiveSliderMin}
        max={effectiveSliderMax}
        step={step}
        value={clampedForSlider}
        style={sliderStyle}
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(String(next));
          onChange(next);
        }}
        className={`w-full cursor-pointer ${isDark ? 'ec-range-dark' : 'ec-range-light'}`}
      />

      {(minLabel || midLabel || maxLabel) && (
        <div
          className={`flex justify-between gap-2 font-mono text-[10.5px] tabular-nums ${
            isDark ? 'text-sky-200/85' : 'text-[#1c3d5e]/80'
          }`}
        >
          <span>{minLabel ?? ''}</span>
          {midLabel && <span>{midLabel}</span>}
          <span>{maxLabel ?? ''}</span>
        </div>
      )}

      {hint && (
        <p className={`text-[11px] leading-snug ${isDark ? 'text-sky-200/85' : 'text-[#1c3d5e]/85'}`}>
          {hint}
        </p>
      )}
    </div>
  );
}
