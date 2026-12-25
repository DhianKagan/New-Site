import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import type { Product } from '../src/types.ts';
import {
  EXCEL_CATALOG_HEADERS,
  MAX_EXCEL_DESCRIPTION_LENGTH,
  buildCatalogExcelBuffer,
  detectDescriptionColumns,
  mapExcelPricesToProduct,
  mapProductPricesToExcel,
  normalizeExportStatus,
  parsePriceCell,
  parseStatusCell,
  parseVisibilityCell,
  planCatalogExcelImport,
  readSpreadsheetRows,
} from '../server/catalogExcel.ts';
import {
  batchApplyProductExcelImport,
  batchApplyProductUpdates,
  deleteProduct,
  getCatalogFacets,
  getProductById,
  listProducts,
  listSitemapProductEntries,
  updateProduct,
} from '../server/db/catalog.ts';
import { auditCatalogProducts } from '../src/lib/catalogAudit.ts';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'bms-6116',
    sku: '6116',
    title: 'BMS Модуль Deye BOS-G-PDU-2 (для BOS-G-Pro 5,1)',
    cat: 'batteries',
    rawCats: [],
    brand: 'Deye',
    isKit: false,
    price: 680,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    isVisible: true,
    img: '',
    specs: [],
    description: '',
    sourceUrl: '',
  },
  {
    id: 'bms-8432',
    sku: '8432',
    title: 'BMS Модуль SolaX Power TBMS-MCS0800',
    cat: 'batteries',
    rawCats: [],
    brand: 'SolaX',
    isKit: false,
    price: 530,
    oldPrice: 600,
    inStock: true,
    statusLabel: 'В наявності',
    isVisible: true,
    img: '',
    specs: [],
    description: '',
    sourceUrl: '',
  },
  {
    id: 'bms-10026',
    sku: '10026',
    title: 'BMS Модуль PROSOLAX BMS MC0600',
    cat: 'parts',
    rawCats: [],
    brand: 'SolaX',
    isKit: false,
    price: 625,
    oldPrice: 0,
    inStock: false,
    statusLabel: 'Очікується',
    isVisible: false,
    img: '',
    specs: [],
    description: '',
    sourceUrl: '',
  },
  {
    id: 'inv-10044',
    sku: '10044',
    title: 'Deye SUN-16K-SG05LP3-EU-SM2',
    cat: 'inverters',
    rawCats: [],
    brand: 'Deye',
    isKit: false,
    price: 2150,
    oldPrice: 2680,
    inStock: false,
    statusLabel: 'Немає в наявності',
    isVisible: false,
    img: '',
    specs: [],
    description: '',
    sourceUrl: '',
  },
];

test('catalogExcel: builds styled 9-column xlsx with UA/RU descriptions and round-trips cleanly', async () => {
  const buf = await buildCatalogExcelBuffer(SAMPLE_PRODUCTS);
  assert.ok(buf.length > 1000, 'exported buffer should be non-empty xlsx');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  assert.ok(ws, 'worksheet should exist');

  const headers = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => ws.getRow(1).getCell(c).value);
  assert.deepEqual(headers, [...EXCEL_CATALOG_HEADERS]);

  // Verify header background fill color
  const headerFill = ws.getRow(1).getCell(1).fill as ExcelJS.FillPattern;
  assert.equal(headerFill.fgColor?.argb, 'FF1D5453');

  // Verify rows are sorted by title and carry exact status fills
  const rowsBySku = new Map<string, ExcelJS.Row>();
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    rowsBySku.set(String(row.getCell(1).value), row);
  });

  const row8432 = rowsBySku.get('8432');
  assert.ok(row8432);
  assert.equal(row8432.getCell(3).value, 'Акумулятори');
  assert.equal(row8432.getCell(4).value, 'В наявності');
  assert.equal((row8432.getCell(4).fill as ExcelJS.FillPattern).fgColor?.argb, 'FFE2EFDA');
  assert.equal(row8432.getCell(5).value, 600);
  assert.equal(row8432.getCell(6).value, 530);
  assert.equal(row8432.getCell(7).value, 'Відображати');

  const row10026 = rowsBySku.get('10026');
  assert.ok(row10026);
  assert.equal(row10026.getCell(3).value, 'Комплектуючі');
  assert.equal(row10026.getCell(4).value, 'Очікується');
  assert.equal((row10026.getCell(4).fill as ExcelJS.FillPattern).fgColor?.argb, 'FFFFF2CC');
  assert.equal(row10026.getCell(5).value, 625);
  assert.equal(row10026.getCell(6).value, null);
  assert.equal(row10026.getCell(7).value, 'Не відображати');

  const row10044 = rowsBySku.get('10044');
  assert.ok(row10044);
  assert.equal(row10044.getCell(3).value, 'Інвертори');
  assert.equal(row10044.getCell(4).value, 'Немає в наявності');
  assert.equal((row10044.getCell(4).fill as ExcelJS.FillPattern).fgColor?.argb, 'FFFCE4E4');
  assert.equal(row10044.getCell(5).value, 2680);
  assert.equal(row10044.getCell(6).value, 2150);
  assert.equal(row10044.getCell(7).value, 'Не відображати');

  // Round-trip import should report 0 changes, 4 unchanged
  const parsed = await readSpreadsheetRows(buf, 'catalog.xlsx');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    const plan = planCatalogExcelImport(parsed.rows, SAMPLE_PRODUCTS);
    assert.equal(plan.totalRows, 4);
    assert.equal(plan.matchedCount, 4);
    assert.equal(plan.updates.length, 0);
    assert.equal(plan.unchangedCount, 4);
    assert.equal(plan.errors.length, 0);
    assert.equal(plan.notFoundSkus.length, 0);
  }
});

