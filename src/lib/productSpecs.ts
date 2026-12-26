import type { Product } from '../types.ts';
import { localizeCatalogText } from './i18n.ts';

export type ProductSpecBadgeIcon =
  | 'power'
  | 'battery'
  | 'voltage'
  | 'phases'
  | 'panel'
  | 'tech'
  | 'type'
  | 'cycles'
  | 'mppt'
  | 'generic';

export type ProductSpecBadgeTone = 'sky' | 'emerald' | 'amber' | 'indigo' | 'slate';

export interface ProductSpecBadge {
  id: string;
  icon: ProductSpecBadgeIcon;
  label: string;
  value: string;
  tone: ProductSpecBadgeTone;
  sourceSpecKey?: string;
}

const BMS_ACCESSORY_RE = /\b(bms|pdu|tbms|bdu)\b|блок\s*управл|блок\s*керув|база\s+для|комунікац/i;

function normalizeSlugText(value: string): string {
  return value.replace(/-/g, ' ').replace(/_/g, ' ');
}

function getCombinedText(product: Product): string {
  const specsText = product.specs.map(([k, v]) => `${k} ${v}`).join(' ');
  return `${product.title} ${specsText} ${normalizeSlugText(product.id || '')} ${product.description || ''}`;
}

export function isBatteryAccessory(product: Product): boolean {
  return BMS_ACCESSORY_RE.test(`${product.title} ${product.id}`);
}

/**
 * Extracts inverter/kit nominal power in kW from specs, title, or id slug.
 * Strictly ignores energy values (kWh / кВт·год).
 */
export function extractProductInverterPowerKw(product: Product): number | null {
  const powerSpec = product.specs.find(([k]) => /потужн|мощн|power/i.test(k));
  if (powerSpec) {
    const rawVal = powerSpec[1].replace(',', '.');
    if (!/(?:квт|kw)[\s*·-]*год|kwh/i.test(rawVal)) {
      const match = rawVal.match(/(\d+(?:\.\d+)?)/);
      if (match) {
        const num = Number.parseFloat(match[1]);
        if (Number.isFinite(num) && num > 0) {
          const isWattsOnly =
            /(?:^|\s|\d)(?:Вт|W|Wp)(?![a-zA-Zа-яА-ЯіІїЇєЄґҐ])/i.test(rawVal) &&
            !/(?:кВт|kW)/i.test(rawVal);
          return isWattsOnly ? num / 1000 : num;
        }
      }
    }
  }

  const titleMatch = product.title
    .replace(',', '.')
    .match(/(\d+(?:\.\d+)?)\s*(?:кВт|kW)(?![\s*·-]*год|h\b|[a-zA-Zа-яА-ЯіІїЇєЄґҐ])/i);
  if (titleMatch) {
    const num = Number.parseFloat(titleMatch[1]);
    if (Number.isFinite(num) && num > 0) return num;
  }

  const slugMatch = product.id.match(/(?:^|-)(\d+(?:-\d+)?)k(?:w|vt)?(?:-|$)/i);
  if (slugMatch && product.cat !== 'panels' && product.cat !== 'batteries') {
    const parsed = Number.parseFloat(slugMatch[1].replace('-', '.'));
    if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 200) return parsed;
  }

  return null;
}

/**
 * Extracts solar panel rated power in Watts (W / Wp) from specs, title, id slug, or model suffix.
 */
