import type { Product } from '../types.ts';
import appliancesData from '../data/appliances.json' with { type: 'json' };
import {
  extractProductPowerKw,
  isBatteryModule,
  isFullSolarKit,
  isHybridInverter,
  isProductVisible,
  parseBatteryKwh,
  parseInverterPhases,
} from './calculators.ts';
import {
  checkInverterBatteryCompatibility,
  hasCompatibleBattery,
  isStackableBduBattery,
  normalizeEquipmentBrand,
} from './productSpecs.ts';

/**
 * Engineering appliance specification pre-migrated from:
 * «Расчёт потребления по бытовым приборам для сайта.xlsx» -> src/data/appliances.json
 * Regenerate via: bun run scripts/migrate-appliances.ts
 */

export type ContinuousCategoryId =
  | 'comm'
  | 'gadgets'
  | 'office'
  | 'light'
  | 'cold'
  | 'heating'
  | 'climate'
  | 'security';

export interface ContinuousApplianceSpec {
  id: string;
  category: ContinuousCategoryId;
  categoryUk: string;
  categoryRu: string;
  nameUk: string;
  nameRu: string;
  nominalW: number;
  peakW: number;
  avgWhPerHour: number;
  isCriticalDefault?: boolean;
  isInductiveSurge?: boolean;
  noteUk?: string;
  noteRu?: string;
}

export interface ShortCycleApplianceSpec {
  id: string;
  category: 'kitchen' | 'household';
  categoryUk: string;
  categoryRu: string;
  nameUk: string;
  nameRu: string;
  peakW: number;
  durationUk: string;
  durationRu: string;
  whPerCycle: number;
  isHeavyHeating?: boolean;
}

export interface EngineerContinuousSelection {
  id: string;
  qty: number;
  hours: number;
}

export interface EngineerShortCycleSelection {
  id: string;
  cycles: number;
}

export interface EngineerBatteryTier {
  nominalKwh: number;
  usableWh: number;
  labelUk: string;
  labelRu: string;
  modulesHintUk: string;
  modulesHintRu: string;
}

export const INVERTER_IDLE_WH_PER_HOUR: Record<1 | 3, number> = {
  1: appliancesData.rules.inverterIdleWhPerHour['1'], // 6 кВт (1 фаза): ~45 Вт·год/год
  3: appliancesData.rules.inverterIdleWhPerHour['3'], // 10 кВт (3 фази): ~80 Вт·год/год
};

export const ENGINEER_INVERTER_SINGLE_PHASE_LIMIT_W = appliancesData.rules.singlePhaseLimitW;
export const ENGINEER_THREE_PHASE_PER_PHASE_LIMIT_W = appliancesData.rules.threePhasePerPhaseLimitW;

export const ENGINEER_BATTERY_TIERS: readonly EngineerBatteryTier[] =
  appliancesData.batteryTiers as EngineerBatteryTier[];

export const ENGINEER_CONTINUOUS_APPLIANCES: readonly ContinuousApplianceSpec[] =
  appliancesData.continuousAppliances as ContinuousApplianceSpec[];

export const ENGINEER_SHORT_CYCLE_APPLIANCES: readonly ShortCycleApplianceSpec[] =
  appliancesData.shortCycleAppliances as ShortCycleApplianceSpec[];

export type EngineerScenarioPresetId = 'apartment' | 'house_essential' | 'house_comfort' | 'office';

export interface EngineerScenarioPreset {
  id: EngineerScenarioPresetId;
  titleUk: string;
  titleRu: string;
  subtitleUk: string;
  subtitleRu: string;
  phases: 1 | 3;
  autonomyHours: number;
  continuous: Record<string, { qty: number; hours: number }>;
  shortCycles: Record<string, number>;
}

