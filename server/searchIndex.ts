import crypto from 'node:crypto';
import type {
  Product,
  SearchIndexFileStatus,
  SearchIndexMissingDescriptionItem,
  SearchIndexStatusReport,
  SearchIndexTrigger,
} from '../src/types.ts';
import {
  invalidateAllPublicCaches,
  seoFeedCache,
  setCachedSsrSnapshotEntry,
} from './cache.ts';
import {
  getLatestCatalogOrProjectUpdatedAt,
  getSetting,
  getSocialLinks,
  invalidateCatalogCache as invalidateDbCatalogCache,
  invalidateProjectsCache,
  listProducts,
  listProjectCases,
  listSitemapCategoryEntries,
  listSitemapProductEntries,
  setSetting,
} from './db.ts';
import { getActiveStorefrontRate, getCachedActiveRateSync } from './exchangeRate.ts';
import { logger } from './logger.ts';
import {
  buildAiCatalogManifest,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildMerchantFeedXml,
  buildRobotsTxt,
} from './seo.ts';
import { generateSitemapXml, SITEMAP_INFO_PAGES } from './sitemap.ts';

const SETTING_AUTO_SYNC = 'seo_search_auto_sync';
const SETTING_SYNC_STATE = 'seo_search_sync_state';
const DEFAULT_BASE_URL = 'https://energocomfort.shop';
const AUTO_REBUILD_DEBOUNCE_MS = 800;

interface PersistedSearchSyncMeta {
  lastRebuiltAt: string;
  lastTrigger: SearchIndexTrigger;
  lastDurationMs: number;
  baseUrl: string;
  files: Array<{
    id: SearchIndexFileStatus['id'];
    sizeBytes: number;
    itemCount: number;
    etag: string;
    updatedAt: string;
  }>;
}

let autoRebuildTimer: NodeJS.Timeout | null = null;
let pendingTrigger: SearchIndexTrigger = 'product_mutation';
let pendingBaseUrl: string | null = null;
let rebuildInFlight: Promise<SearchIndexStatusReport> | null = null;
let lastKnownBaseUrl = DEFAULT_BASE_URL;

export function makeWeakEtag(payload: string): string {
  const hash = crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16);
  return `W/"${hash}"`;
}

function resolveDefaultBaseUrl(explicit?: string): string {
  const candidate = (explicit || process.env.APP_URL || lastKnownBaseUrl || DEFAULT_BASE_URL).trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return candidate.replace(/\/+$/, '');
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_BASE_URL;
}

