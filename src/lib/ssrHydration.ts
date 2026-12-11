import type { Product, ProjectCase, SocialLinksConfig } from '../types.ts';

export const SSR_INITIAL_STATE_SCRIPT_ID = 'ec-initial-state';

export interface SsrInitialState {
  products: Product[];
  projects: ProjectCase[];
  usdUahRate: number | null;
  socialLinks?: SocialLinksConfig;
}

export function readSsrInitialState(doc: Pick<Document, 'getElementById'> | null | undefined = typeof document !== 'undefined' ? document : null): SsrInitialState | null {
  if (!doc) return null;
  try {
    const el = doc.getElementById(SSR_INITIAL_STATE_SCRIPT_ID);
    const raw = el?.textContent?.trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SsrInitialState>;
    if (!parsed || typeof parsed !== 'object') return null;

    const products = Array.isArray(parsed.products)
      ? parsed.products.filter((item): item is Product => Boolean(item && typeof item === 'object' && typeof (item as Product).id === 'string'))
      : [];
    const projects = Array.isArray(parsed.projects)
      ? parsed.projects.filter((item): item is ProjectCase => Boolean(item && typeof item === 'object' && typeof (item as ProjectCase).id === 'string'))
      : [];
    const usdUahRate =
      typeof parsed.usdUahRate === 'number' && Number.isFinite(parsed.usdUahRate) && parsed.usdUahRate > 0
        ? parsed.usdUahRate
        : null;
    const socialLinks =
      parsed.socialLinks && typeof parsed.socialLinks === 'object'
        ? parsed.socialLinks
        : undefined;

    if (products.length === 0 && projects.length === 0 && usdUahRate === null && !socialLinks) {
      return null;
    }

    return {
      products,
      projects,
      usdUahRate,
      ...(socialLinks ? { socialLinks } : {}),
    };
  } catch {
    return null;
  }
}
