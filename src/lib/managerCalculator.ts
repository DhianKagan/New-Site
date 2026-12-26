import type { Product } from '../types.ts';
import {
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  LIFEPO4_USABLE_FACTOR,
  ODESA_ANNUAL_YIELD_PER_KW,
  computeEffectiveAnnualSolarOffset,
  computeSeasonalSolarBreakdown,
  extractProductPowerKw,
  isBatteryModule,
  isFullSolarKit,
  isHybridInverter,
  parseBatteryKwh,
  parseInverterPhases,
  parsePanelWatts,
  type SeasonalSolarBreakdown,
} from './calculators.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  type Business579Result,
  type OschadInstallmentResult,
} from './installment.ts';
import { extractSkuSearchTerm } from './shopSearch.ts';
import {
  checkInverterBatteryCompatibility,
  hasCompatibleBattery,
} from './productSpecs.ts';

export type ManagerClientSegment = 'home' | 'business';
export type ManagerPaymentMode = 'oschad_0' | 'business_579' | 'cash';
export type ManagerDiscountMode = 'pct' | 'uah';
export type ManagerPresetScenarioId = 'apartment_backup' | 'house_hybrid_solar' | 'business_3phase';

export interface ManagerEquipmentLine {
  product: Product;
  qty: number;
  customUnitUsd?: number | null;
}

export interface ManagerServiceLine {
  id: string;
  label: string;
  unitPriceUah: number;
  qty: number;
}

export interface ManagerQuoteInput {
  items: ManagerEquipmentLine[];
  services: ManagerServiceLine[];
  usdUahRate: number;
  discountMode: ManagerDiscountMode;
  discountValue: number;
  clientSegment: ManagerClientSegment;
  paymentMode: ManagerPaymentMode;
  oschadTermMonths: number;
  oschadDownPaymentUah: number;
  oschadCompensationPct: number;
  businessTermMonths: number;
  businessRatePct: number;
  businessDownPaymentPct: number;
  monthlyConsumptionKwh: number;
  tariffUah: number;
  hourlyLoadW: number;
  manualSystemKw?: number | null;
  manualBatteryKwh?: number | null;
}

export interface ManagerEngineeringSummary {
  detectedSystemKw: number;
  detectedPvKw: number;
  detectedInverterKw: number;
  detectedBatteryKwh: number;
  effectiveSystemKw: number;
  effectiveBatteryKwh: number;
  usableBatteryKwh: number;
  backupHours: number | null;
  phases: 1 | 3 | null;
  hasSolarGeneration: boolean;
}

export interface ManagerPaybackSummary {
  annualGenKwh: number;
  effectiveOffsetKwh: number;
  annualSavingsUah: number;
  monthlySavingsUah: number;
  coveragePct: number;
  paybackMonths: number | null;
  paybackYears: number | null;
  seasonalBreakdown: SeasonalSolarBreakdown;
}

export interface ManagerQuoteResult {
  safeRate: number;
  equipmentCatalogUsd: number;
  equipmentUsd: number;
  equipmentUah: number;
  servicesUah: number;
  servicesUsd: number;
  grossTotalUah: number;
  grossTotalUsd: number;
  discountUah: number;
  discountUsd: number;
  finalTotalUah: number;
  finalTotalUsd: number;
  engineering: ManagerEngineeringSummary;
  payback: ManagerPaybackSummary;
  oschad: OschadInstallmentResult;
  business579: Business579Result;
}

export interface ParsedSkuBatchToken {
  rawToken: string;
  skuQuery: string;
  qty: number;
}

export interface ResolvedSkuBatchResult {
  matched: Array<{ product: Product; qty: number; requestedToken: string }>;
  unmatched: string[];
}

export interface ServicePresetSpec {
  id: string;
  labelUk: string;
  labelRu: string;
  defaultPriceUah: number;
}