function buildStaticFileDescriptors(): Array<{
  id: SearchIndexFileStatus['id'];
  path: string;
  aliases: string[];
  titleUk: string;
  titleRu: string;
  purposeUk: string;
  purposeRu: string;
  contentType: string;
}> {
  return [
    {
      id: 'robots',
      path: '/robots.txt',
      aliases: [],
      titleUk: 'Robots.txt (правила обходу)',
      titleRu: 'Robots.txt (правила обхода)',
      purposeUk: 'Відкриває індексацію для Google, Bing, Applebot і ШІ-пошуковиків (OAI-SearchBot, GPTBot, PerplexityBot, ClaudeBot), вказує посилання на всі файли нижче.',
      purposeRu: 'Открывает индексацию для Google, Bing, Applebot и ИИ-поисковиков (OAI-SearchBot, GPTBot, PerplexityBot, ClaudeBot), указывает ссылки на все файлы ниже.',
      contentType: 'text/plain; charset=utf-8',
    },
    {
      id: 'sitemap',
      path: '/sitemap.xml',
      aliases: [],
      titleUk: 'Sitemap XML (карта сайту)',
      titleRu: 'Sitemap XML (карта сайта)',
      purposeUk: 'Список усіх публічних сторінок, категорій та видимих товарів із фото та датами оновлення для Google Search Console і Bing Webmaster.',
      purposeRu: 'Список всех публичных страниц, категорий и видимых товаров с фото и датами обновления для Google Search Console и Bing Webmaster.',
      contentType: 'application/xml; charset=utf-8',
    },
    {
      id: 'feed',
      path: '/feed.xml',
      aliases: ['/products.xml'],
      titleUk: 'Товарний фід Google Shopping / Meta',
      titleRu: 'Товарный фид Google Shopping / Meta',
      purposeUk: 'RSS 2.0 фід із цінами в гривнях за активним комерційним курсом, SKU, наявністю та актуальними описами товарів.',
      purposeRu: 'RSS 2.0 фид с ценами в гривнах по активному коммерческому курсу, SKU, наличием и актуальными описаниями товаров.',
      contentType: 'application/xml; charset=utf-8',
    },
    {
      id: 'llms',
      path: '/llms.txt',
      aliases: [],
      titleUk: 'LLMs.txt (стисла база для ШІ)',
      titleRu: 'LLMs.txt (краткая база для ИИ)',
      purposeUk: 'Короткий структурований довідник у Markdown: компанія, категорії, рекомендовані товари, послуги, стандарти IEC 62446-1 та FAQ.',
      purposeRu: 'Краткий структурированный справочник в Markdown: компания, категории, рекомендуемые товары, услуги, стандарты IEC 62446-1 и FAQ.',
      contentType: 'text/plain; charset=utf-8',
    },
    {
      id: 'llms-full',
      path: '/llms-full.txt',
      aliases: [],
      titleUk: 'LLMs-Full.txt (повний каталог для ШІ)',
      titleRu: 'LLMs-Full.txt (полный каталог для ИИ)',
      purposeUk: 'Повний знімок усіх видимих товарів у Markdown із характеристиками, цінами та оновленими UA/RU описами для ШІ-пошукових систем.',
      purposeRu: 'Полный снимок всех видимых товаров в Markdown с характеристиками, ценами и обновлёнными UA/RU описаниями для ИИ-поисковых систем.',
      contentType: 'text/plain; charset=utf-8',
    },
    {
      id: 'ard',
      path: '/.well-known/ard.json',
      aliases: ['/.well-known/ai-catalog.json', '/ai-catalog.json'],
      titleUk: 'AI Discovery Manifest (ARD 1.0)',
      titleRu: 'AI Discovery Manifest (ARD 1.0)',
      purposeUk: 'Машиночитаний JSON-каталог сторінок, категорій, прикладів запитів і популярних товарів для ШІ-агентів та сучасного пошуку.',
      purposeRu: 'Машиночитаемый JSON-каталог страниц, категорий, примеров запросов и популярных товаров для ИИ-агентов и современного поиска.',
      contentType: 'application/json; charset=utf-8',
    },
    {
      id: 'ssr',
      path: '/',
      aliases: ['/shop', '/services', '/projects', '/credit-terms', '/contacts'],
      titleUk: 'SSR HTML + Schema.org JSON-LD + Пошук',
      titleRu: 'SSR HTML + Schema.org JSON-LD + Поиск',
      purposeUk: 'Знімок даних для предрендерингу сторінок без JS (meta, Product/Offer, FAQPage, Service) та внутрішній пошук за UA/RU описами і характеристиками.',
      purposeRu: 'Снимок данных для предрендеринга страниц без JS (meta, Product/Offer, FAQPage, Service) и внутренний поиск по UA/RU описаниям и характеристикам.',
      contentType: 'text/html; charset=utf-8',
    },
  ];
}

function computeProductDescriptionStats(allProducts: Product[], projectsCount: number): {
  stats: SearchIndexStatusReport['stats'];
  missingDescriptions: SearchIndexMissingDescriptionItem[];
} {
  const visible = allProducts.filter((p) => p.isVisible !== false);
  let withDescriptionUk = 0;
  let withDescriptionRu = 0;
  let withBothDescriptions = 0;
  let missingBothDescriptions = 0;
  let withSpecsCount = 0;
  let inStockProducts = 0;
  let zeroPriceProducts = 0;

  const missingDescriptions: SearchIndexMissingDescriptionItem[] = [];

  for (const p of visible) {
    const hasUk = p.description.trim().length > 0;
    const hasRu = (p.descriptionRu ?? '').trim().length > 0;
    if (hasUk) withDescriptionUk += 1;
    if (hasRu) withDescriptionRu += 1;
    if (hasUk && hasRu) withBothDescriptions += 1;
    if (!hasUk && !hasRu) missingBothDescriptions += 1;
    if ((p.specs ?? []).length > 0) withSpecsCount += 1;
    if (p.inStock) inStockProducts += 1;
    if (!(p.price > 0)) zeroPriceProducts += 1;

    if (!hasUk || !hasRu) {
      missingDescriptions.push({
        id: p.id,
        sku: p.sku || p.id,
        title: p.title,
        cat: p.cat,
        missingUk: !hasUk,
        missingRu: !hasRu,
      });
    }
  }

  // Prioritize items missing BOTH UA and RU first
  missingDescriptions.sort((a, b) => {
    const aScore = Number(a.missingUk) + Number(a.missingRu);
    const bScore = Number(b.missingUk) + Number(b.missingRu);
    if (aScore !== bScore) return bScore - aScore;
    return a.title.localeCompare(b.title);
  });

  return {
    stats: {
      totalProducts: allProducts.length,
      visibleProducts: visible.length,
      hiddenProducts: allProducts.length - visible.length,
      inStockProducts,
      zeroPriceProducts,
      withDescriptionUk,
      withDescriptionRu,
      withBothDescriptions,
      missingBothDescriptions,
      withSpecsCount,
      projectsCount,
    },
    missingDescriptions: missingDescriptions.slice(0, 60),
  };
}

