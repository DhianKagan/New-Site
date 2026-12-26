import type { Product } from '../types.ts';
import {
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  extractProductPowerKw,
  isBatteryModule,
  isHighVoltageBatteryOrInverter,
  isHybridInverter,
  isProductVisible,
  LIFEPO4_BENCHMARK_USD_PER_KWH,
  LIFEPO4_USABLE_FACTOR,
  matchConstructorEquipment,
  parseBatteryKwh,
  parseInverterPhases,
  parsePanelWatts,
  PAYBACK_POWER_TIERS,
} from './calculators.ts';
import {
  checkInverterBatteryCompatibility,
  getEquipmentVoltageClass,
  type EquipmentVoltageClass,
  type IncompatibilityReason,
} from './productSpecs.ts';
import {
  ENGINEER_CONTINUOUS_APPLIANCES,
  ENGINEER_SCENARIO_PRESETS,
  ENGINEER_SHORT_CYCLE_APPLIANCES,
} from './engineerLoads.ts';

export type FacilityMode3D = 'home' | 'warehouse';
export type Season3D = 'winter' | 'spring' | 'summer' | 'autumn';
export type SystemNode3DId =
  | 'panels'
  | 'inverter'
  | 'battery'
  | 'shield'
  | 'grid'
  | 'facility';

export interface System3DConfig {
  facilityMode: FacilityMode3D;
  includeInverter: boolean;
  includeBattery: boolean;
  includePanels: boolean;
  phases: 1 | 3;
  recommendedInverterKw: number;
  recommendedBatteryKwh: number;
  batteryModules: number;
  recommendedPanelsKw: number;
  panelsCount: number;
  panelWatts: number;
  monthlyKwh: number;
  tariffUah: number;
  outageHours: number;
  totalCostUah: number;
  matchedInverter: Product | null;
  matchedBattery: Product | null;
  matchedPanel: Product | null;
  matchedKit: Product | null;
}

export interface FacilityLoadItem {
  id: string;
  facility: FacilityMode3D;
  category: string;
  nameUk: string;
  nameRu: string;
  sourceRefUk: string;
  sourceRefRu: string;
  nominalW: number;
  peakW: number;
  avgWhPerHour: number;
  defaultQty: number;
  maxQty: number;
  defaultHoursPerDay: number;
  critical: boolean;
  inductiveSurge: boolean;
  breakerLabel: string;
  breakerAmps: number;
  cableSpec: string;
  climateSeasonWeight: 'heating' | 'cooling' | 'lighting' | 'flat';
  /** 24-hour activity profile weight (0..1) */
  hourlyWeights: readonly number[];
}

export interface ActiveFacilityLoadState {
  id: string;
  enabled: boolean;
  qty: number;
  hoursPerDay: number;
}

export type ShieldElementId = 'dc_pv_spd' | 'dc_bat_fuse' | 'ac_in_ats' | 'ac_load_groups';

export interface ProtectionElementSpec {
  id: ShieldElementId;
  group: 'dc_pv' | 'dc_bat' | 'ac_in' | 'ac_load';
  titleUk: string;
  titleRu: string;
  rating: string;
  cableSpec: string;
  purposeUk: string;
  purposeRu: string;
  active: boolean;
  colorHex: string;
}

export interface SeasonProfile3D {
  id: Season3D;
  labelUk: string;
  labelRu: string;
  monthsUk: string;
  monthsRu: string;
  /** Odesa PVGIS seasonal daily specific yield (kWh per 1 kWp) */
  dailyYieldPerKw: number;
  sunriseHour: number;
  sunsetHour: number;
  peakSunElevationDeg: number;
  tempDayC: number;
  tempNightC: number;
  heatingMultiplier: number;
  coolingMultiplier: number;
  lightingMultiplier: number;
  skyZenithHex: string;
  skyHorizonHex: string;
  groundTintHex: string;
  ambientSunHex: string;
}

export const SEASON_PROFILES_3D: Record<Season3D, SeasonProfile3D> = {
  winter: {
    id: 'winter',
    labelUk: 'Зима',
    labelRu: 'Зима',
    monthsUk: 'Грудень – Лютий',
    monthsRu: 'Декабрь – Февраль',
    dailyYieldPerKw: 1.45,
    sunriseHour: 7.7,
    sunsetHour: 16.3,
    peakSunElevationDeg: 21,
    tempDayC: 2,
    tempNightC: -4,
    heatingMultiplier: 1.28,
    coolingMultiplier: 0.25,
    lightingMultiplier: 1.32,
    skyZenithHex: '#4b6c94',
    skyHorizonHex: '#cbd9e8',
    groundTintHex: '#d9e3ee',
    ambientSunHex: '#dbeafe',
  },
  spring: {
    id: 'spring',
    labelUk: 'Весна',
    labelRu: 'Весна',
    monthsUk: 'Березень – Травень',
    monthsRu: 'Март – Май',
    dailyYieldPerKw: 3.95,
    sunriseHour: 6.0,
    sunsetHour: 19.3,
    peakSunElevationDeg: 49,
    tempDayC: 16,
    tempNightC: 8,
    heatingMultiplier: 0.65,
    coolingMultiplier: 0.55,
    lightingMultiplier: 0.92,
    skyZenithHex: '#1f64b5',
    skyHorizonHex: '#a5d4f7',
    groundTintHex: '#3c6e3b',
    ambientSunHex: '#fff7d6',
  },
  summer: {
    id: 'summer',
    labelUk: 'Літо',
    labelRu: 'Лето',
    monthsUk: 'Червень – Серпень',
    monthsRu: 'Июнь – Август',
    dailyYieldPerKw: 5.1,
    sunriseHour: 5.1,
    sunsetHour: 20.8,
    peakSunElevationDeg: 66,
    tempDayC: 30,
    tempNightC: 20,
    heatingMultiplier: 0.2,
    coolingMultiplier: 1.35,
    lightingMultiplier: 0.72,
    skyZenithHex: '#0f4fa3',
    skyHorizonHex: '#8bc8f8',
    groundTintHex: '#4f7a38',
    ambientSunHex: '#fef08a',
  },
  autumn: {
    id: 'autumn',
    labelUk: 'Осінь',
    labelRu: 'Осень',
    monthsUk: 'Вересень – Листопад',
    monthsRu: 'Сентябрь – Ноябрь',
    dailyYieldPerKw: 3.05,
    sunriseHour: 6.6,
    sunsetHour: 17.8,
    peakSunElevationDeg: 38,
    tempDayC: 12,
    tempNightC: 5,
    heatingMultiplier: 0.88,
    coolingMultiplier: 0.4,
    lightingMultiplier: 1.1,
    skyZenithHex: '#2c64a8',
    skyHorizonHex: '#d9ccb8',
    groundTintHex: '#8b6d38',
    ambientSunHex: '#fde68a',
  },
};

// Standardized 24-hour shape vectors (00:00 -> 23:00)
const PROFILE_24H_FLAT: readonly number[] = new Array(24).fill(1);
const PROFILE_24H_EVENING_LIGHTS: readonly number[] = [
  0.5, 0.25, 0.15, 0.15, 0.2, 0.4, 0.65, 0.55, 0.25, 0.15, 0.15, 0.15,
  0.15, 0.15, 0.2, 0.3, 0.55, 0.85, 1.0, 1.0, 1.0, 0.95, 0.8, 0.65,
];
const PROFILE_24H_DAY_WORK: readonly number[] = [
  0.2, 0.15, 0.15, 0.15, 0.15, 0.25, 0.45, 0.75, 0.95, 1.0, 1.0, 0.95,
  0.85, 0.95, 1.0, 1.0, 0.95, 0.85, 0.6, 0.4, 0.3, 0.25, 0.2, 0.2,
];
const PROFILE_24H_MORNING_EVENING: readonly number[] = [
  0.15, 0.1, 0.1, 0.1, 0.1, 0.2, 0.65, 0.95, 0.85, 0.45, 0.35, 0.4,
  0.55, 0.45, 0.35, 0.45, 0.65, 0.9, 1.0, 1.0, 0.85, 0.65, 0.4, 0.2,
];
const PROFILE_24H_MIDDAY_COOL: readonly number[] = [
  0.25, 0.2, 0.2, 0.2, 0.2, 0.25, 0.35, 0.45, 0.6, 0.75, 0.88, 0.95,
  1.0, 1.0, 1.0, 0.98, 0.92, 0.85, 0.72, 0.6, 0.48, 0.38, 0.32, 0.28,
];

