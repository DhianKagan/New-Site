import type { Product } from '../types.ts';
import appliancesData from '../data/appliances.json' with { type: 'json' };
import {
  checkInverterBatteryCompatibility,
  extractBatteryCapacityKwh,
  extractInverterKind,
  extractPhaseCount,
  extractProductInverterPowerKw,
  extractSolarPanelPowerW,
  extractVoltageSystem,
  hasCompatibleBattery,
  isBatteryAccessory,
  isSlaveOnlyBattery,
  isStackableBduBattery,
  normalizeEquipmentBrand,
} from './productSpecs.ts';

/**
 * PVGIS-5 (SARAH) benchmark for Odesa & Odesa Oblast (46.48 N, 30.73 E):
 * optimal 32-36 deg south tilt, ~14% system losses -> 1,200-1,260 kWh/kWp/year.
 */
export const ODESA_ANNUAL_YIELD_PER_KW = 1230;

export const ODESA_SEASONAL_YIELD_PER_KW = {
  summer: 5.1,
  spring_autumn: 3.7,
  winter: 1.5,
} as const;

// Seasonal weighting normalized to ODESA_ANNUAL_YIELD_PER_KW (3 summer, 6 spring/autumn, 3 winter months)
const SEASON_WEIGHT_SUM =
  ODESA_SEASONAL_YIELD_PER_KW.summer * 3 +
  ODESA_SEASONAL_YIELD_PER_KW.spring_autumn * 6 +
  ODESA_SEASONAL_YIELD_PER_KW.winter * 3;

export const ODESA_SEASON_ANNUAL_SHARE = {
  summer: (ODESA_SEASONAL_YIELD_PER_KW.summer * 3) / SEASON_WEIGHT_SUM,
  springAutumn: (ODESA_SEASONAL_YIELD_PER_KW.spring_autumn * 6) / SEASON_WEIGHT_SUM,
  winter: (ODESA_SEASONAL_YIELD_PER_KW.winter * 3) / SEASON_WEIGHT_SUM,
} as const;

export const DEFAULT_RESIDENTIAL_TARIFF_UAH = 4.32;
export const DEFAULT_BUSINESS_TARIFF_UAH = 9.6;

export const PAYBACK_POWER_TIERS = [5, 6, 8, 10, 12, 15, 20, 30, 50, 80, 110] as const;

export type PaybackTariffType = 'home' | 'business';
export type PaybackSystemMode = 'hybrid' | 'ongrid';
export type ConstructorSeasonMode = keyof typeof ODESA_SEASONAL_YIELD_PER_KW;
export type ConstructorPresetId = 'apartment' | 'house' | 'business' | 'factory';

export interface PaybackCalculatorInput {
  monthlyKwh: number;
  tariffType: PaybackTariffType;
  systemMode: PaybackSystemMode;
  tariffUah: number;
  usdUahRate: number | null;
  products: Product[];
}

export interface SeasonalSolarEstimate {
  monthlyGenKwh: number;
  monthlySavingsUah: number;
  coveragePct: number;
}

export interface SeasonalSolarBreakdown {
  summer: SeasonalSolarEstimate;
  springAutumn: SeasonalSolarEstimate;
  winter: SeasonalSolarEstimate;
}

export interface PaybackCalculatorResult {
  safeMonthlyKwh: number;
  safeTariffUah: number;
  annualConsumptionKwh: number;
  recommendedKw: number;
  estimatedAnnualGenKwh: number;
  directConsumedKwh: number;
  effectiveOffsetKwh: number;
  annualSavingsUah: number;
  monthlySavingsUah: number;
  coveragePct: number;
  directSelfPct: number;
  seasonalBreakdown: SeasonalSolarBreakdown;
  matchedProducts: Product[];
  primaryKit: Product | null;
  usedCatalogKitPrice: boolean;
  capexPerKwUsd: number;
  indicativeCapexUah: number | null;
  paybackYears: number | null;
  paybackMonths: number | null;
}

export function extractProductPowerKw(p: Product): number | null {
  return extractProductInverterPowerKw(p);
}

export function isFullSolarKit(p: Product): boolean {
  if (!(p.isKit || p.cat === 'kits')) return false;
  const text = `${p.id} ${p.title} ${p.description}`.toLowerCase();
  const hasPanels = text.includes('trina') || text.includes('bifacial') || text.includes('панел') || /\+\s*\d+x/.test(text);
  const isSolarBrandOrName = text.includes('сес') || text.includes('соняч');
  return hasPanels && isSolarBrandOrName;
}

export function isOnGridInverter(p: Product): boolean {
  return extractInverterKind(p) === 'ongrid';
}

export function isHybridInverter(p: Product): boolean {
  return extractInverterKind(p) === 'hybrid';
}

export function getTurnkeyCapexPerKwUsd(recommendedKw: number, systemMode: PaybackSystemMode): number {
  if (systemMode === 'ongrid') {
    if (recommendedKw <= 10) return 620;
    if (recommendedKw <= 29) return 560;
    if (recommendedKw <= 79) return 510;
    return 460;
  }
  if (recommendedKw <= 15) return 860;
  if (recommendedKw <= 49) return 780;
  return 720;
}

export function computeEffectiveAnnualSolarOffset(params: {
  annualConsumptionKwh: number;
  annualGenKwh: number;
  hasBattery: boolean;
  isBusiness: boolean;
}): {
  directSelfRatio: number;
  directConsumedKwh: number;
  effectiveOffsetKwh: number;
} {
  const { annualConsumptionKwh, annualGenKwh, hasBattery, isBusiness } = params;
  const directSelfRatio = isBusiness
    ? hasBattery
      ? 0.88
      : 0.72
    : hasBattery
      ? 0.78
      : 0.38;

  // Net Billing virtual balance value vs full retail tariff (midday RDV vs retail + DTEK distribution)
  const netBillingValueRatio = isBusiness ? 0.50 : 0.62;

  const baseLoad = Math.min(annualConsumptionKwh, annualGenKwh);
  const directConsumedKwh = baseLoad * directSelfRatio;
  const exportedSurplusKwh = Math.max(0, annualGenKwh - directConsumedKwh);
  const remainingBillKwh = Math.max(0, annualConsumptionKwh - directConsumedKwh);
  const creditedEquivalentKwh = Math.min(remainingBillKwh, exportedSurplusKwh * netBillingValueRatio);

  return {
    directSelfRatio,
    directConsumedKwh,
    effectiveOffsetKwh: Math.round(directConsumedKwh + creditedEquivalentKwh),
  };
}

export function computeSeasonalSolarBreakdown(params: {
  monthlyConsumptionKwh: number;
  annualGenKwh: number;
  tariffUah: number;
  hasBattery: boolean;
  isBusiness: boolean;
}): SeasonalSolarBreakdown {
  const calcSeason = (monthsCount: number, share: number): SeasonalSolarEstimate => {
    if (params.annualGenKwh <= 0) {
      return { monthlyGenKwh: 0, monthlySavingsUah: 0, coveragePct: 0 };
    }
    const monthlyGenKwh = Math.round((params.annualGenKwh * share) / monthsCount);
    const { effectiveOffsetKwh } = computeEffectiveAnnualSolarOffset({
      annualConsumptionKwh: params.monthlyConsumptionKwh,
      annualGenKwh: monthlyGenKwh,
      hasBattery: params.hasBattery,
      isBusiness: params.isBusiness,
    });
    const monthlySavingsUah = Math.round(effectiveOffsetKwh * params.tariffUah);
    const coveragePct = Math.min(
      100,
      Math.round((effectiveOffsetKwh / Math.max(params.monthlyConsumptionKwh, 1)) * 100),
    );
    return { monthlyGenKwh, monthlySavingsUah, coveragePct };
  };

  return {
    summer: calcSeason(3, ODESA_SEASON_ANNUAL_SHARE.summer),
    springAutumn: calcSeason(6, ODESA_SEASON_ANNUAL_SHARE.springAutumn),
    winter: calcSeason(3, ODESA_SEASON_ANNUAL_SHARE.winter),
  };
}

