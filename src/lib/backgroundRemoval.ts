export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface BgRemovalSeed {
  /** Normalized coordinates [0..1] relative to image width/height */
  x: number;
  y: number;
}

export interface BgRemovalOptions {
  /** Max color distance from background color to consider removable (0..90). Default 24. */
  tolerance: number;
  /** Anti-aliased edge softness / halo removal band (0..45). Default 18. */
  feather: number;
  /** Stop flood-fill if adjacent pixel jumps more than this color distance (protects white casings). Default 14. */
  edgeProtect: number;
  /** Optional explicit background color; otherwise auto-sampled from image corners. */
  bgColor?: RgbColor;
  /** Extra click-to-remove seed points for enclosed white pockets. */
  extraSeeds?: BgRemovalSeed[];
}

export interface BgRemovalStats {
  bgColor: RgbColor;
  removedPixels: number;
  totalPixels: number;
  removedRatio: number;
}

export interface TrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_PROCESSING_PIXELS = 4_000_000;

function colorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db;
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Samples small patches at all 4 outer corners and picks the median bright color
 * as the studio background color. Falls back to pure white if corners are already transparent.
 */
export function sampleCornerBackgroundColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): RgbColor {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const patch = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 8)));
  const corners: Array<[number, number]> = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ];

  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy += 1) {
      for (let dx = 0; dx < patch; dx += 1) {
        const idx = ((cy + dy) * width + (cx + dx)) * 4;
        if (data[idx + 3] < 200) continue;
        rs.push(data[idx]);
        gs.push(data[idx + 1]);
        bs.push(data[idx + 2]);
      }
    }
  }

  if (rs.length === 0) {
    return { r: 255, g: 255, b: 255 };
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/**
 * Removes background using border-seeded flood-fill + edge contrast protection
 * + boundary-only anti-aliased fringe un-matting so WHITE inverter/battery casings
 * surrounded by even subtle borders remain completely solid opaque.
 */
export function removeBackgroundEdgeFlood(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  options: BgRemovalOptions,
  reuseOut?: Uint8ClampedArray,
): { data: Uint8ClampedArray; stats: BgRemovalStats } {
  const total = width * height;
  const bg = options.bgColor ?? sampleCornerBackgroundColor(srcData, width, height);

  if (total <= 0 || total > MAX_PROCESSING_PIXELS || srcData.length < total * 4) {
    const safeOut = reuseOut && reuseOut.length === srcData.length ? reuseOut : new Uint8ClampedArray(srcData);
    if (safeOut !== srcData) safeOut.set(srcData);
    return {
      data: safeOut,
      stats: { bgColor: bg, removedPixels: 0, totalPixels: Math.max(0, total), removedRatio: 0 },
    };
  }

  const out = reuseOut && reuseOut.length === srcData.length ? reuseOut : new Uint8ClampedArray(srcData.length);
  out.set(srcData);

  const tol = Math.max(1, Math.min(120, options.tolerance));
  const feather = Math.max(0, Math.min(60, options.feather));
  const edgeProtect = Math.max(2, Math.min(100, options.edgeProtect));

  const tolSq = tol * tol;
  const tolSeedHiSq = (tol * 1.15) * (tol * 1.15);
  const tolBarrierSq = (tol * 0.35) * (tol * 0.35);
  const edgeProtectSq = edgeProtect * edgeProtect;
  const bgR = bg.r;
  const bgG = bg.g;
  const bgB = bg.b;

  // Mask: 0 = keep, 1 = confirmed background, 2 = pass-1 boundary candidate, 3 = pass-2 boundary candidate
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number, allowSlightlyHigher = false) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (bgMask[p] === 1) return;
    const i = p * 4;
    if (srcData[i + 3] < 16) {
      bgMask[p] = 1;
      queue[tail++] = p;
      return;
    }
    const dSq = colorDistSq(srcData[i], srcData[i + 1], srcData[i + 2], bgR, bgG, bgB);
    if (dSq <= (allowSlightlyHigher ? tolSeedHiSq : tolSq)) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed from all 4 outer borders
  for (let x = 0; x < width; x += 1) {
    trySeed(x, 0);
    if (height > 1) trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    trySeed(0, y);
    if (width > 1) trySeed(width - 1, y);
  }

  // Seed from user-clicked extra pockets (e.g. trapped white handle holes)
  if (options.extraSeeds && options.extraSeeds.length > 0) {
    const pocketTol = Math.max(tol * 2.2, 48);
    const pocketTolSq = pocketTol * pocketTol;
    for (const s of options.extraSeeds) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(s.x * (width - 1))));
      const sy = Math.max(0, Math.min(height - 1, Math.round(s.y * (height - 1))));
      const sp = sy * width + sx;
      if (bgMask[sp] === 1) continue;
      const si = sp * 4;
      const sdSq = colorDistSq(srcData[si], srcData[si + 1], srcData[si + 2], bgR, bgG, bgB);
      if (sdSq <= pocketTolSq) {
        bgMask[sp] = 1;
        queue[tail++] = sp;
      } else {
        trySeed(sx, sy, true);
      }
    }
  }

  // Inline 4-connected BFS flood-fill (zero per-pixel closure or sqrt allocations)
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    const pi = p * 4;
    const pr = srcData[pi];
    const pg = srcData[pi + 1];
    const pb = srcData[pi + 2];

    if (x > 0) {
      const np = p - 1;
      if (bgMask[np] === 0) {
        const ni = np * 4;
        if (srcData[ni + 3] < 16) {
          bgMask[np] = 1;
          queue[tail++] = np;
        } else {
          const nr = srcData[ni];
          const ng = srcData[ni + 1];
          const nb = srcData[ni + 2];
          const dBgSq = colorDistSq(nr, ng, nb, bgR, bgG, bgB);
          if (dBgSq <= tolSq) {
            const dStepSq = colorDistSq(nr, ng, nb, pr, pg, pb);
            if (!(dStepSq > edgeProtectSq && dBgSq > tolBarrierSq)) {
              bgMask[np] = 1;
              queue[tail++] = np;
            }
          }
        }
      }
    }

    if (x < wMinus1) {
      const np = p + 1;
      if (bgMask[np] === 0) {
        const ni = np * 4;
        if (srcData[ni + 3] < 16) {
          bgMask[np] = 1;
          queue[tail++] = np;
        } else {
          const nr = srcData[ni];
          const ng = srcData[ni + 1];
          const nb = srcData[ni + 2];
          const dBgSq = colorDistSq(nr, ng, nb, bgR, bgG, bgB);
          if (dBgSq <= tolSq) {
            const dStepSq = colorDistSq(nr, ng, nb, pr, pg, pb);
            if (!(dStepSq > edgeProtectSq && dBgSq > tolBarrierSq)) {
              bgMask[np] = 1;
              queue[tail++] = np;
            }
          }
        }
      }
    }

    if (y > 0) {
      const np = p - width;
      if (bgMask[np] === 0) {
        const ni = np * 4;
        if (srcData[ni + 3] < 16) {
          bgMask[np] = 1;
          queue[tail++] = np;
        } else {
          const nr = srcData[ni];
          const ng = srcData[ni + 1];
          const nb = srcData[ni + 2];
          const dBgSq = colorDistSq(nr, ng, nb, bgR, bgG, bgB);
          if (dBgSq <= tolSq) {
            const dStepSq = colorDistSq(nr, ng, nb, pr, pg, pb);
            if (!(dStepSq > edgeProtectSq && dBgSq > tolBarrierSq)) {
              bgMask[np] = 1;
              queue[tail++] = np;
            }
          }
        }
      }
    }

    if (y < hMinus1) {
      const np = p + width;
      if (bgMask[np] === 0) {
        const ni = np * 4;
        if (srcData[ni + 3] < 16) {
          bgMask[np] = 1;
          queue[tail++] = np;
        } else {
          const nr = srcData[ni];
          const ng = srcData[ni + 1];
          const nb = srcData[ni + 2];
          const dBgSq = colorDistSq(nr, ng, nb, bgR, bgG, bgB);
          if (dBgSq <= tolSq) {
            const dStepSq = colorDistSq(nr, ng, nb, pr, pg, pb);
            if (!(dStepSq > edgeProtectSq && dBgSq > tolBarrierSq)) {
              bgMask[np] = 1;
              queue[tail++] = np;
            }
          }
        }
      }
    }
  }

  // Clear confirmed background pixels (we already have them in queue[0..tail])
  const removedPixels = tail;
  for (let q = 0; q < tail; q += 1) {
    out[queue[q] * 4 + 3] = 0;
  }

  // Anti-aliased halo feathering strictly on boundary pixels touching the removed background
  if (feather > 0 && tail > 0) {
    const softBand = tol + feather * 1.9;
    const softBandSq = softBand * softBand;
    const denom = Math.max(1, softBand - tol * 0.25);
    const pass0PromoteMax = tol + feather * 0.6;
    const pass0PromoteMaxSq = pass0PromoteMax * pass0PromoteMax;

    // Collect pass-0 boundary ring from the already-visited background queue (O(removed), zero full-image scan)
    const ring0: number[] = [];
    for (let q = 0; q < tail; q += 1) {
      const p = queue[q];
      const x = p % width;
      const y = (p - x) / width;
      if (x > 0 && bgMask[p - 1] === 0) {
        bgMask[p - 1] = 2;
        ring0.push(p - 1);
      }
      if (x < wMinus1 && bgMask[p + 1] === 0) {
        bgMask[p + 1] = 2;
        ring0.push(p + 1);
      }
      if (y > 0 && bgMask[p - width] === 0) {
        bgMask[p - width] = 2;
        ring0.push(p - width);
      }
      if (y < hMinus1 && bgMask[p + width] === 0) {
        bgMask[p + width] = 2;
        ring0.push(p + width);
      }
    }

    const promoted: number[] = [];
    for (let k = 0; k < ring0.length; k += 1) {
      const p = ring0[k];
      const i = p * 4;
      const alpha = out[i + 3];
      if (alpha === 0) continue;

      const r = srcData[i];
      const g = srcData[i + 1];
      const b = srcData[i + 2];
      const dSq = colorDistSq(r, g, b, bgR, bgG, bgB);
      if (dSq > softBandSq) continue;

      const d = Math.sqrt(dSq);
      const norm = Math.max(0, Math.min(1, (d - tol * 0.25) / denom));
      const newAlphaFactor = 0.15 + 0.85 * norm * norm;
      const finalAlpha = Math.round(alpha * Math.min(1, newAlphaFactor));

      const aRatio = Math.max(0.18, finalAlpha / 255);
      const unR = (r - (1 - aRatio) * bgR) / aRatio;
      const unG = (g - (1 - aRatio) * bgG) / aRatio;
      const unB = (b - (1 - aRatio) * bgB) / aRatio;

      out[i] = Math.max(0, Math.min(255, Math.round(unR * 0.65 + r * 0.35)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(unG * 0.65 + g * 0.35)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(unB * 0.65 + b * 0.35)));
      out[i + 3] = finalAlpha;

      if (dSq <= pass0PromoteMaxSq) {
        promoted.push(p);
      }
    }

    if (promoted.length > 0) {
      const ring1: number[] = [];
      for (let k = 0; k < promoted.length; k += 1) {
        const p = promoted[k];
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0 && bgMask[p - 1] === 0) {
          bgMask[p - 1] = 3;
          ring1.push(p - 1);
        }
        if (x < wMinus1 && bgMask[p + 1] === 0) {
          bgMask[p + 1] = 3;
          ring1.push(p + 1);
        }
        if (y > 0 && bgMask[p - width] === 0) {
          bgMask[p - width] = 3;
          ring1.push(p - width);
        }
        if (y < hMinus1 && bgMask[p + width] === 0) {
          bgMask[p + width] = 3;
          ring1.push(p + width);
        }
      }

      for (let k = 0; k < ring1.length; k += 1) {
        const p = ring1[k];
        const i = p * 4;
        const alpha = out[i + 3];
        if (alpha === 0) continue;

        const r = srcData[i];
        const g = srcData[i + 1];
        const b = srcData[i + 2];
        const dSq = colorDistSq(r, g, b, bgR, bgG, bgB);
        if (dSq > softBandSq) continue;

        const d = Math.sqrt(dSq);
        const norm = Math.max(0, Math.min(1, (d - tol * 0.25) / denom));
        const newAlphaFactor = 0.45 + 0.55 * norm * norm;
        const finalAlpha = Math.round(alpha * Math.min(1, newAlphaFactor));

        const aRatio = Math.max(0.18, finalAlpha / 255);
        const unR = (r - (1 - aRatio) * bgR) / aRatio;
        const unG = (g - (1 - aRatio) * bgG) / aRatio;
        const unB = (b - (1 - aRatio) * bgB) / aRatio;

        out[i] = Math.max(0, Math.min(255, Math.round(unR * 0.65 + r * 0.35)));
        out[i + 1] = Math.max(0, Math.min(255, Math.round(unG * 0.65 + g * 0.35)));
        out[i + 2] = Math.max(0, Math.min(255, Math.round(unB * 0.65 + b * 0.35)));
        out[i + 3] = finalAlpha;
      }
    }
  }

  return {
    data: out,
    stats: {
      bgColor: bg,
      removedPixels,
      totalPixels: total,
      removedRatio: total > 0 ? removedPixels / total : 0,
    },
  };
}