function findContinuousSpec(id: string) {
  return ENGINEER_CONTINUOUS_APPLIANCES.find((a) => a.id === id)!;
}

function findShortSpec(id: string) {
  return ENGINEER_SHORT_CYCLE_APPLIANCES.find((a) => a.id === id)!;
}

/**
 * Home appliances strictly grounded in ENGINEER_CONTINUOUS_APPLIANCES and
 * ENGINEER_SHORT_CYCLE_APPLIANCES from /src/lib/engineerLoads.ts
 */
export const HOME_3D_LOADS: readonly FacilityLoadItem[] = (() => {
  const wifi = findContinuousSpec('wifi_router');
  const onu = findContinuousSpec('onu_gpon');
  const led = findContinuousSpec('led_house');
  const fridge = findContinuousSpec('fridge_standard');
  const freezer = findContinuousSpec('freezer');
  const boiler = findContinuousSpec('gas_boiler');
  const circ = findContinuousSpec('circ_pump');
  const well = findContinuousSpec('well_pump');
  const ac = findContinuousSpec('ac_inverter');
  const laptop = findContinuousSpec('laptop_office');
  const cctv = findContinuousSpec('cctv_alarm');
  const kettle = findShortSpec('kettle');
  const induction = findShortSpec('induction_zone');
  const waterBoiler = findShortSpec('water_boiler');
  const washing = findShortSpec('washing_machine');

  const housePreset = ENGINEER_SCENARIO_PRESETS.house_comfort;

  return [
    {
      id: 'home_comm',
      facility: 'home',
      category: 'Звʼязок та оптика',
      nameUk: `${wifi.nameUk} + ${onu.nameUk}`,
      nameRu: `${wifi.nameRu} + ${onu.nameRu}`,
      sourceRefUk: 'Інженерна таблиця · Звʼязок (10+5 Вт)',
      sourceRefRu: 'Инженерная таблица · Связь (10+5 Вт)',
      nominalW: wifi.nominalW + onu.nominalW,
      peakW: wifi.peakW + onu.peakW,
      avgWhPerHour: wifi.avgWhPerHour + onu.avgWhPerHour,
      defaultQty: 1,
      maxQty: 3,
      defaultHoursPerDay: 24,
      critical: true,
      inductiveSurge: false,
      breakerLabel: 'QF1 · B6',
      breakerAmps: 6,
      cableSpec: 'ВВГнг 3×1.5 мм²',
      climateSeasonWeight: 'flat',
      hourlyWeights: PROFILE_24H_FLAT,
    },
    {
      id: 'home_heating',
      facility: 'home',
      category: 'Опалення',
      nameUk: `${boiler.nameUk} + ${circ.nameUk}`,
      nameRu: `${boiler.nameRu} + ${circ.nameRu}`,
      sourceRefUk: 'Інженерна таблиця · Опалення (78+60 Вт·год/год)',
      sourceRefRu: 'Инженерная таблица · Отопление (78+60 Вт·ч/ч)',
      nominalW: boiler.nominalW + circ.nominalW,
      peakW: boiler.peakW + circ.peakW,
      avgWhPerHour: boiler.avgWhPerHour + circ.avgWhPerHour,
      defaultQty: 1,
      maxQty: 3,
      defaultHoursPerDay: housePreset.continuous.gas_boiler?.hours ?? 12,
      critical: true,
      inductiveSurge: true,
      breakerLabel: 'QF2 · C10 + ПЗВ',
      breakerAmps: 10,
      cableSpec: 'ВВГнг 3×2.5 мм²',
      climateSeasonWeight: 'heating',
      hourlyWeights: PROFILE_24H_FLAT,
    },
    {
      id: 'home_cold',
      facility: 'home',
      category: 'Холод',
      nameUk: `${fridge.nameUk} + ${freezer.nameUk}`,
      nameRu: `${fridge.nameRu} + ${freezer.nameRu}`,
      sourceRefUk: 'Інженерна таблиця · Холод (53+43 Вт·год/год)',
      sourceRefRu: 'Инженерная таблица · Холод (53+43 Вт·ч/ч)',
      nominalW: fridge.nominalW + freezer.nominalW,
      peakW: fridge.peakW + freezer.peakW,
      avgWhPerHour: fridge.avgWhPerHour + freezer.avgWhPerHour,
      defaultQty: 1,
      maxQty: 3,
      defaultHoursPerDay: 24,
      critical: true,
      inductiveSurge: true,
      breakerLabel: 'QF3 · C16',
      breakerAmps: 16,
      cableSpec: 'ВВГнг 3×2.5 мм²',
      climateSeasonWeight: 'cooling',
      hourlyWeights: PROFILE_24H_FLAT,
    },
    {
      id: 'home_well_pump',
      facility: 'home',
      category: 'Водопостачання',
      nameUk: well.nameUk,
      nameRu: well.nameRu,
      sourceRefUk: 'Інженерна таблиця · Вода (ном. 800 Вт / пуск 2000 Вт)',
      sourceRefRu: 'Инженерная таблица · Вода (ном. 800 Вт / пуск 2000 Вт)',
      nominalW: well.nominalW,
      peakW: well.peakW,
      avgWhPerHour: well.avgWhPerHour,
      defaultQty: housePreset.continuous.well_pump?.qty ?? 1,
      maxQty: 2,
      defaultHoursPerDay: 3,
      critical: true,
      inductiveSurge: true,
      breakerLabel: 'QF4 · C16 + ПЗВ',
      breakerAmps: 16,
      cableSpec: 'ВВГнг 3×2.5 мм²',
      climateSeasonWeight: 'flat',
      hourlyWeights: PROFILE_24H_MORNING_EVENING,
    },
    {
      id: 'home_lighting',
      facility: 'home',
      category: 'Освітлення та охорона',
      nameUk: `${led.nameUk} + ${cctv.nameUk}`,
      nameRu: `${led.nameRu} + ${cctv.nameRu}`,
      sourceRefUk: 'Інженерна таблиця · Світло і CCTV (120+45 Вт)',
      sourceRefRu: 'Инженерная таблица · Свет и CCTV (120+45 Вт)',
      nominalW: led.nominalW + cctv.nominalW,
      peakW: led.peakW + cctv.peakW,
      avgWhPerHour: led.avgWhPerHour + cctv.avgWhPerHour,
      defaultQty: 1,
      maxQty: 3,
      defaultHoursPerDay: 10,
      critical: true,
      inductiveSurge: false,
      breakerLabel: 'QF5 · B10',
      breakerAmps: 10,
      cableSpec: 'ВВГнг 3×1.5 мм²',
      climateSeasonWeight: 'lighting',
      hourlyWeights: PROFILE_24H_EVENING_LIGHTS,
    },
    {
      id: 'home_office',
      facility: 'home',
      category: 'Офіс і побут',
      nameUk: `${laptop.nameUk} + ТВ/мультимедіа`,
      nameRu: `${laptop.nameRu} + ТВ/мультимедиа`,
      sourceRefUk: 'Інженерна таблиця · Офіс (45+95 Вт·год/год)',
      sourceRefRu: 'Инженерная таблица · Офис (45+95 Вт·ч/ч)',
      nominalW: laptop.nominalW + 100,
      peakW: laptop.peakW + 130,
      avgWhPerHour: laptop.avgWhPerHour + 95,
      defaultQty: 1,
      maxQty: 4,
      defaultHoursPerDay: 8,
      critical: false,
      inductiveSurge: false,
      breakerLabel: 'QF6 · C16',
      breakerAmps: 16,
      cableSpec: 'ВВГнг 3×2.5 мм²',
      climateSeasonWeight: 'flat',
      hourlyWeights: PROFILE_24H_DAY_WORK,
    },
    {
      id: 'home_climate',
      facility: 'home',
      category: 'Клімат',
      nameUk: ac.nameUk,
      nameRu: ac.nameRu,
      sourceRefUk: 'Інженерна таблиця · Клімат (900 Вт ном. / 500 Вт·год/год)',
      sourceRefRu: 'Инженерная таблица · Климат (900 Вт ном. / 500 Вт·ч/ч)',
      nominalW: ac.nominalW,
      peakW: ac.peakW,
      avgWhPerHour: ac.avgWhPerHour,
      defaultQty: housePreset.continuous.ac_inverter?.qty ?? 1,
      maxQty: 4,
      defaultHoursPerDay: housePreset.continuous.ac_inverter?.hours ?? 6,
      critical: false,
      inductiveSurge: false,
      breakerLabel: 'QF7 · C16',
      breakerAmps: 16,
      cableSpec: 'ВВГнг 3×2.5 мм²',
      climateSeasonWeight: 'cooling',
      hourlyWeights: PROFILE_24H_MIDDAY_COOL,
    },
    {
      id: 'home_kitchen_heavy',
      facility: 'home',
      category: 'Кухня та нагрів',
      nameUk: `${kettle.nameUk}, ${induction.nameUk}, ${waterBoiler.nameUk}, ${washing.nameUk}`,
      nameRu: `${kettle.nameRu}, ${induction.nameRu}, ${waterBoiler.nameRu}, ${washing.nameRu}`,
      sourceRefUk: 'Інженерна таблиця · Кухня/Бойлер (пік до 2.2 кВт/прилад)',
      sourceRefRu: 'Инженерная таблица · Кухня/Бойлер (пик до 2.2 кВт/прибор)',
      nominalW: 1800,
      peakW: 2200,
      avgWhPerHour: Math.round((kettle.whPerCycle * 3 + induction.whPerCycle * 2 + waterBoiler.whPerCycle + washing.whPerCycle) / 6),
      defaultQty: 1,
      maxQty: 3,
      defaultHoursPerDay: 4,
      critical: false,
      inductiveSurge: false,
      breakerLabel: 'QF8 · C25 + ПЗВ',
      breakerAmps: 25,
      cableSpec: 'ВВГнг 3×4.0 мм²',
      climateSeasonWeight: 'flat',
      hourlyWeights: PROFILE_24H_MORNING_EVENING,
    },
  ];
})();

