import dns from 'node:dns/promises';
import net from 'node:net';
import {
  detectImageFormat,
  MAX_UPLOAD_BYTES,
  uploadImageBuffer,
  UploadValidationError,
} from './storage.ts';
import { logger } from './logger.ts';

export interface WebImageCandidate {
  imageUrl: string;
  thumbnailUrl: string;
  title: string;
  sourcePageUrl: string;
  sourceDomain: string;
  width: number;
  height: number;
  isOfficial: boolean;
}

export interface WebImageFallbackLink {
  label: string;
  url: string;
}

export interface WebImageSearchResponse {
  query: string;
  effectiveQuery: string;
  provider: 'google_cse' | 'duckduckgo' | 'bing' | 'none';
  officialDomain: string | null;
  officialPortalUrl: string | null;
  results: WebImageCandidate[];
  fallbackLinks: WebImageFallbackLink[];
  warning?: string;
}

const REQUEST_TIMEOUT_MS = 8500;
const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const OFFICIAL_BRAND_DOMAINS: Record<string, { domain: string; portalUrl: string }> = {
  Deye: { domain: 'deyeinverter.com', portalUrl: 'https://www.deyeinverter.com/download/' },
  SolaX: { domain: 'solaxpower.com', portalUrl: 'https://www.solaxpower.com/downloads.html' },
  Solis: { domain: 'solisinverters.com', portalUrl: 'https://www.solisinverters.com/' },
  Dyness: { domain: 'dyness.com', portalUrl: 'https://www.dyness.com/service/download' },
  Felicity: { domain: 'felicitysolar.com', portalUrl: 'https://doc.felicitysolar.com/' },
  Pylontech: { domain: 'pylontech.com.cn', portalUrl: 'https://www.pylontech.com.cn/service/downloads' },
  Livoltek: { domain: 'livoltek.com', portalUrl: 'https://www.livoltek.com/download-center/' },
  Must: { domain: 'mustpower.com', portalUrl: 'https://www.mustpower.com/' },
  BYD: { domain: 'eft-systems.de', portalUrl: 'https://www.eft-systems.de/en/downloads' },
  Huawei: { domain: 'solar.huawei.com', portalUrl: 'https://solar.huawei.com/' },
  'Trina Solar': { domain: 'trinasolar.com', portalUrl: 'https://www.trinasolar.com/en-glb/resources/downloads' },
  'Jinko Solar': { domain: 'jinkosolar.com', portalUrl: 'https://www.jinkosolar.com/en/site/downloads' },
  'Longi Solar': { domain: 'longi.com', portalUrl: 'https://www.longi.com/en/downloads/' },
  'JA Solar': { domain: 'jasolar.com', portalUrl: 'https://www.jasolar.com/html/en/downloads/' },
  'TW Solar': { domain: 'tongweisolar.com', portalUrl: 'https://www.tongweisolar.com/' },
  GCL: { domain: 'gclsi.com', portalUrl: 'https://www.gclsi.com/' },
  Hanersun: { domain: 'hanersun.com', portalUrl: 'https://www.hanersun.com/' },
  Astronergy: { domain: 'astronergy.com', portalUrl: 'https://www.astronergy.com/' },
  'Ulica Solar': { domain: 'ulicasolar.com', portalUrl: 'https://www.ulicasolar.com/' },
  ZNSHINE: { domain: 'znshinesolar.com', portalUrl: 'https://www.znshinesolar.com/' },
  YRO: { domain: 'yroenergy.com', portalUrl: 'https://www.yroenergy.com/' },
  ETI: { domain: 'etigroup.eu', portalUrl: 'https://www.etigroup.eu/' },
  Voltsmile: { domain: 'voltsmile.com', portalUrl: 'https://voltsmile.com/' },
};

const BLOCKED_STOCK_DOMAINS = [
  'shutterstock.com',
  'istockphoto.com',
  'dreamstime.com',
  'alamy.com',
  '123rf.com',
  'depositphotos.com',
  'gettyimages.com',
  'vecteezy.com',
  'stock.adobe.com',
];