export const MANAGER_SERVICE_PRESETS: readonly ServicePresetSpec[] = [
  {
    id: 'montage-hybrid',
    labelUk: 'Монтаж та пусконаладка СЕС / ДБЖ',
    labelRu: 'Монтаж и пусконаладка СЭС / ИБП',
    defaultPriceUah: 14500,
  },
  {
    id: 'protection-shield',
    labelUk: 'Щит захисту AC/DC (автомати, ПЗІП, реле напруги)',
    labelRu: 'Щит защиты AC/DC (автоматы, УЗИП, реле напряжения)',
    defaultPriceUah: 6800,
  },
  {
    id: 'solar-cable-mount',
    labelUk: 'Сонячний кабель 6 мм², конектори MC4 та кріплення',
    labelRu: 'Солнечный кабель 6 мм², коннекторы MC4 и крепления',
    defaultPriceUah: 7500,
  },
  {
    id: 'engineer-visit',
    labelUk: 'Виїзд інженера, аудит та доставка по Одесі',
    labelRu: 'Выезд инженера, аудит и доставка по Одессе',
    defaultPriceUah: 1500,
  },
];

function normalizeCompactSku(value: string): string {
  return value.toLowerCase().replace(/[\s\-_/.]+/g, '');
}

/**
 * Parses manager quick SKU list input such as:
 * "10018*1, 10025 x 2\nарт. 10040 8"
 */