export const ENGINEER_SCENARIO_PRESETS: Record<EngineerScenarioPresetId, EngineerScenarioPreset> = {
  apartment: {
    id: 'apartment',
    titleUk: 'Квартира (Резерв)',
    titleRu: 'Квартира (Резерв)',
    subtitleUk: 'Wi-Fi, освітлення, котел, холодильник, ноутбук + мікрохвильова/чайник',
    subtitleRu: 'Wi-Fi, свет, котёл, холодильник, ноутбук + микроволновка/чайник',
    phases: 1,
    autonomyHours: 8,
    continuous: {
      wifi_router: { qty: 1, hours: 8 },
      onu_gpon: { qty: 1, hours: 8 },
      phone_charger: { qty: 2, hours: 2 },
      laptop_office: { qty: 1, hours: 6 },
      led_flat: { qty: 1, hours: 6 },
      fridge_inverter: { qty: 1, hours: 8 },
      gas_boiler: { qty: 1, hours: 8 },
    },
    shortCycles: {
      kettle: 2,
      microwave: 2,
      coffee_machine: 2,
    },
  },
  house_essential: {
    id: 'house_essential',
    titleUk: 'Будинок (Автономія)',
    titleRu: 'Дом (Автономия)',
    subtitleUk: 'Опалення, свердловина, холодильник + морозильник, охорона, роутер, побут',
    subtitleRu: 'Отопление, скважина, холодильник + морозильник, охрана, роутер, быт',
    phases: 1,
    autonomyHours: 10,
    continuous: {
      wifi_router: { qty: 1, hours: 10 },
      onu_gpon: { qty: 1, hours: 10 },
      phone_charger: { qty: 2, hours: 2 },
      laptop_office: { qty: 1, hours: 6 },
      led_house: { qty: 1, hours: 6 },
      fridge_standard: { qty: 1, hours: 10 },
      freezer: { qty: 1, hours: 10 },
      gas_boiler: { qty: 1, hours: 10 },
      circ_pump: { qty: 1, hours: 10 },
      well_pump: { qty: 1, hours: 1.5 },
      cctv_alarm: { qty: 1, hours: 10 },
      gate_auto: { qty: 1, hours: 10 },
    },
    shortCycles: {
      kettle: 3,
      microwave: 2,
      coffee_machine: 2,
      induction_zone: 1,
    },
  },
  house_comfort: {
    id: 'house_comfort',
    titleUk: 'Будинок 3Ф (Повний комфорт)',
    titleRu: 'Дом 3Ф (Полный комфорт)',
    subtitleUk: 'Усе перелічене + кондиціонер, бойлер, пральна або посудомийна машина',
    subtitleRu: 'Всё выше + кондиционер, бойлер, стиральная или посудомоечная машина',
    phases: 3,
    autonomyHours: 12,
    continuous: {
      wifi_router: { qty: 1, hours: 12 },
      onu_gpon: { qty: 1, hours: 12 },
      phone_charger: { qty: 3, hours: 2 },
      laptop_office: { qty: 2, hours: 8 },
      tv_led: { qty: 1, hours: 5 },
      led_house: { qty: 1, hours: 7 },
      fridge_standard: { qty: 1, hours: 12 },
      freezer: { qty: 1, hours: 12 },
      gas_boiler: { qty: 1, hours: 12 },
      circ_pump: { qty: 2, hours: 12 },
      well_pump: { qty: 1, hours: 2 },
      ac_inverter: { qty: 1, hours: 5 },
      cctv_alarm: { qty: 1, hours: 12 },
      gate_auto: { qty: 1, hours: 12 },
    },
    shortCycles: {
      kettle: 4,
      microwave: 3,
      coffee_machine: 3,
      induction_zone: 2,
      water_boiler: 1,
      washing_machine: 1,
    },
  },
  office: {
    id: 'office',
    titleUk: 'Офіс / Кабінет',
    titleRu: 'Офис / Кабинет',
    subtitleUk: 'Робочі місця, ПК, інтернет, відеонагляд, освітлення, кава, кондиціонер',
    subtitleRu: 'Рабочие места, ПК, интернет, видеонаблюдение, свет, кофе, кондиционер',
    phases: 3,
    autonomyHours: 8,
    continuous: {
      wifi_router: { qty: 2, hours: 8 },
      onu_gpon: { qty: 1, hours: 8 },
      laptop_office: { qty: 4, hours: 8 },
      desktop_pc: { qty: 2, hours: 8 },
      led_house: { qty: 1, hours: 8 },
      fridge_inverter: { qty: 1, hours: 8 },
      ac_inverter: { qty: 1, hours: 5 },
      cctv_alarm: { qty: 1, hours: 8 },
    },
    shortCycles: {
      kettle: 4,
      coffee_machine: 6,
      microwave: 4,
    },
  },
};

