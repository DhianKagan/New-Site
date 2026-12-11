/**
 * Autonomous migration script: parses
 * "Расчёт потребления по бытовым приборам для сайта.xlsx"
 * via SheetJS (xlsx) and writes structured engineering data
 * to src/data/appliances.json.
 *
 * Run with Bun: bun run scripts/migrate-appliances.ts
 * Or Node/tsx: npx tsx scripts/migrate-appliances.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';

type ContinuousCategoryId =
  | 'comm'
  | 'gadgets'
  | 'office'
  | 'light'
  | 'cold'
  | 'heating'
  | 'climate'
  | 'security';

interface CategoryMapping {
  id: ContinuousCategoryId;
  categoryUk: string;
  categoryRu: string;
}

const CONTINUOUS_CATEGORIES: Record<string, CategoryMapping> = {
  'Связь и интернет': { id: 'comm', categoryUk: 'Зв’язок та інтернет', categoryRu: 'Связь и интернет' },
  'Гаджеты': { id: 'gadgets', categoryUk: 'Гаджети', categoryRu: 'Гаджеты' },
  'Офис и мультимедиа': { id: 'office', categoryUk: 'Офіс і мультимедіа', categoryRu: 'Офис и мультимедиа' },
  'Освещение': { id: 'light', categoryUk: 'Освітлення', categoryRu: 'Освещение' },
  'Холод': { id: 'cold', categoryUk: 'Холод', categoryRu: 'Холод' },
  'Отопление и вода': { id: 'heating', categoryUk: 'Опалення та вода', categoryRu: 'Отопление и вода' },
  'Климат': { id: 'climate', categoryUk: 'Клімат', categoryRu: 'Климат' },
  'Охрана и автоматика': { id: 'security', categoryUk: 'Охорона та автоматика', categoryRu: 'Охрана и автоматика' },
};

const SHORT_CYCLE_CATEGORIES: Record<string, { id: 'kitchen' | 'household'; categoryUk: string; categoryRu: string }> = {
  'Кухня': { id: 'kitchen', categoryUk: 'Кухня', categoryRu: 'Кухня' },
  'Быт и уход': { id: 'household', categoryUk: 'Побут і догляд', categoryRu: 'Быт и уход' },
};

interface ContinuousMetadata {
  id: string;
  nameUk: string;
  isCriticalDefault?: boolean;
  isInductiveSurge?: boolean;
  noteUk?: string;
  noteRu?: string;
}

const CONTINUOUS_META_BY_RU_NAME: Record<string, ContinuousMetadata> = {
  'Wi-Fi роутер': {
    id: 'wifi_router',
    nameUk: 'Wi-Fi роутер',
    isCriticalDefault: true,
    noteUk: 'працює постійно',
    noteRu: 'работает постоянно',
  },
  'ONU-терминал (оптоволокно / G-PON)': {
    id: 'onu_gpon',
    nameUk: 'ONU-термінал (оптоволокно / G-PON)',
    isCriticalDefault: true,
    noteUk: 'працює постійно',
    noteRu: 'работает постоянно',
  },
  'Зарядка смартфона (1 шт.)': {
    id: 'phone_charger',
    nameUk: 'Зарядка смартфона (1 шт.)',
    noteUk: '~1.5–2 год до 100%',
    noteRu: '~1.5–2 ч до 100%',
  },
  'Зарядка планшета (1 шт.)': {
    id: 'tablet_charger',
    nameUk: 'Зарядка планшета (1 шт.)',
  },
  'Ноутбук (офис / браузер)': {
    id: 'laptop_office',
    nameUk: 'Ноутбук (офіс / браузер)',
    isCriticalDefault: true,
  },
  'Игровой ноутбук / рабочая станция': {
    id: 'laptop_gaming',
    nameUk: 'Ігровий ноутбук / робоча станція',
  },
  'Стационарный ПК + монитор': {
    id: 'desktop_pc',
    nameUk: 'Стаціонарний ПК + монітор',
  },
  'Телевизор LED (43–55")': {
    id: 'tv_led',
    nameUk: 'Телевізор LED (43–55")',
  },
  'LED-освещение квартиры (1–2 комнаты)': {
    id: 'led_flat',
    nameUk: 'LED-освітлення квартири (1–2 кімнати)',
    isCriticalDefault: true,
    noteUk: 'увечері та вночі',
    noteRu: 'вечером и ночью',
  },
  'LED-освещение всего дома / большой квартиры': {
    id: 'led_house',
    nameUk: 'LED-освітлення всього будинку / великої квартири',
    isCriticalDefault: true,
    noteUk: 'увечері та вночі',
    noteRu: 'вечером и ночью',
  },
  'Холодильник (инверторный, класс A+/A++)': {
    id: 'fridge_inverter',
    nameUk: 'Холодильник (інверторний, A+/A++)',
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'середнє 35–40 Вт·год/год (циклічний)',
    noteRu: 'среднее 35–40 Вт·ч/ч (циклический)',
  },
  'Холодильник (обычный / двухкамерный)': {
    id: 'fridge_standard',
    nameUk: 'Холодильник (звичайний / двокамерний)',
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 700–900 Вт · сер. 50–55 Вт·год/год',
    noteRu: 'пуск 700–900 Вт · ср. 50–55 Вт·ч/ч',
  },
  'Морозильная камера (отдельная)': {
    id: 'freezer',
    nameUk: 'Морозильна камера (окрема)',
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 600–800 Вт · сер. 40–45 Вт·год/год',
    noteRu: 'пуск 600–800 Вт · ср. 40–45 Вт·ч/ч',
  },
  'Газовый котёл (турбированный, плата + насос)': {
    id: 'gas_boiler',
    nameUk: 'Газовий котел (турбований, плата + насос)',
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'сер. 70–85 Вт·год/год (робота пальника)',
    noteRu: 'ср. 70–85 Вт·ч/ч (работа горелки)',
  },
  'Циркуляционный насос отопления (1 контур)': {
    id: 'circ_pump',
    nameUk: 'Циркуляційний насос опалення (1 контур)',
    isCriticalDefault: true,
  },
  'Насос скважины / станция водоснабжения': {
    id: 'well_pump',
    nameUk: 'Насос свердловини / станція водопостачання',
    isCriticalDefault: true,
    isInductiveSurge: true,
    noteUk: 'пуск 1800–2200 Вт · сер. 80–120 Вт·год/год',
    noteRu: 'пуск 1800–2200 Вт · ср. 80–120 Вт·ч/ч',
  },
  'Кондиционер (инверторный, 9–12 BTU)': {
    id: 'ac_inverter',
    nameUk: 'Кондиціонер (інверторний, 9–12 BTU)',
    noteUk: 'сер. 450–550 Вт·год/год після виходу на режим',
    noteRu: 'ср. 450–550 Вт·ч/ч после выхода на режим',
  },
  'Вентилятор напольный': {
    id: 'floor_fan',
    nameUk: 'Вентилятор підлоговий',
  },
  'Видеонаблюдение (NVR + 4 камеры) + сигнализация': {
    id: 'cctv_alarm',
    nameUk: 'Відеонаблюдение (NVR + 4 камери) + сигналізація',
    isCriticalDefault: true,
  },
  'Автоматика откатных ворот / роллеты': {
    id: 'gate_auto',
    nameUk: 'Автоматика відкатних воріт / ролети',
    isInductiveSurge: true,
    noteUk: 'середнє 5–10 Вт·год/год (короткі цикли)',
    noteRu: 'среднее 5–10 Вт·ч/ч (короткие циклы)',
  },
};

// Keep exact Ukrainian copy where needed
CONTINUOUS_META_BY_RU_NAME['Видеонаблюдение (NVR + 4 камеры) + сигнализация'].nameUk =
  'Відеоспостереження (NVR + 4 камери) + сигналізація';

const CONTINUOUS_DISPLAY_NAME_OVERRIDES: Record<string, { nameRu?: string }> = {
  'Холодильник (инверторный, класс A+/A++)': { nameRu: 'Холодильник (инверторный, A+/A++)' },
};

interface ShortCycleMetadata {
  id: string;
  nameUk: string;
  durationUk: string;
  durationRu: string;
  isHeavyHeating?: boolean;
}

const SHORT_CYCLE_META_BY_RU_NAME: Record<string, ShortCycleMetadata> = {
  'Электрочайник': {
    id: 'kettle',
    nameUk: 'Електрочайник',
    durationUk: '1 кип’ятіння (3–4 хв)',
    durationRu: '1 кипячение (3–4 мин)',
    isHeavyHeating: true,
  },
  'Микроволновая печь (СВЧ)': {
    id: 'microwave',
    nameUk: 'Мікрохвильова піч (НВЧ)',
    durationUk: '1 розігрів (3 хв)',
    durationRu: '1 разогрев (3 мин)',
  },
  'Кофемашина автоматическая': {
    id: 'coffee_machine',
    nameUk: 'Кавомашина автоматична',
    durationUk: '1 чашка (1.5–2 хв)',
    durationRu: '1 чашка (1.5–2 мин)',
  },
  'Тостер / электрогриль': {
    id: 'toaster_grill',
    nameUk: 'Тостер / електрогриль',
    durationUk: '1 цикл (4–5 хв)',
    durationRu: '1 цикл (4–5 мин)',
  },
  'Индукционная / электроконфорка (1 зона)': {
    id: 'induction_zone',
    nameUk: 'Індукційна / електроконфорка (1 зона)',
    durationUk: '15 хв готування',
    durationRu: '15 мин готовки',
    isHeavyHeating: true,
  },
  'Духовой шкаф электрический': {
    id: 'electric_oven',
    nameUk: 'Духова шафа електрична',
    durationUk: '30 хв готування',
    durationRu: '30 мин готовки',
    isHeavyHeating: true,
  },
  'Посудомоечная машина': {
    id: 'dishwasher',
    nameUk: 'Посудомийна машина',
    durationUk: '1 стандартна мийка',
    durationRu: '1 стандартная мойка',
    isHeavyHeating: true,
  },
  'Стиральная машина (режим 30–40 °C)': {
    id: 'washing_machine',
    nameUk: 'Пральна машина (30–40 °C)',
    durationUk: '1 прання',
    durationRu: '1 стирка',
    isHeavyHeating: true,
  },
  'Бойлер электрический (нагрев 50–80 л)': {
    id: 'water_boiler',
    nameUk: 'Бойлер електричний (50–80 л)',
    durationUk: '1 година нагріву',
    durationRu: '1 час нагрева',
    isHeavyHeating: true,
  },
  'Фен для волос': {
    id: 'hair_dryer',
    nameUk: 'Фен для волосся',
    durationUk: '5 хв сушіння',
    durationRu: '5 мин сушки',
  },
  'Утюг': {
    id: 'iron',
    nameUk: 'Праска',
    durationUk: '15 хв прасування',
    durationRu: '15 мин глажки',
    isHeavyHeating: true,
  },
  'Пылесос (обычный сетевой)': {
    id: 'vacuum_cleaner',
    nameUk: 'Пилосос (звичайний мережевий)',
    durationUk: '15 хв прибирання',
    durationRu: '15 мин уборки',
  },
};

const SHORT_CYCLE_DISPLAY_NAME_OVERRIDES: Record<string, { nameRu?: string }> = {
  'Стиральная машина (режим 30–40 °C)': { nameRu: 'Стиральная машина (30–40 °C)' },
  'Бойлер электрический (нагрев 50–80 л)': { nameRu: 'Бойлер электрический (50–80 л)' },
};

function parseWattValue(cell: unknown): { value: number; min: number; max: number; raw: string } {
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    const rounded = Math.round(cell);
    return { value: rounded, min: rounded, max: rounded, raw: String(cell) };
  }
  const raw = String(cell ?? '').trim();
  const normalized = raw.replace(/\s+/g, '').replace(',', '.');
  const rangeMatch = normalized.match(/^(\d+(?:\.\d+)?)[–\-—](\d+(?:\.\d+)?)$/);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    return {
      value: Math.round((min + max) / 2),
      min,
      max,
      raw,
    };
  }
  const singleMatch = normalized.match(/(\d+(?:\.\d+)?)/);
  const num = singleMatch ? Math.round(Number(singleMatch[1])) : 0;
  return { value: num, min: num, max: num, raw };
}

function slugifyFallback(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9а-яёіїєґ]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'appliance';
}

function migrateExcelToJson(): void {
  const inputPath = path.resolve(
    process.cwd(),
    process.argv[2] || 'Расчёт потребления по бытовым приборам для сайта.xlsx',
  );
  const outputPath = path.resolve(process.cwd(), 'src/data/appliances.json');

  if (!fs.existsSync(inputPath)) {
    throw new Error(`Excel file not found: ${inputPath}`);
  }

  const workbook = XLSX.readFile(inputPath);
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook does not contain any worksheets');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  // Locate column offset dynamically (sheet uses col C = index 2, or col A = index 0)
  let colOffset = 2;
  for (const row of rows) {
    const idx = row.findIndex((cell) => String(cell ?? '').trim() === 'Категория');
    if (idx !== -1) {
      colOffset = idx;
      break;
    }
  }

  let section: 'none' | 'continuous' | 'short' | 'notes' = 'none';
  const continuousAppliances: Record<string, unknown>[] = [];
  const shortCycleAppliances: Record<string, unknown>[] = [];
  let idle1PhaseW = 45;
  let idle3PhaseW = 80;
  let singlePhaseLimitW = 5500;
  let threePhasePerPhaseLimitW = 3300;
  const parsedBatteryTiersFromSheet: Array<{ nominalKwh: number; usableWh: number }> = [];

  for (const row of rows) {
    const c0 = String(row[colOffset] ?? '').trim();
    const c1 = String(row[colOffset + 1] ?? '').trim();
    const joined = row.map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');

    if (/^1\.\s*Приборы длительной/i.test(c0)) {
      section = 'continuous';
      continue;
    }
    if (/^2\.\s*Кратковременная техника/i.test(c0)) {
      section = 'short';
      continue;
    }
    if (/Короткая памятка/i.test(c0)) {
      section = 'notes';
      continue;
    }
    if (c0 === 'Категория' || !c0) {
      if (section === 'notes' && joined) {
        // Parse notes below
      } else {
        continue;
      }
    }

    if (section === 'continuous' && c1) {
      const cat = CONTINUOUS_CATEGORIES[c0];
      if (!cat) continue;
      const meta = CONTINUOUS_META_BY_RU_NAME[c1];
      const nominal = parseWattValue(row[colOffset + 2]);
      const peak = parseWattValue(row[colOffset + 3]);
      const avgWh = parseWattValue(row[colOffset + 4]);
      const algoNote = String(row[colOffset + 5] ?? '').trim();
      const displayOverride = CONTINUOUS_DISPLAY_NAME_OVERRIDES[c1];

      continuousAppliances.push({
        id: meta?.id ?? slugifyFallback(c1),
        category: cat.id,
        categoryUk: cat.categoryUk,
        categoryRu: cat.categoryRu,
        nameUk: meta?.nameUk ?? c1,
        nameRu: displayOverride?.nameRu ?? c1,
        nominalW: nominal.value,
        peakW: peak.value,
        peakRangeW: peak.min !== peak.max ? [peak.min, peak.max] : undefined,
        avgWhPerHour: avgWh.value,
        avgRangeWhPerHour: avgWh.min !== avgWh.max ? [avgWh.min, avgWh.max] : undefined,
        isCriticalDefault: meta?.isCriticalDefault ?? false,
        isInductiveSurge: meta?.isInductiveSurge ?? (peak.max >= nominal.value * 2 && peak.max >= 250),
        noteUk: meta?.noteUk,
        noteRu: meta?.noteRu,
        algorithmNoteRu: algoNote || undefined,
      });
    } else if (section === 'short' && c1) {
      const cat = SHORT_CYCLE_CATEGORIES[c0];
      if (!cat) continue;
      const meta = SHORT_CYCLE_META_BY_RU_NAME[c1];
      const peak = parseWattValue(row[colOffset + 2]);
      const rawDuration = String(row[colOffset + 3] ?? '').trim();
      const cycleWh = parseWattValue(row[colOffset + 4]);
      const displayOverride = SHORT_CYCLE_DISPLAY_NAME_OVERRIDES[c1];

      shortCycleAppliances.push({
        id: meta?.id ?? slugifyFallback(c1),
        category: cat.id,
        categoryUk: cat.categoryUk,
        categoryRu: cat.categoryRu,
        nameUk: meta?.nameUk ?? c1,
        nameRu: displayOverride?.nameRu ?? c1,
        peakW: peak.value,
        durationUk: meta?.durationUk ?? rawDuration,
        durationRu: meta?.durationRu ?? rawDuration,
        whPerCycle: cycleWh.value,
        whPerCycleRange: cycleWh.min !== cycleWh.max ? [cycleWh.min, cycleWh.max] : undefined,
        isHeavyHeating: meta?.isHeavyHeating ?? false,
      });
    } else if (section === 'notes' && joined) {
      const idle1Match = joined.match(/1\s*фаза\):\s*\+?(\d+)\s*Вт/i);
      if (idle1Match) idle1PhaseW = Number(idle1Match[1]);

      const idle3Match = joined.match(/3\s*фаз[ыи]\):\s*\+?(\d+)\s*Вт/i);
      if (idle3Match) idle3PhaseW = Number(idle3Match[1]);

      const singlePhaseMatch = joined.match(/не превышает\s*(\d+(?:[.,]\d+)?)\s*кВт/i);
      if (singlePhaseMatch) {
        singlePhaseLimitW = Math.round(Number(singlePhaseMatch[1].replace(',', '.')) * 1000);
      }

      const threePhaseMatch = joined.match(/до\s*~?(\d+(?:[.,]\d+)?)\s*кВт на фазу/i);
      if (threePhaseMatch) {
        threePhasePerPhaseLimitW = Math.round(Number(threePhaseMatch[1].replace(',', '.')) * 1000);
      }

      const tierMatch = joined.match(/Полезная\s*ёмкость\s*(\d+(?:[.,]\d+)?)\s*кВт·ч\s*~\s*([\d\s]+)\s*Вт·ч/i);
      if (tierMatch) {
        parsedBatteryTiersFromSheet.push({
          nominalKwh: Number(tierMatch[1].replace(',', '.')),
          usableWh: Number(tierMatch[2].replace(/\s+/g, '')),
        });
      }
    }
  }

  const tierTemplates: Record<number, { labelUk: string; labelRu: string; modulesHintUk: string; modulesHintRu: string }> = {
    5.12: {
      labelUk: '5.12 кВт·год (корисно ~4 600 Вт·год)',
      labelRu: '5.12 кВт·ч (полезно ~4 600 Вт·ч)',
      modulesHintUk: '1 × 5.12 кВт·год LiFePO4 (90% DoD)',
      modulesHintRu: '1 × 5.12 кВт·ч LiFePO4 (90% DoD)',
    },
    10.24: {
      labelUk: '10.24 кВт·год (корисно ~9 200 Вт·год)',
      labelRu: '10.24 кВт·ч (полезно ~9 200 Вт·ч)',
      modulesHintUk: '2 × 5.12 або 1 × 10.2 кВт·год LiFePO4',
      modulesHintRu: '2 × 5.12 или 1 × 10.2 кВт·ч LiFePO4',
    },
    16: {
      labelUk: '16.0 кВт·год (корисно ~14 400 Вт·год)',
      labelRu: '16.0 кВт·ч (полезно ~14 400 Вт·ч)',
      modulesHintUk: '1 × 16 кВт·год або 3 × 5.12 кВт·год LiFePO4',
      modulesHintRu: '1 × 16 кВт·ч или 3 × 5.12 кВт·ч LiFePO4',
    },
  };

  const baseTiers = (parsedBatteryTiersFromSheet.length > 0
    ? parsedBatteryTiersFromSheet
    : [
        { nominalKwh: 5.12, usableWh: 4600 },
        { nominalKwh: 10.24, usableWh: 9200 },
        { nominalKwh: 16.0, usableWh: 14400 },
      ]
  ).map((t) => ({
    ...t,
    ...(tierTemplates[t.nominalKwh] ?? {
      labelUk: `${t.nominalKwh} кВт·год (корисно ~${t.usableWh} Вт·год)`,
      labelRu: `${t.nominalKwh} кВт·ч (полезно ~${t.usableWh} Вт·ч)`,
      modulesHintUk: `${t.nominalKwh} кВт·год LiFePO4 (90% DoD)`,
      modulesHintRu: `${t.nominalKwh} кВт·ч LiFePO4 (90% DoD)`,
    }),
  }));

  // Extended commercial/large home tiers derived consistently at 90% DoD
  const batteryTiers = [
    ...baseTiers,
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
  ];

  const payload = {
    sourceFile: path.basename(inputPath),
    generatedAt: new Date().toISOString(),
    rules: {
      inverterIdleWhPerHour: {
        '1': idle1PhaseW,
        '3': idle3PhaseW,
      },
      singlePhaseLimitW,
      threePhasePerPhaseLimitW,
    },
    batteryTiers,
    continuousAppliances,
    shortCycleAppliances,
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(
    `Migrated ${continuousAppliances.length} continuous + ${shortCycleAppliances.length} short-cycle appliances and ${batteryTiers.length} battery tiers -> ${path.relative(process.cwd(), outputPath)}`,
  );
}

migrateExcelToJson();
