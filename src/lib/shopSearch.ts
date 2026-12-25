import type { Product, ProductCategory } from '../types.ts';
import {
  extractBatteryCapacityKwh,
  extractProductInverterPowerKw,
  extractSolarPanelPowerW,
} from './productSpecs.ts';

export { extractBatteryCapacityKwh, extractSolarPanelPowerW };

export function getEffectiveProductCategory(product: Product): ProductCategory {
  return product.isKit ? 'kits' : product.cat;
}

export function matchesProductCategory(product: Product, category: string): boolean {
  if (!category || category === 'all') return true;
  if (category === 'kits') {
    return product.cat === 'kits' || Boolean(product.isKit);
  }
  return getEffectiveProductCategory(product) === category;
}

function normalizeCompact(value: string): string {
  return value.toLowerCase().replace(/[\s\-_/.]+/g, '');
}

const EXPLICIT_SKU_PREFIX_RE = /^(?:sku|арт(?:икул)?)\s*[:.#\-]?\s*|^#\s*/i;

export function extractSkuSearchTerm(rawQuery: string): { isExplicitSku: boolean; term: string } {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) {
    return { isExplicitSku: false, term: '' };
  }
  const match = trimmed.match(EXPLICIT_SKU_PREFIX_RE);
  if (match) {
    return {
      isExplicitSku: true,
      term: trimmed.slice(match[0].length).trim(),
    };
  }
  return { isExplicitSku: false, term: trimmed };
}

export function matchesSkuFilter(product: Product, rawSkuQuery: string): boolean {
  const trimmed = rawSkuQuery.trim();
  if (!trimmed) return true;

  const skuLower = product.sku.toLowerCase();
  const compactSku = normalizeCompact(product.sku);
  if (!skuLower && !compactSku) return false;

  const parts = trimmed
    .split(/[,;]+/)
    .map((part) => extractSkuSearchTerm(part).term)
    .filter(Boolean);

  if (parts.length === 0) return true;

  return parts.some((token) => {
    const compactToken = normalizeCompact(token);
    if (skuLower.includes(token)) return true;
    return compactToken.length > 0 && compactSku.includes(compactToken);
  });
}

export function scoreProductSearchMatch(product: Product, rawQuery: string): number {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return 1;

  const { isExplicitSku, term: skuCandidate } = extractSkuSearchTerm(trimmed);
  const titleLower = product.title.toLowerCase();
  const titleRuLower = (product.titleRu ?? '').toLowerCase();
  const skuLower = product.sku.toLowerCase();
  const brandLower = product.brand.toLowerCase();
  const descLower = product.description.toLowerCase();
  const descRuLower = (product.descriptionRu ?? '').toLowerCase();
  const specsLower = [...(product.specs ?? []), ...(product.specsRu ?? [])]
    .map(([k, v]) => `${k} ${v}`)
    .join(' ')
    .toLowerCase();

  const compactQuery = normalizeCompact(trimmed);
  const compactSkuCandidate = normalizeCompact(skuCandidate);
  const compactSku = normalizeCompact(product.sku);
  const compactTitle = normalizeCompact(product.title);
  const compactTitleRu = normalizeCompact(product.titleRu ?? '');

  // Explicit SKU query (e.g. "SKU: 10018", "арт. 10018", "#10018")
  if (isExplicitSku) {
    if (!skuCandidate) return 1;
    if (skuLower === skuCandidate || (compactSkuCandidate.length > 0 && compactSku === compactSkuCandidate)) {
      return 100;
    }
    if (
      skuLower.startsWith(skuCandidate) ||
      (compactSkuCandidate.length > 1 && compactSku.startsWith(compactSkuCandidate))
    ) {
      return 90;
    }
    if (
      skuLower.includes(skuCandidate) ||
      (compactSkuCandidate.length > 1 && compactSku.includes(compactSkuCandidate))
    ) {
      return 80;
    }
    return 0;
  }

  // Exact SKU match gets highest priority
  if (skuLower === trimmed || (compactQuery.length > 0 && compactSku === compactQuery)) {
    return 100;
  }

  // Direct substring match on SKU or Title (UA / RU)
  if (skuLower.startsWith(trimmed) || (compactQuery.length > 1 && compactSku.startsWith(compactQuery))) {
    return 90;
  }
  if (skuLower.includes(trimmed) || (compactQuery.length > 1 && compactSku.includes(compactQuery))) {
    return 80;
  }
  if (
    titleLower.includes(trimmed) ||
    titleRuLower.includes(trimmed) ||
    (compactQuery.length > 1 && (compactTitle.includes(compactQuery) || compactTitleRu.includes(compactQuery)))
  ) {
    return 70;
  }

  // Multi-token match across title/SKU/brand/specs/descriptions (all tokens must match)
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const titleAndSku = `${titleLower} ${titleRuLower} ${skuLower}`;
    const compactTitleAndSku = `${compactTitle} ${compactTitleRu} ${compactSku}`;
    const allInTitleOrSku = tokens.every((tok) => {
      const compactTok = normalizeCompact(tok);
      return titleAndSku.includes(tok) || (compactTok.length > 0 && compactTitleAndSku.includes(compactTok));
    });
    if (allInTitleOrSku) {
      return 60;
    }

    const combinedAll = `${titleLower} ${titleRuLower} ${skuLower} ${brandLower} ${specsLower} ${descLower} ${descRuLower}`;
    const allInCombined = tokens.every((tok) => combinedAll.includes(tok));
    if (allInCombined) {
      return 40;
    }
  }

  // Single-token fallback on brand, specs, or UA/RU description
  if (brandLower.includes(trimmed) || specsLower.includes(trimmed)) {
    return 35;
  }
  if (descLower.includes(trimmed) || descRuLower.includes(trimmed)) {
    return 30;
  }

  return 0;
}

