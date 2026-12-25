import fs from 'node:fs';
import path from 'node:path';
import { asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import * as schema from '../schema.ts';
import type { Product, ProductCategory, ProjectCase, RecentChangeRecord } from '../../src/types.ts';
import { getDb, isDatabaseConfigured } from './client.ts';
import { logger } from '../logger.ts';
import { isRedisConfigured, redisDel, redisGetJson, redisSetJson } from '../redis.ts';
import {
  getUploadsDir,
  safeJsonParse,
  SEED_CATALOG_PATH,
  SEED_PROJECTS_PATH,
  writeJsonFileAtomic,
} from './utils.ts';
import { preferWebpAssetUrl } from '../../src/lib/utils.ts';

const CATALOG_CACHE_TTL_SEC = 300;
const KEY_CATALOG_ALL = 'ec:v1:catalog:all';
const KEY_CATALOG_FACETS = 'ec:v1:catalog:facets';
const KEY_SITEMAP_PRODUCTS = 'ec:v1:catalog:sitemap_products';
const KEY_SITEMAP_CATEGORIES = 'ec:v1:catalog:sitemap_categories';
const KEY_PROJECTS_ALL = 'ec:v1:projects:all';
const KEY_LATEST_UPDATED_AT = 'ec:v1:catalog_projects:latest_updated_at';

let cachedCatalogAll: Product[] | null = null;
let cachedCatalogById: Map<string, Product> | null = null;
let cachedCatalogFacets: {
  total: number;
  byCategory: Record<string, number>;
  brands: Array<{ brand: string; count: number }>;
} | null = null;
let cachedSitemapProducts: Array<{ id: string; title: string; img: string; updatedAt: string }> | null = null;
let cachedSitemapCategories: Array<{ cat: string; updatedAt: string; itemCount: number }> | null = null;
let cachedProjectsList: ProjectCase[] | null = null;
let cachedLatestCatalogOrProjectUpdatedAt: string | null = null;

export async function invalidateCatalogCache(): Promise<void> {
  cachedCatalogAll = null;
  cachedCatalogById = null;
  cachedCatalogFacets = null;
  cachedSitemapProducts = null;
  cachedSitemapCategories = null;
  cachedLatestCatalogOrProjectUpdatedAt = null;
  await redisDel(
    KEY_CATALOG_ALL,
    KEY_CATALOG_FACETS,
    KEY_SITEMAP_PRODUCTS,
    KEY_SITEMAP_CATEGORIES,
    KEY_LATEST_UPDATED_AT,
  );
}

export async function invalidateProjectsCache(): Promise<void> {
  cachedProjectsList = null;
  cachedLatestCatalogOrProjectUpdatedAt = null;
  await redisDel(KEY_PROJECTS_ALL, KEY_LATEST_UPDATED_AT);
}

function rowToProduct(r: typeof schema.productsTable.$inferSelect): Product {
  return {
    id: r.id,
    sku: r.sku,
    title: r.title,
    cat: r.cat as ProductCategory,
    rawCats: safeJsonParse<string[]>(r.rawCatsJson, []),
    brand: r.brand,
    isKit: Number(r.isKit) === 1,
    price: Number(r.price),
    oldPrice: Number(r.oldPrice),
    inStock: Number(r.inStock) === 1,
    statusLabel: r.statusLabel,
    isVisible: r.isVisible === undefined ? true : Number(r.isVisible) === 1,
    img: preferWebpAssetUrl(r.img),
    specs: safeJsonParse<[string, string][]>(r.specsJson, []),
    description: r.description,
    descriptionRu: r.descriptionRu || '',
    sourceUrl: r.sourceUrl,
  };
}

function rowToProjectCase(r: typeof schema.projectsTable.$inferSelect): ProjectCase {
  return {
    id: r.id,
    seg: r.seg === 'b2b' ? 'b2b' : 'b2c',
    tag: r.tag,
    title: r.title,
    img: preferWebpAssetUrl(r.img),
    task: r.task,
    solution: r.solution,
    specs: r.specs,
    result: r.result,
  };
}

async function syncCatalogSeedFile(): Promise<void> {
  if (process.env.NODE_ENV === 'production') return;
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.productsTable)
    .orderBy(desc(schema.productsTable.isKit), desc(schema.productsTable.price), asc(schema.productsTable.title));
  writeJsonFileAtomic(SEED_CATALOG_PATH, rows.map(rowToProduct));
}

async function syncProjectsSeedFile(): Promise<void> {
  if (process.env.NODE_ENV === 'production') return;
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.projectsTable)
    .orderBy(asc(schema.projectsTable.sortOrder), desc(schema.projectsTable.createdAt));
  writeJsonFileAtomic(SEED_PROJECTS_PATH, rows.map(rowToProjectCase));
}

function copySeedProductImagesToUploads(products: Product[]): number {
  if (!process.env.DATA_DIR?.trim()) return 0;
  let uploadsDir: string;
  try {
    uploadsDir = getUploadsDir();
  } catch (err) {
    logger.warn({ err }, 'Could not prepare uploads dir for seed product images copy');
    return 0;
  }

  const publicRoot = path.resolve(process.cwd(), 'public');
  const seen = new Set<string>();
  let copied = 0;

  for (const product of products) {
    const rawImg = String(product.img || '').trim().split('?')[0].split('#')[0];
    if (!rawImg.startsWith('/assets/products/')) continue;
    const relPath = rawImg.replace(/^\/+/, '');
    if (seen.has(relPath)) continue;
    seen.add(relPath);

    const srcPath = path.resolve(publicRoot, relPath);
    if (!srcPath.startsWith(`${publicRoot}${path.sep}`)) continue;
    if (!fs.existsSync(srcPath)) continue;

    const destPath = path.join(uploadsDir, path.basename(srcPath));
    if (fs.existsSync(destPath)) continue;
    try {
      fs.copyFileSync(srcPath, destPath);
      copied += 1;
    } catch (err) {
      logger.warn({ err, srcPath, destPath }, 'Failed to copy seed product image to uploads dir');
    }
  }

  if (copied > 0) {
    logger.info({ copied, uploadsDir }, 'Copied seed product images to persistent uploads directory');
  }
  return copied;
}

export async function seedCatalogIfEmpty(): Promise<void> {
  const db = getDb();
  const [cntRow] = await db.select({ cnt: count() }).from(schema.productsTable);
  if (Number(cntRow?.cnt ?? 0) > 0 || !fs.existsSync(SEED_CATALOG_PATH)) return;

  const raw = JSON.parse(fs.readFileSync(SEED_CATALOG_PATH, 'utf-8')) as Product[];
  if (!Array.isArray(raw) || raw.length === 0) return;

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (const p of raw) {
      await tx
        .insert(schema.productsTable)
        .values({
          id: p.id,
          sku: p.sku,
          title: p.title,
          cat: p.cat,
          rawCatsJson: JSON.stringify(p.rawCats ?? []),
          brand: p.brand,
          isKit: p.isKit ? 1 : 0,
          price: p.price ?? 0,
          oldPrice: p.oldPrice ?? 0,
          inStock: p.inStock ? 1 : 0,
          statusLabel: p.statusLabel ?? 'в наявності',
          isVisible: p.isVisible === false ? 0 : 1,
          img: p.img ?? '',
          specsJson: JSON.stringify(p.specs ?? []),
          description: p.description ?? '',
          descriptionRu: p.descriptionRu ?? '',
          sourceUrl: p.sourceUrl ?? '',
          updatedAt: now,
        })
        .onConflictDoNothing({ target: schema.productsTable.id });
    }
  });
  copySeedProductImagesToUploads(raw);
  await invalidateCatalogCache();
}

