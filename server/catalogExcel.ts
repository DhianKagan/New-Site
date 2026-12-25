import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { Product, ProductCategory } from '../src/types.ts';

export const EXCEL_CATALOG_HEADERS = [
  'Артикул (SKU)',
  'Назва товару',
  'Основна категорія',
  'Наявність, статус на сайті',
  'Звичайна ціна',
  'Акційна ціна',
  'Відображення',
  'Опис (UA)',
  'Опис (RU)',
] as const;

export const MAX_EXCEL_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_EXCEL_IMPORT_ROWS = 5000;
export const MAX_EXCEL_DESCRIPTION_LENGTH = 6000;

export const CATEGORY_EXPORT_LABELS: Record<ProductCategory, string> = {
  kits: 'Готові рішення',
  inverters: 'Інвертори',
  batteries: 'Акумулятори',
  panels: 'Сонячні панелі',
  parts: 'Комплектуючі',
};

export type NormalizedExcelStatus = {
  inStock: boolean;
  statusLabel: 'В наявності' | 'Очікується' | 'Немає в наявності';
};

export interface ParsedExcelCatalogRow {
  rowNumber: number;
  sku: string;
  title: string;
  categoryRaw: string;
  status: NormalizedExcelStatus;
  regularPrice: number;
  promoPrice: number | null;
  price: number;
  oldPrice: number;
  isVisible: boolean;
}

export interface ExcelImportRowError {
  rowNumber: number;
  sku: string;
  message: string;
}

export interface ExcelImportChangePreview {
  rowNumber: number;
  productId: string;
  sku: string;
  title: string;
  before: {
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    description: string;
    descriptionRu: string;
  };
  after: {
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    description: string;
    descriptionRu: string;
  };
  changedFields: Array<'price' | 'oldPrice' | 'status' | 'visibility' | 'description' | 'descriptionRu'>;
}

export interface ExcelImportCreatePreview {
  rowNumber: number;
  sku: string;
  originalSku: string;
  skuAutoRenamed: boolean;
  title: string;
  cat: ProductCategory;
  categoryLabel: string;
  brand: string;
  price: number;
  oldPrice: number;
  inStock: boolean;
  statusLabel: string;
  isVisible: boolean;
  hasDescriptionUk: boolean;
  hasDescriptionRu: boolean;
  needsPhotoAndDescription: boolean;
}

export interface ExcelImportPlan {
  totalRows: number;
  matchedCount: number;
  updates: Array<{
    id: string;
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    description?: string;
    descriptionRu?: string;
  }>;
  creates: Array<{
    sku: string;
    title: string;
    cat: ProductCategory;
    brand: string;
    isKit: boolean;
    price: number;
    oldPrice: number;
    inStock: boolean;
    statusLabel: string;
    isVisible: boolean;
    img: string;
    description: string;
    descriptionRu: string;
    specs: [string, string][];
  }>;
  changes: ExcelImportChangePreview[];
  createPreviews: ExcelImportCreatePreview[];
  unchangedCount: number;
  notFoundSkus: string[];
  errors: ExcelImportRowError[];
}

export function normalizeExportStatus(product: Pick<Product, 'inStock' | 'statusLabel'>): NormalizedExcelStatus['statusLabel'] {
  const raw = String(product.statusLabel || '').trim().toLowerCase();
  if (raw.includes('очік') || raw.includes('ожид') || raw.includes('замовлен') || raw.includes('заказ') || raw.includes('expected')) {
    return 'Очікується';
  }
  if (raw.includes('немає') || raw.includes('нет ') || raw === 'нет' || raw.includes('out of stock')) {
    return 'Немає в наявності';
  }
  if (product.inStock) {
    return 'В наявності';
  }
  return 'Немає в наявності';
}