test('catalogExcel: maps promo prices, clears promo, and rejects invalid promo >= regular', () => {
  assert.deepEqual(mapProductPricesToExcel({ price: 530, oldPrice: 600 }), {
    regularPrice: 600,
    promoPrice: 530,
  });
  assert.deepEqual(mapProductPricesToExcel({ price: 680, oldPrice: 0 }), {
    regularPrice: 680,
    promoPrice: null,
  });
  assert.deepEqual(mapExcelPricesToProduct(2680, 2150), {
    ok: true,
    price: 2150,
    oldPrice: 2680,
  });
  assert.deepEqual(mapExcelPricesToProduct(680, null), {
    ok: true,
    price: 680,
    oldPrice: 0,
  });
  const invalid = mapExcelPricesToProduct(500, 600);
  assert.equal(invalid.ok, false);
});

test('catalogExcel: parses localized prices, statuses, and visibility values', () => {
  assert.deepEqual(parsePriceCell('2 680,00'), { ok: true, value: 2680 });
  assert.deepEqual(parsePriceCell('$1,200.50'), { ok: true, value: 1200.5 });
  assert.deepEqual(parsePriceCell(''), { ok: true, value: null });
  assert.equal(parsePriceCell('-100').ok, false);
  assert.equal(parsePriceCell('abc').ok, false);

  assert.deepEqual(parseStatusCell('В наявності'), { inStock: true, statusLabel: 'В наявності' });
  assert.deepEqual(parseStatusCell('Очікується'), { inStock: false, statusLabel: 'Очікується' });
  assert.deepEqual(parseStatusCell('Немає в наявності'), { inStock: false, statusLabel: 'Немає в наявності' });
  assert.deepEqual(parseStatusCell('Ожидается'), { inStock: false, statusLabel: 'Очікується' });
  assert.equal(parseStatusCell('Невідомо'), null);

  assert.equal(parseVisibilityCell('Відображати'), true);
  assert.equal(parseVisibilityCell('Не відображати'), false);
  assert.equal(parseVisibilityCell('отображать'), true);
  assert.equal(parseVisibilityCell('скрыть'), false);
  assert.equal(parseVisibilityCell('maybe'), null);

  assert.equal(normalizeExportStatus({ inStock: true, statusLabel: 'в наявності' }), 'В наявності');
  assert.equal(normalizeExportStatus({ inStock: false, statusLabel: 'під замовлення' }), 'Очікується');
  assert.equal(normalizeExportStatus({ inStock: false, statusLabel: 'немає в наявності' }), 'Немає в наявності');
});

