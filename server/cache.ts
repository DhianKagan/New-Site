import crypto from 'node:crypto';
import { LRUCache } from 'lru-cache';
import type { Product, ProjectCase, SocialLinksConfig } from '../src/types.ts';
import { getRedisClient, isRedisConfigured, redisGetJson, redisSetJson } from './redis.ts';

export const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const SSR_CACHE_TTL_MS = 60 * 1000; // 1 minute
const REDIS_HTTP_GEN_KEY = 'ec:v1:http:gen';
const GEN_MEM_TTL_MS = 1_500;

export interface CachedHttpEntry {
  etag: string;
  body: string;
  contentType: string;
  cachedAt: number;
}

export interface CachedSsrSnapshot {
  products: Product[];
  projects: ProjectCase[];
  socialLinks: SocialLinksConfig;
  usdUahRate: number | null;
}

export const catalogResponseCache = new LRUCache<string, CachedHttpEntry>({
  max: 120,
  ttl: CATALOG_CACHE_TTL_MS,
});

export const productDetailCache = new LRUCache<string, CachedHttpEntry>({
  max: 250,
  ttl: CATALOG_CACHE_TTL_MS,
});

export const seoFeedCache = new LRUCache<string, CachedHttpEntry>({
  max: 40,
  ttl: CATALOG_CACHE_TTL_MS,
});

export const ssrHtmlCache = new LRUCache<string, string>({
  max: 80,
  ttl: SSR_CACHE_TTL_MS,
});

export const singletonCache = new LRUCache<string, CachedHttpEntry>({
  max: 8,
  ttl: CATALOG_CACHE_TTL_MS,
});

const ssrSnapshotCache = new LRUCache<string, CachedSsrSnapshot>({
  max: 1,
  ttl: SSR_CACHE_TTL_MS,
});

let cachedRedisGen: { value: string; expiresAt: number } | null = null;

export function buildCatalogCacheKey(params: {
  cat?: string;
  brand?: string;
  q?: string;
  inStockOnly?: boolean;
  stock?: string;
  sort?: string;
}): string {
  return [
    params.cat ?? '',
    params.brand ?? '',
    params.q ?? '',
    params.inStockOnly ? '1' : '0',
    params.stock ?? '',
    params.sort ?? '',
  ].join('|');
}

export function buildRedisHttpCacheKey(gen: string, namespace: string, key: string): string {
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 20);
  return `ec:v1:http:${gen}:${namespace}:${hash}`;
}

async function resolveRedisHttpGeneration(): Promise<string> {
  if (!isRedisConfigured()) return '0';
  const now = Date.now();
  if (cachedRedisGen && cachedRedisGen.expiresAt > now) {
    return cachedRedisGen.value;
  }
  const client = getRedisClient();
  if (!client) return '0';
  try {
    const raw = await client.get(REDIS_HTTP_GEN_KEY);
    const val = raw && /^\d+$/.test(raw) ? raw : '1';
    if (!raw) {
      await client.set(REDIS_HTTP_GEN_KEY, '1', 'NX');
    }
    cachedRedisGen = { value: val, expiresAt: now + GEN_MEM_TTL_MS };
    return val;
  } catch {
    return '0';
  }
}

export async function getCachedHttpEntryWithRedis(
  l1Cache: LRUCache<string, CachedHttpEntry>,
  namespace: string,
  key: string,
): Promise<{ entry: CachedHttpEntry; source: 'HIT' | 'REDIS-HIT' } | null> {
  const l1Hit = l1Cache.get(key);
  if (l1Hit) {
    return { entry: l1Hit, source: 'HIT' };
  }
  if (!isRedisConfigured()) {
    return null;
  }
  const gen = await resolveRedisHttpGeneration();
  const redisKey = buildRedisHttpCacheKey(gen, namespace, key);
  const l2Hit = await redisGetJson<CachedHttpEntry>(redisKey);
  if (l2Hit && typeof l2Hit.body === 'string' && typeof l2Hit.etag === 'string') {
    l1Cache.set(key, l2Hit);
    return { entry: l2Hit, source: 'REDIS-HIT' };
  }
  return null;
}

export function setCachedHttpEntryWithRedis(
  l1Cache: LRUCache<string, CachedHttpEntry>,
  namespace: string,
  key: string,
  entry: CachedHttpEntry,
  ttlMs: number = CATALOG_CACHE_TTL_MS,
): void {
  l1Cache.set(key, entry);
  if (!isRedisConfigured()) return;
  const ttlSec = Math.max(1, Math.round(ttlMs / 1000));
  void resolveRedisHttpGeneration()
    .then((gen) => redisSetJson(buildRedisHttpCacheKey(gen, namespace, key), entry, ttlSec))
    .catch(() => {
      // L1 cache remains warm even if L2 write fails
    });
}

export function getCachedCatalogEntry(key: string): CachedHttpEntry | undefined {
  return catalogResponseCache.get(key);
}

export function setCachedCatalogEntry(key: string, entry: CachedHttpEntry): void {
  catalogResponseCache.set(key, entry);
}

export function getCachedProductEntry(productId: string): CachedHttpEntry | undefined {
  return productDetailCache.get(productId);
}

export function setCachedProductEntry(productId: string, entry: CachedHttpEntry): void {
  productDetailCache.set(productId, entry);
}

export function getCachedSingletonEntry(key: 'projects' | 'public_config'): CachedHttpEntry | undefined {
  return singletonCache.get(key);
}

export function setCachedSingletonEntry(key: 'projects' | 'public_config', entry: CachedHttpEntry): void {
  singletonCache.set(key, entry);
}

export function getCachedSsrSnapshotEntry(): CachedSsrSnapshot | undefined {
  return ssrSnapshotCache.get('default');
}

export function setCachedSsrSnapshotEntry(snapshot: CachedSsrSnapshot): void {
  ssrSnapshotCache.set('default', snapshot);
}

function bumpRedisHttpGeneration(): void {
  cachedRedisGen = null;
  if (!isRedisConfigured()) return;
  const client = getRedisClient();
  if (!client) return;
  void client
    .incr(REDIS_HTTP_GEN_KEY)
    .then((nextGen) => {
      cachedRedisGen = { value: String(nextGen), expiresAt: Date.now() + GEN_MEM_TTL_MS };
    })
    .catch(() => {
      // Ignore background Redis invalidation failures
    });
}

/**
 * Invalidates all L1 in-memory caches and bumps the distributed Redis HTTP cache
 * generation counter so multi-instance nodes refresh cleanly.
 */
export function invalidateCatalogCache(): void {
  catalogResponseCache.clear();
  productDetailCache.clear();
  seoFeedCache.clear();
  ssrHtmlCache.clear();
  ssrSnapshotCache.clear();
  bumpRedisHttpGeneration();
}

export function invalidateAllPublicCaches(): void {
  invalidateCatalogCache();
  singletonCache.clear();
}

export function getInMemoryCacheStats() {
  return {
    ttlMs: CATALOG_CACHE_TTL_MS,
    redisL2Enabled: isRedisConfigured(),
    catalogEntries: catalogResponseCache.size,
    productEntries: productDetailCache.size,
    seoFeedEntries: seoFeedCache.size,
    ssrHtmlEntries: ssrHtmlCache.size,
    singletonEntries: singletonCache.size,
  };
}