/**
 * Typical Business Object loads: Logistics / Cold-Storage Warehouse ("Склад")
 */
export const WAREHOUSE_3D_LOADS: readonly FacilityLoadItem[] = [
  {
    id: 'wh_server_wms',
    facility: 'warehouse',
    category: 'Серверна та WMS',
    nameUk: 'Серверна стійка, роутери, WMS-термінали, принтери ТТН',
    nameRu: 'Серверная стойка, роутеры, WMS-терминалы, принтеры ТТН',
    sourceRefUk: 'Типовий склад · ІТ та звʼязок (24/7)',
    sourceRefRu: 'Типовый склад · ИТ и связь (24/7)',
    nominalW: 750,
    peakW: 1050,
    avgWhPerHour: 650,
    defaultQty: 1,
    maxQty: 4,
    defaultHoursPerDay: 24,
    critical: true,
    inductiveSurge: false,
    breakerLabel: 'QF1 · C16 UPS',
    breakerAmps: 16,
    cableSpec: 'ВВГнг 3×2.5 мм²',
    climateSeasonWeight: 'flat',
    hourlyWeights: PROFILE_24H_FLAT,
  },
  {
    id: 'wh_cctv_access',
    facility: 'warehouse',
    category: 'Безпека та СКУД',
    nameUk: 'Відеонагляд (16 IP-камер NVR), сигналізація, СКУД прохідної',
    nameRu: 'Видеонаблюдение (16 IP-камер NVR), сигнализация, СКУД проходной',
    sourceRefUk: 'Типовий склад · Охорона 24/7',
    sourceRefRu: 'Типовый склад · Охрана 24/7',
    nominalW: 260,
    peakW: 340,
    avgWhPerHour: 220,
    defaultQty: 1,
    maxQty: 3,
    defaultHoursPerDay: 24,
    critical: true,
    inductiveSurge: false,
    breakerLabel: 'QF2 · B10',
    breakerAmps: 10,
    cableSpec: 'ВВГнг 3×1.5 мм²',
    climateSeasonWeight: 'flat',
    hourlyWeights: PROFILE_24H_FLAT,
  },
  {
    id: 'wh_cold_room',
    facility: 'warehouse',
    category: 'Холодильна камера',
    nameUk: 'Холодильна / температурна камера (+2…+6 °C, компресор)',
    nameRu: 'Холодильная / температурная камера (+2…+6 °C, компрессор)',
    sourceRefUk: 'Типовий склад · Холод (ном. 3.2 кВт / пуск 7.2 кВт)',
    sourceRefRu: 'Типовый склад · Холод (ном. 3.2 кВт / пуск 7.2 кВт)',
    nominalW: 3200,
    peakW: 7200,
    avgWhPerHour: 1950,
    defaultQty: 1,
    maxQty: 4,
    defaultHoursPerDay: 24,
    critical: true,
    inductiveSurge: true,
    breakerLabel: 'QF3 · 3P C25',
    breakerAmps: 25,
    cableSpec: 'ВВГнг 5×4.0 мм²',
    climateSeasonWeight: 'cooling',
    hourlyWeights: PROFILE_24H_MIDDAY_COOL,
  },
  {
    id: 'wh_led_highbay',
    facility: 'warehouse',
    category: 'Освітлення ангару',
    nameUk: 'Промислове LED-освітлення стелажів (High-Bay 12×150 Вт)',
    nameRu: 'Промышленное LED-освещение стеллажей (High-Bay 12×150 Вт)',
    sourceRefUk: 'Типовий склад · Світло залу та рампи',
    sourceRefRu: 'Типовый склад · Свет зала и рампы',
    nominalW: 1800,
    peakW: 1950,
    avgWhPerHour: 1650,
    defaultQty: 1,
    maxQty: 6,
    defaultHoursPerDay: 12,
    critical: true,
    inductiveSurge: false,
    breakerLabel: 'QF4 · C16 × 2',
    breakerAmps: 16,
    cableSpec: 'ВВГнг 3×2.5 мм²',
    climateSeasonWeight: 'lighting',
    hourlyWeights: PROFILE_24H_DAY_WORK,
  },
  {
    id: 'wh_forklift_charger',
    facility: 'warehouse',
    category: 'Складська техніка',
    nameUk: 'Зарядна станція електронавантажувача / рокли (48 В)',
    nameRu: 'Зарядная станция электропогрузчика / рохли (48 В)',
    sourceRefUk: 'Типовий склад · Зарядка техніки',
    sourceRefRu: 'Типовый склад · Зарядка техники',
    nominalW: 2400,
    peakW: 2700,
    avgWhPerHour: 2200,
    defaultQty: 1,
    maxQty: 5,
    defaultHoursPerDay: 6,
    critical: false,
    inductiveSurge: false,
    breakerLabel: 'QF5 · C20',
    breakerAmps: 20,
    cableSpec: 'ВВГнг 3×4.0 мм²',
    climateSeasonWeight: 'flat',
    hourlyWeights: PROFILE_24H_DAY_WORK,
  },
  {
    id: 'wh_dock_gates',
    facility: 'warehouse',
    category: 'Ворота та рампа',
    nameUk: 'Секційні докові ворота з приводом + гідроборт/доквеллер',
    nameRu: 'Секционные доковые ворота с приводом + доквеллер',
    sourceRefUk: 'Типовий склад · Привод воріт (пуск 1.8 кВт)',
    sourceRefRu: 'Типовый склад · Привод ворот (пуск 1.8 кВт)',
    nominalW: 1100,
    peakW: 1850,
    avgWhPerHour: 320,
    defaultQty: 1,
    maxQty: 4,
    defaultHoursPerDay: 4,
    critical: true,
    inductiveSurge: true,
    breakerLabel: 'QF6 · C16',
    breakerAmps: 16,
    cableSpec: 'ВВГнг 3×2.5 мм²',
    climateSeasonWeight: 'flat',
    hourlyWeights: PROFILE_24H_DAY_WORK,
  },
  {
    id: 'wh_hvac_curtain',
    facility: 'warehouse',
    category: 'Клімат та завіса',
    nameUk: 'Вентиляція складу + теплова завіса воріт рампи',
    nameRu: 'Вентиляция склада + тепловая завеса ворот рампы',
    sourceRefUk: 'Типовий склад · Вентиляція/Опалення',
    sourceRefRu: 'Типовый склад · Вентиляция/Отопление',
    nominalW: 2800,
    peakW: 3200,
    avgWhPerHour: 2400,
    defaultQty: 1,
    maxQty: 4,
    defaultHoursPerDay: 8,
    critical: false,
    inductiveSurge: false,
    breakerLabel: 'QF7 · 3P C16',
    breakerAmps: 16,
    cableSpec: 'ВВГнг 5×2.5 мм²',
    climateSeasonWeight: 'heating',
    hourlyWeights: PROFILE_24H_DAY_WORK,
  },
  {
    id: 'wh_office_kitchen',
    facility: 'warehouse',
    category: 'Офіс та персонал',
    nameUk: 'Офіс логістів (ПК, 3 монітори), кавомашина, НВЧ, бойлер',
    nameRu: 'Офис логистов (ПК, 3 монитора), кофемашина, СВЧ, бойлер',
    sourceRefUk: 'Типовий склад · Побут персоналу',
    sourceRefRu: 'Типовый склад · Быт персонала',
    nominalW: 1600,
    peakW: 2400,
    avgWhPerHour: 950,
    defaultQty: 1,
    maxQty: 4,
    defaultHoursPerDay: 9,
    critical: false,
    inductiveSurge: false,
    breakerLabel: 'QF8 · C20 + ПЗВ',
    breakerAmps: 20,
    cableSpec: 'ВВГнг 3×4.0 мм²',
    climateSeasonWeight: 'flat',
    hourlyWeights: PROFILE_24H_DAY_WORK,
  },
];