export function resolveOfficialBrandMeta(brand?: string, title?: string): {
  brand: string;
  domain: string | null;
  portalUrl: string | null;
} {
  const raw = String(brand || '').trim();
  const hay = `${raw} ${title || ''}`;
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

  for (const [re, canonical] of rules) {
    if (raw && raw.toLowerCase() !== 'energo comfort' && re.test(raw)) {
      const meta = OFFICIAL_BRAND_DOMAINS[canonical];
      return { brand: canonical, domain: meta?.domain ?? null, portalUrl: meta?.portalUrl ?? null };
    }
  }
  for (const [re, canonical] of rules) {
    if (re.test(hay)) {
      const meta = OFFICIAL_BRAND_DOMAINS[canonical];
      return { brand: canonical, domain: meta?.domain ?? null, portalUrl: meta?.portalUrl ?? null };
    }
  }
  return { brand: raw, domain: null, portalUrl: null };
}

export function cleanProductSearchQuery(title: string, brand?: string): string {
  const cleaned = String(title || '')
    .replace(
      /(?:^|\s)(?:гібридний|мережевий|автономний|трифазний|однофазний|високовольтний|низьковольтний|сонячна|сонячний|cонячна|акумуляторна|акумуляторний|акумулятор|готовий|комплект|модуль|блок|інвертор|панель|батарея|резервного|живлення|під\s+ключ|квт·год|квт\*год|квт|аг|вт|гибридный|сетевой|автономный|трехфазный|однофазный|инвертор|аккумулятор)(?=\s|$|[.,/()])/gi,
      ' ',
    )
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}.+\-/\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const base = cleaned.slice(0, 72).trim();
  const safeBrand = String(brand || '').trim();
  if (
    safeBrand &&
    safeBrand.toLowerCase() !== 'energo comfort' &&
    !base.toLowerCase().includes(safeBrand.toLowerCase())
  ) {
    return `${safeBrand} ${base}`.trim();
  }
  return base || safeBrand;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;

  // Handle IPv4-mapped IPv6 addresses (both dotted ::ffff:127.0.0.1 and URL-normalized hex ::ffff:7f00:1)
  if (normalized.startsWith('::ffff:')) {
    const rest = normalized.slice('::ffff:'.length);
    if (net.isIPv4(rest)) return isPrivateOrReservedIp(rest);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIp(dotted);
    }
    return true;
  }

  const ver = net.isIP(normalized);
  if (ver === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // private 172.16.0.0/12
    if (a === 192 && b === 168) return true; // private 192.168.0.0/16
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (ver === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new UploadValidationError('Некоректне посилання (очікується https://...)', 400);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new UploadValidationError('Дозволені лише посилання http:// або https://', 400);
  }
  if (parsed.username || parsed.password) {
    throw new UploadValidationError('Посилання з обліковими даними не дозволено', 400);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa')
  ) {
    throw new UploadValidationError('Локальні та внутрішні адреси не дозволено', 400);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new UploadValidationError('Приватні або службові IP-адреси не дозволено', 400);
    }
    return parsed;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new UploadValidationError('Не вдалося знайти сервер за вказаним посиланням', 400);
  }

  if (!resolved.length || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new UploadValidationError('Адреса вказує на недозволену мережу', 400);
  }

  return parsed;
}

async function readResponseBytesWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    throw new UploadValidationError(
      `Файл завеликий (максимум ${Math.round(maxBytes / (1024 * 1024))} МБ)`,
      400,
    );
  }

  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new UploadValidationError(
        `Файл завеликий (максимум ${Math.round(maxBytes / (1024 * 1024))} МБ)`,
        400,
      );
    }
    return Buffer.from(ab);
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new UploadValidationError(
          `Файл завеликий (максимум ${Math.round(maxBytes / (1024 * 1024))} МБ)`,
          400,
        );
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function safeFetchExternal(
  rawUrl: string,
  options?: { accept?: string; referer?: string },
): Promise<{ response: Response; finalUrl: URL }> {
  let currentUrl = await assertSafePublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: options?.accept || '*/*',
          'Accept-Language': 'uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7',
          ...(options?.referer ? { Referer: options.referer } : {}),
        },
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        throw new UploadValidationError('Час очікування відповіді від зовнішнього сайту вичерпано', 504);
      }
      throw new UploadValidationError('Не вдалося завантажити ресурс із зовнішнього сайту', 502);
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) {
        throw new UploadValidationError('Некоректний редирект від зовнішнього сайту', 502);
      }
      if (hop === MAX_REDIRECTS) {
        throw new UploadValidationError('Забагато редиректів при завантаженні', 502);
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await assertSafePublicHttpUrl(nextUrl.toString());
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new UploadValidationError('Перевищено ліміт редиректів', 502);
}

function getDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isOfficialDomain(domain: string, officialDomain: string | null): boolean {
  if (!officialDomain || !domain) return false;
  const norm = officialDomain.toLowerCase().replace(/^www\./, '');
  return domain === norm || domain.endsWith(`.${norm}`);
}

function isStockDomain(domain: string): boolean {
  return BLOCKED_STOCK_DOMAINS.some((s) => domain === s || domain.endsWith(`.${s}`));
}

function isSafeHttpString(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseDimensionsFromBuf(buf: Buffer): { width: number; height: number } {
  const fmt = detectImageFormat(buf);
  if (fmt?.ext === 'png' && buf.length >= 24) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (fmt?.ext === 'jpg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const m = buf[i + 1];
      if (m === 0xd8 || m === 0xd9) {
        i += 2;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
  }
  if (fmt?.ext === 'webp' && buf.length >= 30) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (chunk === 'VP8 ') {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return { width: 0, height: 0 };
}

function finalizeCandidates(
  raw: WebImageCandidate[],
  officialDomain: string | null,
  maxCount = 24,
): WebImageCandidate[] {
  const seen = new Set<string>();
  const filtered: WebImageCandidate[] = [];

  for (const item of raw) {
    if (!item.imageUrl || !isSafeHttpString(item.imageUrl)) continue;
    const key = item.imageUrl.split('#')[0];
    if (seen.has(key)) continue;
    if (/\.(svg|gif|ico)(\?|$)/i.test(item.imageUrl)) continue;
    if (item.width > 0 && item.height > 0 && Math.max(item.width, item.height) < 220) continue;

    const domain = item.sourceDomain || getDomain(item.sourcePageUrl || item.imageUrl);
    if (isStockDomain(domain) || isStockDomain(getDomain(item.imageUrl))) continue;

    seen.add(key);
    const official =
      item.isOfficial ||
      isOfficialDomain(domain, officialDomain) ||
      isOfficialDomain(getDomain(item.imageUrl), officialDomain);

    filtered.push({
      ...item,
      thumbnailUrl: isSafeHttpString(item.thumbnailUrl) ? item.thumbnailUrl : item.imageUrl,
      sourceDomain: domain,
      isOfficial: official,
    });
  }

  filtered.sort((a, b) => {
    if (a.isOfficial !== b.isOfficial) return a.isOfficial ? -1 : 1;
    const aArea = a.width * a.height;
    const bArea = b.width * b.height;
    if (aArea !== bArea) return bArea - aArea;
    return 0;
  });

  return filtered.slice(0, maxCount);
}

export function extractImagesFromHtml(html: string, baseUrl: string, officialDomain: string | null): WebImageCandidate[] {
  const candidates: WebImageCandidate[] = [];
  const pageDomain = getDomain(baseUrl);

  const pushUrl = (rawUrl: string, title = '', width = 0, height = 0) => {
    const cleaned = decodeHtmlEntities(String(rawUrl || '').trim());
    if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:')) return;
    let abs: string;
    try {
      abs = new URL(cleaned, baseUrl).toString();
    } catch {
      return;
    }
    if (/logo|icon|favicon|sprite|avatar|badge|pixel|analytics|placeholder/i.test(abs)) return;
    candidates.push({
      imageUrl: abs,
      thumbnailUrl: abs,
      title: decodeHtmlEntities(title).slice(0, 120),
      sourcePageUrl: baseUrl,
      sourceDomain: pageDomain,
      width,
      height,
      isOfficial: isOfficialDomain(pageDomain, officialDomain),
    });
  };

  // 1. OpenGraph / Twitter meta images
  const metaRe = /<meta\s+[^>]*?(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]*?>/gi;
  for (const tag of html.match(metaRe) ?? []) {
    const contentMatch = /content=["']([^"']+)["']/i.exec(tag);
    if (contentMatch?.[1]) pushUrl(contentMatch[1], 'OpenGraph Image');
  }

  // 2. JSON-LD image fields
  const jsonLdRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let jm: RegExpExecArray | null;
  while ((jm = jsonLdRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(jm[1]) as unknown;
      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        const rec = node as Record<string, unknown>;
        const img = rec.image;
        if (typeof img === 'string') pushUrl(img, String(rec.name || 'Product Image'));
        else if (Array.isArray(img)) {
          for (const entry of img) {
            if (typeof entry === 'string') pushUrl(entry, String(rec.name || 'Product Image'));
            else if (entry && typeof entry === 'object' && typeof (entry as { url?: unknown }).url === 'string') {
              pushUrl(String((entry as { url: string }).url), String(rec.name || 'Product Image'));
            }
          }
        } else if (img && typeof img === 'object' && typeof (img as { url?: unknown }).url === 'string') {
          pushUrl(String((img as { url: string }).url), String(rec.name || 'Product Image'));
        }
        if (rec['@graph']) walk(rec['@graph']);
      };
      walk(parsed);
    } catch {
      // ignore invalid JSON-LD block
    }
  }

  // 3. <img> tags (src, data-src, data-original, srcset)
  const imgRe = /<img\s+[^>]*?>/gi;
  for (const tag of html.match(imgRe) ?? []) {
    const altMatch = /alt=["']([^"']*)["']/i.exec(tag);
    const wMatch = /\bwidth=["']?(\d{2,5})/i.exec(tag);
    const hMatch = /\bheight=["']?(\d{2,5})/i.exec(tag);
    const w = wMatch ? Number(wMatch[1]) : 0;
    const h = hMatch ? Number(hMatch[1]) : 0;

    const srcAttrs = ['data-zoom-image', 'data-large', 'data-original', 'data-src', 'src'];
    let picked = '';
    for (const attr of srcAttrs) {
      const m = new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i').exec(tag);
      if (m?.[1] && !m[1].startsWith('data:')) {
        picked = m[1];
        break;
      }
    }
    const srcsetMatch = /\bsrcset=["']([^"']+)["']/i.exec(tag);
    if (srcsetMatch?.[1]) {
      const best = srcsetMatch[1]
        .split(',')
        .map((part) => part.trim().split(/\s+/))
        .map(([url, desc]) => ({
          url: url || '',
          score: desc?.endsWith('w') ? Number(desc.slice(0, -1)) : desc?.endsWith('x') ? Number(desc.slice(0, -1)) * 500 : 1,
        }))
        .sort((a, b) => b.score - a.score)[0];
      if (best?.url && !best.url.startsWith('data:')) picked = best.url;
    }
    if (picked) pushUrl(picked, altMatch?.[1] || '', w, h);
  }

  return finalizeCandidates(candidates, officialDomain, 24);
}

export function parseBingImagesHtml(html: string, officialDomain: string | null): WebImageCandidate[] {
  const candidates: WebImageCandidate[] = [];
  const attrRe = /\bm=["']([^"']*murl[^"']*)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(html)) !== null) {
    try {
      const jsonStr = decodeHtmlEntities(match[1]);
      const item = JSON.parse(jsonStr) as {
        murl?: string;
        turl?: string;
        purl?: string;
        t?: string;
      };
      if (!item.murl) continue;
      const domain = getDomain(item.purl || item.murl);
      candidates.push({
        imageUrl: item.murl,
        thumbnailUrl: item.turl || item.murl,
        title: String(item.t || '').slice(0, 120),
        sourcePageUrl: item.purl || item.murl,
        sourceDomain: domain,
        width: 0,
        height: 0,
        isOfficial: isOfficialDomain(domain, officialDomain),
      });
    } catch {
      // ignore malformed Bing card
    }
  }
  return finalizeCandidates(candidates, officialDomain, 24);
}

async function searchWithGoogleCse(
  query: string,
  officialDomain: string | null,
): Promise<WebImageCandidate[] | null> {
  const apiKey = process.env.GOOGLE_CSE_API_KEY?.trim();
  const cx = process.env.GOOGLE_CSE_CX?.trim();
  if (!apiKey || !cx) return null;

  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', apiKey);
  url.searchParams.set('cx', cx);
  url.searchParams.set('q', query);
  url.searchParams.set('searchType', 'image');
  url.searchParams.set('num', '10');
  url.searchParams.set('imgType', 'photo');
  url.searchParams.set('safe', 'active');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(url.toString(), { signal: controller.signal });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      items?: Array<{
        link?: string;
        title?: string;
        image?: { contextLink?: string; thumbnailLink?: string; width?: number; height?: number };
      }>;
    };
    const raw: WebImageCandidate[] = (data.items || [])
      .filter((it) => Boolean(it.link))
      .map((it) => {
        const pageUrl = it.image?.contextLink || it.link || '';
        const domain = getDomain(pageUrl || it.link || '');
        return {
          imageUrl: it.link!,
          thumbnailUrl: it.image?.thumbnailLink || it.link!,
          title: String(it.title || '').slice(0, 120),
          sourcePageUrl: pageUrl,
          sourceDomain: domain,
          width: Number(it.image?.width || 0),
          height: Number(it.image?.height || 0),
          isOfficial: isOfficialDomain(domain, officialDomain),
        };
      });
    return finalizeCandidates(raw, officialDomain, 20);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Google CSE image search failed');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWithDuckDuckGo(
  query: string,
  officialDomain: string | null,
): Promise<WebImageCandidate[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const initUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`;
    const initResp = await fetch(initUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    if (!initResp.ok) return null;
    const html = await initResp.text();
    const vqdMatch = /vqd=([^&"'\\]+)/i.exec(html) || /vqd["']?\s*[:=]\s*["']([^"']+)["']/i.exec(html);
    if (!vqdMatch?.[1]) return null;

    const apiUrl = new URL('https://duckduckgo.com/i.js');
    apiUrl.searchParams.set('l', 'wt-wt');
    apiUrl.searchParams.set('o', 'json');
    apiUrl.searchParams.set('q', query);
    apiUrl.searchParams.set('vqd', vqdMatch[1]);
    apiUrl.searchParams.set('f', ',,,,,');
    apiUrl.searchParams.set('p', '1');

    const imgResp = await fetch(apiUrl.toString(), {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
        Referer: 'https://duckduckgo.com/',
      },
      signal: controller.signal,
    });
    if (!imgResp.ok) return null;
    const data = (await imgResp.json()) as {
      results?: Array<{
        image?: string;
        thumbnail?: string;
        title?: string;
        url?: string;
        width?: number;
        height?: number;
      }>;
    };
    const raw: WebImageCandidate[] = (data.results || [])
      .filter((r) => Boolean(r.image))
      .map((r) => {
        const domain = getDomain(r.url || r.image || '');
        return {
          imageUrl: r.image!,
          thumbnailUrl: r.thumbnail || r.image!,
          title: String(r.title || '').slice(0, 120),
          sourcePageUrl: r.url || r.image!,
          sourceDomain: domain,
          width: Number(r.width || 0),
          height: Number(r.height || 0),
          isOfficial: isOfficialDomain(domain, officialDomain),
        };
      });
    return finalizeCandidates(raw, officialDomain, 24);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'DuckDuckGo image search failed');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWithBing(
  query: string,
  officialDomain: string | null,
): Promise<WebImageCandidate[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=0&count=24&adlt=moderate`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const parsed = parseBingImagesHtml(html, officialDomain);
    return parsed.length > 0 ? parsed : null;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Bing image search failed');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchWebProductImages(input: {
  query: string;
  brand?: string;
  officialOnly?: boolean;
}): Promise<WebImageSearchResponse> {
  const query = String(input.query || '').trim().slice(0, 160);
  if (query.length < 2) {
    throw new UploadValidationError('Введіть пошуковий запит (мінімум 2 символи)', 400);
  }

  const meta = resolveOfficialBrandMeta(input.brand, query);
  const effectiveQuery =
    input.officialOnly && meta.domain ? `site:${meta.domain} ${query}` : query;

  const fallbackLinks: WebImageFallbackLink[] = [
    ...(meta.portalUrl ? [{ label: `Офіційний сайт ${meta.brand || ''}`.trim(), url: meta.portalUrl }] : []),
    {
      label: 'Google Images',
      url: `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(effectiveQuery)}`,
    },
    {
      label: 'DuckDuckGo Images',
      url: `https://duckduckgo.com/?iax=images&ia=images&q=${encodeURIComponent(effectiveQuery)}`,
    },
  ];

  const googleResults = await searchWithGoogleCse(effectiveQuery, meta.domain);
  if (googleResults && googleResults.length > 0) {
    return {
      query,
      effectiveQuery,
      provider: 'google_cse',
      officialDomain: meta.domain,
      officialPortalUrl: meta.portalUrl,
      results: googleResults,
      fallbackLinks,
    };
  }

  const ddgResults = await searchWithDuckDuckGo(effectiveQuery, meta.domain);
  if (ddgResults && ddgResults.length > 0) {
    return {
      query,
      effectiveQuery,
      provider: 'duckduckgo',
      officialDomain: meta.domain,
      officialPortalUrl: meta.portalUrl,
      results: ddgResults,
      fallbackLinks,
    };
  }

  const bingResults = await searchWithBing(effectiveQuery, meta.domain);
  if (bingResults && bingResults.length > 0) {
    return {
      query,
      effectiveQuery,
      provider: 'bing',
      officialDomain: meta.domain,
      officialPortalUrl: meta.portalUrl,
      results: bingResults,
      fallbackLinks,
    };
  }

  return {
    query,
    effectiveQuery,
    provider: 'none',
    officialDomain: meta.domain,
    officialPortalUrl: meta.portalUrl,
    results: [],
    fallbackLinks,
    warning:
      'Пошукові сервіси тимчасово недоступні або обмежили запити з сервера. Скористайтесь посиланнями нижче або вкладкою «За посиланням» — вставте URL сторінки товару чи самого фото.',
  };
}