export async function reconcileSeedCatalogOnStartup(
  seedCatalogPath: string = SEED_CATALOG_PATH,
): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();

  // 1. Normalize any legacy kit rows where is_kit = 1 was stored under another category (e.g. 'parts')
  const legacyFixed = await db
    .update(schema.productsTable)
    .set({ cat: 'kits', updatedAt: now })
    .where(sql`${schema.productsTable.isKit} = 1 AND ${schema.productsTable.cat} != 'kits'`)
    .returning({ id: schema.productsTable.id });
  const normalizedLegacyKitRows = legacyFixed.length;

  if (!fs.existsSync(seedCatalogPath)) return;

  let seedProducts: Product[];
  try {
    seedProducts = JSON.parse(fs.readFileSync(seedCatalogPath, 'utf-8')) as Product[];
  } catch {
    return;
  }
  if (!Array.isArray(seedProducts) || seedProducts.length === 0) return;

  const [syncedRow] = await db
    .select({ value: schema.settingsTable.value })
    .from(schema.settingsTable)
    .where(eq(schema.settingsTable.key, 'catalog_seed_synced_ids_v1'))
    .limit(1);

  let previouslySyncedIds = new Set<string>();
  if (syncedRow?.value) {
    const parsed = safeJsonParse<unknown>(syncedRow.value, []);
    if (Array.isArray(parsed)) {
      previouslySyncedIds = new Set(parsed.map(String));
    }
  }

  const existingRows = await db
    .select({
      id: schema.productsTable.id,
      sku: schema.productsTable.sku,
      cat: schema.productsTable.cat,
      isKit: schema.productsTable.isKit,
      img: schema.productsTable.img,
    })
    .from(schema.productsTable);
  const existingById = new Map(existingRows.map((r) => [r.id, r]));

  let insertedMissingSeedCount = 0;
  let normalizedSeedKitCount = 0;
  let backfilledSkuCount = 0;
  let backfilledImgCount = 0;

  await db.transaction(async (tx) => {
    for (const p of seedProducts) {
      const existing = existingById.get(p.id);
      if (!existing) {
        if (!previouslySyncedIds.has(p.id)) {
          const inserted = await tx
            .insert(schema.productsTable)
            .values({
              id: p.id,
              sku: p.sku,
              title: p.title,
              cat: p.isKit ? 'kits' : p.cat,
              rawCatsJson: JSON.stringify(p.rawCats ?? []),
              brand: p.brand,
              isKit: p.isKit ? 1 : 0,
              price: p.price ?? 0,
              oldPrice: p.oldPrice ?? 0,
              inStock: p.inStock ? 1 : 0,
              statusLabel: p.statusLabel ?? 'в наявності',
              isVisible: p.isVisible === false ? 0 : 1,
              img: p.img ?? '',
              specsJson: JSON.stringify(p.specs ?? []),
              description: p.description ?? '',
              sourceUrl: p.sourceUrl ?? '',
              updatedAt: now,
            })
            .onConflictDoNothing({ target: schema.productsTable.id })
            .returning({ id: schema.productsTable.id });
          insertedMissingSeedCount += inserted.length;
        }
        continue;
      }

      if (p.isKit && p.cat === 'kits' && (existing.cat !== 'kits' || Number(existing.isKit) !== 1)) {
        const res = await tx
          .update(schema.productsTable)
          .set({ cat: 'kits', isKit: 1, updatedAt: now })
          .where(sql`${schema.productsTable.id} = ${p.id} AND (${schema.productsTable.cat} != 'kits' OR ${schema.productsTable.isKit} != 1)`)
          .returning({ id: schema.productsTable.id });
        normalizedSeedKitCount += res.length;
      }

      if (p.sku?.trim() && !String(existing.sku ?? '').trim()) {
        const res = await tx
          .update(schema.productsTable)
          .set({ sku: p.sku.trim(), updatedAt: now })
          .where(sql`${schema.productsTable.id} = ${p.id} AND BTRIM(COALESCE(${schema.productsTable.sku}, '')) = ''`)
          .returning({ id: schema.productsTable.id });
        backfilledSkuCount += res.length;
      }

      if (p.img?.trim() && !String(existing.img ?? '').trim()) {
        const res = await tx
          .update(schema.productsTable)
          .set({ img: p.img.trim(), updatedAt: now })
          .where(sql`${schema.productsTable.id} = ${p.id} AND BTRIM(COALESCE(${schema.productsTable.img}, '')) = ''`)
          .returning({ id: schema.productsTable.id });
        backfilledImgCount += res.length;
      }
    }

    const nextSyncedIds = Array.from(new Set([...previouslySyncedIds, ...seedProducts.map((p) => p.id)]));
    await tx
      .insert(schema.settingsTable)
      .values({
        key: 'catalog_seed_synced_ids_v1',
        value: JSON.stringify(nextSyncedIds),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.settingsTable.key,
        set: { value: JSON.stringify(nextSyncedIds), updatedAt: now },
      });
  });

  await invalidateCatalogCache();

  const [finalCountRow] = await db.select({ cnt: count() }).from(schema.productsTable);
  const finalCount = Number(finalCountRow?.cnt ?? 0);
  if (
    normalizedLegacyKitRows > 0 ||
    insertedMissingSeedCount > 0 ||
    normalizedSeedKitCount > 0 ||
    backfilledSkuCount > 0 ||
    backfilledImgCount > 0 ||
    finalCount !== seedProducts.length
  ) {
    logger.info(
      {
        env: process.env.NODE_ENV || 'development',
        dbCountBefore: existingRows.length,
        dbCountAfter: finalCount,
        seedCount: seedProducts.length,
        normalizedLegacyKitRows,
        normalizedSeedKitCount,
        insertedMissingSeedCount,
        backfilledSkuCount,
        backfilledImgCount,
      },
      'Startup DB/seed reconciliation diagnostics',
    );
  }
}

function readSeedCatalogItems(): Product[] {
  if (!fs.existsSync(SEED_CATALOG_PATH)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(SEED_CATALOG_PATH, 'utf-8')) as Product[];
    if (!Array.isArray(raw)) return [];
    return raw.slice().sort((a, b) => {
      const aHasPrice = (a.price ?? 0) > 0 ? 0 : 1;
      const bHasPrice = (b.price ?? 0) > 0 ? 0 : 1;
      if (aHasPrice !== bHasPrice) return aHasPrice - bHasPrice;
      const kitDiff = Number(Boolean(b.isKit)) - Number(Boolean(a.isKit));
      if (kitDiff !== 0) return kitDiff;
      const stockDiff = Number(Boolean(b.inStock)) - Number(Boolean(a.inStock));
      if (stockDiff !== 0) return stockDiff;
      return String(a.id).localeCompare(String(b.id));
    });
  } catch {
    return [];
  }
}

function getSeedFileMtimeIso(filePath: string): string {
  try {
    if (fs.existsSync(filePath)) {
      return fs.statSync(filePath).mtime.toISOString();
    }
  } catch {
    // ignore stat failure
  }
  return new Date(0).toISOString();
}

let inMemoryCatalog: Product[] | null = null;
let inMemoryProjects: ProjectCase[] | null = null;

function getInMemoryCatalog(): Product[] {
  if (!inMemoryCatalog) {
    inMemoryCatalog = readSeedCatalogItems();
  }
  return inMemoryCatalog;
}

function getInMemoryProjects(): ProjectCase[] {
  if (!inMemoryProjects) {
    inMemoryProjects = readSeedProjectsList();
  }
  return inMemoryProjects;
}

async function ensureCatalogCache(): Promise<Product[]> {
  if (!isDatabaseConfigured()) {
    const items = getInMemoryCatalog().slice();
    const byId = new Map<string, Product>();
    for (const item of items) {
      byId.set(item.id, item);
    }
    cachedCatalogAll = items;
    cachedCatalogById = byId;
    return items;
  }

  if (isRedisConfigured()) {
    const redisHit = await redisGetJson<Product[]>(KEY_CATALOG_ALL);
    if (redisHit) {
      return redisHit;
    }
  } else if (cachedCatalogAll && cachedCatalogById) {
    return cachedCatalogAll;
  }

  let items: Product[];
  {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.productsTable)
      .orderBy(
        sql`CASE WHEN ${schema.productsTable.price} > 0 THEN 0 ELSE 1 END`,
        desc(schema.productsTable.isKit),
        desc(schema.productsTable.inStock),
        asc(schema.productsTable.id),
      );
    items = rows.map(rowToProduct);
  }

  if (isRedisConfigured()) {
    await redisSetJson(KEY_CATALOG_ALL, items, CATALOG_CACHE_TTL_SEC);
  } else {
    const byId = new Map<string, Product>();
    for (const item of items) {
      byId.set(item.id, item);
    }
    cachedCatalogAll = items;
    cachedCatalogById = byId;
  }
  return items;
}

