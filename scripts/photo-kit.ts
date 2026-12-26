import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export type PhotoPriority = 'P1_critical' | 'P2_low_res' | 'P3_duplicate' | 'P4_ok';

export interface CatalogItem {
  id: string;
  sku?: string;
  title: string;
  cat: string;
  brand?: string;
  isKit?: boolean;
  img?: string;
  sourceUrl?: string;
  [key: string]: unknown;
}

export interface ImageInfo {
  width: number;
  height: number;
  format: 'png' | 'jpg' | 'webp' | 'unknown';
}

export interface ManifestEntry {
  priority: PhotoPriority;
  issues: string[];
  id: string;
  sku: string;
  cat: string;
  brand: string;
  detectedBrand: string;
  title: string;
  currentImg: string;
  dropFileName: string;
  targetFileName: string;
  width: number;
  height: number;
  bytes: number;
  hasWebpCompanion: boolean;
  webpStale: boolean;
  duplicateGroupCount: number;
  officialSourceUrl: string;
  searchQuery: string;
  notes: string;
}

export const CORE_CATEGORIES = new Set(['inverters', 'batteries', 'panels', 'kits']);

export const OFFICIAL_BRAND_SOURCES: Record<string, string> = {
  Deye: 'https://www.deyeinverter.com/download/',
  SolaX: 'https://www.solaxpower.com/downloads.html',
  Solis: 'https://www.solisinverters.com/',
  Dyness: 'https://www.dyness.com/service/download',
  Felicity: 'https://doc.felicitysolar.com/',
  Pylontech: 'https://www.pylontech.com.cn/service/downloads',
  Livoltek: 'https://www.livoltek.com/download-center/',
  Must: 'https://www.mustpower.com/',
  BYD: 'https://www.eft-systems.de/en/downloads',
  Huawei: 'https://solar.huawei.com/',
  'Trina Solar': 'https://www.trinasolar.com/en-glb/resources/downloads',
  'Jinko Solar': 'https://www.jinkosolar.com/en/site/downloads',
  'Longi Solar': 'https://www.longi.com/en/downloads/',
  'JA Solar': 'https://www.jasolar.com/html/en/downloads/',
  'TW Solar': 'https://www.tongweisolar.com/',
  Tongwei: 'https://www.tongweisolar.com/',
  GCL: 'https://www.gclsi.com/',
  Hanersun: 'https://www.hanersun.com/',
  Astronergy: 'https://www.astronergy.com/',
  'Ulica Solar': 'https://www.ulicasolar.com/',
  ZNSHINE: 'https://www.znshinesolar.com/',
  YRO: 'https://www.yroenergy.com/',
  ETI: 'https://www.etigroup.eu/',
  Voltsmile: 'https://voltsmile.com/',
};

const RESPONSIVE_SM_WIDTHS: Record<string, number> = {
  'sonyachna-stantsiya-deye-6kw-akb-5kwh-trina-bifacial-pid-klyuch.png.webp': 480,
  'felicity-fla48200-eu-10kwh-48v-lifepo4.png.webp': 320,
  'hanersun-hitouch-6n-hn21rn-54ht-500w-bifacial-n-type.png.webp': 260,
};

const SUSPICIOUS_NAME_RE = /sample|placeholder|armchair|valetta|default|temp-img|untitled/i;

const PRIORITY_ORDER: Record<PhotoPriority, number> = {
  P1_critical: 1,
  P2_low_res: 2,
  P3_duplicate: 3,
  P4_ok: 4,
};

export function detectImageMagic(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function parseImageInfo(buf: Buffer): ImageInfo {
  const fmt = detectImageMagic(buf);
  if (fmt === 'png' && buf.length >= 24) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: 'png' };
  }
  if (fmt === 'jpg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0xd9) {
        i += 2;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return {
          height: buf.readUInt16BE(i + 5),
          width: buf.readUInt16BE(i + 7),
          format: 'jpg',
        };
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
    return { width: 0, height: 0, format: 'jpg' };
  }
  if (fmt === 'webp' && buf.length >= 30) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X' && buf.length >= 30) {
      return {
        width: 1 + buf.readUIntLE(24, 3),
        height: 1 + buf.readUIntLE(27, 3),
        format: 'webp',
      };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return {
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
        format: 'webp',
      };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
        format: 'webp',
      };
    }
    return { width: 0, height: 0, format: 'webp' };
  }
  return { width: 0, height: 0, format: 'unknown' };
}

