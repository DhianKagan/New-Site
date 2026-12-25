import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeEquipmentTypeCounts,
  computeFeaturedBrandCounts,
  computeInverterPowerBounds,
  computeInverterPowerCounts,
  computePriceBounds,
  EQUIPMENT_TYPE_FILTERS,
  extractInverterPowerKw,
  extractSkuSearchTerm,
  FEATURED_BRAND_FILTERS,
  filterAndRankProductsBySearch,
  getEffectiveProductCategory,
  getPriceBudgetPresets,
  getProductDisplayPrice,
  getProductSearchSuggestions,
  INVERTER_POWER_FILTERS,
  matchesBrandFilters,
  matchesEquipmentTypes,
  matchesInverterPowerBounds,
  matchesInverterPowerRanges,
  matchesPriceRange,
  matchesProductCategory,
  matchesSkuFilter,
  normalizePowerBounds,
  normalizePriceBounds,
} from '../src/lib/shopSearch.ts';
import type { Product } from '../src/types.ts';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'deye-8k',
    title: 'Гібридний інвертор Deye SUN-8K-SG01LP1-EU 8 кВт',
    sku: '10018',
    cat: 'inverters',
    rawCats: ['Інвертори'],
    brand: 'Deye',
    isKit: false,
    price: 1650,
    oldPrice: 1800,
    inStock: true,
    statusLabel: 'В наявності',
    img: '/assets/energocomfort/backup_deye_8kw.jpg',
    specs: [['Потужність', '8 кВт']],
    description: 'Однофазний гібридний інвертор 48V',
    sourceUrl: 'https://energocomfort.shop/shop/deye-8k',
  },
  {
    id: 'solax-6k',
    title: 'Гібридний інвертор SolaX X1-Hybrid-6.0-D',
    sku: 'SLX-6000',
    cat: 'inverters',
    rawCats: ['Інвертори'],
    brand: 'SolaX',
    isKit: false,
    price: 1420,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '/assets/energocomfort/house_6kw.png',
    specs: [['Потужність', '6 кВт']],
    description: 'Працює з високовольтними АКБ Deye та SolaX',
    sourceUrl: 'https://energocomfort.shop/shop/solax-6k',
  },
  {
    id: 'trina-615',
    title: 'Сонячна панель Trina Solar Vertex N 615 Wp Bifacial',
    sku: 'TRN-615',
    cat: 'panels',
    rawCats: ['Сонячні панелі'],
    brand: 'Trina Solar',
    isKit: false,
    price: 123,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '/assets/energocomfort/house_6kw.png',
    specs: [['Потужність', '615 Вт']],
    description: 'Bifacial N-type',
    sourceUrl: 'https://energocomfort.shop/shop/trina-615',
  },
];

test('filters products by exact SKU and compact SKU match', () => {
  const byExactSku = filterAndRankProductsBySearch(SAMPLE_PRODUCTS, '10018');
  assert.equal(byExactSku.length, 1);
  assert.equal(byExactSku[0].id, 'deye-8k');

  const byCompactSku = filterAndRankProductsBySearch(SAMPLE_PRODUCTS, 'slx6000');
  assert.equal(byCompactSku.length, 1);
  assert.equal(byCompactSku[0].id, 'solax-6k');
});

test('filters products by multi-token title match and ranks title/SKU matches first', () => {
  const byTokens = filterAndRankProductsBySearch(SAMPLE_PRODUCTS, 'deye 8k');
  assert.equal(byTokens.length, 1);
  assert.equal(byTokens[0].id, 'deye-8k');

  const ranked = filterAndRankProductsBySearch(SAMPLE_PRODUCTS, 'deye');
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'deye-8k');
});

test('filters products by updated Russian description, Russian title, and specs', () => {
  const enriched: Product[] = [
    {
      ...SAMPLE_PRODUCTS[0],
      titleRu: 'Гибридный инвертор Дейе 8 кВт',
      descriptionRu: 'Поддерживает чистую синусоиду и параллельную работу до 16 устройств.',
      specs: [['Ступінь захисту', 'IP65']],
    },
    SAMPLE_PRODUCTS[1],
  ];

  assert.deepEqual(
    filterAndRankProductsBySearch(enriched, 'синусоиду').map((p) => p.id),
    ['deye-8k'],
  );
  assert.deepEqual(
    filterAndRankProductsBySearch(enriched, 'дейе').map((p) => p.id),
    ['deye-8k'],
  );
  assert.deepEqual(
    filterAndRankProductsBySearch(enriched, 'ip65').map((p) => p.id),
    ['deye-8k'],
  );
  assert.deepEqual(
    filterAndRankProductsBySearch(enriched, 'ip65 синусоиду').map((p) => p.id),
    ['deye-8k'],
  );
});