export async function listProducts(filters?: {
  cat?: string;
  brand?: string;
  q?: string;
  inStockOnly?: boolean;
  stock?: 'all' | 'in_stock' | 'on_order';
  sort?: string;
  includeHidden?: boolean;
  visibility?: 'all' | 'visible' | 'hidden';
}): Promise<Product[]> {
  const hasCat = Boolean(filters?.cat && filters.cat !== 'all');
  const hasBrand = Boolean(filters?.brand && filters.brand !== 'all');
  const stockMode = filters?.stock && filters.stock !== 'all' ? filters.stock : filters?.inStockOnly ? 'in_stock' : 'all';
  const hasStock = stockMode !== 'all';
  const hasQuery = Boolean(filters?.q && filters.q.trim());
  const sort = filters?.sort;
  const visibilityMode: 'all' | 'visible' | 'hidden' =
    filters?.visibility ?? (filters?.includeHidden ? 'all' : 'visible');

  const allItems = await ensureCatalogCache();
  let items = allItems;
  if (visibilityMode === 'visible') {
    items = items.filter((p) => p.isVisible !== false);
  } else if (visibilityMode === 'hidden') {
    items = items.filter((p) => p.isVisible === false);
  }

  if (!hasCat && !hasBrand && !hasStock && !hasQuery && !sort) {
    return items === allItems ? items.slice() : items;
  }

  if (hasCat) {
    items = items.filter((p) =>
      filters!.cat === 'kits'
        ? p.cat === 'kits' || p.isKit
        : (p.isKit ? 'kits' : p.cat) === filters!.cat,
    );
  }
  if (hasBrand) {
    items = items.filter((p) => p.brand === filters!.brand);
  }
  if (stockMode === 'in_stock') {
    items = items.filter((p) => p.inStock);
  } else if (stockMode === 'on_order') {
    items = items.filter((p) => !p.inStock);
  }
  if (hasQuery) {
    const q = filters!.q!.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    items = items.filter((p) => {
      const specsText = (p.specs ?? []).map(([k, v]) => `${k} ${v}`).join(' ').toLowerCase();
      const haystack = [
        p.title,
        p.titleRu ?? '',
        p.sku,
        p.brand,
        p.description,
        p.descriptionRu ?? '',
        specsText,
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(q)) return true;
      return tokens.length > 1 && tokens.every((tok) => haystack.includes(tok));
    });
  }

  if (sort === 'asc') {
    return [...items].sort((a, b) => (a.price > 0 ? 0 : 1) - (b.price > 0 ? 0 : 1) || a.price - b.price);
  }
  if (sort === 'desc') {
    return [...items].sort((a, b) => b.price - a.price);
  }
  if (sort === 'featured') {
    return [...items].sort(
      (a, b) =>
        (a.price > 0 ? 0 : 1) - (b.price > 0 ? 0 : 1) ||
        Number(b.inStock) - Number(a.inStock) ||
        b.price - a.price,
    );
  }
  return items === allItems ? items.slice() : items;
}

export async function getCatalogFacets(options?: { includeHidden?: boolean }): Promise<{
  total: number;
  byCategory: Record<string, number>;
  brands: Array<{ brand: string; count: number }>;
}> {
  const includeHidden = Boolean(options?.includeHidden);
  if (!includeHidden) {
    if (isRedisConfigured()) {
      const redisHit = await redisGetJson<{
        total: number;
        byCategory: Record<string, number>;
        brands: Array<{ brand: string; count: number }>;
      }>(KEY_CATALOG_FACETS);
      if (redisHit) return redisHit;
    } else if (cachedCatalogFacets) {
      return cachedCatalogFacets;
    }
  }

  let result: {
    total: number;
    byCategory: Record<string, number>;
    brands: Array<{ brand: string; count: number }>;
  };

  if (!isDatabaseConfigured() || includeHidden) {
    const allItems = await ensureCatalogCache();
    const items = includeHidden ? allItems : allItems.filter((item) => item.isVisible !== false);
    const byCategory: Record<string, number> = {};
    const brandMap = new Map<string, number>();
    for (const item of items) {
      const cat = String(item.cat || 'parts');
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
      const brand = String(item.brand || '');
      brandMap.set(brand, (brandMap.get(brand) ?? 0) + 1);
    }
    const brands = Array.from(brandMap.entries())
      .map(([brand, brandCount]) => ({ brand, count: brandCount }))
      .sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
    result = { total: items.length, byCategory, brands };
  } else {
    const db = getDb();
    const visibleOnly = eq(schema.productsTable.isVisible, 1);
    const [totalRows, catRows, brandRows] = await Promise.all([
      db.select({ cnt: count() }).from(schema.productsTable).where(visibleOnly),
      db
        .select({ cat: schema.productsTable.cat, cnt: count() })
        .from(schema.productsTable)
        .where(visibleOnly)
        .groupBy(schema.productsTable.cat),
      db
        .select({ brand: schema.productsTable.brand, cnt: count() })
        .from(schema.productsTable)
        .where(visibleOnly)
        .groupBy(schema.productsTable.brand)
        .orderBy(desc(count()), asc(schema.productsTable.brand)),
    ]);

    const byCategory: Record<string, number> = {};
    for (const r of catRows) {
      byCategory[String(r.cat)] = Number(r.cnt);
    }
    const brands = brandRows.map((r) => ({
      brand: String(r.brand),
      count: Number(r.cnt),
    }));

    result = {
      total: Number(totalRows[0]?.cnt ?? 0),
      byCategory,
      brands,
    };
  }
  if (!includeHidden) {
    if (isRedisConfigured()) {
      await redisSetJson(KEY_CATALOG_FACETS, result, CATALOG_CACHE_TTL_SEC);
    } else {
      cachedCatalogFacets = result;
    }
  }
  return result;
}

export async function getProductById(id: string): Promise<Product | null> {
  const items = await ensureCatalogCache();
  if (!isRedisConfigured() && cachedCatalogById) {
    return cachedCatalogById.get(id) ?? null;
  }
  return items.find((item) => item.id === id) ?? null;
}

