import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildAiCatalogManifest,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildMerchantFeedXml,
  buildRobotsTxt,
  renderRouteSeoHtml,
} from '../server/seo.ts';
import {
  getSearchIndexStatus,
  rebuildAllSearchArtifacts,
  setSearchAutoSyncEnabled,
} from '../server/searchIndex.ts';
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
  assert.match(serverSrc, /buildRobotsTxt\(/);
  assert.match(serverSrc, /buildMerchantFeedXml\(/);
  assert.match(serverSrc, /app\.get\('\/llms-full\.txt'/);
  assert.match(serverSrc, /app\.get\(\['\/ai-catalog\.json',\s*'\/\.well-known\/ard\.json'\]/);
  assert.match(serverSrc, /app\.get\('\/\.well-known\/ai-catalog\.json'/);

  const robots = buildRobotsTxt({
    baseUrl: 'https://energocomfort.shop',
    lastUpdatedIso: '2026-12-25T10:00:00.000Z',
  });
  assert.match(robots, /User-agent: Claude-SearchBot/);
  assert.match(robots, /User-agent: Applebot-Extended/);
  assert.match(robots, /# Agentmap: https:\/\/energocomfort\.shop\/\.well-known\/ard\.json/);
  assert.match(robots, /# LLMs-Full: https:\/\/energocomfort\.shop\/llms-full\.txt/);
  assert.match(robots, /# Merchant-Feed: https:\/\/energocomfort\.shop\/feed\.xml/);
  assert.match(robots, /# Last-Updated: 2026-12-25/);
});

test('updated UA and RU product descriptions flow into llms-full.txt, merchant feed, and SSR HTML', () => {
  const bilingualProduct: Product = {
    ...sampleProducts[0],
    id: 'deye-bilingual',
    description: 'Оновлений український опис з функцією безперебійного живлення.',
    descriptionRu: 'Обновленное русское описание с чистой синусоидой и поддержкой BMS.',
  };
  const ruOnlyProduct: Product = {
    ...sampleProducts[0],
    id: 'solax-ru-only',
    sku: '20001',
    title: 'Інвертор SolaX 10 кВт',
    brand: 'SolaX',
    description: '',
    descriptionRu: 'Только русское описание инвертора для резервного питания дома.',
  };

  const full = buildLlmsFullTxt({
    baseUrl: 'https://energocomfort.shop',
    products: [bilingualProduct, ruOnlyProduct],
    usdUahRate: 42,
    lastUpdatedIso: '2026-12-25T12:00:00.000Z',
  });
  assert.match(full, /UA descriptions: 1, RU descriptions: 2/);
  assert.match(full, /Опис \(UA\): Оновлений український опис/);
  assert.match(full, /Описание \(RU\): Обновленное русское описание/);
  assert.match(full, /Last Updated: 2026-12-25/);

  const feed = buildMerchantFeedXml({
    baseUrl: 'https://energocomfort.shop',
    products: [bilingualProduct, ruOnlyProduct],
    usdUahRate: 42,
  });
  assert.match(feed, /Оновлений український опис/);
  assert.match(feed, /Только русское описание инвертора/);

  const template = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf-8');
  const ssrHtml = renderRouteSeoHtml({
    template,
    baseUrl: 'https://energocomfort.shop',
    rawPath: '/shop/deye-bilingual',
    product: bilingualProduct,
    usdUahRate: 42,
  });
  assert.match(ssrHtml, /Оновлений український опис/);
  assert.match(ssrHtml, /lang="ru".*Обновленное русское описание/);
});

test('rebuildAllSearchArtifacts warms all 7 search artifacts and tracks auto-sync toggle in memory mode', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    await setSearchAutoSyncEnabled(false);
    const before = await getSearchIndexStatus({ baseUrl: 'https://energocomfort.shop' });
    assert.equal(before.autoSyncEnabled, false);

    await setSearchAutoSyncEnabled(true);
    const rebuilt = await rebuildAllSearchArtifacts({
      baseUrl: 'https://energocomfort.shop',
      trigger: 'manual',
    });
    assert.equal(rebuilt.autoSyncEnabled, true);
    assert.equal(rebuilt.lastTrigger, 'manual');
    assert.ok(rebuilt.lastRebuiltAt);
    assert.ok(rebuilt.stats.visibleProducts > 0);
    assert.deepEqual(
      rebuilt.files.map((f) => f.id),
      ['robots', 'sitemap', 'feed', 'llms', 'llms-full', 'ard', 'ssr'],
    );
    assert.ok(rebuilt.files.every((f) => f.warmed && f.sizeBytes > 0 && f.etag.startsWith('W/"')));
  } finally {
    if (prevDbUrl !== undefined) {
      process.env.DATABASE_URL = prevDbUrl;
    }
  }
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

test('buildMerchantFeedXml strips emojis, infers real brands, avoids mid-word cuts, and guards anomalous sale prices', () => {
  const longText = `Детальний технічний опис панелі ${'високоефективний модуль N-Type TOPCon '.repeat(50)}кінець`;
  const testItems: Product[] = [
    {
      id: 'panel-ja',
      sku: '3873',
      title: '☀️ Сонячна панель JA Solar JAM54D40-470/LR (470 Вт)',
      cat: 'panels',
      brand: 'Energo Comfort',
      price: 90,
      oldPrice: 0,
      inStock: true,
      statusLabel: 'В наявності',
      img: '/assets/products/ja.webp',
      description: longText,
      specs: [['Потужність', '470 Вт']],
      rawCats: ['Сонячні панелі'],
      sourceUrl: 'https://energocomfort.shop/shop/panel-ja',
      isKit: false,
    },
    {
      id: 'inv-anomaly',
      sku: '7412',
      title: 'Мережевий інвертор SolaX Power X3-PRO-20K-G2 (20 кВт)',
      cat: 'inverters',
      brand: 'SolaX',
      price: 24,
      oldPrice: 1204,
      inStock: true,
      statusLabel: 'В наявності',
      img: '/assets/products/solax.webp',
      description: 'Трифазний мережевий інвертор SolaX 20 кВт.',
      specs: [['Потужність', '20 кВт']],
      rawCats: ['Інвертори'],
      sourceUrl: 'https://energocomfort.shop/shop/inv-anomaly',
      isKit: false,
    },
    {
      id: 'kit-valid-sale',
      sku: '8055',
      title: '☀️ Готове рішення SolaX Power 5 кВт + 5.3 кВт*год',
      cat: 'kits',
      brand: 'SolaX',
      price: 2499,
      oldPrice: 2999,
      inStock: true,
      statusLabel: 'В наявності',
      img: '/assets/products/kit.webp',
      description: 'Комплект резервного живлення SolaX 5 кВт.',
      specs: [['Потужність', '5 кВт']],
      rawCats: ['Готові рішення'],
      sourceUrl: 'https://energocomfort.shop/shop/kit-valid-sale',
      isKit: true,
    },
  ];

  const feed = buildMerchantFeedXml({
    baseUrl: 'https://energocomfort.shop',
    products: testItems,
    usdUahRate: 45,
  });

  assert.doesNotMatch(feed, /☀️/);
  assert.match(feed, /<g:brand>JA Solar<\/g:brand>/);
  assert.doesNotMatch(feed, /<g:brand>Energo Comfort<\/g:brand>/);
  assert.match(feed, /кінець<\/g:description>/); // No 1000-char mid-word truncation
  // Anomalous sale (24 / 1204 < 0.35): omits g:sale_price, keeps regular price 1204 * 45 = 54180 UAH
  assert.match(feed, /<g:price>54180 UAH<\/g:price>/);
  assert.doesNotMatch(feed, /<g:sale_price>1080 UAH<\/g:sale_price>/);
  // Valid sale (2499 / 2999 = 0.833): keeps both g:price and g:sale_price
  assert.match(feed, /<g:price>134955 UAH<\/g:price>/);
  assert.match(feed, /<g:sale_price>112455 UAH<\/g:sale_price>/);

  const full = buildLlmsFullTxt({
    baseUrl: 'https://energocomfort.shop',
    products: testItems,
    usdUahRate: 45,
  });
  assert.doesNotMatch(full, /☀️/);
  assert.match(full, /\| Brand: JA Solar \|/);
});

