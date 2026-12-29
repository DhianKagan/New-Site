import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  calculateBatteryLifecycle,
  calculateBatterySizing,
  calculateProductPayback,
  calculateSolarConstructor,
  calculateSolarPayback,
  calculateUnifiedBrandOptions,
  calculateUnifiedSystemEstimate,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  getDefaultConsumptionForProduct,
  LIFEPO4_BENCHMARK_USD_PER_KWH,
  LIFEPO4_USABLE_FACTOR,
  matchConstructorEquipment,
  ODESA_ANNUAL_YIELD_PER_KW,
} from '../src/lib/calculators.ts';
import {
  calculateEngineerLoadBudget,
  ENGINEER_SCENARIO_PRESETS,
  INVERTER_IDLE_WH_PER_HOUR,
} from '../src/lib/engineerLoads.ts';
import {
  checkInverterBatteryCompatibility,
  normalizeEquipmentBrand,
} from '../src/lib/productSpecs.ts';
import { getCatalogReplacementOptions } from '../src/lib/system3dSimulation.ts';
import type { Product } from '../src/types.ts';

function loadCatalogProducts(): Product[] {
  const raw = JSON.parse(fs.readFileSync(new URL('../server/seed/catalog.json', import.meta.url), 'utf8'));
  return raw.map((item: Record<string, unknown>) => ({
    id: String(item.id),
    title: String(item.title),
    sku: String(item.sku ?? item.id),
    cat: String(item.cat) as Product['cat'],
    rawCats: Array.isArray(item.rawCats) ? item.rawCats.map(String) : [],
    brand: String(item.brand ?? ''),
    isKit: Boolean(item.isKit || item.cat === 'kits'),
    price: Number(item.price ?? 0),
    oldPrice: Number(item.oldPrice ?? 0),
    inStock: item.inStock !== false,
    statusLabel: String(item.statusLabel ?? ''),
    img: String(item.img ?? ''),
    specs: Array.isArray(item.specs) ? (item.specs as [string, string][]) : [],
    description: String(item.description ?? ''),
    sourceUrl: String(item.sourceUrl ?? ''),
  }));
}

const CATALOG = loadCatalogProducts();

test('payback calculator matches real 6 kW solar kit for 600 kWh/mo home hybrid and gives realistic 6-8 yr payback', () => {
  const res = calculateSolarPayback({
    monthlyKwh: 600,
    tariffType: 'home',
    systemMode: 'hybrid',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
    products: CATALOG,
  });

  assert.equal(res.recommendedKw, 6);
  assert.equal(res.estimatedAnnualGenKwh, 6 * ODESA_ANNUAL_YIELD_PER_KW);
  assert.equal(res.usedCatalogKitPrice, true);
  assert.ok(res.primaryKit && res.primaryKit.price >= 4500);
  assert.ok(res.paybackMonths && res.paybackMonths >= 66 && res.paybackMonths <= 102);
  assert.ok(res.paybackYears && res.paybackYears >= 5.5 && res.paybackYears <= 8.5);
});

test('payback calculator for 5000 kWh/mo business on-grid uses turnkey commercial CAPEX (not bare inverter price)', () => {
  const res = calculateSolarPayback({
    monthlyKwh: 5000,
    tariffType: 'business',
    systemMode: 'ongrid',
    tariffUah: DEFAULT_BUSINESS_TARIFF_UAH,
    usdUahRate: 42,
    products: CATALOG,
  });

  assert.equal(res.recommendedKw, 50);
  assert.equal(res.usedCatalogKitPrice, false);
  assert.equal(res.indicativeCapexUah, Math.round(50 * 510 * 42));
  assert.ok(res.paybackMonths && res.paybackMonths >= 21 && res.paybackMonths <= 34);
  assert.ok(res.paybackYears && res.paybackYears >= 1.8 && res.paybackYears <= 2.8);
});

test('constructor calculator honors pump surge, conserves 24h energy curve totals, and caps savings by consumption', () => {
  const loads = [
    { id: 'fridge', watts: 140, surgeMult: 3.0, qty: 1, hoursPerDay: 8, critical: true },
    { id: 'it_lights', watts: 220, surgeMult: 1.1, qty: 1, hoursPerDay: 8, critical: true },
    { id: 'pump', watts: 1100, surgeMult: 2.8, qty: 1, hoursPerDay: 1.5, critical: false },
  ];

  const smallPv = calculateSolarConstructor({
    loads,
    simultaneity: 0.65,
    autonomyHours: 8,
    phases: 1,
    solarKw: 5,
    season: 'spring_autumn',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    preset: 'apartment',
  });

  const oversizedPv = calculateSolarConstructor({
    loads,
    simultaneity: 0.65,
    autonomyHours: 8,
    phases: 1,
    solarKw: 60,
    season: 'spring_autumn',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    preset: 'apartment',
  });

  // Peak surge must reflect full incremental pump starting power (~1.98 kW above steady state)
  assert.ok(smallPv.peakSurgeKw >= smallPv.workingKw + 1.9);

  // 24h curve bars must sum cleanly to daily totals
  const pvSum = smallPv.hourlySim.reduce((s, h) => s + h.pvKw, 0);
  const loadSum = smallPv.hourlySim.reduce((s, h) => s + h.loadKw, 0);
  assert.ok(Math.abs(pvSum - smallPv.dailySolarGenKwh) < 0.3);
  assert.ok(Math.abs(loadSum - smallPv.dailyConsumptionKwh) < 0.3);

  // Oversized 60 kW array on tiny ~4.5 kWh/day load must NOT exceed annual electricity bill savings
  const maxAnnualBillUah = (smallPv.dailyConsumptionKwh * 365 * DEFAULT_RESIDENTIAL_TARIFF_UAH) / 12;
  assert.ok(oversizedPv.monthlySavingsUah <= maxAnnualBillUah + 50);
});