export async function updateProduct(
  id: string,
  patch: {
    title?: string;
    sku?: string;
    cat?: ProductCategory;
    brand?: string;
    isKit?: boolean;
    price?: number;
    oldPrice?: number;
    inStock?: boolean;
    statusLabel?: string;
    isVisible?: boolean;
    img?: string;
    specs?: [string, string][];
    description?: string;
    descriptionRu?: string;
  },
): Promise<Product | null> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const existing = list[idx];
    const title = patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title;
    const sku = patch.sku !== undefined ? String(patch.sku).trim() : existing.sku;
    const cat = patch.cat !== undefined ? patch.cat : existing.cat;
    const brand = patch.brand !== undefined ? String(patch.brand).trim() || existing.brand : existing.brand;
    const isKit = patch.isKit !== undefined ? patch.isKit : existing.isKit;
    const price = patch.price !== undefined ? Math.max(0, Math.round(Number(patch.price) || 0)) : existing.price;
    const oldPrice =
      patch.oldPrice !== undefined ? Math.max(0, Math.round(Number(patch.oldPrice) || 0)) : existing.oldPrice;
    const inStock = patch.inStock !== undefined ? patch.inStock : existing.inStock;
    const statusLabel =
      patch.statusLabel !== undefined && String(patch.statusLabel).trim()
        ? String(patch.statusLabel).trim()
        : patch.inStock !== undefined
          ? inStock
            ? 'в наявності'
            : 'під замовлення'
          : existing.statusLabel;
    const isVisible = patch.isVisible !== undefined ? Boolean(patch.isVisible) : existing.isVisible !== false;
    const img = patch.img !== undefined ? String(patch.img).trim() : existing.img;
    const specs = patch.specs !== undefined ? patch.specs : existing.specs;
    const description = patch.description !== undefined ? String(patch.description).trim() : existing.description;
    const descriptionRu =
      patch.descriptionRu !== undefined ? String(patch.descriptionRu).trim() : existing.descriptionRu ?? '';
    const updated: Product = {
      ...existing,
      sku,
      title,
      cat,
      brand,
      isKit,
      price,
      oldPrice,
      inStock,
      statusLabel,
      isVisible,
      img,
      specs,
      description,
      descriptionRu,
    };
    list[idx] = updated;
    await invalidateCatalogCache();
    return updated;
  }
  const db = getDb();
  const existing = await getProductById(id);
  if (!existing) return null;

  const title = patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title;
  const sku = patch.sku !== undefined ? String(patch.sku).trim() : existing.sku;
  const cat = patch.cat !== undefined ? patch.cat : existing.cat;
  const brand = patch.brand !== undefined ? String(patch.brand).trim() || existing.brand : existing.brand;
  const isKit = patch.isKit !== undefined ? patch.isKit : existing.isKit;
  const price = patch.price !== undefined ? Math.max(0, Math.round(Number(patch.price) || 0)) : existing.price;
  const oldPrice =
    patch.oldPrice !== undefined ? Math.max(0, Math.round(Number(patch.oldPrice) || 0)) : existing.oldPrice;
  const inStock = patch.inStock !== undefined ? patch.inStock : existing.inStock;
  const statusLabel =
    patch.statusLabel !== undefined && String(patch.statusLabel).trim()
      ? String(patch.statusLabel).trim()
      : patch.inStock !== undefined
        ? inStock
          ? 'в наявності'
          : 'під замовлення'
        : existing.statusLabel;
  const isVisible = patch.isVisible !== undefined ? Boolean(patch.isVisible) : existing.isVisible !== false;
  const img = patch.img !== undefined ? String(patch.img).trim() : existing.img;
  const specsJson = patch.specs !== undefined ? JSON.stringify(patch.specs) : JSON.stringify(existing.specs);
  const description = patch.description !== undefined ? String(patch.description).trim() : existing.description;
  const descriptionRu =
    patch.descriptionRu !== undefined ? String(patch.descriptionRu).trim() : existing.descriptionRu ?? '';
  const now = new Date().toISOString();

  await db
    .update(schema.productsTable)
    .set({
      sku,
      title,
      cat,
      brand,
      isKit: isKit ? 1 : 0,
      price,
      oldPrice,
      inStock: inStock ? 1 : 0,
      statusLabel,
      isVisible: isVisible ? 1 : 0,
      img,
      specsJson,
      description,
      descriptionRu,
      updatedAt: now,
    })
    .where(eq(schema.productsTable.id, id));

  await invalidateCatalogCache();
  await syncCatalogSeedFile();
  return getProductById(id);
}

