import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import appliancesData from '../src/data/appliances.json' with { type: 'json' };
import {
  buildCatalogCacheKey,
  buildRedisHttpCacheKey,
  CATALOG_CACHE_TTL_MS,
  getCachedCatalogEntry,
  getCachedProductEntry,
  getInMemoryCacheStats,
  invalidateAllPublicCaches,
  invalidateCatalogCache,
  setCachedCatalogEntry,
  setCachedProductEntry,
} from '../server/cache.ts';
import { buildCompressedAssetIndex, resolvePrecompressedStaticHit } from '../server/staticAssets.ts';
import { serializeSsrInitialState } from '../server/seo.ts';
import { readSsrInitialState, SSR_INITIAL_STATE_SCRIPT_ID } from '../src/lib/ssrHydration.ts';
import { shouldPrefetchChunks } from '../src/lib/prefetchChunks.ts';

test('appliances.json contains pre-migrated Excel appliance tables and engineering rules', () => {
  assert.equal(appliancesData.rules.inverterIdleWhPerHour['1'], 45);
  assert.equal(appliancesData.rules.inverterIdleWhPerHour['3'], 80);
  assert.equal(appliancesData.rules.singlePhaseLimitW, 5500);
  assert.equal(appliancesData.rules.threePhasePerPhaseLimitW, 3300);
  assert.equal(appliancesData.batteryTiers.length, 5);
  assert.equal(appliancesData.continuousAppliances.length, 20);
  assert.equal(appliancesData.shortCycleAppliances.length, 12);
});

test('server/cache.ts enforces 15-minute TTL, Redis L2 key hashing, and invalidation', () => {
  assert.equal(CATALOG_CACHE_TTL_MS, 15 * 60 * 1000);
  invalidateAllPublicCaches();

  const key = buildCatalogCacheKey({ cat: 'kits', brand: 'Deye' });
  setCachedCatalogEntry(key, {
    etag: 'W/"test1"',
    body: '{"items":[]}',
    contentType: 'application/json; charset=utf-8',
    cachedAt: Date.now(),
  });
  setCachedProductEntry('deye-sun-6k', {
    etag: 'W/"test2"',
    body: '{"product":{"id":"deye-sun-6k"}}',
    contentType: 'application/json; charset=utf-8',
    cachedAt: Date.now(),
  });

  assert.equal(getCachedCatalogEntry(key)?.etag, 'W/"test1"');
  assert.equal(getCachedProductEntry('deye-sun-6k')?.etag, 'W/"test2"');

  const redisKey1 = buildRedisHttpCacheKey('3', 'catalog', key);
  const redisKey2 = buildRedisHttpCacheKey('4', 'catalog', key);
  assert.match(redisKey1, /^ec:v1:http:3:catalog:[a-f0-9]{20}$/);
  assert.notEqual(redisKey1, redisKey2);

  const stats = getInMemoryCacheStats();
  assert.equal(stats.ttlMs, CATALOG_CACHE_TTL_MS);
  assert.equal(typeof stats.redisL2Enabled, 'boolean');

  invalidateCatalogCache();
  assert.equal(getCachedCatalogEntry(key), undefined);
  assert.equal(getCachedProductEntry('deye-sun-6k'), undefined);
});

test('vite.config.ts and server.ts configure dual Brotli/gzip precompression, O(1) static index, and esnext build', () => {
  const viteConfig = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.match(viteConfig, /vite-plugin-compression2/);
  assert.match(viteConfig, /brotliCompress/);
  assert.match(viteConfig, /'gzip'/);
  assert.match(viteConfig, /target:\s*'esnext'/);
  assert.match(viteConfig, /minify:\s*'esbuild'/);
  assert.match(viteConfig, /drizzle-vendor/);
  assert.match(viteConfig, /cacheName:\s*'local-fonts-cache'/);
  assert.ok(viteConfig.includes('/^\\/fonts\\/.*\\.woff2$/i'));
  assert.doesNotMatch(viteConfig, /fonts\.googleapis\.com/);

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /createBrotliStaticMiddleware/);
  assert.match(serverSrc, /buildCompressedAssetIndex/);
  assert.match(serverSrc, /resolvePrecompressedStaticHit/);
  assert.match(serverSrc, /Content-Encoding.*br.*gzip/);
  assert.match(serverSrc, /public,\s*max-age=31536000,\s*immutable/);
});