export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 16,
): TrimBounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (data[(row + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function renderCutoutToTrimmedCanvas(
  sourceCanvas: HTMLCanvasElement,
  options: {
    autoTrim: boolean;
    paddingRatio?: number;
    maxDimension?: number;
    pixelData?: Uint8ClampedArray;
    targetCanvas?: HTMLCanvasElement;
  },
): HTMLCanvasElement {
  const maxDim = options.maxDimension ?? 1200;
  let bounds: TrimBounds | null = null;

  if (options.autoTrim) {
    if (options.pixelData) {
      bounds = findOpaqueBounds(options.pixelData, sourceCanvas.width, sourceCanvas.height);
    } else {
      const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return sourceCanvas;
      const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
      bounds = findOpaqueBounds(imgData.data, sourceCanvas.width, sourceCanvas.height);
    }
  }

  const sx = bounds ? bounds.x : 0;
  const sy = bounds ? bounds.y : 0;
  const sw = bounds ? bounds.width : sourceCanvas.width;
  const sh = bounds ? bounds.height : sourceCanvas.height;

  const padRatio = options.autoTrim ? (options.paddingRatio ?? 0.06) : 0;
  const targetMax = Math.min(maxDim, Math.max(sw, sh));
  const scale = targetMax / Math.max(sw, sh);
  const drawW = Math.max(1, Math.round(sw * scale));
  const drawH = Math.max(1, Math.round(sh * scale));
  const padX = Math.round(Math.max(drawW, drawH) * padRatio);
  const padY = Math.round(Math.max(drawW, drawH) * padRatio);
  const outW = drawW + padX * 2;
  const outH = drawH + padY * 2;

  const out = options.targetCanvas ?? document.createElement('canvas');
  if (out.width !== outW) out.width = outW;
  if (out.height !== outH) out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return sourceCanvas;
  octx.clearRect(0, 0, outW, outH);
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(sourceCanvas, sx, sy, sw, sh, padX, padY, drawW, drawH);
  return out;
}