export function detectRealBrand(product: Pick<CatalogItem, 'brand' | 'title'>): string {
  const raw = String(product.brand || '').trim();
  const title = String(product.title || '');
  if (raw && raw.toLowerCase() !== 'energo comfort') {
    return raw;
  }
  const rules: Array<[RegExp, string]> = [
    [/\bprosolax\b|\bsolax\b/i, 'SolaX'],
    [/\bdeye\b/i, 'Deye'],
    [/\bsolis\b/i, 'Solis'],
    [/\bdyness\b/i, 'Dyness'],
    [/\bfelicity\b/i, 'Felicity'],
    [/\bpylontech\b/i, 'Pylontech'],
    [/\blivoltek\b/i, 'Livoltek'],
    [/\bmust\b/i, 'Must'],
    [/\bbyd\b/i, 'BYD'],
    [/\bhuawei\b/i, 'Huawei'],
    [/\btrina\b/i, 'Trina Solar'],
    [/\bjinko\b/i, 'Jinko Solar'],
    [/\blongi\b/i, 'Longi Solar'],
    [/\bja\s*solar\b/i, 'JA Solar'],
    [/\btongwei\b|\btw\s*solar\b/i, 'TW Solar'],
    [/\bgcl\b/i, 'GCL'],
    [/\bhanersun\b/i, 'Hanersun'],
    [/\bastronergy\b/i, 'Astronergy'],
    [/\bulica\b/i, 'Ulica Solar'],
    [/\bznshine\b/i, 'ZNSHINE'],
    [/\byro\b|\byr[a-z]{2}\d|\bymts\b/i, 'YRO'],
    [/\beti\b/i, 'ETI'],
    [/\bvoltsmile\b/i, 'Voltsmile'],
  ];
  for (const [re, brand] of rules) {
    if (re.test(title)) return brand;
  }
  return raw || 'Unknown';
}

