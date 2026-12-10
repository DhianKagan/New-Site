export interface DynamicGradientPosition {
  xPct: string;
  yPct: string;
  xRatio: number;
  yRatio: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.35;
  return Math.max(0, Math.min(1, value));
}

/**
 * Computes Telegram-Android-inspired viewport-locked gradient coordinates
 * for an individual block element based on its position inside the viewport.
 * As the block scrolls from bottom -> top of the screen, its gradient shifts
 * smoothly through the full multi-stop spectrum.
 */
export function computeBlockGradientPosition(
  rect: { top: number; left: number; width: number; height: number },
  viewport: { width: number; height: number },
  scrollY = 0,
): DynamicGradientPosition {
  const vh = Math.max(1, viewport.height);
  const vw = Math.max(1, viewport.width);

  const anchorY = rect.top + Math.min(rect.height, vh) * 0.35;
  const yRatio = clamp01(anchorY / vh);

  const centerX = (rect.left + rect.width * 0.5) / vw;
  const subtleWave = Math.sin(scrollY * 0.002) * 0.12;
  const xRatio = Math.max(0.05, Math.min(0.95, 0.2 + centerX * 0.6 + subtleWave));

  return {
    xPct: `${(xRatio * 100).toFixed(1)}%`,
    yPct: `${(yRatio * 100).toFixed(1)}%`,
    xRatio,
    yRatio,
  };
}

const DYNAMIC_BLOCK_SELECTOR =
  '.ec-glass-sapphire, .ec-glass-plate, .ec-glass-card, .ec-banner, .ec-modal-surface, .ec-modal-surface-dark';

export function initDynamicBlockGradients(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let rafId = 0;
  let scheduled = false;

  const updateVisibleBlocks = () => {
    scheduled = false;
    rafId = 0;

    if (reducedMotionQuery?.matches) {
      return;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const scrollY = window.scrollY || window.pageYOffset || 0;

    const elements = document.querySelectorAll<HTMLElement>(DYNAMIC_BLOCK_SELECTOR);
    if (elements.length === 0) return;

    // Batch all layout reads before writes to prevent forced synchronous reflow
    const pendingWrites: Array<{ el: HTMLElement; xPct: string; yPct: string }> = [];
    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[i];
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.bottom < -180 || rect.top > vh + 180) continue;

      const effectiveScroll = scrollY + (el.scrollTop || 0);
      const pos = computeBlockGradientPosition(rect, { width: vw, height: vh }, effectiveScroll);
      pendingWrites.push({ el, xPct: pos.xPct, yPct: pos.yPct });
    }

    for (let i = 0; i < pendingWrites.length; i += 1) {
      const item = pendingWrites[i];
      item.el.style.setProperty('--ec-x', item.xPct);
      item.el.style.setProperty('--ec-y', item.yPct);
    }
  };

  const scheduleUpdate = () => {
    if (scheduled || reducedMotionQuery?.matches) return;
    scheduled = true;
    rafId = window.requestAnimationFrame(updateVisibleBlocks);
  };

  const handleReducedMotionChange = () => {
    if (reducedMotionQuery?.matches) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        scheduled = false;
      }
      const elements = document.querySelectorAll<HTMLElement>(DYNAMIC_BLOCK_SELECTOR);
      for (let i = 0; i < elements.length; i += 1) {
        elements[i].style.removeProperty('--ec-x');
        elements[i].style.removeProperty('--ec-y');
      }
    } else {
      scheduleUpdate();
    }
  };

  window.addEventListener('scroll', scheduleUpdate, { passive: true, capture: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  reducedMotionQuery?.addEventListener?.('change', handleReducedMotionChange);

  const rootEl = document.getElementById('root') ?? document.body;
  const mutationObserver =
    typeof MutationObserver !== 'undefined' && rootEl
      ? new MutationObserver(() => {
          scheduleUpdate();
        })
      : null;
  mutationObserver?.observe(rootEl, { childList: true, subtree: true });

  scheduleUpdate();

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('scroll', scheduleUpdate, true);
    window.removeEventListener('resize', scheduleUpdate);
    reducedMotionQuery?.removeEventListener?.('change', handleReducedMotionChange);
    mutationObserver?.disconnect();
  };
}