test('matches featured brand checkboxes including multi-select and Trina Solar alias', () => {
  assert.deepEqual(
    FEATURED_BRAND_FILTERS.map((b) => b.id),
    ['Deye', 'SolaX', 'Solis', 'Dyness', 'Trina'],
  );

  const multi = SAMPLE_PRODUCTS.filter((p) => matchesBrandFilters(p, ['Deye', 'Trina'], 'all'));
  assert.deepEqual(
    multi.map((p) => p.id),
    ['deye-8k', 'trina-615'],
  );

  const dropdownFallback = SAMPLE_PRODUCTS.filter((p) => matchesBrandFilters(p, [], 'SolaX'));
  assert.deepEqual(
    dropdownFallback.map((p) => p.id),
    ['solax-6k'],
  );
});

test('computeFeaturedBrandCounts reflects category, stock, and search query filters', () => {
  const allCounts = computeFeaturedBrandCounts(SAMPLE_PRODUCTS);
  assert.deepEqual(allCounts, {
    Deye: 1,
    SolaX: 1,
    Solis: 0,
    Dyness: 0,
    Trina: 1,
  });

  const invertersOnly = computeFeaturedBrandCounts(SAMPLE_PRODUCTS, { category: 'inverters' });
  assert.deepEqual(invertersOnly, {
    Deye: 1,
    SolaX: 1,
    Solis: 0,
    Dyness: 0,
    Trina: 0,
  });

  const queryFiltered = computeFeaturedBrandCounts(SAMPLE_PRODUCTS, { query: '8k' });
  assert.deepEqual(queryFiltered, {
    Deye: 1,
    SolaX: 0,
    Solis: 0,
    Dyness: 0,
    Trina: 0,
  });
});

test('extractInverterPowerKw and matchesInverterPowerRanges cover up to 5, 5-10, and over 10 kW', () => {
  assert.deepEqual(
    INVERTER_POWER_FILTERS.map((f) => f.id),
    ['up_to_5', 'from_5_to_10', 'over_10'],
  );

  const inverterCatalog: Product[] = [
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'solis-5k',
      brand: 'Solis',
      title: 'Інвертор Solis S6-GR1P5K (5 кВт)',
      specs: [['Потужність', '5 кВт']],
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'deye-8k-watt',
      brand: 'Deye',
      title: 'Інвертор Deye 8 kW',
      specs: [['Потужність', '8000 Вт']],
    },
    {
      ...SAMPLE_PRODUCTS[1],
      id: 'solax-15k',
      brand: 'SolaX',
      title: 'Інвертор SolaX X3-15.0 (15 кВт)',
      specs: [],
    },
    SAMPLE_PRODUCTS[2], // panel (must be ignored by inverter power extraction)
  ];

  assert.equal(extractInverterPowerKw(inverterCatalog[0]), 5);
  assert.equal(extractInverterPowerKw(inverterCatalog[1]), 8);
  assert.equal(extractInverterPowerKw(inverterCatalog[2]), 15);
  assert.equal(extractInverterPowerKw(inverterCatalog[3]), null);

  assert.deepEqual(
    inverterCatalog.filter((p) => matchesInverterPowerRanges(p, ['up_to_5'])).map((p) => p.id),
    ['solis-5k'],
  );
  assert.deepEqual(
    inverterCatalog.filter((p) => matchesInverterPowerRanges(p, ['from_5_to_10'])).map((p) => p.id),
    ['deye-8k-watt'],
  );
  assert.deepEqual(
    inverterCatalog.filter((p) => matchesInverterPowerRanges(p, ['up_to_5', 'over_10'])).map((p) => p.id),
    ['solis-5k', 'solax-15k'],
  );

  assert.deepEqual(computeInverterPowerCounts(inverterCatalog), {
    up_to_5: 1,
    from_5_to_10: 1,
    over_10: 1,
  });

  assert.deepEqual(computeInverterPowerCounts(inverterCatalog, { selectedBrands: ['Deye'] }), {
    up_to_5: 0,
    from_5_to_10: 1,
    over_10: 0,
  });

  // Continuous inverter power slider bounds & normalization
  assert.deepEqual(computeInverterPowerBounds(inverterCatalog), { min: 5, max: 15 });
  assert.deepEqual(normalizePowerBounds(' 12 ', '5'), { min: 5, max: 12 });
  assert.deepEqual(normalizePowerBounds('', '10'), { min: null, max: 10 });
  assert.deepEqual(normalizePowerBounds('-2', 'abc'), { min: null, max: null });
  assert.deepEqual(
    inverterCatalog.filter((p) => matchesInverterPowerBounds(p, 5, 10)).map((p) => p.id),
    ['solis-5k', 'deye-8k-watt'],
  );
  assert.equal(matchesInverterPowerBounds(inverterCatalog[3], 1, 20), false);
  assert.equal(matchesInverterPowerBounds(inverterCatalog[3], null, null), true);
});