test('server/staticAssets.ts builds O(1) compressed asset map and resolves br/gzip safely', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-static-idx-'));
  try {
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'app.js'), 'console.log(1);');
    fs.writeFileSync(path.join(assetsDir, 'app.js.br'), 'br-bytes');
    fs.writeFileSync(path.join(assetsDir, 'app.js.gz'), 'gz-bytes');
    fs.writeFileSync(path.join(assetsDir, 'onlygz.css.gz'), 'gz-only');

    const index = buildCompressedAssetIndex(tmpDir);
    assert.equal(index.size, 2);

    const brHit = resolvePrecompressedStaticHit(index, '/assets/app.js', 'gzip, deflate, br');
    assert.equal(brHit?.encoding, 'br');
    assert.equal(brHit?.urlPath, '/assets/app.js');

    const gzHit = resolvePrecompressedStaticHit(index, 'assets/app.js', 'gzip, deflate');
    assert.equal(gzHit?.encoding, 'gzip');

    const gzOnlyHit = resolvePrecompressedStaticHit(index, '/assets/onlygz.css', 'br, gzip');
    assert.equal(gzOnlyHit?.encoding, 'gzip');

    assert.equal(resolvePrecompressedStaticHit(index, '/../etc/passwd', 'br, gzip'), null);
    assert.equal(resolvePrecompressedStaticHit(index, '/.hidden', 'br, gzip'), null);
    assert.equal(resolvePrecompressedStaticHit(index, '/assets/app.js', 'identity'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SSR initial state serializes XSS-safely and hydrates cleanly', () => {
  const serialized = serializeSsrInitialState({
    products: [
      {
        id: 'deye-test',
        sku: 'DEYE-1',
        title: 'Deye </script><script>alert(1)</script>',
        cat: 'inverters',
        rawCats: ['inverters'],
        brand: 'Deye',
        isKit: false,
        price: 1200,
        oldPrice: 0,
        inStock: true,
        statusLabel: 'в наявності',
        img: '/assets/products/test.webp',
        specs: [],
        description: '',
        sourceUrl: '',
      },
    ],
    projects: [],
    usdUahRate: 41.5,
  });
  assert.doesNotMatch(serialized, /<\/script>/i);
  assert.match(serialized, /\\u003c\/script\\u003e/);

  const hydrated = readSsrInitialState({
    getElementById: (id: string) =>
      id === SSR_INITIAL_STATE_SCRIPT_ID
        ? ({ textContent: serialized.replace(/\\u003c/g, '\\u003c') } as unknown as HTMLElement)
        : null,
  });
  assert.equal(hydrated?.usdUahRate, 41.5);
  assert.equal(hydrated?.products[0]?.id, 'deye-test');
});

test('shouldPrefetchChunks respects SSR absence, Save-Data, and slow 2G connections', () => {
  assert.equal(shouldPrefetchChunks({ connection: { effectiveType: '4g' } }), false);
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {};
  try {
    assert.equal(shouldPrefetchChunks({ connection: { saveData: true, effectiveType: '4g' } }), false);
    assert.equal(shouldPrefetchChunks({ connection: { saveData: false, effectiveType: '2g' } }), false);
    assert.equal(shouldPrefetchChunks({ connection: { saveData: false, effectiveType: 'slow-2g' } }), false);
    assert.equal(shouldPrefetchChunks({ connection: { saveData: false, effectiveType: '4g' } }), true);
    assert.equal(shouldPrefetchChunks(null), true);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('self-hosted fonts, WebP hero preload, and Postgres B-tree index migration exist on disk', () => {
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(
    indexHtml,
    /<link\s+rel="preload"\s+as="image"\s+href="\/assets\/energocomfort\/sto_110kw\.jpg\.webp"[^>]*fetchpriority="high"/i,
  );
  assert.equal(
    fs.existsSync(path.join(process.cwd(), 'public/assets/energocomfort/sto_110kw.jpg.webp')),
    true,
  );

  const indexCss = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
  const fontRefs = [...indexCss.matchAll(/url\(['"]?(\/fonts\/[^)'"]+\.woff2)['"]?\)/g)].map((m) => m[1]);
  assert.ok(fontRefs.length >= 12, `Expected self-hosted woff2 font rules, found ${fontRefs.length}`);
  for (const relFont of fontRefs) {
    assert.equal(fs.existsSync(path.join(process.cwd(), 'public', relFont.slice(1))), true, `Missing ${relFont}`);
  }

  const schemaSrc = fs.readFileSync(path.join(process.cwd(), 'server/schema.ts'), 'utf8');
  const migrationSql = fs.readFileSync(path.join(process.cwd(), 'drizzle/0001_dusty_starhawk.sql'), 'utf8');
  for (const idxName of [
    'idx_products_cat_kit_stock',
    'idx_products_brand',
    'idx_deals_stage_created',
    'idx_deals_customer_id',
    'idx_tasks_status_due',
    'idx_tasks_deal_id',
    'idx_analytics_events_created',
  ]) {
    assert.match(schemaSrc, new RegExp(idxName));
    assert.match(migrationSql, new RegExp(idxName));
  }
});
