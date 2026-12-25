import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  extractBatteryAh,
  extractBatteryCapacityKwh,
  extractBatteryVoltageV,
  extractPhaseCount,
  extractSolarPanelPowerW,
  extractVoltageSystem,
  getProductKeySpecBadges,
  getSecondaryProductSpecs,
} from '../src/lib/productSpecs.ts';
import {
  computeBatteryCapacityBounds,
  computePanelPowerBounds,
  matchesBatteryCapacityBounds,
  matchesPanelPowerBounds,
} from '../src/lib/shopSearch.ts';
import { parseBatteryKwh, parseInverterPhases, parsePanelWatts } from '../src/lib/calculators.ts';
import type { Product } from '../src/types.ts';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'test-item',
    sku: '100',
    title: 'Test Product',
    cat: 'batteries',
    rawCats: [],
    brand: 'Test',
    isKit: false,
    price: 1000,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'в наявності',
    isVisible: true,
    img: '',
    specs: [],
    description: '',
    sourceUrl: '',
    ...overrides,
  };
}

test('extracts full key specs from slug/title for sparse battery Must LP16-24200 and builds badges', () => {
  const mustBattery = makeProduct({
    id: 'akkumulyator-lifepo4-must-lp16-24200-25-6v-200ah',
    sku: '5041',
    title: 'Акумуляторна батарея LiFePO4 Must LP16-24200',
    cat: 'batteries',
    brand: 'Must',
    price: 984,
    specs: [['Технологія', 'LiFePO4']],
    description: 'Must LP16-24200 - це високотехнологічний літій-залізо-фосфатний акумулятор.',
  });

  assert.equal(extractBatteryVoltageV(mustBattery), 25.6);
  assert.equal(extractBatteryAh(mustBattery), 200);
  assert.equal(extractBatteryCapacityKwh(mustBattery), 5.12);
  assert.equal(parseBatteryKwh(mustBattery), 5.12);
  assert.equal(extractVoltageSystem(mustBattery), 'LV');

  const badges = getProductKeySpecBadges(mustBattery, false);
  assert.ok(badges.some((b) => b.id === 'capacity_kwh' && b.value.includes('5.12')));
  assert.ok(badges.some((b) => b.id === 'voltage' && b.value.includes('25.6')));
  assert.ok(badges.some((b) => b.id === 'capacity_ah' && b.value.includes('200')));
  assert.ok(badges.some((b) => b.id === 'tech' && b.value === 'LiFePO4'));

  // Avoid duplicating already-highlighted "Технологія" spec in secondary table
  const secondary = getSecondaryProductSpecs(mustBattery, badges, false);
  assert.equal(secondary.length, 0);
});

test('handles kit battery multipliers, sparse panel wattage, inverter phases, and excludes BMS modules', () => {
  const kit2x = makeProduct({
    id: 'kit-solax-10kw-2x-5-3',
    title: 'Готове рішення SolaX Premium 10 кВт + 2х АКБ 5.3 кВт·год',
    cat: 'kits',
    isKit: true,
    specs: [
      ['Потужність', '10 кВт'],
      ['Ємність АКБ', '5.3 кВт·год'],
    ],
  });
  assert.equal(extractBatteryCapacityKwh(kit2x), 10.6);
  assert.equal(parseBatteryKwh(kit2x), 10.6);

  const sparsePanel = makeProduct({
    id: 'trina-615',
    title: 'Сонячна панель Trina Solar Vertex N 615 Wp (NEG19RC.20) Bifacial',
    cat: 'panels',
    specs: [['Тип модуля', 'Bifacial N-Type']],
  });
  assert.equal(extractSolarPanelPowerW(sparsePanel), 615);
  assert.equal(parsePanelWatts(sparsePanel), 615);

  const solax1ph = makeProduct({
    id: 'solax-x1-hyb-5-0-lv',
    title: 'Гібридний інвертор SolaX Power X1-HYB-5.0-LV (5 кВт, Low Voltage)',
    cat: 'inverters',
    specs: [['Потужність', '5 кВт']],
  });
  assert.equal(extractPhaseCount(solax1ph), 1);
  assert.equal(parseInverterPhases(solax1ph), 1);
  assert.equal(extractVoltageSystem(solax1ph), 'LV');

  const bms = makeProduct({
    id: 'deye-bos-g-pdu-2',
    title: 'BMS Модуль Deye BOS-G-PDU-2 (для BOS-G-Pro 5,1)',
    cat: 'batteries',
    specs: [['Тип системи', 'Високовольтна (HV)']],
  });
  assert.equal(extractBatteryCapacityKwh(bms), null);
});