test('matchesEquipmentTypes and computeEquipmentTypeCounts filter inverters, batteries, panels, and kits', () => {
  assert.deepEqual(
    EQUIPMENT_TYPE_FILTERS.map((f) => f.id),
    ['inverters', 'batteries', 'panels', 'kits'],
  );

  const mixedCatalog: Product[] = [
    ...SAMPLE_PRODUCTS, // 2 inverters (Deye, SolaX), 1 panel (Trina Solar)
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'dyness-b4850',
      cat: 'batteries',
      brand: 'Dyness',
      title: 'Акумулятор Dyness B4850 2.4 кВт·год',
      specs: [['Ємність', '2.4 кВт·год']],
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'deye-kit-6k',
      cat: 'kits',
      isKit: true,
      brand: 'Deye',
      title: 'Комплект резервного живлення Deye 6 кВт',
      specs: [['Потужність', '6 кВт']],
    },
  ];

  assert.deepEqual(computeEquipmentTypeCounts(mixedCatalog), {
    inverters: 2,
    batteries: 1,
    panels: 1,
    kits: 1,
  });

  assert.deepEqual(computeEquipmentTypeCounts(mixedCatalog, { selectedBrands: ['Deye'] }), {
    inverters: 1,
    batteries: 0,
    panels: 0,
    kits: 1,
  });

  assert.deepEqual(
    mixedCatalog.filter((p) => matchesEquipmentTypes(p, ['batteries', 'kits'])).map((p) => p.id),
    ['dyness-b4850', 'deye-kit-6k'],
  );

  assert.deepEqual(
    computeFeaturedBrandCounts(mixedCatalog, { equipmentTypes: ['kits'] }),
    {
      Deye: 1,
      SolaX: 0,
      Solis: 0,
      Dyness: 0,
      Trina: 0,
    },
  );
});

test('ShopView renders ShopEmptyState with reset-all-filters button and search suggestions', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const emptyStateSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopEmptyState.tsx'),
    'utf-8',
  );
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );

  assert.match(emptyStateSource, /export function ShopEmptyState/);
  assert.match(emptyStateSource, /onResetFilters/);
  assert.match(emptyStateSource, /Скинути всі фільтри/);
  assert.match(emptyStateSource, /Сбросить все фильтры/);
  assert.match(shopViewSource, /<ShopEmptyState/);
  assert.match(shopViewSource, /onResetFilters=\{handleResetAllFilters\}/);
});

test('getProductSearchSuggestions returns ranked, capped product suggestions and total match count', () => {
  assert.deepEqual(getProductSearchSuggestions(SAMPLE_PRODUCTS, '   '), {
    suggestions: [],
    totalMatches: 0,
  });

  const skuMatch = getProductSearchSuggestions(SAMPLE_PRODUCTS, '10018', 5);
  assert.equal(skuMatch.totalMatches, 1);
  assert.equal(skuMatch.suggestions[0].id, 'deye-8k');

  const deyeCapped = getProductSearchSuggestions(SAMPLE_PRODUCTS, 'deye', 1);
  assert.equal(deyeCapped.totalMatches, 2);
  assert.equal(deyeCapped.suggestions.length, 1);
  assert.equal(deyeCapped.suggestions[0].id, 'deye-8k');
});

