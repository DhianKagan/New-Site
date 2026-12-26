interface BrandStageMarkProps {
  compact?: boolean;
  className?: string;
}

/**
 * Crisp DOM-only Energo Comfort brand signature anchored inside `.ec-product-stage`.
 * Keeps the underlying product image files 100% clean for Google Merchant Center.
 */
export function BrandStageMark({ compact = false, className = '' }: BrandStageMarkProps) {
  if (compact) {
    return (
      <span
        className={`ec-product-stage-mark ec-product-stage-mark--compact ${className}`.trim()}
        aria-hidden="true"
      >
        <img
          src="/icon.svg"
          alt=""
          width={20}
          height={20}
          className="ec-product-stage-mark-icon"
          loading="lazy"
          decoding="async"
        />
      </span>
    );
  }

  return (
    <span className={`ec-product-stage-mark ${className}`.trim()} aria-hidden="true">
      <img
        src="/icon.svg"
        alt=""
        width={20}
        height={20}
        className="ec-product-stage-mark-icon"
        loading="lazy"
        decoding="async"
      />
      <span className="ec-product-stage-mark-text">
        <span className="ec-product-stage-mark-strong">Energo</span>
        <span className="ec-product-stage-mark-light">Comfort</span>
      </span>
    </span>
  );
}
