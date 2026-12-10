import type { Product } from '../types.ts';
import {
  extractProductPowerKw,
  isBatteryModule,
  isHybridInverter,
  isHighVoltageBatteryOrInverter,
  parseBatteryKwh,
  parseInverterPhases,
} from './calculators.ts';

/**
 * Data extracted directly from engineer specification:
 * «Расчёт потребления по бытовым приборам для сайта.xlsx»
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
  1: 45, // 6 кВт (1 фаза): ~45 Вт·год/год
  3: 80, // 10 кВт (3 фази): ~80 Вт·год/год
};

export const ENGINEER_INVERTER_SINGLE_PHASE_LIMIT_W = 5500;
export const ENGINEER_THREE_PHASE_PER_PHASE_LIMIT_W = 3300;

export const ENGINEER_BATTERY_TIERS: readonly EngineerBatteryTier[] = [
  {
    nominalKwh: 5.12,
    usableWh: 4600,
    labelUk: '5.12 кВт·год (корисно ~4 600 Вт·год)',
    labelRu: '5.12 кВт·ч (полезно ~4 600 Вт·ч)',
    modulesHintUk: '1 × 5.12 кВт·год LiFePO4 (90% DoD)',
    modulesHintRu: '1 × 5.12 кВт·ч LiFePO4 (90% DoD)',
  },
  {
    nominalKwh: 10.24,
    usableWh: 9200,
    labelUk: '10.24 кВт·год (корисно ~9 200 Вт·год)',
    labelRu: '10.24 кВт·ч (полезно ~9 200 Вт·ч)',
    modulesHintUk: '2 × 5.12 або 1 × 10.2 кВт·год LiFePO4',
    modulesHintRu: '2 × 5.12 или 1 × 10.2 кВт·ч LiFePO4',
  },
  {
    nominalKwh: 16.0,
    usableWh: 14400,
    labelUk: '16.0 кВт·год (корисно ~14 400 Вт·год)',
    labelRu: '16.0 кВт·ч (полезно ~14 400 Вт·ч)',
    modulesHintUk: '1 × 16 кВт·год або 3 × 5.12 кВт·год LiFePO4',
    modulesHintRu: '1 × 16 кВт·ч или 3 × 5.12 кВт·ч LiFePO4',
  },
  {
    nominalKwh: 20.48,
    usableWh: 18400,
    labelUk: '20.48 кВт·год (корисно ~18 400 Вт·год)',
    labelRu: '20.48 кВт·ч (полезно ~18 400 Вт·ч)',
    modulesHintUk: '4 × 5.12 або 2 × 10.2 кВт·год LiFePO4',
    modulesHintRu: '4 × 5.12 или 2 × 10.2 кВт·ч LiFePO4',
  },
  {
    nominalKwh: 32.0,
    usableWh: 28800,
    labelUk: '32.0 кВт·год (корисно ~28 800 Вт·год)',
    labelRu: '32.0 кВт·ч (полезно ~28 800 Вт·ч)',
    modulesHintUk: '2 × 16 кВт·год LiFePO4',
    modulesHintRu: '2 × 16 кВт·ч LiFePO4',
  },
] as const;

export const ENGINEER_CONTINUOUS_APPLIANCES: readonly ContinuousApplianceSpec[] = [
  {
    id: 'wifi_router',
    category: 'comm',
    categoryUk: 'Зв’язок та інтернет',
    categoryRu: 'Связь и интернет',
    nameUk: 'Wi-Fi роутер',
    nameRu: 'Wi-Fi роутер',
    nominalW: 10,
    peakW: 15,
    avgWhPerHour: 10,
    isCriticalDefault: true,
    noteUk: 'працює постійно',
    noteRu: 'работает постоянно',
  },
  {
    id: 'onu_gpon',
    category: 'comm',
    categoryUk: 'Зв’язок та інтернет',
    categoryRu: 'Связь и интернет',
    nameUk: 'ONU-термінал (оптоволокно / G-PON)',
    nameRu: 'ONU-терминал (оптоволокно / G-PON)',
    nominalW: 5,
    peakW: 10,
    avgWhPerHour: 5,
    isCriticalDefault: true,
    noteUk: 'працює постійно',
    noteRu: 'работает постоянно',
  },
  {
    id: 'phone_charger',
    category: 'gadgets',
    categoryUk: 'Гаджети',
    categoryRu: 'Гаджеты',
    nameUk: 'Зарядка смартфона (1 шт.)',
    nameRu: 'Зарядка смартфона (1 шт.)',
    nominalW: 20,
    peakW: 30,
    avgWhPerHour: 15,
    noteUk: '~1.5–2 год до 100%',
    noteRu: '~1.5–2 ч до 100%',
  },
  {
    id: 'tablet_charger',
    category: 'gadgets',
    categoryUk: 'Гаджети',
    categoryRu: 'Гаджеты',
    nameUk: 'Зарядка планшета (1 шт.)',
    nameRu: 'Зарядка планшета (1 шт.)',
    nominalW: 25,
    peakW: 35,
    avgWhPerHour: 20,
  },
  {
    id: 'laptop_office',
    category: 'office',
    categoryUk: 'Офіс і мультимедіа',
    categoryRu: 'Офис и мультимедиа',
    nameUk: 'Ноутбук (офіс / браузер)',
    nameRu: 'Ноутбук (офис / браузер)',
    nominalW: 60,
    peakW: 90,
    avgWhPerHour: 45,
    isCriticalDefault: true,
  },
  {
    id: 'laptop_gaming',
    category: 'office',
    categoryUk: 'Офіс і мультимедіа',
    categoryRu: 'Офис и мультимедиа',
    nameUk: 'Ігровий ноутбук / робоча станція',
    nameRu: 'Игровой ноутбук / рабочая станция',
    nominalW: 150,
    peakW: 200,
    avgWhPerHour: 120,
  },
  {
    id: 'desktop_pc',
    category: 'office',
    categoryUk: 'Офіс і мультимедіа',
    categoryRu: 'Офис и мультимедиа',
    nameUk: 'Стаціонарний ПК + монітор',
    nameRu: 'Стационарный ПК + монитор',
    nominalW: 250,
    peakW: 400,
    avgWhPerHour: 180,
  },
  {
    id: 'tv_led',
    category: 'office',
    categoryUk: 'Офіс і мультимедіа',
    categoryRu: 'Офис и мультимедиа',
    nameUk: 'Телевізор LED (43–55")',
    nameRu: 'Телевизор LED (43–55")',
    nominalW: 100,
    peakW: 130,
    avgWhPerHour: 95,
  },
  {
    id: 'led_flat',
    category: 'light',
    categoryUk: 'Освітлення',
    categoryRu: 'Освещение',
    nameUk: 'LED-освітлення квартири (1–2 кімнати)',
    nameRu: 'LED-освещение квартиры (1–2 комнаты)',
    nominalW: 50,
    peakW: 60,
    avgWhPerHour: 50,
    isCriticalDefault: true,
    noteUk: 'увечері та вночі',
    noteRu: 'вечером и ночью',
  },
  {
    id: 'led_house',
    category: 'light',
    categoryUk: 'Освітлення',
    categoryRu: 'Освещение',
    nameUk: 'LED-освітлення всього будинку / великої квартири',
    nameRu: 'LED-освещение всего дома / большой квартиры',
    nominalW: 120,
    peakW: 150,
    avgWhPerHour: 120,
    isCriticalDefault: true,
    noteUk: 'увечері та вночі',
    noteRu: 'вечером и ночью',
  },
  {
    id: 'fridge_inverter',
    category: 'cold',
    categoryUk: 'Холод',
    categoryRu: 'Холод',
    nameUk: 'Холодильник (інверторний, A+/A++)',
    nameRu: 'Холодильник (инверторный, A+/A++)',
    nominalW: 100,
    peakW: 400,
    avgWhPerHour: 38,
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'середнє 35–40 Вт·год/год (циклічний)',
    noteRu: 'среднее 35–40 Вт·ч/ч (циклический)',
  },
  {
    id: 'fridge_standard',
    category: 'cold',
    categoryUk: 'Холод',
    categoryRu: 'Холод',
    nameUk: 'Холодильник (звичайний / двокамерний)',
    nameRu: 'Холодильник (обычный / двухкамерный)',
    nominalW: 150,
    peakW: 800,
    avgWhPerHour: 53,
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 700–900 Вт · сер. 50–55 Вт·год/год',
    noteRu: 'пуск 700–900 Вт · ср. 50–55 Вт·ч/ч',
  },
  {
    id: 'freezer',
    category: 'cold',
    categoryUk: 'Холод',
    categoryRu: 'Холод',
    nameUk: 'Морозильна камера (окрема)',
    nameRu: 'Морозильная камера (отдельная)',
    nominalW: 120,
    peakW: 700,
    avgWhPerHour: 43,
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 600–800 Вт · сер. 40–45 Вт·год/год',
    noteRu: 'пуск 600–800 Вт · ср. 40–45 Вт·ч/ч',
  },
  {
    id: 'gas_boiler',
    category: 'heating',
    categoryUk: 'Опалення та вода',
    categoryRu: 'Отопление и вода',
    nameUk: 'Газовий котел (турбований, плата + насос)',
    nameRu: 'Газовый котёл (турбированный, плата + насос)',
    nominalW: 120,
    peakW: 250,
    avgWhPerHour: 78,
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'сер. 70–85 Вт·год/год (робота пальника)',
    noteRu: 'ср. 70–85 Вт·ч/ч (работа горелки)',
  },
  {
    id: 'circ_pump',
    category: 'heating',
    categoryUk: 'Опалення та вода',
    categoryRu: 'Отопление и вода',
    nameUk: 'Циркуляційний насос опалення (1 контур)',
    nameRu: 'Циркуляционный насос отопления (1 контур)',
    nominalW: 60,
    peakW: 100,
    avgWhPerHour: 60,
    isCriticalDefault: true,
  },
  {
    id: 'well_pump',
    category: 'heating',
    categoryUk: 'Опалення та вода',
    categoryRu: 'Отопление и вода',
    nameUk: 'Насос свердловини / станція водопостачання',
    nameRu: 'Насос скважины / станция водоснабжения',
    nominalW: 800,
    peakW: 2000,
    avgWhPerHour: 100,
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 1800–2200 Вт · сер. 80–120 Вт·год/год',
    noteRu: 'пуск 1800–2200 Вт · ср. 80–120 Вт·ч/ч',
  },
  {
    id: 'ac_inverter',
    category: 'climate',
    categoryUk: 'Клімат',
    categoryRu: 'Климат',
    nameUk: 'Кондиціонер (інверторний, 9–12 BTU)',
    nameRu: 'Кондиционер (инверторный, 9–12 BTU)',
    nominalW: 900,
    peakW: 1200,
    avgWhPerHour: 500,
    noteUk: 'сер. 450–550 Вт·год/год після виходу на режим',
    noteRu: 'ср. 450–550 Вт·ч/ч после выхода на режим',
  },
  {
    id: 'floor_fan',
    category: 'climate',
    categoryUk: 'Клімат',
    categoryRu: 'Климат',
    nameUk: 'Вентилятор підлоговий',
    nameRu: 'Вентилятор напольный',
    nominalW: 50,
    peakW: 60,
    avgWhPerHour: 50,
  },
  {
    id: 'cctv_alarm',
    category: 'security',
    categoryUk: 'Охорона та автоматика',
    categoryRu: 'Охрана и автоматика',
    nameUk: 'Відеоспостереження (NVR + 4 камери) + сигналізація',
    nameRu: 'Видеонаблюдение (NVR + 4 камеры) + сигнализация',
    nominalW: 45,
    peakW: 60,
    avgWhPerHour: 45,
    isCriticalDefault: true,
  },
  {
    id: 'gate_auto',
    category: 'security',
    categoryUk: 'Охорона та автоматика',
    categoryRu: 'Охрана и автоматика',
    nameUk: 'Автоматика відкатних воріт / ролети',
    nameRu: 'Автоматика откатных ворот / роллеты',
    nominalW: 300,
    peakW: 600,
    avgWhPerHour: 8,
    isInductiveSurge: true,
    noteUk: 'середнє 5–10 Вт·год/год (короткі цикли)',
    noteRu: 'среднее 5–10 Вт·ч/ч (короткие циклы)',
  },
] as const;

export const ENGINEER_SHORT_CYCLE_APPLIANCES: readonly ShortCycleApplianceSpec[] = [
  {
    id: 'kettle',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Електрочайник',
    nameRu: 'Электрочайник',
    peakW: 2000,
    durationUk: '1 кип’ятіння (3–4 хв)',
    durationRu: '1 кипячение (3–4 мин)',
    whPerCycle: 125,
    isHeavyHeating: true,
  },
  {
    id: 'microwave',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Мікрохвильова піч (НВЧ)',
    nameRu: 'Микроволновая печь (СВЧ)',
    peakW: 1200,
    durationUk: '1 розігрів (3 хв)',
    durationRu: '1 разогрев (3 мин)',
    whPerCycle: 60,
  },
  {
    id: 'coffee_machine',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Кавомашина автоматична',
    nameRu: 'Кофемашина автоматическая',
    peakW: 1400,
    durationUk: '1 чашка (1.5–2 хв)',
    durationRu: '1 чашка (1.5–2 мин)',
    whPerCycle: 40,
  },
  {
    id: 'toaster_grill',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Тостер / електрогриль',
    nameRu: 'Тостер / электрогриль',
    peakW: 1500,
    durationUk: '1 цикл (4–5 хв)',
    durationRu: '1 цикл (4–5 мин)',
    whPerCycle: 110,
  },
  {
    id: 'induction_zone',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Індукційна / електроконфорка (1 зона)',
    nameRu: 'Индукционная / электроконфорка (1 зона)',
    peakW: 2000,
    durationUk: '15 хв готування',
    durationRu: '15 мин готовки',
    whPerCycle: 475,
    isHeavyHeating: true,
  },
  {
    id: 'electric_oven',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Духова шафа електрична',
    nameRu: 'Духовой шкаф электрический',
    peakW: 2200,
    durationUk: '30 хв готування',
    durationRu: '30 мин готовки',
    whPerCycle: 950,
    isHeavyHeating: true,
  },
  {
    id: 'dishwasher',
    category: 'kitchen',
    categoryUk: 'Кухня',
    categoryRu: 'Кухня',
    nameUk: 'Посудомийна машина',
    nameRu: 'Посудомоечная машина',
    peakW: 1800,
    durationUk: '1 стандартна мийка',
    durationRu: '1 стандартная мойка',
    whPerCycle: 1025,
    isHeavyHeating: true,
  },
  {
    id: 'washing_machine',
    category: 'household',
    categoryUk: 'Побут і догляд',
    categoryRu: 'Быт и уход',
    nameUk: 'Пральна машина (30–40 °C)',
    nameRu: 'Стиральная машина (30–40 °C)',
    peakW: 1800,
    durationUk: '1 прання',
    durationRu: '1 стирка',
    whPerCycle: 775,
    isHeavyHeating: true,
  },
  {
    id: 'water_boiler',
    category: 'household',
    categoryUk: 'Побут і догляд',
    categoryRu: 'Быт и уход',
    nameUk: 'Бойлер електричний (50–80 л)',
    nameRu: 'Бойлер электрический (50–80 л)',
    peakW: 1800,
    durationUk: '1 година нагріву',
    durationRu: '1 час нагрева',
    whPerCycle: 1800,
    isHeavyHeating: true,
  },
  {
    id: 'hair_dryer',
    category: 'household',
    categoryUk: 'Побут і догляд',
    categoryRu: 'Быт и уход',
    nameUk: 'Фен для волосся',
    nameRu: 'Фен для волос',
    peakW: 1800,
    durationUk: '5 хв сушіння',
    durationRu: '5 мин сушки',
    whPerCycle: 150,
  },
  {
    id: 'iron',
    category: 'household',
    categoryUk: 'Побут і догляд',
    categoryRu: 'Быт и уход',
    nameUk: 'Праска',
    nameRu: 'Утюг',
    peakW: 2000,
    durationUk: '15 хв прасування',
    durationRu: '15 мин глажки',
    whPerCycle: 275,
    isHeavyHeating: true,
  },
  {
    id: 'vacuum_cleaner',
    category: 'household',
    categoryUk: 'Побут і догляд',
    categoryRu: 'Быт и уход',
    nameUk: 'Пилосос (звичайний мережевий)',
    nameRu: 'Пылесос (обычный сетевой)',
    peakW: 1600,
    durationUk: '15 хв прибирання',
    durationRu: '15 мин уборки',
    whPerCycle: 400,
  },
] as const;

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
  let maxInductiveSurgeW = 0;
  let activeContinuousCount = 0;

  for (const sel of input.continuousSelections) {
    const spec = CONTINUOUS_MAP.get(sel.id);
    if (!spec || sel.qty <= 0 || sel.hours <= 0) continue;
    activeContinuousCount += 1;
    const boundedHours = Math.min(48, sel.hours);
    continuousWh += spec.avgWhPerHour * sel.qty * boundedHours;
    // Continuous appliances using avgWhPerHour are realistically weighted vs burst nominal
    steadyContinuousNominalW += spec.avgWhPerHour * sel.qty;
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

  const simultaneousBaseW = Math.round(steadyContinuousNominalW + concurrentShortW);
  const simultaneousPeakW = Math.max(
    simultaneousBaseW,
    Math.round(steadyContinuousNominalW * 0.75 + maxInductiveSurgeW),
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

  // Catalog matching: pick inverter, battery modules, and compatible kit
  const inverters = input.products
    .filter((p) => p.cat === 'inverters' && p.price > 0)
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 0,
      phases: parseInverterPhases(p),
      hybrid: isHybridInverter(p),
    }))
    .filter((x) => x.kw >= recommendedInverterKw * 0.85)
    .sort((a, b) => {
      const aPhaseScore = a.phases === recommendedPhases ? 2 : a.phases === null ? 1 : 0;
      const bPhaseScore = b.phases === recommendedPhases ? 2 : b.phases === null ? 1 : 0;
      if (aPhaseScore !== bPhaseScore) return bPhaseScore - aPhaseScore;
      if (a.hybrid !== b.hybrid) return a.hybrid ? -1 : 1;
      const diff = Math.abs(a.kw - recommendedInverterKw) - Math.abs(b.kw - recommendedInverterKw);
      if (diff !== 0) return diff;
      if (a.p.inStock !== b.p.inStock) return a.p.inStock ? -1 : 1;
      return a.p.price - b.p.price;
    });

  const matchedInverter = inverters[0]?.p ?? null;
  const invIsHv = matchedInverter ? isHighVoltageBatteryOrInverter(matchedInverter) : false;

  const batteries = input.products
    .filter(isBatteryModule)
    .map((p) => ({
      p,
      kwh: parseBatteryKwh(p),
      hv: isHighVoltageBatteryOrInverter(p),
    }))
    .sort((a, b) => {
      const aVolt = a.hv === invIsHv ? 1 : 0;
      const bVolt = b.hv === invIsHv ? 1 : 0;
      if (aVolt !== bVolt) return bVolt - aVolt;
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

  const kits = input.products
    .filter((p) => (p.isKit || p.cat === 'kits') && p.price > 0)
    .map((p) => ({
      p,
      kw: extractProductPowerKw(p) ?? 6,
      kwh: parseBatteryKwh(p),
    }))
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

  // Turnkey estimate: prefer hardware pair + $450 protection/installation OR matched kit price
  const hardwareUsd =
    (matchedInverter?.price ?? recommendedInverterKw * 195) +
    (matchedBattery ? matchedBattery.price * matchedBatteryModules : Math.round(recommendedBatteryTier.nominalKwh * 185)) +
    450;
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
