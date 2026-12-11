import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const STATIC_WEBP_ASSET_RE =
  /^(\/assets\/(?:energocomfort|brands|products)\/[^?#]+?\.(?:png|jpe?g))([?#].*)?$/i;

export function preferWebpAssetUrl(url: string): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';
  const match = STATIC_WEBP_ASSET_RE.exec(trimmed);
  if (!match) return trimmed;
  return `${match[1]}.webp${match[2] ?? ''}`;
}