export function filterAndRankProductsBySearch(
  products: Product[],
  rawQuery: string,
  preserveOrder = true,
): Product[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return products;

  const scored: Array<{ product: Product; score: number }> = [];
  for (const product of products) {
    const score = scoreProductSearchMatch(product, trimmed);
    if (score > 0) {
      scored.push({ product, score });
    }
  }

  if (!preserveOrder) {
    return scored.map((entry) => entry.product);
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.product);
}

export function getProductSearchSuggestions(
  products: Product[],
  rawQuery: string,
  limit = 6,
): { suggestions: Product[]; totalMatches: number } {
  const trimmed = rawQuery.trim();
  if (!trimmed || limit <= 0) {
    return { suggestions: [], totalMatches: 0 };
  }
  const ranked = filterAndRankProductsBySearch(products, trimmed, true);
  return {
    suggestions: ranked.slice(0, limit),
    totalMatches: ranked.length,
  };
}

export interface FeaturedBrandFilter {
  id: 'Deye' | 'SolaX' | 'Solis' | 'Dyness' | 'Trina';
  label: string;
  aliases: string[];
}

export const FEATURED_BRAND_FILTERS: FeaturedBrandFilter[] = [
  { id: 'Deye', label: 'Deye', aliases: ['deye'] },
  { id: 'SolaX', label: 'SolaX', aliases: ['solax'] },
  { id: 'Solis', label: 'Solis', aliases: ['solis'] },
  { id: 'Dyness', label: 'Dyness', aliases: ['dyness'] },
  { id: 'Trina', label: 'Trina', aliases: ['trina', 'trina solar'] },
];

export function matchesFeaturedBrand(product: Product, brandId: string): boolean {
  const brandLower = product.brand.trim().toLowerCase();
  const def = FEATURED_BRAND_FILTERS.find((item) => item.id === brandId);
  if (def) {
    return def.aliases.includes(brandLower);
  }
  return brandLower === brandId.trim().toLowerCase();
}

export function matchesBrandFilters(
  product: Product,
  selectedBrands: string[],
  dropdownBrand: string,
): boolean {
  if (selectedBrands.length > 0) {
    return selectedBrands.some((id) => matchesFeaturedBrand(product, id));
  }
  if (dropdownBrand !== 'all') {
    return product.brand === dropdownBrand;
  }
  return true;
}