export function getFacilityLoadsCatalog(facility: FacilityMode3D): readonly FacilityLoadItem[] {
  return facility === 'warehouse' ? WAREHOUSE_3D_LOADS : HOME_3D_LOADS;
}

export function createInitialLoadStates(
  facility: FacilityMode3D,
  monthlyKwh?: number,
): Record<string, ActiveFacilityLoadState> {
  const list = getFacilityLoadsCatalog(facility);
  // Scale default quantities gently if the calculated facility is much larger than baseline
  const baselineMonthly = facility === 'warehouse' ? 4200 : 650;
  const scaleFactor =
    monthlyKwh && Number.isFinite(monthlyKwh) && monthlyKwh > baselineMonthly * 1.8
      ? Math.min(3, Math.max(1, Math.round(monthlyKwh / baselineMonthly)))
      : 1;

  const states: Record<string, ActiveFacilityLoadState> = {};
  for (const item of list) {
    states[item.id] = {
      id: item.id,
      enabled: true,
      qty: Math.min(item.maxQty, item.defaultQty * (item.critical || scaleFactor <= 1 ? 1 : Math.min(2, scaleFactor))),
      hoursPerDay: item.defaultHoursPerDay,
    };
  }
  return states;
}

export function getSystemProtectionScheme(config: System3DConfig): ProtectionElementSpec[] {
  const isThreePhase = config.phases === 3;
  const invKw = Math.max(3, config.recommendedInverterKw || 6);
  const acCurrentPerPhase = Math.ceil((invKw * 1000) / (isThreePhase ? 3 * 230 : 230));
  const mainAcBreakerA =
    acCurrentPerPhase <= 16 ? 20 : acCurrentPerPhase <= 25 ? 32 : acCurrentPerPhase <= 32 ? 40 : acCurrentPerPhase <= 50 ? 63 : 80;
  const acCableSection =
    mainAcBreakerA <= 32 ? '6 мм²' : mainAcBreakerA <= 50 ? '10 мм²' : '16 мм²';
  const acWireLabel = isThreePhase ? `ВВГнг 5×${acCableSection}` : `ВВГнг 3×${acCableSection}`;

  const isHvBattery = invKw >= 15 || config.recommendedBatteryKwh >= 25;
  const batBreakerA = isHvBattery ? '40–63 A DC' : invKw >= 10 ? '200 A DC' : '125 A DC';
  const batCableSpec = isHvBattery ? 'DC 10 мм² + PE 10 мм²' : invKw >= 10 ? 'ПВ-3 50 мм² (±)' : 'ПВ-3 35 мм² (±)';

  const pvStrings = config.panelsCount > 14 ? 2 : 1;

  return [
    {
      id: 'dc_pv_spd',
      group: 'dc_pv',
      titleUk: 'Щит DC PV: Автомати та УЗІП 1000V',
      titleRu: 'Щит DC PV: Автоматы и УЗИП 1000V',
      rating: `${pvStrings} × 2P 25A DC + SPD Type II`,
      cableSpec: `Сонячний кабель H1Z2Z2-K 6 мм² (${pvStrings} стрінг${pvStrings > 1 ? 'и' : ''})`,
      purposeUk: 'Грозозахист панелей та відсікання високовольтної постійної напруги перед інвертором',
      purposeRu: 'Грозозащита панелей и отсечение высокого постоянного напряжения перед инвертором',
      active: config.includePanels,
      colorHex: '#f59e0b',
    },
    {
      id: 'dc_bat_fuse',
      group: 'dc_bat',
      titleUk: 'Силовий розʼєднувач АКБ + запобіжник',
      titleRu: 'Силовой разъединитель АКБ + предохранитель',
      rating: `${batBreakerA} MCCB / NH00`,
      cableSpec: `${batCableSpec} + CAN/RS485 BMS`,
      purposeUk: 'Захист шини LiFePO4 від короткого замикання та безпечне обслуговування модулів',
      purposeRu: 'Защита шины LiFePO4 от короткого замыкания и безопасное обслуживание модулей',
      active: config.includeBattery,
      colorHex: '#10b981',
    },
    {
      id: 'ac_in_ats',
      group: 'ac_in',
      titleUk: `Ввідний щит: Автомат, реле напруги, АВР (${config.phases}Ф)`,
      titleRu: `Вводной щит: Автомат, реле напряжения, АВР (${config.phases}Ф)`,
      rating: `${isThreePhase ? '3P' : '1P+N'} C${mainAcBreakerA} + Реле + I–0–II`,
      cableSpec: `${acWireLabel} + шина PE 10 мм²`,
      purposeUk: 'Захист від стрибків у зовнішній мережі, ручний байпас I–0–II та перехід на резерв < 10 мс',
      purposeRu: 'Защита от скачков во внешней сети, ручной байпас I–0–II и переход на резерв < 10 мс',
      active: config.includeInverter || config.includeBattery,
      colorHex: '#6366f1',
    },
    {
      id: 'ac_load_groups',
      group: 'ac_load',
      titleUk: 'Розподіл груп споживачів (ПЗВ + автомати)',
      titleRu: 'Распределение групп потребителей (УЗО + автоматы)',
      rating: 'ПЗВ 30 мА + B10 / C16 / C25',
      cableSpec: config.facilityMode === 'warehouse' ? 'ВВГнг 3×2.5 / 5×4.0 мм²' : 'ВВГнг 3×1.5 / 3×2.5 / 3×4.0 мм²',
      purposeUk: 'Селективний захист критичної групи (холод, котел/сервер) та силових ліній обʼєкта',
      purposeRu: 'Селективная защита критической группы (холод, котёл/сервер) и силовых линий объекта',
      active: true,
      colorHex: '#0284c7',
    },
  ];
}

export interface HourlySystemPoint {
  hour: number;
  pvKw: number;
  loadKw: number;
  criticalLoadKw: number;
  batteryFlowKw: number; // + charging, - discharging
  gridFlowKw: number; // + importing, - exporting
  batterySocPct: number;
}

