import type { Product } from '../types.ts';

export interface CatalogDuplicateGroup {
  key: string;
  label: string;
  kind: 'sku' | 'title';
  products: Product[];
}

export interface CatalogAuditReport {
  totalProducts: number;
  duplicateSkuGroups: CatalogDuplicateGroup[];
  duplicateSkuProductsCount: number;
  duplicateTitleGroups: CatalogDuplicateGroup[];
  duplicateTitleProductsCount: number;
  dashedSkuProducts: Product[];
  missingPhoto: Product[];
  missingDescription: Product[];
  missingPhotoOrDescription: Product[];
  totalIssuesCount: number;
}

export type SkuFixReason = 'duplicate_sku' | 'dashed_sku';

export interface SkuDedupePlanItem {
  productId: string;
  title: string;
  oldSku: string;
  newSku: string;
  groupKey: string;
  reason: SkuFixReason;
}

export interface SkuDedupeGroupPlan {
  groupKey: string;
  oldSku: string;
  keepProductId: string;
  keepProductTitle: string;
  changes: SkuDedupePlanItem[];
}

export interface CatalogSkuFixPlan {
  duplicateGroups: SkuDedupeGroupPlan[];
  dashedItems: SkuDedupePlanItem[];
  allChanges: SkuDedupePlanItem[];
}

export function normalizeAuditText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[«»"'`’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function hasDashInSku(sku: string | undefined | null): boolean {
  return /^\d+(?:-\d+)+$/.test(String(sku || '').trim());
}

export function auditCatalogProducts(products: Product[]): CatalogAuditReport {
  const bySku = new Map<string, Product[]>();
  const byTitle = new Map<string, Product[]>();
  const dashedSkuProducts: Product[] = [];
  const missingPhoto: Product[] = [];
  const missingDescription: Product[] = [];
  const missingPhotoOrDescription: Product[] = [];

  for (const product of products) {
    const rawSku = String(product.sku || '').trim();
    if (rawSku) {
      const skuKey = rawSku.toLowerCase();
      const bucket = bySku.get(skuKey);
      if (bucket) bucket.push(product);
      else bySku.set(skuKey, [product]);

      if (hasDashInSku(rawSku)) {
        dashedSkuProducts.push(product);
      }
    }

    const normTitle = normalizeAuditText(product.title);
    if (normTitle) {
      const titleBucket = byTitle.get(normTitle);
      if (titleBucket) titleBucket.push(product);
      else byTitle.set(normTitle, [product]);
    }

    const hasPhoto = Boolean(String(product.img || '').trim());
    const hasDesc = Boolean(String(product.description || '').trim());
    if (!hasPhoto) missingPhoto.push(product);
    if (!hasDesc) missingDescription.push(product);
    if (!hasPhoto || !hasDesc) missingPhotoOrDescription.push(product);
  }

  const duplicateSkuGroups: CatalogDuplicateGroup[] = [];
  let duplicateSkuProductsCount = 0;
  for (const [key, list] of bySku.entries()) {
    if (list.length > 1) {
      duplicateSkuGroups.push({
        key,
        label: String(list[0].sku || key).trim(),
        kind: 'sku',
        products: list,
      });
      duplicateSkuProductsCount += list.length;
    }
  }
  duplicateSkuGroups.sort((a, b) => b.products.length - a.products.length || a.label.localeCompare(b.label));

  const duplicateTitleGroups: CatalogDuplicateGroup[] = [];
  let duplicateTitleProductsCount = 0;
  for (const [key, list] of byTitle.entries()) {
    if (list.length > 1) {
      duplicateTitleGroups.push({
        key,
        label: list[0].title,
        kind: 'title',
        products: list,
      });
      duplicateTitleProductsCount += list.length;
    }
  }
  duplicateTitleGroups.sort((a, b) => b.products.length - a.products.length || a.label.localeCompare(b.label, 'uk'));

  const totalIssuesCount =
    duplicateSkuGroups.length +
    duplicateTitleGroups.length +
    dashedSkuProducts.length +
    missingPhotoOrDescription.length;

  return {
    totalProducts: products.length,
    duplicateSkuGroups,
    duplicateSkuProductsCount,
    duplicateTitleGroups,
    duplicateTitleProductsCount,
    dashedSkuProducts,
    missingPhoto,
    missingDescription,
    missingPhotoOrDescription,
    totalIssuesCount,
  };
}

