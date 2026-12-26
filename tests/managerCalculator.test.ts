import assert from 'node:assert/strict';
import test from 'node:test';
import type { Product } from '../src/types.ts';
import {
  buildManagerQuickPresetItems,
  calculateManagerQuote,
  formatManagerQuoteForMessenger,
  parseSkuBatchEntries,
  resolveSkuBatchFromCatalog,
} from '../src/lib/managerCalculator.ts';

function makeProduct(overrides: Partial<Product> & { id: string; sku: string; title: string }): Product {
  return {
    cat: 'inverters',
    rawCats: [],
    brand: 'Deye',
    price: 1000,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'в наявності',
    img: '/assets/placeholder.png',
    isKit: false,
    specs: [],
    description: '',
    sourceUrl: '',
    ...overrides,
  };
}

const SAMPLE_CATALOG: Product[] = [
  makeProduct({
    id: 'inv-8k',
    sku: '10018',
    title: 'Гібридний інвертор Deye SUN-8K-SG01LP1-EU',
    cat: 'inverters',
    price: 1750,
    specs: [
      ['Потужність', '8 кВт'],
      ['Фазність', '1 фаза (220 В)'],
    ],
  }),
  makeProduct({
    id: 'bat-5k',
    sku: '10025',
    title: 'Акумуляторна батарея Deye RW-M5.3-Pro LiFePO4 5.3 кВт·год',
    cat: 'batteries',
    price: 1100,
    specs: [
      ['Ємність', '5.3 кВт·год'],
      ['Напруга', '51.2 В (LV)'],
      ['Хімія', 'LiFePO4'],
    ],
  }),
  makeProduct({
    id: 'panel-585',
    sku: '10040',
    title: 'Сонячна панель Longi Solar 585 Вт N-Type',
    cat: 'panels',
    price: 115,
    specs: [['Потужність', '585 Вт']],
  }),
  makeProduct({
    id: 'inv-15k-3p',
    sku: 'DY-15K-HP3',
    title: 'Трифазний гібридний інвертор Deye SUN-15K-SG01HP3-EU-AM2',
    cat: 'inverters',
    price: 3200,
    specs: [
      ['Потужність', '15 кВт'],
      ['Фазність', '3 фази (380 В)'],
    ],
  }),
  makeProduct({
    id: 'kit-apt-5k',
    sku: 'KIT-5K-5',
    title: 'Комплект резервного живлення 5 кВт + 5.3 кВт·год LiFePO4',
    cat: 'kits',
    isKit: true,
    price: 2600,
    specs: [
      ['Потужність', '5 кВт'],
      ['АКБ', '5.3 кВт·год LiFePO4'],
    ],
  }),
  makeProduct({
    id: 'bat-5k-hv',
    sku: 'DY-BOS-5K',
    title: 'Високовольтний акумуляторний модуль Deye BOS-G-Pack5.1 Pro (5.12 кВт·год, HV)',
    cat: 'batteries',
    price: 900,
    specs: [
      ['Ємність', '5.12 кВт·год'],
      ['Тип системи', 'Високовольтна (HV)'],
      ['Хімія', 'LiFePO4'],
    ],
  }),
];

test('parseSkuBatchEntries parses separators, multipliers, prefixes, and merges duplicates', () => {
  const entries = parseSkuBatchEntries('10018*1, арт. 10025 x 2\n10040 8; 10040*4\nSKU: DY-15K-HP3');
  assert.equal(entries.length, 4);
  assert.deepEqual(
    entries.map((e) => ({ skuQuery: e.skuQuery, qty: e.qty })),
    [
      { skuQuery: '10018', qty: 1 },
      { skuQuery: '10025', qty: 2 },
      { skuQuery: '10040', qty: 12 },
      { skuQuery: 'dy-15k-hp3', qty: 1 },
    ],
  );
});

test('resolveSkuBatchFromCatalog matches exact, compact-normalized SKU, and collects unmatched tokens', () => {
  const res = resolveSkuBatchFromCatalog('10018*1, dy15khp3*2, 10025, UNKNOWN-999', SAMPLE_CATALOG);
  assert.equal(res.matched.length, 3);
  assert.equal(res.matched[0].product.id, 'inv-8k');
  assert.equal(res.matched[0].qty, 1);
  assert.equal(res.matched[1].product.id, 'inv-15k-3p');
  assert.equal(res.matched[1].qty, 2);
  assert.equal(res.matched[2].product.id, 'bat-5k');
  assert.equal(res.matched[2].qty, 1);
  assert.deepEqual(res.unmatched, ['UNKNOWN-999']);
});

