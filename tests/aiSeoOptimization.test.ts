import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildAiCatalogManifest, buildLlmsFullTxt, buildLlmsTxt } from '../server/seo.ts';
import type { Product } from '../src/types.ts';

const sampleProducts: Product[] = [
  {
    id: 'deye-sun-6k',
    sku: '10006',
    title: 'Гібридний інвертор Deye 6 кВт',
    brand: 'Deye',
    cat: 'inverters',
    rawCats: ['Інвертори'],
    isKit: false,
    price: 1150,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '/assets/products/deye-6k.png',
    specs: [
      ['Потужність', '6 кВт'],
      ['Фази', '1 фаза'],
    ],
    description: 'Надійний гібридний інвертор для будинку та квартири.',
    sourceUrl: 'https://energocomfort.shop/shop/deye-sun-6k',
  },
];

test('buildLlmsTxt and buildLlmsFullTxt generate complete AI-search markdown with live catalog and projects', () => {
  const llms = buildLlmsTxt({
    baseUrl: 'https://energocomfort.shop',
    products: sampleProducts,
    usdUahRate: 42,
  });

  assert.match(llms, /# Energo Comfort/);
  assert.match(llms, /Full AI Knowledge Base: https:\/\/energocomfort\.shop\/llms-full\.txt/);
  assert.match(llms, /Active Commercial Rate \(USD\/UAH\): 42\.00/);
  assert.match(llms, /https:\/\/energocomfort\.shop\/shop\?cat=inverters/);
  assert.match(llms, /SKU 10006/);
  assert.match(llms, /IEC 62446-1/);

  const full = buildLlmsFullTxt({
    baseUrl: 'https://energocomfort.shop',
    products: sampleProducts,
    usdUahRate: 42,
  });

  assert.match(full, /## Full Equipment Catalog/);
  assert.match(full, /Гібридний інвертор Deye 6 кВт/);
  assert.match(full, /SKU: 10006/);
  assert.match(full, /48(?:\s|\u00a0)300 ₴/);
  assert.match(full, /## Verified Completed Projects/);
  assert.match(full, /СТО для вантажного транспорту/);
  assert.match(full, /## Storefront & Government 0% Financing FAQ/);
  assert.match(full, /Постанова КМУ №673/);
});

test('vite.config.ts excludes llms.txt and llms-full.txt from PWA navigation fallback', () => {
  const viteConfig = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf-8');
  assert.match(viteConfig, /llms\(\?:-full\)\?\\\.txt/);
});

test('3D visualizer modal and canvas are lazily loaded so Three.js stays split from the initial bundle', () => {
  const homeSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/HomeView.tsx'), 'utf-8');
  const calcSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/SolarSavingsCalculator.tsx'), 'utf-8');
  const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/System3DVisualizerModal.tsx'), 'utf-8');

  assert.doesNotMatch(homeSrc, /^import\s+\{\s*System3DVisualizerModal\s*\}\s+from\s+'/m);
  assert.match(homeSrc, /lazyWithRetry\(\s*\(\)\s*=>\s*import\('\.\/System3DVisualizerModal\.tsx'\)/);
  assert.match(homeSrc, /\{show3DModal\s*&&\s*\(/);

  assert.doesNotMatch(calcSrc, /^import\s+\{\s*System3DVisualizerModal\s*\}\s+from\s+'/m);
  assert.match(calcSrc, /lazyWithRetry\(\s*\(\)\s*=>\s*import\('\.\/System3DVisualizerModal\.tsx'\)/);

  assert.doesNotMatch(modalSrc, /^import\s+\{\s*System3DVisualizerCanvas\s*\}\s+from\s+'/m);
  assert.match(modalSrc, /lazyWithRetry\(\s*\(\)\s*=>\s*import\('\.\/System3DVisualizerCanvas\.tsx'\)/);
});

test('server.ts wires compression, expanded AI crawler rules in robots.txt, and llms-full.txt', () => {
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert.match(serverSrc, /import compression from 'compression'/);
  assert.match(serverSrc, /app\.use\(compression\(/);
  assert.match(serverSrc, /User-agent: Claude-SearchBot/);
  assert.match(serverSrc, /User-agent: Applebot-Extended/);
  assert.match(serverSrc, /# Agentmap:/);
  assert.match(serverSrc, /# LLMs-Full:/);
  assert.match(serverSrc, /app\.get\('\/llms-full\.txt'/);
  assert.match(serverSrc, /app\.get\(\['\/ai-catalog\.json',\s*'\/\.well-known\/ard\.json'\]/);
  assert.match(serverSrc, /app\.get\('\/\.well-known\/ai-catalog\.json'/);
});

test('buildAiCatalogManifest produces valid Agentic Resource Discovery (ARD) 1.0 JSON', () => {
  const manifest = buildAiCatalogManifest({
    baseUrl: 'https://energocomfort.shop',
    products: sampleProducts,
    usdUahRate: 42,
  });

  const roundTrip = JSON.parse(JSON.stringify(manifest)) as typeof manifest;
  assert.equal(roundTrip.specVersion, '1.0');
  assert.equal(roundTrip.host.displayName, 'Energo Comfort');
  assert.equal(roundTrip.host.documentationUrl, 'https://energocomfort.shop/llms.txt');
  assert.ok(roundTrip.entries.length >= 10);

  for (const entry of roundTrip.entries) {
    assert.match(entry.identifier, /^urn:air:energocomfort\.shop:[a-z0-9._-]+:[a-zA-Z0-9._-]+$/);
    assert.ok(entry.displayName.length > 0);
    assert.ok(
      [
        'application/ai-catalog+json',
        'application/ai-registry+json',
        'text/markdown; profile="urn:air:agent-skills"',
        'text/markdown',
      ].includes(entry.type),
      `Unexpected ARD entry type: ${entry.type}`,
    );
    assert.ok(entry.url.startsWith('https://energocomfort.shop/'));
    assert.ok(entry.description.length > 0);
    assert.ok(Array.isArray(entry.representativeQueries) && entry.representativeQueries.length >= 2);
  }

  const viteConfig = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf-8');
  assert.match(viteConfig, /ai-catalog\\\.json/);
  assert.match(viteConfig, /\\\.well-known/);
});
