import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import appliancesData from '../src/data/appliances.json' with { type: 'json' };
import {
  buildCatalogCacheKey,
  CATALOG_CACHE_TTL_MS,
  getCachedCatalogEntry,
  getCachedProductEntry,
  invalidateAllPublicCaches,
  invalidateCatalogCache,
  setCachedCatalogEntry,
  setCachedProductEntry,
} from '../server/cache.ts';

test('appliances.json contains pre-migrated Excel appliance tables and engineering rules', () => {
  assert.equal(appliancesData.rules.inverterIdleWhPerHour['1'], 45);
  assert.equal(appliancesData.rules.inverterIdleWhPerHour['3'], 80);
  assert.equal(appliancesData.rules.singlePhaseLimitW, 5500);
  assert.equal(appliancesData.rules.threePhasePerPhaseLimitW, 3300);
  assert.equal(appliancesData.batteryTiers.length, 5);
  assert.equal(appliancesData.continuousAppliances.length, 20);
  assert.equal(appliancesData.shortCycleAppliances.length, 12);
});

test('server/cache.ts enforces 15-minute TTL and invalidates catalog and product entries cleanly', () => {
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

  invalidateCatalogCache();
  assert.equal(getCachedCatalogEntry(key), undefined);
  assert.equal(getCachedProductEntry('deye-sun-6k'), undefined);
});

test('vite.config.ts and server.ts configure Brotli precompression, esbuild esnext, and immutable cache headers', () => {
  const viteConfig = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.match(viteConfig, /vite-plugin-compression2/);
  assert.match(viteConfig, /brotliCompress/);
  assert.match(viteConfig, /target:\s*'esnext'/);
  assert.match(viteConfig, /minify:\s*'esbuild'/);
  assert.match(viteConfig, /drizzle-vendor/);

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /createBrotliStaticMiddleware/);
  assert.match(serverSrc, /Content-Encoding',\s*'br'/);
  assert.match(serverSrc, /public,\s*max-age=31536000,\s*immutable/);
});
