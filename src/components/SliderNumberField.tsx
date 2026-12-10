import { useEffect, useState } from 'react';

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

  const isDark = variant === 'dark';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={id}
          className={`text-xs font-extrabold leading-snug ${
            isDark ? 'text-sky-100' : 'text-[#07213e]'
          }`}
        >
          {label}
        </label>
        <div className="relative shrink-0">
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
            className={`w-28 rounded-xl border py-1.5 pl-2.5 text-right font-mono text-sm font-extrabold tabular-nums focus:outline-none ${
              unit ? 'pr-9' : 'pr-2.5'
            } ${
              isDark
                ? 'border-sky-300/35 bg-[#041731] text-white focus:border-[#fbbf24]'
                : 'border-sky-200 bg-white/95 text-[#07213e] focus:border-[#0b66b2]'
            }`}
          />
          {unit && (
            <span
              className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold ${
                isDark ? 'text-sky-200/80' : 'text-[#1c3d5e]/70'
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
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(String(next));
          onChange(next);
        }}
        className={`w-full cursor-pointer ${isDark ? 'accent-[#f59e0b]' : 'accent-[#0b66b2]'}`}
      />

      {(minLabel || midLabel || maxLabel) && (
        <div
          className={`flex justify-between font-mono text-[10.5px] tabular-nums ${
            isDark ? 'text-sky-200/75' : 'text-[#1c3d5e]/75'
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
