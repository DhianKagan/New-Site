import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafePublicHttpUrl,
  cleanProductSearchQuery,
  extractImagesFromHtml,
  isPrivateOrReservedIp,
  parseBingImagesHtml,
  resolveOfficialBrandMeta,
} from '../server/productImageFinder.ts';

test('isPrivateOrReservedIp blocks loopback, private, link-local, metadata, and IPv6 local addresses', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.12.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
});

test('assertSafePublicHttpUrl rejects non-HTTP schemes, localhost, credentials, and private IPs', async () => {
  await assert.rejects(() => assertSafePublicHttpUrl('file:///etc/passwd'));
  await assert.rejects(() => assertSafePublicHttpUrl('javascript:alert(1)'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://127.0.0.1:3000/api/health'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://localhost/admin'));
  await assert.rejects(() => assertSafePublicHttpUrl('https://user:pass@example.com/photo.png'));
  const ok = await assertSafePublicHttpUrl('https://8.8.8.8/image.png');
  assert.equal(ok.hostname, '8.8.8.8');
});

test('resolveOfficialBrandMeta and cleanProductSearchQuery detect real brand and strip filler words', () => {
  const meta = resolveOfficialBrandMeta('Energo Comfort', 'Сонячна панель JA Solar JAM54D40-460/LB');
  assert.equal(meta.brand, 'JA Solar');
  assert.equal(meta.domain, 'jasolar.com');

  const q = cleanProductSearchQuery('Гібридний трифазний інвертор Deye SUN-10K-SG04LP3 (10кВт/48В)', 'Deye');
  assert.equal(q.includes('Deye'), true);
  assert.equal(q.includes('SUN-10K-SG04LP3'), true);
  assert.equal(q.includes('Гібридний'), false);
});

test('extractImagesFromHtml extracts og:image, JSON-LD, and srcset while filtering logos and data URIs', () => {
  const html = `
    <html>
      <head>
        <meta property="og:image" content="https://www.deyeinverter.com/uploads/sun-10k-main.png" />
        <script type="application/ld+json">{"name":"Deye SUN-10K","image":["https://www.deyeinverter.com/uploads/sun-10k-angle.png"]}</script>
      </head>
      <body>
        <img src="/assets/logo.png" alt="logo" />
        <img src="data:image/png;base64,abc" alt="inline" />
        <img srcset="/img/sun-10k-sm.jpg 400w, /img/sun-10k-lg.jpg 1200w" alt="Deye inverter" width="1200" height="1200" />
      </body>
    </html>
  `;
  const results = extractImagesFromHtml(html, 'https://www.deyeinverter.com/product/sun-10k', 'deyeinverter.com');
  const urls = results.map((r) => r.imageUrl);
  assert.ok(urls.includes('https://www.deyeinverter.com/uploads/sun-10k-main.png'));
  assert.ok(urls.includes('https://www.deyeinverter.com/uploads/sun-10k-angle.png'));
  assert.ok(urls.includes('https://www.deyeinverter.com/img/sun-10k-lg.jpg'));
  assert.equal(urls.some((u) => u.includes('logo.png')), false);
  assert.equal(results.every((r) => r.isOfficial), true);
});

test('parseBingImagesHtml parses encoded image cards and filters stock domains', () => {
  const okCard = JSON.stringify({
    murl: 'https://www.dyness.com/images/powerbrick.png',
    turl: 'https://tse1.mm.bing.net/th?id=1',
    purl: 'https://www.dyness.com/product/powerbrick',
    t: 'Dyness PowerBrick Plus',
  }).replace(/"/g, '&quot;');
  const stockCard = JSON.stringify({
    murl: 'https://image.shutterstock.com/solar.jpg',
    turl: 'https://tse1.mm.bing.net/th?id=2',
    purl: 'https://www.shutterstock.com/solar',
    t: 'Stock solar',
  }).replace(/"/g, '&quot;');
  const html = `<a m="${okCard}"></a><a m="${stockCard}"></a>`;
  const results = parseBingImagesHtml(html, 'dyness.com');
  assert.equal(results.length, 1);
  assert.equal(results[0].imageUrl, 'https://www.dyness.com/images/powerbrick.png');
  assert.equal(results[0].isOfficial, true);
});