export type EquipmentTypeFilterId = 'inverters' | 'batteries' | 'panels' | 'kits';

export interface EquipmentTypeFilter {
  id: EquipmentTypeFilterId;
  labelUk: string;
  labelRu: string;
}

export const EQUIPMENT_TYPE_FILTERS: EquipmentTypeFilter[] = [
  { id: 'inverters', labelUk: 'Інвертори', labelRu: 'Инверторы' },
  { id: 'batteries', labelUk: 'Акумулятори', labelRu: 'Аккумуляторы' },
  { id: 'panels', labelUk: 'Сонячні панелі', labelRu: 'Солнечные панели' },
  { id: 'kits', labelUk: 'Комплекти', labelRu: 'Комплекты' },
];

export function matchesEquipmentTypes(
  product: Product,
  selectedTypes: EquipmentTypeFilterId[],
): boolean {
  if (selectedTypes.length === 0) return true;
  if (selectedTypes.includes('kits') && (product.cat === 'kits' || product.isKit)) {
    return true;
  }
  return selectedTypes.includes(getEffectiveProductCategory(product) as EquipmentTypeFilterId);
}

export type InverterPowerRangeId = 'up_to_5' | 'from_5_to_10' | 'over_10';

export interface InverterPowerRangeFilter {
  id: InverterPowerRangeId;
  labelUk: string;
  labelRu: string;
}

export const INVERTER_POWER_FILTERS: InverterPowerRangeFilter[] = [
  { id: 'up_to_5', labelUk: 'до 5 кВт', labelRu: 'до 5 кВт' },
  { id: 'from_5_to_10', labelUk: '5–10 кВт', labelRu: '5–10 кВт' },
  { id: 'over_10', labelUk: 'понад 10 кВт', labelRu: 'свыше 10 кВт' },
];

export function extractInverterPowerKw(product: Product): number | null {
  if (product.cat !== 'inverters') return null;
  return extractProductInverterPowerKw(product);
}

export function matchesInverterPowerRanges(
  product: Product,
  selectedRanges: InverterPowerRangeId[],
): boolean {
  if (selectedRanges.length === 0) return true;
  const kw = extractInverterPowerKw(product);
  if (kw === null) return false;
  return selectedRanges.some((rangeId) => {
    if (rangeId === 'up_to_5') return kw <= 5;
    if (rangeId === 'from_5_to_10') return kw > 5 && kw <= 10;
    return kw > 10;
  });
}

export function computeInverterPowerBounds(products: Product[]): { min: number; max: number } {
  let min = Infinity;
  let max = 0;
  for (const product of products) {
    const kw = extractInverterPowerKw(product);
    if (kw === null || kw <= 0) continue;
    if (kw < min) min = kw;
    if (kw > max) max = kw;
  }
  if (!Number.isFinite(min) || max <= 0) {
    return { min: 0, max: 0 };
  }
  return {
    min: Math.floor(min),
    max: Math.ceil(max),
  };
}

export function normalizePowerBounds(
  rawMin: string | number | null | undefined,
  rawMax: string | number | null | undefined,
): { min: number | null; max: number | null } {
  const parseBound = (val: string | number | null | undefined): number | null => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'number') {
      return Number.isFinite(val) && val >= 0 ? Math.round(val * 10) / 10 : null;
    }
    const trimmed = val.trim().replace(',', '.');
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 10) / 10 : null;
  };

  const min = parseBound(rawMin);
  const max = parseBound(rawMax);
  if (min !== null && max !== null && min > max) {
    return { min: max, max: min };
  }
  return { min, max };
}

export function matchesInverterPowerBounds(
  product: Product,
  minKw: number | null,
  maxKw: number | null,
): boolean {
  if (minKw === null && maxKw === null) return true;
  const kw = extractInverterPowerKw(product);
  if (kw === null) return false;
  if (minKw !== null && kw < minKw) return false;
  if (maxKw !== null && kw > maxKw) return false;
  return true;
}