test('calculateManagerQuote computes custom USD unit prices, services, discounts, autonomy, PVGIS payback, and financing', () => {
  const quote = calculateManagerQuote({
    items: [
      { product: SAMPLE_CATALOG[0], qty: 1, customUnitUsd: 1650 },
      { product: SAMPLE_CATALOG[1], qty: 2 }, // 2 * 1100 = 2200 USD (10.6 kWh)
      { product: SAMPLE_CATALOG[2], qty: 10 }, // 10 * 115 = 1150 USD (5.85 kW PV)
    ],
    services: [
      { id: 's1', label: 'Монтаж та ПНР', unitPriceUah: 15000, qty: 1 },
    ],
    usdUahRate: 42,
    discountMode: 'pct',
    discountValue: 5,
    clientSegment: 'home',
    paymentMode: 'oschad_0',
    oschadTermMonths: 60,
    oschadDownPaymentUah: 0,
    oschadCompensationPct: 30,
    businessTermMonths: 36,
    businessRatePct: 7,
    businessDownPaymentPct: 20,
    monthlyConsumptionKwh: 650,
    tariffUah: 4.32,
    hourlyLoadW: 800,
  });

  // Equipment: 1650 + 2200 + 1150 = 5000 USD -> 210,000 UAH; services: 15,000 UAH -> gross 225,000 UAH
  assert.equal(quote.equipmentCatalogUsd, 5100);
  assert.equal(quote.equipmentUsd, 5000);
  assert.equal(quote.equipmentUah, 210000);
  assert.equal(quote.servicesUah, 15000);
  assert.equal(quote.grossTotalUah, 225000);
  assert.equal(quote.discountUah, 11250); // 5% of 225,000
  assert.equal(quote.finalTotalUah, 213750);
  assert.equal(quote.finalTotalUsd, 5089);

  // Engineering auto-detection
  assert.equal(quote.engineering.detectedPvKw, 5.9); // 5850W -> 5.85 -> 5.9 kW
  assert.equal(quote.engineering.detectedInverterKw, 8);
  assert.equal(quote.engineering.detectedBatteryKwh, 10.6);
  assert.equal(quote.engineering.phases, 1);
  assert.equal(quote.engineering.hasSolarGeneration, true);
  assert.ok((quote.engineering.backupHours ?? 0) > 10);

  // PVGIS Odesa savings & Oschadbank 0%
  assert.ok(quote.payback.annualGenKwh > 6000);
  assert.ok(quote.payback.annualSavingsUah > 20000);
  assert.ok((quote.payback.paybackMonths ?? 0) > 20);
  assert.equal(quote.oschad.eligible, true);
  assert.ok(quote.oschad.year1MonthlyUah > 0);
  assert.ok(quote.oschad.stateCompensationAmountUah > 0);

  // Also test UAH discount clamping
  const uahDiscountQuote = calculateManagerQuote({
    items: [{ product: SAMPLE_CATALOG[0], qty: 1 }],
    services: [],
    usdUahRate: 40,
    discountMode: 'uah',
    discountValue: 10000,
    clientSegment: 'business',
    paymentMode: 'business_579',
    oschadTermMonths: 60,
    oschadDownPaymentUah: 0,
    oschadCompensationPct: 0,
    businessTermMonths: 36,
    businessRatePct: 7,
    businessDownPaymentPct: 20,
    monthlyConsumptionKwh: 2000,
    tariffUah: 9.8,
    hourlyLoadW: 1500,
  });
  assert.equal(uahDiscountQuote.grossTotalUah, 70000);
  assert.equal(uahDiscountQuote.finalTotalUah, 60000);
  assert.equal(uahDiscountQuote.business579.eligible, true);
  assert.ok(uahDiscountQuote.business579.monthlyPaymentUah > 0);
});

test('buildManagerQuickPresetItems picks matching catalog items for scenarios and formats messenger quote', () => {
  const apt = buildManagerQuickPresetItems('apartment_backup', SAMPLE_CATALOG);
  assert.equal(apt.length, 1);
  assert.equal(apt[0].product.id, 'kit-apt-5k');

  const biz = buildManagerQuickPresetItems('business_3phase', SAMPLE_CATALOG);
  assert.equal(biz.length, 3);
  assert.equal(biz[0].product.id, 'inv-15k-3p');

  const result = calculateManagerQuote({
    items: biz,
    services: [],
    usdUahRate: 42,
    discountMode: 'pct',
    discountValue: 0,
    clientSegment: 'business',
    paymentMode: 'business_579',
    oschadTermMonths: 60,
    oschadDownPaymentUah: 0,
    oschadCompensationPct: 0,
    businessTermMonths: 36,
    businessRatePct: 7,
    businessDownPaymentPct: 20,
    monthlyConsumptionKwh: 2500,
    tariffUah: 9.8,
    hourlyLoadW: 2000,
  });

  const text = formatManagerQuoteForMessenger({
    locale: 'uk',
    clientName: 'ТОВ Південь',
    clientPhone: '+380501112233',
    quoteTitle: 'Офіс 15 кВт + 15.9 кВт·год',
    items: biz,
    services: [],
    result,
    paymentMode: 'business_579',
  });

  assert.match(text, /арт\. DY-15K-HP3/);
  assert.match(text, /ТОВ Південь/);
  assert.match(text, /5–7–9%/);
  assert.match(text, /PVGIS/);
});