export function extractSolarPanelPowerW(product: Product): number | null {
  if (product.cat !== 'panels') return null;

  const powerSpec = product.specs.find(([k]) => /потужн|мощн|power/i.test(k));
  if (powerSpec) {
    const rawVal = powerSpec[1].replace(',', '.');
    const match = rawVal.match(/(\d{3,4}(?:\.\d+)?)/);
    if (match) {
      const num = Number.parseFloat(match[1]);
      if (Number.isFinite(num) && num >= 100 && num <= 1000) return Math.round(num);
    }
  }

  const titleMatch = product.title
    .replace(',', '.')
    .match(/(\d{3})\s*(?:вт|wp|w)(?![a-zA-Zа-яА-ЯіІїЇєЄґҐ])/i);
  if (titleMatch) {
    const num = Number(titleMatch[1]);
    if (num >= 100 && num <= 1000) return num;
  }

  const modelMatch = product.title.match(/(?:^|[-/\s])([3-7]\d{2})(?:m|w|wp|lb|gd|ht|bdv|lr)?(?:\s|$|\/|\)|-)/i);
  if (modelMatch) {
    const num = Number(modelMatch[1]);
    if (num >= 300 && num <= 760) return num;
  }

  const idMatch = product.id.match(/(?:^|-)([3-7]\d{2})(?:w|wp|vt)?(?:-|$)/i);
  if (idMatch) {
    const num = Number(idMatch[1]);
    if (num >= 300 && num <= 760) return num;
  }

  return null;
}

/**
 * Extracts battery voltage in Volts (e.g. 12, 24, 25.6, 48, 51.2, 102.4) from specs, title, or id slug.
 */
export function extractBatteryVoltageV(product: Product): number | null {
  const voltageSpec = product.specs.find(([k]) => /напруг|напряж|voltage/i.test(k));
  if (voltageSpec) {
    const raw = voltageSpec[1].replace(',', '.');
    // Prefer exact nominal lithium voltage like 51.2 or 25.6 if present
    const decimalMatch = raw.match(/(\d+\.\d+)\s*(?:в|v)\b/i);
    if (decimalMatch) {
      const val = Number.parseFloat(decimalMatch[1]);
      if (Number.isFinite(val) && val > 0 && val <= 1000) return val;
    }
    const intMatch = raw.match(/(\d{2,3})\s*(?:в|v)\b/i);
    if (intMatch) {
      const val = Number.parseFloat(intMatch[1]);
      if (Number.isFinite(val) && val > 0 && val <= 1000) return val;
    }
  }

  const titleMatch = product.title
    .replace(',', '.')
    .match(/(\d{2,3}(?:\.\d+)?)\s*(?:в|v)(?![a-zA-Zа-яА-ЯіІїЇєЄґҐ])/i);
  if (titleMatch) {
    const val = Number.parseFloat(titleMatch[1]);
    if (Number.isFinite(val) && val >= 10 && val <= 1000) return val;
  }

  // Handle slugs like "...-25-6v-200ah" or "...-51-2v-100ah"
  const slugDecMatch = product.id.match(/(?:^|-)(\d{2})-(\d)v(?:-|$)/i);
  if (slugDecMatch) {
    const val = Number.parseFloat(`${slugDecMatch[1]}.${slugDecMatch[2]}`);
    if (Number.isFinite(val) && val >= 10 && val <= 1000) return val;
  }
  const slugIntMatch = product.id.match(/(?:^|-)(\d{2,3})v(?:-|$)/i);
  if (slugIntMatch) {
    const val = Number.parseFloat(slugIntMatch[1]);
    if (Number.isFinite(val) && val >= 10 && val <= 1000) return val;
  }

  return null;
}

/**
 * Extracts battery charge capacity in Ah (e.g. 100, 200, 230, 314) from specs, title, or id slug.
 */
export function extractBatteryAh(product: Product): number | null {
  const ahSpec = product.specs.find(([k, v]) => /ємність|емкость|а[·\s]*год|ah/i.test(`${k} ${v}`));
  if (ahSpec) {
    const m = ahSpec[1].replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(?:а[·\s]*год|ah)\b/i);
    if (m) {
      const val = Number.parseFloat(m[1]);
      if (Number.isFinite(val) && val >= 10 && val <= 2000) return Math.round(val);
    }
  }

  const titleMatch = product.title.replace(',', '.').match(/(\d{2,4})\s*(?:а[·\s]*год|ah)(?![a-zA-Zа-яА-ЯіІїЇєЄґҐ])/i);
  if (titleMatch) {
    const val = Number(titleMatch[1]);
    if (val >= 10 && val <= 2000) return val;
  }

  const slugMatch = product.id.match(/(?:^|-)(\d{2,4})ah(?:-|$)/i);
  if (slugMatch) {
    const val = Number(slugMatch[1]);
    if (val >= 10 && val <= 2000) return val;
  }

  return null;
}