export interface EngineerLoadCalcInput {
  phases: 1 | 3;
  autonomyHours: number;
  continuousSelections: EngineerContinuousSelection[];
  shortCycleSelections: EngineerShortCycleSelection[];
  concurrentHeavyCount?: 1 | 2;
  usdUahRate: number | null;
  products: Product[];
}

export interface EngineerLoadCalcResult {
  phases: 1 | 3;
  recommendedPhases: 1 | 3;
  autonomyHours: number;
  continuousWh: number;
  shortCycleWh: number;
  inverterIdleRateWhPerHour: number;
  inverterIdleWh: number;
  totalEnergyNeededWh: number;
  totalEnergyNeededKwh: number;
  steadyContinuousNominalW: number;
  peakHeavyDrawW: number;
  simultaneousPeakW: number;
  maxInductiveSurgeW: number;
  recommendedInverterKw: number;
  phaseBalanceWarning: boolean;
  recommendedBatteryTier: EngineerBatteryTier;
  allBatteryTiers: EngineerBatteryTier[];
  matchedInverter: Product | null;
  matchedBattery: Product | null;
  matchedBatteryModules: number;
  matchedKit: Product | null;
  estimatedEquipmentUsd: number;
  estimatedEquipmentUah: number | null;
  activeContinuousCount: number;
  activeShortCycleCount: number;
}

const CONTINUOUS_MAP = new Map<string, ContinuousApplianceSpec>(
  ENGINEER_CONTINUOUS_APPLIANCES.map((a) => [a.id, a]),
);
const SHORT_CYCLE_MAP = new Map<string, ShortCycleApplianceSpec>(
  ENGINEER_SHORT_CYCLE_APPLIANCES.map((a) => [a.id, a]),
);