export function extractPanelPowerW(product: Product): number | null {
  return extractSolarPanelPowerW(product);
}

export function computePanelPowerBounds(products: Product[]): { min: number; max: number } {
  let min = Infinity;
  let max = 0;
  for (const product of products) {
    if (product.isVisible === false) continue;
    const w = extractSolarPanelPowerW(product);
    if (w === null || w <= 0) continue;
    if (w < min) min = w;
    if (w > max) max = w;
  }
  if (!Number.isFinite(min) || max <= 0) return { min: 0, max: 0 };
  return {
    min: Math.floor(min / 5) * 5,
    max: Math.ceil(max / 5) * 5,
  };
}

export function matchesPanelPowerBounds(
  product: Product,
  minW: number | null,
  maxW: number | null,
): boolean {
  if (minW === null && maxW === null) return true;
  const w = extractSolarPanelPowerW(product);
  if (w === null) return false;
  if (minW !== null && w < minW) return false;
  if (maxW !== null && w > maxW) return false;
  return true;
}

export function computeBatteryCapacityBounds(products: Product[]): { min: number; max: number } {
  let min = Infinity;
  let max = 0;
  for (const product of products) {
    if (product.isVisible === false) continue;
    if (product.cat !== 'batteries' && !product.isKit && product.cat !== 'kits') continue;
    const kwh = extractBatteryCapacityKwh(product);
    if (kwh === null || kwh <= 0) continue;
    if (kwh < min) min = kwh;
    if (kwh > max) max = kwh;
  }
  if (!Number.isFinite(min) || max <= 0) return { min: 0, max: 0 };
  return {
    min: Math.floor(min),
    max: Math.ceil(max),
  };
}

export function matchesBatteryCapacityBounds(
  product: Product,
  minKwh: number | null,
  maxKwh: number | null,
): boolean {
  if (minKwh === null && maxKwh === null) return true;
  if (product.cat !== 'batteries' && !product.isKit && product.cat !== 'kits') return false;
  const kwh = extractBatteryCapacityKwh(product);
  if (kwh === null) return false;
  if (minKwh !== null && kwh < minKwh) return false;
  if (maxKwh !== null && kwh > maxKwh) return false;
  return true;
}

export interface PriceBudgetPreset {
  id: string;
  labelUk: string;
  labelRu: string;
  min: number | null;
  max: number | null;
}

export function getProductDisplayPrice(
  product: Product,
  usdUahRate: number | null,
): number | null {
  if (!Number.isFinite(product.price) || product.price <= 0) return null;
  if (usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0) {
    return Math.round(product.price * usdUahRate);
  }
  return Math.round(product.price);
}

export function computePriceBounds(
  products: Product[],
  usdUahRate: number | null,
): { min: number; max: number } {
  let min = Infinity;
  let max = 0;
  for (const product of products) {
    const price = getProductDisplayPrice(product, usdUahRate);
    if (price === null) continue;
    if (price < min) min = price;
    if (price > max) max = price;
  }
  if (!Number.isFinite(min) || max <= 0) {
    return { min: 0, max: 0 };
  }
  return { min, max };
}

export function normalizePriceBounds(
  rawMin: string | number | null | undefined,
  rawMax: string | number | null | undefined,
): { min: number | null; max: number | null } {
  const parseBound = (val: string | number | null | undefined): number | null => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'number') {
      return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
    }
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed.replace(/\s+/g, ''));
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
  };

  const min = parseBound(rawMin);
  const max = parseBound(rawMax);
  if (min !== null && max !== null && min > max) {
    return { min: max, max: min };
  }
  return { min, max };
}

export function matchesPriceRange(
  product: Product,
  minPrice: number | null,
  maxPrice: number | null,
  usdUahRate: number | null,
): boolean {
  if (minPrice === null && maxPrice === null) return true;
  const price = getProductDisplayPrice(product, usdUahRate);
  if (price === null) return false;
  if (minPrice !== null && price < minPrice) return false;
  if (maxPrice !== null && price > maxPrice) return false;
  return true;
}