test('ShopView renders accessible combobox search suggestion dropdown wired to getProductSearchSuggestions', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );

  assert.match(shopViewSource, /getProductSearchSuggestions/);
  assert.match(shopViewSource, /role="combobox"/);
  assert.match(shopViewSource, /id="shop-search-suggestions"/);
  assert.match(shopViewSource, /role="listbox"/);
  assert.match(shopViewSource, /role="option"/);
});

test('ProductCard displays full product titles with adaptive typography and keeps uniform layout with discounts', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const cardSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ProductCard.tsx'),
    'utf-8',
  );

  assert.doesNotMatch(cardSource, /line-clamp-/);
  assert.match(cardSource, /getProductTitleSizeClass/);
  assert.match(cardSource, /<div className="h-4 flex items-center">/);
  assert.match(cardSource, /<div className="flex items-end justify-between gap-2">/);
});

test('price range helpers compute display price bounds, normalize inputs, and filter products accurately', () => {
  const rate = 42;
  assert.equal(getProductDisplayPrice(SAMPLE_PRODUCTS[0], rate), 1650 * 42);
  assert.equal(getProductDisplayPrice(SAMPLE_PRODUCTS[0], null), 1650);

  const zeroPriceProduct: Product = { ...SAMPLE_PRODUCTS[0], id: 'custom-kit', price: 0 };
  assert.equal(getProductDisplayPrice(zeroPriceProduct, rate), null);

  const bounds = computePriceBounds([...SAMPLE_PRODUCTS, zeroPriceProduct], rate);
  assert.deepEqual(bounds, { min: 123 * 42, max: 1650 * 42 });

  assert.deepEqual(normalizePriceBounds(' 65000 ', '15000'), { min: 15000, max: 65000 });
  assert.deepEqual(normalizePriceBounds('', '50000'), { min: null, max: 50000 });
  assert.deepEqual(normalizePriceBounds('-10', 'invalid'), { min: null, max: null });

  assert.equal(matchesPriceRange(zeroPriceProduct, null, null, rate), true);
  assert.equal(matchesPriceRange(zeroPriceProduct, 1000, null, rate), false);
  assert.equal(matchesPriceRange(SAMPLE_PRODUCTS[2], 4000, 10000, rate), true); // 5166 UAH
  assert.equal(matchesPriceRange(SAMPLE_PRODUCTS[0], 4000, 60000, rate), false); // 69300 UAH

  assert.equal(getPriceBudgetPresets(rate).length, 4);
  assert.equal(getPriceBudgetPresets(null).length, 4);
});

test('ShopView renders price and inverter power dual sliders/inputs and payback modal', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );

  assert.match(shopViewSource, /id="shop-price-min"/);
  assert.match(shopViewSource, /id="shop-price-max"/);
  assert.match(shopViewSource, /id="shop-price-min-slider"/);
  assert.match(shopViewSource, /id="shop-price-slider"/);
  assert.match(shopViewSource, /id="shop-power-min"/);
  assert.match(shopViewSource, /id="shop-power-max"/);
  assert.match(shopViewSource, /id="shop-power-min-slider"/);
  assert.match(shopViewSource, /id="shop-power-max-slider"/);
  assert.match(shopViewSource, /id="solar-savings-calculator-dialog"/);
  assert.match(shopViewSource, /matchesPriceRange/);
  assert.match(shopViewSource, /matchesInverterPowerBounds/);
});

test('ShopView applies Tailwind fade-in and slide-up entrance classes on mount and category changes', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );

  assert.doesNotMatch(shopViewSource, /shop-card-fade-in/);
  assert.match(shopViewSource, /motion-safe:transition-all/);
  assert.match(shopViewSource, /motion-safe:opacity-0/);
  assert.match(shopViewSource, /motion-safe:translate-y-4/);
  assert.match(shopViewSource, /opacity-100 translate-y-0/);
  assert.match(shopViewSource, /\}, \[cat\]\);/);
});