test('catalogExcel: import plan detects updates, auto-creates unknown SKUs without photo/desc, and catches duplicates/bad rows', () => {
  const rows = [
    { rowNumber: 1, values: [...EXCEL_CATALOG_HEADERS] },
    { rowNumber: 2, values: ['6116', 'BMS 6116', 'Акумулятори', 'Очікується', '700,00', '590,00', 'Не відображати'] },
    { rowNumber: 3, values: ['8432', 'BMS 8432', 'Акумулятори', 'В наявності', '650,00', null, 'Відображати'] },
    { rowNumber: 4, values: ['6116', 'Duplicate', 'Акумулятори', 'В наявності', 500, null, 'Відображати'] },
    { rowNumber: 5, values: ['99999', 'Deye SUN-10K New Inverter', 'Інвертори', 'В наявності', 1000, 920, 'Відображати'] },
    { rowNumber: 6, values: ['10026', 'Bad promo', 'Комплектуючі', 'Очікується', 500, 600, 'Не відображати'] },
    { rowNumber: 7, values: ['88888', '', 'Комплектуючі', 'В наявності', 100, null, 'Не відображати'] },
  ];

  const plan = planCatalogExcelImport(rows, SAMPLE_PRODUCTS);
  assert.equal(plan.updates.length, 2);
  assert.deepEqual(plan.updates[0], {
    id: 'bms-6116',
    price: 590,
    oldPrice: 700,
    inStock: false,
    statusLabel: 'Очікується',
    isVisible: false,
  });
  assert.deepEqual(plan.updates[1], {
    id: 'bms-8432',
    price: 650,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    isVisible: true,
  });
  assert.equal(plan.notFoundSkus.length, 0);
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].sku, '99999');
  assert.equal(plan.creates[0].title, 'Deye SUN-10K New Inverter');
  assert.equal(plan.creates[0].cat, 'inverters');
  assert.equal(plan.creates[0].brand, 'Deye');
  assert.equal(plan.creates[0].price, 920);
  assert.equal(plan.creates[0].oldPrice, 1000);
  assert.equal(plan.creates[0].img, '');
  assert.equal(plan.creates[0].description, '');
  assert.equal(plan.createPreviews[0].skuAutoRenamed, false);
  assert.equal(plan.createPreviews[0].needsPhotoAndDescription, true);
  assert.equal(plan.errors.length, 3);
  assert.match(plan.errors[0].message, /Дублікат/i);
  assert.match(plan.errors[1].message, /Акційна ціна/i);
  assert.match(plan.errors[2].message, /назви|назва/i);
});

test('catalogExcel: disambiguates different products sharing the same SKU using title and avoids double-reporting unknown SKUs', () => {
  const sharedCatalog: Product[] = [
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'panel-tw-470',
      sku: '50013',
      title: 'Сонячна панель TW Solar 470 Вт (TWMNH-48HW470) N-type, Dual-glass',
      cat: 'panels',
      price: 97,
      oldPrice: 0,
      inStock: false,
      statusLabel: 'Немає в наявності',
      isVisible: true,
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'panel-zn-455',
      sku: '50013',
      title: 'Сонячна панель ZNSHINE Solar ZXMR-UHLDD96-455 455Wp, Super, Black, Mono (455 Вт)',
      cat: 'panels',
      price: 96,
      oldPrice: 0,
      inStock: false,
      statusLabel: 'Немає в наявності',
      isVisible: true,
    },
  ];

  const rows = [
    { rowNumber: 1, values: [...EXCEL_CATALOG_HEADERS] },
    { rowNumber: 2, values: ['50013', 'Сонячна панель TW Solar 470 Вт (TWMNH-48HW470) N-type, Dual-glass', 'Сонячні панелі', 'Немає в наявності', 95, null, 'Не відображати'] },
    { rowNumber: 3, values: ['50013', 'Сонячна панель ZNSHINE Solar ZXMR-UHLDD96-455 455Wp, Super, Black, Mono (455 Вт)', 'Сонячні панелі', 'Немає в наявності', 92, null, 'Не відображати'] },
    { rowNumber: 4, values: ['50087-4', 'Variant A', 'Комплектуючі', 'В наявності', 9, null, 'Не відображати'] },
    { rowNumber: 5, values: ['50087-4', 'Variant B', 'Комплектуючі', 'В наявності', 15, null, 'Не відображати'] },
  ];

  const plan = planCatalogExcelImport(rows, sharedCatalog);
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.matchedCount, 2);
  assert.equal(plan.updates.length, 2);
  assert.equal(plan.updates[0].id, 'panel-tw-470');
  assert.equal(plan.updates[0].price, 95);
  assert.equal(plan.updates[1].id, 'panel-zn-455');
  assert.equal(plan.updates[1].price, 92);
  assert.equal(plan.notFoundSkus.length, 0);
  assert.equal(plan.creates.length, 2);
  assert.equal(plan.creates[0].sku, '50087-4');
  assert.equal(plan.creates[0].cat, 'parts');
  assert.equal(plan.createPreviews[0].categoryLabel, 'Комплектуючі');
  assert.equal(plan.createPreviews[0].skuAutoRenamed, false);
  assert.equal(plan.creates[1].sku, '50087-4-2');
  assert.equal(plan.createPreviews[1].originalSku, '50087-4');
  assert.equal(plan.createPreviews[1].skuAutoRenamed, true);
  assert.equal(plan.creates[0].img, '');
  assert.equal(plan.creates[1].description, '');
});