export function calculateSolarPayback(input: PaybackCalculatorInput): PaybackCalculatorResult {
  const safeMonthlyKwh = Number.isFinite(input.monthlyKwh)
    ? Math.max(50, Math.min(50000, input.monthlyKwh))
    : 600;
  const safeTariffUah = Number.isFinite(input.tariffUah)
    ? Math.max(1, Math.min(30, input.tariffUah))
    : DEFAULT_RESIDENTIAL_TARIFF_UAH;

  const annualConsumptionKwh = safeMonthlyKwh * 12;
  const rawRequiredKw = annualConsumptionKwh / ODESA_ANNUAL_YIELD_PER_KW;
  const recommendedKw = PAYBACK_POWER_TIERS.reduce(
    (best, tier) => (Math.abs(tier - rawRequiredKw) < Math.abs(best - rawRequiredKw) ? tier : best),
    PAYBACK_POWER_TIERS[0],
  );

  const estimatedAnnualGenKwh = Math.round(recommendedKw * ODESA_ANNUAL_YIELD_PER_KW);
  const isBusiness = input.tariffType === 'business';
  const hasBattery = input.systemMode === 'hybrid';

  const { directSelfRatio, directConsumedKwh, effectiveOffsetKwh } = computeEffectiveAnnualSolarOffset({
    annualConsumptionKwh,
    annualGenKwh: estimatedAnnualGenKwh,
    hasBattery,
    isBusiness,
  });

  const annualSavingsUah = Math.round(effectiveOffsetKwh * safeTariffUah);
  const monthlySavingsUah = Math.round(annualSavingsUah / 12);
  const coveragePct = Math.min(
    100,
    Math.round((effectiveOffsetKwh / Math.max(annualConsumptionKwh, 1)) * 100),
  );
  const seasonalBreakdown = computeSeasonalSolarBreakdown({
    monthlyConsumptionKwh: safeMonthlyKwh,
    annualGenKwh: estimatedAnnualGenKwh,
    tariffUah: safeTariffUah,
    hasBattery,
    isBusiness,
  });

  const matchedProducts = input.products
    .filter(
      (p) =>
        isProductVisible(p) &&
        p.price > 0 &&
        (isFullSolarKit(p) ||
          (hasBattery && (p.isKit || p.cat === 'kits') && recommendedKw >= 12) ||
          (recommendedKw >= 15 && p.cat === 'inverters')),
    )
    .sort((a, b) => {
      const aFullKit = isFullSolarKit(a) ? 1 : 0;
      const bFullKit = isFullSolarKit(b) ? 1 : 0;

      if (recommendedKw <= 15 && hasBattery) {
        if (aFullKit !== bFullKit) return bFullKit - aFullKit;
      } else {
        const aTargetMode =
          input.systemMode === 'ongrid'
            ? isOnGridInverter(a)
              ? 1
              : 0
            : aFullKit || isHybridInverter(a)
              ? 1
              : 0;
        const bTargetMode =
          input.systemMode === 'ongrid'
            ? isOnGridInverter(b)
              ? 1
              : 0
            : bFullKit || isHybridInverter(b)
              ? 1
              : 0;
        if (aTargetMode !== bTargetMode) return bTargetMode - aTargetMode;
      }

      const aKw = extractProductPowerKw(a) ?? recommendedKw * 2;
      const bKw = extractProductPowerKw(b) ?? recommendedKw * 2;
      const diff = Math.abs(aKw - recommendedKw) - Math.abs(bKw - recommendedKw);
      if (diff !== 0) return diff;
      if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
      return a.price - b.price;
    })
    .slice(0, 3);

  const primaryKit = matchedProducts[0] ?? null;
  const primaryKitKw = primaryKit ? extractProductPowerKw(primaryKit) : null;
  const usedCatalogKitPrice = Boolean(
    hasBattery &&
      primaryKit &&
      isFullSolarKit(primaryKit) &&
      primaryKit.price > 0 &&
      input.usdUahRate &&
      primaryKitKw &&
      primaryKitKw >= recommendedKw * 0.75 &&
      primaryKitKw <= recommendedKw * 1.35,
  );

  const capexPerKwUsd = getTurnkeyCapexPerKwUsd(recommendedKw, input.systemMode);
  const indicativeCapexUah = input.usdUahRate
    ? usedCatalogKitPrice && primaryKit
      ? Math.round(primaryKit.price * input.usdUahRate)
      : Math.round(recommendedKw * capexPerKwUsd * input.usdUahRate)
    : null;

  const paybackYears =
    indicativeCapexUah && annualSavingsUah > 0
      ? Number((indicativeCapexUah / annualSavingsUah).toFixed(1))
      : null;

  const paybackMonths =
    indicativeCapexUah && annualSavingsUah > 0
      ? Math.max(1, Math.round((indicativeCapexUah / annualSavingsUah) * 12))
      : null;

  return {
    safeMonthlyKwh,
    safeTariffUah,
    annualConsumptionKwh,
    recommendedKw,
    estimatedAnnualGenKwh,
    directConsumedKwh: Math.round(directConsumedKwh),
    effectiveOffsetKwh,
    annualSavingsUah,
    monthlySavingsUah,
    coveragePct,
    directSelfPct: Math.round(directSelfRatio * 100),
    seasonalBreakdown,
    matchedProducts,
    primaryKit,
    usedCatalogKitPrice,
    capexPerKwUsd,
    indicativeCapexUah,
    paybackYears,
    paybackMonths,
  };
}

export type ProductPaybackCapexBasis =
  | 'kit_price'
  | 'kit_plus_panels'
  | 'kit_backup_only'
  | 'turnkey_station'
  | 'panel_array'
  | 'battery_station'
  | 'battery_backup_only';

export interface ProductPaybackInput {
  product: Product;
  monthlyKwh: number;
  tariffType: PaybackTariffType;
  tariffUah: number;
  usdUahRate: number | null;
  includeSolarPanels?: boolean;
}

export interface ProductPaybackResult {
  safeMonthlyKwh: number;
  safeTariffUah: number;
  annualConsumptionKwh: number;
  systemKw: number;
  systemMode: PaybackSystemMode;
  hasSolarPanels: boolean;
  estimatedAnnualGenKwh: number;
  directConsumedKwh: number;
  effectiveOffsetKwh: number;
  annualSavingsUah: number;
  monthlySavingsUah: number;
  coveragePct: number;
  directSelfPct: number;
  seasonalBreakdown: SeasonalSolarBreakdown;
  capexUsd: number;
  solarFieldAddonUsd: number;
  capexBasis: ProductPaybackCapexBasis;
  indicativeCapexUah: number | null;
  paybackYears: number | null;
  paybackMonths: number | null;
}

export function getDefaultConsumptionForProduct(product: Product): {
  monthlyKwh: number;
  tariffType: PaybackTariffType;
  tariffUah: number;
} {
  const kw = extractProductPowerKw(product);
  if (kw !== null && kw >= 80) {
    return { monthlyKwh: 10000, tariffType: 'business', tariffUah: DEFAULT_BUSINESS_TARIFF_UAH };
  }
  if (kw !== null && kw > 25) {
    return { monthlyKwh: 5000, tariffType: 'business', tariffUah: DEFAULT_BUSINESS_TARIFF_UAH };
  }
  if (kw !== null && kw > 12) {
    return { monthlyKwh: 2000, tariffType: 'business', tariffUah: DEFAULT_BUSINESS_TARIFF_UAH };
  }
  if (kw !== null && kw > 6) {
    return { monthlyKwh: 900, tariffType: 'home', tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH };
  }
  return { monthlyKwh: 500, tariffType: 'home', tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH };
}

