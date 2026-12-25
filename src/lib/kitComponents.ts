import type { Product } from '../types.ts';
import {
  extractBatteryCapacityKwh,
  extractBatteryVoltageV,
  extractInverterKind,
  extractProductInverterPowerKw,
  extractVoltageSystem,
  isBatteryAccessory,
} from './productSpecs.ts';

export type KitComponentRole = 'inverter' | 'battery' | 'panels';

export interface KitComponentItem {
  role: KitComponentRole;
  qty: number;
  product: Product;
  sku: string;
}

function norm(value: string): string {
  return String(value || '').toLowerCase();
}

function brandMatches(product: Product, targetBrand: string): boolean {
  const b = norm(targetBrand);
  if (!b) return false;
  return norm(product.brand).includes(b) || norm(product.title).includes(b);
}

function scoreBaseCandidate(p: Product): number {
  let score = 0;
  if (p.isVisible !== false) score += 20;
  if (p.inStock) score += 4;
  if (String(p.img || '').trim()) score += 2;
  if (String(p.description || '').trim()) score += 1;
  return score;
}

function extractKitTargetPowerKw(kit: Product): number | null {
  return extractProductInverterPowerKw(kit);
}

function extractKitTargetBattery(kit: Product): { unitKwh: number; qty: number; totalKwh: number } | null {
  const title = String(kit.title || '');
  const multMatch = title.match(/(\d+)\s*[xх×]\s*(?:акб|акум|батар)[^0-9]{0,12}(\d+(?:[.,]\d+)?)\s*квт/i);
  if (multMatch) {
    const qty = Number(multMatch[1]);
    const unitKwh = Number(multMatch[2].replace(',', '.'));
    if (Number.isFinite(qty) && qty >= 1 && Number.isFinite(unitKwh) && unitKwh > 0) {
      return { unitKwh, qty, totalKwh: Number((qty * unitKwh).toFixed(2)) };
    }
  }
  const totalKwh = extractBatteryCapacityKwh(kit);
  if (totalKwh && totalKwh > 0) {
    return { unitKwh: totalKwh, qty: 1, totalKwh };
  }
  return null;
}

function extractKitPanelRequest(kit: Product): { qty: number; brandHint: string; bifacial: boolean } | null {
  const text = `${kit.title || ''} ${kit.description || ''}`;
  const match = text.match(/(\d+)\s*[xх×]\s*([a-zа-яіїє]+)?\s*(bifacial|сонячн|панел)/i);
  if (!match) return null;
  const qty = Number(match[1]);
  if (!Number.isFinite(qty) || qty < 1 || qty > 200) return null;
  const brandHint = /trina/i.test(text) ? 'trina' : (match[2] || '').toLowerCase();
  const bifacial = /bifacial/i.test(text);
  return { qty, brandHint, bifacial };
}

function isAllInOneSystem(kit: Product): boolean {
  const text = `${kit.title || ''} ${kit.id || ''} ${kit.description || ''}`;
  return /all-in-one|x3-ies-p15b15/i.test(text);
}

/**
 * Resolves real catalog components (inverter, battery, solar panels) for a kit product
 * so the kit modal always displays live unique SKUs of each included component.
 */