test('catalogAudit: detects duplicate SKUs, duplicate titles, missing photos, and missing descriptions', () => {
  const report = auditCatalogProducts([
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'a',
      sku: 'DUP-1',
      title: 'Solar Panel «Alpha» 550W',
      img: '/img/a.webp',
      description: 'Valid description',
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'b',
      sku: 'dup-1',
      title: 'Solar Panel Alpha 550W!',
      img: '',
      description: '   ',
    },
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'c',
      sku: 'UNIQ-2',
      title: 'Unique Inverter',
      img: '/img/c.webp',
      description: '',
    },
  ]);

  assert.equal(report.totalProducts, 3);
  assert.equal(report.duplicateSkuGroups.length, 1);
  assert.equal(report.duplicateSkuProductsCount, 2);
  assert.equal(report.duplicateTitleGroups.length, 1);
  assert.equal(report.duplicateTitleProductsCount, 2);
  assert.deepEqual(
    report.missingPhoto.map((p) => p.id),
    ['b'],
  );
  assert.deepEqual(
    report.missingDescription.map((p) => p.id),
    ['b', 'c'],
  );
  assert.deepEqual(
    report.missingPhotoOrDescription.map((p) => p.id),
    ['b', 'c'],
  );
  assert.equal(report.totalIssuesCount, 4);
});

test('catalogExcel: rejects non-excel arbitrary binary payloads', async () => {
  const res = await readSpreadsheetRows(Buffer.from('not an excel file'), 'fake.xlsx');
  assert.equal(res.ok, false);
});

test('catalog visibility: hides hidden products from public list/facets/sitemap while keeping them in CRM', async () => {
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }
  const allBefore = await listProducts({ includeHidden: true });
  assert.ok(allBefore.length > 0, 'in-memory seed catalog should have products');
  const target = allBefore[0];
  const orig = {
    price: target.price,
    oldPrice: target.oldPrice,
    inStock: target.inStock,
    statusLabel: target.statusLabel,
    isVisible: target.isVisible !== false,
  };

  try {
    await updateProduct(target.id, { isVisible: false });
    const publicList = await listProducts();
    const crmList = await listProducts({ includeHidden: true });
    const hiddenOnly = await listProducts({ visibility: 'hidden' });
    const publicFacets = await getCatalogFacets();
    const crmFacets = await getCatalogFacets({ includeHidden: true });
    const sitemapEntries = await listSitemapProductEntries();
    const direct = await getProductById(target.id);

    assert.equal(publicList.some((p) => p.id === target.id), false);
    assert.equal(crmList.some((p) => p.id === target.id), true);
    assert.equal(hiddenOnly.some((p) => p.id === target.id), true);
    assert.equal(crmFacets.total - publicFacets.total >= 1, true);
    assert.equal(sitemapEntries.some((p) => p.id === target.id), false);
    assert.equal(direct?.isVisible, false);

    const applied = await batchApplyProductUpdates([
      {
        id: target.id,
        price: 530,
        oldPrice: 600,
        inStock: true,
        statusLabel: 'В наявності',
        isVisible: true,
      },
    ]);
    assert.equal(applied, 1);
    const restored = await getProductById(target.id);
    assert.equal(restored?.price, 530);
    assert.equal(restored?.oldPrice, 600);
    assert.equal(restored?.isVisible, true);
  } finally {
    await updateProduct(target.id, orig);
  }
});

