import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Product } from '../src/types.ts';
import {
  auditCatalogProducts,
  hasDashInSku,
  planAllCatalogSkuFixes,
  planUniqueSkusForDuplicateGroups,
} from '../src/lib/catalogAudit.ts';
import { resolveKitComponents } from '../src/lib/kitComponents.ts';
import { productBulkSkuUpdateSchema } from '../server/validation.ts';
import { batchUpdateProductSkus, listProducts } from '../server/db/catalog.ts';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: overrides.id ?? 'p-default',
    sku: overrides.sku ?? '10001',
    title: overrides.title ?? 'Test Product',
    cat: overrides.cat ?? 'inverters',
    rawCats: overrides.rawCats ?? [],
    brand: overrides.brand ?? 'Deye',
    isKit: overrides.isKit ?? false,
    price: overrides.price ?? 1000,
    oldPrice: overrides.oldPrice ?? 0,
    inStock: overrides.inStock ?? true,
    statusLabel: overrides.statusLabel ?? 'В наявності',
    isVisible: overrides.isVisible ?? true,
    img: overrides.img ?? '/assets/products/test.webp',
    description: overrides.description ?? 'Test description',
    specs: overrides.specs ?? [],
    sourceUrl: overrides.sourceUrl ?? '',
  };
}

test('hasDashInSku flags numeric dashed SKUs like 50087-4-2 without flagging alphanumeric SKUs', () => {
  assert.equal(hasDashInSku('50087-4-2'), true);
  assert.equal(hasDashInSku('50087-3'), true);
  assert.equal(hasDashInSku('50023-2'), true);
  assert.equal(hasDashInSku('50079'), false);
  assert.equal(hasDashInSku('8011'), false);
  assert.equal(hasDashInSku('DUP-1'), false);
  assert.equal(hasDashInSku('UNIQ-2'), false);
});

test('planUniqueSkusForDuplicateGroups generates dashless unique numeric SKUs and keeps visible primary SKU', () => {
  const products: Product[] = [
    makeProduct({
      id: 'inv-50023',
      sku: '50023',
      title: 'Мережевий трифазний інвертор LIVOLTEK GT3-50KQ1 F2 (50кВт)',
      isVisible: true,
    }),
    makeProduct({
      id: 'bat-50023',
      sku: '50023',
      title: 'Акумуляторна батарея Deye SE-F12-L 51.2V 230Ah (12 кВт*год)',
      isVisible: false,
    }),
    makeProduct({
      id: 'bat-50024',
      sku: '50024',
      title: 'Акумуляторна батарея Felicity FLA 48314-EU (16кВт*год/48В)',
      isVisible: true,
    }),
    makeProduct({
      id: 'meter-50024',
      sku: '50024',
      title: 'Litiot 3 фаза Smart Meter with CT 250A (LIVOLTEK)',
      isVisible: false,
    }),
    makeProduct({
      id: 'high-existing',
      sku: '50078',
      title: 'Existing high numeric SKU',
      isVisible: true,
    }),
  ];

  const report = auditCatalogProducts(products);
  const plans = planUniqueSkusForDuplicateGroups(products, report);

  assert.equal(plans.length, 2);

  const plan50023 = plans.find((p) => p.oldSku === '50023');
  assert.ok(plan50023);
  assert.equal(plan50023.keepProductId, 'inv-50023');
  assert.equal(plan50023.changes[0].newSku, '50079');
  assert.doesNotMatch(plan50023.changes[0].newSku, /-/);

  const plan50024 = plans.find((p) => p.oldSku === '50024');
  assert.ok(plan50024);
  assert.equal(plan50024.keepProductId, 'bat-50024');
  assert.equal(plan50024.changes[0].newSku, '50080');
  assert.doesNotMatch(plan50024.changes[0].newSku, /-/);
});