export async function batchPatchProducts(input: {
  ids: string[];
  inStock?: boolean;
  statusLabel?: string;
  isVisible?: boolean;
}): Promise<{ updatedCount: number; ids: string[] }> {
  const uniqueIds = Array.from(new Set(input.ids.map((id) => String(id).trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return { updatedCount: 0, ids: [] };

  const hasStatusUpdate = input.inStock !== undefined || input.statusLabel !== undefined;
  const hasVisibilityUpdate = input.isVisible !== undefined;
  if (!hasStatusUpdate && !hasVisibilityUpdate) return { updatedCount: 0, ids: [] };

  const trimmedStatus = input.statusLabel !== undefined ? String(input.statusLabel).trim() : '';
  const nextStatusLabel =
    trimmedStatus || (input.inStock !== undefined ? (input.inStock ? 'В наявності' : 'Під замовлення') : undefined);

  if (!isDatabaseConfigured()) {
    const idSet = new Set(uniqueIds);
    const list = getInMemoryCatalog();
    const updatedIds: string[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const existing = list[i];
      if (!idSet.has(existing.id)) continue;
      list[i] = {
        ...existing,
        ...(input.inStock !== undefined ? { inStock: Boolean(input.inStock) } : {}),
        ...(nextStatusLabel !== undefined ? { statusLabel: nextStatusLabel } : {}),
        ...(input.isVisible !== undefined ? { isVisible: Boolean(input.isVisible) } : {}),
      };
      updatedIds.push(existing.id);
    }
    if (updatedIds.length > 0) {
      await invalidateCatalogCache();
    }
    return { updatedCount: updatedIds.length, ids: updatedIds };
  }

  const db = getDb();
  const now = new Date().toISOString();
  const patchValues: Partial<typeof schema.productsTable.$inferInsert> = {
    updatedAt: now,
  };
  if (input.inStock !== undefined) {
    patchValues.inStock = input.inStock ? 1 : 0;
  }
  if (nextStatusLabel !== undefined) {
    patchValues.statusLabel = nextStatusLabel;
  }
  if (input.isVisible !== undefined) {
    patchValues.isVisible = input.isVisible ? 1 : 0;
  }

  const updated = await db.transaction(async (tx) =>
    tx
      .update(schema.productsTable)
      .set(patchValues)
      .where(inArray(schema.productsTable.id, uniqueIds))
      .returning({ id: schema.productsTable.id }),
  );

  if (updated.length > 0) {
    await invalidateCatalogCache();
    await syncCatalogSeedFile();
  }
  return { updatedCount: updated.length, ids: updated.map((r) => r.id) };
}

export async function batchUpdateProductSkus(
  updates: Array<{ id: string; sku: string }>,
): Promise<{
  updatedCount: number;
  updated: Array<{ id: string; sku: string }>;
  conflicts: string[];
  notFound: string[];
}> {
  const normalizedUpdates = updates.map((item) => ({
    id: String(item.id || '').trim(),
    sku: String(item.sku || '').trim(),
  })).filter((item) => item.id && item.sku);

  if (normalizedUpdates.length === 0) {
    return { updatedCount: 0, updated: [], conflicts: [], notFound: [] };
  }

  const seenIds = new Set<string>();
  const targetSkuCounts = new Map<string, number>();
  const conflicts: string[] = [];

  for (const item of normalizedUpdates) {
    if (seenIds.has(item.id)) {
      conflicts.push(`Повторний ID товару у запиті: ${item.id}`);
    }
    seenIds.add(item.id);
    const skuKey = item.sku.toLowerCase();
    targetSkuCounts.set(skuKey, (targetSkuCounts.get(skuKey) || 0) + 1);
  }

  for (const [skuKey, countVal] of targetSkuCounts.entries()) {
    if (countVal > 1) {
      conflicts.push(`Дублюється цільовий SKU у запиті: ${skuKey}`);
    }
  }

  if (conflicts.length > 0) {
    return { updatedCount: 0, updated: [], conflicts, notFound: [] };
  }

  const updateById = new Map(normalizedUpdates.map((item) => [item.id, item.sku]));

  const validateAgainstExisting = (existingRows: Array<{ id: string; sku: string }>) => {
    const existingById = new Map(existingRows.map((row) => [row.id, String(row.sku || '').trim()]));
    const notFound: string[] = [];
    const foundConflicts: string[] = [];

    const ownersBySku = new Map<string, string[]>();
    for (const row of existingRows) {
      const nextSku = updateById.get(row.id);
      const effectiveSku = (nextSku !== undefined ? nextSku : String(row.sku || '')).trim();
      if (!effectiveSku) continue;
      const key = effectiveSku.toLowerCase();
      const owners = ownersBySku.get(key);
      if (owners) owners.push(row.id);
      else ownersBySku.set(key, [row.id]);
    }

    for (const item of normalizedUpdates) {
      if (!existingById.has(item.id)) {
        notFound.push(item.id);
        continue;
      }
      const owners = ownersBySku.get(item.sku.toLowerCase()) || [];
      if (owners.some((ownerId) => ownerId !== item.id)) {
        foundConflicts.push(`SKU «${item.sku}» вже використовується іншим товаром`);
      }
    }

    return {
      existingById,
      notFound,
      conflicts: Array.from(new Set(foundConflicts)),
    };
  };

  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const check = validateAgainstExisting(list.map((p) => ({ id: p.id, sku: p.sku })));
    if (check.conflicts.length > 0) {
      return { updatedCount: 0, updated: [], conflicts: check.conflicts, notFound: check.notFound };
    }
    const updated: Array<{ id: string; sku: string }> = [];
    for (let i = 0; i < list.length; i += 1) {
      const nextSku = updateById.get(list[i].id);
      if (nextSku === undefined) continue;
      list[i] = {
        ...list[i],
        sku: nextSku,
      };
      updated.push({ id: list[i].id, sku: nextSku });
    }
    if (updated.length > 0) {
      await invalidateCatalogCache();
    }
    return { updatedCount: updated.length, updated, conflicts: [], notFound: check.notFound };
  }

  const db = getDb();
  const now = new Date().toISOString();

  const txResult = await db.transaction(async (tx) => {
    const allRows = await tx
      .select({ id: schema.productsTable.id, sku: schema.productsTable.sku })
      .from(schema.productsTable);

    const check = validateAgainstExisting(allRows);
    if (check.conflicts.length > 0) {
      return { updated: [] as Array<{ id: string; sku: string }>, conflicts: check.conflicts, notFound: check.notFound };
    }

    const updated: Array<{ id: string; sku: string }> = [];
    for (const item of normalizedUpdates) {
      if (!check.existingById.has(item.id)) continue;
      await tx
        .update(schema.productsTable)
        .set({ sku: item.sku, updatedAt: now })
        .where(eq(schema.productsTable.id, item.id));
      updated.push(item);
    }

    return { updated, conflicts: [] as string[], notFound: check.notFound };
  });

  if (txResult.conflicts.length > 0) {
    return {
      updatedCount: 0,
      updated: [],
      conflicts: txResult.conflicts,
      notFound: txResult.notFound,
    };
  }

  if (txResult.updated.length > 0) {
    await invalidateCatalogCache();
    await syncCatalogSeedFile();
  }

  return {
    updatedCount: txResult.updated.length,
    updated: txResult.updated,
    conflicts: [],
    notFound: txResult.notFound,
  };
}


export async function createProduct(input: {
  title: string;
  sku: string;
  cat: ProductCategory;
  brand: string;
  isKit?: boolean;
  price: number;
  oldPrice?: number;
  inStock: boolean;
  statusLabel?: string;
  isVisible?: boolean;
  img?: string;
  specs?: [string, string][];
  description?: string;
  descriptionRu?: string;
}): Promise<Product> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const slugBase = input.title
      .toLowerCase()
      .replace(/[^a-z0-9а-яіїєґ]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const id = `${slugBase || 'item'}-${Date.now().toString(36)}`;
    const isKit = input.isKit ?? input.cat === 'kits';
    const statusLabel =
      input.statusLabel?.trim() || (input.inStock ? 'в наявності' : 'під замовлення');
    const isVisible = input.isVisible !== false;
    const created: Product = {
      id,
      sku: input.sku.trim() || id.slice(0, 8).toUpperCase(),
      title: input.title.trim(),
      cat: input.cat,
      rawCats: [],
      brand: input.brand.trim() || 'Energo Comfort',
      isKit,
      price: Math.max(0, Math.round(Number(input.price) || 0)),
      oldPrice: Math.max(0, Math.round(Number(input.oldPrice) || 0)),
      inStock: input.inStock,
      statusLabel,
      isVisible,
      img: (input.img ?? '').trim(),
      specs: input.specs ?? [],
      description: (input.description ?? '').trim(),
      descriptionRu: (input.descriptionRu ?? '').trim(),
      sourceUrl: '',
    };
    list.unshift(created);
    await invalidateCatalogCache();
    return created;
  }
  const db = getDb();
  const now = new Date().toISOString();
  const slugBase = input.title
    .toLowerCase()
    .replace(/[^a-z0-9а-яіїєґ]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const id = `${slugBase || 'item'}-${Date.now().toString(36)}`;
  const isKit = input.isKit ?? input.cat === 'kits';
  const statusLabel =
    input.statusLabel?.trim() || (input.inStock ? 'в наявності' : 'під замовлення');
  const isVisible = input.isVisible !== false;

  const [inserted] = await db
    .insert(schema.productsTable)
    .values({
      id,
      sku: input.sku.trim() || id.slice(0, 8).toUpperCase(),
      title: input.title.trim(),
      cat: input.cat,
      rawCatsJson: '[]',
      brand: input.brand.trim() || 'Energo Comfort',
      isKit: isKit ? 1 : 0,
      price: Math.max(0, Math.round(Number(input.price) || 0)),
      oldPrice: Math.max(0, Math.round(Number(input.oldPrice) || 0)),
      inStock: input.inStock ? 1 : 0,
      statusLabel,
      isVisible: isVisible ? 1 : 0,
      img: (input.img ?? '').trim(),
      specsJson: JSON.stringify(input.specs ?? []),
      description: (input.description ?? '').trim(),
      descriptionRu: (input.descriptionRu ?? '').trim(),
      sourceUrl: '',
      updatedAt: now,
    })
    .returning();

  await invalidateCatalogCache();
  await syncCatalogSeedFile();
  return rowToProduct(inserted);
}

export async function batchApplyProductUpdates(
  updates: Array<{
    id: string;
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
  }>,
): Promise<number> {
  if (updates.length === 0) return 0;

  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const byId = new Map(list.map((item, index) => [item.id, index]));
    let applied = 0;
    for (const u of updates) {
      const idx = byId.get(u.id);
      if (idx === undefined) continue;
      list[idx] = {
        ...list[idx],
        price: Math.max(0, Math.round(Number(u.price) || 0)),
        oldPrice: Math.max(0, Math.round(Number(u.oldPrice) || 0)),
        inStock: Boolean(u.inStock),
        statusLabel: String(u.statusLabel || '').trim() || (u.inStock ? 'В наявності' : 'Немає в наявності'),
        isVisible: Boolean(u.isVisible),
      };
      applied++;
    }
    if (applied > 0) {
      await invalidateCatalogCache();
    }
    return applied;
  }

  const db = getDb();
  const now = new Date().toISOString();
  let applied = 0;
  await db.transaction(async (tx) => {
    for (const u of updates) {
      const updated = await tx
        .update(schema.productsTable)
        .set({
          price: Math.max(0, Math.round(Number(u.price) || 0)),
          oldPrice: Math.max(0, Math.round(Number(u.oldPrice) || 0)),
          inStock: u.inStock ? 1 : 0,
          statusLabel: String(u.statusLabel || '').trim() || (u.inStock ? 'В наявності' : 'Немає в наявності'),
          isVisible: u.isVisible ? 1 : 0,
          updatedAt: now,
        })
        .where(eq(schema.productsTable.id, u.id))
        .returning({ id: schema.productsTable.id });
      applied += updated.length;
    }
  });

  if (applied > 0) {
    await invalidateCatalogCache();
    await syncCatalogSeedFile();
  }
  return applied;
}

export async function batchApplyProductExcelImport(params: {
  updates: Array<{
    id: string;
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    description?: string;
    descriptionRu?: string;
  }>;
  creates: Array<{
    sku: string;
    title: string;
    cat: ProductCategory;
    brand: string;
    isKit?: boolean;
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    img?: string;
    description?: string;
    descriptionRu?: string;
    specs?: [string, string][];
  }>;
}): Promise<{ updatedCount: number; createdCount: number; createdProducts: Product[] }> {
  const { updates, creates } = params;
  if (updates.length === 0 && creates.length === 0) {
    return { updatedCount: 0, createdCount: 0, createdProducts: [] };
  }

  const makeProductId = (title: string, sku: string, index: number, existingIds: Set<string>): string => {
    const slugBase = `${title} ${sku}`
      .toLowerCase()
      .replace(/[^a-z0-9а-яіїєґ]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 44);
    const stamp = Date.now().toString(36);
    let candidate = `${slugBase || 'item'}-${stamp}-${index}`;
    let attempt = 1;
    while (existingIds.has(candidate)) {
      candidate = `${slugBase || 'item'}-${stamp}-${index}-${attempt}`;
      attempt++;
    }
    existingIds.add(candidate);
    return candidate;
  };

  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const byId = new Map(list.map((item, index) => [item.id, index]));
    const existingIds = new Set(list.map((item) => item.id));
    let updatedCount = 0;
    for (const u of updates) {
      const idx = byId.get(u.id);
      if (idx === undefined) continue;
      list[idx] = {
        ...list[idx],
        price: Math.max(0, Math.round(Number(u.price) || 0)),
        oldPrice: Math.max(0, Math.round(Number(u.oldPrice) || 0)),
        inStock: Boolean(u.inStock),
        statusLabel: String(u.statusLabel || '').trim() || (u.inStock ? 'В наявності' : 'Немає в наявності'),
        isVisible: Boolean(u.isVisible),
        ...(u.description !== undefined ? { description: String(u.description).trim() } : {}),
        ...(u.descriptionRu !== undefined ? { descriptionRu: String(u.descriptionRu).trim() } : {}),
      };
      updatedCount++;
    }

    const createdProducts: Product[] = [];
    creates.forEach((c, idx) => {
      const id = makeProductId(c.title, c.sku, idx, existingIds);
      const created: Product = {
        id,
        sku: String(c.sku || '').trim() || id.slice(0, 8).toUpperCase(),
        title: String(c.title || '').trim(),
        cat: c.cat,
        rawCats: [],
        brand: String(c.brand || '').trim() || 'Energo Comfort',
        isKit: Boolean(c.isKit ?? c.cat === 'kits'),
        price: Math.max(0, Math.round(Number(c.price) || 0)),
        oldPrice: Math.max(0, Math.round(Number(c.oldPrice) || 0)),
        inStock: Boolean(c.inStock),
        statusLabel: String(c.statusLabel || '').trim() || (c.inStock ? 'В наявності' : 'Немає в наявності'),
        isVisible: Boolean(c.isVisible),
        img: String(c.img ?? '').trim(),
        specs: c.specs ?? [],
        description: String(c.description ?? '').trim(),
        descriptionRu: String(c.descriptionRu ?? '').trim(),
        sourceUrl: '',
      };
      list.unshift(created);
      createdProducts.push(created);
    });

    if (updatedCount > 0 || createdProducts.length > 0) {
      await invalidateCatalogCache();
    }
    return { updatedCount, createdCount: createdProducts.length, createdProducts };
  }

  const db = getDb();
  const now = new Date().toISOString();
  let updatedCount = 0;
  const createdProducts: Product[] = [];

  await db.transaction(async (tx) => {
    for (const u of updates) {
      const patchValues: Partial<typeof schema.productsTable.$inferInsert> = {
        price: Math.max(0, Math.round(Number(u.price) || 0)),
        oldPrice: Math.max(0, Math.round(Number(u.oldPrice) || 0)),
        inStock: u.inStock ? 1 : 0,
        statusLabel: String(u.statusLabel || '').trim() || (u.inStock ? 'В наявності' : 'Немає в наявності'),
        isVisible: u.isVisible ? 1 : 0,
        updatedAt: now,
      };
      if (u.description !== undefined) {
        patchValues.description = String(u.description).trim();
      }
      if (u.descriptionRu !== undefined) {
        patchValues.descriptionRu = String(u.descriptionRu).trim();
      }
      const updated = await tx
        .update(schema.productsTable)
        .set(patchValues)
        .where(eq(schema.productsTable.id, u.id))
        .returning({ id: schema.productsTable.id });
      updatedCount += updated.length;
    }

    const existingRows = await tx.select({ id: schema.productsTable.id }).from(schema.productsTable);
    const existingIds = new Set(existingRows.map((r) => r.id));

    for (let idx = 0; idx < creates.length; idx++) {
      const c = creates[idx];
      const id = makeProductId(c.title, c.sku, idx, existingIds);
      const [inserted] = await tx
        .insert(schema.productsTable)
        .values({
          id,
          sku: String(c.sku || '').trim() || id.slice(0, 8).toUpperCase(),
          title: String(c.title || '').trim(),
          cat: c.cat,
          rawCatsJson: '[]',
          brand: String(c.brand || '').trim() || 'Energo Comfort',
          isKit: c.isKit ?? c.cat === 'kits' ? 1 : 0,
          price: Math.max(0, Math.round(Number(c.price) || 0)),
          oldPrice: Math.max(0, Math.round(Number(c.oldPrice) || 0)),
          inStock: c.inStock ? 1 : 0,
          statusLabel: String(c.statusLabel || '').trim() || (c.inStock ? 'В наявності' : 'Немає в наявності'),
          isVisible: c.isVisible ? 1 : 0,
          img: String(c.img ?? '').trim(),
          specsJson: JSON.stringify(c.specs ?? []),
          description: String(c.description ?? '').trim(),
          descriptionRu: String(c.descriptionRu ?? '').trim(),
          sourceUrl: '',
          updatedAt: now,
        })
        .returning();
      if (inserted) {
        createdProducts.push(rowToProduct(inserted));
      }
    }
  });

  if (updatedCount > 0 || createdProducts.length > 0) {
    await invalidateCatalogCache();
    await syncCatalogSeedFile();
  }
  return { updatedCount, createdCount: createdProducts.length, createdProducts };
}