test('catalogExcel: batchApplyProductExcelImport creates new products and updates existing ones atomically in memory', async () => {
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }
  const allBefore = await listProducts({ includeHidden: true });
  const target = allBefore[0];
  const orig = {
    price: target.price,
    oldPrice: target.oldPrice,
    inStock: target.inStock,
    statusLabel: target.statusLabel,
    isVisible: target.isVisible !== false,
  };
  const testSku = `TEST-IMPORT-${Date.now()}`;
  let createdId = '';

  try {
    const result = await batchApplyProductExcelImport({
      updates: [
        {
          id: target.id,
          price: 777,
          oldPrice: 888,
          inStock: true,
          statusLabel: 'В наявності',
          isVisible: true,
        },
      ],
      creates: [
        {
          sku: testSku,
          title: 'Test Auto Created Breaker',
          cat: 'parts',
          brand: 'YRO',
          isKit: false,
          price: 25,
          oldPrice: 0,
          inStock: true,
          statusLabel: 'В наявності',
          isVisible: false,
          img: '',
          description: '',
          specs: [],
        },
      ],
    });

    assert.equal(result.updatedCount, 1);
    assert.equal(result.createdCount, 1);
    assert.equal(result.createdProducts.length, 1);
    createdId = result.createdProducts[0].id;

    const updated = await getProductById(target.id);
    assert.equal(updated?.price, 777);
    assert.equal(updated?.oldPrice, 888);

    const created = await getProductById(createdId);
    assert.ok(created);
    assert.equal(created.sku, testSku);
    assert.equal(created.img, '');
    assert.equal(created.description, '');
    assert.equal(created.isVisible, false);
  } finally {
    await updateProduct(target.id, orig);
    if (createdId) {
      await deleteProduct(createdId);
    }
  }
});