/**
 * Extracts battery / kit energy capacity in kWh from specs, title, id slug, or V×Ah calculation.
 * Returns null for BMS/PDU accessories and products without identifiable capacity.
 */
export function extractBatteryCapacityKwh(product: Product): number | null {
  if (product.cat === 'batteries' && isBatteryAccessory(product)) return null;

  // Handle kit multiplier in title, e.g. "2х АКБ 5.3 кВт·год"
  const multMatch = product.title
    .replace(',', '.')
    .match(/(\d+)\s*[xх×]\s*(?:акб|батар\S*|акум\S*)?\s*(\d+(?:\.\d+)?)\s*(?:квт[*·\s]*год|kwh)/i);
  if (multMatch) {
    const count = Number(multMatch[1]);
    const unitKwh = Number.parseFloat(multMatch[2]);
    if (Number.isFinite(count) && count >= 1 && count <= 16 && Number.isFinite(unitKwh) && unitKwh > 0) {
      return Math.round(count * unitKwh * 100) / 100;
    }
  }

  const capSpec = product.specs.find(([k]) => /ємність|емкость|capacity/i.test(k));
  if (capSpec) {
    const m = capSpec[1].replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(?:квт[*·\s]*год|kwh)/i);
    if (m) {
      const val = Number.parseFloat(m[1]);
      if (Number.isFinite(val) && val > 0 && val <= 500) return Math.round(val * 100) / 100;
    }
  }

  const titleMatch = `${product.title} ${product.sku}`
    .replace(',', '.')
    .match(/(\d+(?:\.\d+)?)\s*(?:квт[*·\s]*год|kwh)/i);
  if (titleMatch) {
    const val = Number.parseFloat(titleMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 500) return Math.round(val * 100) / 100;
  }

  const v = extractBatteryVoltageV(product);
  const ah = extractBatteryAh(product);
  if (v !== null && ah !== null && v <= 100) {
    const kwh = (v * ah) / 1000;
    if (Number.isFinite(kwh) && kwh >= 0.5 && kwh <= 100) {
      return Math.round(kwh * 100) / 100;
    }
  }

  return null;
}

export function extractPhaseCount(product: Product): 1 | 3 | null {
  const specPhase = product.specs.find(([k]) => /мережа|сеть|фаз|phase/i.test(k))?.[1] ?? '';
  const text = `${specPhase} ${product.title} ${product.id}`;
  if (/1[\s-]*фаз|однофаз|sg\d+lp1|[xх]1[-_\s]|og648|4024|6248|pv18-/i.test(text)) return 1;
  if (/3[\s-]*фаз|трифаз|трехфаз|sg\d*[lh]p3|[xх]3[-_\s]|gr3p|gc\d+k|ktl|sun[-\s]?(?:1[2-9]|[2-9]\d|\d{3})k[-\s]?g/i.test(text)) return 3;
  return null;
}

const HV_SIGNAL_RE =
  /високовольт|высоковольт|high\s*voltage|\(hv\)|\bhv\b|sg\d*hp[13]\b|\bhp[13]\b|\bult\b|x3-aelio|x3-ies|bos-g|tb-hr|t-hs5\.1|t-bat\s*h\s*s|t-bat\s*h\d/i;
const LV_SIGNAL_RE =
  /низьковольт|низковольт|low\s*voltage|\(lv\)|\blv\b|sg\d*lp[13]\b|\blp[13]\b|(?:\d(?:\.\d)?|k)lv\b|48\s*\/\s*51[.,]2|51[.,]2\s*(?:в|v)|25[.,]6\s*(?:в|v)|48\s*(?:в|v)|24\s*(?:в|v)/i;

function classifyVoltageText(text: string): 'LV' | 'HV' | null {
  if (!text) return null;
  if (HV_SIGNAL_RE.test(text)) return 'HV';
  if (LV_SIGNAL_RE.test(text)) return 'LV';
  // SolaX / PROSOLAX X1-HYBRID / X3-HYBRID M/D models without explicit LV suffix are high-voltage (HV)
  if (/[xх][13]-hybrid\b/i.test(text) && !/lv\b/i.test(text)) return 'HV';
  return null;
}