export interface FacilitySimulationResult {
  facilityMode: FacilityMode3D;
  season: SeasonProfile3D;
  hourly: HourlySystemPoint[];
  selectedHourPoint: HourlySystemPoint;
  totalDailyLoadKwh: number;
  totalDailyPvKwh: number;
  peakSimultaneousLoadKw: number;
  peakSurgeKw: number;
  dailyGridImportKwh: number;
  dailySolarUsedKwh: number;
  dailyCoveragePct: number;
  dailySavingsUah: number;
  inverterLoadPct: number;
  autonomyHoursAtSelectedLoad: number;
  breakerWarning: boolean;
  loadBreakdown: Array<{
    item: FacilityLoadItem;
    enabled: boolean;
    qty: number;
    hoursPerDay: number;
    currentHourKw: number;
    dailyKwh: number;
  }>;
  seasonalSummary: Array<{
    season: Season3D;
    labelUk: string;
    labelRu: string;
    dailyPvKwh: number;
    dailyLoadKwh: number;
    coveragePct: number;
  }>;
}

function getClimateFactor(item: FacilityLoadItem, season: SeasonProfile3D): number {
  if (item.climateSeasonWeight === 'heating') return season.heatingMultiplier;
  if (item.climateSeasonWeight === 'cooling') return season.coolingMultiplier;
  if (item.climateSeasonWeight === 'lighting') return season.lightingMultiplier;
  return 1;
}

function computeHourlyPvFraction(hour: number, season: SeasonProfile3D): number {
  const span = season.sunsetHour - season.sunriseHour;
  if (span <= 0) return 0;
  const center = hour + 0.5;
  if (center <= season.sunriseHour || center >= season.sunsetHour) return 0;
  const phase = (center - season.sunriseHour) / span; // 0 -> 1
  return Math.pow(Math.sin(phase * Math.PI), 1.45);
}

function computeSeasonDailyMetrics(
  config: System3DConfig,
  season: SeasonProfile3D,
  catalog: readonly FacilityLoadItem[],
  loadStates: Record<string, ActiveFacilityLoadState>,
  blackout: boolean,
) {
  const pvKwPeak = config.includePanels ? Math.max(0, config.recommendedPanelsKw) : 0;
  const totalDailyPvKwh = Math.round(pvKwPeak * season.dailyYieldPerKw * 10) / 10;

  const rawPvCurve = Array.from({ length: 24 }, (_, h) => computeHourlyPvFraction(h, season));
  const rawPvSum = rawPvCurve.reduce((s, v) => s + v, 0) || 1;

  const batteryCapKwh = config.includeBattery ? Math.max(0, config.recommendedBatteryKwh) : 0;
  const usableMinSoc = 10;
  const maxSoc = 98;
  let socPct = config.includeBattery ? 72 : 0;

  let totalDailyLoadKwh = 0;
  let dailyGridImportKwh = 0;
  let dailySolarUsedKwh = 0;

  const hourly: HourlySystemPoint[] = [];

  for (let h = 0; h < 24; h++) {
    const pvKw = Math.round(((totalDailyPvKwh * rawPvCurve[h]) / rawPvSum) * 100) / 100;

    let hourTotalW = 0;
    let hourCriticalW = 0;

    for (const item of catalog) {
      const st = loadStates[item.id];
      if (!st || !st.enabled || st.qty <= 0 || st.hoursPerDay <= 0) continue;

      const avgDayShare = Math.min(1, st.hoursPerDay / 24);
      const profileSum = item.hourlyWeights.reduce((s, w) => s + w, 0) || 24;
      // Scale hourly draw so sum over 24h matches avgWhPerHour * qty * hoursPerDay * climateFactor
      const climate = getClimateFactor(item, season);
      const dailyWh = item.avgWhPerHour * st.qty * st.hoursPerDay * climate;
      const wThisHour = (dailyWh * item.hourlyWeights[h]) / profileSum;
      // Blend slightly toward active draw so hours/day makes visible peak difference
      const modulatedW = wThisHour * (0.85 + 0.15 * avgDayShare);

      hourTotalW += modulatedW;
      if (item.critical) {
        hourCriticalW += modulatedW;
      }
    }

    const totalLoadKw = Math.round((hourTotalW / 1000) * 100) / 100;
    const criticalLoadKw = Math.round((hourCriticalW / 1000) * 100) / 100;
    // During blackout, non-critical loads are shed if a battery/inverter is present
    const servedLoadKw = blackout ? criticalLoadKw : totalLoadKw;

    totalDailyLoadKwh += servedLoadKw;

    let batteryFlowKw = 0;
    let gridFlowKw = 0;

    if (config.includeBattery && batteryCapKwh > 0) {
      const headroomKwh = Math.max(0, ((maxSoc - socPct) / 100) * batteryCapKwh);
      const availableKwh = Math.max(0, ((socPct - usableMinSoc) / 100) * batteryCapKwh);
      const maxRateKw = Math.max(2.5, (config.recommendedInverterKw || 6) * 0.9);

      const netPv = pvKw - servedLoadKw;
      if (netPv >= 0) {
        // Surplus PV charges battery, remaining goes to grid export (unless blackout)
        const chargeKw = Math.min(netPv, headroomKwh / 0.95, maxRateKw);
        batteryFlowKw = Math.round(chargeKw * 100) / 100;
        socPct = Math.min(maxSoc, socPct + ((chargeKw * 0.95) / batteryCapKwh) * 100);
        if (!blackout) {
          gridFlowKw = -Math.round((netPv - chargeKw) * 100) / 100;
        }
        dailySolarUsedKwh += servedLoadKw + chargeKw;
      } else {
        const deficitKw = -netPv;
        const dischargeKw = Math.min(deficitKw, availableKwh * 0.94, maxRateKw);
        batteryFlowKw = -Math.round(dischargeKw * 100) / 100;
        socPct = Math.max(usableMinSoc, socPct - (dischargeKw / (batteryCapKwh * 0.94)) * 100);
        const remainingDeficit = Math.max(0, deficitKw - dischargeKw);
        gridFlowKw = blackout ? 0 : Math.round(remainingDeficit * 100) / 100;
        dailySolarUsedKwh += pvKw;
        dailyGridImportKwh += gridFlowKw;
      }
    } else {
      const netPv = pvKw - servedLoadKw;
      if (netPv >= 0) {
        gridFlowKw = blackout ? 0 : -Math.round(netPv * 100) / 100;
        dailySolarUsedKwh += servedLoadKw;
      } else {
        gridFlowKw = blackout ? 0 : Math.round(-netPv * 100) / 100;
        dailySolarUsedKwh += pvKw;
        dailyGridImportKwh += gridFlowKw;
      }
    }

    hourly.push({
      hour: h,
      pvKw,
      loadKw: servedLoadKw,
      criticalLoadKw,
      batteryFlowKw,
      gridFlowKw,
      batterySocPct: Math.round(socPct),
    });
  }

  const roundedLoad = Math.round(totalDailyLoadKwh * 10) / 10;
  const roundedPv = Math.round(totalDailyPvKwh * 10) / 10;
  const roundedSolarSelf = Math.round(Math.min(roundedLoad, dailySolarUsedKwh) * 10) / 10;
  const coveragePct =
    roundedLoad > 0
      ? Math.min(100, Math.round((Math.min(roundedLoad, roundedPv * 0.94 + (blackout ? 0 : 0.01)) / roundedLoad) * 100))
      : 0;

  return {
    hourly,
    totalDailyLoadKwh: roundedLoad,
    totalDailyPvKwh: roundedPv,
    dailyGridImportKwh: Math.round(dailyGridImportKwh * 10) / 10,
    dailySolarUsedKwh: roundedSolarSelf,
    coveragePct,
  };
}

