import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPhotoPriority,
  detectImageMagic,
  detectRealBrand,
  matchInboxFileToProduct,
  parseImageInfo,
  type CatalogItem,
} from '../scripts/photo-kit.ts';

test('detectImageMagic identifies PNG, JPEG, WebP and rejects HTML/corrupt payloads', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x03, 0x20, 0, 0, 0x02, 0x58]);
  assert.equal(detectImageMagic(pngHeader), 'png');
  assert.deepEqual(parseImageInfo(pngHeader), { width: 800, height: 600, format: 'png' });

  const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.equal(detectImageMagic(jpgHeader), 'jpg');

  const webpHeader = Buffer.from('RIFF\x20\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x00\x00\x00\x00\xff\x03\x00\xff\x02\x00', 'binary');
  assert.equal(detectImageMagic(webpHeader), 'webp');
  assert.deepEqual(parseImageInfo(webpHeader), { width: 1024, height: 768, format: 'webp' });

  const html = Buffer.from('<!DOCTYPE html><html><body>403 Forbidden</body></html>');
  assert.equal(detectImageMagic(html), null);
});

test('detectRealBrand resolves real manufacturer behind Energo Comfort label', () => {
  assert.equal(
    detectRealBrand({ brand: 'Energo Comfort', title: 'Сонячна панель Astronergy N7s 2.0 460 Вт' }),
    'Astronergy',
  );
  assert.equal(
    detectRealBrand({ brand: 'Energo Comfort', title: 'Сонячна панель JA Solar JAM54D40-460/LB' }),
    'JA Solar',
  );
  assert.equal(
    detectRealBrand({ brand: 'Energo Comfort', title: 'Сонячна панель Tongwei TW TWMNH-48HW470' }),
    'TW Solar',
  );
  assert.equal(
    detectRealBrand({ brand: 'Energo Comfort', title: 'Сонячна панель Ulica Solar UL-585M' }),
    'Ulica Solar',
  );
  assert.equal(
    detectRealBrand({ brand: 'Energo Comfort', title: 'Сонячна панель ZNSHINE Solar ZXMR-UHLDD96-455' }),
    'ZNSHINE',
  );
  assert.equal(
    detectRealBrand({ brand: 'Deye', title: 'Deye SUN-10K-SG04LP3' }),
    'Deye',
  );
});

test('classifyPhotoPriority assigns P1, P2, P3, and P4 accurately', () => {
  assert.equal(
    classifyPhotoPriority({
      exists: true,
      validMagic: true,
      width: 294,
      height: 343,
      bytes: 4630,
      format: 'png',
      hasWebpCompanion: true,
      webpStale: false,
      duplicateGroupCount: 1,
      suspiciousName: false,
      isRasterNonWebp: true,
    }).priority,
    'P1_critical',
  );

  assert.equal(
    classifyPhotoPriority({
      exists: true,
      validMagic: true,
      width: 500,
      height: 500,
      bytes: 120000,
      format: 'png',
      hasWebpCompanion: true,
      webpStale: false,
      duplicateGroupCount: 1,
      suspiciousName: false,
      isRasterNonWebp: true,
    }).priority,
    'P2_low_res',
  );

  assert.equal(
    classifyPhotoPriority({
      exists: true,
      validMagic: true,
      width: 1000,
      height: 1000,
      bytes: 150000,
      format: 'png',
      hasWebpCompanion: true,
      webpStale: false,
      duplicateGroupCount: 2,
      suspiciousName: false,
      isRasterNonWebp: true,
    }).priority,
    'P3_duplicate',
  );

  assert.equal(
    classifyPhotoPriority({
      exists: true,
      validMagic: true,
      width: 1000,
      height: 1000,
      bytes: 150000,
      format: 'png',
      hasWebpCompanion: true,
      webpStale: false,
      duplicateGroupCount: 1,
      suspiciousName: false,
      isRasterNonWebp: true,
    }).priority,
    'P4_ok',
  );
});

test('matchInboxFileToProduct matches by id or image basename and rejects duplicate SKUs', () => {
  const sample: CatalogItem[] = [
    { id: 'deye-sun-10k', sku: '1001', title: 'Deye 10K', cat: 'inverters', img: '/assets/products/deye-10k-old.png' },
    { id: 'panel-a', sku: '50013', title: 'Panel A', cat: 'panels', img: '/assets/products/panel-a.png' },
    { id: 'panel-b', sku: '50013', title: 'Panel B', cat: 'panels', img: '/assets/products/panel-b.png' },
  ];
  const skuCounts = new Map([
    ['1001', 1],
    ['50013', 2],
  ]);

  assert.equal(matchInboxFileToProduct('deye-sun-10k.jpg', sample, skuCounts).product?.id, 'deye-sun-10k');
  assert.equal(matchInboxFileToProduct('deye-10k-old.webp', sample, skuCounts).product?.id, 'deye-sun-10k');
  assert.equal(matchInboxFileToProduct('1001.png', sample, skuCounts).product?.id, 'deye-sun-10k');

  const dup = matchInboxFileToProduct('50013.png', sample, skuCounts);
  assert.equal(dup.product, undefined);
  assert.match(dup.reason || '', /ambiguous_duplicate_sku/);
});