export function parseStatusCell(value: unknown): NormalizedExcelStatus | null {
  const normalized = extractCellText(value).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return null;

  if (
    normalized === 'в наявності' ||
    normalized === 'в наличии' ||
    normalized === 'є в наявності' ||
    normalized === 'есть в наличии' ||
    normalized === 'наявний' ||
    normalized === 'in stock' ||
    normalized === 'available' ||
    normalized === '1' ||
    normalized === 'true'
  ) {
    return { inStock: true, statusLabel: 'В наявності' };
  }

  if (
    normalized === 'очікується' ||
    normalized === 'ожидается' ||
    normalized === 'очікується поставка' ||
    normalized === 'ожидается поставка' ||
    normalized === 'під замовлення' ||
    normalized === 'под заказ' ||
    normalized === 'on order' ||
    normalized === 'expected' ||
    normalized === 'pre-order' ||
    normalized === 'preorder'
  ) {
    return { inStock: false, statusLabel: 'Очікується' };
  }

  if (
    normalized === 'немає в наявності' ||
    normalized === 'нет в наличии' ||
    normalized === 'немає' ||
    normalized === 'нет' ||
    normalized === 'out of stock' ||
    normalized === 'unavailable' ||
    normalized === '0' ||
    normalized === 'false'
  ) {
    return { inStock: false, statusLabel: 'Немає в наявності' };
  }

  return null;
}

export function parseVisibilityCell(value: unknown): boolean | null {
  const normalized = extractCellText(value).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return null;

  if (
    normalized === 'відображати' ||
    normalized === 'отображать' ||
    normalized === 'показувати' ||
    normalized === 'показывать' ||
    normalized === 'так' ||
    normalized === 'да' ||
    normalized === 'yes' ||
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'visible' ||
    normalized === 'show' ||
    normalized === 'активний' ||
    normalized === 'активен'
  ) {
    return true;
  }

  if (
    normalized === 'не відображати' ||
    normalized === 'не отображать' ||
    normalized === 'приховати' ||
    normalized === 'приховано' ||
    normalized === 'скрыть' ||
    normalized === 'скрыто' ||
    normalized === 'ні' ||
    normalized === 'нет' ||
    normalized === 'no' ||
    normalized === 'false' ||
    normalized === '0' ||
    normalized === 'hidden' ||
    normalized === 'hide'
  ) {
    return false;
  }

  return null;
}

export function extractCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) {
      return extractCellText(obj.result);
    }
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((part) => (part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : '')).join('');
    }
    if ('text' in obj && typeof obj.text === 'string') {
      return obj.text;
    }
  }
  return String(value);
}

export function parsePriceCell(value: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return { ok: false, error: 'Ціна має бути невід’ємним числом' };
    }
    if (value > 5_000_000) {
      return { ok: false, error: 'Ціна перевищує допустимий максимум (5 000 000)' };
    }
    return { ok: true, value };
  }

  const raw = extractCellText(value)
    .replace(/\u00a0/g, ' ')
    .replace(/[$€₴]/g, '')
    .replace(/\b(usd|uah|грн)\b/gi, '')
    .trim();

  if (!raw || raw === '-' || raw === '—') {
    return { ok: true, value: null };
  }

  // Handle localized separators like "2 680,00" or "2,680.00"
  let cleaned = raw.replace(/\s+/g, '');
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    cleaned = cleaned.replace(',', '.');
  }

  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { ok: false, error: `Некоректний формат ціни: «${raw}»` };
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: 'Ціна має бути невід’ємним числом' };
  }
  if (num > 5_000_000) {
    return { ok: false, error: 'Ціна перевищує допустимий максимум (5 000 000)' };
  }
  return { ok: true, value: num };
}

export function mapProductPricesToExcel(product: Pick<Product, 'price' | 'oldPrice'>): {
  regularPrice: number;
  promoPrice: number | null;
} {
  const price = Math.max(0, Number(product.price) || 0);
  const oldPrice = Math.max(0, Number(product.oldPrice) || 0);
  if (oldPrice > price && price > 0) {
    return { regularPrice: oldPrice, promoPrice: price };
  }
  return { regularPrice: price, promoPrice: null };
}

export function mapExcelPricesToProduct(
  regularPrice: number,
  promoPrice: number | null,
): { ok: true; price: number; oldPrice: number } | { ok: false; error: string } {
  const regular = Math.round(regularPrice);
  if (promoPrice === null || promoPrice === 0) {
    return { ok: true, price: regular, oldPrice: 0 };
  }
  const promo = Math.round(promoPrice);
  if (promo <= 0) {
    return { ok: true, price: regular, oldPrice: 0 };
  }
  if (regular <= promo) {
    return {
      ok: false,
      error: `Акційна ціна (${promo}) має бути меншою за звичайну (${regular})`,
    };
  }
  return { ok: true, price: promo, oldPrice: regular };
}