export async function deleteProduct(id: string): Promise<boolean> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryCatalog();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    list.splice(idx, 1);
    await invalidateCatalogCache();
    return true;
  }
  const db = getDb();
  const deleted = await db
    .delete(schema.productsTable)
    .where(eq(schema.productsTable.id, id))
    .returning({ id: schema.productsTable.id });
  if (deleted.length > 0) {
    await invalidateCatalogCache();
    await syncCatalogSeedFile();
    return true;
  }
  return false;
}

const INITIAL_PROJECTS: ProjectCase[] = [
  {
    id: 'sto',
    seg: 'b2b',
    tag: 'B2B · Одеса',
    title: 'СТО для вантажного транспорту',
    img: '/assets/energocomfort/sto_110kw.jpg.webp',
    task: 'Забезпечити безперебійну роботу енергоємного обладнання (підйомників, компресорів) в умовах лімітів потужності мережі.',
    solution: 'Змонтовано сонячне поле 110 кВт, встановлено трифазний гібридний інвертор 80 кВт та блок акумуляторів ємністю 160 кВт·год.',
    specs: 'PV 110 кВт · Гібрид 80 кВт · АКБ 160 кВт·год',
    result: 'Денне заміщення власного споживання та тривала автономність сервісу навіть під час тривалих відключень.',
  },
  {
    id: 'factory',
    seg: 'b2b',
    tag: 'B2B · Одеська обл.',
    title: 'Завод з виробництва тротуарної плитки',
    img: '/assets/energocomfort/factory_110kw.png.webp',
    task: 'Зменшити навантаження на електромережу та оптимізувати денні витрати промислового виробництва.',
    solution: 'Промислове покрівельне сонячне поле потужністю 110 кВт із мережевою та гібридною архітектурою 380 В.',
    specs: 'PV 110 кВт · Промислова СЕС · 380 В',
    result: 'Стабільна генерація для виробничої лінії у робочу зміну та швидка окупність обладнання.',
  },
  {
    id: 'school',
    seg: 'b2b',
    tag: 'B2B · Заклад освіти',
    title: 'Навчальний заклад',
    img: '/assets/energocomfort/school_55kw.png.webp',
    task: 'Забезпечити безперервний навчальний процес освітленням та живленням систем безпеки і серверів.',
    solution: 'Монтаж 55 кВт сонячних панелей та балансування критичного навантаження на 3-фазній мережі.',
    specs: 'PV 55 кВт · 3 фази · Проєкт під ключ',
    result: 'Безперебійна робота навчального комплексу під час графіків відключень.',
  },
  {
    id: 'hotel',
    seg: 'b2b',
    tag: 'B2B · Узбережжя',
    title: 'Готельний комплекс',
    img: '/assets/energocomfort/hotel_35kw.png.webp',
    task: 'Провести аудит споживання та організувати автоматичне резервування інженерних систем готелю.',
    solution: 'Сонячне поле 35 кВт, високовольтний гібридний інвертор Deye 30 кВт та блок АКБ 30 кВт·год.',
    specs: 'PV 35 кВт · Deye 30 кВт · АКБ 30 кВт·год',
    result: 'Миттєве перемикання без зупинки сервісу, ліфтів, насосів та систем кондиціонування для гостей.',
  },
  {
    id: 'recreation',
    seg: 'b2b',
    tag: 'B2B · Одеська обл.',
    title: 'База відпочинку',
    img: '/assets/energocomfort/recreation_36kw.jpg.webp',
    task: 'Забезпечити безперебійне енергопостачання та оптимізувати витрати у піковий курортний сезон.',
    solution: 'Встановлено 60 сонячних панелей (36 кВт), трифазний інвертор Deye 30 кВт та акумуляторний блок 30,6 кВт·год.',
    specs: 'PV 36 кВт · Deye 30 кВт · АКБ 30,6 кВт·год',
    result: 'Повна автономність ключової інфраструктури комплексу та зниження рахунків за електроенергію.',
  },
  {
    id: 'office',
    seg: 'b2b',
    tag: 'B2B · Центр Одеси',
    title: 'Офісний центр',
    img: '/assets/energocomfort/office_16kw.png.webp',
    task: 'Живлення робочих місць, серверної групи, зв’язку та клімат-контролю без простоїв.',
    solution: 'СЕС 16 кВт, гібридний інвертор 12 кВт та запас енергії в АКБ LiFePO4 20 кВт·год.',
    specs: 'PV 16 кВт · Інвертор 12 кВт · АКБ 20 кВт·год',
    result: 'Команда працює у штатному режимі за будь-яких мережевих обмежень.',
  },
  {
    id: 'houseSolar',
    seg: 'b2c',
    tag: 'B2C · Одеський р-н',
    title: 'Приватний будинок із СЕС',
    img: '/assets/energocomfort/house_6kw.png.webp',
    task: 'Власна денна генерація та надійний нічний резерв для родини.',
    solution: 'Сонячне поле 6 кВт, гібридний інвертор 10 кВт і акумуляторна система 15 кВт·год.',
    specs: 'PV 6 кВт · Інвертор 10 кВт · АКБ 15 кВт·год',
    result: 'Стабільне живлення будинку незалежно від зовнішньої мережі та економія на тарифі.',
  },
  {
    id: 'houseBackup',
    seg: 'b2c',
    tag: 'B2C · Одеса',
    title: 'Резервне живлення квартири та дому',
    img: '/assets/energocomfort/backup_deye_8kw.jpg.webp',
    task: 'Тихий автопідхват опалення, освітлення та побутової техніки без втрати простору в кімнатах.',
    solution: 'Однофазний гібридний інвертор Deye 6–8 кВт та компактний LiFePO4 блок Deye 12 кВт·год із захистом AC/DC.',
    specs: 'Без СЕС · Deye 6–8 кВт (1ф) · АКБ 12 кВт·год',
    result: 'Повністю автоматизована тиха система резервного живлення з можливістю подальшого підключення панелей.',
  },
];

