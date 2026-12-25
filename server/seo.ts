import type { Product, ProductCategory, ProjectCase, SocialLinksConfig } from '../src/types.ts';
import {
  COMPANY_INFO,
  EXTRA_SERVICES,
  FAQ_ITEMS,
  MONTAGE_SERVICES,
  PROJECTS,
} from '../src/data/siteContent.ts';
import {
  COMMISSIONING_STEPS,
  ENGINEERING_STANDARDS,
  SERVICE_AUTHORITY_SPECS,
  SERVICE_COMPARISON_MATRIX,
  SERVICES_FAQ_ITEMS,
  SERVICES_LAST_UPDATED_ISO,
} from '../src/data/servicesAuthority.ts';
import { isValidProductCategory, type BreadcrumbView } from '../src/lib/breadcrumbs.ts';
import {
  buildLongTailSolarKeywords,
  buildPageJsonLdDocument,
  buildProductOfferJsonLd,
  buildStoreJsonLdEntity,
  CATEGORY_SEO_META,
  resolveGoogleProductCategory,
  resolveProductTypeLabel,
} from '../src/lib/seoSchema.ts';
import { SSR_INITIAL_STATE_SCRIPT_ID, type SsrInitialState } from '../src/lib/ssrHydration.ts';
import { escapeXml } from './sitemap.ts';

export {
  buildProductOfferJsonLd,
  buildStoreJsonLdEntity,
  resolveGoogleProductCategory,
  resolveProductTypeLabel,
};

function safeJsonLdString(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function serializeSsrInitialState(state: SsrInitialState): string {
  return safeJsonLdString(state);
}

function formatServerPriceLabel(priceUsd: number, usdUahRate?: number | null): string {
  if (!(priceUsd > 0)) return 'За запитом';
  if (usdUahRate && usdUahRate > 0) {
    return `${Math.round(priceUsd * usdUahRate).toLocaleString('uk-UA')} ₴ ($${priceUsd.toLocaleString('uk-UA')})`;
  }
  return `$${priceUsd.toLocaleString('uk-UA')}`;
}

function normalizeCompactText(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

const MERCHANT_BRAND_RULES: Array<[RegExp, string]> = [
  [/\bdeye\b/i, 'Deye'],
  [/\b(solax|prosolax)\b/i, 'SolaX'],
  [/\blivoltek\b/i, 'Livoltek'],
  [/\bhuawei\b/i, 'Huawei'],
  [/\bsolis\b/i, 'Solis'],
  [/\bbyd\b/i, 'BYD'],
  [/\bfelicity/i, 'FelicityESS'],
  [/\bdyness\b/i, 'Dyness'],
  [/\bmust\b/i, 'MUST'],
  [/\bja\s*solar\b/i, 'JA Solar'],
  [/\b(tongwei|tw\s*solar)\b/i, 'TW Solar'],
  [/\btrina\b/i, 'Trina Solar'],
  [/\blongi\b/i, 'LONGi'],
  [/\bhanersun\b/i, 'Hanersun'],
  [/\bgcl\b/i, 'GCL'],
  [/\bznshine\b/i, 'ZNSHINE'],
  [/\bulica\b/i, 'Ulica Solar'],
  [/\byro\b|\byrl7\b|\byrsp\b/i, 'YRO'],
  [/\blitiot\b/i, 'Litiot'],
  [/\bvictron\b/i, 'Victron'],
  [/\bpylontech\b/i, 'Pylontech'],
];

export function resolvePublicBrand(product: Product): string {
  const raw = (product.brand || '').trim();
  if (raw && raw.toLowerCase() !== COMPANY_INFO.name.toLowerCase()) {
    return raw;
  }
  const title = product.title || '';
  for (const [pattern, brand] of MERCHANT_BRAND_RULES) {
    if (pattern.test(title)) return brand;
  }
  return raw || COMPANY_INFO.name;
}

export function sanitizeMerchantTitle(title: string, maxLen = 150): string {
  const cleaned = String(title || '')
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateAtWordBoundary(cleaned, maxLen);
}

export function truncateAtWordBoundary(text: string, maxLen: number): string {
  const normalized = normalizeCompactText(text);
  if (normalized.length <= maxLen) return normalized;
  const slice = normalized.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.7) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[,;:–—\-]+$/, '').trim();
}

export function resolveProductDescription(product: Product): string {
  const uk = normalizeCompactText(product.description);
  if (uk) return uk;
  const ru = normalizeCompactText(product.descriptionRu);
  if (ru) return ru;
  return `${sanitizeMerchantTitle(product.title)} (${resolvePublicBrand(product)}). ${product.statusLabel || (product.inStock ? 'В наявності' : 'Під замовлення')}.`;
}

function selectFeaturedSearchProducts(products: Product[], limit = 12): Product[] {
  const visible = products.filter((p) => p.isVisible !== false);
  return [...visible]
    .sort((a, b) => {
      const kitDelta = Number(b.isKit || b.cat === 'kits') - Number(a.isKit || a.cat === 'kits');
      if (kitDelta !== 0) return kitDelta;
      const stockDelta = Number(b.inStock) - Number(a.inStock);
      if (stockDelta !== 0) return stockDelta;
      const priceDelta = Number(b.price > 0) - Number(a.price > 0);
      if (priceDelta !== 0) return priceDelta;
      const descDelta =
        Number(Boolean(normalizeCompactText(b.description) || normalizeCompactText(b.descriptionRu))) -
        Number(Boolean(normalizeCompactText(a.description) || normalizeCompactText(a.descriptionRu)));
      if (descDelta !== 0) return descDelta;
      return a.title.localeCompare(b.title);
    })
    .slice(0, limit);
}

export function buildRobotsTxt(options: { baseUrl: string; lastUpdatedIso?: string }): string {
  const cleanBase = options.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const commonRules = [
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /crm',
    'Disallow: /login',
    'Disallow: /account',
  ];
  const updatedDate = options.lastUpdatedIso?.trim().slice(0, 10);

  return [
    'User-agent: *',
    ...commonRules,
    '',
    'User-agent: OAI-SearchBot',
    ...commonRules,
    '',
    'User-agent: GPTBot',
    ...commonRules,
    '',
    'User-agent: ChatGPT-User',
    ...commonRules,
    '',
    'User-agent: PerplexityBot',
    ...commonRules,
    '',
    'User-agent: ClaudeBot',
    ...commonRules,
    '',
    'User-agent: Claude-SearchBot',
    ...commonRules,
    '',
    'User-agent: Claude-User',
    ...commonRules,
    '',
    'User-agent: Google-Extended',
    ...commonRules,
    '',
    'User-agent: Applebot',
    ...commonRules,
    '',
    'User-agent: Applebot-Extended',
    ...commonRules,
    '',
    'User-agent: bingbot',
    ...commonRules,
    '',
    `Sitemap: ${cleanBase}/sitemap.xml`,
    `# Agentmap: ${cleanBase}/.well-known/ard.json`,
    `# LLMs: ${cleanBase}/llms.txt`,
    `# LLMs-Full: ${cleanBase}/llms-full.txt`,
    `# ARD: ${cleanBase}/.well-known/ai-catalog.json`,
    `# Merchant-Feed: ${cleanBase}/feed.xml`,
    ...(updatedDate ? [`# Last-Updated: ${updatedDate}`] : []),
  ].join('\n');
}