export async function buildCatalogExcelBuffer(products: Product[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Energo Comfort CRM';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Каталог', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: EXCEL_CATALOG_HEADERS[0], key: 'sku', width: 16 },
    { header: EXCEL_CATALOG_HEADERS[1], key: 'title', width: 52 },
    { header: EXCEL_CATALOG_HEADERS[2], key: 'category', width: 20 },
    { header: EXCEL_CATALOG_HEADERS[3], key: 'status', width: 26 },
    { header: EXCEL_CATALOG_HEADERS[4], key: 'regularPrice', width: 16 },
    { header: EXCEL_CATALOG_HEADERS[5], key: 'promoPrice', width: 16 },
    { header: EXCEL_CATALOG_HEADERS[6], key: 'visibility', width: 18 },
    { header: EXCEL_CATALOG_HEADERS[7], key: 'descriptionUk', width: 48 },
    { header: EXCEL_CATALOG_HEADERS[8], key: 'descriptionRu', width: 48 },
  ];

  const headerBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF143C3B' } },
    left: { style: 'thin', color: { argb: 'FF143C3B' } },
    bottom: { style: 'thin', color: { argb: 'FF143C3B' } },
    right: { style: 'thin', color: { argb: 'FF143C3B' } },
  };
  const cellBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD9E1E2' } },
    left: { style: 'thin', color: { argb: 'FFD9E1E2' } },
    bottom: { style: 'thin', color: { argb: 'FFD9E1E2' } },
    right: { style: 'thin', color: { argb: 'FFD9E1E2' } },
  };

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  for (let col = 1; col <= EXCEL_CATALOG_HEADERS.length; col++) {
    const cell = headerRow.getCell(col);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1D5453' },
    };
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = headerBorder;
  }

  const sortedProducts = products.slice().sort((a, b) => a.title.localeCompare(b.title, 'uk'));

  sortedProducts.forEach((product, idx) => {
    const rowNum = idx + 2;
    const statusLabel = normalizeExportStatus(product);
    const { regularPrice, promoPrice } = mapProductPricesToExcel(product);
    const visibilityLabel = product.isVisible === false ? 'Не відображати' : 'Відображати';
    const descriptionUk = String(product.description || '');
    const descriptionRu = String(product.descriptionRu || '');

    const row = sheet.addRow([
      String(product.sku || ''),
      String(product.title || ''),
      CATEGORY_EXPORT_LABELS[product.cat] || 'Комплектуючі',
      statusLabel,
      regularPrice,
      promoPrice,
      visibilityLabel,
      descriptionUk,
      descriptionRu,
    ]);

    row.height = descriptionUk.trim() || descriptionRu.trim() ? 42 : 22;

    for (let col = 1; col <= EXCEL_CATALOG_HEADERS.length; col++) {
      const cell = row.getCell(col);
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1F2937' } };
      cell.border = cellBorder;
      cell.alignment = { vertical: 'middle' };
    }

    row.getCell(1).numFmt = '@';
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };

    const statusCell = row.getCell(4);
    statusCell.alignment = { vertical: 'middle', horizontal: 'center' };
    if (statusLabel === 'В наявності') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFDA' } };
      statusCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E4620' } };
    } else if (statusLabel === 'Очікується') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      statusCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF7A5600' } };
    } else {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE4E4' } };
      statusCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF8A2C2C' } };
    }

    const regCell = row.getCell(5);
    regCell.numFmt = '0.00';
    regCell.alignment = { vertical: 'middle', horizontal: 'right' };

    const promoCell = row.getCell(6);
    if (promoPrice !== null) {
      promoCell.numFmt = '0.00';
    }
    promoCell.alignment = { vertical: 'middle', horizontal: 'right' };

    const visCell = row.getCell(7);
    visCell.alignment = { vertical: 'middle', horizontal: 'left' };

    row.getCell(8).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
    row.getCell(9).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };

    statusCell.dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: ['"В наявності,Очікується,Немає в наявності"'],
      showErrorMessage: true,
      errorTitle: 'Некоректний статус',
      error: 'Оберіть: В наявності, Очікується або Немає в наявності',
    };

    visCell.dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: ['"Відображати,Не відображати"'],
      showErrorMessage: true,
      errorTitle: 'Некоректне значення',
      error: 'Оберіть: Відображати або Не відображати',
    };

    // Keep row index aligned for readability in large files
    void rowNum;
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, sortedProducts.length + 1), column: EXCEL_CATALOG_HEADERS.length },
  };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function isXlsxMagicBytes(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
}