test('panel power and battery capacity filter bounds ignore hidden products and match accurately', () => {
  const catalog: Product[] = [
    makeProduct({ id: 'p460', title: 'Panel 460 Вт', cat: 'panels', specs: [['Потужність', '460 Вт']] }),
    makeProduct({ id: 'p625', title: 'Panel 625 W', cat: 'panels', specs: [['Потужність', '625 Вт']] }),
    makeProduct({ id: 'p700-hidden', title: 'Panel 700 Вт', cat: 'panels', isVisible: false, specs: [['Потужність', '700 Вт']] }),
    makeProduct({ id: 'b5', title: 'Battery 5.1 кВт·год', cat: 'batteries', specs: [['Ємність АКБ', '5.1 кВт·год']] }),
    makeProduct({ id: 'b16', title: 'Battery 16 кВт·год', cat: 'batteries', specs: [['Ємність АКБ', '16 кВт·год']] }),
    makeProduct({ id: 'b30-hidden', title: 'Battery 30 кВт·год', cat: 'batteries', isVisible: false, specs: [['Ємність АКБ', '30 кВт·год']] }),
  ];

  assert.deepEqual(computePanelPowerBounds(catalog), { min: 460, max: 625 });
  assert.equal(matchesPanelPowerBounds(catalog[0], 500, 650), false);
  assert.equal(matchesPanelPowerBounds(catalog[1], 500, 650), true);
  assert.equal(matchesPanelPowerBounds(catalog[3], 500, 650), false);

  assert.deepEqual(computeBatteryCapacityBounds(catalog), { min: 5, max: 16 });
  assert.equal(matchesBatteryCapacityBounds(catalog[3], 10, 20), false);
  assert.equal(matchesBatteryCapacityBounds(catalog[4], 10, 20), true);
  assert.equal(matchesBatteryCapacityBounds(catalog[0], 10, 20), false);
});

test('ProductModal places high-contrast description below photo with key-spec badges and ShopView adds new range filters', () => {
  const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ProductModal.tsx'), 'utf8');
  const shopSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ShopView.tsx'), 'utf8');

  assert.match(modalSrc, /getProductKeySpecBadges/);
  assert.match(modalSrc, /SPEC_BADGE_TONES/);
  assert.match(modalSrc, /Опис товару/);
  assert.match(modalSrc, /line-clamp-6/);
  assert.match(modalSrc, /max-w-4xl/);

  assert.match(shopSrc, /shop-panel-power-min/);
  assert.match(shopSrc, /shop-panel-power-max-slider/);
  assert.match(shopSrc, /shop-battery-kwh-min/);
  assert.match(shopSrc, /shop-battery-kwh-max-slider/);
  assert.match(shopSrc, /matchesPanelPowerBounds/);
  assert.match(shopSrc, /matchesBatteryCapacityBounds/);
});

test('QuickViewModal and ProductCard surface key-spec badges and QuickViewModal places description in dedicated card', () => {
  const quickViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/QuickViewModal.tsx'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ProductCard.tsx'), 'utf8');
  const badgesSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ProductSpecBadges.tsx'), 'utf8');

  assert.match(quickViewSrc, /getProductKeySpecBadges/);
  assert.match(quickViewSrc, /ProductKeySpecGrid/);
  assert.match(quickViewSrc, /ProductDescriptionCard/);
  assert.match(quickViewSrc, /getSecondaryProductSpecs/);

  assert.match(cardSrc, /getProductKeySpecBadges/);
  assert.match(cardSrc, /ProductCardOverlayBadges/);

  assert.match(badgesSrc, /top-2\.5 left-2\.5/);
  assert.match(badgesSrc, /bottom-2\.5 left-2\.5 right-2\.5/);
  assert.match(badgesSrc, /pointer-events-none/);

  const kitProduct = makeProduct({
    id: 'kit-deye-8',
    cat: 'kits',
    isKit: true,
    title: 'Готове рішення Deye 8 кВт / 16 кВт·год',
    specs: [
      ['Потужність', '8 кВт'],
      ['Ємність АКБ', '16 кВт·год'],
      ['Технологія', 'LiFePO4'],
    ],
  });
  const kitBadges = getProductKeySpecBadges(kitProduct, true);
  assert.equal(kitBadges.some((b) => b.id === 'kit_power' && b.value === '8 кВт'), true);
  assert.equal(kitBadges.some((b) => b.id === 'kit_battery' && b.value === '16 кВт·ч'), true);
  assert.equal(kitBadges.some((b) => b.id === 'kit_tech' && b.value === 'LiFePO4'), true);
});