export async function isSearchAutoSyncEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_AUTO_SYNC).catch(() => null);
  if (raw === null) return true;
  return raw !== 'false';
}

export async function setSearchAutoSyncEnabled(enabled: boolean): Promise<boolean> {
  await setSetting(SETTING_AUTO_SYNC, enabled ? 'true' : 'false');
  return enabled;
}

async function readPersistedSyncMeta(): Promise<PersistedSearchSyncMeta | null> {
  const raw = await getSetting(SETTING_SYNC_STATE).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PersistedSearchSyncMeta;
    if (parsed && typeof parsed.lastRebuiltAt === 'string' && Array.isArray(parsed.files)) {
      return parsed;
    }
  } catch {
    // Ignore malformed persisted state
  }
  return null;
}

async function writePersistedSyncMeta(meta: PersistedSearchSyncMeta): Promise<void> {
  await setSetting(SETTING_SYNC_STATE, JSON.stringify(meta)).catch(() => {
    // Keep non-fatal if DB write fails in transient state
  });
}

function getCacheKeyForFile(id: SearchIndexFileStatus['id'], baseUrl: string): string {
  switch (id) {
    case 'robots':
      return `robots|${baseUrl}`;
    case 'sitemap':
      return `sitemap|${baseUrl}`;
    case 'feed':
      return `feed|${baseUrl}`;
    case 'llms':
      return `llms|${baseUrl}`;
    case 'llms-full':
      return `llms-full|${baseUrl}`;
    case 'ard':
      return `ard|${baseUrl}`;
    case 'ssr':
      return `ssr|${baseUrl}`;
  }
}

export async function getSearchIndexStatus(options?: { baseUrl?: string }): Promise<SearchIndexStatusReport> {
  const baseUrl = resolveDefaultBaseUrl(options?.baseUrl);
  lastKnownBaseUrl = baseUrl;

  const [autoSyncEnabled, persisted, allProducts, projectCases, latestDataUpdatedAt, rateInfo] = await Promise.all([
    isSearchAutoSyncEnabled(),
    readPersistedSyncMeta(),
    listProducts({ includeHidden: true }).catch(() => []),
    listProjectCases().catch(() => []),
    getLatestCatalogOrProjectUpdatedAt().catch(() => new Date().toISOString()),
    getActiveStorefrontRate().catch(() => null),
  ]);

  const usdUahRate = rateInfo?.rate ?? getCachedActiveRateSync();
  const { stats, missingDescriptions } = computeProductDescriptionStats(allProducts, projectCases.length);
  const descriptors = buildStaticFileDescriptors();
  const persistedById = new Map((persisted?.files ?? []).map((f) => [f.id, f]));

  const files: SearchIndexFileStatus[] = descriptors.map((desc) => {
    const cacheEntry = desc.id === 'ssr' ? undefined : seoFeedCache.get(getCacheKeyForFile(desc.id, baseUrl));
    const saved = persistedById.get(desc.id);
    const sizeBytes = cacheEntry ? Buffer.byteLength(cacheEntry.body, 'utf8') : saved?.sizeBytes ?? 0;
    const etag = cacheEntry?.etag ?? saved?.etag ?? '';
    const updatedAt = cacheEntry
      ? new Date(cacheEntry.cachedAt).toISOString()
      : saved?.updatedAt ?? latestDataUpdatedAt;

    const defaultItemCount =
      desc.id === 'sitemap'
        ? SITEMAP_INFO_PAGES.length + 5 + stats.visibleProducts
        : desc.id === 'feed'
          ? allProducts.filter((p) => p.isVisible !== false && p.price > 0).length
          : desc.id === 'llms' || desc.id === 'llms-full' || desc.id === 'ssr'
            ? stats.visibleProducts
            : desc.id === 'ard'
              ? 13 + Math.min(12, stats.visibleProducts)
              : 12;

    return {
      ...desc,
      sizeBytes,
      itemCount: saved?.itemCount ?? defaultItemCount,
      etag,
      updatedAt,
      warmed: desc.id === 'ssr' ? Boolean(saved) : Boolean(cacheEntry),
    };
  });

  return {
    autoSyncEnabled,
    lastRebuiltAt: persisted?.lastRebuiltAt ?? null,
    lastTrigger: persisted?.lastTrigger ?? null,
    lastDurationMs: persisted?.lastDurationMs ?? 0,
    latestDataUpdatedAt,
    usdUahRate,
    baseUrl,
    stats,
    files,
    missingDescriptions,
  };
}