export async function seedProjectsIfEmpty(): Promise<void> {
  const db = getDb();
  const [cntRow] = await db.select({ cnt: count() }).from(schema.projectsTable);
  if (Number(cntRow?.cnt ?? 0) > 0) return;

  let seedList: ProjectCase[] = INITIAL_PROJECTS;
  if (fs.existsSync(SEED_PROJECTS_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SEED_PROJECTS_PATH, 'utf-8')) as ProjectCase[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        seedList = parsed;
      }
    } catch {
      seedList = INITIAL_PROJECTS;
    }
  } else {
    writeJsonFileAtomic(SEED_PROJECTS_PATH, INITIAL_PROJECTS);
  }

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (let idx = 0; idx < seedList.length; idx++) {
      const p = seedList[idx];
      await tx
        .insert(schema.projectsTable)
        .values({
          id: p.id,
          seg: p.seg,
          tag: p.tag,
          title: p.title,
          img: p.img,
          task: p.task,
          solution: p.solution,
          specs: p.specs,
          result: p.result,
          sortOrder: idx + 1,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: schema.projectsTable.id });
    }
  });
  await invalidateProjectsCache();
}

function readSeedProjectsList(): ProjectCase[] {
  if (fs.existsSync(SEED_PROJECTS_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SEED_PROJECTS_PATH, 'utf-8')) as ProjectCase[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // ignore malformed seed file
    }
  }
  return INITIAL_PROJECTS.map((p) => ({ ...p }));
}

export async function listProjectCases(): Promise<ProjectCase[]> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryProjects().slice();
    cachedProjectsList = list;
    return list;
  }
  if (isRedisConfigured()) {
    const redisHit = await redisGetJson<ProjectCase[]>(KEY_PROJECTS_ALL);
    if (redisHit) return redisHit.slice();
  } else if (cachedProjectsList) {
    return cachedProjectsList.slice();
  }

  let list: ProjectCase[];
  {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.projectsTable)
      .orderBy(asc(schema.projectsTable.sortOrder), desc(schema.projectsTable.createdAt));
    list = rows.map(rowToProjectCase);
  }
  if (isRedisConfigured()) {
    await redisSetJson(KEY_PROJECTS_ALL, list, CATALOG_CACHE_TTL_SEC);
  } else {
    cachedProjectsList = list;
  }
  return list.slice();
}

export async function getProjectCaseById(id: string): Promise<ProjectCase | null> {
  const list = await listProjectCases();
  return list.find((p) => p.id === id) ?? null;
}

export async function createProjectCase(input: {
  seg: 'b2b' | 'b2c';
  tag: string;
  title: string;
  img: string;
  task: string;
  solution: string;
  specs: string;
  result: string;
}): Promise<ProjectCase> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryProjects();
    const slugBase = input.title
      .toLowerCase()
      .replace(/[^a-z0-9а-яіїєґ]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36);
    const id = `${slugBase || 'case'}-${Date.now().toString(36)}`;
    const created: ProjectCase = {
      id,
      seg: input.seg === 'b2b' ? 'b2b' : 'b2c',
      tag: input.tag.trim() || (input.seg === 'b2b' ? 'B2B · Одеса' : 'B2C · Одеса'),
      title: input.title.trim(),
      img: input.img.trim() || '/assets/energocomfort/house_6kw.png.webp',
      task: input.task.trim(),
      solution: input.solution.trim(),
      specs: input.specs.trim(),
      result: input.result.trim(),
    };
    list.unshift(created);
    await invalidateProjectsCache();
    return created;
  }
  const db = getDb();
  const now = new Date().toISOString();
  const slugBase = input.title
    .toLowerCase()
    .replace(/[^a-z0-9а-яіїєґ]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  const id = `${slugBase || 'case'}-${Date.now().toString(36)}`;
  const [minRow] = await db
    .select({ minSort: sql<number | null>`MIN(${schema.projectsTable.sortOrder})` })
    .from(schema.projectsTable);
  const nextSort = Number(minRow?.minSort ?? 1) - 1;

  const [inserted] = await db
    .insert(schema.projectsTable)
    .values({
      id,
      seg: input.seg === 'b2b' ? 'b2b' : 'b2c',
      tag: input.tag.trim() || (input.seg === 'b2b' ? 'B2B · Одеса' : 'B2C · Одеса'),
      title: input.title.trim(),
      img: input.img.trim() || '/assets/energocomfort/house_6kw.png.webp',
      task: input.task.trim(),
      solution: input.solution.trim(),
      specs: input.specs.trim(),
      result: input.result.trim(),
      sortOrder: nextSort,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await invalidateProjectsCache();
  await syncProjectsSeedFile();
  return rowToProjectCase(inserted);
}

export async function updateProjectCase(
  id: string,
  patch: Partial<{
    seg: 'b2b' | 'b2c';
    tag: string;
    title: string;
    img: string;
    task: string;
    solution: string;
    specs: string;
    result: string;
  }>,
): Promise<ProjectCase | null> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryProjects();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const existing = list[idx];
    const updated: ProjectCase = {
      ...existing,
      seg: patch.seg === 'b2b' || patch.seg === 'b2c' ? patch.seg : existing.seg,
      tag: patch.tag !== undefined ? patch.tag.trim() : existing.tag,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      img: patch.img !== undefined ? patch.img.trim() : existing.img,
      task: patch.task !== undefined ? patch.task.trim() : existing.task,
      solution: patch.solution !== undefined ? patch.solution.trim() : existing.solution,
      specs: patch.specs !== undefined ? patch.specs.trim() : existing.specs,
      result: patch.result !== undefined ? patch.result.trim() : existing.result,
    };
    list[idx] = updated;
    await invalidateProjectsCache();
    return updated;
  }
  const db = getDb();
  const existing = await getProjectCaseById(id);
  if (!existing) return null;

  const seg = patch.seg === 'b2b' || patch.seg === 'b2c' ? patch.seg : existing.seg;
  const tag = patch.tag !== undefined ? patch.tag.trim() : existing.tag;
  const title = patch.title !== undefined ? patch.title.trim() : existing.title;
  const img = patch.img !== undefined ? patch.img.trim() : existing.img;
  const task = patch.task !== undefined ? patch.task.trim() : existing.task;
  const solution = patch.solution !== undefined ? patch.solution.trim() : existing.solution;
  const specs = patch.specs !== undefined ? patch.specs.trim() : existing.specs;
  const result = patch.result !== undefined ? patch.result.trim() : existing.result;
  const now = new Date().toISOString();

  const [updated] = await db
    .update(schema.projectsTable)
    .set({
      seg,
      tag,
      title,
      img,
      task,
      solution,
      specs,
      result,
      updatedAt: now,
    })
    .where(eq(schema.projectsTable.id, id))
    .returning();

  await invalidateProjectsCache();
  await syncProjectsSeedFile();
  return updated ? rowToProjectCase(updated) : null;
}