export function simulateFacilitySystem(params: {
  config: System3DConfig;
  facilityMode: FacilityMode3D;
  season: Season3D;
  selectedHour: number;
  blackout: boolean;
  loadStates: Record<string, ActiveFacilityLoadState>;
}): FacilitySimulationResult {
  const { config, facilityMode, season, selectedHour, blackout, loadStates } = params;
  const safeHour = Math.max(0, Math.min(23, Math.round(selectedHour)));
  const seasonProfile = SEASON_PROFILES_3D[season];
  const catalog = getFacilityLoadsCatalog(facilityMode);

  const main = computeSeasonDailyMetrics(config, seasonProfile, catalog, loadStates, blackout);
  const selectedHourPoint = main.hourly[safeHour] ?? main.hourly[12];

  let peakSimultaneousLoadW = 0;
  let peakSurgeW = 0;
  const profileSums = new Map<string, number>();

  const loadBreakdown = catalog.map((item) => {
    const st = loadStates[item.id] ?? {
      id: item.id,
      enabled: true,
      qty: item.defaultQty,
      hoursPerDay: item.defaultHoursPerDay,
    };
    const active = st.enabled && st.qty > 0 && st.hoursPerDay > 0;
    const climate = getClimateFactor(item, seasonProfile);
    const dailyKwh = active
      ? Math.round(((item.avgWhPerHour * st.qty * st.hoursPerDay * climate) / 1000) * 100) / 100
      : 0;

    let pSum = profileSums.get(item.id);
    if (!pSum) {
      pSum = item.hourlyWeights.reduce((s, w) => s + w, 0) || 24;
      profileSums.set(item.id, pSum);
    }

    const avgDayShare = Math.min(1, st.hoursPerDay / 24);
    const wThisHour = active
      ? (((item.avgWhPerHour * st.qty * st.hoursPerDay * climate) * item.hourlyWeights[safeHour]) / pSum) *
        (0.85 + 0.15 * avgDayShare)
      : 0;

    if (active && (!blackout || item.critical)) {
      peakSimultaneousLoadW += item.avgWhPerHour * st.qty * climate;
      peakSurgeW = Math.max(peakSurgeW, item.peakW * (st.qty > 1 ? 1.25 : 1));
    }

    return {
      item,
      enabled: st.enabled,
      qty: st.qty,
      hoursPerDay: st.hoursPerDay,
      currentHourKw: Math.round((wThisHour / 1000) * 100) / 100,
      dailyKwh,
    };
  });

  const tariff =
    config.tariffUah && Number.isFinite(config.tariffUah) && config.tariffUah > 0
      ? config.tariffUah
      : facilityMode === 'warehouse'
        ? DEFAULT_BUSINESS_TARIFF_UAH
        : DEFAULT_RESIDENTIAL_TARIFF_UAH;

  const effectiveDailyOffsetKwh = config.includePanels
    ? Math.min(main.totalDailyLoadKwh, main.totalDailyPvKwh * (config.includeBattery ? 0.93 : 0.72))
    : 0;
  const dailySavingsUah = Math.round(effectiveDailyOffsetKwh * tariff);

  const invCapKw = config.includeInverter
    ? Math.max(3, config.recommendedInverterKw || 6)
    : Math.max(3, config.recommendedPanelsKw || 6);
  const inverterLoadPct = Math.min(
    140,
    Math.round((selectedHourPoint.loadKw / invCapKw) * 100),
  );
  const breakerWarning = inverterLoadPct >= 95;

  const usableRemKwh = config.includeBattery
    ? Math.max(0, ((selectedHourPoint.batterySocPct - 10) / 100) * config.recommendedBatteryKwh * 0.94)
    : 0;
  const netDrawFromBat = Math.max(0.15, selectedHourPoint.loadKw - selectedHourPoint.pvKw);
  const autonomyHoursAtSelectedLoad =
    config.includeBattery && usableRemKwh > 0
      ? Math.min(99, Math.round((usableRemKwh / netDrawFromBat) * 10) / 10)
      : 0;

  const seasonalSummary = (['winter', 'spring', 'summer', 'autumn'] as Season3D[]).map((sKey) => {
    const prof = SEASON_PROFILES_3D[sKey];
    const m = computeSeasonDailyMetrics(config, prof, catalog, loadStates, blackout);
    return {
      season: sKey,
      labelUk: prof.labelUk,
      labelRu: prof.labelRu,
      dailyPvKwh: m.totalDailyPvKwh,
      dailyLoadKwh: m.totalDailyLoadKwh,
      coveragePct: m.coveragePct,
    };
  });

  return {
    facilityMode,
    season: seasonProfile,
    hourly: main.hourly,
    selectedHourPoint,
    totalDailyLoadKwh: main.totalDailyLoadKwh,
    totalDailyPvKwh: main.totalDailyPvKwh,
    peakSimultaneousLoadKw: Math.round((peakSimultaneousLoadW / 1000) * 10) / 10,
    peakSurgeKw: Math.round(((peakSimultaneousLoadW * 0.7 + peakSurgeW) / 1000) * 10) / 10,
    dailyGridImportKwh: main.dailyGridImportKwh,
    dailySolarUsedKwh: main.dailySolarUsedKwh,
    dailyCoveragePct: main.coveragePct,
    dailySavingsUah,
    inverterLoadPct,
    autonomyHoursAtSelectedLoad,
    breakerWarning,
    loadBreakdown,
    seasonalSummary,
  };
}

export interface CatalogInverterOption {
  product: Product;
  kw: number;
  phases: 1 | 3;
  isHybrid: boolean;
  isHv: boolean;
  priceUah: number;
}

export interface CatalogBatteryOption {
  product: Product;
  moduleKwh: number;
  isHv: boolean;
  voltageClass: EquipmentVoltageClass | null;
  unitPriceUah: number;
  compatibleWithInverter: boolean;
  incompatibilityReason?: IncompatibilityReason;
}

export interface CatalogPanelOption {
  product: Product;
  watts: number;
  unitPriceUah: number;
}

export interface CatalogReplacementOptions {
  inverters: CatalogInverterOption[];
  batteries: CatalogBatteryOption[];
  panels: CatalogPanelOption[];
}

export function getCatalogReplacementOptions(
  products: readonly Product[],
  config: System3DConfig,
  usdUahRate: number | null = 42,
): CatalogReplacementOptions {
  const rate = usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0 ? usdUahRate : 42;
  const visibleProducts = products.filter(isProductVisible);

  const inverters: CatalogInverterOption[] = visibleProducts
    .filter((p) => p.cat === 'inverters' && p.price > 0)
    .map((product) => {
      const kw = extractProductPowerKw(product) ?? 6;
      const parsedPhases = parseInverterPhases(product);
      const phases: 1 | 3 = parsedPhases ?? (kw >= 10 ? 3 : 1);
      return {
        product,
        kw,
        phases,
        isHybrid: isHybridInverter(product),
        isHv: isHighVoltageBatteryOrInverter(product),
        priceUah: Math.round(product.price * rate),
      };
    })
    .sort((a, b) => {
      const aDiff = Math.abs(a.kw - Math.max(3, config.recommendedInverterKw));
      const bDiff = Math.abs(b.kw - Math.max(3, config.recommendedInverterKw));
      const aPhaseMatch = a.phases === config.phases ? 0 : 1;
      const bPhaseMatch = b.phases === config.phases ? 0 : 1;
      if (a.isHybrid !== b.isHybrid) return a.isHybrid ? -1 : 1;
      if (aPhaseMatch !== bPhaseMatch) return aPhaseMatch - bPhaseMatch;
      if (aDiff !== bDiff) return aDiff - bDiff;
      if (a.product.inStock !== b.product.inStock) return a.product.inStock ? -1 : 1;
      return a.product.price - b.product.price;
    });

  const batteries: CatalogBatteryOption[] = visibleProducts
    .filter(isBatteryModule)
    .map((product) => {
      const isHv = isHighVoltageBatteryOrInverter(product);
      const voltageClass = getEquipmentVoltageClass(product);
      const compat =
        !config.includeInverter || !config.matchedInverter
          ? { compatible: true as const }
          : checkInverterBatteryCompatibility(config.matchedInverter, product);
      return {
        product,
        moduleKwh: parseBatteryKwh(product),
        isHv,
        voltageClass,
        unitPriceUah: Math.round(product.price * rate),
        compatibleWithInverter: compat.compatible,
        incompatibilityReason: compat.reason,
      };
    })
    .sort((a, b) => {
      if (a.compatibleWithInverter !== b.compatibleWithInverter) {
        return a.compatibleWithInverter ? -1 : 1;
      }
      if (a.product.inStock !== b.product.inStock) return a.product.inStock ? -1 : 1;
      return a.moduleKwh - b.moduleKwh || a.product.price - b.product.price;
    });

  const panels: CatalogPanelOption[] = visibleProducts
    .filter((p) => p.cat === 'panels' && p.price > 0)
    .map((product) => ({
      product,
      watts: parsePanelWatts(product),
      unitPriceUah: Math.round(product.price * rate),
    }))
    .sort((a, b) => {
      if (a.product.inStock !== b.product.inStock) return a.product.inStock ? -1 : 1;
      return a.unitPriceUah / a.watts - b.unitPriceUah / b.watts;
    });

  return { inverters, batteries, panels };
}