test('constructor equipment matcher respects 1-phase vs 3-phase and real panel wattage', () => {
  const eq1 = matchConstructorEquipment({
    products: CATALOG,
    recommendedInverterKw: 6,
    recommendedBatteryKwh: 5,
    phases: 1,
    solarKw: 6,
  });

  assert.ok(eq1.inverter);
  assert.ok(/1\s*фаз|sg\d+lp1|x1-/i.test(`${eq1.inverter.title} ${eq1.inverter.specs.flat().join(' ')}`));
  assert.ok(eq1.battery && !/bms|pdu/i.test(eq1.battery.title));
  assert.ok(eq1.panel && eq1.panelWatts >= 435 && eq1.panelsCount === Math.ceil(6000 / eq1.panelWatts));

  const eq3 = matchConstructorEquipment({
    products: CATALOG,
    recommendedInverterKw: 15,
    recommendedBatteryKwh: 15,
    phases: 3,
    solarKw: 15,
  });
  assert.ok(eq3.inverter);
  assert.ok(/3\s*фаз|sg\d+[lh]p3|x3-|h3-/i.test(`${eq3.inverter.title} ${eq3.inverter.specs.flat().join(' ')}`));
});

test('battery lifecycle calculator caps calendar life realistically for both LiFePO4 and AGM', () => {
  const rareOutages = calculateBatteryLifecycle(50, 10);
  assert.equal(rareOutages.lfpYears, 15);
  assert.equal(rareOutages.agmYears, 4.5);
  assert.equal(rareOutages.agmReplacements10y, 3);
  assert.ok(rareOutages.lfpCostPerKwhCents < rareOutages.agmCostPerKwhCents);

  const dailySolar = calculateBatteryLifecycle(350, 10);
  assert.equal(dailySolar.lfpYears, 15);
  assert.equal(dailySolar.agmYears, 1.3);
  assert.ok(dailySolar.agmTotal10yUsd > dailySolar.lfpTotal10yUsd * 4);
});

test('per-product payback calculator uses exact kit price for full solar kits and adds panels for backup kits', () => {
  const fullSolarKit = CATALOG.find(
    (p) => p.cat === 'kits' && p.price > 0 && /панел|bifacial|trina/i.test(`${p.title} ${p.description}`),
  );
  const backupOnlyKit = CATALOG.find(
    (p) => p.cat === 'kits' && p.price > 0 && !/панел|bifacial|trina/i.test(`${p.title} ${p.description}`),
  );

  assert.ok(fullSolarKit, 'Expected at least one full solar kit in catalog');
  assert.ok(backupOnlyKit, 'Expected at least one backup kit without panels in catalog');

  const fullRes = calculateProductPayback({
    product: fullSolarKit,
    monthlyKwh: 800,
    tariffType: 'home',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
  });
  assert.equal(fullRes.hasSolarPanels, true);
  assert.equal(fullRes.capexBasis, 'kit_price');
  assert.equal(fullRes.capexUsd, fullSolarKit.price);
  assert.ok(fullRes.paybackMonths && fullRes.paybackMonths > 24 && fullRes.paybackMonths < 180);
  assert.ok(fullRes.paybackYears && fullRes.paybackYears > 2 && fullRes.paybackYears < 15);
  assert.ok(fullRes.seasonalBreakdown.winter.monthlyGenKwh < fullRes.seasonalBreakdown.springAutumn.monthlyGenKwh);
  assert.ok(fullRes.seasonalBreakdown.springAutumn.monthlyGenKwh < fullRes.seasonalBreakdown.summer.monthlyGenKwh);
  const seasonGenTotal =
    fullRes.seasonalBreakdown.summer.monthlyGenKwh * 3 +
    fullRes.seasonalBreakdown.springAutumn.monthlyGenKwh * 6 +
    fullRes.seasonalBreakdown.winter.monthlyGenKwh * 3;
  assert.ok(Math.abs(seasonGenTotal - fullRes.estimatedAnnualGenKwh) <= 15);

  const backupWithPanelsRes = calculateProductPayback({
    product: backupOnlyKit,
    monthlyKwh: 600,
    tariffType: 'home',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
  });
  assert.equal(backupWithPanelsRes.hasSolarPanels, true);
  assert.equal(backupWithPanelsRes.capexBasis, 'kit_plus_panels');
  assert.ok(backupWithPanelsRes.solarFieldAddonUsd > 0);
  assert.equal(backupWithPanelsRes.capexUsd, backupOnlyKit.price + backupWithPanelsRes.solarFieldAddonUsd);

  const backupOnlyNoPanelsRes = calculateProductPayback({
    product: backupOnlyKit,
    monthlyKwh: 600,
    tariffType: 'home',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
    includeSolarPanels: false,
  });
  assert.equal(backupOnlyNoPanelsRes.hasSolarPanels, false);
  assert.equal(backupOnlyNoPanelsRes.capexBasis, 'kit_backup_only');
  assert.equal(backupOnlyNoPanelsRes.capexUsd, backupOnlyKit.price);
  assert.equal(backupOnlyNoPanelsRes.estimatedAnnualGenKwh, 0);
  assert.equal(backupOnlyNoPanelsRes.annualSavingsUah, 0);
  assert.equal(backupOnlyNoPanelsRes.monthlySavingsUah, 0);
  assert.equal(backupOnlyNoPanelsRes.paybackMonths, null);
  assert.equal(backupOnlyNoPanelsRes.seasonalBreakdown.summer.monthlyGenKwh, 0);

  const standaloneBattery = CATALOG.find((p) => p.cat === 'batteries' && p.price > 0);
  if (standaloneBattery) {
    const batteryNoPanels = calculateProductPayback({
      product: standaloneBattery,
      monthlyKwh: 500,
      tariffType: 'home',
      tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
      usdUahRate: 42,
      includeSolarPanels: false,
    });
    assert.equal(batteryNoPanels.hasSolarPanels, false);
    assert.equal(batteryNoPanels.capexBasis, 'battery_backup_only');
    assert.equal(batteryNoPanels.annualSavingsUah, 0);
    assert.equal(batteryNoPanels.paybackMonths, null);
  }
});

