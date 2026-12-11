import fs from 'node:fs';
import path from 'node:path';

export interface CompressedAssetEntry {
  brPath?: string;
  gzPath?: string;
}

/**
 * Walks a static asset root directory once at server startup and indexes every
 * pre-compressed `.br` and `.gz` file into an O(1) lookup map keyed by URL path
 * (e.g. `/assets/index-abc.js`). Zero filesystem calls occur on hot requests.
 */
export function buildCompressedAssetIndex(rootDir: string): Map<string, CompressedAssetEntry> {
  const index = new Map<string, CompressedAssetEntry>();
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot)) return index;

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'aistudio') continue;
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;

      if (entry.name.endsWith('.br')) {
        const origAbs = fullPath.slice(0, -'.br'.length);
        const relUrl = `/${path.relative(resolvedRoot, origAbs).replace(/\\/g, '/')}`;
        const existing = index.get(relUrl) ?? {};
        existing.brPath = fullPath;
        index.set(relUrl, existing);
      } else if (entry.name.endsWith('.gz')) {
        const origAbs = fullPath.slice(0, -'.gz'.length);
        const relUrl = `/${path.relative(resolvedRoot, origAbs).replace(/\\/g, '/')}`;
        const existing = index.get(relUrl) ?? {};
        existing.gzPath = fullPath;
        index.set(relUrl, existing);
      }
    }
  };

  walk(resolvedRoot);
  return index;
}

export function resolvePrecompressedStaticHit(
  index: Map<string, CompressedAssetEntry>,
  rawPath: string,
  acceptEncodingHeader: string,
): { filePath: string; encoding: 'br' | 'gzip'; urlPath: string } | null {
  if (!rawPath || rawPath.endsWith('/') || index.size === 0) return null;

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  const normalized = `/${decodedPath.replace(/^\/+/, '')}`;
  if (normalized === '/' || normalized.split('/').some((seg) => seg === '..' || seg.startsWith('.'))) {
    return null;
  }

  const hit = index.get(normalized);
  if (!hit) return null;

  if (hit.brPath && /\bbr\b/i.test(acceptEncodingHeader)) {
    return { filePath: hit.brPath, encoding: 'br', urlPath: normalized };
  }
  if (hit.gzPath && /\bgzip\b/i.test(acceptEncodingHeader)) {
    return { filePath: hit.gzPath, encoding: 'gzip', urlPath: normalized };
  }
  return null;
}
