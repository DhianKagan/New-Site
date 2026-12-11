import { LRUCache } from 'lru-cache';
import type { Product, ProjectCase, SocialLinksConfig } from '../src/types.ts';

export const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const SSR_CACHE_TTL_MS = 60 * 1000; // 1 minute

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

const singletonCache = new LRUCache<string, CachedHttpEntry>({
  max: 8,
  ttl: CATALOG_CACHE_TTL_MS,
});

const ssrSnapshotCache = new LRUCache<string, CachedSsrSnapshot>({
  max: 1,
  ttl: SSR_CACHE_TTL_MS,
});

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

/**
 * Invalidates all catalog, product detail, SEO feeds, and SSR caches immediately
 * whenever products, exchange rates, or catalog settings change.
 */
export function invalidateCatalogCache(): void {
  catalogResponseCache.clear();
  productDetailCache.clear();
  seoFeedCache.clear();
  ssrHtmlCache.clear();
  ssrSnapshotCache.clear();
}

export function invalidateAllPublicCaches(): void {
  invalidateCatalogCache();
  singletonCache.clear();
}

export function getInMemoryCacheStats() {
  return {
    ttlMs: CATALOG_CACHE_TTL_MS,
    catalogEntries: catalogResponseCache.size,
    productEntries: productDetailCache.size,
    seoFeedEntries: seoFeedCache.size,
    ssrHtmlEntries: ssrHtmlCache.size,
    singletonEntries: singletonCache.size,
  };
}
