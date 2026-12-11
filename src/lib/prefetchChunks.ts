export type PrefetchableView =
  | 'home'
  | 'shop'
  | 'services'
  | 'projects'
  | 'contacts'
  | 'credit-terms'
  | 'payment-delivery'
  | 'offer'
  | 'privacy'
  | 'terms'
  | 'login'
  | 'account'
  | 'crm';

export type PrefetchableModal =
  | 'product'
  | 'quickView'
  | 'payback'
  | 'case'
  | 'lead'
  | 'cart'
  | 'compare'
  | 'compareDetails';

const prefetchedKeys = new Set<string>();

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function shouldPrefetchChunks(nav?: { connection?: NetworkInformationLike } | null): boolean {
  if (typeof window === 'undefined') return false;
  const resolvedNav =
    nav === undefined
      ? (typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: NetworkInformationLike }) : null)
      : nav;
  const conn = resolvedNav?.connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return false;
  return true;
}

function runOnce(key: string, loader: () => Promise<unknown>): void {
  if (!shouldPrefetchChunks() || prefetchedKeys.has(key)) return;
  prefetchedKeys.add(key);
  void loader().catch(() => {
    prefetchedKeys.delete(key);
  });
}

export function resetPrefetchedChunksForTests(): void {
  prefetchedKeys.clear();
}

export function prefetchRouteChunk(view: PrefetchableView): void {
  switch (view) {
    case 'home':
      runOnce('view:home', () => import('../components/HomeView.tsx'));
      break;
    case 'shop':
      runOnce('view:shop', () => import('../components/ShopView.tsx'));
      break;
    case 'services':
      runOnce('view:services', () => import('../components/ServicesView.tsx'));
      break;
    case 'projects':
      runOnce('view:projects', () => import('../components/ProjectsView.tsx'));
      break;
    case 'contacts':
      runOnce('view:contacts', () => import('../components/ContactsView.tsx'));
      break;
    case 'credit-terms':
      runOnce('view:credit-terms', () => import('../components/CreditTermsView.tsx'));
      break;
    case 'payment-delivery':
    case 'offer':
    case 'privacy':
    case 'terms':
      runOnce('view:info', () => import('../components/InfoPage.tsx'));
      break;
    case 'login':
      runOnce('view:login', () => import('../components/AuthPortalView.tsx'));
      break;
    case 'account':
      runOnce('view:account', () => import('../components/ClientCabinetView.tsx'));
      break;
    case 'crm':
      runOnce('view:crm', () => import('../components/CrmView.tsx'));
      break;
  }
}

export function prefetchModalChunk(modal: PrefetchableModal): void {
  switch (modal) {
    case 'product':
      runOnce('modal:product', () => import('../components/ProductModal.tsx'));
      break;
    case 'quickView':
      runOnce('modal:quickView', () => import('../components/QuickViewModal.tsx'));
      break;
    case 'payback':
      runOnce('modal:payback', () => import('../components/ProductPaybackModal.tsx'));
      break;
    case 'case':
      runOnce('modal:case', () => import('../components/CaseModal.tsx'));
      break;
    case 'lead':
      runOnce('modal:lead', () => import('../components/LeadModal.tsx'));
      break;
    case 'cart':
      runOnce('modal:cart', () => import('../components/CartDrawer.tsx'));
      break;
    case 'compare':
      runOnce('modal:compare', () => import('../components/CompareModal.tsx'));
      break;
    case 'compareDetails':
      runOnce('modal:compareDetails', () => import('../components/CompareDetailsModal.tsx'));
      break;
  }
}