test('planAllCatalogSkuFixes replaces dashed numeric SKUs like 50087-4-2 with unique dashless numeric SKUs without colliding with duplicate fixes', () => {
  const products: Product[] = [
    makeProduct({
      id: 'dashed-1',
      sku: '50087-4-2',
      title: 'Автоматичний вимикач YRL7-63/AC400V/6kA (2P)',
      isVisible: false,
    }),
    makeProduct({
      id: 'dashed-2',
      sku: '50087-3',
      title: 'Автоматичний вимикач YRL7-63/AC400V/6kA (2P)',
      isVisible: false,
    }),
    makeProduct({
      id: 'dup-title-1',
      sku: '77700',
      title: 'Однакова назва А',
      isVisible: true,
    }),
    makeProduct({
      id: 'dup-title-2',
      sku: '77700',
      title: 'Однакова назва «А»',
      isVisible: false,
    }),
    makeProduct({
      id: 'conflict-a',
      sku: '50023',
      title: 'Інвертор A',
      isVisible: true,
    }),
    makeProduct({
      id: 'conflict-b',
      sku: '50023',
      title: 'Батарея B',
      isVisible: false,
    }),
  ];

  const report = auditCatalogProducts(products);
  assert.equal(report.dashedSkuProducts.length, 2);

  const plan = planAllCatalogSkuFixes(products, report);
  // Same-title duplicate SKU group (77700) is NOT auto-renamed
  assert.equal(plan.duplicateGroups.length, 1);
  assert.equal(plan.duplicateGroups[0].oldSku, '50023');

  // Both dashed numeric SKUs get clean dashless numeric SKUs
  assert.equal(plan.dashedItems.length, 2);
  const allNewSkus = plan.allChanges.map((c) => c.newSku);
  assert.equal(new Set(allNewSkus).size, allNewSkus.length, 'All generated SKUs must be unique');
  for (const sku of allNewSkus) {
    assert.match(sku, /^\d+$/, `Expected numeric SKU without dashes, got ${sku}`);
  }
  assert.equal(plan.allChanges.find((c) => c.productId === 'dashed-1')?.newSku, '77702');
  assert.equal(plan.allChanges.find((c) => c.productId === 'dashed-2')?.newSku, '77703');
});

test('productBulkSkuUpdateSchema validates update payloads strictly', () => {
  assert.equal(
    productBulkSkuUpdateSchema.safeParse({ updates: [{ id: 'p1', sku: '50079' }] }).success,
    true,
  );
  assert.equal(productBulkSkuUpdateSchema.safeParse({ updates: [] }).success, false);
  assert.equal(
    productBulkSkuUpdateSchema.safeParse({ updates: [{ id: 'p1', sku: '   ' }] }).success,
    false,
  );
  assert.equal(
    productBulkSkuUpdateSchema.safeParse({ updates: [{ id: 'p1', sku: '9'.repeat(65) }] }).success,
    false,
  );
});

test('batchUpdateProductSkus updates only SKU atomically and rejects conflicts in memory mode', async () => {
  if (process.env.DATABASE_URL?.trim()) return;

  const all = await listProducts({ includeHidden: true });
  assert.ok(all.length >= 2, 'Expected seeded catalog in memory mode');

  const [first, second] = all;
  const origFirst = {
    sku: first.sku,
    title: first.title,
    price: first.price,
    isVisible: first.isVisible,
    img: first.img,
    description: first.description,
  };
  const origSecondSku = second.sku;
  const tempSku = '999991';

  try {
    // Conflict with existing product SKU (case-insensitive) must not mutate anything
    const conflictRes = await batchUpdateProductSkus([
      { id: first.id, sku: origSecondSku.toLowerCase() },
    ]);
    assert.equal(conflictRes.updatedCount, 0);
    assert.ok(conflictRes.conflicts.length > 0);
    const afterConflict = (await listProducts({ includeHidden: true })).find((p) => p.id === first.id)!;
    assert.equal(afterConflict.sku, origFirst.sku);

    // Duplicate target SKU inside request must be rejected
    const dupRes = await batchUpdateProductSkus([
      { id: first.id, sku: tempSku },
      { id: second.id, sku: tempSku },
    ]);
    assert.equal(dupRes.updatedCount, 0);
    assert.ok(dupRes.conflicts.length > 0);

    // Valid update modifies only SKU and preserves untouched fields
    const okRes = await batchUpdateProductSkus([
      { id: first.id, sku: tempSku },
      { id: 'nonexistent-test-id', sku: '999992' },
    ]);
    assert.equal(okRes.conflicts.length, 0);
    assert.equal(okRes.updatedCount, 1);
    assert.deepEqual(okRes.notFound, ['nonexistent-test-id']);

    const updated = (await listProducts({ includeHidden: true })).find((p) => p.id === first.id)!;
    assert.equal(updated.sku, tempSku);
    assert.equal(updated.title, origFirst.title);
    assert.equal(updated.price, origFirst.price);
    assert.equal(updated.isVisible, origFirst.isVisible);
    assert.equal(updated.img, origFirst.img);
    assert.equal(updated.description, origFirst.description);
  } finally {
    await batchUpdateProductSkus([{ id: first.id, sku: origFirst.sku }]);
  }
});