export function calculateProductPayback(input: ProductPaybackInput): ProductPaybackResult {
  const { product } = input;
  const safeMonthlyKwh = Number.isFinite(input.monthlyKwh)
    ? Math.max(50, Math.min(50000, input.monthlyKwh))
    : 600;
  const safeTariffUah = Number.isFinite(input.tariffUah)
    ? Math.max(1, Math.min(30, input.tariffUah))
    : DEFAULT_RESIDENTIAL_TARIFF_UAH;

  const annualConsumptionKwh = safeMonthlyKwh * 12;
  const extractedKw = extractProductPowerKw(product);

  let systemKw = extractedKw ?? 6;
  let systemMode: PaybackSystemMode = 'hybrid';
  let hasSolarPanels = true;
  let capexUsd = 0;
  let solarFieldAddonUsd = 0;
  let capexBasis: ProductPaybackCapexBasis = 'turnkey_station';
  const includeSolarPanels = input.includeSolarPanels !== false;

  if (isFullSolarKit(product)) {
    systemKw = extractedKw ?? 6;
    systemMode = 'hybrid';
    hasSolarPanels = true;
    capexUsd =
      product.price > 0
        ? product.price
        : Math.round(systemKw * getTurnkeyCapexPerKwUsd(systemKw, 'hybrid'));
    capexBasis = 'kit_price';
  } else if (product.isKit || product.cat === 'kits') {
    systemKw = extractedKw ?? 6;
    systemMode = 'hybrid';
    if (includeSolarPanels) {
      hasSolarPanels = true;
      solarFieldAddonUsd = Math.round(systemKw * 260);
      capexUsd =
        product.price > 0
          ? product.price + solarFieldAddonUsd
          : Math.round(systemKw * getTurnkeyCapexPerKwUsd(systemKw, 'hybrid'));
      capexBasis = 'kit_plus_panels';
    } else {
      hasSolarPanels = false;
      solarFieldAddonUsd = 0;
      capexUsd = product.price > 0 ? product.price : Math.round(systemKw * 430);
      capexBasis = 'kit_backup_only';
    }
  } else if (product.cat === 'inverters') {
    systemKw = extractedKw ?? 8;
    systemMode = isOnGridInverter(product) ? 'ongrid' : 'hybrid';
    hasSolarPanels = true;
    const turnkeyUsd = Math.round(systemKw * getTurnkeyCapexPerKwUsd(systemKw, systemMode));
    capexUsd = Math.max(turnkeyUsd, product.price > 0 ? product.price : 0);
    capexBasis = 'turnkey_station';
  } else if (product.cat === 'batteries') {
    const kwh = parseBatteryKwh(product);
    systemKw = kwh > 15 ? 15 : kwh > 7 ? 10 : 6;
    systemMode = 'hybrid';
    if (includeSolarPanels) {
      hasSolarPanels = true;
      capexUsd = Math.round(systemKw * getTurnkeyCapexPerKwUsd(systemKw, 'hybrid'));
      capexBasis = 'battery_station';
    } else {
      hasSolarPanels = false;
      capexUsd =
        product.price > 0 ? product.price : Math.round(kwh * LIFEPO4_BENCHMARK_USD_PER_KWH);
      capexBasis = 'battery_backup_only';
    }
  } else {
    const rawRequiredKw = annualConsumptionKwh / ODESA_ANNUAL_YIELD_PER_KW;
    systemKw = PAYBACK_POWER_TIERS.reduce(
      (best, tier) => (Math.abs(tier - rawRequiredKw) < Math.abs(best - rawRequiredKw) ? tier : best),
      PAYBACK_POWER_TIERS[0],
    );
    systemMode = 'hybrid';
    hasSolarPanels = true;
    capexUsd = Math.round(systemKw * getTurnkeyCapexPerKwUsd(systemKw, 'hybrid'));
    capexBasis = 'panel_array';
  }

  const isBusiness = input.tariffType === 'business';
  const hasBattery = systemMode === 'hybrid';
  const estimatedAnnualGenKwh = hasSolarPanels ? Math.round(systemKw * ODESA_ANNUAL_YIELD_PER_KW) : 0;

  const { directSelfRatio, directConsumedKwh, effectiveOffsetKwh } = hasSolarPanels
    ? computeEffectiveAnnualSolarOffset({
        annualConsumptionKwh,
        annualGenKwh: estimatedAnnualGenKwh,
        hasBattery,
        isBusiness,
      })
    : { directSelfRatio: 0, directConsumedKwh: 0, effectiveOffsetKwh: 0 };

  const annualSavingsUah = hasSolarPanels ? Math.round(effectiveOffsetKwh * safeTariffUah) : 0;
  const monthlySavingsUah = hasSolarPanels ? Math.round(annualSavingsUah / 12) : 0;
  const coveragePct = hasSolarPanels
    ? Math.min(100, Math.round((effectiveOffsetKwh / Math.max(annualConsumptionKwh, 1)) * 100))
    : 0;

  const seasonalBreakdown = computeSeasonalSolarBreakdown({
    monthlyConsumptionKwh: safeMonthlyKwh,
    annualGenKwh: estimatedAnnualGenKwh,
    tariffUah: safeTariffUah,
    hasBattery,
    isBusiness,
  });

  const indicativeCapexUah =
    input.usdUahRate && Number.isFinite(input.usdUahRate)
      ? Math.round(capexUsd * input.usdUahRate)
      : null;

  const paybackYears =
    hasSolarPanels && indicativeCapexUah && annualSavingsUah > 0
      ? Number((indicativeCapexUah / annualSavingsUah).toFixed(1))
      : null;

  const paybackMonths =
    hasSolarPanels && indicativeCapexUah && annualSavingsUah > 0
      ? Math.max(1, Math.round((indicativeCapexUah / annualSavingsUah) * 12))
      : null;

  return {
    safeMonthlyKwh,
    safeTariffUah,
    annualConsumptionKwh,
    systemKw,
    systemMode,
    hasSolarPanels,
    estimatedAnnualGenKwh,
    directConsumedKwh: Math.round(directConsumedKwh),
    effectiveOffsetKwh,
    annualSavingsUah,
    monthlySavingsUah,
    coveragePct,
    directSelfPct: Math.round(directSelfRatio * 100),
    seasonalBreakdown,
    capexUsd,
    solarFieldAddonUsd,
    capexBasis,
    indicativeCapexUah,
    paybackYears,
    paybackMonths,
  };
}

export interface ConstructorLoadItem {
  id: string;
  watts: number;
  surgeMult: number;
  qty: number;
  hoursPerDay: number;
  critical: boolean;
}

export interface ConstructorCalcInput {
  loads: ConstructorLoadItem[];
  simultaneity: number;
  autonomyHours: number;
  phases: 1 | 3;
  solarKw: number;
  season: ConstructorSeasonMode;
  tariffUah: number;
  preset: ConstructorPresetId;
  panelWatts?: number;
  panelAreaM2?: number;
}

export interface ConstructorCalcResult {
  activeCount: number;
  connectedKw: number;
  workingKw: number;
  peakSurgeKw: number;
  dailyConsumptionKwh: number;
  neededAutonomyKwh: number;
  recommendedBatteryKwh: number;
  recommendedInverterKw: number;
  dailySolarGenKwh: number;
  annualSolarGenKwh: number;
  panelsCount: number;
  roofAreaM2: number;
  monthlySavingsUah: number;
  coveragePct: number;
  hourlySim: Array<{ hour: number; pvKw: number; loadKw: number }>;
}

const RAW_SOLAR_CURVE = Array.from({ length: 24 }, (_, hour) =>
  hour >= 6 && hour <= 19 ? Math.sin(((hour - 6) / 13) * Math.PI) ** 1.4 : 0,
);
const SOLAR_CURVE_SUM = RAW_SOLAR_CURVE.reduce((s, v) => s + v, 0) || 1;

const RAW_LOAD_FACTORS = Array.from({ length: 24 }, (_, hour) => {
  if (hour >= 7 && hour <= 9) return 1.35;
  if (hour >= 18 && hour <= 22) return 1.55;
  if (hour >= 0 && hour <= 5) return 0.45;
  return 0.95;
});
const LOAD_FACTOR_SUM = RAW_LOAD_FACTORS.reduce((s, v) => s + v, 0) || 24;

export function parseInverterPhases(p: Product): 1 | 3 | null {
  return extractPhaseCount(p);
}

export function isHighVoltageBatteryOrInverter(p: Product): boolean {
  return extractVoltageSystem(p) === 'HV';
}

export function parsePanelWatts(p: Product): number {
  return extractSolarPanelPowerW(p) ?? 585;
}

export function estimatePanelAreaM2(watts: number): number {
  if (watts <= 475) return 2.05;
  if (watts <= 550) return 2.35;
  if (watts <= 605) return 2.6;
  return 2.72;
}

export function parseBatteryKwh(p: Product): number {
  return extractBatteryCapacityKwh(p) ?? 5.12;
}

export function isProductVisible(p: Pick<Product, 'isVisible'>): boolean {
  return p.isVisible !== false;
}

export function isBatteryModule(p: Product): boolean {
  if (!isProductVisible(p) || p.cat !== 'batteries' || p.price <= 0) return false;
  if (isBatteryAccessory(p) || isSlaveOnlyBattery(p)) return false;
  const kwh = extractBatteryCapacityKwh(p);
  return kwh !== null && kwh >= 2.4;
}

