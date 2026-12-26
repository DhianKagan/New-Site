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

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db);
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
 * + smooth anti-aliased fringe un-matting so WHITE inverter/battery casings
 * surrounded by even subtle borders remain completely solid opaque.
 */
export function removeBackgroundEdgeFlood(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  options: BgRemovalOptions,
): { data: Uint8ClampedArray; stats: BgRemovalStats } {
  const total = width * height;
  const out = new Uint8ClampedArray(srcData);
  const bg = options.bgColor ?? sampleCornerBackgroundColor(srcData, width, height);
  const tol = Math.max(1, Math.min(120, options.tolerance));
  const feather = Math.max(0, Math.min(60, options.feather));
  const edgeProtect = Math.max(2, Math.min(100, options.edgeProtect));

  // Precompute mask: 0 = keep, 1 = visited background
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
    const d = colorDist(srcData[i], srcData[i + 1], srcData[i + 2], bg.r, bg.g, bg.b);
    const limit = allowSlightlyHigher ? tol * 1.15 : tol;
    if (d <= limit) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed from all 4 outer borders
  for (let x = 0; x < width; x += 1) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  // Seed from user-clicked extra pockets (e.g. trapped white handle holes)
  if (options.extraSeeds && options.extraSeeds.length > 0) {
    for (const s of options.extraSeeds) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(s.x * (width - 1))));
      const sy = Math.max(0, Math.min(height - 1, Math.round(s.y * (height - 1))));
      const sp = sy * width + sx;
      const si = sp * 4;
      // Allow clicking a slightly shaded white pocket and flooding using its local tint if close to bg
      const sd = colorDist(srcData[si], srcData[si + 1], srcData[si + 2], bg.r, bg.g, bg.b);
      if (sd <= Math.max(tol * 2.2, 48)) {
        bgMask[sp] = 1;
        queue[tail++] = sp;
      } else {
        trySeed(sx, sy, true);
      }
    }
  }

  // BFS flood-fill (4-connected prevents leaking diagonally through 1px dark outlines)
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    const pi = p * 4;
    const pr = srcData[pi];
    const pg = srcData[pi + 1];
    const pb = srcData[pi + 2];

    const checkNeighbor = (nx: number, ny: number) => {
      const np = ny * width + nx;
      if (bgMask[np] === 1) return;
      const ni = np * 4;
      if (srcData[ni + 3] < 16) {
        bgMask[np] = 1;
        queue[tail++] = np;
        return;
      }
      const nr = srcData[ni];
      const ng = srcData[ni + 1];
      const nb = srcData[ni + 2];
      const dBg = colorDist(nr, ng, nb, bg.r, bg.g, bg.b);
      if (dBg > tol) return;
      // Barrier check: stop crossing a subtle edge (protects white inverter housings)
      const dStep = colorDist(nr, ng, nb, pr, pg, pb);
      if (dStep > edgeProtect && dBg > tol * 0.35) return;
      bgMask[np] = 1;
      queue[tail++] = np;
    };

    if (x > 0) checkNeighbor(x - 1, y);
    if (x + 1 < width) checkNeighbor(x + 1, y);
    if (y > 0) checkNeighbor(x, y - 1);
    if (y + 1 < height) checkNeighbor(x, y + 1);
  }

  // Clear confirmed background pixels
  let removedPixels = 0;
  for (let p = 0; p < total; p += 1) {
    if (bgMask[p] === 1) {
      out[p * 4 + 3] = 0;
      removedPixels += 1;
    }
  }

  // Anti-aliased halo feathering & background un-matting (up to 2px boundary band)
  if (feather > 0) {
    const softBand = tol + feather * 1.9;
    let boundary = new Uint8Array(bgMask);

    for (let pass = 0; pass < 2; pass += 1) {
      const nextBoundary = new Uint8Array(boundary);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const p = y * width + x;
          if (boundary[p] === 1) continue;
          const touchesBg =
            (x > 0 && boundary[p - 1] === 1) ||
            (x + 1 < width && boundary[p + 1] === 1) ||
            (y > 0 && boundary[p - width] === 1) ||
            (y + 1 < height && boundary[p + width] === 1);
          if (!touchesBg) continue;

          const i = p * 4;
          const alpha = out[i + 3];
          if (alpha === 0) continue;

          const r = srcData[i];
          const g = srcData[i + 1];
          const b = srcData[i + 2];
          const d = colorDist(r, g, b, bg.r, bg.g, bg.b);

          if (d <= softBand) {
            const rampBase = pass === 0 ? 0.15 : 0.45;
            const norm = Math.max(0, Math.min(1, (d - tol * 0.25) / Math.max(1, softBand - tol * 0.25)));
            const newAlphaFactor = rampBase + (1 - rampBase) * norm * norm;
            const finalAlpha = Math.round(alpha * Math.min(1, newAlphaFactor));

            // Decontaminate white fringe so cutout has no glowing halo on dark/branded backdrops
            const aRatio = Math.max(0.18, finalAlpha / 255);
            const unR = (r - (1 - aRatio) * bg.r) / aRatio;
            const unG = (g - (1 - aRatio) * bg.g) / aRatio;
            const unB = (b - (1 - aRatio) * bg.b) / aRatio;

            out[i] = Math.max(0, Math.min(255, Math.round(unR * 0.65 + r * 0.35)));
            out[i + 1] = Math.max(0, Math.min(255, Math.round(unG * 0.65 + g * 0.35)));
            out[i + 2] = Math.max(0, Math.min(255, Math.round(unB * 0.65 + b * 0.35)));
            out[i + 3] = finalAlpha;
            if (pass === 0 && d <= tol + feather * 0.6) {
              nextBoundary[p] = 1;
            }
          }
        }
      }
      boundary = nextBoundary;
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
  options: { autoTrim: boolean; paddingRatio?: number; maxDimension?: number },
): HTMLCanvasElement {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return sourceCanvas;
  const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const maxDim = options.maxDimension ?? 1200;

  const bounds = options.autoTrim
    ? findOpaqueBounds(imgData.data, sourceCanvas.width, sourceCanvas.height)
    : null;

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

  const out = document.createElement('canvas');
  out.width = drawW + padX * 2;
  out.height = drawH + padY * 2;
  const octx = out.getContext('2d');
  if (!octx) return sourceCanvas;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(sourceCanvas, sx, sy, sw, sh, padX, padY, drawW, drawH);
  return out;
}