export function recalculateConfigCostUah(
  config: System3DConfig,
  usdUahRate: number | null = 42,
): number {
  const rate = usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0 ? usdUahRate : 42;
  const invUah = config.includeInverter
    ? config.matchedInverter && config.matchedInverter.price > 0
      ? Math.round(config.matchedInverter.price * rate)
      : Math.round(Math.max(3, config.recommendedInverterKw) * 195 * rate)
    : 0;

  const batUah = config.includeBattery
    ? config.matchedBattery && config.matchedBattery.price > 0
      ? Math.round(config.matchedBattery.price * Math.max(1, config.batteryModules) * rate)
      : Math.round(Math.max(5, config.recommendedBatteryKwh) * LIFEPO4_BENCHMARK_USD_PER_KWH * rate)
    : 0;

  const panelsUah = config.includePanels
    ? config.matchedPanel && config.matchedPanel.price > 0
      ? Math.round(config.matchedPanel.price * Math.max(1, config.panelsCount) * rate)
      : Math.round(Math.max(1, config.recommendedPanelsKw) * 185 * rate)
    : 0;

  return invUah + batUah + panelsUah;
}

export interface EquipmentReplacementPatch {
  includeInverter?: boolean;
  includeBattery?: boolean;
  includePanels?: boolean;
  inverterProduct?: Product | null;
  batteryProduct?: Product | null;
  panelProduct?: Product | null;
  recommendedInverterKw?: number;
  phases?: 1 | 3;
  batteryModules?: number;
  panelsCount?: number;
}

export function applyEquipmentReplacement(
  current: System3DConfig,
  patch: EquipmentReplacementPatch,
  usdUahRate: number | null = 42,
): System3DConfig {
  const next: System3DConfig = { ...current };

  if (patch.includeInverter !== undefined) next.includeInverter = patch.includeInverter;
  if (patch.includeBattery !== undefined) next.includeBattery = patch.includeBattery;
  if (patch.includePanels !== undefined) next.includePanels = patch.includePanels;

  // Ensure at least one block stays active
  if (!next.includeInverter && !next.includeBattery && !next.includePanels) {
    next.includeInverter = true;
  }

  if (patch.inverterProduct !== undefined) {
    next.includeInverter = true;
    next.matchedInverter = patch.inverterProduct;
    next.matchedKit = null;
    if (patch.inverterProduct) {
      const kw = extractProductPowerKw(patch.inverterProduct) ?? current.recommendedInverterKw ?? 6;
      next.recommendedInverterKw = kw;
      next.phases = parseInverterPhases(patch.inverterProduct) ?? (kw >= 10 ? 3 : 1);
    }
  } else if (patch.recommendedInverterKw !== undefined) {
    next.includeInverter = true;
    next.recommendedInverterKw = Math.max(3, Math.round(patch.recommendedInverterKw * 10) / 10);
    if (
      next.matchedInverter &&
      Math.abs((extractProductPowerKw(next.matchedInverter) ?? next.recommendedInverterKw) - next.recommendedInverterKw) > 0.5
    ) {
      next.matchedInverter = null;
      next.matchedKit = null;
    }
    if (next.recommendedInverterKw >= 15) {
      next.phases = 3;
    }
  }

  if (patch.phases !== undefined) {
    next.phases = patch.phases;
  }

  if (patch.batteryProduct !== undefined) {
    next.includeBattery = true;
    next.matchedBattery = patch.batteryProduct;
    next.matchedKit = null;
    const modKwh = patch.batteryProduct ? parseBatteryKwh(patch.batteryProduct) : 5.12;
    const modules = Math.max(1, patch.batteryModules ?? next.batteryModules ?? 1);
    next.batteryModules = modules;
    next.recommendedBatteryKwh = Math.round(modKwh * modules * 10) / 10;
  } else if (patch.batteryModules !== undefined) {
    next.includeBattery = true;
    const modules = Math.max(1, Math.min(12, Math.round(patch.batteryModules)));
    const singleKwh = next.matchedBattery
      ? parseBatteryKwh(next.matchedBattery)
      : next.batteryModules > 0 && next.recommendedBatteryKwh > 0
        ? next.recommendedBatteryKwh / next.batteryModules
        : 5.12;
    next.batteryModules = modules;
    next.recommendedBatteryKwh = Math.round(singleKwh * modules * 10) / 10;
  } else if (patch.includeBattery === true && next.recommendedBatteryKwh <= 0) {
    next.batteryModules = 2;
    next.recommendedBatteryKwh = 10.2;
  }

  if (patch.panelProduct !== undefined) {
    next.includePanels = true;
    next.matchedPanel = patch.panelProduct;
    next.matchedKit = null;
    const watts = patch.panelProduct ? parsePanelWatts(patch.panelProduct) : next.panelWatts || 585;
    next.panelWatts = watts;
    const count = Math.max(2, patch.panelsCount ?? (next.panelsCount > 0 ? next.panelsCount : 10));
    next.panelsCount = count;
    next.recommendedPanelsKw = Math.round(((count * watts) / 1000) * 10) / 10;
  } else if (patch.panelsCount !== undefined) {
    next.includePanels = true;
    const watts = next.panelWatts > 0 ? next.panelWatts : 585;
    const count = Math.max(2, Math.min(120, Math.round(patch.panelsCount)));
    next.panelsCount = count;
    next.recommendedPanelsKw = Math.round(((count * watts) / 1000) * 10) / 10;
  } else if (patch.includePanels === true && next.recommendedPanelsKw <= 0) {
    const watts = next.panelWatts > 0 ? next.panelWatts : 585;
    next.panelWatts = watts;
    next.panelsCount = 10;
    next.recommendedPanelsKw = Math.round(((10 * watts) / 1000) * 10) / 10;
  }

  next.totalCostUah = recalculateConfigCostUah(next, usdUahRate);
  return next;
}

export interface System3DRecommendation {
  status: 'optimal' | 'upgrade_needed' | 'resize_recommended';
  headlineUk: string;
  headlineRu: string;
  reasonsUk: string[];
  reasonsRu: string[];
  recommendedPhases: 1 | 3;
  recommendedInverterKw: number;
  recommendedBatteryKwh: number;
  batteryModules: number;
  recommendedPanelsKw: number;
  panelsCount: number;
  panelWatts: number;
  estimatedTotalUah: number;
  matchedInverter: Product | null;
  matchedBattery: Product | null;
  matchedPanel: Product | null;
  suggestedConfig: System3DConfig;
}