export function calculateSolarConstructor(input: ConstructorCalcInput): ConstructorCalcResult {
  const active = input.loads.filter((l) => l.qty > 0);
  const connectedWatts = active.reduce((sum, l) => sum + l.watts * l.qty, 0);
  const workingKw = Math.round(((connectedWatts * input.simultaneity) / 1000) * 10) / 10;

  // Incremental locked-rotor surge above steady-state draw of the largest inductive appliance
  const maxIncrementalSurgeW = active.reduce(
    (max, l) => Math.max(max, l.watts * Math.max(0, l.surgeMult - 1)),
    0,
  );
  const maxSinglePeakW = active.reduce((max, l) => Math.max(max, l.watts * l.surgeMult), 0);
  const peakSurgeKw =
    Math.round((Math.max(connectedWatts * input.simultaneity + maxIncrementalSurgeW, maxSinglePeakW) / 1000) * 10) / 10;

  const dailyConsumptionKwh =
    Math.round(active.reduce((sum, l) => sum + (l.watts * l.qty * l.hoursPerDay) / 1000, 0) * 10) / 10;

  const criticalDailyKwh = active
    .filter((l) => l.critical)
    .reduce((sum, l) => sum + (l.watts * l.qty * l.hoursPerDay) / 1000, 0);

  // Critical loads run across active ~16h waking window + inverter self-consumption from engineer spec (45W 1-ph / 80W 3-ph)
  const inverterIdleKw =
    (input.phases === 3
      ? appliancesData.rules.inverterIdleWhPerHour['3']
      : appliancesData.rules.inverterIdleWhPerHour['1']) / 1000;
  const blackoutHourlyKwh = Math.max(
    criticalDailyKwh / 16 + inverterIdleKw,
    (dailyConsumptionKwh / 24) * 0.75 + inverterIdleKw,
  );
  const neededAutonomyKwh = Math.round(blackoutHourlyKwh * input.autonomyHours * 10) / 10;
  // LiFePO4 90% DoD × 94% inverter discharge efficiency = 0.846
  const recommendedBatteryKwh = Math.max(5, Math.ceil((neededAutonomyKwh / 0.846) / 2.5) * 2.5);

  const standardInvSizes =
    input.phases === 1 ? [3, 5, 6, 8, 10, 12] : [6, 8, 10, 12, 15, 20, 30, 50, 80, 100];
  const targetInvKw = Math.max(workingKw * 1.2, peakSurgeKw / 1.8, input.solarKw * 0.75);
  const recommendedInverterKw =
    standardInvSizes.find((s) => s >= targetInvKw) ?? Math.ceil(targetInvKw / 10) * 10;

  const seasonYieldPerKw = ODESA_SEASONAL_YIELD_PER_KW[input.season];
  const dailySolarGenKwh = Math.round(input.solarKw * seasonYieldPerKw * 10) / 10;
  const annualSolarGenKwh = Math.round(input.solarKw * ODESA_ANNUAL_YIELD_PER_KW);

  const panelW = input.panelWatts && input.panelWatts >= 350 ? input.panelWatts : 585;
  const panelArea = input.panelAreaM2 && input.panelAreaM2 > 1 ? input.panelAreaM2 : estimatePanelAreaM2(panelW);
  const panelsCount = input.solarKw > 0 ? Math.ceil((input.solarKw * 1000) / panelW) : 0;
  const roofAreaM2 = Math.round(panelsCount * panelArea);

  const isBusiness = input.preset === 'business' || input.preset === 'factory' || input.tariffUah >= 7;
  const { effectiveOffsetKwh } = computeEffectiveAnnualSolarOffset({
    annualConsumptionKwh: dailyConsumptionKwh * 365,
    annualGenKwh: annualSolarGenKwh,
    hasBattery: true,
    isBusiness,
  });

  const safeTariff = Number.isFinite(input.tariffUah) ? Math.max(1, Math.min(30, input.tariffUah)) : DEFAULT_RESIDENTIAL_TARIFF_UAH;
  const monthlySavingsUah = input.solarKw > 0 ? Math.round((effectiveOffsetKwh / 12) * safeTariff) : 0;

  // Daily seasonal solar coverage for the selected season (with battery buffer)
  const directSeasonalDaily = Math.min(dailyConsumptionKwh, dailySolarGenKwh * 0.94);
  const batteryBufferedDaily = Math.min(
    Math.max(0, dailyConsumptionKwh - directSeasonalDaily),
    Math.min(recommendedBatteryKwh * 0.85, Math.max(0, dailySolarGenKwh - directSeasonalDaily)),
  );
  const coveragePct =
    dailyConsumptionKwh > 0
      ? Math.min(100, Math.round(((directSeasonalDaily + batteryBufferedDaily) / dailyConsumptionKwh) * 100))
      : 0;

  const hourlySim = Array.from({ length: 24 }, (_, hour) => {
    const pvKw = input.solarKw > 0 ? (dailySolarGenKwh * RAW_SOLAR_CURVE[hour]) / SOLAR_CURVE_SUM : 0;
    const loadKw = (dailyConsumptionKwh * RAW_LOAD_FACTORS[hour]) / LOAD_FACTOR_SUM;
    return {
      hour,
      pvKw: Math.round(pvKw * 100) / 100,
      loadKw: Math.round(loadKw * 100) / 100,
    };
  });

  return {
    activeCount: active.length,
    connectedKw: Math.round((connectedWatts / 1000) * 10) / 10,
    workingKw,
    peakSurgeKw,
    dailyConsumptionKwh,
    neededAutonomyKwh,
    recommendedBatteryKwh,
    recommendedInverterKw,
    dailySolarGenKwh,
    annualSolarGenKwh,
    panelsCount,
    roofAreaM2,
    monthlySavingsUah,
    coveragePct,
    hourlySim,
  };
}