function getPrimarySkuKeepScore(product: Product): number {
  let score = 0;
  if (!hasDashInSku(product.sku)) score += 8;
  if (product.isVisible !== false) score += 4;
  if (String(product.img || '').trim()) score += 2;
  if (String(product.description || '').trim()) score += 1;
  return score;
}

function createNumericSkuAllocator(products: Product[], extraTaken?: Iterable<string>): () => string {
  const takenSkus = new Set<string>();
  let maxNumeric = 50000;

  for (const product of products) {
    const sku = String(product.sku || '').trim();
    if (!sku) continue;
    takenSkus.add(sku.toLowerCase());
    if (/^\d+$/.test(sku)) {
      const n = Number(sku);
      if (Number.isSafeInteger(n) && n > maxNumeric && n < 9999999) {
        maxNumeric = n;
      }
    }
  }

  if (extraTaken) {
    for (const sku of extraTaken) {
      const trimmed = String(sku || '').trim();
      if (!trimmed) continue;
      takenSkus.add(trimmed.toLowerCase());
      if (/^\d+$/.test(trimmed)) {
        const n = Number(trimmed);
        if (Number.isSafeInteger(n) && n > maxNumeric && n < 9999999) {
          maxNumeric = n;
        }
      }
    }
  }

  let nextNum = maxNumeric + 1;

  return (): string => {
    while (takenSkus.has(String(nextNum))) {
      nextNum += 1;
    }
    const allocated = String(nextNum);
    takenSkus.add(allocated);
    nextNum += 1;
    return allocated;
  };
}

export function planAllCatalogSkuFixes(
  products: Product[],
  report?: CatalogAuditReport,
): CatalogSkuFixPlan {
  const audit = report ?? auditCatalogProducts(products);
  const allocateNextSku = createNumericSkuAllocator(products);
  const assignedProductIds = new Set<string>();

  const duplicateGroups: SkuDedupeGroupPlan[] = [];

  for (const group of audit.duplicateSkuGroups) {
    if (group.products.length < 2) continue;

    const distinctNormalizedTitles = new Set(
      group.products.map((p) => normalizeAuditText(p.title)),
    );
    // Only auto-generate new SKUs when conflicting products have different normalized titles.
    // Groups with identical titles may be genuine duplicate cards and require manual review.
    if (distinctNormalizedTitles.size < 2) continue;

    let primary = group.products[0];
    let bestScore = getPrimarySkuKeepScore(primary);
    for (let i = 1; i < group.products.length; i += 1) {
      const candidate = group.products[i];
      const score = getPrimarySkuKeepScore(candidate);
      if (score > bestScore) {
        primary = candidate;
        bestScore = score;
      }
    }

    const primaryNormTitle = normalizeAuditText(primary.title);
    const changes: SkuDedupePlanItem[] = [];

    for (const product of group.products) {
      if (product.id === primary.id) continue;
      if (normalizeAuditText(product.title) === primaryNormTitle) continue;

      const oldSku = String(product.sku || group.label).trim();
      const newSku = allocateNextSku();
      assignedProductIds.add(product.id);
      changes.push({
        productId: product.id,
        title: product.title,
        oldSku,
        newSku,
        groupKey: group.key,
        reason: 'duplicate_sku',
      });
    }

    if (changes.length > 0) {
      duplicateGroups.push({
        groupKey: group.key,
        oldSku: String(primary.sku || group.label).trim(),
        keepProductId: primary.id,
        keepProductTitle: primary.title,
        changes,
      });
    }
  }

  // Also replace any SKU containing dashes (e.g. "50087-4-2", "50087-3") with a clean unique numeric SKU.
  const dashedItems: SkuDedupePlanItem[] = [];
  for (const product of audit.dashedSkuProducts) {
    if (assignedProductIds.has(product.id)) continue;
    const oldSku = String(product.sku || '').trim();
    if (!hasDashInSku(oldSku)) continue;
    const newSku = allocateNextSku();
    assignedProductIds.add(product.id);
    dashedItems.push({
      productId: product.id,
      title: product.title,
      oldSku,
      newSku,
      groupKey: `dashed:${product.id}`,
      reason: 'dashed_sku',
    });
  }

  const allChanges = [
    ...duplicateGroups.flatMap((g) => g.changes),
    ...dashedItems,
  ];

  return {
    duplicateGroups,
    dashedItems,
    allChanges,
  };
}

export function planUniqueSkusForDuplicateGroups(
  products: Product[],
  report?: CatalogAuditReport,
): SkuDedupeGroupPlan[] {
  return planAllCatalogSkuFixes(products, report).duplicateGroups;
}