test('matchesSkuFilter and extractSkuSearchTerm filter products by exact, compact, prefixed, and comma-separated SKUs', () => {
  assert.deepEqual(extractSkuSearchTerm('SKU: 10018'), { isExplicitSku: true, term: '10018' });
  assert.deepEqual(extractSkuSearchTerm('арт. slx-6000'), { isExplicitSku: true, term: 'slx-6000' });
  assert.deepEqual(extractSkuSearchTerm('#TRN-615'), { isExplicitSku: true, term: 'trn-615' });
  assert.deepEqual(extractSkuSearchTerm('Deye 8kW'), { isExplicitSku: false, term: 'deye 8kw' });

  assert.equal(SAMPLE_PRODUCTS.filter((p) => matchesSkuFilter(p, '')).length, 3);
  assert.deepEqual(
    SAMPLE_PRODUCTS.filter((p) => matchesSkuFilter(p, '10018')).map((p) => p.id),
    ['deye-8k'],
  );
  assert.deepEqual(
    SAMPLE_PRODUCTS.filter((p) => matchesSkuFilter(p, 'slx6000')).map((p) => p.id),
    ['solax-6k'],
  );
  assert.deepEqual(
    SAMPLE_PRODUCTS.filter((p) => matchesSkuFilter(p, 'SKU: TRN615')).map((p) => p.id),
    ['trina-615'],
  );
  assert.deepEqual(
    SAMPLE_PRODUCTS.filter((p) => matchesSkuFilter(p, '10018, trn615')).map((p) => p.id),
    ['deye-8k', 'trina-615'],
  );

  // Explicit SKU prefix in main search matches strictly by SKU
  const prefixed = filterAndRankProductsBySearch(SAMPLE_PRODUCTS, 'SKU: 10018');
  assert.deepEqual(
    prefixed.map((p) => p.id),
    ['deye-8k'],
  );
  assert.deepEqual(filterAndRankProductsBySearch(SAMPLE_PRODUCTS, 'арт. 48V'), []);

  // Facet counters respect skuQuery
  assert.deepEqual(computeFeaturedBrandCounts(SAMPLE_PRODUCTS, { skuQuery: 'SLX-6000' }), {
    Deye: 0,
    SolaX: 1,
    Solis: 0,
    Dyness: 0,
    Trina: 0,
  });
  assert.deepEqual(computeEquipmentTypeCounts(SAMPLE_PRODUCTS, { skuQuery: 'TRN-615' }), {
    inverters: 0,
    batteries: 0,
    panels: 1,
    kits: 0,
  });
});

test('ShopView renders dedicated SKU filter input wired to matchesSkuFilter and ShopEmptyState', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );
  const emptyStateSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopEmptyState.tsx'),
    'utf-8',
  );

  assert.match(shopViewSource, /id="shop-sku-filter"/);
  assert.match(shopViewSource, /matchesSkuFilter/);
  assert.match(shopViewSource, /activeSkuLabel=/);
  assert.match(emptyStateSource, /activeSkuLabel/);
});

test('getEffectiveProductCategory and matchesProductCategory normalize legacy isKit products stored under parts', () => {
  const legacyKit: Product = {
    ...SAMPLE_PRODUCTS[0],
    id: 'legacy-kit-1',
    cat: 'parts',
    isKit: true,
    brand: 'Deye',
    title: 'Готове рішення Deye 8 кВт / 16 кВт*год',
  };

  assert.equal(getEffectiveProductCategory(legacyKit), 'kits');
  assert.equal(matchesProductCategory(legacyKit, 'kits'), true);
  assert.equal(matchesProductCategory(legacyKit, 'parts'), false);
  assert.equal(matchesProductCategory(legacyKit, 'all'), true);
  assert.equal(matchesEquipmentTypes(legacyKit, ['kits']), true);

  assert.deepEqual(
    computeFeaturedBrandCounts([legacyKit, SAMPLE_PRODUCTS[2]], { category: 'kits' }),
    {
      Deye: 1,
      SolaX: 0,
      Solis: 0,
      Dyness: 0,
      Trina: 0,
    },
  );
});

test('ShopView uses kit-normalized category helpers for tabs and filtering', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const shopViewSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ShopView.tsx'),
    'utf-8',
  );

  assert.match(shopViewSource, /getEffectiveProductCategory/);
  assert.match(shopViewSource, /matchesProductCategory\(p,\s*cat\)/);
});