export async function extractImagesFromPageUrl(
  rawPageUrl: string,
  brand?: string,
): Promise<{ pageUrl: string; results: WebImageCandidate[] }> {
  const meta = resolveOfficialBrandMeta(brand, rawPageUrl);
  const { response, finalUrl } = await safeFetchExternal(rawPageUrl, {
    accept: 'text/html,application/xhtml+xml,image/*;q=0.8',
  });
  if (!response.ok) {
    throw new UploadValidationError(`Сайт повернув помилку HTTP ${response.status}`, 502);
  }

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    const urlStr = finalUrl.toString();
    return {
      pageUrl: urlStr,
      results: finalizeCandidates(
        [
          {
            imageUrl: urlStr,
            thumbnailUrl: urlStr,
            title: urlStr.split('/').pop() || 'Image',
            sourcePageUrl: urlStr,
            sourceDomain: getDomain(urlStr),
            width: 0,
            height: 0,
            isOfficial: isOfficialDomain(getDomain(urlStr), meta.domain),
          },
        ],
        meta.domain,
        1,
      ),
    };
  }

  const bytes = await readResponseBytesWithLimit(response, MAX_HTML_BYTES);
  const html = bytes.toString('utf8');
  const results = extractImagesFromHtml(html, finalUrl.toString(), meta.domain);
  return { pageUrl: finalUrl.toString(), results };
}

