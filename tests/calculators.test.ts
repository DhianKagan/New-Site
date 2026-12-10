import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  calculateBatteryLifecycle,
  calculateBatterySizing,
  calculateProductPayback,
  calculateSolarConstructor,
  calculateSolarPayback,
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
  assert.match(shopSource, /<SolarSavingsCalculator/);
});

test('HomeView merges Solar Payback and Battery Sizing calculators into a single unified switcher block', () => {
  const homeSource = fs.readFileSync(new URL('../src/components/HomeView.tsx', import.meta.url), 'utf8');
  const batteryCalcSource = fs.readFileSync(
    new URL('../src/components/BatterySizingCalculator.tsx', import.meta.url),
    'utf8',
  );

  // Unified accessible tablist switcher in HomeView
  assert.match(homeSource, /type HomeCalculatorMode = 'solar' \| 'battery'/);
  assert.match(homeSource, /role="tablist"/);
  assert.match(homeSource, /id="calc-tab-solar"/);
  assert.match(homeSource, /id="calc-tab-battery"/);
  assert.match(homeSource, /id="calc-panel-solar"/);
  assert.match(homeSource, /id="calc-panel-battery"/);
  assert.match(homeSource, /calculatorMode === 'solar'/);

  // BatterySizingCalculator is rendered embedded inside the switcher (not stacked below a divider)
  assert.match(homeSource, /<BatterySizingCalculator[\s\S]*embedded/);
  assert.doesNotMatch(homeSource, /mt-12 pt-10 border-t border-sky-200\/55[\s\S]*<BatterySizingCalculator/);

  // BatterySizingCalculator supports embedded & controlled criticalSharePct props
  assert.match(batteryCalcSource, /embedded\?: boolean/);
  assert.match(batteryCalcSource, /\{!embedded && \(/);
  assert.match(batteryCalcSource, /criticalSharePct\?: 65 \| 100/);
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