export function buildMerchantFeedXml(options: {
  baseUrl: string;
  products: Product[];
  usdUahRate?: number | null;
}): string {
  const cleanBase = options.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const commercialRate = options.usdUahRate && options.usdUahRate > 0 ? options.usdUahRate : null;
  const items = options.products.filter((p) => p.isVisible !== false && p.price > 0);
  const channelItems = items.map((p) => {
    const link = `${cleanBase}/shop/${encodeURIComponent(p.id)}`;
    const imageLink = p.img
      ? p.img.startsWith('http')
        ? p.img
        : `${cleanBase}${p.img.startsWith('/') ? '' : '/'}${p.img}`
      : `${cleanBase}/assets/energocomfort/sto_110kw.jpg`;
    const availability = p.inStock ? 'in_stock' : 'preorder';
    const hasDiscount = p.oldPrice > p.price && p.price > 0;
    const isPlausibleSale = hasDiscount && p.price / p.oldPrice >= 0.35;
    const formatFeedMoney = (usd: number) =>
      commercialRate ? `${Math.round(usd * commercialRate)} UAH` : `${usd} USD`;
    const priceValue = hasDiscount ? formatFeedMoney(p.oldPrice) : formatFeedMoney(p.price);
    const salePriceValue = isPlausibleSale ? formatFeedMoney(p.price) : '';
    const desc = truncateAtWordBoundary(resolveProductDescription(p), 4800);
    const cleanTitle = sanitizeMerchantTitle(p.title, 150);
    const brand = resolvePublicBrand(p);
    const itemId = p.sku || p.id;

    return [
      '    <item>',
      `      <g:id>${escapeXml(itemId)}</g:id>`,
      `      <g:mpn>${escapeXml(itemId)}</g:mpn>`,
      `      <g:title>${escapeXml(cleanTitle)}</g:title>`,
      `      <g:description>${escapeXml(desc)}</g:description>`,
      `      <g:link>${escapeXml(link)}</g:link>`,
      `      <g:image_link>${escapeXml(imageLink)}</g:image_link>`,
      `      <g:brand>${escapeXml(brand)}</g:brand>`,
      `      <g:product_type>${escapeXml(resolveProductTypeLabel(p.cat))}</g:product_type>`,
      `      <g:google_product_category>${escapeXml(resolveGoogleProductCategory(p.cat))}</g:google_product_category>`,
      '      <g:condition>new</g:condition>',
      `      <g:availability>${availability}</g:availability>`,
      `      <g:price>${escapeXml(priceValue)}</g:price>`,
      ...(salePriceValue ? [`      <g:sale_price>${escapeXml(salePriceValue)}</g:sale_price>`] : []),
      '    </item>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    '    <title>Energo Comfort — Товарний фід</title>',
    `    <link>${escapeXml(cleanBase)}</link>`,
    '    <description>Обладнання СЕС та системи резервного живлення Energo Comfort</description>',
    ...channelItems,
    '  </channel>',
    '</rss>',
  ].join('\n');
}

function buildSsrNavFooter(cleanBase: string): string {
  return [
    '<footer>',
    `<p>${escapeXml(COMPANY_INFO.name)} · ${escapeXml(COMPANY_INFO.address)} · ${escapeXml(COMPANY_INFO.phone1)} · ${escapeXml(COMPANY_INFO.phone2)} · ${escapeXml(COMPANY_INFO.schedule)}</p>`,
    '<nav aria-label="Основна навігація">',
    `<a href="${escapeXml(cleanBase)}/">Головна</a> · `,
    `<a href="${escapeXml(cleanBase)}/shop">Каталог обладнання</a> · `,
    `<a href="${escapeXml(cleanBase)}/services">Послуги та монтаж СЕС</a> · `,
    `<a href="${escapeXml(cleanBase)}/projects">Реалізовані об’єкти</a> · `,
    `<a href="${escapeXml(cleanBase)}/credit-terms">Розстрочка 0% Ощадбанк</a> · `,
    `<a href="${escapeXml(cleanBase)}/payment-delivery">Оплата і доставка</a> · `,
    `<a href="${escapeXml(cleanBase)}/contacts">Контакти</a>`,
    '</nav>',
    '</footer>',
  ].join('');
}

function buildServicesSsrHtml(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const allServices = [...MONTAGE_SERVICES, ...EXTRA_SERVICES];

  const servicesHtml = allServices
    .map((svc) => {
      const spec = SERVICE_AUTHORITY_SPECS[svc.id];
      const bulletsHtml = svc.bullets.map((b) => `<li>${escapeXml(b)}</li>`).join('');
      const metaLine = spec
        ? `<p>${escapeXml(spec.code)} · ${escapeXml(spec.powerRangeUk)} · ${escapeXml(spec.slaUk)} · ${escapeXml(spec.warrantyUk)}</p>`
        : '';
      return [
        `<article id="${escapeXml(svc.id)}">`,
        `<h3>${escapeXml(svc.title)}</h3>`,
        metaLine,
        `<p>${escapeXml(svc.summary)}</p>`,
        `<ul>${bulletsHtml}</ul>`,
        `<p>Вартість / умови: ${escapeXml(svc.priceLabel)}</p>`,
        '</article>',
      ].join('');
    })
    .join('');

  const matrixRowsHtml = SERVICE_COMPARISON_MATRIX.map(
    (r) =>
      `<tr><th scope="row">${escapeXml(r.solutionUk)}</th><td>${escapeXml(r.powerRange)}</td><td>${escapeXml(r.switchTime)}</td><td>${escapeXml(r.protectionUk)}</td><td>${escapeXml(r.timelineUk)}</td><td>${escapeXml(r.warrantyUk)}</td><td>${escapeXml(r.bestForUk)}</td></tr>`,
  ).join('');

  const stepsHtml = COMMISSIONING_STEPS.map(
    (s) =>
      `<li><h3>${escapeXml(s.stepNumber)}. ${escapeXml(s.titleUk)}</h3><p>${escapeXml(s.summaryUk)}</p><p>${escapeXml(s.toolsAndNormsUk)}</p></li>`,
  ).join('');

  const standardsHtml = ENGINEERING_STANDARDS.map(
    (st) => `<li><strong>${escapeXml(st.code)} — ${escapeXml(st.titleUk)}</strong>: ${escapeXml(st.scopeUk)}</li>`,
  ).join('');

  const faqHtml = SERVICES_FAQ_ITEMS.map(
    (f) => `<article><h3>${escapeXml(f.qUk)}</h3><p>${escapeXml(f.aUk)}</p></article>`,
  ).join('');

  return [
    '<main data-ssr-authority="services">',
    '<header>',
    `<p>${escapeXml(COMPANY_INFO.name)} · ${escapeXml(COMPANY_INFO.address)} · Оновлено: <time datetime="${SERVICES_LAST_UPDATED_ISO}">${SERVICES_LAST_UPDATED_ISO}</time></p>`,
    '<h1>Інженерні послуги та монтаж сонячних електростанцій під ключ в Одесі</h1>',
    '<p>Власний монтажно-інженерний підрозділ Energo Comfort виконує проєктування, монтаж гібридних і мережевих СЕС (3–150 кВт), систем резервного живлення LiFePO4 (час перемикання &lt; 10 мс), інструментальний енергоаудит, сервісне ТО та супровід підключення «Активного споживача» (Net Billing) за стандартами IEC 62446-1 і ПУЕ з офіційною гарантією 5 років на електромонтаж.</p>',
    '</header>',
    `<section><h2>01–02. Каталог інженерних і монтажних послуг</h2>${servicesHtml}</section>`,
    `<section><h2>03. Порівняльна матриця інженерних рішень</h2><table><thead><tr><th>Тип рішення</th><th>Потужність / Ємність</th><th>Перемикання</th><th>Обов’язковий захист DC/AC</th><th>Термін</th><th>Гарантія</th><th>Призначення</th></tr></thead><tbody>${matrixRowsHtml}</tbody></table></section>`,
    `<section><h2>04. 5 етапів пусконалагодження СЕС і ДБЖ (IEC 62446-1)</h2><ol>${stepsHtml}</ol></section>`,
    `<section><h2>05. Нормативна база та державні програми</h2><ul>${standardsHtml}</ul></section>`,
    `<section><h2>06. Часті технічні запитання</h2>${faqHtml}</section>`,
    `<footer><p>${escapeXml(COMPANY_INFO.name)} · ${escapeXml(COMPANY_INFO.address)} · ${escapeXml(COMPANY_INFO.phone1)} · <a href="${escapeXml(cleanBase)}/services">${escapeXml(cleanBase)}/services</a></p></footer>`,
    '</main>',
  ].join('');
}

function buildHomeSsrHtml(cleanBase: string, products: Product[] = [], usdUahRate?: number | null): string {
  const categories = (['kits', 'inverters', 'batteries', 'panels', 'parts'] as const)
    .map(
      (cat) =>
        `<li><a href="${escapeXml(cleanBase)}/shop?cat=${cat}">${escapeXml(CATEGORY_SEO_META[cat].breadcrumb)}</a> — ${escapeXml(CATEGORY_SEO_META[cat].description)}</li>`,
    )
    .join('');

  const featuredProductsHtml = products
    .slice(0, 8)
    .map((p) => {
      const priceLabel = formatServerPriceLabel(p.price, usdUahRate);
      return `<li><a href="${escapeXml(cleanBase)}/shop/${encodeURIComponent(p.id)}">${escapeXml(p.title)}</a> · ${escapeXml(p.brand || COMPANY_INFO.name)} · ${escapeXml(priceLabel)} · ${escapeXml(p.statusLabel)}</li>`;
    })
    .join('');

  const servicesSummaryHtml = [...MONTAGE_SERVICES, ...EXTRA_SERVICES]
    .slice(0, 6)
    .map((svc) => `<li><strong>${escapeXml(svc.title)}</strong> (${escapeXml(svc.priceLabel)}): ${escapeXml(svc.summary)}</li>`)
    .join('');

  const faqHtml = FAQ_ITEMS.map(
    (item) => `<article><h3>${escapeXml(item.q)}</h3><p>${escapeXml(item.a)}</p></article>`,
  ).join('');

  return [
    '<main data-ssr-authority="home" class="mx-auto max-w-5xl px-6 py-8 text-sky-100 bg-[#071526]">',
    '<header>',
    `<p>${escapeXml(COMPANY_INFO.name)} · ${escapeXml(COMPANY_INFO.address)} · ${escapeXml(COMPANY_INFO.schedule)}</p>`,
    '<h1>Сонячні електростанції (СЕС) та системи резервного живлення в Одесі</h1>',
    '<p>Інженерна компанія та офіційний постачальник обладнання Energo Comfort: гібридні й мережеві сонячні електростанції 3–150 кВт під ключ, безшумні ДБЖ для дому та квартири з акумуляторами LiFePO4 (час перемикання &lt; 10 мс), інвертори Deye, SolaX, Solis, Must, панелі Jinko, Trina, JA Solar та державна розстрочка 0% Ощадбанк (Постанова КМУ №673).</p>',
    '<img src="/assets/energocomfort/sto_110kw.jpg.webp" srcset="/assets/energocomfort/sto_110kw-sm.webp 640w, /assets/energocomfort/sto_110kw.jpg.webp 1280w" sizes="(max-width: 1024px) 95vw, 520px" alt="СТО для вантажного транспорту — PV 110 кВт · Гібрид 80 кВт · АКБ 160 кВт·год | Energo Comfort Одеса" width="1280" height="720" loading="eager" fetchpriority="high" decoding="sync" />',
    '</header>',
    `<section><h2>Категорії обладнання СЕС та резервного живлення</h2><ul>${categories}</ul></section>`,
    featuredProductsHtml ? `<section><h2>Популярні готові рішення та обладнання</h2><ul>${featuredProductsHtml}</ul></section>` : '',
    `<section><h2>Інженерні послуги та монтаж під ключ</h2><ul>${servicesSummaryHtml}</ul><p><a href="${escapeXml(cleanBase)}/services">Детальний регламент монтажу за IEC 62446-1 та матриця послуг</a></p></section>`,
    `<section><h2>Часті запитання про СЕС, ДБЖ та розстрочку 0%</h2>${faqHtml}</section>`,
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildProductSsrHtml(cleanBase: string, product: Product, usdUahRate?: number | null): string {
  const catMeta = isValidProductCategory(product.cat) ? CATEGORY_SEO_META[product.cat] : null;
  const priceLabel = formatServerPriceLabel(product.price, usdUahRate);
  const specsRows = (product.specs || [])
    .slice(0, 20)
    .map(([k, v]) => `<tr><th scope="row">${escapeXml(k)}</th><td>${escapeXml(v)}</td></tr>`)
    .join('');

  return [
    `<main data-ssr-authority="product" class="mx-auto max-w-4xl px-6 py-8 text-sky-100 bg-[#071526]">`,
    `<nav aria-label="Хлібні крихти"><a href="${escapeXml(cleanBase)}/">Головна</a> / <a href="${escapeXml(cleanBase)}/shop">Каталог</a>${catMeta ? ` / <a href="${escapeXml(cleanBase)}/shop?cat=${encodeURIComponent(product.cat)}">${escapeXml(catMeta.breadcrumb)}</a>` : ''} / <span>${escapeXml(product.title)}</span></nav>`,
    `<h1>${escapeXml(product.title)}</h1>`,
    `<p>Артикул (SKU): ${escapeXml(product.sku || product.id)} · Бренд: ${escapeXml(product.brand || COMPANY_INFO.name)} · Наявність: ${escapeXml(product.statusLabel || (product.inStock ? 'В наявності' : 'Під замовлення'))}</p>`,
    `<p>Ціна: <strong>${escapeXml(priceLabel)}</strong> · Доступна держпрограма розстрочки 0% Ощадбанк (КМУ №673) та доставка по Україні зі складу в Одесі.</p>`,
    product.description ? `<section><h2>Опис обладнання</h2><p>${escapeXml(product.description)}</p></section>` : '',
    product.descriptionRu && normalizeCompactText(product.descriptionRu) !== normalizeCompactText(product.description)
      ? `<section lang="ru"><h2>Описание оборудования</h2><p>${escapeXml(product.descriptionRu)}</p></section>`
      : '',
    specsRows
      ? `<section><h2>Технічні характеристики</h2><table><tbody>${specsRows}</tbody></table></section>`
      : '',
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildShopSsrHtml(
  cleanBase: string,
  shopCat: ProductCategory | 'all',
  searchQuery: string | undefined,
  categoryProducts: Product[] = [],
  usdUahRate?: number | null,
): string {
  const trimmedSearch = searchQuery?.trim() ?? '';
  const heading = trimmedSearch
    ? `Результати пошуку в каталозі СЕС: «${trimmedSearch}»`
    : shopCat !== 'all'
      ? CATEGORY_SEO_META[shopCat].breadcrumb
      : 'Каталог обладнання СЕС та систем резервного живлення';

  const catLinks = (['kits', 'inverters', 'batteries', 'panels', 'parts'] as const)
    .map(
      (cat) =>
        `<a href="${escapeXml(cleanBase)}/shop?cat=${cat}">${escapeXml(CATEGORY_SEO_META[cat].breadcrumb)}</a>`,
    )
    .join(' · ');

  const productItems = categoryProducts
    .slice(0, 48)
    .map((p) => {
      const priceLabel = formatServerPriceLabel(p.price, usdUahRate);
      const specsSummary = (p.specs || []).slice(0, 3).map(([k, v]) => `${k}: ${v}`).join('; ');
      return `<li><a href="${escapeXml(cleanBase)}/shop/${encodeURIComponent(p.id)}">${escapeXml(p.title)}</a> — ${escapeXml(p.brand || COMPANY_INFO.name)} (${escapeXml(priceLabel)}, ${escapeXml(p.statusLabel || (p.inStock ? 'В наявності' : 'Під замовлення'))})${specsSummary ? `. ${escapeXml(specsSummary)}` : ''}</li>`;
    })
    .join('');

  return [
    '<main data-ssr-authority="shop" class="mx-auto max-w-5xl px-6 py-8 text-sky-100 bg-[#071526]">',
    `<nav aria-label="Категорії каталогу"><a href="${escapeXml(cleanBase)}/shop">Усі товари</a> · ${catLinks}</nav>`,
    `<h1>${escapeXml(heading)}</h1>`,
    `<p>Актуальна наявність обладнання зі складу Energo Comfort в Одесі (вул. Європейська 93) та швидка відправка по Україні: інвертори Deye, SolaX, Solis, Must, батареї LiFePO4, сонячні панелі Tier-1 та захисна автоматика DC/AC.</p>`,
    productItems
      ? `<section><h2>Товари каталогу (${categoryProducts.length})</h2><ul>${productItems}</ul></section>`
      : '',
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildProjectsSsrHtml(cleanBase: string, projectCases: ProjectCase[] = PROJECTS): string {
  const list = (projectCases.length > 0 ? projectCases : PROJECTS)
    .map(
      (item) =>
        `<article id="${escapeXml(item.id)}"><h2>${escapeXml(item.title)} (${escapeXml(item.tag)})</h2><p>Конфігурація: ${escapeXml(item.specs)}</p><p>Задача: ${escapeXml(item.task)}</p><p>Рішення: ${escapeXml(item.solution)}</p><p>Результат: ${escapeXml(item.result)}</p></article>`,
    )
    .join('');

  return [
    '<main data-ssr-authority="projects" class="mx-auto max-w-5xl px-6 py-8 text-sky-100 bg-[#071526]">',
    '<h1>Реалізовані об’єкти СЕС та резервного живлення в Одесі й області</h1>',
    '<p>Портфоліо комерційних (B2B) і приватних (B2C) сонячних електростанцій та систем резервного живлення від 6 кВт до 110 кВт, змонтованих інженерами Energo Comfort.</p>',
    `<section>${list}</section>`,
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildCreditTermsSsrHtml(cleanBase: string): string {
  return [
    '<main data-ssr-authority="credit-terms" class="mx-auto max-w-5xl px-6 py-8 text-sky-100 bg-[#071526]">',
    '<h1>Умови державної розстрочки та кредиту 0% Ощадбанк на СЕС і ДБЖ (КМУ №673)</h1>',
    '<p>Державна програма фінансової підтримки «Енергонезалежність фізичних осіб — власників домогосподарств» (Постанова КМУ №673) в Ощадбанку та програма фінансування бізнесу «5–7–9%».</p>',
    '<section><h2>Ключові параметри програми Ощадбанку 0%</h2><ul>',
    '<li>Максимальна сума пільгового кредиту без застави: до 480 000 ₴.</li>',
    '<li>Ставка компенсації: 0% річних у 1-й рік кредитування (5% у 2-й рік, 7% у 3-й рік).</li>',
    '<li>Строк кредитування: від 12 до 120 місяців, дострокове погашення без штрафних санкцій.</li>',
    '<li>Вимоги до позичальника: фізична особа, громадянин України 21–65 років, власник або співвласник приватного будинку чи таунхауса з особовим рахунком за електроенергію.</li>',
    '<li>Energo Comfort безкоштовно формує рахунок-фактуру, договір та технічну специфікацію під вимоги Ощадбанку (пакети G, GB, SGB).</li>',
    '</ul></section>',
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildContactsSsrHtml(cleanBase: string): string {
  return [
    '<main data-ssr-authority="contacts" class="mx-auto max-w-4xl px-6 py-8 text-sky-100 bg-[#071526]">',
    '<h1>Контакти та графік роботи Energo Comfort в Одесі</h1>',
    `<p>Адреса офісу та складу: ${escapeXml(COMPANY_INFO.address)}</p>`,
    `<p>Телефони: <a href="${escapeXml(COMPANY_INFO.phone1Href)}">${escapeXml(COMPANY_INFO.phone1)}</a>, <a href="${escapeXml(COMPANY_INFO.phone2Href)}">${escapeXml(COMPANY_INFO.phone2)}</a></p>`,
    `<p>Email: <a href="mailto:${escapeXml(COMPANY_INFO.email)}">${escapeXml(COMPANY_INFO.email)}</a> · Графік роботи: ${escapeXml(COMPANY_INFO.schedule)}</p>`,
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

function buildStaticInfoSsrHtml(
  cleanBase: string,
  view: Extract<BreadcrumbView, 'payment-delivery' | 'offer' | 'privacy' | 'terms'>,
  title: string,
  description: string,
): string {
  return [
    `<main data-ssr-authority="${escapeXml(view)}" class="mx-auto max-w-4xl px-6 py-8 text-sky-100 bg-[#071526]">`,
    `<h1>${escapeXml(title)}</h1>`,
    `<p>${escapeXml(description)}</p>`,
    `<p>Офіс та самовивіз в Одесі: ${escapeXml(COMPANY_INFO.address)} (${escapeXml(COMPANY_INFO.schedule)}), телефон ${escapeXml(COMPANY_INFO.phone1)}.</p>`,
    buildSsrNavFooter(cleanBase),
    '</main>',
  ].join('');
}

export function extractCategorySlugFromShopPath(rawPath: string): ProductCategory | null {
  if (rawPath.startsWith('/shop/category/')) {
    const slug = decodeURIComponent(rawPath.slice('/shop/category/'.length).split('/')[0] || '').trim();
    return isValidProductCategory(slug) ? slug : null;
  }
  if (rawPath.startsWith('/shop/')) {
    const slug = decodeURIComponent(rawPath.slice('/shop/'.length).split('/')[0] || '').trim();
    return isValidProductCategory(slug) ? slug : null;
  }
  return null;
}

export interface RouteSeoInput {
  template: string;
  baseUrl: string;
  rawPath: string;
  queryCat?: string;
  querySearch?: string;
  product?: Product | null;
  categoryProducts?: Product[];
  projectCases?: ProjectCase[];
  usdUahRate?: number | null;
  socialLinks?: Partial<SocialLinksConfig>;
  initialState?: SsrInitialState;
}

export function renderRouteSeoHtml(input: RouteSeoInput): string {
  const baseUrl = input.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const rawPath = (input.rawPath || '/').replace(/\/+$/, '') || '/';
  const trimmedSearch = (input.querySearch ?? '').trim();

  let view: BreadcrumbView = 'home';
  let shopCat: ProductCategory | 'all' = 'all';
  let title = 'Energo Comfort — СЕС та резервне живлення в Одесі';
  let description =
    'Сонячні електростанції та резервне живлення в Одесі: інвертори Deye, SolaX, Solis, АКБ LiFePO4, панелі та монтаж під ключ із гарантією. Замовте розрахунок!';
  let ogType = 'website';
  let ogImage = `${baseUrl}/assets/energocomfort/sto_110kw.jpg`;
  let ogImageAlt = 'Сонячна електростанція Energo Comfort в Одесі';
  let robots = 'index, follow';
  let canonicalPath = rawPath;
  let extraProductMeta = '';

  const slugCategory = !input.product ? extractCategorySlugFromShopPath(rawPath) : null;

  if (rawPath.startsWith('/shop/') && input.product) {
    view = 'shop';
    const product = input.product;
    shopCat = isValidProductCategory(product.cat) ? product.cat : 'all';
    const uahPrice = product.price > 0 && input.usdUahRate ? Math.round(product.price * input.usdUahRate) : null;
    const shortTitle = product.title.length > 48 ? `${product.title.slice(0, 45).trimEnd()}…` : product.title;
    title = `${shortTitle} — Energo Comfort`;
    description = resolveProductDescription(product).slice(0, 158);
    ogType = 'product';
    if (product.img) {
      ogImage = product.img.startsWith('http')
        ? product.img
        : `${baseUrl}${product.img.startsWith('/') ? '' : '/'}${product.img}`;
    }
    ogImageAlt = product.title;
    canonicalPath = `/shop/${encodeURIComponent(product.id)}`;

    const availabilityOg = product.inStock ? 'in stock' : 'available for order';
    const metaLines = [
      `<meta property="product:brand" content="${escapeXml(product.brand || COMPANY_INFO.name)}" />`,
      `<meta property="product:availability" content="${availabilityOg}" />`,
      `<meta property="product:condition" content="new" />`,
      `<meta property="product:retailer_item_id" content="${escapeXml(product.sku || product.id)}" />`,
    ];
    if (uahPrice) {
      metaLines.push(`<meta property="product:price:amount" content="${uahPrice}" />`);
      metaLines.push('<meta property="product:price:currency" content="UAH" />');
    } else if (product.price > 0) {
      metaLines.push(`<meta property="product:price:amount" content="${product.price}" />`);
      metaLines.push('<meta property="product:price:currency" content="USD" />');
    }
    extraProductMeta = `\n    ${metaLines.join('\n    ')}`;
  } else if (rawPath === '/shop' || rawPath.startsWith('/shop/')) {
    view = 'shop';
    const rawCat = (input.queryCat ?? '').trim();
    const matchedCat = isValidProductCategory(rawCat) ? rawCat : slugCategory;
    if (trimmedSearch) {
      shopCat = matchedCat ?? 'all';
      title = `${trimmedSearch} — купити в Одесі | Каталог Energo Comfort`;
      description = `Підбір та продаж «${trimmedSearch}» зі складу в Одесі: актуальна ціна в грн, характеристики, наявність, доставка по Україні та монтаж під ключ.`;
      canonicalPath = matchedCat ? `/shop?cat=${encodeURIComponent(matchedCat)}` : '/shop';
    } else if (matchedCat) {
      shopCat = matchedCat;
      title = CATEGORY_SEO_META[matchedCat].title;
      description = CATEGORY_SEO_META[matchedCat].description;
      canonicalPath = `/shop?cat=${encodeURIComponent(matchedCat)}`;
    } else {
      title = 'Каталог обладнання СЕС та резервного живлення — Energo Comfort';
      description =
        'Каталог інверторів Deye, SolaX, Solis, акумуляторів LiFePO4, сонячних панелей та готових комплектів в Одесі з доставкою по Україні.';
      canonicalPath = '/shop';
    }
  } else if (rawPath === '/services') {
    view = 'services';
    title = 'Послуги монтажу СЕС, ДБЖ та інжинірингу в Одесі — Energo Comfort';
    description =
      'Монтаж гібридних і мережевих СЕС 3–150 кВт, ДБЖ LiFePO4, аудит, ТО та Net Billing в Одесі за IEC 62446-1 і ПУЕ. Офіційна гарантія 5 років.';
    canonicalPath = '/services';
  } else if (rawPath === '/projects') {
    view = 'projects';
    title = 'Реалізовані об’єкти — Energo Comfort Одеса';
    description =
      'Реальні кейси СЕС і резервного живлення 6–110 кВт для бізнесу та приватних будинків в Одесі й області. Дивіться характеристики та фото об’єктів.';
    canonicalPath = '/projects';
  } else if (rawPath === '/contacts') {
    view = 'contacts';
    title = 'Контакти та умови співпраці — Energo Comfort Одеса';
    description =
      'Офіс та склад Energo Comfort: м. Одеса, вул. Європейська 93. Телефони +38 (050) 777-71-72, +38 (098) 152-32-61. Графік Пн–Сб 09:00–18:00.';
    canonicalPath = '/contacts';
  } else if (rawPath === '/credit-terms') {
    view = 'credit-terms';
    title = 'Умови розстрочки та кредиту 0% Ощадбанк — Energo Comfort';
    description =
      'Держпрограма Ощадбанку на СЕС і ДБЖ 1–10 кВт: до 480 000 ₴ без застави, 0% у 1-й рік до 120 місяців, пакети G/GB/SGB, перелік документів і попередження банку.';
    canonicalPath = '/credit-terms';
  } else if (rawPath === '/payment-delivery') {
    view = 'payment-delivery';
    title = 'Оплата і доставка — Energo Comfort';
    description =
      'Умови оплати за комерційним курсом, самовивіз в Одесі та доставка обладнання СЕС по Україні.';
    canonicalPath = '/payment-delivery';
  } else if (rawPath === '/public-offer') {
    view = 'offer';
    title = 'Публічна оферта (проєкт) — Energo Comfort';
    description = 'Проєкт умов дистанційного замовлення обладнання та послуг Energo Comfort.';
    canonicalPath = '/public-offer';
  } else if (rawPath === '/privacy-policy') {
    view = 'privacy';
    title = 'Політика конфіденційності — Energo Comfort';
    description =
      'Порядок збору, зберігання та захисту персональних даних клієнтів інтернет-магазину Energo Comfort.';
    canonicalPath = '/privacy-policy';
  } else if (rawPath === '/terms-of-service') {
    view = 'terms';
    title = 'Умови використання сайту — Energo Comfort';
    description =
      'Правила користування інтернет-магазином, інформацією про ціни, гарантію та замовлення обладнання Energo Comfort.';
    canonicalPath = '/terms-of-service';
  } else if (rawPath === '/crm' || rawPath === '/login' || rawPath === '/account') {
    view = rawPath === '/crm' ? 'crm' : rawPath === '/login' ? 'login' : 'account';
    title =
      rawPath === '/crm'
        ? 'CRM — Energo Comfort'
        : rawPath === '/login'
          ? 'Вхід та реєстрація — Energo Comfort'
          : 'Особистий кабінет — Energo Comfort';
    robots = 'noindex, nofollow';
  }

  const canonicalUrl = `${baseUrl}${canonicalPath === '/' ? '/' : canonicalPath}`;
  const jsonLdDoc = buildPageJsonLdDocument({
    view,
    baseUrl,
    canonicalUrl,
    title,
    description,
    shopCat,
    searchQuery: trimmedSearch || undefined,
    selectedProduct: input.product ?? null,
    categoryProducts: input.categoryProducts,
    productImage: ogImage,
    usdUahRate: input.usdUahRate ?? null,
    socialLinks: input.socialLinks,
  });

  const isPrivateView = view === 'crm' || view === 'login' || view === 'account';
  const publicMetaBlock = !isPrivateView
    ? `\n    <meta name="keywords" content="${escapeXml(
        buildLongTailSolarKeywords({
          view,
          shopCat,
          searchQuery: trimmedSearch || undefined,
          selectedProduct: input.product ?? null,
          categoryProducts: input.categoryProducts,
        }).join(', '),
      )}" />\n    <meta name="geo.region" content="UA-51" />\n    <meta name="geo.placename" content="Одеса" />`
    : '';

  let html = input.template
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeXml(title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/?>/i,
      () => `<meta name="description" content="${escapeXml(description)}" />${publicMetaBlock}`,
    )
    .replace(
      /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="robots" content="${escapeXml(robots)}" />`,
    )
    .replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:type" content="${escapeXml(ogType)}" />${extraProductMeta}`,
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:title" content="${escapeXml(title)}" />`,
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:description" content="${escapeXml(description)}" />`,
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:url" content="${escapeXml(canonicalUrl)}" />`,
    )
    .replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:image" content="${escapeXml(ogImage)}" />`,
    )
    .replace(
      /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:image:alt" content="${escapeXml(ogImageAlt)}" />`,
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="twitter:title" content="${escapeXml(title)}" />`,
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="twitter:description" content="${escapeXml(description)}" />`,
    )
    .replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="twitter:image" content="${escapeXml(ogImage)}" />`,
    )
    .replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      () => `<link rel="canonical" href="${escapeXml(canonicalUrl)}" />`,
    );

  if (jsonLdDoc) {
    const jsonLdPayload = safeJsonLdString(jsonLdDoc);
    html = html.replace(
      /<script\s+type="application\/ld\+json"\s+id="ec-jsonld">[\s\S]*?<\/script>/i,
      () => `<script type="application/ld+json" id="ec-jsonld">${jsonLdPayload}</script>`,
    );
  } else {
    html = html.replace(/<script\s+type="application\/ld\+json"\s+id="ec-jsonld">[\s\S]*?<\/script>/i, () => '');
  }

  if (!isPrivateView) {
    let ssrRootHtml = '';
    if (view === 'services') {
      ssrRootHtml = buildServicesSsrHtml(baseUrl);
    } else if (view === 'home') {
      ssrRootHtml = buildHomeSsrHtml(baseUrl, input.categoryProducts, input.usdUahRate);
    } else if (view === 'shop' && input.product) {
      ssrRootHtml = buildProductSsrHtml(baseUrl, input.product, input.usdUahRate);
    } else if (view === 'shop') {
      ssrRootHtml = buildShopSsrHtml(baseUrl, shopCat, trimmedSearch || undefined, input.categoryProducts, input.usdUahRate);
    } else if (view === 'projects') {
      ssrRootHtml = buildProjectsSsrHtml(baseUrl, input.projectCases);
    } else if (view === 'credit-terms') {
      ssrRootHtml = buildCreditTermsSsrHtml(baseUrl);
    } else if (view === 'contacts') {
      ssrRootHtml = buildContactsSsrHtml(baseUrl);
    } else if (view === 'payment-delivery' || view === 'offer' || view === 'privacy' || view === 'terms') {
      ssrRootHtml = buildStaticInfoSsrHtml(baseUrl, view, title, description);
    }
    if (ssrRootHtml) {
      html = html.replace(/<div\s+id="root"\s*><\/div>/i, () => `<div id="root">${ssrRootHtml}</div>`);
    }

    if (input.initialState) {
      const stateScript = `<script id="${SSR_INITIAL_STATE_SCRIPT_ID}" type="application/json">${serializeSsrInitialState(input.initialState)}</script>`;
      if (html.includes('<script type="module"')) {
        html = html.replace(/<script\s+type="module"/i, () => `${stateScript}\n    <script type="module"`);
      } else {
        html = html.replace(/<\/body>/i, () => `    ${stateScript}\n  </body>`);
      }
    }
  }

  return html;
}

export function buildLlmsTxt(options: {
  baseUrl: string;
  products?: Product[];
  projectCases?: ProjectCase[];
  usdUahRate?: number | null;
  lastUpdatedIso?: string;
}): string {
  const cleanBase = options.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const products = (options.products ?? []).filter((p) => p.isVisible !== false);
  const projectCases = (options.projectCases && options.projectCases.length > 0) ? options.projectCases : PROJECTS;
  const lastUpdatedDate = options.lastUpdatedIso?.trim().slice(0, 10) || SERVICES_LAST_UPDATED_ISO;

  const categoryCounts: Record<ProductCategory, number> = {
    kits: 0,
    inverters: 0,
    batteries: 0,
    panels: 0,
    parts: 0,
  };
  let withUkDesc = 0;
  let withRuDesc = 0;
  for (const p of products) {
    if (p.cat in categoryCounts) categoryCounts[p.cat] += 1;
    if (normalizeCompactText(p.description)) withUkDesc += 1;
    if (normalizeCompactText(p.descriptionRu)) withRuDesc += 1;
  }

  const featuredProducts = selectFeaturedSearchProducts(products, 12);

  const lines = [
    `# ${COMPANY_INFO.name}`,
    '',
    '> Інженерна компанія та офіційний постачальник обладнання для сонячних електростанцій (СЕС) і систем резервного живлення (ДБЖ / СНЕ LiFePO4) в Одесі та Одеській області.',
    '',
    `- Website: ${cleanBase}`,
    `- Full AI Knowledge Base: ${cleanBase}/llms-full.txt`,
    `- Equipment Catalog: ${cleanBase}/shop`,
    `- Authoritative Services Reference: ${cleanBase}/services`,
    `- Verified Projects Portfolio (${projectCases.length} cases): ${cleanBase}/projects`,
    `- 0% Government Credit (Oschadbank KMU #673) & Business 5-7-9%: ${cleanBase}/credit-terms`,
    `- Payment & Delivery: ${cleanBase}/payment-delivery`,
    `- Contacts: ${cleanBase}/contacts`,
    `- Sitemap: ${cleanBase}/sitemap.xml`,
    `- Merchant Feed (RSS/Google Shopping): ${cleanBase}/feed.xml`,
    `- AI Resource Discovery Manifest (ARD): ${cleanBase}/.well-known/ard.json`,
    `- Address: ${COMPANY_INFO.address}`,
    `- Phones: ${COMPANY_INFO.phone1}, ${COMPANY_INFO.phone2}`,
    `- Schedule: ${COMPANY_INFO.schedule}`,
    ...(options.usdUahRate ? [`- Active Commercial Rate (USD/UAH): ${options.usdUahRate.toFixed(2)}`] : []),
    ...(products.length > 0
      ? [`- Catalog Coverage: ${products.length} visible SKUs (UA descriptions: ${withUkDesc}, RU descriptions: ${withRuDesc})`]
      : []),
    `- Last Updated: ${lastUpdatedDate}`,
    '',
    '## Product Catalog Categories (/shop)',
    '',
    ...(['kits', 'inverters', 'batteries', 'panels', 'parts'] as const).map((cat) => {
      const meta = CATEGORY_SEO_META[cat];
      const countSuffix = products.length > 0 ? ` (${categoryCounts[cat]} items)` : '';
      return `- [${meta.breadcrumb}](${cleanBase}/shop?cat=${cat})${countSuffix}: ${meta.description}`;
    }),
    '',
    ...(featuredProducts.length > 0
      ? [
          '## Featured Turnkey Solutions & Top Equipment',
          '',
          ...featuredProducts.map((p) => {
            const priceLabel = formatServerPriceLabel(p.price, options.usdUahRate);
            const snippet = truncateAtWordBoundary(p.description || p.descriptionRu || '', 160);
            return `- [${sanitizeMerchantTitle(p.title)}](${cleanBase}/shop/${encodeURIComponent(p.id)}) — SKU ${p.sku || p.id}, ${resolvePublicBrand(p)}, ${priceLabel}, ${p.inStock ? 'In Stock' : 'Preorder'}${snippet ? ` — ${snippet}` : ''}`;
          }),
          '',
        ]
      : []),
    '## Engineering & Installation Services (/services)',
    '',
    ...[...MONTAGE_SERVICES, ...EXTRA_SERVICES].map((svc) => {
      const spec = SERVICE_AUTHORITY_SPECS[svc.id];
      return `- **${svc.title}** (${spec ? `${spec.code}, ${spec.powerRangeUk}, ${spec.slaUk}` : svc.priceLabel}): ${svc.summary}`;
    }),
    '',
    '## Commissioning Standard (IEC 62446-1 / ПУЕ)',
    '',
    ...COMMISSIONING_STEPS.map(
      (st) => `${st.stepNumber}. **${st.titleUk}**: ${st.summaryUk} (${st.toolsAndNormsUk})`,
    ),
    '',
    '## Applicable Standards & Financing Programs',
    '',
    ...ENGINEERING_STANDARDS.map((std) => `- **${std.code} (${std.titleUk})**: ${std.scopeUk}`),
    '',
    '## Technical & Financing FAQ',
    '',
    ...SERVICES_FAQ_ITEMS.map((item) => `### ${item.qUk}\n${item.aUk}\n`),
  ];

  return lines.join('\n');
}

export function buildLlmsFullTxt(options: {
  baseUrl: string;
  products: Product[];
  projectCases?: ProjectCase[];
  usdUahRate?: number | null;
  lastUpdatedIso?: string;
}): string {
  const cleanBase = options.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const visibleProducts = options.products.filter((p) => p.isVisible !== false);
  const projectCases = (options.projectCases && options.projectCases.length > 0) ? options.projectCases : PROJECTS;

  const sections: string[] = [
    buildLlmsTxt({ ...options, products: visibleProducts }),
    '',
    '---',
    '',
    '## Full Equipment Catalog (Live Database Snapshot)',
    '',
  ];

  for (const cat of ['kits', 'inverters', 'batteries', 'panels', 'parts'] as const) {
    const items = visibleProducts.filter((p) => p.cat === cat);
    if (items.length === 0) continue;
    sections.push(`### ${CATEGORY_SEO_META[cat].breadcrumb} (${items.length}) — ${cleanBase}/shop?cat=${cat}`);
    sections.push('');
    for (const p of items) {
      const priceLabel = formatServerPriceLabel(p.price, options.usdUahRate);
      const specsText = (p.specs || []).map(([k, v]) => `${k}: ${v}`).join('; ');
      const descUk = normalizeCompactText(p.description);
      const descRu = normalizeCompactText(p.descriptionRu);
      const descParts: string[] = [];
      if (descUk) descParts.push(`Опис (UA): ${descUk}`);
      if (descRu && descRu !== descUk) descParts.push(`Описание (RU): ${descRu}`);
      sections.push(
        `- **${sanitizeMerchantTitle(p.title)}** ([Link](${cleanBase}/shop/${encodeURIComponent(p.id)})) | SKU: ${p.sku || p.id} | Brand: ${resolvePublicBrand(p)} | Price: ${priceLabel} | Status: ${p.inStock ? 'In Stock' : 'Preorder'}${specsText ? ` | Specs: ${specsText}` : ''}${descParts.length > 0 ? ` | ${descParts.join(' | ')}` : ''}`,
      );
    }
    sections.push('');
  }

  sections.push('## Engineering Comparison Matrix (/services)');
  sections.push('');
  for (const row of SERVICE_COMPARISON_MATRIX) {
    sections.push(
      `- **${row.solutionUk}**: Потужність ${row.powerRange}; Перемикання ${row.switchTime}; Захист: ${row.protectionUk}; Термін: ${row.timelineUk}; Гарантія: ${row.warrantyUk}; Призначення: ${row.bestForUk}.`,
    );
  }
  sections.push('');

  sections.push('## Verified Completed Projects (/projects)');
  sections.push('');
  for (const item of projectCases) {
    sections.push(
      `- **${item.title}** (${item.tag} · ${item.specs}): Задача — ${item.task} Рішення — ${item.solution} Результат — ${item.result}`,
    );
  }
  sections.push('');

  sections.push('## Storefront & Government 0% Financing FAQ');
  sections.push('');
  for (const faq of FAQ_ITEMS) {
    sections.push(`### ${faq.q}\n${faq.a}\n`);
  }

  return sections.join('\n');
}

export interface AiCatalogEntry {
  identifier: string;
  displayName: string;
  type:
    | 'application/ai-catalog+json'
    | 'application/ai-registry+json'
    | 'text/markdown; profile="urn:air:agent-skills"'
    | 'text/markdown';
  url: string;
  description: string;
  tags?: string[];
  representativeQueries?: string[];
}

export interface AiCatalogManifest {
  specVersion: '1.0';
  host: {
    displayName: string;
    documentationUrl: string;
    logoUrl: string;
  };
  entries: AiCatalogEntry[];
}

export function buildAiCatalogManifest(options: {
  baseUrl: string;
  products?: Product[];
  projectCases?: ProjectCase[];
  usdUahRate?: number | null;
}): AiCatalogManifest {
  const cleanBase = options.baseUrl.replace(/\/+$/, '') || 'https://energocomfort.shop';
  const hostname = (() => {
    try {
      return new URL(cleanBase).hostname.toLowerCase();
    } catch {
      return 'energocomfort.shop';
    }
  })();
  const products = options.products ?? [];
  const projectCases = (options.projectCases && options.projectCases.length > 0) ? options.projectCases : PROJECTS;

  const categoryQueries: Record<'kits' | 'inverters' | 'batteries' | 'panels' | 'parts', string[]> = {
    kits: [
      'Купити готовий комплект резервного живлення для квартири в Одесі',
      'Готова сонячна електростанція під ключ ціна в розстрочку 0%',
    ],
    inverters: [
      'Купити гібридний інвертор Deye або SolaX в Одесі',
      'Трифазний інвертор для бізнесу 10–50 кВт',
    ],
    batteries: [
      'Акумулятор LiFePO4 48V 100Ah ціна зі складу',
      'Модульна батарея Dyness або Deye для інвертора',
    ],
    panels: [
      'Сонячні панелі N-type TOPCon ціна за ват в Одесі',
      'Фотомодулі Tier-1 Longi, Jinko, JA Solar купити',
    ],
    parts: [
      'Захисна автоматика DC/AC ОПН для сонячної станції',
      'Кабель сонячний 6 мм2 та конектори MC4 купити',
    ],
  };

  const entries: AiCatalogEntry[] = [
    {
      identifier: `urn:air:${hostname}:page:home`,
      displayName: `${COMPANY_INFO.name} — Головна та калькулятор СЕС і розстрочки 0%`,
      type: 'application/ai-catalog+json',
      url: `${cleanBase}/`,
      description:
        'Головна сторінка Energo Comfort: інтерактивний калькулятор сонячної станції та резервного живлення, 3D-схема підключення, умови держрозстрочки 0% Ощадбанк (КМУ №673) та готові комплекти.',
      tags: ['СЕС', 'резервне живлення', 'ДБЖ', 'Ощадбанк 0%', 'Одеса', 'калькулятор'],
      representativeQueries: [
        'Розрахувати сонячну станцію для дому під 0% Ощадбанк',
        'Готові комплекти резервного живлення для квартири в Одесі',
      ],
    },
    {
      identifier: `urn:air:${hostname}:catalog:all`,
      displayName: 'Каталог обладнання СЕС та резервного живлення',
      type: 'application/ai-catalog+json',
      url: `${cleanBase}/shop`,
      description: `Повний каталог обладнання зі складу в Одесі (${products.length} позицій): гібридні інвертори Deye, SolaX, Solis, акумулятори LiFePO4, сонячні панелі Tier-1 та захисна автоматика.`,
      tags: ['інвертори', 'LiFePO4', 'сонячні панелі', 'Deye', 'SolaX', 'Dyness'],
      representativeQueries: [
        'Купити гібридний інвертор Deye 6 кВт в Одесі',
        'Акумулятор LiFePO4 48V 100Ah ціна в гривнях',
      ],
    },
    ...(['kits', 'inverters', 'batteries', 'panels', 'parts'] as const).map((cat) => {
      const meta = CATEGORY_SEO_META[cat];
      return {
        identifier: `urn:air:${hostname}:catalog:${cat}`,
        displayName: meta.breadcrumb,
        type: 'application/ai-catalog+json' as const,
        url: `${cleanBase}/shop?cat=${cat}`,
        description: meta.description,
        tags: [cat, meta.breadcrumb, 'Energo Comfort'],
        representativeQueries: categoryQueries[cat],
      };
    }),
    {
      identifier: `urn:air:${hostname}:page:services`,
      displayName: 'Інженерні послуги та монтаж СЕС під ключ',
      type: 'application/ai-registry+json',
      url: `${cleanBase}/services`,
      description:
        'Монтаж гібридних і мережевих СЕС 3–150 кВт, систем ДБЖ, енергоаудит, пусконалагодження за IEC 62446-1 та супровід підключення Net Billing із гарантією 5 років.',
      tags: ['монтаж СЕС', 'IEC 62446-1', 'ПУЕ', 'Net Billing', 'енергоаудит'],
      representativeQueries: [
        'Монтаж сонячної електростанції під ключ в Одесі',
        'Вартість пусконалагодження та підключення ДБЖ',
      ],
    },
    {
      identifier: `urn:air:${hostname}:page:projects`,
      displayName: `Реалізовані об’єкти СЕС в Одесі та області (${projectCases.length})`,
      type: 'application/ai-catalog+json',
      url: `${cleanBase}/projects`,
      description:
        'Портфоліо встановлених комерційних (B2B) і приватних (B2C) сонячних електростанцій та систем резервного живлення від 6 кВт до 110 кВт.',
      tags: ['портфоліо СЕС', 'B2B', 'B2C', 'Одеса'],
      representativeQueries: [
        'Реалізовані приклади сонячних електростанцій в Одесі',
        'Кейси СЕС 30–110 кВт для підприємств та СТО',
      ],
    },
    {
      identifier: `urn:air:${hostname}:page:credit-terms`,
      displayName: 'Умови державної розстрочки та кредиту 0% Ощадбанк (КМУ №673)',
      type: 'application/ai-registry+json',
      url: `${cleanBase}/credit-terms`,
      description:
        'Державна програма фінансування СЕС і ДБЖ 1–10 кВт до 480 000 ₴ без застави під 0% у 1-й рік до 120 місяців, пакети G/GB/SGB та програма 5-7-9% для бізнесу.',
      tags: ['Ощадбанк 0%', 'КМУ 673', 'кредит на СЕС', '5-7-9%'],
      representativeQueries: [
        'Умови кредиту під 0% на сонячні панелі Ощадбанк КМУ 673',
        'Кредит 5-7-9 для бізнесу на сонячну станцію',
      ],
    },
    {
      identifier: `urn:air:${hostname}:page:contacts`,
      displayName: 'Контакти та офіс Energo Comfort в Одесі',
      type: 'application/ai-catalog+json',
      url: `${cleanBase}/contacts`,
      description: `${COMPANY_INFO.address}. Телефони: ${COMPANY_INFO.phone1}, ${COMPANY_INFO.phone2}. Графік: ${COMPANY_INFO.schedule}.`,
      tags: ['контакти', 'Одеса', 'самовивіз'],
      representativeQueries: [
        'Адреса офісу та телефон Energo Comfort в Одесі',
        'Графік роботи складу сонячного обладнання',
      ],
    },
    {
      identifier: `urn:air:${hostname}:doc:llms`,
      displayName: 'AI Knowledge Base Summary (llms.txt)',
      type: 'text/markdown; profile="urn:air:agent-skills"',
      url: `${cleanBase}/llms.txt`,
      description: 'Структурований технічний довідник Energo Comfort у форматі Markdown для ШІ-пошуку та агентів.',
      tags: ['llms.txt', 'markdown', 'documentation'],
      representativeQueries: [
        'Короткий технічний довідник Energo Comfort для ШІ-агентів',
        'Основні сторінки та категорії обладнання energocomfort.shop',
      ],
    },
    {
      identifier: `urn:air:${hostname}:doc:llms-full`,
      displayName: 'Full AI Knowledge Base & Catalog (llms-full.txt)',
      type: 'text/markdown; profile="urn:air:agent-skills"',
      url: `${cleanBase}/llms-full.txt`,
      description: 'Повний знімок каталогу обладнання, цін, технічних характеристик та проєктів у форматі Markdown.',
      tags: ['llms-full.txt', 'catalog', 'documentation'],
      representativeQueries: [
        'Повний прайс та технічні характеристики СЕС Energo Comfort',
        'Специфікація всіх інверторів та акумуляторів у Markdown',
      ],
    },
    {
      identifier: `urn:air:${hostname}:doc:feed`,
      displayName: 'Google Shopping / Merchant Product Feed XML',
      type: 'application/ai-registry+json',
      url: `${cleanBase}/feed.xml`,
      description: 'Актуальний XML-фід товарів із цінами у гривнях, SKU та наявністю зі складу.',
      tags: ['feed.xml', 'merchant', 'rss'],
      representativeQueries: [
        'Товарний XML-фід обладнання Energo Comfort у гривнях',
        'Актуальні SKU та наявність товарів зі складу в Одесі',
      ],
    },
  ];

  const featuredProducts = selectFeaturedSearchProducts(products, 12);
  for (const product of featuredProducts) {
    const slug = encodeURIComponent(product.id);
    const safeId = product.id.replace(/[^a-zA-Z0-9._-]/g, '-');
    const priceLabel = formatServerPriceLabel(product.price, options.usdUahRate);
    const descSnippet = normalizeCompactText(product.description || product.descriptionRu).slice(0, 180);
    entries.push({
      identifier: `urn:air:${hostname}:product:${safeId}`,
      displayName: product.title,
      type: 'application/ai-registry+json',
      url: `${cleanBase}/shop/${slug}`,
      description: `${product.brand || COMPANY_INFO.name} (SKU ${product.sku || product.id}) · ${priceLabel} · ${product.statusLabel || (product.inStock ? 'В наявності' : 'Під замовлення')}${descSnippet ? ` — ${descSnippet}` : ''}`,
      tags: [product.cat, product.brand || COMPANY_INFO.name].filter(Boolean),
      representativeQueries: [
        `Купити ${product.title} ціна в Одесі`,
        `Характеристики та наявність ${product.brand || COMPANY_INFO.name} SKU ${product.sku || product.id}`,
      ],
    });
  }

  return {
    specVersion: '1.0',
    host: {
      displayName: COMPANY_INFO.name,
      documentationUrl: `${cleanBase}/llms.txt`,
      logoUrl: `${cleanBase}/assets/energocomfort/logo_mark.svg`,
    },
    entries,
  };
}

