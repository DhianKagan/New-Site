import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeBlockGradientPosition } from '../src/lib/dynamicGradient.ts';

test('computeBlockGradientPosition shifts gradient stops vertically from top to bottom of the viewport', () => {
  const viewport = { width: 1440, height: 900 };

  const topBlock = computeBlockGradientPosition({ top: 40, left: 100, width: 500, height: 260 }, viewport, 0);
  const midBlock = computeBlockGradientPosition({ top: 380, left: 100, width: 500, height: 260 }, viewport, 0);
  const bottomBlock = computeBlockGradientPosition({ top: 760, left: 100, width: 500, height: 260 }, viewport, 0);

  assert.ok(topBlock.yRatio < midBlock.yRatio);
  assert.ok(midBlock.yRatio < bottomBlock.yRatio);
  assert.match(topBlock.xPct, /^\d+\.\d%$/);
  assert.match(bottomBlock.yPct, /^\d+\.\d%$/);
});

test('computeBlockGradientPosition clamps offscreen coordinates and reacts horizontally across columns', () => {
  const viewport = { width: 1200, height: 800 };

  const above = computeBlockGradientPosition({ top: -500, left: 50, width: 300, height: 200 }, viewport, 120);
  const below = computeBlockGradientPosition({ top: 1400, left: 850, width: 300, height: 200 }, viewport, 120);

  assert.equal(above.yRatio, 0);
  assert.equal(below.yRatio, 1);
  assert.ok(below.xRatio > above.xRatio);
});

test('index.css and main.tsx wire Telegram-style dynamic gradients with reduced-motion fallback', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf-8');
  const mainTsx = fs.readFileSync(path.join(process.cwd(), 'src/main.tsx'), 'utf-8');

  assert.match(css, /\.ec-glass-sapphire[\s\S]*--ec-y:/);
  assert.match(css, /background-position:\s*0%\s*0%,\s*var\(--ec-x,[^)]+\)\s+var\(--ec-y,[^)]+\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(mainTsx, /initDynamicBlockGradients\(\)/);
});

test('popup modals use dynamic gradient surfaces and light blocks enforce high-contrast dark ink', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf-8');
  const dynamicGradientTs = fs.readFileSync(path.join(process.cwd(), 'src/lib/dynamicGradient.ts'), 'utf-8');

  assert.match(css, /@keyframes ecModalGradientFlow/);
  assert.match(css, /\.ec-modal-surface\s*\{[\s\S]*linear-gradient/);
  assert.match(css, /\.ec-modal-surface-dark\s*\{[\s\S]*linear-gradient/);
  assert.match(css, /\.ec-modal-header\s*\{/);
  assert.match(css, /--ink:\s*#020d1a;/);
  assert.match(css, /:is\(\.ec-banner,\s*\.ec-glass-plate,\s*\.ec-glass-card,\s*\.ec-modal-surface\)/);
  assert.match(dynamicGradientTs, /\.ec-modal-surface/);

  const modalFiles = [
    'src/components/LeadModal.tsx',
    'src/components/ProductModal.tsx',
    'src/components/QuickViewModal.tsx',
    'src/components/ProductPaybackModal.tsx',
    'src/components/CaseModal.tsx',
    'src/components/CompareModal.tsx',
    'src/components/CompareDetailsModal.tsx',
    'src/components/ExpandableDetailModal.tsx',
    'src/components/CartDrawer.tsx',
    'src/components/HomeView.tsx',
    'src/components/SolarSavingsCalculator.tsx',
    'src/components/PWAStatusUI.tsx',
    'src/components/ui/dialog.tsx',
    'src/components/System3DVisualizerModal.tsx',
    'src/components/crm/CreateDealModal.tsx',
    'src/components/crm/DealOrderDetailsModal.tsx',
  ];

  for (const relPath of modalFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf-8');
    assert.match(content, /ec-modal-surface(?:-dark)?/, `${relPath} should apply ec-modal-surface`);
  }
});

