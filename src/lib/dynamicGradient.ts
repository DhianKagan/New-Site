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
  const coarsePointerQuery = window.matchMedia?.('(hover: none) and (pointer: coarse)');
  if (coarsePointerQuery?.matches) {
    return () => {};
  }

  const lastCoords = new WeakMap<HTMLElement, { xPct: string; yPct: string }>();
  const observedElements = new Set<HTMLElement>();
  const visibleBlocks = new Set<HTMLElement>();
  let rafId = 0;
  let scheduled = false;

  const applyPendingWrites = (
    pendingWrites: Array<{ el: HTMLElement; xPct: string; yPct: string }>,
  ) => {
    for (let i = 0; i < pendingWrites.length; i += 1) {
      const item = pendingWrites[i];
      item.el.style.setProperty('--ec-x', item.xPct);
      item.el.style.setProperty('--ec-y', item.yPct);
      lastCoords.set(item.el, { xPct: item.xPct, yPct: item.yPct });
    }
  };

  const hasIntersectionObserver = typeof IntersectionObserver !== 'undefined';

  const intersectionObserver = hasIntersectionObserver
    ? new IntersectionObserver(
        (entries) => {
          if (reducedMotionQuery?.matches || coarsePointerQuery?.matches) {
            return;
          }
          const vh = window.innerHeight || document.documentElement.clientHeight || 800;
          const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
          const scrollY = window.scrollY || window.pageYOffset || 0;
          const pendingWrites: Array<{ el: HTMLElement; xPct: string; yPct: string }> = [];

          for (let i = 0; i < entries.length; i += 1) {
            const entry = entries[i];
            const el = entry.target as HTMLElement;
            if (!entry.isIntersecting) {
              visibleBlocks.delete(el);
              continue;
            }
            visibleBlocks.add(el);
            const rect = entry.boundingClientRect;
            if (rect.width === 0 && rect.height === 0) continue;

            const pos = computeBlockGradientPosition(rect, { width: vw, height: vh }, scrollY);
            const prev = lastCoords.get(el);
            if (prev && prev.xPct === pos.xPct && prev.yPct === pos.yPct) {
              continue;
            }
            pendingWrites.push({ el, xPct: pos.xPct, yPct: pos.yPct });
          }

          if (pendingWrites.length > 0) {
            window.requestAnimationFrame(() => applyPendingWrites(pendingWrites));
          }
        },
        { rootMargin: '180px 0px' },
      )
    : null;

  const syncObservedElements = () => {
    const matched = document.querySelectorAll<HTMLElement>(DYNAMIC_BLOCK_SELECTOR);
    const nextSet = new Set<HTMLElement>(matched);

    for (const el of observedElements) {
      if (!nextSet.has(el) || !el.isConnected) {
        observedElements.delete(el);
        visibleBlocks.delete(el);
        intersectionObserver?.unobserve(el);
      }
    }

    for (let i = 0; i < matched.length; i += 1) {
      const el = matched[i];
      if (!observedElements.has(el)) {
        observedElements.add(el);
        if (intersectionObserver) {
          intersectionObserver.observe(el);
        } else {
          visibleBlocks.add(el);
        }
      }
    }
  };

  const updateVisibleBlocks = () => {
    scheduled = false;
    rafId = 0;

    if (reducedMotionQuery?.matches || coarsePointerQuery?.matches) {
      return;
    }

    if (visibleBlocks.size === 0) return;

    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const scrollY = window.scrollY || window.pageYOffset || 0;

    // Batch all layout reads before writes and only inspect currently intersecting elements
    const pendingWrites: Array<{ el: HTMLElement; xPct: string; yPct: string }> = [];
    for (const el of visibleBlocks) {
      if (!el.isConnected) {
        visibleBlocks.delete(el);
        observedElements.delete(el);
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.bottom < -180 || rect.top > vh + 180) continue;

      const pos = computeBlockGradientPosition(rect, { width: vw, height: vh }, scrollY);
      const prev = lastCoords.get(el);
      if (prev && prev.xPct === pos.xPct && prev.yPct === pos.yPct) {
        continue;
      }
      pendingWrites.push({ el, xPct: pos.xPct, yPct: pos.yPct });
    }

    applyPendingWrites(pendingWrites);
  };

  const scheduleUpdate = () => {
    if (scheduled || reducedMotionQuery?.matches || visibleBlocks.size === 0) return;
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
      for (const el of observedElements) {
        el.style.removeProperty('--ec-x');
        el.style.removeProperty('--ec-y');
        lastCoords.delete(el);
      }
    } else {
      scheduleUpdate();
    }
  };

  let syncRafId = 0;
  const scheduleSyncObserved = () => {
    if (syncRafId) return;
    syncRafId = window.requestAnimationFrame(() => {
      syncRafId = 0;
      syncObservedElements();
    });
  };

  const rootEl = document.getElementById('root') ?? document.body;
  const mutationObserver =
    typeof MutationObserver !== 'undefined' && rootEl
      ? new MutationObserver((mutations) => {
          let hasElementChanges = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const mutation = mutations[i];
            if (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0) {
              hasElementChanges = true;
              break;
            }
          }
          if (!hasElementChanges) return;
          scheduleSyncObserved();
        })
      : null;

  let activated = false;
  const activate = () => {
    if (activated) return;
    activated = true;
    window.removeEventListener('scroll', activate, true);
    window.removeEventListener('resize', activate);
    mutationObserver?.observe(rootEl, { childList: true, subtree: true });
    syncObservedElements();
    scheduleUpdate();
  };

  window.addEventListener('scroll', activate, { passive: true, capture: true });
  window.addEventListener('resize', activate, { passive: true });
  window.addEventListener('scroll', scheduleUpdate, { passive: true, capture: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  reducedMotionQuery?.addEventListener?.('change', handleReducedMotionChange);

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    if (syncRafId) window.cancelAnimationFrame(syncRafId);
    window.removeEventListener('scroll', activate, true);
    window.removeEventListener('resize', activate);
    window.removeEventListener('scroll', scheduleUpdate, true);
    window.removeEventListener('resize', scheduleUpdate);
    reducedMotionQuery?.removeEventListener?.('change', handleReducedMotionChange);
    mutationObserver?.disconnect();
    intersectionObserver?.disconnect();
    observedElements.clear();
    visibleBlocks.clear();
  };
}