function isLegacyXlsMagicBytes(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  );
}

export async function readSpreadsheetRows(
  buffer: Buffer,
  fileName: string,
): Promise<{ ok: true; rows: Array<{ rowNumber: number; values: unknown[] }> } | { ok: false; error: string }> {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'Файл порожній' };
  }
  if (buffer.length > MAX_EXCEL_IMPORT_BYTES) {
    return { ok: false, error: 'Файл завеликий. Максимальний розмір — 5 МБ.' };
  }

  const lowerName = String(fileName || '').toLowerCase();
  const isXlsx = isXlsxMagicBytes(buffer);
  const isXls = isLegacyXlsMagicBytes(buffer);

  if (!isXlsx && !isXls) {
    return { ok: false, error: 'Непідтримуваний формат файлу. Завантажте Excel-файл (.xlsx або .xls).' };
  }

  try {
    if (isXlsx && !lowerName.endsWith('.xls')) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        return { ok: false, error: 'Excel-файл не містить жодного аркуша.' };
      }

      const maxColToRead = Math.min(Math.max(EXCEL_CATALOG_HEADERS.length, sheet.columnCount || 0), 20);
      const rows: Array<{ rowNumber: number; values: unknown[] }> = [];
      sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        if (rows.length > MAX_EXCEL_IMPORT_ROWS + 1) return;
        const values: unknown[] = [];
        for (let col = 1; col <= maxColToRead; col++) {
          values.push(row.getCell(col).value);
        }
        rows.push({ rowNumber, values });
      });

      if (rows.length > MAX_EXCEL_IMPORT_ROWS + 1) {
        return { ok: false, error: `Забагато рядків у файлі. Максимум — ${MAX_EXCEL_IMPORT_ROWS}.` };
      }
      return { ok: true, rows };
    }

    // Fallback for legacy .xls binary workbooks using SheetJS
    const wb = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellHTML: false });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      return { ok: false, error: 'Excel-файл не містить жодного аркуша.' };
    }
    const ws = wb.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    });
    if (matrix.length > MAX_EXCEL_IMPORT_ROWS + 1) {
      return { ok: false, error: `Забагато рядків у файлі. Максимум — ${MAX_EXCEL_IMPORT_ROWS}.` };
    }
    const maxCols = Math.min(
      Math.max(EXCEL_CATALOG_HEADERS.length, ...matrix.slice(0, 5).map((r) => (Array.isArray(r) ? r.length : 0))),
      20,
    );
    const rows = matrix.map((arr, idx) => ({
      rowNumber: idx + 1,
      values: Array.from({ length: maxCols }, (_, col) => (Array.isArray(arr) ? arr[col] ?? null : null)),
    }));
    return { ok: true, rows };
  } catch {
    return { ok: false, error: 'Не вдалося прочитати Excel-файл. Перевірте, чи файл не пошкоджений.' };
  }
}

function isHeaderRow(values: unknown[]): boolean {
  const first = extractCellText(values[0]).trim().toLowerCase();
  const second = extractCellText(values[1]).trim().toLowerCase();
  const fourth = extractCellText(values[3]).trim().toLowerCase();
  return (
    first.includes('артикул') ||
    first.includes('sku') ||
    second.includes('назва') ||
    second.includes('название') ||
    fourth.includes('наявн') ||
    fourth.includes('статус')
  );
}