test(
  'reconcileSeedCatalogOnStartup migrates legacy kits, backfills empty SKUs, adds new seed items, and respects later admin deletions',
  { skip: !process.env.DATABASE_URL ? 'DATABASE_URL not set' : false },
  async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { eq, inArray } = await import('drizzle-orm');
    const schema = await import('../server/schema.ts');
    const {
      closeDatabasePool,
      getDb,
      getSetting,
      initDatabase,
      reconcileSeedCatalogOnStartup,
      setSetting,
    } = await import('../server/db.ts');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-seed-reconcile-'));
    const suffix = Date.now().toString(36);
    const legacyId = `kit-legacy-${suffix}`;
    const newItemId = `new-seed-item-${suffix}`;
    let previousSyncedSetting: string | null = null;
    let hadSyncedSetting = false;

    try {
      await initDatabase();
      const db = getDb();
      previousSyncedSetting = await getSetting('catalog_seed_synced_ids_v1');
      hadSyncedSetting = previousSyncedSetting !== null;

      await db
        .insert(schema.productsTable)
        .values({
          id: legacyId,
          sku: '',
          title: 'Custom Admin Title',
          cat: 'parts',
          rawCatsJson: '[]',
          brand: 'Deye',
          isKit: 1,
          price: 4200,
          oldPrice: 0,
          inStock: 1,
          statusLabel: 'в наявності',
          img: '',
          specsJson: '[]',
          description: '',
          sourceUrl: '',
          updatedAt: '2026-01-01T00:00:00Z',
        })
        .onConflictDoNothing();

      const seedPath = path.join(tempDir, 'seed.json');
      fs.writeFileSync(
        seedPath,
        JSON.stringify([
          {
            id: legacyId,
            sku: '8389',
            title: 'Seed Kit Title',
            cat: 'kits',
            rawCats: ['Готові рішення'],
            brand: 'Deye',
            isKit: true,
            price: 3999,
            oldPrice: 0,
            inStock: true,
            statusLabel: 'в наявності',
            img: '/assets/products/kit.jpg',
            specs: [],
            description: '',
            sourceUrl: '',
          },
          {
            id: newItemId,
            sku: '4136',
            title: 'New Battery',
            cat: 'batteries',
            rawCats: ['Акумулятори'],
            brand: 'Felicity',
            isKit: false,
            price: 1200,
            oldPrice: 0,
            inStock: true,
            statusLabel: 'в наявності',
            img: '/assets/products/bat.png',
            specs: [],
            description: '',
            sourceUrl: '',
          },
        ]),
        'utf-8',
      );

      await reconcileSeedCatalogOnStartup(seedPath);

      const [migratedKit] = await db
        .select({
          sku: schema.productsTable.sku,
          title: schema.productsTable.title,
          cat: schema.productsTable.cat,
          price: schema.productsTable.price,
          img: schema.productsTable.img,
        })
        .from(schema.productsTable)
        .where(eq(schema.productsTable.id, legacyId))
        .limit(1);

      assert.ok(migratedKit);
      assert.equal(migratedKit.cat, 'kits');
      assert.equal(migratedKit.sku, '8389');
      assert.equal(migratedKit.img, '/assets/products/kit.jpg');
      // Preserves admin-edited title & price
      assert.equal(migratedKit.title, 'Custom Admin Title');
      assert.equal(migratedKit.price, 4200);

      const [insertedNew] = await db
        .select({
          id: schema.productsTable.id,
          sku: schema.productsTable.sku,
          cat: schema.productsTable.cat,
        })
        .from(schema.productsTable)
        .where(eq(schema.productsTable.id, newItemId))
        .limit(1);

      assert.equal(insertedNew?.sku, '4136');
      assert.equal(insertedNew?.cat, 'batteries');

      // If admin deletes the already-synced item, subsequent restarts must not resurrect it
      await db.delete(schema.productsTable).where(eq(schema.productsTable.id, newItemId));
      await reconcileSeedCatalogOnStartup(seedPath);
      const [afterDelete] = await db
        .select({ id: schema.productsTable.id })
        .from(schema.productsTable)
        .where(eq(schema.productsTable.id, newItemId))
        .limit(1);
      assert.equal(afterDelete, undefined);
    } finally {
      try {
        const db = getDb();
        await db.delete(schema.productsTable).where(inArray(schema.productsTable.id, [legacyId, newItemId]));
        if (hadSyncedSetting && previousSyncedSetting !== null) {
          await setSetting('catalog_seed_synced_ids_v1', previousSyncedSetting);
        }
      } catch {
        // ignore cleanup errors if connection was unavailable
      }
      await closeDatabasePool();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  },
);