export function matchConstructorEquipment(params: {
  products: Product[];
  recommendedInverterKw: number;
  recommendedBatteryKwh: number;
  phases: 1 | 3;
  solarKw: number;
}): {
  inverter: Product | null;
  battery: Product | null;
  batteryUnits: number;
  panel: Product | null;
  panelWatts: number;
  panelAreaM2: number;
  panelsCount: number;
  roofAreaM2: number;
  estimatedEquipmentUsd: number;
} {
  const { products, recommendedInverterKw, recommendedBatteryKwh, phases, solarKw } = params;
  const visibleProducts = products.filter(isProductVisible);

  const batteryPool = visibleProducts.filter(isBatteryModule);

  const inverters = visibleProducts
    .filter((p) => p.cat === 'inverters' && p.price > 0)
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 0,
      phaseMatch: parseInverterPhases(p),
      hybrid: isHybridInverter(p),
      hasCompatBat: hasCompatibleBattery(p, batteryPool),
    }))
    .filter((x) => x.kw >= Math.max(3, recommendedInverterKw * 0.8))
    .sort((a, b) => {
      if (a.hybrid !== b.hybrid) return a.hybrid ? -1 : 1;
      if (a.hasCompatBat !== b.hasCompatBat) return a.hasCompatBat ? -1 : 1;
      const aPhaseOk = a.phaseMatch === phases ? 2 : a.phaseMatch === null ? 1 : 0;
      const bPhaseOk = b.phaseMatch === phases ? 2 : b.phaseMatch === null ? 1 : 0;
      if (aPhaseOk !== bPhaseOk) return bPhaseOk - aPhaseOk;
      const diff = Math.abs(a.kw - recommendedInverterKw) - Math.abs(b.kw - recommendedInverterKw);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const pickedInverter = inverters[0]?.p ?? null;

  const targetSingleModuleKwh = recommendedBatteryKwh >= 12 ? Math.min(16, recommendedBatteryKwh) : 5.12;
  const compatibleBatteries = pickedInverter
    ? batteryPool.filter((b) => checkInverterBatteryCompatibility(pickedInverter, b).compatible)
    : batteryPool;

  const batteries = compatibleBatteries
    .map((p) => ({
      p,
      kwh: parseBatteryKwh(p),
      stackOnly: isStackableBduBattery(p),
    }))
    .sort((a, b) => {
      if (a.stackOnly !== b.stackOnly) return a.stackOnly ? 1 : -1;
      const diff = Math.abs(a.kwh - targetSingleModuleKwh) - Math.abs(b.kwh - targetSingleModuleKwh);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const pickedBattery = batteries[0]?.p ?? null;
  const batteryUnits = pickedBattery
    ? Math.max(1, Math.min(16, Math.round(recommendedBatteryKwh / Math.max(3.5, parseBatteryKwh(pickedBattery)))))
    : 1;

  const panels = visibleProducts
    .filter((p) => p.cat === 'panels' && p.price > 0)
    .map((p) => ({ p, watts: parsePanelWatts(p) }))
    .sort((a, b) => {
      // Prefer 580-635W N-type Bifacial/TOPCon modules for roofs/ground; for <=6 kW accept 460-600W
      const aPref = solarKw <= 6 ? (a.watts >= 450 && a.watts <= 600 ? 1 : 0) : (a.watts >= 580 ? 1 : 0);
      const bPref = solarKw <= 6 ? (b.watts >= 450 && b.watts <= 600 ? 1 : 0) : (b.watts >= 580 ? 1 : 0);
      if (aPref !== bPref) return bPref - aPref;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price / a.watts - b.p.price / b.watts;
    });

  const pickedPanel = solarKw > 0 ? (panels[0]?.p ?? null) : null;
  const panelWatts = pickedPanel ? parsePanelWatts(pickedPanel) : 585;
  const panelAreaM2 = estimatePanelAreaM2(panelWatts);
  const panelsCount = solarKw > 0 ? Math.ceil((solarKw * 1000) / panelWatts) : 0;
  const roofAreaM2 = Math.round(panelsCount * panelAreaM2);

  const estimatedEquipmentUsd =
    (pickedInverter?.price ?? 0) +
    (pickedBattery ? pickedBattery.price * batteryUnits : 0) +
    (pickedPanel ? pickedPanel.price * panelsCount : 0);

  return {
    inverter: pickedInverter,
    battery: pickedBattery,
    batteryUnits,
    panel: pickedPanel,
    panelWatts,
    panelAreaM2,
    panelsCount,
    roofAreaM2,
    estimatedEquipmentUsd,
  };
}

export interface BatteryLifecycleResult {
  lfpCostUsd: number;
  lfpTotal10yUsd: number;
  lfpYears: number;
  lfpCostPerKwhCents: number;
  lfpEfficiencyPct: number;
  agmCostUsd: number;
  agmYears: number;
  agmReplacements10y: number;
  agmTotal10yUsd: number;
  agmCostPerKwhCents: number;
  agmEfficiencyPct: number;
}

/**
 * Benchmarks calibrated to Energo Comfort 2025-2026 LV catalog & open battery datasheets:
 * - LiFePO4: 6,000 cycles @ 90% DoD, 15-yr calendar life cap, 95% round-trip efficiency, ~$185/kWh nominal.
 * - AGM/Gel: 450 cycles @ 50% DoD, 4.5-yr calendar life cap (sulfation/corrosion), 80% efficiency, ~$160/kWh nominal.
 */
export function calculateBatteryLifecycle(cyclesPerYear: number, usableKwhNeeded: number): BatteryLifecycleResult {
  const safeCycles = Number.isFinite(cyclesPerYear) ? Math.max(30, Math.min(365, cyclesPerYear)) : 220;
  const safeUsable = Number.isFinite(usableKwhNeeded) ? Math.max(1, Math.min(100, usableKwhNeeded)) : 10;

  const lfpNominalKwh = safeUsable / 0.9;
  const lfpCostUsd = Math.round(lfpNominalKwh * 185);
  const lfpYears = Math.min(15, Math.round((6000 / safeCycles) * 10) / 10);
  const lfpReplacements10y = Math.max(1, Math.ceil(10 / Math.max(1, lfpYears)));
  const lfpTotal10yUsd = lfpCostUsd * lfpReplacements10y;
  const lfpRealizedCycles = Math.min(6000, safeCycles * lfpYears);
  const lfpCostPerKwhCents = Math.round((lfpCostUsd / (safeUsable * lfpRealizedCycles)) * 100);

  const agmNominalKwh = safeUsable / 0.5;
  const agmCostUsd = Math.round(agmNominalKwh * 160);
  const agmYears = Math.min(4.5, Math.round((450 / safeCycles) * 10) / 10);
  const agmReplacements10y = Math.max(1, Math.ceil(10 / Math.max(0.5, agmYears)));
  const agmTotal10yUsd = agmCostUsd * agmReplacements10y;
  const agmRealizedCycles = Math.min(450, safeCycles * agmYears);
  const agmCostPerKwhCents = Math.round((agmCostUsd / (safeUsable * agmRealizedCycles)) * 100);

  return {
    lfpCostUsd,
    lfpTotal10yUsd,
    lfpYears,
    lfpCostPerKwhCents,
    lfpEfficiencyPct: 95,
    agmCostUsd,
    agmYears,
    agmReplacements10y,
    agmTotal10yUsd,
    agmCostPerKwhCents,
    agmEfficiencyPct: 80,
  };
}

export const BATTERY_SIZING_DAILY_PRESETS = [6, 10, 15, 25, 40] as const;
export const BATTERY_SIZING_DURATION_PRESETS = [4, 8, 12, 24, 48] as const;

/**
 * Standard LiFePO4 battery sizing constants:
 * - 90% usable Depth of Discharge (DoD)
 * - 94% DC-to-AC inverter discharge efficiency -> 0.846 combined usable factor
 * - $185/kWh fallback benchmark calibrated to Energo Comfort 2025-2026 LV LiFePO4 catalog
 */
export const LIFEPO4_USABLE_FACTOR = 0.9 * 0.94;
export const LIFEPO4_BENCHMARK_USD_PER_KWH = 185;

export interface BatterySizingInput {
  dailyKwh: number;
  backupHours: number;
  criticalLoadSharePct?: number;
  usdUahRate: number | null;
  products: Product[];
}

export interface BatterySizingMatchedOption {
  product: Product;
  moduleKwh: number;
  modulesCount: number;
  totalBankKwh: number;
  totalPriceUsd: number;
  totalPriceUah: number | null;
}

export interface BatterySizingResult {
  safeDailyKwh: number;
  safeBackupHours: number;
  safeCriticalSharePct: number;
  averageLoadKw: number;
  usableEnergyNeededKwh: number;
  rawNominalKwh: number;
  recommendedCapacityKwh: number;
  usableCapacityKwh: number;
  recommendedModules: number;
  actualBankKwh: number;
  primaryBattery: Product | null;
  matchedBatteries: Product[];
  matchedOptions: BatterySizingMatchedOption[];
  usedCatalogPricing: boolean;
  estimatedCostUsd: number;
  estimatedCostUah: number | null;
  benchmarkCostUsd: number;
  benchmarkCostUah: number | null;
  cyclesRated: number;
  dodPct: number;
  inverterEfficiencyPct: number;
}

function is24VoltBattery(p: Product): boolean {
  return /24\s*v|25[.,-]6\s*v|lp16-24/i.test(`${p.id} ${p.title}`);
}

export function calculateBatterySizing(input: BatterySizingInput): BatterySizingResult {
  const safeDailyKwh = Number.isFinite(input.dailyKwh)
    ? Math.max(1, Math.min(500, input.dailyKwh))
    : 12;
  const safeBackupHours = Number.isFinite(input.backupHours)
    ? Math.max(1, Math.min(72, input.backupHours))
    : 12;
  const safeCriticalSharePct =
    input.criticalLoadSharePct !== undefined && Number.isFinite(input.criticalLoadSharePct)
      ? Math.max(25, Math.min(100, Math.round(input.criticalLoadSharePct)))
      : 100;

  const shareRatio = safeCriticalSharePct / 100;
  const averageLoadKw = Math.round(((safeDailyKwh * shareRatio) / 24) * 100) / 100;
  const usableEnergyNeededKwh =
    Math.round(safeDailyKwh * shareRatio * (safeBackupHours / 24) * 10) / 10;
  const rawNominalKwh = usableEnergyNeededKwh / LIFEPO4_USABLE_FACTOR;

  // Step to practical 2.5 kWh LiFePO4 planning tiers starting at 5 kWh
  const recommendedCapacityKwh = Math.max(5, Math.ceil(rawNominalKwh / 2.5) * 2.5);
  const usableCapacityKwh = Math.round(recommendedCapacityKwh * LIFEPO4_USABLE_FACTOR * 10) / 10;

  const rate =
    input.usdUahRate && Number.isFinite(input.usdUahRate) && input.usdUahRate > 0
      ? input.usdUahRate
      : null;

  const candidates = input.products
    .filter(isProductVisible)
    .filter(isBatteryModule)
    .map((p) => {
      const moduleKwh = parseBatteryKwh(p);
      const hv = isHighVoltageBatteryOrInverter(p);
      const is24v = is24VoltBattery(p);
      const stackOnly = isStackableBduBattery(p);
      const modulesCount = Math.max(1, Math.min(16, Math.ceil((rawNominalKwh - 0.15) / moduleKwh)));
      const totalBankKwh = Math.round(modulesCount * moduleKwh * 100) / 100;
      const totalPriceUsd = Math.round(p.price * modulesCount);
      return {
        p,
        moduleKwh,
        hv,
        is24v,
        stackOnly,
        modulesCount,
        totalBankKwh,
        totalPriceUsd,
      };
    })
    .sort((a, b) => {
      // Standard 48V/51.2V LV or HV preferred over legacy 24V modules
      if (a.is24v !== b.is24v) return a.is24v ? 1 : -1;
      // Standalone parallel modules preferred over stackable tower bricks requiring a separate BDU base
      if (a.stackOnly !== b.stackOnly) return a.stackOnly ? 1 : -1;
      // For residential/small commercial (< 20 kWh), strongly prefer 48V LV modules
      if (recommendedCapacityKwh < 20 && a.hv !== b.hv) return a.hv ? 1 : -1;
      // Prefer practical stack sizes (1-4 units) over stacking many small bricks
      const aPractical = a.modulesCount <= 4 ? 1 : 0;
      const bPractical = b.modulesCount <= 4 ? 1 : 0;
      if (aPractical !== bPractical) return bPractical - aPractical;
      // Prefer closer fit to recommended nominal capacity (small overshoot penalized lightly)
      const aFit = Math.abs(a.totalBankKwh - recommendedCapacityKwh);
      const bFit = Math.abs(b.totalBankKwh - recommendedCapacityKwh);
      if (Math.abs(aFit - bFit) > 1.2) return aFit - bFit;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.totalPriceUsd - b.totalPriceUsd;
    });

  // Deduplicate by brand+capacity bracket when picking up to 3 diverse options if available
  const picked: typeof candidates = [];
  const seenKeys = new Set<string>();
  for (const item of candidates) {
    const key = `${item.p.brand.toLowerCase()}-${Math.round(item.moduleKwh)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    picked.push(item);
    if (picked.length >= 3) break;
  }
  if (picked.length < 3) {
    for (const item of candidates) {
      if (picked.some((x) => x.p.id === item.p.id)) continue;
      picked.push(item);
      if (picked.length >= 3) break;
    }
  }

  const matchedOptions: BatterySizingMatchedOption[] = picked.map((item) => ({
    product: item.p,
    moduleKwh: item.moduleKwh,
    modulesCount: item.modulesCount,
    totalBankKwh: item.totalBankKwh,
    totalPriceUsd: item.totalPriceUsd,
    totalPriceUah: rate ? Math.round(item.totalPriceUsd * rate) : null,
  }));

  const primaryOption = matchedOptions[0] ?? null;
  const benchmarkCostUsd = Math.round(recommendedCapacityKwh * LIFEPO4_BENCHMARK_USD_PER_KWH);
  const benchmarkCostUah = rate ? Math.round(benchmarkCostUsd * rate) : null;

  const usedCatalogPricing = Boolean(primaryOption && primaryOption.totalPriceUsd > 0);
  const estimatedCostUsd = usedCatalogPricing && primaryOption ? primaryOption.totalPriceUsd : benchmarkCostUsd;
  const estimatedCostUah = rate ? Math.round(estimatedCostUsd * rate) : null;

  return {
    safeDailyKwh,
    safeBackupHours,
    safeCriticalSharePct,
    averageLoadKw,
    usableEnergyNeededKwh,
    rawNominalKwh: Math.round(rawNominalKwh * 10) / 10,
    recommendedCapacityKwh,
    usableCapacityKwh,
    recommendedModules: primaryOption ? primaryOption.modulesCount : Math.max(1, Math.ceil(recommendedCapacityKwh / 5)),
    actualBankKwh: primaryOption ? primaryOption.totalBankKwh : recommendedCapacityKwh,
    primaryBattery: primaryOption ? primaryOption.product : null,
    matchedBatteries: matchedOptions.map((o) => o.product),
    matchedOptions,
    usedCatalogPricing,
    estimatedCostUsd,
    estimatedCostUah,
    benchmarkCostUsd,
    benchmarkCostUah,
    cyclesRated: 6000,
    dodPct: 90,
    inverterEfficiencyPct: 94,
  };
}

export interface UnifiedSystemInput {
  includeInverter: boolean;
  includeBattery: boolean;
  includePanels: boolean;
  tariffType: PaybackTariffType;
  monthlyKwh: number;
  tariffUah: number;
  outageHours: number;
  criticalSharePct?: number;
  usdUahRate: number | null;
  products: Product[];
  preferredBrand?: string;
}

export interface UnifiedBrandOption {
  brandKey: string;
  brandLabel: string;
  totalCostUah: number;
  inverterKw: number;
  batteryKwh: number;
  panelsKw: number;
  inStockAll: boolean;
  hasKit: boolean;
  isRecommended: boolean;
  estimate: UnifiedSystemResult;
}

export interface UnifiedSystemResult {
  includeInverter: boolean;
  includeBattery: boolean;
  includePanels: boolean;
  phases: 1 | 3;
  safeMonthlyKwh: number;
  safeTariffUah: number;
  safeOutageHours: number;
  safeCriticalSharePct: number;
  recommendedInverterKw: number;
  recommendedBatteryKwh: number;
  usableBatteryKwh: number;
  batteryModules: number;
  recommendedPanelsKw: number;
  panelsCount: number;
  panelWatts: number;
  roofAreaM2: number;
  inverterCostUah: number;
  batteryCostUah: number;
  panelsCostUah: number;
  totalCostUah: number;
  estimatedAnnualGenKwh: number;
  effectiveOffsetKwh: number;
  annualSavingsUah: number;
  monthlySavingsUah: number;
  coveragePct: number;
  directSelfPct: number;
  paybackYears: number | null;
  paybackMonths: number | null;
  seasonalBreakdown: SeasonalSolarBreakdown;
  matchedInverter: Product | null;
  matchedBattery: Product | null;
  matchedPanel: Product | null;
  matchedKit: Product | null;
  matchedProducts: Product[];
}

export function calculateUnifiedSystemEstimate(input: UnifiedSystemInput): UnifiedSystemResult {
  const anyEnabled = input.includeInverter || input.includeBattery || input.includePanels;
  const includeInverter = anyEnabled ? input.includeInverter : true;
  const includeBattery = anyEnabled ? input.includeBattery : false;
  const includePanels = anyEnabled ? input.includePanels : false;

  const safeMonthlyKwh = Number.isFinite(input.monthlyKwh)
    ? Math.max(50, Math.min(50000, input.monthlyKwh))
    : 600;
  const safeTariffUah = Number.isFinite(input.tariffUah)
    ? Math.max(1, Math.min(30, input.tariffUah))
    : input.tariffType === 'business'
      ? DEFAULT_BUSINESS_TARIFF_UAH
      : DEFAULT_RESIDENTIAL_TARIFF_UAH;
  const safeOutageHours = Number.isFinite(input.outageHours)
    ? Math.max(1, Math.min(48, Math.round(input.outageHours)))
    : 8;
  const safeCriticalSharePct =
    input.criticalSharePct !== undefined && Number.isFinite(input.criticalSharePct)
      ? Math.max(25, Math.min(100, Math.round(input.criticalSharePct)))
      : 100;

  const rate =
    input.usdUahRate && Number.isFinite(input.usdUahRate) && input.usdUahRate > 0
      ? input.usdUahRate
      : 42;

  const isBusiness = input.tariffType === 'business';
  const phases: 1 | 3 = isBusiness || safeMonthlyKwh >= 1500 ? 3 : 1;
  const annualConsumptionKwh = safeMonthlyKwh * 12;
  const dailyKwh = Math.max(1, safeMonthlyKwh / 30);

  const rawRequiredSolarKw = annualConsumptionKwh / ODESA_ANNUAL_YIELD_PER_KW;
  const basePanelsKw = PAYBACK_POWER_TIERS.reduce(
    (best, tier) => (Math.abs(tier - rawRequiredSolarKw) < Math.abs(best - rawRequiredSolarKw) ? tier : best),
    PAYBACK_POWER_TIERS[0],
  );
  const recommendedPanelsKw = includePanels ? basePanelsKw : 0;

  const peakCriticalKw = Math.max(3, ((dailyKwh * (safeCriticalSharePct / 100)) / 24) * 3.5);
  const targetInverterRawKw = Math.max(peakCriticalKw, includePanels ? basePanelsKw * 0.85 : 0);
  const recommendedInverterKw = includeInverter
    ? PAYBACK_POWER_TIERS.reduce(
        (best, tier) =>
          Math.abs(tier - targetInverterRawKw) < Math.abs(best - targetInverterRawKw) ? tier : best,
        PAYBACK_POWER_TIERS[0],
      )
    : 0;

  const visibleProducts = input.products.filter(isProductVisible);

  const batterySizing = calculateBatterySizing({
    dailyKwh,
    backupHours: safeOutageHours,
    criticalLoadSharePct: safeCriticalSharePct,
    usdUahRate: rate,
    products: visibleProducts,
  });

  const recommendedBatteryKwh = includeBattery ? batterySizing.actualBankKwh : 0;
  const usableBatteryKwh = includeBattery
    ? Math.round(batterySizing.actualBankKwh * LIFEPO4_USABLE_FACTOR * 10) / 10
    : 0;
  const batteryModules = includeBattery ? batterySizing.recommendedModules : 0;

  const preferredBrandNorm = input.preferredBrand ? normalizeEquipmentBrand(input.preferredBrand) : '';

  // Match inverters (when battery is active, prioritize inverters that have a compatible same-brand & voltage-class battery)
  const batteryPool = visibleProducts.filter(isBatteryModule);
  const preferHybrid = includeBattery || !includePanels;
  const inverterTargetKw = recommendedInverterKw || basePanelsKw;
  const allRankedInverters = visibleProducts
    .filter((p) => p.cat === 'inverters' && p.price > 0)
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 0,
      phaseMatch: parseInverterPhases(p),
      hybrid: isHybridInverter(p),
      ongrid: isOnGridInverter(p),
      hasCompatBat: hasCompatibleBattery(p, batteryPool),
    }))
    .filter((x) => x.kw >= Math.max(3, inverterTargetKw * 0.65))
    .sort((a, b) => {
      const aModeScore = preferHybrid ? (a.hybrid ? 1 : 0) : a.ongrid ? 1 : 0;
      const bModeScore = preferHybrid ? (b.hybrid ? 1 : 0) : b.ongrid ? 1 : 0;
      if (aModeScore !== bModeScore) return bModeScore - aModeScore;
      if (includeBattery && a.hasCompatBat !== b.hasCompatBat) {
        return a.hasCompatBat ? -1 : 1;
      }
      const aPhaseScore = a.phaseMatch === phases ? 2 : a.phaseMatch === null ? 1 : 0;
      const bPhaseScore = b.phaseMatch === phases ? 2 : b.phaseMatch === null ? 1 : 0;
      if (aPhaseScore !== bPhaseScore) return bPhaseScore - aPhaseScore;
      const diff = Math.abs(a.kw - inverterTargetKw) - Math.abs(b.kw - inverterTargetKw);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const brandFilteredInverters =
    includeInverter && preferredBrandNorm
      ? allRankedInverters.filter((x) => normalizeEquipmentBrand(x.p.brand) === preferredBrandNorm)
      : [];
  const rankedInverters = brandFilteredInverters.length > 0 ? brandFilteredInverters : allRankedInverters;

  const matchedInverter = includeInverter ? (rankedInverters[0]?.p ?? null) : null;

  // Match battery across ALL visible modules strictly respecting inverter brand + voltage class (24V / 48V / HV)
  const compatibleBatteryCandidates: BatterySizingMatchedOption[] = matchedInverter
    ? batteryPool
        .filter((p) => checkInverterBatteryCompatibility(matchedInverter, p).compatible)
        .map((p) => {
          const moduleKwh = parseBatteryKwh(p);
          const modulesCount = Math.max(1, Math.min(16, Math.ceil((batterySizing.rawNominalKwh - 0.15) / moduleKwh)));
          const totalBankKwh = Math.round(modulesCount * moduleKwh * 100) / 100;
          const totalPriceUsd = Math.round(p.price * modulesCount);
          return {
            product: p,
            moduleKwh,
            modulesCount,
            totalBankKwh,
            totalPriceUsd,
            totalPriceUah: rate ? Math.round(totalPriceUsd * rate) : null,
          };
        })
        .sort((a, b) => {
          const aStack = isStackableBduBattery(a.product) ? 1 : 0;
          const bStack = isStackableBduBattery(b.product) ? 1 : 0;
          if (aStack !== bStack) return aStack - bStack;
          const aPractical = a.modulesCount <= 4 ? 1 : 0;
          const bPractical = b.modulesCount <= 4 ? 1 : 0;
          if (aPractical !== bPractical) return bPractical - aPractical;
          const aFit = Math.abs(a.totalBankKwh - batterySizing.recommendedCapacityKwh);
          const bFit = Math.abs(b.totalBankKwh - batterySizing.recommendedCapacityKwh);
          if (Math.abs(aFit - bFit) > 1.2) return aFit - bFit;
          if (a.product.inStock !== b.product.inStock) return a.product.inStock ? -1 : 1;
          return a.totalPriceUsd - b.totalPriceUsd;
        })
    : [...batterySizing.matchedOptions];

  const brandFilteredBatteries =
    !includeInverter && includeBattery && preferredBrandNorm
      ? compatibleBatteryCandidates.filter((x) => normalizeEquipmentBrand(x.product.brand) === preferredBrandNorm)
      : [];
  const rankedBatteries = brandFilteredBatteries.length > 0 ? brandFilteredBatteries : compatibleBatteryCandidates;
  const chosenBatteryOption = rankedBatteries[0] ?? null;
  const matchedBattery = includeBattery
    ? matchedInverter
      ? (chosenBatteryOption?.product ?? null)
      : (chosenBatteryOption?.product ?? batterySizing.primaryBattery)
    : null;
  const resolvedBatteryUnits = includeBattery
    ? (chosenBatteryOption?.modulesCount ?? batteryModules)
    : 0;

  // Match solar panels
  const allRankedPanels = visibleProducts
    .filter((p) => p.cat === 'panels' && p.price > 0)
    .map((p) => ({ p, watts: parsePanelWatts(p) }))
    .sort((a, b) => {
      const aPref = basePanelsKw <= 6 ? (a.watts >= 450 && a.watts <= 600 ? 1 : 0) : a.watts >= 580 ? 1 : 0;
      const bPref = basePanelsKw <= 6 ? (b.watts >= 450 && b.watts <= 600 ? 1 : 0) : b.watts >= 580 ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price / a.watts - b.p.price / b.watts;
    });

  const brandFilteredPanels =
    !includeInverter && !includeBattery && includePanels && preferredBrandNorm
      ? allRankedPanels.filter((x) => normalizeEquipmentBrand(x.p.brand) === preferredBrandNorm)
      : [];
  const rankedPanels = brandFilteredPanels.length > 0 ? brandFilteredPanels : allRankedPanels;

  const matchedPanel = includePanels ? (rankedPanels[0]?.p ?? null) : null;
  const panelWatts = matchedPanel ? parsePanelWatts(matchedPanel) : 585;
  const panelsCount = includePanels ? Math.ceil((recommendedPanelsKw * 1000) / panelWatts) : 0;
  const roofAreaM2 = includePanels ? Math.round(panelsCount * estimatePanelAreaM2(panelWatts)) : 0;

  // Match turnkey kit when Inverter + Battery (with or without Panels) are enabled — matching inverter brand & phase
  const targetKitKw = includePanels ? recommendedPanelsKw : recommendedInverterKw;
  const invBrandNorm = matchedInverter ? normalizeEquipmentBrand(matchedInverter.brand) : '';
  const rankedKits = visibleProducts
    .filter((p) => (p.isKit || p.cat === 'kits') && p.price > 0)
    .filter((p) => (includePanels ? isFullSolarKit(p) : !isFullSolarKit(p)))
    .filter((p) => !invBrandNorm || normalizeEquipmentBrand(p.brand) === invBrandNorm)
    .filter((p) => {
      const kp = parseInverterPhases(p);
      return kp === null || kp === phases;
    })
    .map((p) => ({ p, kw: extractProductPowerKw(p) ?? targetKitKw * 2 }))
    .sort((a, b) => {
      const diff = Math.abs(a.kw - targetKitKw) - Math.abs(b.kw - targetKitKw);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const matchedKit =
    includeInverter && includeBattery && rankedKits[0] && Math.abs(rankedKits[0].kw - targetKitKw) <= Math.max(4, targetKitKw * 0.5)
      ? rankedKits[0].p
      : null;

  // Transparent per-block costs in UAH
  const inverterCostUah = includeInverter
    ? matchedInverter
      ? Math.round(matchedInverter.price * rate)
      : Math.round(recommendedInverterKw * 195 * rate)
    : 0;
  const batteryCostUah = includeBattery
    ? matchedBattery
      ? Math.round(matchedBattery.price * resolvedBatteryUnits * rate)
      : Math.round(batterySizing.recommendedCapacityKwh * LIFEPO4_BENCHMARK_USD_PER_KWH * rate)
    : 0;
  const panelsCostUah = includePanels
    ? matchedPanel
      ? Math.round(matchedPanel.price * panelsCount * rate)
      : Math.round(recommendedPanelsKw * 185 * rate)
    : 0;

  const totalCostUah = inverterCostUah + batteryCostUah + panelsCostUah;

  // Solar yield & savings when solar panels are enabled
  const estimatedAnnualGenKwh = includePanels ? Math.round(recommendedPanelsKw * ODESA_ANNUAL_YIELD_PER_KW) : 0;
  const offset = includePanels
    ? computeEffectiveAnnualSolarOffset({
        annualConsumptionKwh,
        annualGenKwh: estimatedAnnualGenKwh,
        hasBattery: includeBattery,
        isBusiness,
      })
    : { directSelfRatio: 0, directConsumedKwh: 0, effectiveOffsetKwh: 0 };

  const annualSavingsUah = includePanels ? Math.round(offset.effectiveOffsetKwh * safeTariffUah) : 0;
  const monthlySavingsUah = includePanels ? Math.round(annualSavingsUah / 12) : 0;
  const coveragePct = includePanels
    ? Math.min(100, Math.round((offset.effectiveOffsetKwh / Math.max(annualConsumptionKwh, 1)) * 100))
    : 0;

  const seasonalBreakdown = includePanels
    ? computeSeasonalSolarBreakdown({
        monthlyConsumptionKwh: safeMonthlyKwh,
        annualGenKwh: estimatedAnnualGenKwh,
        tariffUah: safeTariffUah,
        hasBattery: includeBattery,
        isBusiness,
      })
    : {
        summer: { monthlyGenKwh: 0, monthlySavingsUah: 0, coveragePct: 0 },
        springAutumn: { monthlyGenKwh: 0, monthlySavingsUah: 0, coveragePct: 0 },
        winter: { monthlyGenKwh: 0, monthlySavingsUah: 0, coveragePct: 0 },
      };

  const paybackYears =
    includePanels && annualSavingsUah > 0 && totalCostUah > 0
      ? Number((totalCostUah / annualSavingsUah).toFixed(1))
      : null;
  const paybackMonths =
    includePanels && annualSavingsUah > 0 && totalCostUah > 0
      ? Math.max(1, Math.round((totalCostUah / annualSavingsUah) * 12))
      : null;

  // Matched product list strictly reflecting active components
  const productMap = new Map<string, Product>();
  const addCandidate = (p: Product | null | undefined) => {
    if (p && !productMap.has(p.id)) {
      productMap.set(p.id, p);
    }
  };

  const enabledCount = [includeInverter, includeBattery, includePanels].filter(Boolean).length;
  if (enabledCount === 1) {
    if (includeInverter) rankedInverters.slice(0, 3).forEach((x) => addCandidate(x.p));
    if (includeBattery) rankedBatteries.slice(0, 3).forEach((x) => addCandidate(x.product));
    if (includePanels) rankedPanels.slice(0, 3).forEach((x) => addCandidate(x.p));
  } else {
    addCandidate(matchedKit);
    if (includeInverter) addCandidate(matchedInverter);
    if (includeBattery) addCandidate(matchedBattery);
    if (includePanels) addCandidate(matchedPanel);
  }

  return {
    includeInverter,
    includeBattery,
    includePanels,
    phases,
    safeMonthlyKwh,
    safeTariffUah,
    safeOutageHours,
    safeCriticalSharePct,
    recommendedInverterKw,
    recommendedBatteryKwh: includeBattery ? (chosenBatteryOption?.totalBankKwh ?? recommendedBatteryKwh) : 0,
    usableBatteryKwh,
    batteryModules: resolvedBatteryUnits,
    recommendedPanelsKw,
    panelsCount,
    panelWatts,
    roofAreaM2,
    inverterCostUah,
    batteryCostUah,
    panelsCostUah,
    totalCostUah,
    estimatedAnnualGenKwh,
    effectiveOffsetKwh: offset.effectiveOffsetKwh,
    annualSavingsUah,
    monthlySavingsUah,
    coveragePct,
    directSelfPct: Math.round(offset.directSelfRatio * 100),
    paybackYears,
    paybackMonths,
    seasonalBreakdown,
    matchedInverter,
    matchedBattery,
    matchedPanel,
    matchedKit,
    matchedProducts: Array.from(productMap.values()).slice(0, 4),
  };
}

const CANONICAL_BRAND_LABELS: Record<string, string> = {
  deye: 'Deye',
  solax: 'SolaX',
  dyness: 'Dyness',
  huawei: 'Huawei',
  solis: 'Solis',
  must: 'Must',
  livoltek: 'Livoltek',
  felicity: 'Felicity',
  pylontech: 'Pylontech',
  byd: 'BYD',
  jinko: 'Jinko',
  trina: 'Trina',
  longi: 'LONGi',
  ja: 'JA Solar',
  hanersun: 'Hanersun',
  canadian: 'Canadian Solar',
};

function formatBrandDisplayLabel(brandKey: string, rawBrand: string): string {
  if (CANONICAL_BRAND_LABELS[brandKey]) return CANONICAL_BRAND_LABELS[brandKey];
  const trimmed = rawBrand.trim();
  if (trimmed) return trimmed;
  return brandKey.charAt(0).toUpperCase() + brandKey.slice(1);
}

/**
 * Computes all valid, strictly compatible brand configurations for a single
 * set of calculator parameters (sliders & active component blocks).
 * Never mixes incompatible inverter and battery brands or voltage classes.
 */
export function calculateUnifiedBrandOptions(input: UnifiedSystemInput): UnifiedBrandOption[] {
  const baseline = calculateUnifiedSystemEstimate({ ...input, preferredBrand: undefined });
  const { includeInverter, includeBattery, includePanels, safeMonthlyKwh, safeCriticalSharePct } = baseline;

  const visibleProducts = input.products.filter(isProductVisible);
  const batteryPool = visibleProducts.filter(isBatteryModule);

  const annualConsumptionKwh = safeMonthlyKwh * 12;
  const dailyKwh = Math.max(1, safeMonthlyKwh / 30);
  const rawRequiredSolarKw = annualConsumptionKwh / ODESA_ANNUAL_YIELD_PER_KW;
  const basePanelsKw = PAYBACK_POWER_TIERS.reduce(
    (best, tier) => (Math.abs(tier - rawRequiredSolarKw) < Math.abs(best - rawRequiredSolarKw) ? tier : best),
    PAYBACK_POWER_TIERS[0],
  );
  const peakCriticalKw = Math.max(3, ((dailyKwh * (safeCriticalSharePct / 100)) / 24) * 3.5);
  const targetInverterRawKw = Math.max(peakCriticalKw, includePanels ? basePanelsKw * 0.85 : 0);
  const recommendedInverterKw = includeInverter
    ? PAYBACK_POWER_TIERS.reduce(
        (best, tier) =>
          Math.abs(tier - targetInverterRawKw) < Math.abs(best - targetInverterRawKw) ? tier : best,
        PAYBACK_POWER_TIERS[0],
      )
    : 0;
  const inverterTargetKw = recommendedInverterKw || basePanelsKw;

  const candidateBrands = new Map<string, string>();
  const registerBrand = (rawBrand: string) => {
    const key = normalizeEquipmentBrand(rawBrand);
    if (!key) return;
    if (!candidateBrands.has(key)) {
      candidateBrands.set(key, formatBrandDisplayLabel(key, rawBrand));
    }
  };

  if (includeInverter) {
    visibleProducts
      .filter((p) => p.cat === 'inverters' && p.price > 0)
      .filter((p) => (extractProductPowerKw(p) ?? 0) >= Math.max(3, inverterTargetKw * 0.65))
      .filter((p) => !includeBattery || hasCompatibleBattery(p, batteryPool))
      .forEach((p) => registerBrand(p.brand));
  } else if (includeBattery) {
    batteryPool
      .filter((p) => p.price > 0)
      .forEach((p) => registerBrand(p.brand));
  } else if (includePanels) {
    visibleProducts
      .filter((p) => p.cat === 'panels' && p.price > 0)
      .forEach((p) => registerBrand(p.brand));
  }

  const recommendedBrandKey = includeInverter && baseline.matchedInverter
    ? normalizeEquipmentBrand(baseline.matchedInverter.brand)
    : !includeInverter && includeBattery && baseline.matchedBattery
      ? normalizeEquipmentBrand(baseline.matchedBattery.brand)
      : !includeInverter && !includeBattery && includePanels && baseline.matchedPanel
        ? normalizeEquipmentBrand(baseline.matchedPanel.brand)
        : '';

  const options: UnifiedBrandOption[] = [];

  for (const [brandKey, brandLabel] of candidateBrands.entries()) {
    const isRecommended = brandKey === recommendedBrandKey;
    const estimate = isRecommended
      ? baseline
      : calculateUnifiedSystemEstimate({ ...input, preferredBrand: brandKey });

    // Strictly verify brand & inverter-battery compatibility
    if (includeInverter) {
      if (!estimate.matchedInverter) continue;
      if (normalizeEquipmentBrand(estimate.matchedInverter.brand) !== brandKey) continue;
      if (includeBattery) {
        if (!estimate.matchedBattery) continue;
        if (!checkInverterBatteryCompatibility(estimate.matchedInverter, estimate.matchedBattery).compatible) {
          continue;
        }
      }
    } else if (includeBattery) {
      if (!estimate.matchedBattery) continue;
      if (normalizeEquipmentBrand(estimate.matchedBattery.brand) !== brandKey) continue;
    } else if (includePanels) {
      if (!estimate.matchedPanel) continue;
      if (normalizeEquipmentBrand(estimate.matchedPanel.brand) !== brandKey) continue;
    }

    const activeProducts = [
      includeInverter ? estimate.matchedInverter : null,
      includeBattery ? estimate.matchedBattery : null,
      includePanels ? estimate.matchedPanel : null,
    ].filter((p): p is Product => Boolean(p));

    const inStockAll = activeProducts.length > 0 && activeProducts.every((p) => p.inStock !== false);

    options.push({
      brandKey,
      brandLabel,
      totalCostUah: estimate.totalCostUah,
      inverterKw: estimate.matchedInverter
        ? Math.round((extractProductPowerKw(estimate.matchedInverter) ?? estimate.recommendedInverterKw) * 10) / 10
        : estimate.recommendedInverterKw,
      batteryKwh: estimate.recommendedBatteryKwh,
      panelsKw: estimate.recommendedPanelsKw,
      inStockAll,
      hasKit: Boolean(estimate.matchedKit),
      isRecommended,
      estimate,
    });
  }

  return options.sort((a, b) => {
    if (a.isRecommended !== b.isRecommended) return a.isRecommended ? -1 : 1;
    if (a.inStockAll !== b.inStockAll) return a.inStockAll ? -1 : 1;
    if (a.totalCostUah !== b.totalCostUah) return a.totalCostUah - b.totalCostUah;
    return a.brandLabel.localeCompare(b.brandLabel);
  });
}