function normalizeDescriptionCell(value: unknown): string {
  return extractCellText(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

export function detectDescriptionColumns(headerValues: unknown[]): {
  descUkIdx: number;
  descRuIdx: number;
} {
  let descUkIdx = -1;
  let descRuIdx = -1;
  for (let idx = 7; idx < headerValues.length; idx++) {
    const label = extractCellText(headerValues[idx]).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!label) continue;
    const isDesc = label.includes('опис') || label.includes('описан') || label.includes('description');
    if (!isDesc) continue;
    const hasUa =
      /(?:^|[^\p{L}\p{N}])(ua|uk|укр)(?:$|[^\p{L}\p{N}])/iu.test(label) ||
      label.includes('україн') ||
      label.includes('украин');
    const hasRu =
      /(?:^|[^\p{L}\p{N}])(ru|рус|рос)(?:$|[^\p{L}\p{N}])/iu.test(label) ||
      label.includes('росій') ||
      label.includes('россий') ||
      label.includes('русск');
    if (descUkIdx === -1 && (hasUa || (!hasRu && label.includes('опис') && !label.includes('описан')))) {
      descUkIdx = idx;
      continue;
    }
    if (descRuIdx === -1 && (hasRu || (!hasUa && label.includes('описан')))) {
      descRuIdx = idx;
    }
  }
  return { descUkIdx, descRuIdx };
}

function normalizeMatchText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[«»"'`’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function matchProductBySkuAndTitle(candidates: Product[], excelTitle: string): Product | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const normExcel = normalizeMatchText(excelTitle);
  if (!normExcel) return null;

  // 1. Exact normalized title match
  const exactMatches = candidates.filter((p) => normalizeMatchText(p.title) === normExcel);
  if (exactMatches.length === 1) return exactMatches[0];

  // 2. Prefix / substring containment match
  const containsMatches = candidates.filter((p) => {
    const normProd = normalizeMatchText(p.title);
    if (!normProd) return false;
    return normProd.includes(normExcel) || normExcel.includes(normProd);
  });
  if (containsMatches.length === 1) return containsMatches[0];

  // 3. Token overlap score (require clear single winner)
  const excelTokens = new Set(normExcel.split(' ').filter((t) => t.length >= 2));
  if (excelTokens.size === 0) return null;

  const scored = candidates
    .map((product) => {
      const prodTokens = new Set(normalizeMatchText(product.title).split(' ').filter((t) => t.length >= 2));
      let overlap = 0;
      for (const tok of excelTokens) {
        if (prodTokens.has(tok)) overlap++;
      }
      const union = new Set([...excelTokens, ...prodTokens]).size || 1;
      return { product, overlap, ratio: overlap / union };
    })
    .sort((a, b) => b.ratio - a.ratio || b.overlap - a.overlap);

  const best = scored[0];
  const second = scored[1];
  if (best && best.overlap >= 2 && best.ratio >= 0.35 && (!second || best.ratio - second.ratio >= 0.15)) {
    return best.product;
  }

  return null;
}

export function parseCategoryCell(value: unknown): ProductCategory {
  const normalized = extractCellText(value).trim().toLowerCase();
  if (!normalized) return 'parts';
  if (
    normalized.includes('комплектуюч') ||
    normalized.includes('комплектующ') ||
    normalized.includes('запчаст') ||
    normalized === 'parts'
  ) {
    return 'parts';
  }
  if (
    normalized.includes('готов') ||
    normalized.includes('комплект ') ||
    normalized === 'комплект' ||
    normalized === 'комплекти' ||
    normalized === 'комплекты' ||
    normalized === 'kits'
  ) {
    return 'kits';
  }
  if (normalized.includes('інвертор') || normalized.includes('инвертор') || normalized.includes('inverter')) {
    return 'inverters';
  }
  if (normalized.includes('акумулятор') || normalized.includes('аккумулятор') || normalized.includes('акб') || normalized.includes('batter')) {
    return 'batteries';
  }
  if (normalized.includes('панел') || normalized.includes('соняч') || normalized.includes('солнеч') || normalized.includes('panel')) {
    return 'panels';
  }
  return 'parts';
}

const KNOWN_BRAND_RULES: Array<[RegExp, string]> = [
  [/\bdeye\b/i, 'Deye'],
  [/\b(solax|prosolax)\b/i, 'SolaX'],
  [/\blivoltek\b/i, 'Livoltek'],
  [/\bhuawei\b/i, 'Huawei'],
  [/\bsolis\b/i, 'Solis'],
  [/\bbyd\b/i, 'BYD'],
  [/\bfelicity/i, 'FelicityESS'],
  [/\bdyness\b/i, 'Dyness'],
  [/\bmust\b/i, 'MUST'],
  [/\bja\s*solar\b/i, 'JA Solar'],
  [/\btw\s*solar\b/i, 'TW Solar'],
  [/\btrina\b/i, 'Trina Solar'],
  [/\blongi\b/i, 'LONGi'],
  [/\bgcl\b/i, 'GCL'],
  [/\bznshine\b/i, 'ZNSHINE'],
  [/\bulica\b/i, 'Ulica Solar'],
  [/\byro\b|\byrl7\b|\byrsp\b/i, 'YRO'],
  [/\blitiot\b/i, 'Litiot'],
  [/\bvictron\b/i, 'Victron'],
  [/\bpylontech\b/i, 'Pylontech'],
];

export function inferBrandFromTitle(title: string): string {
  for (const [pattern, brand] of KNOWN_BRAND_RULES) {
    if (pattern.test(title)) return brand;
  }
  return 'Energo Comfort';
}

function allocateUniqueSku(baseSku: string, reservedSkus: Set<string>): { sku: string; renamed: boolean } {
  const cleanBase = baseSku.trim().slice(0, 56) || 'NEW';
  const baseKey = cleanBase.toLowerCase();
  if (!reservedSkus.has(baseKey)) {
    reservedSkus.add(baseKey);
    return { sku: cleanBase, renamed: false };
  }
  let suffix = 2;
  while (suffix < 1000) {
    const candidate = `${cleanBase}-${suffix}`.slice(0, 64);
    const key = candidate.toLowerCase();
    if (!reservedSkus.has(key)) {
      reservedSkus.add(key);
      return { sku: candidate, renamed: true };
    }
    suffix++;
  }
  const fallback = `${cleanBase}-${Date.now().toString(36).slice(-4)}`.slice(0, 64);
  reservedSkus.add(fallback.toLowerCase());
  return { sku: fallback, renamed: true };
}

export function planCatalogExcelImport(
  rawRows: Array<{ rowNumber: number; values: unknown[] }>,
  existingProducts: Product[],
): ExcelImportPlan {
  const errors: ExcelImportRowError[] = [];
  const notFoundSkus: string[] = [];
  const changes: ExcelImportChangePreview[] = [];
  const createPreviews: ExcelImportCreatePreview[] = [];
  const updates: ExcelImportPlan['updates'] = [];
  const creates: ExcelImportPlan['creates'] = [];
  let unchangedCount = 0;
  let matchedCount = 0;

  const productsBySku = new Map<string, Product[]>();
  const reservedSkus = new Set<string>();
  for (const product of existingProducts) {
    const skuKey = String(product.sku || '').trim().toLowerCase();
    if (!skuKey) continue;
    reservedSkus.add(skuKey);
    const list = productsBySku.get(skuKey);
    if (list) list.push(product);
    else productsBySku.set(skuKey, [product]);
  }

  const hasHeaderRow = rawRows.length > 0 && isHeaderRow(rawRows[0].values);
  const { descUkIdx, descRuIdx } = hasHeaderRow
    ? detectDescriptionColumns(rawRows[0].values)
    : { descUkIdx: -1, descRuIdx: -1 };

  const seenProductIds = new Set<string>();
  const seenNewSignatures = new Set<string>();
  const dataRows = rawRows.filter((row, idx) => {
    if (idx === 0 && hasHeaderRow) return false;
    return row.values.some((v) => extractCellText(v).trim().length > 0);
  });

  // Fallback for headerless spreadsheets that include columns 8/9 with description text
  const effectiveDescUkIdx =
    hasHeaderRow ? descUkIdx : dataRows.some((row) => row.values.length > 7 && normalizeDescriptionCell(row.values[7]).length > 0) ? 7 : -1;
  const effectiveDescRuIdx =
    hasHeaderRow ? descRuIdx : dataRows.some((row) => row.values.length > 8 && normalizeDescriptionCell(row.values[8]).length > 0) ? 8 : -1;

  for (const row of dataRows) {
    const sku = extractCellText(row.values[0]).trim();
    const title = extractCellText(row.values[1]).trim();
    const categoryRaw = row.values[2];
    const statusRaw = row.values[3];
    const regularRaw = row.values[4];
    const promoRaw = row.values[5];
    const visibilityRaw = row.values[6];
    const rawDescUk = effectiveDescUkIdx >= 0 ? normalizeDescriptionCell(row.values[effectiveDescUkIdx]) : '';
    const rawDescRu = effectiveDescRuIdx >= 0 ? normalizeDescriptionCell(row.values[effectiveDescRuIdx]) : '';

    if (!sku) {
      errors.push({ rowNumber: row.rowNumber, sku: '', message: 'Порожній артикул (SKU)' });
      continue;
    }

    if (rawDescUk.length > MAX_EXCEL_DESCRIPTION_LENGTH) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `Опис (UA) перевищує максимум ${MAX_EXCEL_DESCRIPTION_LENGTH} символів (${rawDescUk.length})`,
      });
      continue;
    }

    if (rawDescRu.length > MAX_EXCEL_DESCRIPTION_LENGTH) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `Опис (RU) перевищує максимум ${MAX_EXCEL_DESCRIPTION_LENGTH} символів (${rawDescRu.length})`,
      });
      continue;
    }

    const status = parseStatusCell(statusRaw);
    if (!status) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `Невідомий статус «${extractCellText(statusRaw).trim() || 'порожньо'}». Очікується: В наявності, Очікується або Немає в наявності.`,
      });
      continue;
    }

    const regularParsed = parsePriceCell(regularRaw);
    if (!regularParsed.ok || regularParsed.value === null) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: regularParsed.ok ? 'Порожня звичайна ціна' : regularParsed.error,
      });
      continue;
    }

    const promoParsed = parsePriceCell(promoRaw);
    if (!promoParsed.ok) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: promoParsed.error,
      });
      continue;
    }

    const priceResult = mapExcelPricesToProduct(regularParsed.value, promoParsed.value);
    if (!priceResult.ok) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: priceResult.error,
      });
      continue;
    }

    const isVisible = parseVisibilityCell(visibilityRaw);
    if (isVisible === null) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `Невідоме значення відображення «${extractCellText(visibilityRaw).trim() || 'порожньо'}». Очікується: Відображати або Не відображати.`,
      });
      continue;
    }

    const skuKey = sku.toLowerCase();
    const candidates = productsBySku.get(skuKey);

    // Case 1: SKU not found in DB -> create a new product without photo (with optional UA/RU descriptions)
    if (!candidates || candidates.length === 0) {
      if (!title) {
        errors.push({
          rowNumber: row.rowNumber,
          sku,
          message: 'Не можна створити новий товар без назви (колонка «Назва товару» порожня)',
        });
        continue;
      }

      const newSig = `${skuKey}|${normalizeMatchText(title)}|${priceResult.price}|${status.statusLabel}`;
      if (seenNewSignatures.has(newSig)) {
        errors.push({
          rowNumber: row.rowNumber,
          sku,
          message: `Повторний новий рядок у файлі для «${title}» (SKU «${sku}»)`,
        });
        continue;
      }
      seenNewSignatures.add(newSig);

      const { sku: assignedSku, renamed } = allocateUniqueSku(sku, reservedSkus);
      const cat = parseCategoryCell(categoryRaw);
      const brand = inferBrandFromTitle(title);
      const hasDescriptionUk = rawDescUk.length > 0;
      const hasDescriptionRu = rawDescRu.length > 0;

      creates.push({
        sku: assignedSku,
        title: title.slice(0, 220),
        cat,
        brand,
        isKit: cat === 'kits',
        price: priceResult.price,
        oldPrice: priceResult.oldPrice,
        inStock: status.inStock,
        statusLabel: status.statusLabel,
        isVisible,
        img: '',
        description: rawDescUk,
        descriptionRu: rawDescRu,
        specs: [],
      });

      createPreviews.push({
        rowNumber: row.rowNumber,
        sku: assignedSku,
        originalSku: sku,
        skuAutoRenamed: renamed,
        title: title.slice(0, 220),
        cat,
        categoryLabel: CATEGORY_EXPORT_LABELS[cat],
        brand,
        price: priceResult.price,
        oldPrice: priceResult.oldPrice,
        inStock: status.inStock,
        statusLabel: status.statusLabel,
        isVisible,
        hasDescriptionUk,
        hasDescriptionRu,
        needsPhotoAndDescription: !hasDescriptionUk && !hasDescriptionRu,
      });
      continue;
    }

    // Case 2: SKU exists in DB -> match by SKU (+ title when multiple products share the SKU)
    const existing = matchProductBySkuAndTitle(candidates, title);
    if (!existing) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `У каталозі кілька товарів із SKU «${sku}», не вдалося однозначно зіставити за назвою «${title || '—'}»`,
      });
      continue;
    }

    if (seenProductIds.has(existing.id)) {
      errors.push({
        rowNumber: row.rowNumber,
        sku,
        message: `Дублікат товару/модифікації у файлі для «${existing.title}» (SKU «${sku}»)`,
      });
      continue;
    }
    seenProductIds.add(existing.id);
    matchedCount++;

    const existingVisible = existing.isVisible !== false;
    const existingDescUk = normalizeDescriptionCell(existing.description || '');
    const existingDescRu = normalizeDescriptionCell(existing.descriptionRu || '');

    const changedFields: ExcelImportChangePreview['changedFields'] = [];
    if (existing.price !== priceResult.price) changedFields.push('price');
    if (existing.oldPrice !== priceResult.oldPrice) changedFields.push('oldPrice');
    if (existing.inStock !== status.inStock || normalizeExportStatus(existing) !== status.statusLabel) {
      changedFields.push('status');
    }
    if (existingVisible !== isVisible) changedFields.push('visibility');

    // Blank cells preserve existing descriptions; legacy 7-column files leave both untouched.
    const nextDescUk = rawDescUk.length > 0 ? rawDescUk : existingDescUk;
    const nextDescRu = rawDescRu.length > 0 ? rawDescRu : existingDescRu;
    const shouldUpdateDescUk = effectiveDescUkIdx >= 0 && rawDescUk.length > 0 && rawDescUk !== existingDescUk;
    const shouldUpdateDescRu = effectiveDescRuIdx >= 0 && rawDescRu.length > 0 && rawDescRu !== existingDescRu;

    if (shouldUpdateDescUk) changedFields.push('description');
    if (shouldUpdateDescRu) changedFields.push('descriptionRu');

    if (changedFields.length === 0) {
      unchangedCount++;
      continue;
    }

    const updateItem: ExcelImportPlan['updates'][number] = {
      id: existing.id,
      price: priceResult.price,
      oldPrice: priceResult.oldPrice,
      inStock: status.inStock,
      statusLabel: status.statusLabel,
      isVisible,
    };
    if (shouldUpdateDescUk) {
      updateItem.description = rawDescUk;
    }
    if (shouldUpdateDescRu) {
      updateItem.descriptionRu = rawDescRu;
    }
    updates.push(updateItem);

    changes.push({
      rowNumber: row.rowNumber,
      productId: existing.id,
      sku: existing.sku,
      title: existing.title || title,
      before: {
        price: existing.price,
        oldPrice: existing.oldPrice,
        inStock: existing.inStock,
        statusLabel: existing.statusLabel,
        isVisible: existingVisible,
        description: existingDescUk,
        descriptionRu: existingDescRu,
      },
      after: {
        price: priceResult.price,
        oldPrice: priceResult.oldPrice,
        inStock: status.inStock,
        statusLabel: status.statusLabel,
        isVisible,
        description: nextDescUk,
        descriptionRu: nextDescRu,
      },
      changedFields,
    });
  }

  return {
    totalRows: dataRows.length,
    matchedCount,
    updates,
    creates,
    changes,
    createPreviews,
    unchangedCount,
    notFoundSkus,
    errors,
  };
}