test('catalogExcel: exports and imports UA/RU descriptions, preserves existing on blank cells and legacy 7-col files, validates length', async () => {
  const productsWithDesc: Product[] = [
    {
      ...SAMPLE_PRODUCTS[0],
      description: 'Український опис BMS 6116',
      descriptionRu: 'Русское описание BMS 6116',
    },
    {
      ...SAMPLE_PRODUCTS[1],
      description: 'Початковий UA 8432',
      descriptionRu: '',
    },
  ];

  // Export and verify cols 8 & 9 round-trip accurately
  const exported = await buildCatalogExcelBuffer(productsWithDesc);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(exported as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  assert.ok(ws);
  assert.equal(ws.getRow(1).getCell(8).value, 'Опис (UA)');
  assert.equal(ws.getRow(1).getCell(9).value, 'Опис (RU)');

  const rowsBySku = new Map<string, ExcelJS.Row>();
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    rowsBySku.set(String(row.getCell(1).value), row);
  });
  assert.equal(rowsBySku.get('6116')?.getCell(8).value, 'Український опис BMS 6116');
  assert.equal(rowsBySku.get('6116')?.getCell(9).value, 'Русское описание BMS 6116');

  const roundTrip = await readSpreadsheetRows(exported, 'catalog.xlsx');
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) {
    const rtPlan = planCatalogExcelImport(roundTrip.rows, productsWithDesc);
    assert.equal(rtPlan.errors.length, 0);
    assert.equal(rtPlan.updates.length, 0);
    assert.equal(rtPlan.unchangedCount, 2);
  }

  // Header column detection handles custom ordering & Russian/Ukrainian labels
  assert.deepEqual(detectDescriptionColumns([...EXCEL_CATALOG_HEADERS]), { descUkIdx: 7, descRuIdx: 8 });
  assert.deepEqual(
    detectDescriptionColumns(['SKU', 'Назва', 'Кат', 'Статус', 'Ціна', 'Акція', 'Вид', 'Описание (рос)', 'Опис укр']),
    { descUkIdx: 8, descRuIdx: 7 },
  );
  assert.deepEqual(detectDescriptionColumns(EXCEL_CATALOG_HEADERS.slice(0, 7)), { descUkIdx: -1, descRuIdx: -1 });

  // 9-col import: blank cells preserve existing descriptions, non-empty updates descriptions, new rows keep supplied UA/RU descriptions
  const importRows = [
    { rowNumber: 1, values: [...EXCEL_CATALOG_HEADERS] },
    { rowNumber: 2, values: ['6116', 'BMS 6116', 'Акумулятори', 'В наявності', 680, null, 'Відображати', '', '   '] },
    { rowNumber: 3, values: ['8432', 'BMS 8432', 'Акумулятори', 'В наявності', 600, 530, 'Відображати', 'Оновлений UA\r\nрядок 2', 'Добавлено RU описание'] },
    { rowNumber: 4, values: ['NEW-DESC-1', 'Deye Hybrid 10kW', 'Інвертори', 'В наявності', 1800, null, 'Відображати', 'Новий опис UA', 'Новое описание RU'] },
    { rowNumber: 5, values: ['TOO-LONG-1', 'Bad Desc', 'Інвертори', 'В наявності', 100, null, 'Відображати', 'A'.repeat(MAX_EXCEL_DESCRIPTION_LENGTH + 1), ''] },
  ];
  const plan = planCatalogExcelImport(importRows, productsWithDesc);
  assert.equal(plan.errors.length, 1);
  assert.equal(plan.errors[0].sku, 'TOO-LONG-1');

  // SKU 6116 has blank descriptions -> untouched / preserved
  assert.equal(plan.unchangedCount, 1);

  // SKU 8432 updates both descriptions with CRLF normalized to LF
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, 'bms-8432');
  assert.equal(plan.updates[0].description, 'Оновлений UA\nрядок 2');
  assert.equal(plan.updates[0].descriptionRu, 'Добавлено RU описание');
  assert.deepEqual(plan.changes[0].changedFields, ['description', 'descriptionRu']);
  assert.equal(plan.changes[0].before.description, 'Початковий UA 8432');
  assert.equal(plan.changes[0].before.descriptionRu, '');
  assert.equal(plan.changes[0].after.description, 'Оновлений UA\nрядок 2');
  assert.equal(plan.changes[0].after.descriptionRu, 'Добавлено RU описание');

  // Newly created product keeps provided UA/RU descriptions
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].description, 'Новий опис UA');
  assert.equal(plan.creates[0].descriptionRu, 'Новое описание RU');
  assert.equal(plan.createPreviews[0].hasDescriptionUk, true);
  assert.equal(plan.createPreviews[0].hasDescriptionRu, true);
  assert.equal(plan.createPreviews[0].needsPhotoAndDescription, false);

  // Legacy 7-column file must NOT touch existing descriptions even when price changes
  const legacyRows = [
    { rowNumber: 1, values: EXCEL_CATALOG_HEADERS.slice(0, 7) },
    { rowNumber: 2, values: ['6116', 'BMS 6116', 'Акумулятори', 'В наявності', 700, null, 'Відображати'] },
  ];
  const legacyPlan = planCatalogExcelImport(legacyRows, productsWithDesc);
  assert.equal(legacyPlan.errors.length, 0);
  assert.equal(legacyPlan.updates.length, 1);
  assert.equal(legacyPlan.updates[0].price, 700);
  assert.equal('description' in legacyPlan.updates[0], false);
  assert.equal('descriptionRu' in legacyPlan.updates[0], false);
  assert.deepEqual(legacyPlan.changes[0].changedFields, ['price']);

  // Memory persistence check for description & descriptionRu
  if (!process.env.DATABASE_URL?.trim()) {
    const allBefore = await listProducts({ includeHidden: true });
    const target = allBefore[0];
    const orig = {
      price: target.price,
      oldPrice: target.oldPrice,
      inStock: target.inStock,
      statusLabel: target.statusLabel,
      isVisible: target.isVisible !== false,
      description: target.description,
      descriptionRu: target.descriptionRu || '',
    };
    const testSku = `TEST-DESC-${Date.now()}`;
    let createdId = '';
    try {
      const res = await batchApplyProductExcelImport({
        updates: [
          {
            id: target.id,
            price: target.price,
            oldPrice: target.oldPrice,
            inStock: target.inStock,
            statusLabel: target.statusLabel,
            isVisible: target.isVisible !== false,
            description: 'UA updated via Excel',
            descriptionRu: 'RU updated via Excel',
          },
        ],
        creates: [
          {
            sku: testSku,
            title: 'Test Desc Product',
            cat: 'inverters',
            brand: 'Deye',
            isKit: false,
            price: 1500,
            oldPrice: 0,
            inStock: true,
            statusLabel: 'В наявності',
            isVisible: true,
            img: '',
            description: 'UA created via Excel',
            descriptionRu: 'RU created via Excel',
            specs: [],
          },
        ],
      });
      assert.equal(res.updatedCount, 1);
      assert.equal(res.createdCount, 1);
      createdId = res.createdProducts[0].id;

      const updated = await getProductById(target.id);
      assert.equal(updated?.description, 'UA updated via Excel');
      assert.equal(updated?.descriptionRu, 'RU updated via Excel');

      const created = await getProductById(createdId);
      assert.equal(created?.description, 'UA created via Excel');
      assert.equal(created?.descriptionRu, 'RU created via Excel');
    } finally {
      await updateProduct(target.id, orig);
      if (createdId) await deleteProduct(createdId);
    }
  }
});
