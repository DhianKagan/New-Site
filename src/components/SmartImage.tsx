import { useEffect, useMemo, useRef, useState } from 'react';
import { Sun } from 'lucide-react';
import type { ProductCategory } from '../types.ts';
import { cn, preferWebpAssetUrl } from '../lib/utils.ts';

interface SmartImageProps {
  src: string;
  alt: string;
  className?: string;
  wrapperClassName?: string;
  progressive?: boolean;
  placeholderTone?: ProductCategory | string;
  priority?: boolean;
  loading?: 'lazy' | 'eager';
  width?: number | string;
  height?: number | string;
  srcSet?: string;
  sizes?: string;
}

const RESPONSIVE_WEBP_VARIANTS: Record<string, { srcSet: string; defaultSizes: string }> = {
  '/assets/energocomfort/sto_110kw.jpg.webp': {
    srcSet: '/assets/energocomfort/sto_110kw-sm.webp 640w, /assets/energocomfort/sto_110kw.jpg.webp 1280w',
    defaultSizes: '(max-width: 1024px) 95vw, 520px',
  },
  '/assets/energocomfort/factory_110kw.png.webp': {
    srcSet: '/assets/energocomfort/factory_110kw-sm.webp 640w, /assets/energocomfort/factory_110kw.png.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/hotel_35kw.png.webp': {
    srcSet: '/assets/energocomfort/hotel_35kw-sm.webp 640w, /assets/energocomfort/hotel_35kw.png.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/house_6kw.png.webp': {
    srcSet: '/assets/energocomfort/house_6kw-sm.webp 640w, /assets/energocomfort/house_6kw.png.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/office_16kw.png.webp': {
    srcSet: '/assets/energocomfort/office_16kw-sm.webp 640w, /assets/energocomfort/office_16kw.png.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/school_55kw.png.webp': {
    srcSet: '/assets/energocomfort/school_55kw-sm.webp 640w, /assets/energocomfort/school_55kw.png.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/recreation_36kw.jpg.webp': {
    srcSet: '/assets/energocomfort/recreation_36kw-sm.webp 640w, /assets/energocomfort/recreation_36kw.jpg.webp 1280w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/backup_deye_8kw.jpg.webp': {
    srcSet: '/assets/energocomfort/backup_deye_8kw-sm.webp 480w, /assets/energocomfort/backup_deye_8kw.jpg.webp 960w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/kit_battery_30kwh_real.jpg.webp': {
    srcSet: '/assets/energocomfort/kit_battery_30kwh_real-sm.webp 480w, /assets/energocomfort/kit_battery_30kwh_real.jpg.webp 960w',
    defaultSizes: '(max-width: 768px) 95vw, 480px',
  },
  '/assets/energocomfort/brand_solax.png.webp': {
    srcSet: '/assets/energocomfort/brand_solax-sm.webp 240w, /assets/energocomfort/brand_solax.png.webp 648w',
    defaultSizes: '120px',
  },
  '/assets/energocomfort/brand_deye.png.webp': {
    srcSet: '/assets/energocomfort/brand_deye-sm.webp 100w, /assets/energocomfort/brand_deye.png.webp 300w',
    defaultSizes: '48px',
  },
  '/assets/brands/brand_byd.png.webp': {
    srcSet: '/assets/brands/brand_byd-sm.webp 128w, /assets/brands/brand_byd.png.webp 260w',
    defaultSizes: '64px',
  },
  '/assets/products/sonyachna-stantsiya-deye-6kw-akb-5kwh-trina-bifacial-pid-klyuch.png.webp': {
    srcSet:
      '/assets/products/sonyachna-stantsiya-deye-6kw-akb-5kwh-trina-bifacial-pid-klyuch-sm.webp 480w, /assets/products/sonyachna-stantsiya-deye-6kw-akb-5kwh-trina-bifacial-pid-klyuch.png.webp 900w',
    defaultSizes: '(max-width: 768px) 90vw, 480px',
  },
  '/assets/products/felicity-fla48200-eu-10kwh-48v-lifepo4.png.webp': {
    srcSet:
      '/assets/products/felicity-fla48200-eu-10kwh-48v-lifepo4-sm.webp 320w, /assets/products/felicity-fla48200-eu-10kwh-48v-lifepo4.png.webp 800w',
    defaultSizes: '(max-width: 768px) 50vw, 240px',
  },
  '/assets/products/hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type.png.webp': {
    srcSet:
      '/assets/products/hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type-sm.webp 260w, /assets/products/hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type.png.webp 378w',
    defaultSizes: '(max-width: 768px) 50vw, 200px',
  },
};

const PLACEHOLDER_PALETTES: Record<string, [string, string, string, string]> = {
  kits: ['#fef3c7', '#e0f2fe', '#7dd3fc', '#0b66b2'],
  inverters: ['#e0f2fe', '#bae6fd', '#38bdf8', '#0369a1'],
  batteries: ['#ccfbf1', '#e0f2fe', '#5eead4', '#0d9488'],
  panels: ['#dbeafe', '#bfdbfe', '#60a5fa', '#1d4ed8'],
  parts: ['#f1f5f9', '#e2e8f0', '#cbd5e1', '#64748b'],
  default: ['#e0f2fe', '#f0f9ff', '#bae6fd', '#0b66b2'],
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildBlurPlaceholderDataUri(
  seed: string,
  tone: ProductCategory | string = 'default',
): string {
  const palette = PLACEHOLDER_PALETTES[tone] ?? PLACEHOLDER_PALETTES.default;
  const hash = hashSeed(`${tone}:${seed}`);
  const cx1 = 4 + (hash % 7);
  const cy1 = 2 + ((hash >>> 4) % 5);
  const cx2 = 7 + ((hash >>> 8) % 8);
  const cy2 = 4 + ((hash >>> 12) % 5);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10" preserveAspectRatio="none">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${palette[0]}"/>` +
    `<stop offset="100%" stop-color="${palette[1]}"/>` +
    `</linearGradient></defs>` +
    `<rect width="16" height="10" fill="url(#g)"/>` +
    `<circle cx="${cx1}" cy="${cy1}" r="5.5" fill="${palette[2]}" fill-opacity="0.45"/>` +
    `<circle cx="${cx2}" cy="${cy2}" r="4.5" fill="${palette[3]}" fill-opacity="0.22"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function resolveSmartImageAttrs({
  priority = false,
  loading,
}: {
  priority?: boolean;
  loading?: 'lazy' | 'eager';
} = {}) {
  const resolvedLoading: 'lazy' | 'eager' = loading ?? (priority ? 'eager' : 'lazy');
  const isEager = resolvedLoading === 'eager';
  return {
    loading: resolvedLoading,
    fetchPriority: isEager && priority ? ('high' as const) : ('auto' as const),
    decoding: isEager ? ('sync' as const) : ('async' as const),
  };
}

export function SmartImage({
  src,
  alt,
  className = '',
  wrapperClassName,
  progressive = false,
  placeholderTone = 'default',
  priority = false,
  loading,
  width,
  height,
  srcSet,
  sizes,
}: SmartImageProps) {
  const resolvedSrc = useMemo(() => preferWebpAssetUrl(src), [src]);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const failed = !resolvedSrc || failedSrc === resolvedSrc;
  const isLoaded = Boolean(resolvedSrc) && loadedSrc === resolvedSrc;

  useEffect(() => {
    const img = imgRef.current;
    if (img && resolvedSrc && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(resolvedSrc);
    }
  }, [resolvedSrc]);

  const placeholderUri = useMemo(
    () => (progressive && resolvedSrc ? buildBlurPlaceholderDataUri(resolvedSrc, placeholderTone) : ''),
    [progressive, resolvedSrc, placeholderTone],
  );

  if (failed) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400 p-4 text-center',
          wrapperClassName ?? className,
        )}
        role="img"
        aria-label={alt}
      >
        <Sun className="w-8 h-8 mb-1.5 text-slate-400" strokeWidth={1.5} />
        <span className="text-[11px] font-medium text-slate-500 leading-snug break-words">{alt}</span>
      </div>
    );
  }

  const attrs = resolveSmartImageAttrs({ priority, loading });
  const variantKey = resolvedSrc.split(/[?#]/)[0] ?? resolvedSrc;
  const responsiveVariant = RESPONSIVE_WEBP_VARIANTS[variantKey];
  const resolvedSrcSet = srcSet ?? responsiveVariant?.srcSet;
  const resolvedSizes = resolvedSrcSet ? (sizes ?? responsiveVariant?.defaultSizes) : undefined;

  if (!progressive) {
    const imgElement = (
      <img
        ref={imgRef}
        src={resolvedSrc}
        srcSet={resolvedSrcSet}
        sizes={resolvedSizes}
        alt={alt}
        width={width}
        height={height}
        loading={attrs.loading}
        fetchPriority={attrs.fetchPriority}
        decoding={attrs.decoding}
        referrerPolicy="no-referrer"
        onLoad={() => setLoadedSrc(resolvedSrc)}
        onError={() => setFailedSrc(resolvedSrc)}
        className={className}
      />
    );

    if (wrapperClassName) {
      return <div className={cn('relative overflow-hidden', wrapperClassName)}>{imgElement}</div>;
    }
    return imgElement;
  }

  return (
    <div
      data-progressive-state={isLoaded ? 'loaded' : 'loading'}
      className={cn('relative overflow-hidden bg-sky-50/60', wrapperClassName ?? 'w-full h-full')}
    >
      <img
        src={placeholderUri}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        decoding="async"
        className={cn(
          'pointer-events-none absolute inset-0 w-full h-full object-cover scale-105 transition-opacity duration-300 ease-out motion-reduce:transition-none',
          isLoaded ? 'opacity-0' : 'opacity-100',
        )}
      />
      {!isLoaded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent ec-blur-shimmer motion-reduce:hidden"
        />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        srcSet={resolvedSrcSet}
        sizes={resolvedSizes}
        alt={alt}
        width={width}
        height={height}
        loading={attrs.loading}
        fetchPriority={attrs.fetchPriority}
        decoding={attrs.decoding}
        referrerPolicy="no-referrer"
        onLoad={() => setLoadedSrc(resolvedSrc)}
        onError={() => setFailedSrc(resolvedSrc)}
        className={cn(
          'relative z-[1] transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none',
          isLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.03]',
          className,
        )}
      />
    </div>
  );
}