test('per-product payback calculator adapts defaults and recalculates for inverters when consumption or tariff changes', () => {
  const bigInverter = CATALOG.find(
    (p) => p.cat === 'inverters' && /30\s*кВт|50\s*кВт/i.test(p.title),
  );
  assert.ok(bigInverter, 'Expected a >25 kW commercial inverter in catalog');

  const defaults = getDefaultConsumptionForProduct(bigInverter);
  assert.equal(defaults.tariffType, 'business');
  assert.ok(defaults.monthlyKwh >= 5000);

  const lowConsumption = calculateProductPayback({
    product: bigInverter,
    monthlyKwh: 1000,
    tariffType: 'home',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
  });
  const businessConsumption = calculateProductPayback({
    product: bigInverter,
    monthlyKwh: 5000,
    tariffType: 'business',
    tariffUah: DEFAULT_BUSINESS_TARIFF_UAH,
    usdUahRate: 42,
  });

  assert.equal(businessConsumption.capexBasis, 'turnkey_station');
  assert.ok(businessConsumption.annualSavingsUah > lowConsumption.annualSavingsUah);
  assert.ok(
    businessConsumption.paybackMonths &&
      lowConsumption.paybackMonths &&
      businessConsumption.paybackMonths < lowConsumption.paybackMonths,
  );
  assert.ok(
    businessConsumption.paybackYears &&
      lowConsumption.paybackYears &&
      businessConsumption.paybackYears < lowConsumption.paybackYears,
  );

  const industrialInverter = CATALOG.find(
    (p) => p.cat === 'inverters' && /100k|100\s*кВт|110\s*кВт/i.test(p.title),
  );
  if (industrialInverter) {
    const indDefaults = getDefaultConsumptionForProduct(industrialInverter);
    assert.equal(indDefaults.tariffType, 'business');
    assert.equal(indDefaults.monthlyKwh, 10000);
  }
});