export function resolveKitComponents(kit: Product, catalog: Product[]): KitComponentItem[] {
  if (!kit.isKit && kit.cat !== 'kits') return [];
  if (!Array.isArray(catalog) || catalog.length === 0) return [];
  if (isAllInOneSystem(kit)) return [];

  const nonKitPool = catalog.filter(
    (p) => p.id !== kit.id && !p.isKit && p.cat !== 'kits',
  );
  const usedIds = new Set<string>();
  const components: KitComponentItem[] = [];
  const kitBrand = String(kit.brand || '').trim();
  const targetPowerKw = extractKitTargetPowerKw(kit);

  let matchedInverterVoltage: number | null = null;

  // 1. Inverter
  if (targetPowerKw && targetPowerKw > 0) {
    const invCandidates = nonKitPool
      .filter((p) => p.cat === 'inverters' && brandMatches(p, kitBrand))
      .map((p) => {
        const kw = extractProductInverterPowerKw(p);
        if (!kw || Math.abs(kw - targetPowerKw) > 0.25) return null;

        let score = scoreBaseCandidate(p);
        const kind = extractInverterKind(p);
        const sys = extractVoltageSystem(p);
        const t = norm(p.title);

        if (kind === 'hybrid') score += 30;
        else if (kind === 'ongrid') score -= 40;
        if (sys === 'LV') score += 15;
        if (sys === 'HV' && !/high voltage|\bhv\b/i.test(kit.title)) score -= 25;
        if (/sm2|sg06|sg05|x1-hyb|x1-lite|pv18/i.test(t)) score += 6;
        if (Math.abs(kw - targetPowerKw) < 0.05) score += 10;
        // Prefer Ukrainian descriptive title over bare model code
        if (/інвертор|инвертор/i.test(t)) score += 3;

        return { product: p, score };
      })
      .filter((x): x is { product: Product; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score);

    const bestInv = invCandidates[0]?.product;
    if (bestInv) {
      usedIds.add(bestInv.id);
      matchedInverterVoltage = extractBatteryVoltageV(bestInv);
      components.push({
        role: 'inverter',
        qty: 1,
        product: bestInv,
        sku: String(bestInv.sku || '').trim(),
      });
    }
  }

  // 2. Battery
  const batTarget = extractKitTargetBattery(kit);
  if (batTarget) {
    const batPool = nonKitPool.filter(
      (p) =>
        p.cat === 'batteries' &&
        !isBatteryAccessory(p) &&
        !usedIds.has(p.id) &&
        brandMatches(p, kitBrand),
    );

    const scoreBattery = (p: Product, targetKwh: number): number | null => {
      const cap = extractBatteryCapacityKwh(p);
      if (!cap || cap <= 0) return null;
      const diff = Math.abs(cap - targetKwh);
      if (diff > 0.35) return null;

      let score = scoreBaseCandidate(p);
      const v = extractBatteryVoltageV(p);
      const sys = extractVoltageSystem(p);

      if (diff < 0.08) score += 15;
      else if (diff < 0.2) score += 8;

      if (matchedInverterVoltage && v) {
        if (Math.abs(v - matchedInverterVoltage) <= 4) score += 35;
        else score -= 45;
      }

      if (sys === 'HV' && !/high voltage|\bhv\b/i.test(kit.title)) score -= 25;
      if (sys === 'LV') score += 8;
      if (/t-bat-ld53|se-g5\.1|se-f5|se-f16|lp16-24200|lp16-48100/i.test(`${p.title} ${p.id}`)) {
        score += 10;
      }
      return score;
    };

    let chosenBat: { product: Product; qty: number } | null = null;

    // First try explicit unitKwh * qty (e.g. "2x 5.3 kWh") or exact single match
    const directCandidates = batPool
      .map((p) => {
        const score = scoreBattery(p, batTarget.unitKwh);
        return score !== null ? { product: p, score } : null;
      })
      .filter((x): x is { product: Product; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score);

    if (directCandidates[0]) {
      chosenBat = { product: directCandidates[0].product, qty: batTarget.qty };
    } else if (batTarget.qty === 1 && batTarget.totalKwh >= 9 && batTarget.totalKwh <= 11.5) {
      // Fallback: kits like "10.2 kWh" or "10.6 kWh" composed of 2x 5.1 / 5.3 kWh modules
      const halfTarget = batTarget.totalKwh / 2;
      const pairCandidates = batPool
        .map((p) => {
          const score = scoreBattery(p, halfTarget);
          return score !== null ? { product: p, score } : null;
        })
        .filter((x): x is { product: Product; score: number } => Boolean(x))
        .sort((a, b) => b.score - a.score);
      if (pairCandidates[0]) {
        chosenBat = { product: pairCandidates[0].product, qty: 2 };
      }
    }

    if (chosenBat) {
      usedIds.add(chosenBat.product.id);
      components.push({
        role: 'battery',
        qty: chosenBat.qty,
        product: chosenBat.product,
        sku: String(chosenBat.product.sku || '').trim(),
      });
    }
  }

  // 3. Solar Panels
  const panelReq = extractKitPanelRequest(kit);
  if (panelReq) {
    const panelCandidates = nonKitPool
      .filter((p) => p.cat === 'panels' && !usedIds.has(p.id))
      .map((p) => {
        let score = scoreBaseCandidate(p);
        const t = `${p.brand || ''} ${p.title || ''}`.toLowerCase();
        if (panelReq.brandHint && !t.includes(panelReq.brandHint)) return null;
        if (panelReq.bifacial && /bifacial/i.test(t)) score += 20;
        else if (panelReq.bifacial) score -= 20;
        // Prefer standard 615W panel when unspecified
        if (/615\s*w/i.test(t)) score += 5;
        return { product: p, score };
      })
      .filter((x): x is { product: Product; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score);

    const bestPanel = panelCandidates[0]?.product;
    if (bestPanel) {
      usedIds.add(bestPanel.id);
      components.push({
        role: 'panels',
        qty: panelReq.qty,
        product: bestPanel,
        sku: String(bestPanel.sku || '').trim(),
      });
    }
  }

  return components;
}