test('resolveKitComponents returns unique live component SKUs for kits in seed catalog', () => {
  const raw = JSON.parse(fs.readFileSync(path.resolve('server/seed/catalog.json'), 'utf8')) as
    | Product[]
    | { products: Product[] };
  const catalog = Array.isArray(raw) ? raw : raw.products;

  const must4Kit = catalog.find((p) => p.sku === '8030');
  assert.ok(must4Kit);
  const must4Comps = resolveKitComponents(must4Kit, catalog);
  assert.equal(must4Comps.find((c) => c.role === 'inverter')?.sku, '5040');
  assert.equal(must4Comps.find((c) => c.role === 'battery')?.sku, '5041');

  const must62Kit = catalog.find((p) => p.sku === '8654');
  assert.ok(must62Kit);
  const must62Comps = resolveKitComponents(must62Kit, catalog);
  assert.equal(must62Comps.find((c) => c.role === 'inverter')?.sku, '8502');
  assert.equal(must62Comps.find((c) => c.role === 'battery')?.sku, '8542');

  const deye10SolarKit = catalog.find((p) => p.sku === '8021');
  assert.ok(deye10SolarKit);
  const deye10Comps = resolveKitComponents(deye10SolarKit, catalog);
  assert.ok(deye10Comps.find((c) => c.role === 'inverter')?.sku);
  assert.ok(deye10Comps.find((c) => c.role === 'battery')?.sku);
  const panelComp = deye10Comps.find((c) => c.role === 'panels');
  assert.ok(panelComp);
  assert.equal(panelComp.qty, 20);
  assert.equal(panelComp.sku, '7701');
  // Every component SKU in a kit must differ from the kit SKU and from each other
  const allSkus = [deye10SolarKit.sku, ...deye10Comps.map((c) => c.sku)];
  assert.equal(new Set(allSkus).size, allSkus.length);

  // All-in-One system must not fabricate separate component SKUs
  const allInOne = catalog.find((p) => p.sku === '9988');
  assert.ok(allInOne);
  assert.equal(resolveKitComponents(allInOne, catalog).length, 0);
});

test('server route /api/crm/products/dedupe-skus is registered before /:id with admin/manager guard', () => {
  const serverSource = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const dedupeIdx = serverSource.indexOf("app.patch('/api/crm/products/dedupe-skus'");
  const byIdIdx = serverSource.indexOf("app.patch('/api/crm/products/:id'");

  assert.ok(dedupeIdx !== -1, 'dedupe-skus route must exist');
  assert.ok(byIdIdx !== -1, ':id patch route must exist');
  assert.ok(dedupeIdx < byIdIdx, 'dedupe-skus route must be registered before /:id');

  const routeSnippet = serverSource.slice(dedupeIdx, dedupeIdx + 200);
  assert.match(routeSnippet, /requireRoles\('admin',\s*'manager'\)/);
});

test('CatalogAuditModal, CrmView, and ProductModal wire SKU fixes and kit component SKUs', () => {
  const modalSrc = fs.readFileSync(path.resolve('src/components/crm/CatalogAuditModal.tsx'), 'utf8');
  const crmSrc = fs.readFileSync(path.resolve('src/components/CrmView.tsx'), 'utf8');
  const productModalSrc = fs.readFileSync(path.resolve('src/components/ProductModal.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  assert.match(modalSrc, /planAllCatalogSkuFixes/);
  assert.match(modalSrc, /onApplySkuUpdates/);
  assert.match(modalSrc, /dashedSkuProducts/);
  assert.match(crmSrc, /\/api\/crm\/products\/dedupe-skus/);
  assert.match(crmSrc, /onApplySkuUpdates=\{handleApplyAuditSkuUpdates\}/);
  assert.match(productModalSrc, /resolveKitComponents/);
  assert.match(appSrc, /catalog=\{products\}/);
});
