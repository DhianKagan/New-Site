import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findOpaqueBounds,
  removeBackgroundEdgeFlood,
  sampleCornerBackgroundColor,
} from '../src/lib/backgroundRemoval.ts';

function fillRect(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  for (let y = y0; y < y0 + rh; y += 1) {
    for (let x = x0; x < x0 + rw; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
}

test('removeBackgroundEdgeFlood removes outer white background while preserving WHITE inverter casing', () => {
  const w = 20;
  const h = 20;
  const buf = new Uint8ClampedArray(w * h * 4);
  // Fill entire image pure white
  fillRect(buf, w, 0, 0, w, h, 255, 255, 255);
  // Draw dark border of an inverter box (x: 4..15, y: 4..15)
  fillRect(buf, w, 4, 4, 12, 12, 60, 70, 85);
  // Fill interior of the inverter box PURE WHITE (must stay solid opaque!)
  fillRect(buf, w, 5, 5, 10, 10, 255, 255, 255);

  const bg = sampleCornerBackgroundColor(buf, w, h);
  assert.deepEqual(bg, { r: 255, g: 255, b: 255 });

  const { data, stats } = removeBackgroundEdgeFlood(buf, w, h, {
    tolerance: 24,
    feather: 12,
    edgeProtect: 14,
  });

  // Outer corner must be transparent
  assert.equal(data[(0 * w + 0) * 4 + 3], 0);
  assert.equal(data[(2 * w + 2) * 4 + 3], 0);

  // Dark bezel must remain solid
  assert.ok(data[(4 * w + 6) * 4 + 3] >= 240);

  // White interior of inverter casing MUST remain 100% opaque!
  assert.equal(data[(10 * w + 10) * 4 + 3], 255);
  assert.ok(stats.removedPixels > 200);

  const bounds = findOpaqueBounds(data, w, h);
  assert.ok(bounds);
  assert.equal(bounds.x, 4);
  assert.equal(bounds.y, 4);
  assert.equal(bounds.width, 12);
  assert.equal(bounds.height, 12);
});

test('extraSeeds removes an enclosed white pocket when clicked', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  fillRect(buf, w, 0, 0, w, h, 255, 255, 255);
  // Dark frame with an enclosed white hole inside
  fillRect(buf, w, 3, 3, 10, 10, 40, 40, 40);
  fillRect(buf, w, 6, 6, 4, 4, 255, 255, 255);

  const withoutSeed = removeBackgroundEdgeFlood(buf, w, h, {
    tolerance: 20,
    feather: 0,
    edgeProtect: 14,
  });
  assert.equal(withoutSeed.data[(7 * w + 7) * 4 + 3], 255);

  const withSeed = removeBackgroundEdgeFlood(buf, w, h, {
    tolerance: 20,
    feather: 0,
    edgeProtect: 14,
    extraSeeds: [{ x: 7 / 15, y: 7 / 15 }],
  });
  assert.equal(withSeed.data[(7 * w + 7) * 4 + 3], 0);
  // Dark frame stays opaque
  assert.equal(withSeed.data[(4 * w + 4) * 4 + 3], 255);
});