export function extractVoltageSystem(product: Product): 'LV' | 'HV' | null {
  // Tiered precedence prevents stale URL slugs (e.g. old hp3 slug on an LP3/48V inverter)
  // or marketing comparisons in description from overriding the actual title/specs.
  const titleMatch = classifyVoltageText(product.title || '');
  if (titleMatch) return titleMatch;

  const specsText = product.specs.map(([k, v]) => `${k} ${v}`).join(' ');
  const specsMatch = classifyVoltageText(specsText);
  if (specsMatch) return specsMatch;

  const idMatch = classifyVoltageText(normalizeSlugText(product.id || ''));
  if (idMatch) return idMatch;

  const descMatch = classifyVoltageText(product.description || '');
  if (descMatch) return descMatch;

  const v = extractBatteryVoltageV(product);
  if (v !== null) {
    return v >= 100 ? 'HV' : 'LV';
  }
  return null;
}

export type EquipmentVoltageClass = '24V' | '48V' | 'HV';

export type IncompatibilityReason =
  | 'brand_mismatch'
  | 'voltage_mismatch'
  | 'ongrid_inverter'
  | 'slave_battery'
  | 'unknown_voltage'
  | 'missing_brand';

export function normalizeEquipmentBrand(brand: string | null | undefined): string {
  const cleaned = String(brand || '').trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned === 'prosolax' || cleaned.startsWith('solax')) return 'solax';
  return cleaned;
}

export function isSlaveOnlyBattery(product: Product): boolean {
  return /\bslave\b/i.test(`${product.title} ${product.id}`);
}

export function isStackableBduBattery(product: Product): boolean {
  return /\bstack\s*100\b/i.test(`${product.title} ${product.id}`);
}

export function getEquipmentVoltageClass(product: Product): EquipmentVoltageClass | null {
  const sys = extractVoltageSystem(product);
  if (sys === 'HV') return 'HV';
  const text = `${product.id} ${product.title} ${product.specs.map(([k, v]) => `${k} ${v}`).join(' ')}`;
  if (/(?:^|[^\d])(?:24|25[.,-]6)\s*(?:в|v)\b|lp16-24|pv18-4024/i.test(text)) {
    return '24V';
  }
  if (sys === 'LV') return '48V';
  return null;
}

export function checkInverterBatteryCompatibility(
  inverter: Product,
  battery: Product,
): { compatible: boolean; reason?: IncompatibilityReason } {
  if (extractInverterKind(inverter) === 'ongrid') {
    return { compatible: false, reason: 'ongrid_inverter' };
  }
  if (isSlaveOnlyBattery(battery)) {
    return { compatible: false, reason: 'slave_battery' };
  }
  const invBrand = normalizeEquipmentBrand(inverter.brand);
  const batBrand = normalizeEquipmentBrand(battery.brand);
  if (!invBrand || !batBrand) {
    return { compatible: false, reason: 'missing_brand' };
  }
  if (invBrand !== batBrand) {
    return { compatible: false, reason: 'brand_mismatch' };
  }
  const invVolt = getEquipmentVoltageClass(inverter);
  const batVolt = getEquipmentVoltageClass(battery);
  if (!invVolt || !batVolt) {
    return { compatible: false, reason: 'unknown_voltage' };
  }
  if (invVolt !== batVolt) {
    return { compatible: false, reason: 'voltage_mismatch' };
  }
  return { compatible: true };
}

export function hasCompatibleBattery(inverter: Product, batteries: readonly Product[]): boolean {
  return batteries.some((b) => checkInverterBatteryCompatibility(inverter, b).compatible);
}