export function parseSkuBatchEntries(raw: string): ParsedSkuBatchToken[] {
  const chunks = raw
    .split(/[\n,;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const merged = new Map<string, ParsedSkuBatchToken>();

  for (const chunk of chunks) {
    let skuPart = chunk;
    let qty = 1;

    // Match trailing multiplier like "*2", "x 4", "×3", ":2", or whitespace + small integer "10018 4"
    const multMatch = chunk.match(/^(.*?)(?:\s*[*xх×:]\s*|\s+)(\d{1,2})\s*$/i);
    if (multMatch && multMatch[1].trim().length > 0) {
      skuPart = multMatch[1].trim();
      qty = Math.max(1, Math.min(99, Math.round(Number(multMatch[2]) || 1)));
    }

    const { term } = extractSkuSearchTerm(skuPart);
    const cleaned = term || skuPart.toLowerCase();
    if (!cleaned) continue;

    const normKey = normalizeCompactSku(cleaned);
    if (!normKey) continue;

    const existing = merged.get(normKey);
    if (existing) {
      existing.qty = Math.min(99, existing.qty + qty);
    } else {
      merged.set(normKey, {
        rawToken: chunk,
        skuQuery: cleaned,
        qty,
      });
    }
  }

  return Array.from(merged.values());
}

export function resolveSkuBatchFromCatalog(
  raw: string,
  products: Product[],
): ResolvedSkuBatchResult {
  const entries = parseSkuBatchEntries(raw);
  const matchedById = new Map<string, { product: Product; qty: number; requestedToken: string }>();
  const unmatched: string[] = [];

  for (const entry of entries) {
    const qLower = entry.skuQuery.toLowerCase();
    const qCompact = normalizeCompactSku(entry.skuQuery);

    let hit = products.find((p) => {
      const sLower = p.sku.toLowerCase();
      const sCompact = normalizeCompactSku(p.sku);
      return sLower === qLower || (qCompact.length > 0 && sCompact === qCompact);
    });

    if (!hit && qCompact.length >= 3) {
      const prefixMatches = products.filter((p) => {
        const sLower = p.sku.toLowerCase();
        const sCompact = normalizeCompactSku(p.sku);
        return sLower.startsWith(qLower) || sCompact.startsWith(qCompact);
      });
      if (prefixMatches.length === 1) {
        hit = prefixMatches[0];
      }
    }

    if (!hit && qCompact.length >= 3) {
      const partialMatches = products.filter((p) => {
        const sLower = p.sku.toLowerCase();
        const sCompact = normalizeCompactSku(p.sku);
        return sLower.includes(qLower) || sCompact.includes(qCompact);
      });
      if (partialMatches.length === 1) {
        hit = partialMatches[0];
      }
    }

    if (!hit) {
      unmatched.push(entry.rawToken);
      continue;
    }

    const prev = matchedById.get(hit.id);
    if (prev) {
      prev.qty = Math.min(99, prev.qty + entry.qty);
    } else {
      matchedById.set(hit.id, {
        product: hit,
        qty: entry.qty,
        requestedToken: entry.rawToken,
      });
    }
  }

  return {
    matched: Array.from(matchedById.values()),
    unmatched,
  };
}

function extractBatteryKwhFromKitOrTitle(p: Product): number {
  const specBattery = p.specs.find(([k]) => /акб|батаре|ємність|емкость/i.test(k))?.[1] ?? '';
  const combined = `${specBattery} ${p.title}`;
  const m = combined.match(/(\d+(?:[.,]\d+)?)\s*(?:квт[*·\s]*год|kwh)/i);
  if (m) {
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) return val;
  }
  return 0;
}

export function deriveQuoteEngineeringSummary(
  items: ManagerEquipmentLine[],
  options: {
    manualSystemKw?: number | null;
    manualBatteryKwh?: number | null;
    hourlyLoadW: number;
  },
): ManagerEngineeringSummary {
  let detectedPvKw = 0;
  let detectedInverterKw = 0;
  let detectedKitKw = 0;
  let detectedBatteryKwh = 0;
  let detectedPhases: 1 | 3 | null = null;
  let hasPanelsOrSolarKit = false;

  for (const { product, qty } of items) {
    const safeQty = Math.max(0, Math.round(qty));
    if (safeQty <= 0) continue;

    if (product.cat === 'panels') {
      hasPanelsOrSolarKit = true;
      const watts = parsePanelWatts(product);
      detectedPvKw += (watts * safeQty) / 1000;
    } else if (product.cat === 'batteries' || isBatteryModule(product)) {
      const kwh = parseBatteryKwh(product);
      detectedBatteryKwh += kwh * safeQty;
    } else if (product.cat === 'inverters') {
      const kw = extractProductPowerKw(product);
      if (kw && kw > 0) detectedInverterKw += kw * safeQty;
      const ph = parseInverterPhases(product);
      if (ph === 3) detectedPhases = 3;
      else if (ph === 1 && detectedPhases === null) detectedPhases = 1;
    } else if (product.cat === 'kits' || product.isKit) {
      if (isFullSolarKit(product)) hasPanelsOrSolarKit = true;
      const kw = extractProductPowerKw(product);
      if (kw && kw > 0) detectedKitKw += kw * safeQty;
      const kitBatKwh = extractBatteryKwhFromKitOrTitle(product);
      if (kitBatKwh > 0) detectedBatteryKwh += kitBatKwh * safeQty;
      const ph = parseInverterPhases(product);
      if (ph === 3) detectedPhases = 3;
      else if (ph === 1 && detectedPhases === null) detectedPhases = 1;
    }
  }

  const roundedPvKw = Math.round(detectedPvKw * 10) / 10;
  const roundedInvKw = Math.round(detectedInverterKw * 10) / 10;
  const roundedKitKw = Math.round(detectedKitKw * 10) / 10;
  const detectedSystemKw =
    roundedPvKw > 0
      ? roundedPvKw
      : roundedKitKw > 0
        ? roundedKitKw
        : roundedInvKw;
  const roundedBatteryKwh = Math.round(detectedBatteryKwh * 100) / 100;

  const effectiveSystemKw =
    options.manualSystemKw !== undefined &&
    options.manualSystemKw !== null &&
    Number.isFinite(options.manualSystemKw) &&
    options.manualSystemKw >= 0
      ? Math.round(options.manualSystemKw * 10) / 10
      : detectedSystemKw;

  const effectiveBatteryKwh =
    options.manualBatteryKwh !== undefined &&
    options.manualBatteryKwh !== null &&
    Number.isFinite(options.manualBatteryKwh) &&
    options.manualBatteryKwh >= 0
      ? Math.round(options.manualBatteryKwh * 100) / 100
      : roundedBatteryKwh;

  const usableBatteryKwh = Math.round(effectiveBatteryKwh * LIFEPO4_USABLE_FACTOR * 10) / 10;
  const safeHourlyLoadW = Number.isFinite(options.hourlyLoadW) ? Math.max(50, options.hourlyLoadW) : 500;
  const backupHours =
    usableBatteryKwh > 0
      ? Math.round(((usableBatteryKwh * 1000) / safeHourlyLoadW) * 10) / 10
      : null;

  return {
    detectedSystemKw,
    detectedPvKw: roundedPvKw,
    detectedInverterKw: roundedInvKw,
    detectedBatteryKwh: roundedBatteryKwh,
    effectiveSystemKw,
    effectiveBatteryKwh,
    usableBatteryKwh,
    backupHours,
    phases: detectedPhases,
    hasSolarGeneration: effectiveSystemKw > 0 && (hasPanelsOrSolarKit || roundedPvKw > 0 || (options.manualSystemKw ?? 0) > 0),
  };
}

export function calculateManagerQuote(input: ManagerQuoteInput): ManagerQuoteResult {
  const safeRate =
    Number.isFinite(input.usdUahRate) && input.usdUahRate > 0
      ? Math.round(input.usdUahRate * 100) / 100
      : 42;

  let equipmentCatalogUsd = 0;
  let equipmentUsd = 0;

  for (const line of input.items) {
    const qty = Math.max(0, Math.round(line.qty));
    if (qty <= 0) continue;
    const catalogPrice = Math.max(0, Number(line.product.price) || 0);
    const unitUsd =
      line.customUnitUsd !== undefined &&
      line.customUnitUsd !== null &&
      Number.isFinite(line.customUnitUsd) &&
      line.customUnitUsd >= 0
        ? line.customUnitUsd
        : catalogPrice;
    equipmentCatalogUsd += catalogPrice * qty;
    equipmentUsd += unitUsd * qty;
  }

  equipmentCatalogUsd = Math.round(equipmentCatalogUsd);
  equipmentUsd = Math.round(equipmentUsd);
  const equipmentUah = Math.round(equipmentUsd * safeRate);

  const servicesUah = Math.round(
    input.services.reduce((sum, srv) => {
      const qty = Math.max(0, Math.round(srv.qty));
      const unit = Math.max(0, Number(srv.unitPriceUah) || 0);
      return sum + qty * unit;
    }, 0),
  );
  const servicesUsd = Math.round(servicesUah / safeRate);

  const grossTotalUah = equipmentUah + servicesUah;
  const rawDiscountVal = Number.isFinite(input.discountValue) ? Math.max(0, input.discountValue) : 0;

  let discountUah = 0;
  if (input.discountMode === 'pct') {
    const safePct = Math.min(50, rawDiscountVal);
    discountUah = Math.round(grossTotalUah * (safePct / 100));
  } else {
    discountUah = Math.min(grossTotalUah, Math.round(rawDiscountVal));
  }

  const finalTotalUah = Math.max(0, grossTotalUah - discountUah);
  const grossTotalUsd = Math.round(grossTotalUah / safeRate);
  const discountUsd = Math.round(discountUah / safeRate);
  const finalTotalUsd = Math.round(finalTotalUah / safeRate);

  const engineering = deriveQuoteEngineeringSummary(input.items, {
    manualSystemKw: input.manualSystemKw,
    manualBatteryKwh: input.manualBatteryKwh,
    hourlyLoadW: input.hourlyLoadW,
  });

  const safeMonthlyKwh = Number.isFinite(input.monthlyConsumptionKwh)
    ? Math.max(50, Math.min(100000, Math.round(input.monthlyConsumptionKwh)))
    : 600;
  const safeTariffUah = Number.isFinite(input.tariffUah)
    ? Math.max(1, Math.min(35, input.tariffUah))
    : input.clientSegment === 'business'
      ? DEFAULT_BUSINESS_TARIFF_UAH
      : DEFAULT_RESIDENTIAL_TARIFF_UAH;

  const isBusiness = input.clientSegment === 'business';
  const hasBattery = engineering.effectiveBatteryKwh > 0 || input.items.some((i) => i.product.cat === 'kits');
  const solarKw = engineering.effectiveSystemKw;
  const annualGenKwh = solarKw > 0 ? Math.round(solarKw * ODESA_ANNUAL_YIELD_PER_KW) : 0;
  const annualConsumptionKwh = safeMonthlyKwh * 12;

  const { effectiveOffsetKwh } =
    annualGenKwh > 0
      ? computeEffectiveAnnualSolarOffset({
          annualConsumptionKwh,
          annualGenKwh,
          hasBattery,
          isBusiness,
        })
      : { effectiveOffsetKwh: 0 };

  const annualSavingsUah = Math.round(effectiveOffsetKwh * safeTariffUah);
  const monthlySavingsUah = Math.round(annualSavingsUah / 12);
  const coveragePct =
    annualGenKwh > 0
      ? Math.min(100, Math.round((effectiveOffsetKwh / Math.max(1, annualConsumptionKwh)) * 100))
      : 0;
  const paybackYears =
    finalTotalUah > 0 && annualSavingsUah > 0
      ? Math.round((finalTotalUah / annualSavingsUah) * 10) / 10
      : null;
  const paybackMonths =
    finalTotalUah > 0 && monthlySavingsUah > 0
      ? Math.round(finalTotalUah / monthlySavingsUah)
      : null;

  const seasonalBreakdown = computeSeasonalSolarBreakdown({
    monthlyConsumptionKwh: safeMonthlyKwh,
    annualGenKwh,
    tariffUah: safeTariffUah,
    hasBattery,
    isBusiness,
  });

  const oschad = calculateOschadbankInstallment({
    priceUah: finalTotalUah,
    termMonths: input.oschadTermMonths,
    customDownPaymentUah: input.oschadDownPaymentUah,
    stateCompensationPct: input.oschadCompensationPct,
  });

  const business579 = calculateBusiness579Financing({
    priceUah: finalTotalUah,
    termMonths: input.businessTermMonths,
    annualRatePct: input.businessRatePct,
    downPaymentPct: input.businessDownPaymentPct,
  });

  return {
    safeRate,
    equipmentCatalogUsd,
    equipmentUsd,
    equipmentUah,
    servicesUah,
    servicesUsd,
    grossTotalUah,
    grossTotalUsd,
    discountUah,
    discountUsd,
    finalTotalUah,
    finalTotalUsd,
    engineering,
    payback: {
      annualGenKwh,
      effectiveOffsetKwh,
      annualSavingsUah,
      monthlySavingsUah,
      coveragePct,
      paybackMonths,
      paybackYears,
      seasonalBreakdown,
    },
    oschad,
    business579,
  };
}

export function buildManagerQuickPresetItems(
  presetId: ManagerPresetScenarioId,
  products: Product[],
): ManagerEquipmentLine[] {
  const priced = products.filter((p) => p.price > 0);
  const findFirst = (predicate: (p: Product) => boolean): Product | undefined =>
    priced.find((p) => p.inStock && predicate(p)) || priced.find(predicate);

  const batteryPool = priced.filter(isBatteryModule);
  const findCompatBattery = (inv: Product | undefined, kwhPredicate: (kwh: number) => boolean): Product | undefined => {
    if (!inv) return undefined;
    return findFirst(
      (p) =>
        isBatteryModule(p) &&
        checkInverterBatteryCompatibility(inv, p).compatible &&
        kwhPredicate(parseBatteryKwh(p)),
    );
  };

  if (presetId === 'apartment_backup') {
    const kit = findFirst(
      (p) => (p.isKit || p.cat === 'kits') && !isFullSolarKit(p) && (extractProductPowerKw(p) ?? 0) <= 8,
    );
    if (kit) return [{ product: kit, qty: 1 }];

    const inv = findFirst(
      (p) =>
        isHybridInverter(p) &&
        parseInverterPhases(p) !== 3 &&
        (extractProductPowerKw(p) ?? 0) >= 5 &&
        hasCompatibleBattery(p, batteryPool),
    );
    const bat = findCompatBattery(inv, (kwh) => kwh >= 5 && kwh <= 6.5) ?? findCompatBattery(inv, () => true);
    const lines: ManagerEquipmentLine[] = [];
    if (inv) lines.push({ product: inv, qty: 1 });
    if (bat) lines.push({ product: bat, qty: 1 });
    return lines;
  }

  if (presetId === 'house_hybrid_solar') {
    const fullKit = findFirst((p) => isFullSolarKit(p) && (extractProductPowerKw(p) ?? 0) >= 6 && (extractProductPowerKw(p) ?? 0) <= 12);
    if (fullKit) return [{ product: fullKit, qty: 1 }];

    const inv = findFirst(
      (p) =>
        isHybridInverter(p) &&
        (extractProductPowerKw(p) ?? 0) >= 8 &&
        (extractProductPowerKw(p) ?? 0) <= 12 &&
        hasCompatibleBattery(p, batteryPool),
    );
    const bat = findCompatBattery(inv, (kwh) => kwh >= 5) ?? findCompatBattery(inv, () => true);
    const panel = findFirst((p) => p.cat === 'panels' && parsePanelWatts(p) >= 540);
    const lines: ManagerEquipmentLine[] = [];
    if (inv) lines.push({ product: inv, qty: 1 });
    if (bat) lines.push({ product: bat, qty: 2 });
    if (panel) lines.push({ product: panel, qty: 12 });
    return lines;
  }

  // business_3phase
  const bizInv =
    findFirst(
      (p) =>
        isHybridInverter(p) &&
        parseInverterPhases(p) === 3 &&
        (extractProductPowerKw(p) ?? 0) >= 15 &&
        hasCompatibleBattery(p, batteryPool),
    ) ||
    findFirst(
      (p) => (p.cat === 'inverters' || p.isKit) && parseInverterPhases(p) === 3 && (extractProductPowerKw(p) ?? 0) >= 15,
    ) ||
    findFirst((p) => p.cat === 'inverters' && (extractProductPowerKw(p) ?? 0) >= 15);
  const bizBat =
    bizInv && bizInv.cat === 'inverters'
      ? findCompatBattery(bizInv, (kwh) => kwh >= 5) ?? findCompatBattery(bizInv, () => true)
      : undefined;
  const panel = findFirst((p) => p.cat === 'panels' && parsePanelWatts(p) >= 550);
  const lines: ManagerEquipmentLine[] = [];
  if (bizInv) lines.push({ product: bizInv, qty: 1 });
  if (bizBat) lines.push({ product: bizBat, qty: 3 });
  if (panel) lines.push({ product: panel, qty: 24 });
  return lines;
}

export function formatManagerQuoteForMessenger(params: {
  locale: 'uk' | 'ru';
  clientName: string;
  clientPhone: string;
  quoteTitle: string;
  items: ManagerEquipmentLine[];
  services: ManagerServiceLine[];
  result: ManagerQuoteResult;
  paymentMode: ManagerPaymentMode;
}): string {
  const isRu = params.locale === 'ru';
  const lines: string[] = [];

  lines.push(
    isRu
      ? `⚡ Коммерческий расчёт Energo Comfort`
      : `⚡ Комерційний розрахунок Energo Comfort`,
  );
  if (params.quoteTitle.trim()) {
    lines.push(`${isRu ? 'Объект / задача' : 'Об’єкт / задача'}: ${params.quoteTitle.trim()}`);
  }
  if (params.clientName.trim()) {
    lines.push(
      `${isRu ? 'Клиент' : 'Клієнт'}: ${params.clientName.trim()}${
        params.clientPhone.trim() ? ` (${params.clientPhone.trim()})` : ''
      }`,
    );
  }
  lines.push('');

  if (params.items.length > 0) {
    lines.push(isRu ? '📦 Оборудование:' : '📦 Обладнання:');
    params.items.forEach(({ product, qty, customUnitUsd }, idx) => {
      const unitUsd =
        customUnitUsd !== undefined && customUnitUsd !== null ? customUnitUsd : product.price;
      const lineUah = Math.round(unitUsd * qty * params.result.safeRate);
      const title = isRu ? product.titleRu ?? product.title : product.title;
      lines.push(
        `${idx + 1}. ${title} [арт. ${product.sku}] — ${qty} шт. × ${Math.round(unitUsd * params.result.safeRate).toLocaleString('uk-UA')} ₴ = ${lineUah.toLocaleString('uk-UA')} ₴ ($${Math.round(unitUsd * qty).toLocaleString('uk-UA')})`,
      );
    });
  }

  if (params.services.length > 0) {
    lines.push('');
    lines.push(isRu ? '🛠 Работы и комплектующие:' : '🛠 Роботи та комплектуючі:');
    params.services.forEach((srv, idx) => {
      const lineUah = Math.round(srv.unitPriceUah * srv.qty);
      lines.push(
        `${idx + 1}. ${srv.label} — ${srv.qty} × ${Math.round(srv.unitPriceUah).toLocaleString('uk-UA')} ₴ = ${lineUah.toLocaleString('uk-UA')} ₴`,
      );
    });
  }

  lines.push('');
  if (params.result.discountUah > 0) {
    lines.push(
      `${isRu ? 'Сумма без скидки' : 'Сума без знижки'}: ${params.result.grossTotalUah.toLocaleString('uk-UA')} ₴`,
    );
    lines.push(
      `${isRu ? 'Персональная скидка' : 'Персональна знижка'}: -${params.result.discountUah.toLocaleString('uk-UA')} ₴`,
    );
  }

  lines.push(
    `💰 ${isRu ? 'ИТОГО К ОПЛАТЕ' : 'РАЗОМ ДО СПЛАТИ'}: ${params.result.finalTotalUah.toLocaleString('uk-UA')} ₴ (~$${params.result.finalTotalUsd.toLocaleString('uk-UA')} по курсу ${params.result.safeRate} ₴/$)`,
  );

  if (params.paymentMode === 'oschad_0' && params.result.oschad.eligible) {
    lines.push('');
    lines.push(
      isRu
        ? `🏦 Госрассрочка Ощадбанк 0% (на ${params.result.oschad.termMonths} мес.): первый год от ${params.result.oschad.year1MonthlyUah.toLocaleString('uk-UA')} ₴/мес (1-й взнос ${params.result.oschad.totalDownPaymentUah.toLocaleString('uk-UA')} ₴)`
        : `🏦 Держрозстрочка Ощадбанк 0% (на ${params.result.oschad.termMonths} міс.): перший рік від ${params.result.oschad.year1MonthlyUah.toLocaleString('uk-UA')} ₴/міс (перший внесок ${params.result.oschad.totalDownPaymentUah.toLocaleString('uk-UA')} ₴)`,
    );
  } else if (params.paymentMode === 'business_579' && params.result.business579.eligible) {
    lines.push('');
    lines.push(
      isRu
        ? `🏢 Кредит для бизнеса 5–7–9% (${params.result.business579.termMonths} мес., ${params.result.business579.annualRatePct}% годовых): ~${params.result.business579.monthlyPaymentUah.toLocaleString('uk-UA')} ₴/мес`
        : `🏢 Кредит для бізнесу 5–7–9% (${params.result.business579.termMonths} міс., ${params.result.business579.annualRatePct}% річних): ~${params.result.business579.monthlyPaymentUah.toLocaleString('uk-UA')} ₴/міс`,
    );
  }

  if (params.result.engineering.effectiveBatteryKwh > 0 && params.result.engineering.backupHours) {
    lines.push(
      isRu
        ? `🔋 Запас АКБ: ${params.result.engineering.effectiveBatteryKwh} кВт·ч (полезно ${params.result.engineering.usableBatteryKwh} кВт·ч) → ~${params.result.engineering.backupHours} ч автономии`
        : `🔋 Запас АКБ: ${params.result.engineering.effectiveBatteryKwh} кВт·год (корисно ${params.result.engineering.usableBatteryKwh} кВт·год) → ~${params.result.engineering.backupHours} год автономії`,
    );
  }

  if (params.result.payback.annualSavingsUah > 0) {
    lines.push(
      isRu
        ? `☀️ Прогноз экономии (Одесса PVGIS): ~${params.result.payback.monthlySavingsUah.toLocaleString('uk-UA')} ₴/мес (~${params.result.payback.annualSavingsUah.toLocaleString('uk-UA')} ₴/год), окупаемость ~${params.result.payback.paybackMonths} мес.`
        : `☀️ Прогноз економії (Одеса PVGIS): ~${params.result.payback.monthlySavingsUah.toLocaleString('uk-UA')} ₴/міс (~${params.result.payback.annualSavingsUah.toLocaleString('uk-UA')} ₴/рік), окупність ~${params.result.payback.paybackMonths} міс.`,
    );
  }

  lines.push('');
  lines.push('Energo Comfort · +38 (050) 777-71-72 · Одеса / вся Україна');
  return lines.join('\n');
}