export async function importExternalImageToStorage(
  rawImageUrl: string,
): Promise<{ url: string; width: number; height: number; bytes: number; format: 'jpg' | 'png' | 'webp'; storage: 's3' | 'disk' }> {
  const { response, finalUrl } = await safeFetchExternal(rawImageUrl, {
    accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
    referer: `${finalUrlOriginFallback(rawImageUrl)}/`,
  });
  if (!response.ok) {
    throw new UploadValidationError(`Не вдалося завантажити фото (HTTP ${response.status})`, 502);
  }

  const buffer = await readResponseBytesWithLimit(response, MAX_UPLOAD_BYTES);
  const format = detectImageFormat(buffer);
  if (!format) {
    throw new UploadValidationError(
      'За посиланням не знайдено коректне фото JPG, PNG або WebP (можливо, сайт повернув HTML-сторінку або захист від скачування)',
      400,
    );
  }

  const dims = parseDimensionsFromBuf(buffer);
  const uploaded = await uploadImageBuffer(buffer, { format });
  logger.info(
    { domain: getDomain(finalUrl.toString()), bytes: buffer.length, format: format.ext, storage: uploaded.storage },
    'Imported external product image to storage',
  );
  return {
    url: uploaded.url,
    width: dims.width,
    height: dims.height,
    bytes: buffer.length,
    format: format.ext,
    storage: uploaded.storage,
  };
}

function finalUrlOriginFallback(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return '';
  }
}