export function buildSearchQuery(product: Pick<CatalogItem, 'title' | 'cat'>, detectedBrand: string): string {
  const cleaned = product.title
    .replace(/^(Гібридний|Мережевий|Автономний|Трифазний|Однофазний|Високовольтний|Сонячна|Cонячна|Акумуляторна|Акумуляторний|Акумулятор|Готовий|Комплект|Модуль|Блок|інвертор|трифазний|панель|батарея|резервного|живлення|кВт·год|кВт\*год|\s)+/gi, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const modelPart = cleaned.slice(0, 64).trim();
  if (product.cat === 'kits') {
    return `${detectedBrand} solar kit ${modelPart} official png`;
  }
  const hasBrand = detectedBrand !== 'Unknown' && modelPart.toLowerCase().includes(detectedBrand.toLowerCase());
  return `${hasBrand ? '' : `${detectedBrand} `}${modelPart} official product image png`.trim();
}

export function classifyPhotoPriority(input: {
  exists: boolean;
  validMagic: boolean;
  width: number;
  height: number;
  bytes: number;
  format: ImageInfo['format'];
  hasWebpCompanion: boolean;
  webpStale: boolean;
  duplicateGroupCount: number;
  suspiciousName: boolean;
  isRasterNonWebp: boolean;
}): { priority: PhotoPriority; issues: string[] } {
  const issues: string[] = [];
  const maxSide = Math.max(input.width, input.height);

  if (!input.exists) {
    issues.push('missing_file');
    return { priority: 'P1_critical', issues };
  }
  if (!input.validMagic) {
    issues.push('corrupt_image');
    return { priority: 'P1_critical', issues };
  }
  if (input.suspiciousName) {
    issues.push('suspicious_filename');
  }
  if (maxSide > 0 && maxSide < 400) {
    issues.push(`tiny_res_${input.width}x${input.height}`);
  } else if (maxSide >= 400 && maxSide < 600) {
    issues.push(`low_res_${input.width}x${input.height}`);
  }
  if (input.isRasterNonWebp && input.bytes < 12_000) {
    issues.push(`small_bytes_${Math.round(input.bytes / 1024)}kb`);
  }
  if (input.isRasterNonWebp && !input.hasWebpCompanion) {
    issues.push('missing_webp_companion');
  } else if (input.isRasterNonWebp && input.webpStale) {
    issues.push('stale_webp_companion');
  }
  if (input.duplicateGroupCount > 1) {
    issues.push(`duplicate_x${input.duplicateGroupCount}`);
  }

  if (
    issues.includes('suspicious_filename') ||
    (maxSide > 0 && maxSide < 400) ||
    (input.isRasterNonWebp && input.bytes < 12_000)
  ) {
    return { priority: 'P1_critical', issues };
  }
  if (
    (maxSide >= 400 && maxSide < 600) ||
    issues.includes('missing_webp_companion') ||
    issues.includes('stale_webp_companion')
  ) {
    return { priority: 'P2_low_res', issues };
  }
  if (input.duplicateGroupCount > 1) {
    return { priority: 'P3_duplicate', issues };
  }
  return { priority: 'P4_ok', issues };
}

function csvEscape(val: string | number | boolean): string {
  const s = String(val ?? '');
  if (/[",\r\n;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function sanitizeBaseName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96);
}

function stripExt(fileName: string): string {
  return fileName.replace(/\.(png|jpe?g|webp)$/i, '');
}

function hasFfmpegWebp(): boolean {
  const res = spawnSync('ffmpeg', ['-hide_banner', '-codecs'], { encoding: 'utf8' });
  return res.status === 0 && /libwebp/.test(res.stdout || '');
}

function encodeWebpWithFfmpeg(srcPath: string, destWebpPath: string, maxWidth?: number): boolean {
  const args = ['-y', '-loglevel', 'error', '-i', srcPath];
  if (maxWidth && maxWidth > 0) {
    args.push('-vf', `scale='min(${maxWidth},iw)':-1`);
  }
  args.push('-c:v', 'libwebp', '-quality', '85', '-compression_level', '4', destWebpPath);
  const res = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  return res.status === 0 && fs.existsSync(destWebpPath) && fs.statSync(destWebpPath).size > 0;
}

function getRepoPaths(cwd = process.cwd()) {
  return {
    cwd,
    catalogPath: path.join(cwd, 'server', 'seed', 'catalog.json'),
    publicDir: path.join(cwd, 'public'),
    productsDir: path.join(cwd, 'public', 'assets', 'products'),
    kitDir: path.join(cwd, 'photo-kit'),
    inboxDir: path.join(cwd, 'photo-kit', 'inbox'),
    backupDir: path.join(cwd, 'photo-kit', 'backup'),
    manifestJsonPath: path.join(cwd, 'photo-kit', 'manifest.json'),
    manifestCsvPath: path.join(cwd, 'photo-kit', 'manifest.csv'),
    reportMdPath: path.join(cwd, 'photo-kit', 'REPORT.md'),
  };
}

function loadCatalog(catalogPath: string): CatalogItem[] {
  return JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogItem[];
}

function saveCatalog(catalogPath: string, catalog: CatalogItem[]): void {
  fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
}

function scopeProducts(catalog: CatalogItem[], includeParts: boolean): CatalogItem[] {
  return includeParts ? catalog : catalog.filter((p) => CORE_CATEGORIES.has(p.cat));
}

export function buildManifestEntries(
  products: CatalogItem[],
  publicDir: string,
): ManifestEntry[] {
  const hashCounts = new Map<string, number>();
  const fileCache = new Map<
    string,
    { exists: boolean; validMagic: boolean; info: ImageInfo; bytes: number; hash: string; mtimeMs: number }
  >();

  for (const p of products) {
    const img = String(p.img || '').trim();
    if (!img.startsWith('/assets/products/')) continue;
    if (fileCache.has(img)) {
      const cached = fileCache.get(img)!;
      if (cached.hash) hashCounts.set(cached.hash, (hashCounts.get(cached.hash) || 0) + 1);
      continue;
    }
    const fp = path.join(publicDir, img.replace(/^\/+/, ''));
    if (!fs.existsSync(fp)) {
      fileCache.set(img, {
        exists: false,
        validMagic: false,
        info: { width: 0, height: 0, format: 'unknown' },
        bytes: 0,
        hash: '',
        mtimeMs: 0,
      });
      continue;
    }
    const buf = fs.readFileSync(fp);
    const stat = fs.statSync(fp);
    const magic = detectImageMagic(buf);
    const info = parseImageInfo(buf);
    const hash = magic ? crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) : '';
    fileCache.set(img, {
      exists: true,
      validMagic: Boolean(magic),
      info,
      bytes: buf.length,
      hash,
      mtimeMs: stat.mtimeMs,
    });
    if (hash) hashCounts.set(hash, (hashCounts.get(hash) || 0) + 1);
  }

  const entries: ManifestEntry[] = products.map((p) => {
    const currentImg = String(p.img || '').trim();
    const baseName = currentImg ? path.basename(currentImg) : `${p.id}.png`;
    const isRasterNonWebp = /\.(png|jpe?g)$/i.test(currentImg);
    const fp = currentImg.startsWith('/assets/products/')
      ? path.join(publicDir, currentImg.replace(/^\/+/, ''))
      : '';
    const cached = currentImg.startsWith('/assets/products/') ? fileCache.get(currentImg) : undefined;
    const exists = Boolean(cached?.exists);
    const validMagic = Boolean(cached?.validMagic);
    const width = cached?.info.width ?? 0;
    const height = cached?.info.height ?? 0;
    const bytes = cached?.bytes ?? 0;
    const duplicateGroupCount = cached?.hash ? hashCounts.get(cached.hash) || 1 : 0;

    let hasWebpCompanion = !isRasterNonWebp;
    let webpStale = false;
    if (isRasterNonWebp && fp) {
      const webpPath = `${fp}.webp`;
      hasWebpCompanion = fs.existsSync(webpPath);
      if (hasWebpCompanion && exists && cached) {
        webpStale = fs.statSync(webpPath).mtimeMs + 1000 < cached.mtimeMs;
      }
    }

    const suspiciousName = SUSPICIOUS_NAME_RE.test(baseName);
    const { priority, issues } = classifyPhotoPriority({
      exists,
      validMagic,
      width,
      height,
      bytes,
      format: cached?.info.format ?? 'unknown',
      hasWebpCompanion,
      webpStale,
      duplicateGroupCount,
      suspiciousName,
      isRasterNonWebp,
    });

    const detectedBrand = detectRealBrand(p);
    const officialSourceUrl = OFFICIAL_BRAND_SOURCES[detectedBrand] || '';
    const searchQuery = buildSearchQuery(p, detectedBrand);
    const targetFileName = suspiciousName
      ? `${sanitizeBaseName(detectedBrand)}-${sanitizeBaseName(p.title).slice(0, 50)}.png`
      : baseName;

    let notes = '';
    if (suspiciousName) {
      notes = 'Временное имя файла с референсного сайта (картинка может быть нормальной, но при замене файл автоматически переименуется в чистое SEO-имя).';
    } else if (p.cat === 'kits') {
      notes = 'Готовый комплект — лучше собрать композитное фото оборудования или реальный монтаж.';
    } else if (duplicateGroupCount > 1) {
      notes = 'Изображение используется сразу у нескольких моделей серии.';
    }

    return {
      priority,
      issues,
      id: p.id,
      sku: String(p.sku || ''),
      cat: p.cat,
      brand: String(p.brand || ''),
      detectedBrand,
      title: p.title,
      currentImg,
      dropFileName: `${p.id}.png`,
      targetFileName,
      width,
      height,
      bytes,
      hasWebpCompanion,
      webpStale,
      duplicateGroupCount,
      officialSourceUrl,
      searchQuery,
      notes,
    };
  });

  entries.sort((a, b) => {
    const pd = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (pd !== 0) return pd;
    const cd = a.cat.localeCompare(b.cat);
    if (cd !== 0) return cd;
    const bd = a.detectedBrand.localeCompare(b.detectedBrand);
    if (bd !== 0) return bd;
    return a.title.localeCompare(b.title);
  });

  return entries;
}

function renderReportMarkdown(entries: ManifestEntry[], includeParts: boolean): string {
  const countBy = (fn: (e: ManifestEntry) => boolean) => entries.filter(fn).length;
  const p1 = entries.filter((e) => e.priority === 'P1_critical');
  const p2 = entries.filter((e) => e.priority === 'P2_low_res');
  const p3 = entries.filter((e) => e.priority === 'P3_duplicate');
  const p4 = entries.filter((e) => e.priority === 'P4_ok');

  const brandStats = new Map<string, { total: number; replace: number }>();
  for (const e of entries) {
    const cur = brandStats.get(e.detectedBrand) ?? { total: 0, replace: 0 };
    cur.total += 1;
    if (e.priority === 'P1_critical' || e.priority === 'P2_low_res') cur.replace += 1;
    brandStats.set(e.detectedBrand, cur);
  }

  const lines: string[] = [
    '# Отчёт аудита фото основного оборудования',
    '',
    `Область: **${includeParts ? 'весь каталог (включая комплектующие)' : 'только основное оборудование (inverters, batteries, panels, kits)'}** — **${entries.length} товаров**.`,
    '',
    '## Сводка приоритетов',
    '',
    '| Приоритет | Кол-во | Что означает |',
    '|---|---:|---|',
    `| **P1_critical** | ${p1.length} | Миниатюра \`< 400px\`, \`< 12 КБ\`, битый/отсутствующий файл или мусорное имя |`,
    `| **P2_low_res** | ${p2.length} | Низкое разрешение \`400–599px\` или отсутствует/устарел \`.webp\` |`,
    `| **P3_duplicate** | ${p3.length} | Одинаковый файл у нескольких моделей одной серии |`,
    `| **P4_ok** | ${p4.length} | \`≥ 600px\`, свежий \`.webp\`, уникальное изображение |`,
    '',
    '## По брендам (требуют замены P1+P2 / всего)',
    '',
    '| Бренд | P1+P2 | Всего | Официальный источник |',
    '|---|---:|---:|---|',
  ];

  const sortedBrands = Array.from(brandStats.entries()).sort((a, b) => b[1].replace - a[1].replace || b[1].total - a[1].total);
  for (const [brand, st] of sortedBrands) {
    const url = OFFICIAL_BRAND_SOURCES[brand];
    lines.push(`| ${brand} | ${st.replace} | ${st.total} | ${url ? `[Скачать](${url})` : '—'} |`);
  }

  lines.push('', `## P1 — Критичные (${p1.length})`, '');
  if (p1.length === 0) {
    lines.push('Нет позиций.');
  } else {
    lines.push('| Бренд | Категория | Товар | Размер | Файл для `inbox/` | Причины |');
    lines.push('|---|---|---|---|---|---|');
    for (const e of p1) {
      lines.push(
        `| ${e.detectedBrand} | ${e.cat} | ${e.title.replace(/\|/g, '/')} | ${e.width}×${e.height} (${Math.round(e.bytes / 1024)} КБ) | \`${e.dropFileName}\` | ${e.issues.join(', ')} |`,
      );
    }
  }

  lines.push('', `## P2 — Низкое разрешение / без WebP (${p2.length})`, '');
  if (p2.length === 0) {
    lines.push('Нет позиций.');
  } else {
    lines.push('| Бренд | Категория | Товар | Размер | Файл для `inbox/` | Причины |');
    lines.push('|---|---|---|---|---|---|');
    for (const e of p2) {
      lines.push(
        `| ${e.detectedBrand} | ${e.cat} | ${e.title.replace(/\|/g, '/')} | ${e.width}×${e.height} (${Math.round(e.bytes / 1024)} КБ) | \`${e.dropFileName}\` | ${e.issues.join(', ')} |`,
      );
    }
  }

  lines.push(
    '',
    '## Быстрый старт',
    '',
    `1. Откройте \`photo-kit/manifest.csv\` в Excel или Google Sheets — там есть ссылки на официальные сайты и готовый поисковый запрос для каждого товара.`,
    `2. Скачайте фото (минимум **800–1200 px**, лучше PNG на прозрачном или белом фоне) и положите в \`photo-kit/inbox/\`, назвав файл по колонке \`dropFileName\` (можно \`.png\`, \`.jpg\` или \`.webp\`).`,
    `3. Запустите \`npm run photos:apply -- --dry-run\` для проверки сопоставления.`,
    `4. Запустите \`npm run photos:apply\` — скрипт сохранит бэкап, обновит файл, пересоберёт \`.webp\` (критично для \`preferWebpAssetUrl\`) и обновит этот отчёт.`,
    `5. Проверьте результат: \`npm run photos:verify\`.`,
    '',
    `> Подсказка: всего без \`.webp\`-пары: ${countBy((e) => !e.hasWebpCompanion)}, с устаревшим \`.webp\`: ${countBy((e) => e.webpStale)}.`,
    '',
  );

  return lines.join('\n');
}

function writeAuditOutputs(paths: ReturnType<typeof getRepoPaths>, entries: ManifestEntry[], includeParts: boolean): void {
  fs.mkdirSync(paths.kitDir, { recursive: true });
  fs.mkdirSync(paths.inboxDir, { recursive: true });
  const gitkeepPath = path.join(paths.inboxDir, '.gitkeep');
  if (!fs.existsSync(gitkeepPath)) fs.writeFileSync(gitkeepPath, '', 'utf8');

  fs.writeFileSync(
    paths.manifestJsonPath,
    `${JSON.stringify(
      {
        scope: includeParts ? 'all' : 'core_equipment',
        total: entries.length,
        counts: {
          P1_critical: entries.filter((e) => e.priority === 'P1_critical').length,
          P2_low_res: entries.filter((e) => e.priority === 'P2_low_res').length,
          P3_duplicate: entries.filter((e) => e.priority === 'P3_duplicate').length,
          P4_ok: entries.filter((e) => e.priority === 'P4_ok').length,
        },
        items: entries,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  const headers = [
    'priority',
    'cat',
    'detectedBrand',
    'sku',
    'id',
    'title',
    'width',
    'height',
    'sizeKB',
    'hasWebp',
    'issues',
    'dropFileName',
    'currentImg',
    'officialSourceUrl',
    'searchQuery',
    'notes',
  ];
  const csvRows = [
    headers.join(','),
    ...entries.map((e) =>
      [
        e.priority,
        e.cat,
        e.detectedBrand,
        e.sku,
        e.id,
        e.title,
        e.width,
        e.height,
        Math.round(e.bytes / 1024),
        e.hasWebpCompanion ? 'yes' : 'no',
        e.issues.join(' | '),
        e.dropFileName,
        e.currentImg,
        e.officialSourceUrl,
        e.searchQuery,
        e.notes,
      ]
        .map(csvEscape)
        .join(','),
    ),
  ];
  // UTF-8 BOM so Microsoft Excel displays Ukrainian/Russian Cyrillic properly
  fs.writeFileSync(paths.manifestCsvPath, `\uFEFF${csvRows.join('\r\n')}\r\n`, 'utf8');
  fs.writeFileSync(paths.reportMdPath, renderReportMarkdown(entries, includeParts), 'utf8');
}

export function matchInboxFileToProduct(
  fileName: string,
  catalog: CatalogItem[],
  skuCounts: Map<string, number>,
): { product?: CatalogItem; reason?: string } {
  const key = stripExt(path.basename(fileName)).trim().toLowerCase();
  if (!key) return { reason: 'empty_filename' };

  const byId = catalog.find((p) => p.id.toLowerCase() === key);
  if (byId) return { product: byId };

  const byImgBase = catalog.filter((p) => {
    const img = String(p.img || '').trim();
    return img && stripExt(path.basename(img)).toLowerCase() === key;
  });
  if (byImgBase.length === 1) return { product: byImgBase[0] };
  if (byImgBase.length > 1) return { reason: `ambiguous_image_basename (${byImgBase.length} products share it)` };

  const bySku = catalog.filter((p) => String(p.sku || '').trim().toLowerCase() === key);
  if (bySku.length === 1 && (skuCounts.get(String(bySku[0].sku || '').trim()) || 0) === 1) {
    return { product: bySku[0] };
  }
  if (bySku.length > 1) return { reason: `ambiguous_duplicate_sku (${bySku.length} products share SKU ${key})` };

  return { reason: 'no_matching_product' };
}

function cmdAudit(includeParts: boolean): void {
  const paths = getRepoPaths();
  const catalog = loadCatalog(paths.catalogPath);
  const products = scopeProducts(catalog, includeParts);
  const entries = buildManifestEntries(products, paths.publicDir);
  writeAuditOutputs(paths, entries, includeParts);

  const p1 = entries.filter((e) => e.priority === 'P1_critical').length;
  const p2 = entries.filter((e) => e.priority === 'P2_low_res').length;
  const p3 = entries.filter((e) => e.priority === 'P3_duplicate').length;
  const p4 = entries.filter((e) => e.priority === 'P4_ok').length;
  console.log(`Audit complete (${entries.length} products, scope=${includeParts ? 'all' : 'core_equipment'}):`);
  console.log(`  P1_critical:  ${p1}`);
  console.log(`  P2_low_res:   ${p2}`);
  console.log(`  P3_duplicate: ${p3}`);
  console.log(`  P4_ok:        ${p4}`);
  console.log(`Generated: photo-kit/manifest.json, photo-kit/manifest.csv, photo-kit/REPORT.md`);
}

function cmdApply(dryRun: boolean, includeParts: boolean): void {
  const paths = getRepoPaths();
  if (!fs.existsSync(paths.inboxDir)) {
    fs.mkdirSync(paths.inboxDir, { recursive: true });
    console.log('photo-kit/inbox/ is empty — drop replacement photos there and rerun.');
    return;
  }

  const files = fs
    .readdirSync(paths.inboxDir)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f) && !f.startsWith('.'))
    .sort();

  if (files.length === 0) {
    console.log('No image files found in photo-kit/inbox/.');
    return;
  }

  const catalog = loadCatalog(paths.catalogPath);
  const skuCounts = new Map<string, number>();
  for (const p of catalog) {
    const sku = String(p.sku || '').trim();
    if (sku) skuCounts.set(sku, (skuCounts.get(sku) || 0) + 1);
  }

  const ffmpegReady = hasFfmpegWebp();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.join(paths.backupDir, stamp);

  let applied = 0;
  let skipped = 0;
  let catalogChanged = false;

  for (const file of files) {
    const srcPath = path.join(paths.inboxDir, file);
    const buf = fs.readFileSync(srcPath);
    const magic = detectImageMagic(buf);
    if (!magic) {
      console.warn(`[SKIP] ${file}: invalid image content (not PNG/JPG/WebP — check you did not save an HTML page)`);
      skipped += 1;
      continue;
    }

    const match = matchInboxFileToProduct(file, catalog, skuCounts);
    if (!match.product) {
      console.warn(`[SKIP] ${file}: ${match.reason}`);
      skipped += 1;
      continue;
    }

    const product = match.product;
    const oldImg = String(product.img || '').trim();
    const oldBase = oldImg ? path.basename(oldImg) : '';
    const isSuspicious = SUSPICIOUS_NAME_RE.test(oldBase);
    const info = parseImageInfo(buf);

    // Keep clean existing filename when possible, but use the actual detected extension so headers match content.
    const cleanStem = isSuspicious
      ? `${sanitizeBaseName(detectRealBrand(product))}-${sanitizeBaseName(product.title).slice(0, 50)}`
      : stripExt(oldBase || product.id);
    const newBase = `${cleanStem}.${magic}`;
    const newImgUrl = `/assets/products/${newBase}`;
    const destPath = path.join(paths.productsDir, newBase);
    const destWebpPath = magic === 'webp' ? destPath : `${destPath}.webp`;
    const oldPath = oldImg.startsWith('/assets/products/')
      ? path.join(paths.publicDir, oldImg.replace(/^\/+/, ''))
      : '';

    console.log(
      `[${dryRun ? 'DRY-RUN' : 'APPLY'}] ${file} (${info.width}x${info.height}, ${Math.round(buf.length / 1024)}KB) -> ${newImgUrl} (SKU ${product.sku || '-'})`,
    );

    if (dryRun) {
      applied += 1;
      continue;
    }

    fs.mkdirSync(backupRoot, { recursive: true });
    if (oldPath && fs.existsSync(oldPath)) {
      fs.copyFileSync(oldPath, path.join(backupRoot, path.basename(oldPath)));
    }
    if (oldPath && fs.existsSync(`${oldPath}.webp`)) {
      fs.copyFileSync(`${oldPath}.webp`, path.join(backupRoot, `${path.basename(oldPath)}.webp`));
    }

    fs.copyFileSync(srcPath, destPath);

    if (magic !== 'webp') {
      if (ffmpegReady) {
        const ok = encodeWebpWithFfmpeg(destPath, destWebpPath);
        if (!ok) {
          console.warn(`  [WARN] Failed to generate ${path.basename(destWebpPath)} via ffmpeg`);
        }
      } else {
        console.warn(`  [WARN] ffmpeg (libwebp) not found; ${path.basename(destWebpPath)} was not regenerated!`);
      }
    }

    // Update SmartImage.tsx responsive -sm.webp thumbnail if this product uses one
    const smKey = path.basename(destWebpPath);
    const smWidth = RESPONSIVE_SM_WIDTHS[smKey];
    if (smWidth && ffmpegReady) {
      const smName = `${stripExt(oldBase || newBase)}-sm.webp`;
      const smPath = path.join(paths.productsDir, smName);
      if (fs.existsSync(smPath)) {
        fs.copyFileSync(smPath, path.join(backupRoot, smName));
      }
      encodeWebpWithFfmpeg(destPath, smPath, smWidth);
    }

    if (oldImg !== newImgUrl) {
      product.img = newImgUrl;
      catalogChanged = true;
    }

    applied += 1;
  }

  if (!dryRun && catalogChanged) {
    saveCatalog(paths.catalogPath, catalog);
    console.log('Updated server/seed/catalog.json with new image paths.');
  }
  if (!dryRun && applied > 0) {
    const products = scopeProducts(catalog, includeParts);
    writeAuditOutputs(paths, buildManifestEntries(products, paths.publicDir), includeParts);
    console.log(`Backups saved to: photo-kit/backup/${stamp}/`);
  }

  console.log(`Done: ${applied} ${dryRun ? 'matched (dry-run)' : 'applied'}, ${skipped} skipped.`);
}

function cmdVerify(includeParts: boolean): void {
  const paths = getRepoPaths();
  const catalog = loadCatalog(paths.catalogPath);
  const products = scopeProducts(catalog, includeParts);
  const entries = buildManifestEntries(products, paths.publicDir);

  const errors: string[] = [];
  for (const e of entries) {
    if (e.issues.includes('missing_file')) errors.push(`MISSING: ${e.id} -> ${e.currentImg}`);
    if (e.issues.includes('corrupt_image')) errors.push(`CORRUPT: ${e.id} -> ${e.currentImg}`);
    if (e.issues.includes('missing_webp_companion')) errors.push(`NO_WEBP: ${e.id} -> ${e.currentImg}.webp`);
    if (e.issues.includes('stale_webp_companion')) errors.push(`STALE_WEBP: ${e.id} -> ${e.currentImg}.webp is older than source`);
  }

  const p1 = entries.filter((e) => e.priority === 'P1_critical').length;
  const p2 = entries.filter((e) => e.priority === 'P2_low_res').length;
  console.log(`Verify (${entries.length} products): P1_critical=${p1}, P2_low_res=${p2}, integrity_errors=${errors.length}`);
  if (errors.length > 0) {
    for (const err of errors.slice(0, 40)) console.error(`  - ${err}`);
    if (errors.length > 40) console.error(`  ... and ${errors.length - 40} more`);
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const cmd = process.argv[2] || 'audit';
  const dryRun = process.argv.includes('--dry-run');
  const includeParts = process.argv.includes('--include-parts');

  if (cmd === 'audit') {
    cmdAudit(includeParts);
  } else if (cmd === 'apply') {
    cmdApply(dryRun, includeParts);
  } else if (cmd === 'verify') {
    cmdVerify(includeParts);
  } else {
    console.error('Usage: tsx scripts/photo-kit.ts <audit|apply|verify> [--dry-run] [--include-parts]');
    process.exit(1);
  }
}