export function getPriceBudgetPresets(usdUahRate: number | null): PriceBudgetPreset[] {
  if (usdUahRate && Number.isFinite(usdUahRate) && usdUahRate > 0) {
    return [
      { id: 'under-15k', labelUk: 'до 15 000 ₴', labelRu: 'до 15 000 ₴', min: null, max: 15000 },
      { id: '15k-45k', labelUk: '15–45 тис. ₴', labelRu: '15–45 тыс. ₴', min: 15000, max: 45000 },
      { id: '45k-100k', labelUk: '45–100 тис. ₴', labelRu: '45–100 тыс. ₴', min: 45000, max: 100000 },
      { id: 'over-100k', labelUk: 'від 100 000 ₴', labelRu: 'от 100 000 ₴', min: 100000, max: null },
    ];
  }
  return [
    { id: 'under-400', labelUk: 'до $400', labelRu: 'до $400', min: null, max: 400 },
    { id: '400-1000', labelUk: '$400–1 000', labelRu: '$400–1 000', min: 400, max: 1000 },
    { id: '1000-2500', labelUk: '$1 000–2 500', labelRu: '$1 000–2 500', min: 1000, max: 2500 },
    { id: 'over-2500', labelUk: 'від $2 500', labelRu: 'от $2 500', min: 2500, max: null },
  ];
}

export function computeEquipmentTypeCounts(
  products: Product[],
  options: {
    selectedBrands?: string[];
    dropdownBrand?: string;
    powerRanges?: InverterPowerRangeId[];
    minPowerKw?: number | null;
    maxPowerKw?: number | null;
    minPanelW?: number | null;
    maxPanelW?: number | null;
    minBatteryKwh?: number | null;
    maxBatteryKwh?: number | null;
    inStockOnly?: boolean;
    query?: string;
    skuQuery?: string;
    minPrice?: number | null;
    maxPrice?: number | null;
    usdUahRate?: number | null;
  } = {},
): Record<EquipmentTypeFilterId, number> {
  const {
    selectedBrands = [],
    dropdownBrand = 'all',
    powerRanges = [],
    minPowerKw = null,
    maxPowerKw = null,
    minPanelW = null,
    maxPanelW = null,
    minBatteryKwh = null,
    maxBatteryKwh = null,
    inStockOnly = false,
    query = '',
    skuQuery = '',
    minPrice = null,
    maxPrice = null,
    usdUahRate = null,
  } = options;

  const base = products.filter((p) => {
    if (p.isVisible === false) return false;
    if (!matchesBrandFilters(p, selectedBrands, dropdownBrand)) return false;
    if (!matchesInverterPowerRanges(p, powerRanges)) return false;
    if (!matchesInverterPowerBounds(p, minPowerKw, maxPowerKw)) return false;
    if (!matchesPanelPowerBounds(p, minPanelW, maxPanelW)) return false;
    if (!matchesBatteryCapacityBounds(p, minBatteryKwh, maxBatteryKwh)) return false;
    if (!matchesPriceRange(p, minPrice, maxPrice, usdUahRate)) return false;
    if (!matchesSkuFilter(p, skuQuery)) return false;
    if (inStockOnly && !p.inStock) return false;
    return true;
  });

  const matchingQuery = query.trim() ? filterAndRankProductsBySearch(base, query, false) : base;

  const map: Record<EquipmentTypeFilterId, number> = {
    inverters: 0,
    batteries: 0,
    panels: 0,
    kits: 0,
  };

  for (const product of matchingQuery) {
    for (const item of EQUIPMENT_TYPE_FILTERS) {
      if (matchesEquipmentTypes(product, [item.id])) {
        map[item.id] += 1;
      }
    }
  }

  return map;
}