export function calculateEngineerLoadBudget(input: EngineerLoadCalcInput): EngineerLoadCalcResult {
  const safeHours = Number.isFinite(input.autonomyHours)
    ? Math.max(1, Math.min(48, Math.round(input.autonomyHours)))
    : 8;

  let continuousWh = 0;
  let steadyContinuousNominalW = 0;
  let steadyPeakNominalW = 0;
  let maxInductiveSurgeW = 0;
  let activeContinuousCount = 0;

  for (const sel of input.continuousSelections) {
    const spec = CONTINUOUS_MAP.get(sel.id);
    if (!spec || sel.qty <= 0 || sel.hours <= 0) continue;
    activeContinuousCount += 1;
    const boundedHours = Math.min(48, sel.hours);
    continuousWh += spec.avgWhPerHour * sel.qty * boundedHours;
    // Use avgWhPerHour for average continuous energy draw display
    steadyContinuousNominalW += spec.avgWhPerHour * sel.qty;
    // Excel engineer rule: check inverter capacity using nominal/peak power
    steadyPeakNominalW += spec.nominalW * sel.qty;
    maxInductiveSurgeW = Math.max(maxInductiveSurgeW, spec.peakW);
  }

  let shortCycleWh = 0;
  let activeShortCycleCount = 0;
  const activeShortPeaks: number[] = [];

  for (const sel of input.shortCycleSelections) {
    const spec = SHORT_CYCLE_MAP.get(sel.id);
    if (!spec || sel.cycles <= 0) continue;
    activeShortCycleCount += 1;
    shortCycleWh += spec.whPerCycle * sel.cycles;
    activeShortPeaks.push(spec.peakW);
  }

  activeShortPeaks.sort((a, b) => b - a);
  const heavyConcurrency = input.concurrentHeavyCount ?? 1;
  const concurrentShortW =
    activeShortPeaks.length === 0
      ? 0
      : heavyConcurrency === 2
        ? (activeShortPeaks[0] ?? 0) + (activeShortPeaks[1] ?? 0)
        : (activeShortPeaks[0] ?? 0);

  const simultaneousBaseW = Math.round(steadyPeakNominalW * 0.75 + concurrentShortW);
  const simultaneousPeakW = Math.max(
    simultaneousBaseW,
    Math.round(steadyPeakNominalW * 0.65 + maxInductiveSurgeW),
  );

  // Engineer rule:
  // <= 5500W + 1 phase -> 6 kW (1Ф)
  // > 5500W OR 3 phases OR concurrent heavy appliances -> 10 kW (3Ф) (up to 15/20 kW if extreme)
  const needsThreePhaseUpgrade =
    input.phases === 3 || simultaneousBaseW > ENGINEER_INVERTER_SINGLE_PHASE_LIMIT_W;
  const recommendedPhases: 1 | 3 = needsThreePhaseUpgrade ? 3 : 1;

  let recommendedInverterKw = recommendedPhases === 1 ? 6 : 10;
  if (simultaneousBaseW > 9500) {
    recommendedInverterKw = simultaneousBaseW > 14000 ? 20 : 15;
  }

  const inverterIdleRateWhPerHour = INVERTER_IDLE_WH_PER_HOUR[recommendedPhases];
  const inverterIdleWh = inverterIdleRateWhPerHour * safeHours;

  const totalEnergyNeededWh = Math.round(continuousWh + shortCycleWh + inverterIdleWh);
  const totalEnergyNeededKwh = Math.round((totalEnergyNeededWh / 1000) * 100) / 100;

  const recommendedBatteryTier =
    ENGINEER_BATTERY_TIERS.find((tier) => tier.usableWh >= totalEnergyNeededWh) ??
    ENGINEER_BATTERY_TIERS[ENGINEER_BATTERY_TIERS.length - 1];

  const phaseBalanceWarning =
    recommendedPhases === 3 &&
    (concurrentShortW >= 1800 || maxInductiveSurgeW >= 1800 || recommendedInverterKw === 10);

  // Catalog matching: pick visible inverter, same-brand/voltage compatible battery modules, and matching backup kit
  const visibleProducts = input.products.filter(isProductVisible);
  const batteryPool = visibleProducts.filter(isBatteryModule);

  const inverters = visibleProducts
    .filter((p) => p.cat === 'inverters' && p.price > 0)
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 0,
      phases: parseInverterPhases(p),
      hybrid: isHybridInverter(p),
      hasCompatBat: hasCompatibleBattery(p, batteryPool),
    }))
    .filter((x) => x.kw >= recommendedInverterKw * 0.85)
    .sort((a, b) => {
      if (a.hybrid !== b.hybrid) return a.hybrid ? -1 : 1;
      if (a.hasCompatBat !== b.hasCompatBat) return a.hasCompatBat ? -1 : 1;
      const aPhaseScore = a.phases === recommendedPhases ? 2 : a.phases === null ? 1 : 0;
      const bPhaseScore = b.phases === recommendedPhases ? 2 : b.phases === null ? 1 : 0;
      if (aPhaseScore !== bPhaseScore) return bPhaseScore - aPhaseScore;
      const diff = Math.abs(a.kw - recommendedInverterKw) - Math.abs(b.kw - recommendedInverterKw);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const matchedInverter = inverters[0]?.p ?? null;

  const compatibleBatteries = matchedInverter
    ? batteryPool.filter((b) => checkInverterBatteryCompatibility(matchedInverter, b).compatible)
    : batteryPool;

  const batteries = compatibleBatteries
    .map((p) => ({
      p,
      kwh: parseBatteryKwh(p),
      stackOnly: isStackableBduBattery(p),
    }))
    .sort((a, b) => {
      if (a.stackOnly !== b.stackOnly) return a.stackOnly ? 1 : -1;
      const targetMod = recommendedBatteryTier.nominalKwh >= 15 ? 15 : 5.12;
      const diff = Math.abs(a.kwh - targetMod) - Math.abs(b.kwh - targetMod);
      if (Math.abs(diff) > 0.6) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const matchedBattery = batteries[0]?.p ?? null;
  const matchedBatteryModules = matchedBattery
    ? Math.max(1, Math.min(8, Math.ceil((recommendedBatteryTier.nominalKwh - 0.3) / Math.max(4.5, parseBatteryKwh(matchedBattery)))))
    : 1;

  const invBrandNorm = matchedInverter ? normalizeEquipmentBrand(matchedInverter.brand) : '';
  const kits = visibleProducts
    .filter((p) => (p.isKit || p.cat === 'kits') && p.price > 0 && !isFullSolarKit(p))
    .filter((p) => !invBrandNorm || normalizeEquipmentBrand(p.brand) === invBrandNorm)
    .filter((p) => {
      const kp = parseInverterPhases(p);
      return kp === null || kp === recommendedPhases;
    })
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 6,
      kwh: parseBatteryKwh(p),
    }))
    .filter(
      (k) =>
        Math.abs(k.kw - recommendedInverterKw) <= 2 &&
        Math.abs(k.kwh - recommendedBatteryTier.nominalKwh) <= 4,
    )
    .sort((a, b) => {
      const aScore =
        Math.abs(a.kw - recommendedInverterKw) * 2 +
        Math.abs(a.kwh - recommendedBatteryTier.nominalKwh);
      const bScore =
        Math.abs(b.kw - recommendedInverterKw) * 2 +
        Math.abs(b.kwh - recommendedBatteryTier.nominalKwh);
      return aScore - bScore;
    });

  const matchedKit = kits[0]?.p ?? null;

  // Approximate main equipment only (installation work & accessories priced after on-site specialist visit)
  const hardwareUsd =
    (matchedInverter?.price ?? recommendedInverterKw * 195) +
    (matchedBattery ? matchedBattery.price * matchedBatteryModules : Math.round(recommendedBatteryTier.nominalKwh * 185));
  const estimatedEquipmentUsd =
    matchedKit &&
    Math.abs((extractProductPowerKw(matchedKit) ?? 0) - recommendedInverterKw) <= 2 &&
    Math.abs(parseBatteryKwh(matchedKit) - recommendedBatteryTier.nominalKwh) <= 3
      ? matchedKit.price
      : Math.round(hardwareUsd);

  const rate = input.usdUahRate && Number.isFinite(input.usdUahRate) && input.usdUahRate > 0 ? input.usdUahRate : null;
  const estimatedEquipmentUah = rate ? Math.round(estimatedEquipmentUsd * rate) : null;

  return {
    phases: input.phases,
    recommendedPhases,
    autonomyHours: safeHours,
    continuousWh: Math.round(continuousWh),
    shortCycleWh: Math.round(shortCycleWh),
    inverterIdleRateWhPerHour,
    inverterIdleWh,
    totalEnergyNeededWh,
    totalEnergyNeededKwh,
    steadyContinuousNominalW: Math.round(steadyContinuousNominalW),
    peakHeavyDrawW: Math.round(concurrentShortW),
    simultaneousPeakW,
    maxInductiveSurgeW,
    recommendedInverterKw,
    phaseBalanceWarning,
    recommendedBatteryTier,
    allBatteryTiers: [...ENGINEER_BATTERY_TIERS],
    matchedInverter,
    matchedBattery,
    matchedBatteryModules,
    matchedKit,
    estimatedEquipmentUsd,
    estimatedEquipmentUah,
    activeContinuousCount,
    activeShortCycleCount,
  };
}