export async function deleteProjectCase(id: string): Promise<boolean> {
  if (!isDatabaseConfigured()) {
    const list = getInMemoryProjects();
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    list.splice(idx, 1);
    await invalidateProjectsCache();
    return true;
  }
  const db = getDb();
  const deleted = await db
    .delete(schema.projectsTable)
    .where(eq(schema.projectsTable.id, id))
    .returning({ id: schema.projectsTable.id });
  if (deleted.length > 0) {
    await invalidateProjectsCache();
    await syncProjectsSeedFile();
    return true;
  }
  return false;
}

export async function listSitemapProductEntries(): Promise<
  Array<{ id: string; title: string; img: string; updatedAt: string }>
> {
  if (isRedisConfigured()) {
    const redisHit = await redisGetJson<Array<{ id: string; title: string; img: string; updatedAt: string }>>(
      KEY_SITEMAP_PRODUCTS,
    );
    if (redisHit) return redisHit;
  } else if (cachedSitemapProducts) {
    return cachedSitemapProducts;
  }
  let entries: Array<{ id: string; title: string; img: string; updatedAt: string }>;
  if (!isDatabaseConfigured()) {
    const seedUpdatedAt = getSeedFileMtimeIso(SEED_CATALOG_PATH);
    entries = (await ensureCatalogCache())
      .filter((p) => p.isVisible !== false)
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => ({
        id: p.id,
        title: p.title || '',
        img: p.img || '',
        updatedAt: seedUpdatedAt,
      }));
  } else {
    const db = getDb();
    const rows = await db
      .select({
        id: schema.productsTable.id,
        title: schema.productsTable.title,
        img: schema.productsTable.img,
        updatedAt: schema.productsTable.updatedAt,
      })
      .from(schema.productsTable)
      .where(eq(schema.productsTable.isVisible, 1))
      .orderBy(asc(schema.productsTable.id));

    entries = rows.map((r) => ({
      id: r.id,
      title: r.title || '',
      img: preferWebpAssetUrl(r.img || ''),
      updatedAt: r.updatedAt || new Date().toISOString(),
    }));
  }
  if (isRedisConfigured()) {
    await redisSetJson(KEY_SITEMAP_PRODUCTS, entries, CATALOG_CACHE_TTL_SEC);
  } else {
    cachedSitemapProducts = entries;
  }
  return entries;
}

export async function listSitemapCategoryEntries(): Promise<
  Array<{ cat: string; updatedAt: string; itemCount: number }>
> {
  if (isRedisConfigured()) {
    const redisHit = await redisGetJson<Array<{ cat: string; updatedAt: string; itemCount: number }>>(
      KEY_SITEMAP_CATEGORIES,
    );
    if (redisHit) return redisHit;
  } else if (cachedSitemapCategories) {
    return cachedSitemapCategories;
  }

  let entries: Array<{ cat: string; updatedAt: string; itemCount: number }>;
  if (!isDatabaseConfigured()) {
    const seedUpdatedAt = getSeedFileMtimeIso(SEED_CATALOG_PATH);
    const counts = new Map<string, number>();
    for (const item of await ensureCatalogCache()) {
      if (item.isVisible === false) continue;
      const cat = String(item.cat || '');
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    entries = Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cat, itemCount]) => ({ cat, updatedAt: seedUpdatedAt, itemCount }));
  } else {
    const db = getDb();
    const rows = await db
      .select({
        cat: schema.productsTable.cat,
        lastUpdated: sql<string | null>`MAX(${schema.productsTable.updatedAt})`,
        itemCount: count(),
      })
      .from(schema.productsTable)
      .where(eq(schema.productsTable.isVisible, 1))
      .groupBy(schema.productsTable.cat)
      .orderBy(asc(schema.productsTable.cat));

    entries = rows.map((r) => ({
      cat: r.cat || '',
      updatedAt: r.lastUpdated || new Date().toISOString(),
      itemCount: Number(r.itemCount || 0),
    }));
  }
  if (isRedisConfigured()) {
    await redisSetJson(KEY_SITEMAP_CATEGORIES, entries, CATALOG_CACHE_TTL_SEC);
  } else {
    cachedSitemapCategories = entries;
  }
  return entries;
}

export async function getLatestCatalogOrProjectUpdatedAt(): Promise<string> {
  if (isRedisConfigured()) {
    const redisHit = await redisGetJson<string>(KEY_LATEST_UPDATED_AT);
    if (redisHit) return redisHit;
  } else if (cachedLatestCatalogOrProjectUpdatedAt) {
    return cachedLatestCatalogOrProjectUpdatedAt;
  }

  let latest: string;
  if (!isDatabaseConfigured()) {
    const dates = [
      getSeedFileMtimeIso(SEED_CATALOG_PATH),
      getSeedFileMtimeIso(SEED_PROJECTS_PATH),
    ].sort();
    latest = dates[dates.length - 1] || new Date().toISOString();
  } else {
    const db = getDb();
    const [[prodMax], [projMax]] = await Promise.all([
      db.select({ latest: sql<string | null>`MAX(${schema.productsTable.updatedAt})` }).from(schema.productsTable),
      db.select({ latest: sql<string | null>`MAX(${schema.projectsTable.updatedAt})` }).from(schema.projectsTable),
    ]);
    const dates = [prodMax?.latest, projMax?.latest].filter((v): v is string => Boolean(v));
    dates.sort();
    latest = dates[dates.length - 1] || new Date().toISOString();
  }
  if (isRedisConfigured()) {
    await redisSetJson(KEY_LATEST_UPDATED_AT, latest, CATALOG_CACHE_TTL_SEC);
  } else {
    cachedLatestCatalogOrProjectUpdatedAt = latest;
  }
  return latest;
}

export async function getRecentCatalogAndProjectChanges(limit = 12): Promise<RecentChangeRecord[]> {
  if (!isDatabaseConfigured()) {
    return [];
  }
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(30, Math.round(limit)));
  const [prodRows, projRows] = await Promise.all([
    db
      .select({
        id: schema.productsTable.id,
        title: schema.productsTable.title,
        updatedAt: schema.productsTable.updatedAt,
      })
      .from(schema.productsTable)
      .orderBy(desc(schema.productsTable.updatedAt))
      .limit(safeLimit),
    db
      .select({
        id: schema.projectsTable.id,
        title: schema.projectsTable.title,
        updatedAt: schema.projectsTable.updatedAt,
      })
      .from(schema.projectsTable)
      .orderBy(desc(schema.projectsTable.updatedAt))
      .limit(safeLimit),
  ]);

  const combined: RecentChangeRecord[] = [
    ...prodRows.map((r) => ({ kind: 'product' as const, id: r.id, title: r.title, updatedAt: r.updatedAt })),
    ...projRows.map((r) => ({ kind: 'project' as const, id: r.id, title: r.title, updatedAt: r.updatedAt })),
  ];
  combined.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return combined.slice(0, safeLimit);
}