export function computeFeaturedBrandCounts(
  products: Product[],
  options: {
    category?: string;
    equipmentTypes?: EquipmentTypeFilterId[];
    inStockOnly?: boolean;
    query?: string;
    skuQuery?: string;
    powerRanges?: InverterPowerRangeId[];
    minPowerKw?: number | null;
    maxPowerKw?: number | null;
    minPanelW?: number | null;
    maxPanelW?: number | null;
    minBatteryKwh?: number | null;
    maxBatteryKwh?: number | null;
    minPrice?: number | null;
    maxPrice?: number | null;
    usdUahRate?: number | null;
  } = {},
): Record<string, number> {
  const {
    category = 'all',
    equipmentTypes = [],
    inStockOnly = false,
    query = '',
    skuQuery = '',
    powerRanges = [],
    minPowerKw = null,
    maxPowerKw = null,
    minPanelW = null,
    maxPanelW = null,
    minBatteryKwh = null,
    maxBatteryKwh = null,
    minPrice = null,
    maxPrice = null,
    usdUahRate = null,
  } = options;

  const base = products.filter((p) => {
    if (p.isVisible === false) return false;
    if (!matchesProductCategory(p, category)) return false;
    if (!matchesEquipmentTypes(p, equipmentTypes)) return false;
    if (inStockOnly && !p.inStock) return false;
    if (!matchesInverterPowerRanges(p, powerRanges)) return false;
    if (!matchesInverterPowerBounds(p, minPowerKw, maxPowerKw)) return false;
    if (!matchesPanelPowerBounds(p, minPanelW, maxPanelW)) return false;
    if (!matchesBatteryCapacityBounds(p, minBatteryKwh, maxBatteryKwh)) return false;
    if (!matchesPriceRange(p, minPrice, maxPrice, usdUahRate)) return false;
    if (!matchesSkuFilter(p, skuQuery)) return false;
    return true;
  });

  const matchingQuery = query.trim() ? filterAndRankProductsBySearch(base, query, false) : base;

  const map: Record<string, number> = {};
  for (const item of FEATURED_BRAND_FILTERS) {
    map[item.id] = 0;
  }
  for (const product of matchingQuery) {
    for (const item of FEATURED_BRAND_FILTERS) {
      if (matchesFeaturedBrand(product, item.id)) {
        map[item.id] += 1;
      }
    }
  }
  return map;
}

export function computeInverterPowerCounts(
  products: Product[],
  options: {
    category?: string;
    equipmentTypes?: EquipmentTypeFilterId[];
    selectedBrands?: string[];
    dropdownBrand?: string;
    inStockOnly?: boolean;
    query?: string;
    skuQuery?: string;
    minPrice?: number | null;
    maxPrice?: number | null;
    usdUahRate?: number | null;
  } = {},
): Record<InverterPowerRangeId, number> {
  const {
    category = 'all',
    equipmentTypes = [],
    selectedBrands = [],
    dropdownBrand = 'all',
    inStockOnly = false,
    query = '',
    skuQuery = '',
    minPrice = null,
    maxPrice = null,
    usdUahRate = null,
  } = options;

  const base = products.filter((p) => {
    if (!matchesProductCategory(p, category)) return false;
    if (!matchesEquipmentTypes(p, equipmentTypes)) return false;
    if (!matchesBrandFilters(p, selectedBrands, dropdownBrand)) return false;
    if (!matchesPriceRange(p, minPrice, maxPrice, usdUahRate)) return false;
    if (!matchesSkuFilter(p, skuQuery)) return false;
    if (inStockOnly && !p.inStock) return false;
    return p.cat === 'inverters';
  });

  const matchingQuery = query.trim() ? filterAndRankProductsBySearch(base, query, false) : base;

  const map: Record<InverterPowerRangeId, number> = {
    up_to_5: 0,
    from_5_to_10: 0,
    over_10: 0,
  };

  for (const product of matchingQuery) {
    const kw = extractInverterPowerKw(product);
    if (kw === null) continue;
    if (kw <= 5) {
      map.up_to_5 += 1;
    } else if (kw <= 10) {
      map.from_5_to_10 += 1;
    } else {
      map.over_10 += 1;
    }
  }

  return map;
}