export function extractInverterKind(product: Product): 'hybrid' | 'ongrid' | 'offgrid' | null {
  if (product.cat !== 'inverters') return null;
  const text = `${product.id} ${product.title} ${product.description}`.toLowerCase();
  if (
    text.includes('гібрид') ||
    text.includes('гибрид') ||
    text.includes('hybrid') ||
    /sg\d+[lh]p|x1-hyb|x1-lite|x3-neo|x3-ult|x3-aelio|h1-hybrid|h3-hybrid/.test(text)
  ) {
    return 'hybrid';
  }
  if (
    text.includes('мережев') ||
    text.includes('сетев') ||
    text.includes('on-grid') ||
    text.includes('sun2000') ||
    text.includes('x3-pro') ||
    text.includes('s5-gr') ||
    text.includes('s6-gc') ||
    text.includes('x3-fth') ||
    /-\d+k-g\d*/.test(text)
  ) {
    return 'ongrid';
  }
  if (text.includes('автоном') || text.includes('off-grid') || text.includes('pv18-')) {
    return 'offgrid';
  }
  return null;
}

function extractBatteryCycles(product: Product): string | null {
  const text = getCombinedText(product);
  const m = text.match(/(?:>|≥|до|понад|более)?\s*(\d{3,5})\s*(?:\+\s*)?(?:цикл|cycles?)/i);
  if (m) {
    const n = Number(m[1].replace(/\s/g, ''));
    if (n >= 1000 && n <= 20000) return `${n.toLocaleString('uk-UA')}+`;
  }
  return null;
}

function extractBatteryTech(product: Product): string | null {
  const spec = product.specs.find(([k]) => /технолог|хім|хим|chemistry/i.test(k));
  if (spec && spec[1].trim()) return spec[1].trim();
  const text = getCombinedText(product);
  if (/lifepo4|літій-залізо|литий-железо|lfp/i.test(text)) return 'LiFePO4';
  if (/\bagm\b/i.test(text)) return 'AGM';
  if (/\bgel\b|гелев/i.test(text)) return 'GEL';
  return null;
}

function extractMpptCount(product: Product): number | null {
  const text = getCombinedText(product);
  const m = text.match(/(\d)\s*mppt/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 12) return n;
  }
  return null;
}

function extractSolarModuleType(product: Product): string | null {
  const spec = product.specs.find(([k]) => /тип\s*модул|тип\s*панел|технолог/i.test(k));
  if (spec && spec[1].trim()) return spec[1].trim();
  const text = `${product.title} ${product.description || ''}`;
  const isBifacial = /bifacial|bifacical|двосторон|двухсторон|double\s*glass|dual\s*glass/i.test(text);
  const isNType = /n-?type|topcon/i.test(text);
  if (isBifacial && isNType) return 'Bifacial N-Type';
  if (isBifacial) return 'Bifacial';
  if (isNType) return 'N-Type';
  if (/mono|монокрист/i.test(text)) return 'Mono';
  return null;
}

function extractDimensions(product: Product): string | null {
  const m = `${product.title} ${product.specs.map(([, v]) => v).join(' ')}`.match(
    /(\d{4}\s*[хx×]\s*\d{3,4}(?:\s*[хx×]\s*\d{2,3})?)\s*(?:mm|мм)?/i,
  );
  if (m) return `${m[1].replace(/\s+/g, '').replace(/[xх]/gi, '×')} мм`;
  return null;
}

function formatKwhValue(kwh: number, isRussian: boolean): string {
  const num = Number.isInteger(kwh) ? String(kwh) : String(Number(kwh.toFixed(2))).replace('.', '.');
  return isRussian ? `${num} кВт·ч` : `${num} кВт·год`;
}

function formatKwValue(kw: number): string {
  const num = Number.isInteger(kw) ? String(kw) : String(Number(kw.toFixed(1)));
  return `${num} кВт`;
}

/**
 * Builds crisp, prioritized key-characteristic badges for ProductModal.
 */
