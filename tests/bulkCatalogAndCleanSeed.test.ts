import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { productBulkPatchSchema } from '../server/validation.ts';
import { batchPatchProducts, listProducts } from '../server/db/catalog.ts';

test('productBulkPatchSchema validates bulk status and visibility payloads strictly', () => {
  assert.equal(productBulkPatchSchema.safeParse({ ids: [], isVisible: false }).success, false);
  assert.equal(productBulkPatchSchema.safeParse({ ids: ['prod-1'] }).success, false);

  const statusOnly = productBulkPatchSchema.safeParse({
    ids: ['prod-1', 'prod-2'],
    inStock: false,
    statusLabel: 'Очікується',
  });
  assert.equal(statusOnly.success, true);
  if (statusOnly.success) {
    assert.equal(statusOnly.data.isVisible, undefined);
    assert.equal(statusOnly.data.inStock, false);
    assert.equal(statusOnly.data.statusLabel, 'Очікується');
  }

  const visibilityOnly = productBulkPatchSchema.safeParse({
    ids: ['prod-1'],
    isVisible: false,
  });
  assert.equal(visibilityOnly.success, true);
  if (visibilityOnly.success) {
    assert.equal(visibilityOnly.data.inStock, undefined);
    assert.equal(visibilityOnly.data.statusLabel, undefined);
    assert.equal(visibilityOnly.data.isVisible, false);
  }

  const combined = productBulkPatchSchema.safeParse({
    ids: ['prod-1', 'prod-2'],
    inStock: true,
    statusLabel: 'В наявності',
    isVisible: true,
  });
  assert.equal(combined.success, true);
});

test('server mounts PATCH /api/crm/products/bulk before PATCH /api/crm/products/:id', () => {
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const bulkIdx = serverSrc.indexOf("app.patch('/api/crm/products/bulk'");
  const byIdIdx = serverSrc.indexOf("app.patch('/api/crm/products/:id'");

  assert.ok(bulkIdx > 0, 'Expected bulk PATCH route in server.ts');
  assert.ok(byIdIdx > 0, 'Expected :id PATCH route in server.ts');
  assert.ok(bulkIdx < byIdIdx, 'Bulk route must be registered before :id route');
});

test('startup DB init seeds catalog only on empty DB and skips demo CRM records', () => {
  const dbIndexSrc = fs.readFileSync(path.join(process.cwd(), 'server/db/index.ts'), 'utf8');
  const memoryStoreSrc = fs.readFileSync(path.join(process.cwd(), 'server/db/memoryStore.ts'), 'utf8');
  const catalogDbSrc = fs.readFileSync(path.join(process.cwd(), 'server/db/catalog.ts'), 'utf8');

  assert.match(dbIndexSrc, /await seedCatalogIfEmpty\(\);/);
  assert.doesNotMatch(dbIndexSrc, /reconcileSeedCatalogOnStartup\(/);
  assert.doesNotMatch(dbIndexSrc, /seedDealsIfEmpty\(/);
  assert.doesNotMatch(dbIndexSrc, /backfillContactsAndSeedCrm\(/);

  assert.doesNotMatch(memoryStoreSrc, /EC-1041|EC-1040|EC-1039/);
  assert.match(catalogDbSrc, /copySeedProductImagesToUploads\(raw\)/);
  assert.match(catalogDbSrc, /export async function batchPatchProducts/);
});

test('CatalogDataTable exposes bulk selection checkboxes and status/visibility controls', () => {
  const tableSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/crm/CatalogDataTable.tsx'),
    'utf8',
  );
  const crmSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CrmView.tsx'), 'utf8');

  assert.match(tableSrc, /SelectAllCheckbox/);
  assert.match(tableSrc, /onBulkUpdateProducts/);
  assert.match(tableSrc, /BULK_STATUS_OPTIONS/);
  assert.match(tableSrc, /colSpan=\{onBulkUpdateProducts \? 8 : 7\}/);
  assert.match(crmSrc, /\/api\/crm\/products\/bulk/);
  assert.match(crmSrc, /handleBulkUpdateProducts/);
});

test('batchPatchProducts updates only requested fields in memory mode without clobbering untouched data', async () => {
  if (process.env.DATABASE_URL?.trim()) return;

  const before = await listProducts();
  assert.ok(before.length >= 2, 'Expected seeded catalog in memory mode');
  const [first, second] = before;
  const origFirst = {
    inStock: first.inStock,
    statusLabel: first.statusLabel,
    isVisible: first.isVisible !== false,
    price: first.price,
    title: first.title,
  };
  const origSecond = {
    inStock: second.inStock,
    statusLabel: second.statusLabel,
    isVisible: second.isVisible !== false,
    price: second.price,
    title: second.title,
  };

  try {
    const res1 = await batchPatchProducts({
      ids: [first.id, second.id, first.id],
      isVisible: false,
    });
    assert.equal(res1.updatedCount, 2);

    const publicAfterVis = await listProducts();
    assert.equal(publicAfterVis.find((p) => p.id === first.id), undefined);
    assert.equal(publicAfterVis.find((p) => p.id === second.id), undefined);

    const afterVis = await listProducts({ includeHidden: true });
    const a1 = afterVis.find((p) => p.id === first.id)!;
    const a2 = afterVis.find((p) => p.id === second.id)!;
    assert.equal(a1.isVisible, false);
    assert.equal(a1.inStock, origFirst.inStock);
    assert.equal(a1.statusLabel, origFirst.statusLabel);
    assert.equal(a1.price, origFirst.price);
    assert.equal(a2.isVisible, false);
    assert.equal(a2.title, origSecond.title);

    const res2 = await batchPatchProducts({
      ids: [first.id],
      inStock: false,
      statusLabel: 'Очікується',
    });
    assert.equal(res2.updatedCount, 1);

    const afterStatus = await listProducts({ includeHidden: true });
    const b1 = afterStatus.find((p) => p.id === first.id)!;
    assert.equal(b1.inStock, false);
    assert.equal(b1.statusLabel, 'Очікується');
    assert.equal(b1.isVisible, false);
  } finally {
    await batchPatchProducts({
      ids: [first.id],
      inStock: origFirst.inStock,
      statusLabel: origFirst.statusLabel,
      isVisible: origFirst.isVisible,
    });
    await batchPatchProducts({
      ids: [second.id],
      inStock: origSecond.inStock,
      statusLabel: origSecond.statusLabel,
      isVisible: origSecond.isVisible,
    });
  }
});