export function computeSystem3DRecommendation(params: {
  config: System3DConfig;
  simulation: FacilitySimulationResult;
  outageHours?: number;
  products?: readonly Product[];
  usdUahRate?: number | null;
}): System3DRecommendation {
  const { config, simulation, outageHours = config.outageHours || 8, products = [], usdUahRate = 42 } = params;
  const rate = usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0 ? usdUahRate : 42;

  const activeLoads = simulation.loadBreakdown.filter((l) => l.enabled && l.qty > 0 && l.hoursPerDay > 0);
  const needsThreePhaseFeeder =
    simulation.facilityMode === 'warehouse' ||
    activeLoads.some((l) => /5×/.test(l.item.cableSpec)) ||
    simulation.peakSimultaneousLoadKw >= 8.5;
  const recommendedPhases: 1 | 3 = needsThreePhaseFeeder ? 3 : 1;

  // Target inverter sizing: 25% headroom over simultaneous peak + surge margin (1.75x overload capacity)
  const targetInvRaw = Math.max(
    3,
    simulation.peakSimultaneousLoadKw * 1.25,
    simulation.peakSurgeKw / 1.75,
  );
  const invTiers = recommendedPhases === 3 ? PAYBACK_POWER_TIERS.filter((t) => t >= 8) : PAYBACK_POWER_TIERS;
  const recommendedInverterKw =
    invTiers.find((t) => t >= targetInvRaw) ?? invTiers[invTiers.length - 1] ?? 15;

  // Target battery bank for requested backup hours on critical circuits
  const criticalDailyKwh = activeLoads
    .filter((l) => l.item.critical)
    .reduce((sum, l) => sum + l.dailyKwh, 0);
  const backupDailyKwh = criticalDailyKwh > 0 ? criticalDailyKwh : simulation.totalDailyLoadKwh * 0.65;
  const backupShareHourlyKw = Math.max(0.4, backupDailyKwh / 20);
  const requiredUsableKwh = backupShareHourlyKw * Math.max(2, outageHours);
  const rawBatteryKwh = Math.max(5, Math.ceil((requiredUsableKwh / LIFEPO4_USABLE_FACTOR) / 5) * 5);

  // Target PV array to cover daily load under annual/spring-autumn irradiance (~3.4 kWh/kW/day)
  const targetPvRaw = Math.max(3, simulation.totalDailyLoadKwh / 3.4);
  const recommendedPanelsKw =
    PAYBACK_POWER_TIERS.find((t) => t >= targetPvRaw) ?? PAYBACK_POWER_TIERS[PAYBACK_POWER_TIERS.length - 1];

  const matched = matchConstructorEquipment({
    products: products.filter(isProductVisible),
    recommendedInverterKw,
    recommendedBatteryKwh: rawBatteryKwh,
    phases: recommendedPhases,
    solarKw: recommendedPanelsKw,
  });

  const resolvedInvKw = matched.inverter
    ? extractProductPowerKw(matched.inverter) ?? recommendedInverterKw
    : recommendedInverterKw;
  const resolvedBatModKwh = matched.battery ? parseBatteryKwh(matched.battery) : 5.12;
  const resolvedBatModules = matched.battery
    ? Math.max(1, matched.batteryUnits)
    : Math.max(1, Math.round(rawBatteryKwh / 5));
  const resolvedBatKwh = Math.round(resolvedBatModKwh * resolvedBatModules * 10) / 10;
  const resolvedPanelWatts = matched.panelWatts || 585;
  const resolvedPanelsCount = matched.panelsCount || Math.ceil((recommendedPanelsKw * 1000) / resolvedPanelWatts);
  const resolvedPanelsKw = Math.round(((resolvedPanelsCount * resolvedPanelWatts) / 1000) * 10) / 10;

  const suggestedBase: System3DConfig = {
    ...config,
    includeInverter: true,
    includeBattery: true,
    includePanels: true,
    phases: recommendedPhases,
    recommendedInverterKw: resolvedInvKw,
    recommendedBatteryKwh: resolvedBatKwh,
    batteryModules: resolvedBatModules,
    recommendedPanelsKw: resolvedPanelsKw,
    panelsCount: resolvedPanelsCount,
    panelWatts: resolvedPanelWatts,
    matchedInverter: matched.inverter,
    matchedBattery: matched.battery,
    matchedPanel: matched.panel,
    matchedKit: null,
  };
  suggestedBase.totalCostUah = recalculateConfigCostUah(suggestedBase, rate);

  const reasonsUk: string[] = [];
  const reasonsRu: string[] = [];
  let urgentIssues = 0;

  if (!config.includeInverter || (config.recommendedInverterKw || 0) < simulation.peakSimultaneousLoadKw * 1.05) {
    urgentIssues++;
    reasonsUk.push(
      `Пікове одночасне навантаження (${simulation.peakSimultaneousLoadKw} кВт, пуск ${simulation.peakSurgeKw} кВт) потребує інвертор від ${resolvedInvKw} кВт.`,
    );
    reasonsRu.push(
      `Пиковая одновременная нагрузка (${simulation.peakSimultaneousLoadKw} кВт, пуск ${simulation.peakSurgeKw} кВт) требует инвертор от ${resolvedInvKw} кВт.`,
    );
  }

  if (recommendedPhases === 3 && config.phases === 1) {
    urgentIssues++;
    reasonsUk.push(
      'Серед обраних споживачів є трифазне навантаження або велика потужність — рекомендовано перехід на 3Ф (400 В).',
    );
    reasonsRu.push(
      'Среди выбранных потребителей есть трёхфазная нагрузка или высокая мощность — рекомендован переход на 3Ф (400 В).',
    );
  }

  if (!config.includeBattery || (config.recommendedBatteryKwh || 0) * LIFEPO4_USABLE_FACTOR < requiredUsableKwh * 0.8) {
    urgentIssues++;
    reasonsUk.push(
      `Для ${outageHours} год резерву критичних ліній (${Math.round(backupDailyKwh * 10) / 10} кВт·год/добу) оптимальна ємність АКБ ~${resolvedBatKwh} кВт·год.`,
    );
    reasonsRu.push(
      `Для ${outageHours} ч резерва критических линий (${Math.round(backupDailyKwh * 10) / 10} кВт·ч/сут) оптимальна ёмкость АКБ ~${resolvedBatKwh} кВт·ч.`,
    );
  }

  if (!config.includePanels || simulation.dailyCoveragePct < 65) {
    reasonsUk.push(
      `Для сталого покриття ${simulation.totalDailyLoadKwh} кВт·год/добу у сезон «${simulation.season.labelUk}» варто встановити ${resolvedPanelsKw} кВт PV (${resolvedPanelsCount} панелей).`,
    );
    reasonsRu.push(
      `Для устойчивого покрытия ${simulation.totalDailyLoadKwh} кВт·ч/сут в сезон «${simulation.season.labelRu}» рекомендуется СЭС ${resolvedPanelsKw} кВт (${resolvedPanelsCount} панелей).`,
    );
  }

  const isOversized =
    urgentIssues === 0 &&
    ((config.recommendedInverterKw > resolvedInvKw * 1.6) ||
      (config.recommendedBatteryKwh > resolvedBatKwh * 1.7));

  if (isOversized) {
    reasonsUk.push(
      `Поточна станція має надлишковий запас під обраних споживачів — оптимізація до ${resolvedInvKw} кВт / ${resolvedBatKwh} кВт·год зменшить бюджет.`,
    );
    reasonsRu.push(
      `Текущая станция имеет избыточный запас под выбранных потребителей — оптимизация до ${resolvedInvKw} кВт / ${resolvedBatKwh} кВт·ч снизит бюджет.`,
    );
  }

  if (reasonsUk.length === 0) {
    reasonsUk.push(
      `Усі компоненти збалансовані під обрані навантаження (${simulation.totalDailyLoadKwh} кВт·год/добу, пік ${simulation.peakSimultaneousLoadKw} кВт).`,
    );
    reasonsRu.push(
      `Все компоненты сбалансированы под выбранные нагрузки (${simulation.totalDailyLoadKwh} кВт·ч/сут, пик ${simulation.peakSimultaneousLoadKw} кВт).`,
    );
  }

  const status: System3DRecommendation['status'] =
    urgentIssues > 0 ? 'upgrade_needed' : isOversized || reasonsUk.length > 1 ? 'resize_recommended' : 'optimal';

  const headlineUk =
    status === 'optimal'
      ? 'Конфігурація збалансована під обʼєкт'
      : status === 'upgrade_needed'
        ? 'Рекомендується підсилення обладнання'
        : 'Є оптимізація підбору під обране споживання';

  const headlineRu =
    status === 'optimal'
      ? 'Конфигурация сбалансирована под объект'
      : status === 'upgrade_needed'
        ? 'Рекомендуется усиление оборудования'
        : 'Доступна оптимизация подбора под выбранное потребление';

  return {
    status,
    headlineUk,
    headlineRu,
    reasonsUk,
    reasonsRu,
    recommendedPhases,
    recommendedInverterKw: resolvedInvKw,
    recommendedBatteryKwh: resolvedBatKwh,
    batteryModules: resolvedBatModules,
    recommendedPanelsKw: resolvedPanelsKw,
    panelsCount: resolvedPanelsCount,
    panelWatts: resolvedPanelWatts,
    estimatedTotalUah: suggestedBase.totalCostUah,
    matchedInverter: matched.inverter,
    matchedBattery: matched.battery,
    matchedPanel: matched.panel,
    suggestedConfig: suggestedBase,
  };
}