export function getProductKeySpecBadges(product: Product, isRussian: boolean): ProductSpecBadge[] {
  const badges: ProductSpecBadge[] = [];
  const t = (uk: string, ru: string) => (isRussian ? ru : uk);

  if (product.cat === 'batteries') {
    const kwh = extractBatteryCapacityKwh(product);
    if (kwh !== null) {
      badges.push({
        id: 'capacity_kwh',
        icon: 'battery',
        label: t('Ємність', 'Ёмкость'),
        value: formatKwhValue(kwh, isRussian),
        tone: 'emerald',
        sourceSpecKey: 'ємність',
      });
    }

    const voltage = extractBatteryVoltageV(product);
    const system = extractVoltageSystem(product);
    if (voltage !== null) {
      badges.push({
        id: 'voltage',
        icon: 'voltage',
        label: t('Напруга', 'Напряжение'),
        value: `${Number.isInteger(voltage) ? voltage : voltage.toFixed(1)} В${system ? ` (${system})` : ''}`,
        tone: 'sky',
        sourceSpecKey: 'напруга',
      });
    } else if (system) {
      badges.push({
        id: 'system_voltage',
        icon: 'voltage',
        label: t('Тип системи', 'Тип системы'),
        value: system === 'HV' ? t('Високовольтна (HV)', 'Высоковольтная (HV)') : t('Низьковольтна (LV)', 'Низковольтная (LV)'),
        tone: 'indigo',
        sourceSpecKey: 'тип системи',
      });
    }

    const ah = extractBatteryAh(product);
    if (ah !== null) {
      badges.push({
        id: 'capacity_ah',
        icon: 'power',
        label: t('Заряд АКБ', 'Заряд АКБ'),
        value: isRussian ? `${ah} А·ч` : `${ah} А·год`,
        tone: 'amber',
      });
    }

    const tech = extractBatteryTech(product);
    if (tech) {
      badges.push({
        id: 'tech',
        icon: 'tech',
        label: t('Технологія', 'Технология'),
        value: tech,
        tone: 'indigo',
        sourceSpecKey: 'технологія',
      });
    }

    const cycles = extractBatteryCycles(product);
    if (cycles) {
      badges.push({
        id: 'cycles',
        icon: 'cycles',
        label: t('Ресурс', 'Ресурс'),
        value: `${cycles} ${t('циклів', 'циклов')}`,
        tone: 'slate',
      });
    }
  } else if (product.cat === 'inverters') {
    const kw = extractProductInverterPowerKw(product);
    if (kw !== null) {
      badges.push({
        id: 'power_kw',
        icon: 'power',
        label: t('Потужність', 'Мощность'),
        value: formatKwValue(kw),
        tone: 'amber',
        sourceSpecKey: 'потужність',
      });
    }

    const kind = extractInverterKind(product);
    if (kind) {
      badges.push({
        id: 'inv_kind',
        icon: 'type',
        label: t('Тип', 'Тип'),
        value:
          kind === 'hybrid'
            ? t('Гібридний', 'Гибридный')
            : kind === 'ongrid'
              ? t('Мережевий', 'Сетевой')
              : t('Автономний', 'Автономный'),
        tone: 'emerald',
      });
    }

    const phases = extractPhaseCount(product);
    if (phases !== null) {
      badges.push({
        id: 'phases',
        icon: 'phases',
        label: t('Мережа', 'Сеть'),
        value: phases === 3 ? t('3 фази (380 В)', '3 фазы (380 В)') : t('1 фаза (220 В)', '1 фаза (220 В)'),
        tone: 'sky',
        sourceSpecKey: 'мережа',
      });
    }

    const system = extractVoltageSystem(product);
    const v = extractBatteryVoltageV(product);
    if (v !== null || system) {
      badges.push({
        id: 'battery_voltage',
        icon: 'voltage',
        label: t('АКБ / шина', 'АКБ / шина'),
        value:
          system === 'HV'
            ? t('Високовольтна (HV)', 'Высоковольтная (HV)')
            : v !== null
              ? `${v} В (${system || 'LV'})`
              : '48 / 51.2 В (LV)',
        tone: 'indigo',
        sourceSpecKey: 'напруга',
      });
    }

    const mppt = extractMpptCount(product);
    if (mppt !== null) {
      badges.push({
        id: 'mppt',
        icon: 'mppt',
        label: 'MPPT',
        value: `${mppt} ${t('трекер.', 'трекер.')}`,
        tone: 'slate',
      });
    }
  } else if (product.cat === 'panels') {
    const watts = extractSolarPanelPowerW(product);
    if (watts !== null) {
      badges.push({
        id: 'panel_w',
        icon: 'panel',
        label: t('Потужність', 'Мощность'),
        value: isRussian ? `${watts} Вт` : `${watts} Вт`,
        tone: 'amber',
        sourceSpecKey: 'потужність',
      });
    }

    const modType = extractSolarModuleType(product);
    if (modType) {
      badges.push({
        id: 'module_type',
        icon: 'tech',
        label: t('Тип модуля', 'Тип модуля'),
        value: modType,
        tone: 'sky',
        sourceSpecKey: 'тип модуля',
      });
    }

    const dims = extractDimensions(product);
    if (dims) {
      badges.push({
        id: 'dims',
        icon: 'generic',
        label: t('Розмір', 'Размер'),
        value: dims,
        tone: 'slate',
      });
    }
  } else if (product.isKit || product.cat === 'kits') {
    const kw = extractProductInverterPowerKw(product);
    if (kw !== null) {
      badges.push({
        id: 'kit_power',
        icon: 'power',
        label: t('Інвертор', 'Инвертор'),
        value: formatKwValue(kw),
        tone: 'amber',
        sourceSpecKey: 'потужність',
      });
    }

    const kwh = extractBatteryCapacityKwh(product);
    if (kwh !== null) {
      badges.push({
        id: 'kit_battery',
        icon: 'battery',
        label: t('Запас АКБ', 'Запас АКБ'),
        value: formatKwhValue(kwh, isRussian),
        tone: 'emerald',
        sourceSpecKey: 'ємність',
      });
    }

    const phases = extractPhaseCount(product);
    if (phases !== null) {
      badges.push({
        id: 'kit_phases',
        icon: 'phases',
        label: t('Мережа', 'Сеть'),
        value: phases === 3 ? t('3 фази (380 В)', '3 фазы (380 В)') : t('1 фаза (220 В)', '1 фаза (220 В)'),
        tone: 'sky',
        sourceSpecKey: 'мережа',
      });
    }

    const panelCountMatch = product.title.match(/(\d+)\s*[xх×]\s*(?:\d{3})?\s*(?:вт|wp|w|панел)/i);
    if (panelCountMatch) {
      badges.push({
        id: 'kit_panels',
        icon: 'panel',
        label: t('Сонячне поле', 'Солнечное поле'),
        value: `${panelCountMatch[1]} ${t('шт. панелей', 'шт. панелей')}`,
        tone: 'indigo',
      });
    }

    const tech = extractBatteryTech(product);
    if (tech) {
      badges.push({
        id: 'kit_tech',
        icon: 'tech',
        label: t('Технологія', 'Технология'),
        value: tech,
        tone: 'slate',
        sourceSpecKey: 'технологія',
      });
    }
  }

  // Fallback for parts or sparse entries: surface up to 4 raw specs as badges
  if (badges.length === 0 && product.specs.length > 0) {
    for (const [rawKey, rawVal] of product.specs.slice(0, 4)) {
      const k = isRussian ? localizeCatalogText(rawKey) : rawKey;
      const v = isRussian ? localizeCatalogText(rawVal) : rawVal;
      badges.push({
        id: `spec-${rawKey}`,
        icon: 'generic',
        label: k,
        value: v,
        tone: 'sky',
        sourceSpecKey: rawKey.toLowerCase(),
      });
    }
  }

  return badges;
}

export function getSecondaryProductSpecs(
  product: Product,
  badges: ProductSpecBadge[],
  isRussian: boolean,
): Array<[string, string]> {
  const coveredKeys = badges
    .map((b) => b.sourceSpecKey?.toLowerCase())
    .filter((k): k is string => Boolean(k));

  const rawSpecs = isRussian
    ? product.specsRu ??
      product.specs.map(([k, v]) => [localizeCatalogText(k), localizeCatalogText(v)] as [string, string])
    : product.specs;

  return rawSpecs.filter(([key]) => {
    const lk = key.toLowerCase();
    return !coveredKeys.some((ck) => lk.includes(ck) || ck.includes(lk));
  });
}