export async function rebuildAllSearchArtifacts(options?: {
  baseUrl?: string;
  trigger?: SearchIndexTrigger;
}): Promise<SearchIndexStatusReport> {
  if (rebuildInFlight) {
    return rebuildInFlight;
  }

  const run = async (): Promise<SearchIndexStatusReport> => {
    const startedAt = Date.now();
    const baseUrl = resolveDefaultBaseUrl(options?.baseUrl);
    const trigger: SearchIndexTrigger = options?.trigger ?? 'manual';
    lastKnownBaseUrl = baseUrl;

    // 1. Invalidate all DB & HTTP/SSR/SEO caches so every file reflects latest DB state
    await Promise.all([invalidateDbCatalogCache(), invalidateProjectsCache()]);
    invalidateAllPublicCaches();

    // 2. Load fresh database records (products with UA/RU descriptions, projects, sitemap rows, rate, socials)
    const [
      allProducts,
      projectCases,
      sitemapCategories,
      sitemapProducts,
      latestDataUpdatedAt,
      rateInfo,
      socialLinks,
      autoSyncEnabled,
    ] = await Promise.all([
      listProducts({ includeHidden: true }).catch(() => []),
      listProjectCases().catch(() => []),
      listSitemapCategoryEntries().catch(() => []),
      listSitemapProductEntries().catch(() => []),
      getLatestCatalogOrProjectUpdatedAt().catch(() => new Date().toISOString()),
      getActiveStorefrontRate().catch(() => null),
      getSocialLinks().catch(() => ({
        telegram: 'https://t.me/+380507777172',
        instagram: '',
        facebook: 'https://www.facebook.com/energocomfort.shop',
        youtube: '',
        viber: '',
        tiktok: '',
      })),
      isSearchAutoSyncEnabled(),
    ]);

    const visibleProducts = allProducts.filter((p) => p.isVisible !== false);
    const usdUahRate = rateInfo?.rate ?? getCachedActiveRateSync();
    const nowIso = new Date().toISOString();

    // 3. Rebuild ALL search & AI discovery files and warm cache immediately
    const robotsTxt = buildRobotsTxt({ baseUrl, lastUpdatedIso: latestDataUpdatedAt });
    const sitemapXml = generateSitemapXml({
      baseUrl,
      categories: sitemapCategories,
      products: sitemapProducts,
      infoLastMod: latestDataUpdatedAt,
    });
    const feedXml = buildMerchantFeedXml({
      baseUrl,
      products: visibleProducts,
      usdUahRate,
    });
    const llmsTxt = buildLlmsTxt({
      baseUrl,
      products: visibleProducts,
      projectCases,
      usdUahRate,
      lastUpdatedIso: latestDataUpdatedAt,
    });
    const llmsFullTxt = buildLlmsFullTxt({
      baseUrl,
      products: visibleProducts,
      projectCases,
      usdUahRate,
      lastUpdatedIso: latestDataUpdatedAt,
    });
    const ardManifest = buildAiCatalogManifest({
      baseUrl,
      products: visibleProducts,
      projectCases,
      usdUahRate,
    });
    const ardJson = JSON.stringify(ardManifest);

    // Warm SSR snapshot cache so the next bot/user request immediately gets fresh descriptions & prices
    setCachedSsrSnapshotEntry({
      products: visibleProducts,
      projects: projectCases,
      socialLinks,
      usdUahRate,
    });

    const cachedAtMs = Date.now();
    const builtPayloads: Array<{
      id: SearchIndexFileStatus['id'];
      contentType: string;
      body: string;
      itemCount: number;
    }> = [
      {
        id: 'robots',
        contentType: 'text/plain; charset=utf-8',
        body: robotsTxt,
        itemCount: 12,
      },
      {
        id: 'sitemap',
        contentType: 'application/xml; charset=utf-8',
        body: sitemapXml,
        itemCount: SITEMAP_INFO_PAGES.length + sitemapCategories.length + sitemapProducts.length,
      },
      {
        id: 'feed',
        contentType: 'application/xml; charset=utf-8',
        body: feedXml,
        itemCount: visibleProducts.filter((p) => p.price > 0).length,
      },
      {
        id: 'llms',
        contentType: 'text/plain; charset=utf-8',
        body: llmsTxt,
        itemCount: visibleProducts.length,
      },
      {
        id: 'llms-full',
        contentType: 'text/plain; charset=utf-8',
        body: llmsFullTxt,
        itemCount: visibleProducts.length,
      },
      {
        id: 'ard',
        contentType: 'application/json; charset=utf-8',
        body: ardJson,
        itemCount: ardManifest.entries.length,
      },
    ];

    const persistedFiles: PersistedSearchSyncMeta['files'] = [];
    const descriptors = buildStaticFileDescriptors();
    const descriptorById = new Map(descriptors.map((d) => [d.id, d]));

    const files: SearchIndexFileStatus[] = builtPayloads.map((item) => {
      const etag = makeWeakEtag(item.body);
      seoFeedCache.set(getCacheKeyForFile(item.id, baseUrl), {
        etag,
        contentType: item.contentType,
        body: item.body,
        cachedAt: cachedAtMs,
      });
      const sizeBytes = Buffer.byteLength(item.body, 'utf8');
      persistedFiles.push({
        id: item.id,
        sizeBytes,
        itemCount: item.itemCount,
        etag,
        updatedAt: nowIso,
      });
      return {
        ...descriptorById.get(item.id)!,
        sizeBytes,
        itemCount: item.itemCount,
        etag,
        updatedAt: nowIso,
        warmed: true,
      };
    });

    const ssrSnapshotSize = Buffer.byteLength(
      JSON.stringify({ productsCount: visibleProducts.length, projectsCount: projectCases.length }),
      'utf8',
    );
    const ssrEtag = makeWeakEtag(`${visibleProducts.length}|${projectCases.length}|${latestDataUpdatedAt}|${usdUahRate ?? 0}`);
    persistedFiles.push({
      id: 'ssr',
      sizeBytes: ssrSnapshotSize,
      itemCount: visibleProducts.length,
      etag: ssrEtag,
      updatedAt: nowIso,
    });
    files.push({
      ...descriptorById.get('ssr')!,
      sizeBytes: ssrSnapshotSize,
      itemCount: visibleProducts.length,
      etag: ssrEtag,
      updatedAt: nowIso,
      warmed: true,
    });

    const lastDurationMs = Math.max(1, Date.now() - startedAt);
    const { stats, missingDescriptions } = computeProductDescriptionStats(allProducts, projectCases.length);

    await writePersistedSyncMeta({
      lastRebuiltAt: nowIso,
      lastTrigger: trigger,
      lastDurationMs,
      baseUrl,
      files: persistedFiles,
    });

    logger.info(
      {
        trigger,
        durationMs: lastDurationMs,
        visibleProducts: stats.visibleProducts,
        withDescriptionUk: stats.withDescriptionUk,
        withDescriptionRu: stats.withDescriptionRu,
      },
      'Rebuilt all search and AI discovery files',
    );

    return {
      autoSyncEnabled,
      lastRebuiltAt: nowIso,
      lastTrigger: trigger,
      lastDurationMs,
      latestDataUpdatedAt,
      usdUahRate,
      baseUrl,
      stats,
      files,
      missingDescriptions,
    };
  };

  rebuildInFlight = run().finally(() => {
    rebuildInFlight = null;
  });
  return rebuildInFlight;
}

export function scheduleAutoSearchRebuild(trigger: SearchIndexTrigger, baseUrl?: string): void {
  pendingTrigger = trigger;
  if (baseUrl) {
    pendingBaseUrl = baseUrl;
    lastKnownBaseUrl = resolveDefaultBaseUrl(baseUrl);
  }
  if (autoRebuildTimer) {
    clearTimeout(autoRebuildTimer);
  }
  autoRebuildTimer = setTimeout(() => {
    autoRebuildTimer = null;
    const runTrigger = pendingTrigger;
    const runBaseUrl = pendingBaseUrl ?? undefined;
    pendingBaseUrl = null;
    void isSearchAutoSyncEnabled()
      .then((enabled) => {
        if (!enabled) return;
        return rebuildAllSearchArtifacts({ trigger: runTrigger, baseUrl: runBaseUrl });
      })
      .catch((err) => {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err), trigger: runTrigger },
          'Background search index auto-rebuild failed',
        );
      });
  }, AUTO_REBUILD_DEBOUNCE_MS);
  autoRebuildTimer.unref();
}