test('battery sizing calculator computes LiFePO4 capacity with 90% DoD & 94% efficiency and matches catalog batteries', () => {
  const shortBackup = calculateBatterySizing({
    dailyKwh: 8,
    backupHours: 8,
    usdUahRate: 42,
    products: CATALOG,
  });
  // 8 * (8/24) = 2.7 kWh usable -> 2.7 / 0.846 ≈ 3.19 kWh raw -> min 5 kWh tier
  assert.equal(shortBackup.recommendedCapacityKwh, 5);
  assert.equal(shortBackup.usableCapacityKwh, Math.round(5 * LIFEPO4_USABLE_FACTOR * 10) / 10);
  assert.equal(shortBackup.recommendedModules, 1);
  assert.ok(shortBackup.primaryBattery && !/bms|pdu|блок/i.test(shortBackup.primaryBattery.title));
  assert.equal(shortBackup.usedCatalogPricing, true);
  assert.equal(shortBackup.estimatedCostUsd, shortBackup.primaryBattery.price);
  assert.equal(shortBackup.estimatedCostUah, Math.round(shortBackup.estimatedCostUsd * 42));

  const fullDayBackup = calculateBatterySizing({
    dailyKwh: 20,
    backupHours: 24,
    usdUahRate: 42,
    products: CATALOG,
  });
  // 20 kWh usable / 0.846 ≈ 23.64 kWh raw -> 25 kWh tier
  assert.equal(fullDayBackup.usableEnergyNeededKwh, 20);
  assert.equal(fullDayBackup.recommendedCapacityKwh, 25);
  assert.ok(fullDayBackup.actualBankKwh >= 23);
  assert.ok(fullDayBackup.estimatedCostUsd > shortBackup.estimatedCostUsd);
  assert.ok(fullDayBackup.matchedOptions.length >= 2);

  const criticalOnly = calculateBatterySizing({
    dailyKwh: 20,
    backupHours: 24,
    criticalLoadSharePct: 65,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.ok(criticalOnly.recommendedCapacityKwh < fullDayBackup.recommendedCapacityKwh);
  assert.ok(criticalOnly.estimatedCostUsd <= fullDayBackup.estimatedCostUsd);
});

test('battery sizing calculator falls back to $185/kWh benchmark when catalog is empty', () => {
  const fallback = calculateBatterySizing({
    dailyKwh: 12,
    backupHours: 12,
    usdUahRate: 42,
    products: [],
  });
  // 12 * (12/24) = 6 kWh usable -> 6 / 0.846 ≈ 7.09 kWh raw -> 7.5 kWh tier
  assert.equal(fallback.recommendedCapacityKwh, 7.5);
  assert.equal(fallback.usedCatalogPricing, false);
  assert.equal(fallback.primaryBattery, null);
  assert.equal(fallback.estimatedCostUsd, Math.round(7.5 * LIFEPO4_BENCHMARK_USD_PER_KWH));
  assert.equal(fallback.estimatedCostUah, Math.round(fallback.estimatedCostUsd * 42));
});

test('SolarSavingsCalculator component and ShopView quick-link integration work cleanly', () => {
  const calcSource = fs.readFileSync(
    new URL('../src/components/SolarSavingsCalculator.tsx', import.meta.url),
    'utf8',
  );
  assert.match(calcSource, /export function SolarSavingsCalculator/);
  assert.match(calcSource, /calculateSolarPayback/);
  assert.match(calcSource, /id="solar-savings-kwh-input"/);
  assert.match(calcSource, /paybackYears/);
  assert.match(calcSource, /paybackMonths/);
  assert.match(calcSource, /monthlySavingsUah/);

  const shopSource = fs.readFileSync(
    new URL('../src/components/ShopView.tsx', import.meta.url),
    'utf8',
  );
  assert.match(shopSource, /import \{ SolarSavingsCalculator \} from '\.\/SolarSavingsCalculator\.tsx'/);
  assert.match(shopSource, /href="#solar-savings-calculator"/);
  assert.match(shopSource, /id="solar-savings-calculator-dialog"/);
  assert.match(shopSource, /<SolarSavingsCalculator/);
  assert.match(calcSource, /SliderNumberField/);
  assert.doesNotMatch(calcSource, /CONSUMPTION_PRESETS/);
});

test('HomeView uses single-tab unified 3-block calculator with expandable modal, SliderNumberField, and strictly UAH pricing', () => {
  const homeSource = fs.readFileSync(new URL('../src/components/HomeView.tsx', import.meta.url), 'utf8');
  const creditTermsSource = fs.readFileSync(new URL('../src/components/CreditTermsView.tsx', import.meta.url), 'utf8');

  // Single unified calculator with 3 toggleable equipment blocks (no multi-tab switcher)
  assert.doesNotMatch(homeSource, /id="calc-tab-solar"/);
  assert.doesNotMatch(homeSource, /id="calc-tab-battery"/);
  assert.match(homeSource, /'calc-block-inverter'/);
  assert.match(homeSource, /'calc-block-battery'/);
  assert.match(homeSource, /'calc-block-panels'/);
  assert.match(homeSource, /'calc-total-uah'/);
  assert.match(homeSource, /id="unified-calculator-modal"/);
  assert.match(homeSource, /id="open-calculator-modal-btn"/);
  assert.match(homeSource, /SliderNumberField/);
  assert.match(homeSource, /calculateUnifiedSystemEstimate/);
  assert.match(homeSource, /Що має працювати при відключенні\?/);
  assert.doesNotMatch(homeSource, /Економія \/ місяць/);
  assert.doesNotMatch(homeSource, /Окупність \(орієнт\.\)/);
  assert.doesNotMatch(homeSource, /Тариф на електроенергію/);
  assert.match(creditTermsSource, /SliderNumberField/);
  assert.doesNotMatch(creditTermsSource, /AMOUNT_PRESETS_UAH/);

  // Zero FX rate strings or USD leaks in HomeView
  assert.doesNotMatch(homeSource, /Курс НБУ/);
  assert.doesNotMatch(homeSource, /Комерційний курс/);
  assert.doesNotMatch(homeSource, /Резервний курс/);
  assert.doesNotMatch(homeSource, /₴\/\s*\$(?!\{)/);
  assert.doesNotMatch(homeSource, /1\s*USD\s*=/i);
});

test('calculateUnifiedSystemEstimate computes UAH totals and equipment matching for any 3-block combination', () => {
  // 1. All 3 blocks enabled (Inverter + Battery + Panels)
  const fullSystem = calculateUnifiedSystemEstimate({
    includeInverter: true,
    includeBattery: true,
    includePanels: true,
    tariffType: 'home',
    monthlyKwh: 650,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    criticalSharePct: 100,
    usdUahRate: 42,
    products: CATALOG,
  });

  assert.equal(fullSystem.includeInverter, true);
  assert.equal(fullSystem.includeBattery, true);
  assert.equal(fullSystem.includePanels, true);
  assert.ok(fullSystem.inverterCostUah > 0);
  assert.ok(fullSystem.batteryCostUah > 0);
  assert.ok(fullSystem.panelsCostUah > 0);
  assert.equal(
    fullSystem.totalCostUah,
    fullSystem.inverterCostUah + fullSystem.batteryCostUah + fullSystem.panelsCostUah,
  );
  assert.ok(fullSystem.recommendedInverterKw > 0);
  assert.ok(fullSystem.recommendedBatteryKwh > 0);
  assert.ok(fullSystem.recommendedPanelsKw > 0);
  assert.ok(fullSystem.estimatedAnnualGenKwh > 0);
  assert.ok(fullSystem.monthlySavingsUah > 0);
  assert.ok(fullSystem.paybackMonths !== null && fullSystem.paybackMonths > 0);
  assert.ok(fullSystem.matchedProducts.length > 0);

  // 2. Inverter + Battery only (backup mode, no solar generation)
  const backupOnly = calculateUnifiedSystemEstimate({
    includeInverter: true,
    includeBattery: true,
    includePanels: false,
    tariffType: 'home',
    monthlyKwh: 650,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    criticalSharePct: 65,
    usdUahRate: 42,
    products: CATALOG,
  });

  assert.equal(backupOnly.includeInverter, true);
  assert.equal(backupOnly.includeBattery, true);
  assert.equal(backupOnly.includePanels, false);
  assert.equal(backupOnly.panelsCostUah, 0);
  assert.equal(backupOnly.recommendedPanelsKw, 0);
  assert.equal(backupOnly.estimatedAnnualGenKwh, 0);
  assert.equal(backupOnly.monthlySavingsUah, 0);
  assert.equal(backupOnly.paybackMonths, null);
  assert.ok(backupOnly.totalCostUah < fullSystem.totalCostUah);
  assert.ok(backupOnly.recommendedBatteryKwh > 0);

  // 3. Single modules: Inverter only, Battery only, Panels only
  const invOnly = calculateUnifiedSystemEstimate({
    includeInverter: true,
    includeBattery: false,
    includePanels: false,
    tariffType: 'home',
    monthlyKwh: 650,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.ok(invOnly.inverterCostUah > 0);
  assert.equal(invOnly.batteryCostUah, 0);
  assert.equal(invOnly.panelsCostUah, 0);
  assert.equal(invOnly.recommendedBatteryKwh, 0);
  assert.equal(invOnly.recommendedPanelsKw, 0);

  const batOnly = calculateUnifiedSystemEstimate({
    includeInverter: false,
    includeBattery: true,
    includePanels: false,
    tariffType: 'home',
    monthlyKwh: 650,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 10,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.equal(batOnly.inverterCostUah, 0);
  assert.ok(batOnly.batteryCostUah > 0);
  assert.equal(batOnly.panelsCostUah, 0);
  assert.equal(batOnly.recommendedInverterKw, 0);
  assert.ok(batOnly.recommendedBatteryKwh > 0);

  const panelsOnly = calculateUnifiedSystemEstimate({
    includeInverter: false,
    includeBattery: false,
    includePanels: true,
    tariffType: 'business',
    monthlyKwh: 1500,
    tariffUah: DEFAULT_BUSINESS_TARIFF_UAH,
    outageHours: 8,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.equal(panelsOnly.inverterCostUah, 0);
  assert.equal(panelsOnly.batteryCostUah, 0);
  assert.ok(panelsOnly.panelsCostUah > 0);
  assert.ok(panelsOnly.recommendedPanelsKw > 0);
  assert.ok(panelsOnly.estimatedAnnualGenKwh > 0);
  assert.ok(panelsOnly.monthlySavingsUah > 0);

  // 4. Guard against all three disabled: preserves at least 1 active block
  const allOffFallback = calculateUnifiedSystemEstimate({
    includeInverter: false,
    includeBattery: false,
    includePanels: false,
    tariffType: 'home',
    monthlyKwh: 500,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    usdUahRate: null,
    products: CATALOG,
  });
  assert.ok(allOffFallback.includeInverter);
  assert.ok(allOffFallback.totalCostUah > 0);
});

test('engineer load calculator sums continuous + short-cycle loads, adds inverter idle loss, and applies 5.5 kW 1Ф/3Ф rule', () => {
  const light1Phase = calculateEngineerLoadBudget({
    phases: 1,
    autonomyHours: 8,
    continuousSelections: [
      { id: 'wifi_router', qty: 1, hours: 8 },
      { id: 'led_flat', qty: 1, hours: 6 },
      { id: 'fridge_inverter', qty: 1, hours: 8 },
      { id: 'gas_boiler', qty: 1, hours: 8 },
    ],
    shortCycleSelections: [
      { id: 'kettle', cycles: 2 },
      { id: 'microwave', cycles: 2 },
    ],
    concurrentHeavyCount: 1,
    usdUahRate: 42,
    products: CATALOG,
  });

  // Exact energy check: (10*8 + 50*6 + 38*8 + 78*8) = 1308 Wh continuous + (125*2 + 60*2) = 370 Wh short + 45*8 = 360 Wh idle
  assert.equal(light1Phase.continuousWh, 1308);
  assert.equal(light1Phase.shortCycleWh, 370);
  assert.equal(light1Phase.inverterIdleWh, INVERTER_IDLE_WH_PER_HOUR[1] * 8);
  assert.equal(light1Phase.totalEnergyNeededWh, 2038);
  assert.equal(light1Phase.recommendedPhases, 1);
  assert.equal(light1Phase.recommendedInverterKw, 6);
  assert.equal(light1Phase.recommendedBatteryTier.nominalKwh, 5.12);

  // Running two 1800-2000W short-cycle appliances + house comfort continuous loads forces 3-phase / 10 kW with phase warning
  const presetComfort = ENGINEER_SCENARIO_PRESETS.house_comfort;
  const heavyComfort = calculateEngineerLoadBudget({
    phases: 3,
    autonomyHours: 12,
    continuousSelections: Object.entries(presetComfort.continuous).map(([id, v]) => ({ id, ...v })),
    shortCycleSelections: Object.entries(presetComfort.shortCycles).map(([id, cycles]) => ({ id, cycles })),
    concurrentHeavyCount: 2,
    usdUahRate: 42,
    products: CATALOG,
  });

  assert.equal(heavyComfort.recommendedPhases, 3);
  assert.ok(heavyComfort.recommendedInverterKw >= 10);
  assert.equal(heavyComfort.phaseBalanceWarning, true);
  assert.equal(heavyComfort.inverterIdleWh, INVERTER_IDLE_WH_PER_HOUR[3] * 12);
  assert.ok(heavyComfort.recommendedBatteryTier.nominalKwh >= 16.0);
  assert.ok(heavyComfort.matchedInverter);
  assert.ok(heavyComfort.matchedBattery);
});

test('hidden products (isVisible: false) are excluded from every calculator and 3D replacement picker', () => {
  const hiddenInverter: Product = {
    id: 'hidden-inv-6k',
    title: 'Hidden Hybrid Inverter 6kW 1F',
    sku: 'HID-INV-6',
    cat: 'inverters',
    rawCats: ['Інвертори'],
    brand: 'HiddenBrand',
    isKit: false,
    isVisible: false,
    price: 100,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '',
    specs: [['Потужність', '6 кВт'], ['Фазність', '1']],
    description: '',
    sourceUrl: '',
  };
  const hiddenBattery: Product = {
    id: 'hidden-bat-5k',
    title: 'Hidden LiFePO4 5.12kWh 48V',
    sku: 'HID-BAT-5',
    cat: 'batteries',
    rawCats: ['Акумулятори'],
    brand: 'HiddenBrand',
    isKit: false,
    isVisible: false,
    price: 100,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '',
    specs: [['Ємність', '5.12 кВт·год']],
    description: '',
    sourceUrl: '',
  };
  const hiddenPanel: Product = {
    id: 'hidden-pv-585',
    title: 'Hidden Solar Panel 585W Bifacial',
    sku: 'HID-PV-585',
    cat: 'panels',
    rawCats: ['Сонячні панелі'],
    brand: 'HiddenBrand',
    isKit: false,
    isVisible: false,
    price: 10,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '',
    specs: [['Потужність', '585 Вт']],
    description: '',
    sourceUrl: '',
  };
  const hiddenKit: Product = {
    id: 'hidden-kit-6k',
    title: 'Hidden Solar Kit 6kW + 10kWh',
    sku: 'HID-KIT-6',
    cat: 'kits',
    rawCats: ['Готові рішення'],
    brand: 'HiddenBrand',
    isKit: true,
    isVisible: false,
    price: 200,
    oldPrice: 0,
    inStock: true,
    statusLabel: 'В наявності',
    img: '',
    specs: [['Потужність', '6 кВт'], ['Ємність', '10 кВт·год']],
    description: '',
    sourceUrl: '',
  };

  const mixed = [hiddenInverter, hiddenBattery, hiddenPanel, hiddenKit, ...CATALOG];
  const hiddenIds = new Set([hiddenInverter.id, hiddenBattery.id, hiddenPanel.id, hiddenKit.id]);

  const unified = calculateUnifiedSystemEstimate({
    includeInverter: true,
    includeBattery: true,
    includePanels: true,
    tariffType: 'home',
    monthlyKwh: 500,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    criticalSharePct: 60,
    usdUahRate: 42,
    products: mixed,
  });
  for (const p of [unified.matchedInverter, unified.matchedBattery, unified.matchedPanel, unified.matchedKit, ...unified.matchedProducts]) {
    if (p) assert.ok(!hiddenIds.has(p.id), `unified leaked hidden product ${p.id}`);
  }

  const batteryRes = calculateBatterySizing({
    dailyKwh: 12,
    backupHours: 8,
    criticalLoadSharePct: 100,
    usdUahRate: 42,
    products: mixed,
  });
  for (const opt of batteryRes.matchedOptions) {
    assert.ok(!hiddenIds.has(opt.product.id), `batterySizing leaked hidden product ${opt.product.id}`);
  }

  const payback = calculateSolarPayback({
    monthlyKwh: 500,
    tariffType: 'home',
    systemMode: 'hybrid',
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    usdUahRate: 42,
    products: mixed,
  });
  for (const p of payback.matchedProducts) {
    assert.ok(!hiddenIds.has(p.id), `solarPayback leaked hidden product ${p.id}`);
  }

  const ctor = matchConstructorEquipment({
    products: mixed,
    recommendedInverterKw: 6,
    recommendedBatteryKwh: 10,
    phases: 1,
    solarKw: 6,
  });
  for (const p of [ctor.inverter, ctor.battery, ctor.panel]) {
    if (p) assert.ok(!hiddenIds.has(p.id), `matchConstructorEquipment leaked hidden product ${p.id}`);
  }

  const eng = calculateEngineerLoadBudget({
    phases: 1,
    autonomyHours: 8,
    continuousSelections: [{ id: 'fridge_inverter', qty: 1, hours: 8 }],
    shortCycleSelections: [{ id: 'kettle', cycles: 2 }],
    concurrentHeavyCount: 1,
    usdUahRate: 42,
    products: mixed,
  });
  for (const p of [eng.matchedInverter, eng.matchedBattery, eng.matchedKit]) {
    if (p) assert.ok(!hiddenIds.has(p.id), `engineerLoadBudget leaked hidden product ${p.id}`);
  }

  const replacements = getCatalogReplacementOptions(
    mixed,
    {
      facilityMode: 'home',
      includeInverter: true,
      includeBattery: true,
      includePanels: true,
      phases: 1,
      recommendedInverterKw: 6,
      recommendedBatteryKwh: 10,
      batteryModules: 2,
      recommendedPanelsKw: 6,
      panelsCount: 10,
      panelWatts: 585,
      outageHours: 8,
      monthlyKwh: 500,
      tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
      totalCostUah: unified.totalCostUah,
      matchedInverter: unified.matchedInverter,
      matchedBattery: unified.matchedBattery,
      matchedPanel: unified.matchedPanel,
      matchedKit: unified.matchedKit,
    },
    42,
  );
  for (const list of [replacements.inverters, replacements.batteries, replacements.panels]) {
    for (const item of list) {
      assert.ok(!hiddenIds.has(item.product.id), `3D replacement options leaked hidden product ${item.product.id}`);
    }
  }
});

test('calculators show live matched equipment and honest approximate/credit disclaimers', () => {
  const homeSource = fs.readFileSync(new URL('../src/components/HomeView.tsx', import.meta.url), 'utf8');
  const batterySource = fs.readFileSync(new URL('../src/components/BatterySizingCalculator.tsx', import.meta.url), 'utf8');
  const solarSource = fs.readFileSync(new URL('../src/components/SolarSavingsCalculator.tsx', import.meta.url), 'utf8');

  assert.match(homeSource, /calc-live-equipment/);
  assert.match(homeSource, /calc-matched-equipment/);
  assert.match(homeSource, /Орієнтовний розрахунок — лише основне обладнання/);
  assert.match(homeSource, /виїзду спеціаліста/);
  assert.match(homeSource, /480 000 ₴/);

  assert.match(batterySource, /battery-calc-matched-equipment/);
  assert.match(batterySource, /Орієнтовний розрахунок — лише основне обладнання/);
  assert.match(batterySource, /виїзду на об’єкт/);
  assert.match(batterySource, /480 000 ₴/);

  assert.match(solarSource, /Орієнтовний розрахунок — лише основне обладнання/);
  assert.match(solarSource, /виїзду спеціаліста/);
  assert.match(solarSource, /480 000 ₴/);
});

test('all calculators enforce same-brand, same-voltage-class (24V/48V/HV) and reject on-grid/slave mismatches', async () => {
  const {
    extractPhaseCount,
    extractVoltageSystem,
    getEquipmentVoltageClass,
    isSlaveOnlyBattery,
  } = await import('../src/lib/productSpecs.ts');
  const { buildManagerQuickPresetItems } = await import('../src/lib/managerCalculator.ts');

  // Verify problematic real catalog SKUs resolve accurately
  const bySku = (sku: string) => CATALOG.find((p) => String(p.sku) === sku);
  const p10043 = bySku('10043');
  const p10049 = bySku('10049');
  const p10038 = bySku('10038');
  const p10034 = bySku('10034');
  const p10057 = bySku('10057');
  const p5040 = bySku('5040');
  const p5041 = bySku('5041');
  const p8918 = bySku('8918');

  if (p10043) {
    // Stale sg01hp3 slug must NOT override LP3 / 48V in title & specs
    assert.equal(extractVoltageSystem(p10043), 'LV');
    assert.equal(getEquipmentVoltageClass(p10043), '48V');
  }
  if (p10049) assert.equal(getEquipmentVoltageClass(p10049), 'HV');
  if (p10057) assert.equal(getEquipmentVoltageClass(p10057), 'HV');
  if (p10038) {
    assert.equal(extractPhaseCount(p10038), 1);
    assert.equal(getEquipmentVoltageClass(p10038), 'HV');
  }
  if (p10034) assert.equal(getEquipmentVoltageClass(p10034), '48V');
  if (p5040 && p5041) {
    assert.equal(getEquipmentVoltageClass(p5040), '24V');
    assert.equal(getEquipmentVoltageClass(p5041), '24V');
    assert.equal(checkInverterBatteryCompatibility(p5040, p5041).compatible, true);
  }
  if (p10043 && p5041) {
    assert.equal(checkInverterBatteryCompatibility(p10043, p5041).reason, 'brand_mismatch');
  }
  if (p10049 && bySku('50022')) {
    assert.equal(checkInverterBatteryCompatibility(p10049, bySku('50022')!).reason, 'voltage_mismatch');
  }
  if (p10038 && p8918) {
    assert.equal(checkInverterBatteryCompatibility(p10038, p8918).reason, 'slave_battery');
  }

  // Unified system calculator matrix
  for (const tariffType of ['home', 'business'] as const) {
    for (const monthlyKwh of [250, 600, 1500, 5000, 10000]) {
      for (const outageHours of [4, 8, 12]) {
        const res = calculateUnifiedSystemEstimate({
          includeInverter: true,
          includeBattery: true,
          includePanels: true,
          tariffType,
          monthlyKwh,
          tariffUah: tariffType === 'business' ? DEFAULT_BUSINESS_TARIFF_UAH : DEFAULT_RESIDENTIAL_TARIFF_UAH,
          outageHours,
          usdUahRate: 42,
          products: CATALOG,
        });
        assert.ok(res.matchedInverter && res.matchedBattery);
        const compat = checkInverterBatteryCompatibility(res.matchedInverter, res.matchedBattery);
        assert.equal(compat.compatible, true, `Unified ${tariffType}/${monthlyKwh}/${outageHours}: ${compat.reason}`);
        if (res.matchedKit) {
          assert.equal(
            normalizeEquipmentBrand(res.matchedKit.brand),
            normalizeEquipmentBrand(res.matchedInverter.brand),
          );
        }
      }
    }
  }

  // Constructor equipment matcher matrix
  for (const phases of [1, 3] as const) {
    for (const kw of [5, 6, 8, 10, 15, 20, 30, 50, 80]) {
      const res = matchConstructorEquipment({
        products: CATALOG,
        recommendedInverterKw: kw,
        recommendedBatteryKwh: kw >= 20 ? 30 : 10,
        phases,
        solarKw: kw,
      });
      assert.ok(res.inverter && res.battery);
      const compat = checkInverterBatteryCompatibility(res.inverter, res.battery);
      assert.equal(compat.compatible, true, `Constructor ${phases}F/${kw}kW: ${compat.reason}`);
    }
  }

  // Engineer load presets
  for (const [id, preset] of Object.entries(ENGINEER_SCENARIO_PRESETS)) {
    const res = calculateEngineerLoadBudget({
      phases: preset.phases,
      autonomyHours: preset.autonomyHours,
      continuousSelections: Object.entries(preset.continuous).map(([k, v]) => ({ id: k, ...v })),
      shortCycleSelections: Object.entries(preset.shortCycles).map(([k, c]) => ({ id: k, cycles: c })),
      usdUahRate: 42,
      products: CATALOG,
    });
    assert.ok(res.matchedInverter && res.matchedBattery);
    const compat = checkInverterBatteryCompatibility(res.matchedInverter, res.matchedBattery);
    assert.equal(compat.compatible, true, `Engineer ${id}: ${compat.reason}`);
    if (res.matchedKit) {
      assert.equal(
        normalizeEquipmentBrand(res.matchedKit.brand),
        normalizeEquipmentBrand(res.matchedInverter.brand),
      );
    }
  }

  // Manager presets
  for (const presetId of ['apartment_backup', 'house_hybrid_solar', 'business_3phase'] as const) {
    const lines = buildManagerQuickPresetItems(presetId, CATALOG);
    const inv = lines.find((l) => l.product.cat === 'inverters')?.product;
    const bat = lines.find((l) => l.product.cat === 'batteries')?.product;
    if (inv && bat) {
      const compat = checkInverterBatteryCompatibility(inv, bat);
      assert.equal(compat.compatible, true, `Manager preset ${presetId}: ${compat.reason}`);
    }
  }

  // Battery sizing never returns slave-only pack
  const sizing = calculateBatterySizing({ dailyKwh: 20, backupHours: 12, usdUahRate: 42, products: CATALOG });
  for (const opt of sizing.matchedOptions) {
    assert.equal(isSlaveOnlyBattery(opt.product), false);
  }
});

test('calculateUnifiedBrandOptions returns strictly compatible brand options for hybrid mode and switches equipment per brand', () => {
  const baseInput = {
    includeInverter: true,
    includeBattery: true,
    includePanels: true,
    tariffType: 'home' as const,
    monthlyKwh: 600,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    criticalSharePct: 100,
    usdUahRate: 42,
    products: CATALOG,
  };

  const options = calculateUnifiedBrandOptions(baseInput);
  assert.ok(options.length >= 2, `Expected multiple compatible hybrid brands, got ${options.length}`);

  const brandKeys = options.map((o) => o.brandKey);
  assert.equal(new Set(brandKeys).size, brandKeys.length, 'Brand options must be unique');
  assert.equal(options[0].isRecommended, true, 'Recommended brand must be listed first');
  assert.equal(options.filter((o) => o.isRecommended).length, 1, 'Exactly one brand must be marked recommended');

  // Verify every hybrid option keeps inverter, battery, and kit strictly compatible and same-brand
  for (const opt of options) {
    const inv = opt.estimate.matchedInverter;
    const bat = opt.estimate.matchedBattery;
    assert.ok(inv && bat, `Option ${opt.brandKey} must have both inverter and battery`);
    assert.equal(normalizeEquipmentBrand(inv.brand), opt.brandKey);
    const compat = checkInverterBatteryCompatibility(inv, bat);
    assert.equal(compat.compatible, true, `Brand option ${opt.brandKey} failed compatibility: ${compat.reason}`);
    if (opt.estimate.matchedKit) {
      assert.equal(normalizeEquipmentBrand(opt.estimate.matchedKit.brand), opt.brandKey);
    }
    assert.equal(opt.totalCostUah, opt.estimate.totalCostUah);

    // Passing preferredBrand explicitly yields the exact same configuration
    const direct = calculateUnifiedSystemEstimate({ ...baseInput, preferredBrand: opt.brandKey });
    assert.equal(direct.matchedInverter?.id, inv.id);
    assert.equal(direct.matchedBattery?.id, bat.id);
    assert.equal(direct.totalCostUah, opt.totalCostUah);
  }

  // Brands without a compatible same-brand battery must NOT appear in hybrid mode
  assert.equal(brandKeys.includes('huawei'), false, 'Huawei should not appear without compatible same-brand battery');
  assert.equal(brandKeys.includes('solis'), false, 'Solis should not appear without compatible same-brand battery');
  assert.equal(brandKeys.includes('livoltek'), false, 'Livoltek should not appear without compatible same-brand battery');

  // Default baseline matches the recommended option
  const baseline = calculateUnifiedSystemEstimate(baseInput);
  assert.equal(options[0].totalCostUah, baseline.totalCostUah);
  assert.equal(options[0].estimate.matchedInverter?.id, baseline.matchedInverter?.id);
});

test('calculateUnifiedBrandOptions expands inverter brands when battery is disabled and groups by battery brand in battery-only mode', () => {
  const inverterOnly = calculateUnifiedBrandOptions({
    includeInverter: true,
    includeBattery: false,
    includePanels: false,
    tariffType: 'business',
    monthlyKwh: 3000,
    tariffUah: DEFAULT_BUSINESS_TARIFF_UAH,
    outageHours: 8,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.ok(inverterOnly.length >= 3, 'Inverter-only mode should expose additional inverter brands');
  const invBrands = inverterOnly.map((o) => o.brandKey);
  assert.ok(
    invBrands.includes('huawei') || invBrands.includes('solis') || invBrands.includes('livoltek'),
    `Expected inverter-only brands without batteries to appear, got: ${invBrands.join(', ')}`,
  );
  for (const opt of inverterOnly) {
    assert.equal(opt.estimate.matchedBattery, null);
    assert.ok(opt.estimate.matchedInverter);
    assert.equal(normalizeEquipmentBrand(opt.estimate.matchedInverter.brand), opt.brandKey);
  }

  const batteryOnly = calculateUnifiedBrandOptions({
    includeInverter: false,
    includeBattery: true,
    includePanels: false,
    tariffType: 'home',
    monthlyKwh: 500,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    outageHours: 8,
    usdUahRate: 42,
    products: CATALOG,
  });
  assert.ok(batteryOnly.length >= 3, 'Battery-only mode should expose multiple battery brands');
  for (const opt of batteryOnly) {
    assert.equal(opt.estimate.matchedInverter, null);
    assert.ok(opt.estimate.matchedBattery);
    assert.equal(normalizeEquipmentBrand(opt.estimate.matchedBattery.brand), opt.brandKey);
  }
});


