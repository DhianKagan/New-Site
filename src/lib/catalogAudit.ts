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
  missingPhoto: Product[];
  missingDescription: Product[];
  missingPhotoOrDescription: Product[];
  totalIssuesCount: number;
}

export function normalizeAuditText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[«»"'`’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function auditCatalogProducts(products: Product[]): CatalogAuditReport {
  const bySku = new Map<string, Product[]>();
  const byTitle = new Map<string, Product[]>();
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
    missingPhotoOrDescription.length;

  return {
    totalProducts: products.length,
    duplicateSkuGroups,
    duplicateSkuProductsCount,
    duplicateTitleGroups,
    duplicateTitleProductsCount,
    missingPhoto,
    missingDescription,
    missingPhotoOrDescription,
    totalIssuesCount,
  };
}
