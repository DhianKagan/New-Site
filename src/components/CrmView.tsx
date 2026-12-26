import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Refine,
  useCreate,
  useDelete,
  useGetIdentity,
  useGo,
  useInvalidate,
  useList,
  useMenu,
  useNotification,
  useUpdate,
  type HttpError,
  type TreeMenuItem,
} from '@refinedev/core';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BriefcaseBusiness,
  Calculator,
  ChartNoAxesCombined,
  CheckSquare,
  ChevronRight,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  LayoutDashboard,
  Link2,
  LogOut,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { getRuntimeFirebaseConfig } from '../lib/firebaseAuth.ts';
import { VideoBackground } from './VideoBackground.tsx';
import type {
  AnalyticsConfig,
  AnalyticsEventRecord,
  ClientErrorRecord,
  Contact,
  CrmCustomer,
  CrmExchangeRateResponse,
  CrmSessionUser,
  CrmTask,
  Deal,
  DealPatchPayload,
  DealStage,
  DealType,
  FirebaseRuntimeWebConfig,
  Product,
  ProductCategory,
  ProjectCase,
  RecentChangeRecord,
  SocialLinksConfig,
  StaffUser,
  StorageDiagnostics,
} from '../types.ts';
import { SmartImage } from './SmartImage.tsx';
import { SocialChannelIcon, SocialIcons } from './SocialIcons.tsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog.tsx';
import {
  CatalogDataTable,
  type BulkProductPatchPayload,
  type CatalogStockFilter,
  type CatalogVisibilityFilter,
} from './crm/CatalogDataTable.tsx';
import { CatalogAuditModal, type CatalogAuditTab } from './crm/CatalogAuditModal.tsx';
import { auditCatalogProducts } from '../lib/catalogAudit.ts';
import { DealsDataTable } from './crm/DealsDataTable.tsx';
import { CreateDealModal } from './crm/CreateDealModal.tsx';
import { DealOrderDetailsModal } from './crm/DealOrderDetailsModal.tsx';
import { ExchangeRateTab } from './crm/ExchangeRateTab.tsx';
import { ClientsUnifiedTab } from './crm/ClientsUnifiedTab.tsx';
import { TasksTab } from './crm/TasksTab.tsx';
import { StaffTab } from './crm/StaffTab.tsx';
import { DataManagementTab } from './crm/DataManagementTab.tsx';
import { ManagerCalculatorTab, type ManagerCalculatorDealDraft } from './crm/ManagerCalculatorTab.tsx';
import { ProductImageFinderModal } from './crm/ProductImageFinderModal.tsx';
import { BackgroundRemoverModal } from './crm/BackgroundRemoverModal.tsx';
import { PerformanceDiagnosticsPanel } from './crm/PerformanceDiagnosticsPanel.tsx';
import { PerformanceProfiler } from './PerformanceProfiler.tsx';
import { tr, type Locale } from '../lib/i18n.ts';
import {
  SOCIAL_CHANNELS,
  isValidSocialUrl,
  normalizeSocialLinksConfig,
  safeSocialHref,
} from '../lib/socialLinks.ts';
import {
  CRM_RESOURCES,
  canRoleAccessResource,
  createEnergoAccessControlProvider,
  createEnergoAuthProvider,
  createEnergoCrmRouterProvider,
  createEnergoRefineDataProvider,
  parseCrmTabFromLocation,
  type CrmMenuGroupId,
  type CrmResourceMeta,
  type CrmTabId,
} from '../crm/refineProviders.ts';
import {
  CrmToastViewport,
  useCrmToastNotificationProvider,
} from '../crm/CrmToastProvider.tsx';

interface CrmViewProps {
  adminToken: string;
  deals: Deal[];
  products: Product[];
  projectsList: ProjectCase[];
  telegramConfigured: boolean;
  socialLinks: SocialLinksConfig;
  usdUahRate?: number | null;
  onRefreshDeals: () => Promise<void>;
  onRefreshCatalog: () => Promise<void>;
  onRefreshProjects: () => Promise<void>;
  onSocialLinksUpdated: (links: SocialLinksConfig) => void;
  onAnalyticsUpdated: (cfg: AnalyticsConfig) => void;
  onExchangeRateUpdated?: (rate: number) => void;
  locale?: Locale;
  onChangeLocale?: (locale: Locale) => void;
  onLogout: () => void;
  onBackToStore: () => void;
}

const STAGES: Array<{ id: DealStage; label: string; colorClass: string; topBorderClass: string }> = [
  { id: 'new', label: 'Нова заявка', colorClass: 'text-[#1769aa]', topBorderClass: 'border-t-[#1769aa]' },
  { id: 'audit', label: 'Аудит / Розрахунок', colorClass: 'text-amber-700', topBorderClass: 'border-t-amber-500' },
  { id: 'proposal', label: 'КП відправлено', colorClass: 'text-indigo-700', topBorderClass: 'border-t-indigo-500' },
  { id: 'fulfillment', label: 'Монтаж / Відвантаження', colorClass: 'text-[#169374]', topBorderClass: 'border-t-[#169374]' },
  { id: 'done', label: 'Виконано', colorClass: 'text-emerald-700', topBorderClass: 'border-t-emerald-600' },
];

const ARCHIVED_STAGE: { id: DealStage; label: string; colorClass: string; topBorderClass: string } = {
  id: 'archived',
  label: 'Архів / Скасовано',
  colorClass: 'text-slate-600',
  topBorderClass: 'border-t-slate-400',
};

const DEFAULT_ASSIGNEES = [
  'Олександр (інженер)',
  'Дмитро (менеджер)',
  'Ірина (координатор)',
  'Монтажна бригада №1',
];

const TAB_ICONS: Record<CrmTabId, typeof LayoutDashboard> = {
  pipeline: LayoutDashboard,
  table: Table2,
  calculator: Calculator,
  clients: Users,
  tasks: CheckSquare,
  catalog: Package,
  projects: BriefcaseBusiness,
  rates: Banknote,
  social: Share2,
  staff: UserCog,
  analytics: ChartNoAxesCombined,
  deploy: Database,
};

const MENU_GROUP_ORDER: Array<{ id: CrmMenuGroupId; labelUk: string; labelRu: string; adminOnly: boolean }> = [
  { id: 'sales', labelUk: 'Продажі та клієнти', labelRu: 'Продажи и клиенты', adminOnly: false },
  { id: 'storefront', labelUk: 'Вітрина і контент', labelRu: 'Витрина и контент', adminOnly: false },
  { id: 'system', labelUk: 'Система', labelRu: 'Система', adminOnly: true },
];

const VALID_CATALOG_CATS = new Set<ProductCategory>(['kits', 'inverters', 'batteries', 'panels', 'parts']);

function parseCatalogFiltersFromLocation(): {
  q: string;
  cat: 'all' | ProductCategory;
  stock: CatalogStockFilter;
  visibility: CatalogVisibilityFilter;
} {
  if (typeof window === 'undefined') {
    return { q: '', cat: 'all', stock: 'all', visibility: 'all' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawCat = params.get('cat') as ProductCategory | null;
  const rawStock = params.get('stock');
  const rawVis = params.get('visibility');
  return {
    q: params.get('q') || '',
    cat: rawCat && VALID_CATALOG_CATS.has(rawCat) ? rawCat : 'all',
    stock: rawStock === 'in_stock' || rawStock === 'on_order' ? rawStock : 'all',
    visibility: rawVis === 'visible' || rawVis === 'hidden' ? rawVis : 'all',
  };
}

export function CrmView(props: CrmViewProps) {
  const [crmTab, setCrmTab] = useState<CrmTabId>(() => parseCrmTabFromLocation());
  const activeTabRef = useRef<CrmTabId>(crmTab);
  activeTabRef.current = crmTab;

  const adminTokenRef = useRef(props.adminToken);
  adminTokenRef.current = props.adminToken;

  const onLogoutRef = useRef(props.onLogout);
  onLogoutRef.current = props.onLogout;

  const roleRef = useRef<CrmSessionUser['role'] | null>(null);
  const { notificationProvider, toasts, dismiss } = useCrmToastNotificationProvider();

  useEffect(() => {
    const onPopState = () => {
      setCrmTab(parseCrmTabFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const dataProvider = useMemo(
    () =>
      createEnergoRefineDataProvider(
        () => adminTokenRef.current,
        () => onLogoutRef.current(),
      ),
    [],
  );

  const authProvider = useMemo(
    () =>
      createEnergoAuthProvider({
        getToken: () => adminTokenRef.current,
        onLogout: () => onLogoutRef.current(),
        onIdentityLoaded: (user) => {
          roleRef.current = user.role;
        },
      }),
    [],
  );

  const accessControlProvider = useMemo(
    () => createEnergoAccessControlProvider(() => roleRef.current),
    [],
  );

  const routerProvider = useMemo(
    () => createEnergoCrmRouterProvider(activeTabRef, setCrmTab),
    [],
  );

  return (
    <Refine
      dataProvider={dataProvider}
      authProvider={authProvider}
      accessControlProvider={accessControlProvider}
      notificationProvider={notificationProvider}
      routerProvider={routerProvider}
      resources={CRM_RESOURCES}
      options={{
        syncWithLocation: true,
        disableTelemetry: true,
        warnWhenUnsavedChanges: false,
      }}
    >
      <CrmWorkspace
        {...props}
        crmTab={crmTab}
        setCrmTab={setCrmTab}
        onIdentityRoleSync={(role) => {
          roleRef.current = role ?? null;
        }}
      />
      <CrmToastViewport toasts={toasts} onDismiss={dismiss} />
    </Refine>
  );
}

interface CrmWorkspaceProps extends CrmViewProps {
  crmTab: CrmTabId;
  setCrmTab: (tab: CrmTabId) => void;
  onIdentityRoleSync: (role: CrmSessionUser['role'] | null | undefined) => void;
}

function CrmWorkspace({
  adminToken,
  deals: parentDeals,
  products: parentProducts,
  projectsList: parentProjectsList,
  telegramConfigured,
  socialLinks,
  usdUahRate,
  onRefreshDeals,
  onRefreshCatalog,
  onRefreshProjects,
  onSocialLinksUpdated,
  onAnalyticsUpdated,
  onExchangeRateUpdated,
  locale = 'uk',
  onChangeLocale,
  onLogout,
  onBackToStore,
  crmTab,
  setCrmTab,
  onIdentityRoleSync,
}: CrmWorkspaceProps) {
  const go = useGo();
  const invalidate = useInvalidate();
  const queryClient = useQueryClient();
  const { open: notify } = useNotification();
  const { menuItems } = useMenu();

  const { data: identityUser, refetch: refetchIdentity } = useGetIdentity<CrmSessionUser | null>();
  const currentUser = identityUser ?? null;

  useEffect(() => {
    onIdentityRoleSync(currentUser?.role ?? null);
  }, [currentUser?.role, onIdentityRoleSync]);

  // Refine resource lists backed by @refinedev/simple-rest + Express API
  const dealsQuery = useList<Deal>({
    resource: 'deals',
    pagination: { mode: 'off' },
    queryOptions: {
      placeholderData: { data: parentDeals, total: parentDeals.length },
    },
  });
  const customersQuery = useList<CrmCustomer>({
    resource: 'customers',
    pagination: { mode: 'off' },
  });
  const contactsQuery = useList<Contact>({
    resource: 'contacts',
    pagination: { mode: 'off' },
  });
  const tasksQuery = useList<CrmTask>({
    resource: 'tasks',
    pagination: { mode: 'off' },
  });
  const staffQuery = useList<StaffUser>({
    resource: 'staff',
    pagination: { mode: 'off' },
  });
  const productsQuery = useList<Product>({
    resource: 'products',
    pagination: { mode: 'off' },
    queryOptions: {
      placeholderData: { data: parentProducts, total: parentProducts.length },
    },
  });
  const projectsQuery = useList<ProjectCase>({
    resource: 'projects',
    pagination: { mode: 'off' },
    queryOptions: {
      placeholderData: { data: parentProjectsList, total: parentProjectsList.length },
    },
  });

  const deals =
    dealsQuery.query.isFetched && !dealsQuery.query.isError
      ? dealsQuery.result.data
      : parentDeals;
  const customers = customersQuery.result.data;
  const contacts = contactsQuery.result.data;
  const tasks = tasksQuery.result.data;
  const staffUsers = staffQuery.result.data;
  const products =
    productsQuery.query.isFetched && !productsQuery.query.isError
      ? productsQuery.result.data
      : parentProducts;
  const projectsList =
    projectsQuery.query.isFetched && !projectsQuery.query.isError
      ? projectsQuery.result.data
      : parentProjectsList;

  // Refine CRUD mutations
  const { mutateAsync: updateDealAsync, mutation: updateDealMutation } = useUpdate<
    Deal,
    HttpError,
    DealPatchPayload
  >();
  const { mutateAsync: deleteDealAsync } = useDelete<Deal>();
  const { mutateAsync: createProductAsync, mutation: createProductMutation } = useCreate<Product>();
  const { mutateAsync: updateProductAsync, mutation: updateProductMutation } = useUpdate<Product>();
  const { mutateAsync: deleteProductAsync, mutation: deleteProductMutation } = useDelete<Product>();
  const { mutateAsync: createProjectAsync, mutation: createProjectMutation } = useCreate<ProjectCase>();
  const { mutateAsync: updateProjectAsync, mutation: updateProjectMutation } = useUpdate<ProjectCase>();
  const { mutateAsync: deleteProjectAsync } = useDelete<ProjectCase>();

  const savingDeal = updateDealMutation.isPending;
  const savingProduct =
    createProductMutation.isPending ||
    updateProductMutation.isPending ||
    deleteProductMutation.isPending;
  const savingProject = createProjectMutation.isPending || updateProjectMutation.isPending;

  const [exchangeRateData, setExchangeRateData] = useState<CrmExchangeRateResponse | null>(null);
  const [loadingExchangeRate, setLoadingExchangeRate] = useState(false);
  const [dealQuery, setDealQuery] = useState('');
  const [dealTypeFilter, setDealTypeFilter] = useState<'all' | 'order' | 'lead'>('all');
  const [dealAssigneeFilter, setDealAssigneeFilter] = useState<string>('all');
  const [showArchivedInKanban, setShowArchivedInKanban] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);
  const [refreshingCrm, setRefreshingCrm] = useState(false);
  const [draggedDealId, setDraggedDealId] = useState<number | null>(null);
  const [dropTargetStage, setDropTargetStage] = useState<DealStage | null>(null);
  const [dealActionMsg, setDealActionMsg] = useState('');
  const [createDealOpen, setCreateDealOpen] = useState(false);
  const [createDealType, setCreateDealType] = useState<DealType>('lead');
  const [createDealStage, setCreateDealStage] = useState<DealStage>('new');
  const [createDealClientPrefill, setCreateDealClientPrefill] = useState<{
    customerName: string;
    phone: string;
    city: string;
    customerEmail: string;
  } | null>(null);
  const [createDealDraft, setCreateDealDraft] = useState<ManagerCalculatorDealDraft | null>(null);

  function navigateToTab(tab: CrmTabId) {
    setCrmTab(tab);
    go({ to: `/crm?tab=${tab}`, type: 'push' });
  }

  function openCreateDealModal(type: DealType, stage: DealStage = 'new') {
    setCreateDealClientPrefill(null);
    setCreateDealDraft(null);
    setCreateDealType(type);
    setCreateDealStage(stage);
    setCreateDealOpen(true);
  }

  // Catalog Manager state (synced with URL query params + TanStack Query -> /api/crm/products)
  const [catQuery, setCatQuery] = useState<string>(() => parseCatalogFiltersFromLocation().q);
  const [debouncedCatQuery, setDebouncedCatQuery] = useState<string>(() => parseCatalogFiltersFromLocation().q);
  const [catFilter, setCatFilter] = useState<'all' | ProductCategory>(() => parseCatalogFiltersFromLocation().cat);
  const [catStockFilter, setCatStockFilter] = useState<CatalogStockFilter>(() => parseCatalogFiltersFromLocation().stock);
  const [catVisibilityFilter, setCatVisibilityFilter] = useState<CatalogVisibilityFilter>(
    () => parseCatalogFiltersFromLocation().visibility,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedCatQuery(catQuery);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [catQuery]);

  useEffect(() => {
    const syncFromPopState = () => {
      const next = parseCatalogFiltersFromLocation();
      setCatQuery(next.q);
      setDebouncedCatQuery(next.q);
      setCatFilter(next.cat);
      setCatStockFilter(next.stock);
      setCatVisibilityFilter(next.visibility);
    };
    window.addEventListener('popstate', syncFromPopState);
    return () => window.removeEventListener('popstate', syncFromPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || crmTab !== 'catalog') return;
    const params = new URLSearchParams(window.location.search);
    params.set('tab', 'catalog');
    const trimmed = debouncedCatQuery.trim();
    if (trimmed) params.set('q', trimmed);
    else params.delete('q');
    if (catFilter !== 'all') params.set('cat', catFilter);
    else params.delete('cat');
    if (catStockFilter !== 'all') params.set('stock', catStockFilter);
    else params.delete('stock');
    if (catVisibilityFilter !== 'all') params.set('visibility', catVisibilityFilter);
    else params.delete('visibility');
    const nextSearch = `?${params.toString()}`;
    if (window.location.search !== nextSearch) {
      window.history.replaceState({}, '', `/crm${nextSearch}`);
    }
  }, [crmTab, debouncedCatQuery, catFilter, catStockFilter, catVisibilityFilter]);

  const catalogServerQuery = useQuery<{
    items: Product[];
    meta?: { totalCount?: number; visibleCount?: number; hiddenCount?: number };
  }>({
    queryKey: [
      'crm',
      'catalog',
      {
        q: debouncedCatQuery.trim(),
        cat: catFilter,
        stock: catStockFilter,
        visibility: catVisibilityFilter,
      },
    ],
    enabled: crmTab === 'catalog',
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      const trimmed = debouncedCatQuery.trim();
      if (trimmed) params.set('q', trimmed);
      if (catFilter !== 'all') params.set('cat', catFilter);
      if (catStockFilter !== 'all') params.set('stock', catStockFilter);
      if (catVisibilityFilter !== 'all') params.set('visibility', catVisibilityFilter);
      const qs = params.toString();
      const resp = await authFetch(`/api/crm/products${qs ? `?${qs}` : ''}`, { signal });
      if (!resp.ok) {
        throw new Error('Failed to load catalog');
      }
      return (await resp.json()) as {
        items: Product[];
        meta?: { totalCount?: number; visibleCount?: number; hiddenCount?: number };
      };
    },
  });
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickOldPrice, setQuickOldPrice] = useState('');
  const [quickInStock, setQuickInStock] = useState(true);
  const [quickIsVisible, setQuickIsVisible] = useState(true);
  const [savingQuickId, setSavingQuickId] = useState<string | null>(null);
  const [bulkUpdatingProducts, setBulkUpdatingProducts] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodTitle, setProdTitle] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodBrand, setProdBrand] = useState('Deye');
  const [prodCat, setProdCat] = useState<ProductCategory>('inverters');
  const [prodIsKit, setProdIsKit] = useState(false);
  const [prodPrice, setProdPrice] = useState('');
  const [prodOldPrice, setProdOldPrice] = useState('');
  const [prodInStock, setProdInStock] = useState(true);
  const [prodStatusLabel, setProdStatusLabel] = useState('В наявності');
  const [prodIsVisible, setProdIsVisible] = useState(true);
  const [prodImg, setProdImg] = useState('');
  const [prodDescription, setProdDescription] = useState('');
  const [prodDescriptionRu, setProdDescriptionRu] = useState('');
  const [prodSpecs, setProdSpecs] = useState<Array<[string, string]>>([]);
  const [uploadingProdPhoto, setUploadingProdPhoto] = useState(false);
  const [imageFinderOpen, setImageFinderOpen] = useState(false);
  const [bgRemoverOpen, setBgRemoverOpen] = useState(false);
  const [confirmDeleteProd, setConfirmDeleteProd] = useState(false);
  const [prodModalErr, setProdModalErr] = useState('');
  const [catalogMsg, setCatalogMsg] = useState('');
  const [postImportMediaWarning, setPostImportMediaWarning] = useState('');
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditInitialTab, setAuditInitialTab] = useState<CatalogAuditTab>('all');
  const [applyingAuditSkus, setApplyingAuditSkus] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [applyingExcelImport, setApplyingExcelImport] = useState(false);
  const [excelImportFile, setExcelImportFile] = useState<File | null>(null);
  const [excelImportPreview, setExcelImportPreview] = useState<{
    totalRows: number;
    matchedCount: number;
    wouldUpdateCount: number;
    wouldCreateCount: number;
    unchangedCount: number;
    notFoundSkus: string[];
    notFoundCount: number;
    errors: Array<{ rowNumber: number; sku: string; message: string }>;
    errorCount: number;
    missingMediaWarning: string;
    changes: Array<{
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
        description?: string;
        descriptionRu?: string;
      };
      after: {
        price: number;
        oldPrice: number;
        inStock: boolean;
        statusLabel: string;
        isVisible: boolean;
        description?: string;
        descriptionRu?: string;
      };
      changedFields: Array<'price' | 'oldPrice' | 'status' | 'visibility' | 'description' | 'descriptionRu'>;
    }>;
    creates: Array<{
      rowNumber: number;
      sku: string;
      originalSku: string;
      skuAutoRenamed: boolean;
      title: string;
      categoryLabel: string;
      brand: string;
      price: number;
      oldPrice: number;
      statusLabel: string;
      isVisible: boolean;
      hasDescriptionUk?: boolean;
      hasDescriptionRu?: boolean;
    }>;
  } | null>(null);
  const [excelImportErr, setExcelImportErr] = useState('');
  const catalogAuditReport = useMemo(() => auditCatalogProducts(products), [products]);

  // Analytics & Pixel state
  const [metaPixelId, setMetaPixelId] = useState('');
  const [ga4MeasurementId, setGa4MeasurementId] = useState('');
  const [gtmContainerId, setGtmContainerId] = useState('');
  const [analyticsEnabled, setAnalyticsEnabled] = useState(true);
  const [recentEvents, setRecentEvents] = useState<AnalyticsEventRecord[]>([]);
  const [analyticsMsg, setAnalyticsMsg] = useState('');
  const [analyticsErr, setAnalyticsErr] = useState('');
  const [savingAnalytics, setSavingAnalytics] = useState(false);

  // Social Links state
  const [socialForm, setSocialForm] = useState<SocialLinksConfig>(socialLinks);
  const [savingSocial, setSavingSocial] = useState(false);
  const [socialMsg, setSocialMsg] = useState('');
  const [socialErr, setSocialErr] = useState('');
  const [copiedFeed, setCopiedFeed] = useState('');

  // Telegram, Backup & Diagnostics state
  const [tgResult, setTgResult] = useState<string>('');
  const [webhookUrlInput, setWebhookUrlInput] = useState(() =>
    typeof window !== 'undefined' ? `${window.location.origin}/api/telegram/webhook` : '',
  );
  const [webhookStatus, setWebhookStatus] = useState<{
    configured: boolean;
    url: string;
    pendingUpdateCount: number;
    lastErrorMessage: string;
  } | null>(null);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState('');
  const [webhookErr, setWebhookErr] = useState('');
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupErr, setBackupErr] = useState('');
  const [storageInfo, setStorageInfo] = useState<StorageDiagnostics | null>(null);
  const [recentChanges, setRecentChanges] = useState<RecentChangeRecord[]>([]);

  // Google Auth allowlist state
  const [adminEmailsInput, setAdminEmailsInput] = useState('');
  const [effectiveAdminEmails, setEffectiveAdminEmails] = useState<string[]>([]);
  const [savingEmails, setSavingEmails] = useState(false);
  const [emailsMsg, setEmailsMsg] = useState('');
  const [emailsErr, setEmailsErr] = useState('');

  // Firebase Auth runtime status
  const [activeFirebaseConfig, setActiveFirebaseConfig] = useState<FirebaseRuntimeWebConfig | null>(null);
  const [copiedCurrentHost, setCopiedCurrentHost] = useState(false);

  // Client Runtime Error Logs state
  const [clientErrors, setClientErrors] = useState<ClientErrorRecord[]>([]);
  const [clearingErrors, setClearingErrors] = useState(false);

  // Projects / Case Studies Editor state
  const [projQuery, setProjQuery] = useState('');
  const [projSegFilter, setProjSegFilter] = useState<'all' | 'b2b' | 'b2c'>('all');
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [projSeg, setProjSeg] = useState<'b2b' | 'b2c'>('b2c');
  const [projTag, setProjTag] = useState('B2C · Одеса');
  const [projTitle, setProjTitle] = useState('');
  const [projSpecs, setProjSpecs] = useState('');
  const [projImg, setProjImg] = useState('/assets/energocomfort/house_6kw.png');
  const [projTask, setProjTask] = useState('');
  const [projSolution, setProjSolution] = useState('');
  const [projResult, setProjResult] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [projectFormMsg, setProjectFormMsg] = useState('');
  const [projectFormErr, setProjectFormErr] = useState('');

  useEffect(() => {
    setSocialForm(socialLinks);
  }, [socialLinks]);

  const onLogoutRef = useRef(onLogout);
  onLogoutRef.current = onLogout;
  const onSocialLinksUpdatedRef = useRef(onSocialLinksUpdated);
  onSocialLinksUpdatedRef.current = onSocialLinksUpdated;

  const authFetch = useCallback(
    async (url: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      headers.set('Authorization', `Bearer ${adminToken}`);
      const resp = await fetch(url, { ...init, headers });
      if (resp.status === 401) {
        onLogoutRef.current();
      }
      return resp;
    },
    [adminToken],
  );

  const loadAnalytics = useCallback(async () => {
    const resp = await authFetch('/api/crm/analytics');
    if (resp.ok) {
      const data = (await resp.json()) as AnalyticsConfig & { recentEvents: AnalyticsEventRecord[] };
      setMetaPixelId(data.metaPixelId || '');
      setGa4MeasurementId(data.ga4MeasurementId || '');
      setGtmContainerId(data.gtmContainerId || '');
      setAnalyticsEnabled(data.analyticsEnabled);
      setRecentEvents(data.recentEvents || []);
    }
  }, [authFetch]);

  const loadAdminEmails = useCallback(async () => {
    const resp = await authFetch('/api/crm/auth/emails');
    if (resp.ok) {
      const data = (await resp.json()) as { envEmails: string[]; dbEmails: string[]; effective: string[] };
      setEffectiveAdminEmails(data.effective);
      setAdminEmailsInput((data.dbEmails.length > 0 ? data.dbEmails : data.effective).join(', '));
    }
  }, [authFetch]);

  const loadFirebaseDomains = useCallback(async () => {
    try {
      const cfg = await getRuntimeFirebaseConfig();
      setActiveFirebaseConfig(cfg);
    } catch {
      // non-blocking
    }
  }, []);

  const loadDiagnostics = useCallback(async () => {
    const adminSession = currentUser?.role === 'admin';
    const [statusResp, webhookResp, errorsResp] = await Promise.all([
      authFetch('/api/crm/status'),
      adminSession ? authFetch('/api/crm/telegram-webhook') : Promise.resolve(null),
      adminSession ? authFetch('/api/crm/errors') : Promise.resolve(null),
    ]);
    if (statusResp.ok) {
      const data = (await statusResp.json()) as {
        storage?: StorageDiagnostics;
        recentChanges?: RecentChangeRecord[];
      };
      if (data.storage) setStorageInfo(data.storage);
      if (Array.isArray(data.recentChanges)) setRecentChanges(data.recentChanges);
    }
    if (webhookResp?.ok) {
      const info = (await webhookResp.json()) as {
        configured: boolean;
        url: string;
        pendingUpdateCount: number;
        lastErrorMessage: string;
      };
      setWebhookStatus(info);
    }
    if (errorsResp?.ok) {
      const data = (await errorsResp.json()) as { errors?: ClientErrorRecord[] };
      if (Array.isArray(data.errors)) setClientErrors(data.errors);
    }
  }, [authFetch, currentUser?.role]);

  async function handleClearClientErrors() {
    setClearingErrors(true);
    try {
      const resp = await authFetch('/api/crm/errors', { method: 'DELETE' });
      if (resp.ok) {
        setClientErrors([]);
        notify?.({
          type: 'success',
          message: tr('Журнал клієнтських помилок очищено', 'Журнал клиентских ошибок очищен'),
        });
      }
    } finally {
      setClearingErrors(false);
    }
  }

  const refreshCustomers = useCallback(async () => {
    await invalidate({ resource: 'customers', invalidates: ['list'] });
  }, [invalidate]);

  const refreshContacts = useCallback(async () => {
    await invalidate({ resource: 'contacts', invalidates: ['list'] });
  }, [invalidate]);

  const refreshTasks = useCallback(async () => {
    await invalidate({ resource: 'tasks', invalidates: ['list'] });
  }, [invalidate]);

  const refreshStaff = useCallback(async () => {
    await invalidate({ resource: 'staff', invalidates: ['list'] });
  }, [invalidate]);

  const refreshCurrentUser = useCallback(async () => {
    await refetchIdentity();
  }, [refetchIdentity]);

  const syncDealsWithParent = useCallback(async () => {
    await Promise.all([
      invalidate({ resource: 'deals', invalidates: ['list'] }),
      onRefreshDeals(),
    ]);
  }, [invalidate, onRefreshDeals]);

  const syncCatalogWithParent = useCallback(async () => {
    await Promise.all([
      invalidate({ resource: 'products', invalidates: ['list'] }),
      queryClient.invalidateQueries({ queryKey: ['crm', 'catalog'] }),
      onRefreshCatalog(),
    ]);
  }, [invalidate, queryClient, onRefreshCatalog]);

  const syncProjectsWithParent = useCallback(async () => {
    await Promise.all([
      invalidate({ resource: 'projects', invalidates: ['list'] }),
      onRefreshProjects(),
    ]);
  }, [invalidate, onRefreshProjects]);

  const loadExchangeRate = useCallback(
    async (forceMarketRefresh = false) => {
      setLoadingExchangeRate(true);
      try {
        const resp = await authFetch(`/api/crm/exchange-rate${forceMarketRefresh ? '?refresh=1' : ''}`);
        if (resp.ok) {
          const data = (await resp.json()) as CrmExchangeRateResponse;
          setExchangeRateData(data);
        }
      } finally {
        setLoadingExchangeRate(false);
      }
    },
    [authFetch],
  );

  const loadSocialLinks = useCallback(async () => {
    const resp = await authFetch('/api/crm/social');
    if (resp.ok) {
      const data = (await resp.json()) as { socialLinks?: SocialLinksConfig };
      if (data.socialLinks) {
        onSocialLinksUpdatedRef.current(data.socialLinks);
        setSocialForm(data.socialLinks);
      }
    }
  }, [authFetch]);

  const isAdmin = currentUser?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    void loadAnalytics();
    void loadFirebaseDomains();
    void loadExchangeRate(false);
    void loadSocialLinks();
  }, [isAdmin, loadAnalytics, loadFirebaseDomains, loadExchangeRate, loadSocialLinks]);

  useEffect(() => {
    void loadDiagnostics();
    if (isAdmin) {
      void loadAdminEmails();
    }
  }, [isAdmin, loadDiagnostics, loadAdminEmails]);

  useEffect(() => {
    if (
      currentUser &&
      currentUser.role !== 'admin' &&
      (crmTab === 'deploy' ||
        crmTab === 'analytics' ||
        crmTab === 'rates' ||
        crmTab === 'social' ||
        crmTab === 'staff')
    ) {
      navigateToTab('pipeline');
    }
  }, [currentUser, crmTab]);

  async function refreshWorkspace() {
    setRefreshingCrm(true);
    setDealActionMsg('');
    try {
      await Promise.all([
        invalidate({ invalidates: ['list'] }),
        queryClient.invalidateQueries({ queryKey: ['crm', 'catalog'] }),
        onRefreshDeals(),
        onRefreshCatalog(),
        onRefreshProjects(),
        refreshCurrentUser(),
        ...(isAdmin ? [loadExchangeRate(false), loadSocialLinks()] : []),
      ]);
      if (isAdmin && crmTab === 'analytics') await loadAnalytics();
      if (crmTab === 'deploy' || crmTab === 'catalog') await loadDiagnostics();
      const okMsg = tr('Дані CRM синхронізовано', 'Данные CRM синхронизированы');
      setDealActionMsg(okMsg);
      notify?.({ type: 'success', message: okMsg });
    } catch {
      const errMsg = tr('Не вдалося оновити дані. Спробуйте ще раз.', 'Не удалось обновить данные. Попробуйте ещё раз.');
      setDealActionMsg(errMsg);
      notify?.({ type: 'error', message: errMsg });
    } finally {
      setRefreshingCrm(false);
    }
  }

  const assigneeOptions = useMemo(() => {
    const set = new Set<string>();
    const activeStaffLabels = staffUsers.filter((s) => s.active).map((s) => s.assigneeLabel.trim()).filter(Boolean);
    if (activeStaffLabels.length > 0) {
      activeStaffLabels.forEach((l) => set.add(l));
    } else if (staffUsers.length === 0) {
      DEFAULT_ASSIGNEES.forEach((l) => set.add(l));
    }
    deals.forEach((d) => {
      if (d.assignee?.trim()) set.add(d.assignee.trim());
    });
    tasks.forEach((t) => {
      if (t.assignee?.trim()) set.add(t.assignee.trim());
    });
    return Array.from(set);
  }, [staffUsers, deals, tasks]);

  const metrics = useMemo(() => {
    const active = deals.filter((d) => d.stage !== 'archived');
    const newCount = active.filter((d) => d.stage === 'new').length;
    const ordersCount = active.filter((d) => d.type === 'order').length;
    const pipelineUsd = active.reduce((s, d) => s + d.totalUsd, 0);
    const openTasksCount = tasks.filter((t) => t.status !== 'done').length;

    const seenPhones = new Set<string>();
    const seenEmails = new Set<string>();
    let unifiedClientsCount = 0;
    for (const c of customers) {
      unifiedClientsCount += 1;
      if (c.email) seenEmails.add(c.email.trim().toLowerCase());
      const p = c.phone.replace(/\D/g, '').slice(-9);
      if (p.length === 9) seenPhones.add(p);
    }
    for (const ct of contacts) {
      const em = ct.email.trim().toLowerCase();
      const ph = ct.phone.replace(/\D/g, '').slice(-9);
      if ((em && seenEmails.has(em)) || (ph.length === 9 && seenPhones.has(ph))) continue;
      unifiedClientsCount += 1;
    }

    return {
      total: active.length,
      newCount,
      ordersCount,
      pipelineUsd,
      openTasksCount,
      contactsCount: unifiedClientsCount,
    };
  }, [deals, tasks, contacts, customers]);

  const filteredDeals = useMemo(() => {
    const q = dealQuery.trim().toLowerCase();
    return deals.filter((d) => {
      if (d.stage === 'archived') return false;
      if (dealTypeFilter !== 'all' && d.type !== dealTypeFilter) return false;
      if (q) {
        const hit =
          d.dealNumber.toLowerCase().includes(q) ||
          d.customerName.toLowerCase().includes(q) ||
          d.phone.toLowerCase().includes(q) ||
          d.topic.toLowerCase().includes(q) ||
          d.city.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [deals, dealQuery, dealTypeFilter]);

  const kanbanDeals = useMemo(() => {
    const q = dealQuery.trim().toLowerCase();
    return deals.filter((d) => {
      if (!showArchivedInKanban && d.stage === 'archived') return false;
      if (dealTypeFilter !== 'all' && d.type !== dealTypeFilter) return false;
      if (dealAssigneeFilter !== 'all' && d.assignee !== dealAssigneeFilter) return false;
      if (q) {
        const hit =
          d.dealNumber.toLowerCase().includes(q) ||
          d.customerName.toLowerCase().includes(q) ||
          d.phone.toLowerCase().includes(q) ||
          d.topic.toLowerCase().includes(q) ||
          d.city.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [deals, dealQuery, dealTypeFilter, dealAssigneeFilter, showArchivedInKanban]);

  const archivedDealsCount = useMemo(
    () => deals.filter((d) => d.stage === 'archived').length,
    [deals],
  );

  const kanbanStages = useMemo(
    () => (showArchivedInKanban ? [...STAGES, ARCHIVED_STAGE] : STAGES),
    [showArchivedInKanban],
  );

  const catalogMatches = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.cat !== catFilter) return false;
      if (catStockFilter === 'in_stock' && !p.inStock) return false;
      if (catStockFilter === 'on_order' && p.inStock) return false;
      if (catVisibilityFilter === 'visible' && p.isVisible === false) return false;
      if (catVisibilityFilter === 'hidden' && p.isVisible !== false) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q)
      );
    });
  }, [products, catQuery, catFilter, catStockFilter, catVisibilityFilter]);

  const filteredProjects = useMemo(() => {
    const q = projQuery.trim().toLowerCase();
    return projectsList.filter((proj) => {
      if (projSegFilter !== 'all' && proj.seg !== projSegFilter) return false;
      if (!q) return true;
      return (
        proj.title.toLowerCase().includes(q) ||
        proj.tag.toLowerCase().includes(q) ||
        proj.specs.toLowerCase().includes(q) ||
        proj.task.toLowerCase().includes(q)
      );
    });
  }, [projectsList, projQuery, projSegFilter]);

  async function handlePatchDeal(dealId: number, patch: DealPatchPayload) {
    try {
      const res = await updateDealAsync({
        resource: 'deals',
        id: dealId,
        values: patch,
        successNotification: false,
        errorNotification: false,
      });
      const updatedDeal = res.data;
      const touchedContact =
        patch.customerName !== undefined ||
        patch.phone !== undefined ||
        patch.customerEmail !== undefined ||
        patch.city !== undefined ||
        patch.channel !== undefined;
      await Promise.all([
        syncDealsWithParent(),
        ...(touchedContact ? [refreshContacts(), refreshCustomers()] : []),
      ]);
      const keys = Object.keys(patch);
      const onlyStage = keys.length === 1 && keys[0] === 'stage';
      const msg = onlyStage
        ? tr('Етап угоди оновлено', 'Этап сделки обновлён')
        : tr('Зміни угоди збережено', 'Изменения сделки сохранены');
      setDealActionMsg(msg);
      notify?.({ type: 'success', message: msg });
      if (selectedDeal?.id === dealId && updatedDeal?.id) {
        setSelectedDeal(updatedDeal);
      }
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : tr('Не вдалося оновити угоду', 'Не удалось обновить сделку');
      setDealActionMsg(errMsg);
      notify?.({ type: 'error', message: errMsg });
    } finally {
      setDraggedDealId(null);
      setDropTargetStage(null);
    }
  }

  async function handleDeleteDeal(dealId: number) {
    try {
      await deleteDealAsync({
        resource: 'deals',
        id: dealId,
        successNotification: false,
        errorNotification: false,
      });
      if (selectedDeal?.id === dealId) setSelectedDeal(null);
      await syncDealsWithParent();
      const msg = tr('Угоду видалено', 'Сделка удалена');
      setDealActionMsg(msg);
      notify?.({ type: 'success', message: msg });
    } catch {
      notify?.({
        type: 'error',
        message: tr('Не вдалося видалити угоду', 'Не удалось удалить сделку'),
      });
    }
  }

  function exportCsv() {
    const headers = ['Номер', 'Тип', 'Етап', 'Клієнт', 'Телефон', 'Місто', 'Канал', 'Тема', 'Сума USD', 'Відповідальний', 'Створено'];
    const rows = filteredDeals.map((d) => [
      d.dealNumber,
      d.type === 'order' ? 'Кошик' : 'Лід',
      STAGES.find((s) => s.id === d.stage)?.label || d.stage,
      d.customerName,
      d.phone,
      d.city,
      d.channel,
      d.topic,
      String(d.totalUsd),
      d.assignee,
      d.createdAt,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `energocomfort-crm-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openCreateProductModal() {
    setEditingProdId(null);
    setProdTitle('');
    setProdSku('');
    setProdBrand('Deye');
    setProdCat('inverters');
    setProdIsKit(false);
    setProdPrice('');
    setProdOldPrice('');
    setProdInStock(true);
    setProdStatusLabel('В наявності');
    setProdIsVisible(true);
    setProdImg('');
    setProdDescription('');
    setProdDescriptionRu('');
    setProdSpecs([['', '']]);
    setConfirmDeleteProd(false);
    setProdModalErr('');
    setProductModalOpen(true);
  }

  function openEditProductModal(p: Product) {
    setEditingProdId(p.id);
    setProdTitle(p.title);
    setProdSku(p.sku);
    setProdBrand(p.brand);
    setProdCat(p.cat);
    setProdIsKit(p.isKit);
    setProdPrice(String(p.price));
    setProdOldPrice(p.oldPrice > 0 ? String(p.oldPrice) : '');
    setProdInStock(p.inStock);
    setProdStatusLabel(p.statusLabel || (p.inStock ? 'В наявності' : 'Очікується'));
    setProdIsVisible(p.isVisible !== false);
    setProdImg(p.img || '');
    setProdDescription(p.description || '');
    setProdDescriptionRu(p.descriptionRu || '');
    setProdSpecs(p.specs.length > 0 ? p.specs.map(([k, v]) => [k, v]) : [['', '']]);
    setConfirmDeleteProd(false);
    setProdModalErr('');
    setProductModalOpen(true);
  }

  async function handleUploadProductPhoto(file: File) {
    setProdModalErr('');
    if (file.size > 4 * 1024 * 1024) {
      setProdModalErr('Файл завеликий. Оберіть зображення до 4 МБ.');
      return;
    }
    setUploadingProdPhoto(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const resp = await authFetch('/api/crm/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setProdModalErr(data.error || 'Помилка завантаження фото');
      } else {
        setProdImg(data.url);
      }
    } catch {
      setProdModalErr('Не вдалося завантажити фото на сервер');
    } finally {
      setUploadingProdPhoto(false);
    }
  }

  async function handleSaveProductModal(e: FormEvent) {
    e.preventDefault();
    if (!prodTitle.trim()) {
      setProdModalErr('Вкажіть назву товару');
      return;
    }
    setProdModalErr('');
    setCatalogMsg('');
    try {
      const cleanedSpecs: Array<[string, string]> = prodSpecs
        .map(([k, v]): [string, string] => [k.trim(), v.trim()])
        .filter(([k]) => k.length > 0);

      const payload = {
        title: prodTitle.trim(),
        sku: prodSku.trim(),
        brand: prodBrand.trim() || 'Energo Comfort',
        cat: prodCat,
        isKit: prodIsKit,
        price: Math.max(0, Math.round(Number(prodPrice) || 0)),
        oldPrice: Math.max(0, Math.round(Number(prodOldPrice) || 0)),
        inStock: prodInStock,
        statusLabel: prodStatusLabel.trim() || (prodInStock ? 'В наявності' : 'Очікується'),
        isVisible: prodIsVisible,
        img: prodImg.trim(),
        specs: cleanedSpecs,
        description: prodDescription.trim(),
        descriptionRu: prodDescriptionRu.trim(),
      };

      if (editingProdId) {
        await updateProductAsync({
          resource: 'products',
          id: editingProdId,
          values: payload,
          successNotification: false,
          errorNotification: false,
        });
      } else {
        await createProductAsync({
          resource: 'products',
          values: payload,
          successNotification: false,
          errorNotification: false,
        });
      }

      await syncCatalogWithParent();
      await loadDiagnostics();
      setProductModalOpen(false);
      const msg = editingProdId
        ? `Картку «${prodTitle.trim()}» оновлено`
        : `Товар «${prodTitle.trim()}» додано`;
      setCatalogMsg(msg);
      notify?.({ type: 'success', message: msg });
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'Не вдалося зберегти товар';
      setProdModalErr(msg);
      notify?.({ type: 'error', message: msg });
    }
  }

  function startQuickEdit(p: Product) {
    setQuickEditId(p.id);
    setQuickTitle(p.title);
    setQuickPrice(String(p.price));
    setQuickOldPrice(p.oldPrice > 0 ? String(p.oldPrice) : '');
    setQuickInStock(p.inStock);
    setQuickIsVisible(p.isVisible !== false);
  }

  async function saveQuickEdit(p: Product) {
    if (!quickTitle.trim()) return;
    setSavingQuickId(p.id);
    setCatalogMsg('');
    try {
      await updateProductAsync({
        resource: 'products',
        id: p.id,
        values: {
          title: quickTitle.trim(),
          price: Math.max(0, Math.round(Number(quickPrice) || 0)),
          oldPrice: Math.max(0, Math.round(Number(quickOldPrice) || 0)),
          inStock: quickInStock,
          statusLabel: quickInStock ? 'В наявності' : 'Очікується',
          isVisible: quickIsVisible,
        },
        successNotification: false,
        errorNotification: false,
      });
      setQuickEditId(null);
      await syncCatalogWithParent();
      await loadDiagnostics();
      const msg = `Швидко оновлено: «${quickTitle.trim()}»`;
      setCatalogMsg(msg);
      notify?.({ type: 'success', message: msg });
    } catch (err) {
      notify?.({
        type: 'error',
        message: (err as { message?: string })?.message || 'Помилка оновлення товару',
      });
    } finally {
      setSavingQuickId(null);
    }
  }

  async function handleToggleStockQuick(p: Product) {
    setSavingQuickId(p.id);
    setCatalogMsg('');
    try {
      const nextStock = !p.inStock;
      await updateProductAsync({
        resource: 'products',
        id: p.id,
        values: {
          inStock: nextStock,
          statusLabel: nextStock ? 'В наявності' : 'Очікується',
        },
        successNotification: false,
        errorNotification: false,
      });
      await syncCatalogWithParent();
      await loadDiagnostics();
    } finally {
      setSavingQuickId(null);
    }
  }

  async function handleToggleVisibleQuick(p: Product) {
    setSavingQuickId(p.id);
    setCatalogMsg('');
    try {
      const nextVisible = p.isVisible === false;
      await updateProductAsync({
        resource: 'products',
        id: p.id,
        values: {
          isVisible: nextVisible,
        },
        successNotification: false,
        errorNotification: false,
      });
      await syncCatalogWithParent();
      await loadDiagnostics();
      notify?.({
        type: 'success',
        message: nextVisible
          ? tr(`Товар «${p.title}» увімкнено на сайті`, `Товар «${p.title}» включён на сайте`)
          : tr(`Товар «${p.title}» приховано з сайту`, `Товар «${p.title}» скрыт с сайта`),
      });
    } catch (err) {
      notify?.({
        type: 'error',
        message: (err as { message?: string })?.message || tr('Помилка зміни видимості', 'Ошибка изменения видимости'),
      });
    } finally {
      setSavingQuickId(null);
    }
  }

  async function handleBulkUpdateProducts(payload: BulkProductPatchPayload) {
    setBulkUpdatingProducts(true);
    setCatalogMsg('');
    try {
      const resp = await authFetch('/api/crm/products/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as { updatedCount?: number; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || tr('Не вдалося оновити обрані товари', 'Не удалось обновить выбранные товары'));
      }
      await syncCatalogWithParent();
      await loadDiagnostics();
      const count = Number(data.updatedCount ?? payload.ids.length);
      const summaryParts: string[] = [];
      if (payload.statusLabel) summaryParts.push(`${tr('статус', 'статус')}: «${payload.statusLabel}»`);
      if (payload.isVisible !== undefined) {
        summaryParts.push(
          payload.isVisible
            ? tr('відображати на сайті', 'отображать на сайте')
            : tr('приховано з сайту', 'скрыто с сайта'),
        );
      }
      const message = summaryParts.length > 0
        ? tr(`Оновлено товарів: ${count} (${summaryParts.join(', ')})`, `Обновлено товаров: ${count} (${summaryParts.join(', ')})`)
        : tr(`Оновлено товарів: ${count}`, `Обновлено товаров: ${count}`);
      setCatalogMsg(message);
      notify?.({ type: 'success', message });
    } catch (err) {
      const msg =
        (err as { message?: string })?.message ||
        tr('Помилка масового оновлення товарів', 'Ошибка массового обновления товаров');
      notify?.({ type: 'error', message: msg });
      throw err;
    } finally {
      setBulkUpdatingProducts(false);
    }
  }

  async function handleApplyAuditSkuUpdates(updates: Array<{ id: string; sku: string }>) {
    setApplyingAuditSkus(true);
    setCatalogMsg('');
    try {
      const resp = await authFetch('/api/crm/products/dedupe-skus', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates }),
      });
      const data = (await resp.json().catch(() => ({}))) as { updatedCount?: number; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || tr('Не вдалося оновити SKU товарів', 'Не удалось обновить SKU товаров'));
      }
      await syncCatalogWithParent();
      await loadDiagnostics();
      const count = Number(data.updatedCount ?? updates.length);
      const message = tr(
        `Призначено нові унікальні SKU для ${count} поз.`,
        `Назначены новые уникальные SKU для ${count} поз.`,
      );
      setCatalogMsg(message);
      notify?.({ type: 'success', message });
    } catch (err) {
      const msg =
        (err as { message?: string })?.message ||
        tr('Помилка генерації нових SKU', 'Ошибка генерации новых SKU');
      notify?.({ type: 'error', message: msg });
      throw err;
    } finally {
      setApplyingAuditSkus(false);
    }
  }

  async function handleExportCatalogExcel() {
    setExportingExcel(true);
    setCatalogMsg('');
    try {
      const resp = await authFetch('/api/crm/products/export-excel');
      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || tr('Не вдалося експортувати каталог', 'Не удалось экспортировать каталог'));
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `catalog-energocomfort-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      notify?.({
        type: 'success',
        message: tr('Каталог експортовано у формат Excel (.xlsx)', 'Каталог экспортирован в формат Excel (.xlsx)'),
      });
    } catch (err) {
      notify?.({
        type: 'error',
        message: (err as { message?: string })?.message || tr('Помилка експорту Excel', 'Ошибка экспорта Excel'),
      });
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleImportCatalogExcelFile(file: File) {
    setExcelImportErr('');
    setCatalogMsg('');
    setPostImportMediaWarning('');
    if (file.size > 5 * 1024 * 1024) {
      notify?.({
        type: 'error',
        message: tr('Файл завеликий. Максимальний розмір — 5 МБ.', 'Файл слишком большой. Максимальный размер — 5 МБ.'),
      });
      return;
    }
    setImportingExcel(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const resp = await authFetch('/api/crm/products/import-excel?dryRun=1', {
        method: 'POST',
        body: formData,
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        totalRows?: number;
        matchedCount?: number;
        wouldUpdateCount?: number;
        wouldCreateCount?: number;
        unchangedCount?: number;
        notFoundSkus?: string[];
        notFoundCount?: number;
        errors?: Array<{ rowNumber: number; sku: string; message: string }>;
        errorCount?: number;
        missingMediaWarning?: string;
        changes?: Array<{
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
            description?: string;
            descriptionRu?: string;
          };
          after: {
            price: number;
            oldPrice: number;
            inStock: boolean;
            statusLabel: string;
            isVisible: boolean;
            description?: string;
            descriptionRu?: string;
          };
          changedFields: Array<'price' | 'oldPrice' | 'status' | 'visibility' | 'description' | 'descriptionRu'>;
        }>;
        creates?: Array<{
          rowNumber: number;
          sku: string;
          originalSku: string;
          skuAutoRenamed: boolean;
          title: string;
          categoryLabel: string;
          brand: string;
          price: number;
          oldPrice: number;
          statusLabel: string;
          isVisible: boolean;
          hasDescriptionUk?: boolean;
          hasDescriptionRu?: boolean;
        }>;
      };
      if (!resp.ok) {
        throw new Error(data.error || tr('Не вдалося розібрати Excel-файл', 'Не удалось разобрать Excel-файл'));
      }
      setExcelImportFile(file);
      setExcelImportPreview({
        totalRows: data.totalRows ?? 0,
        matchedCount: data.matchedCount ?? 0,
        wouldUpdateCount: data.wouldUpdateCount ?? 0,
        wouldCreateCount: data.wouldCreateCount ?? 0,
        unchangedCount: data.unchangedCount ?? 0,
        notFoundSkus: data.notFoundSkus ?? [],
        notFoundCount: data.notFoundCount ?? 0,
        errors: data.errors ?? [],
        errorCount: data.errorCount ?? 0,
        missingMediaWarning: data.missingMediaWarning ?? '',
        changes: data.changes ?? [],
        creates: data.creates ?? [],
      });
    } catch (err) {
      notify?.({
        type: 'error',
        message: (err as { message?: string })?.message || tr('Помилка перевірки Excel-файлу', 'Ошибка проверки Excel-файла'),
      });
    } finally {
      setImportingExcel(false);
    }
  }

  async function handleConfirmExcelImport() {
    if (!excelImportFile) return;
    setExcelImportErr('');
    setApplyingExcelImport(true);
    try {
      const formData = new FormData();
      formData.append('file', excelImportFile);
      const resp = await authFetch('/api/crm/products/import-excel', {
        method: 'POST',
        body: formData,
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        updatedCount?: number;
        createdCount?: number;
        unchangedCount?: number;
        notFoundCount?: number;
        errorCount?: number;
        missingMediaWarning?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || tr('Помилка застосування імпорту', 'Ошибка применения импорта'));
      }
      await syncCatalogWithParent();
      await loadDiagnostics();
      const updatedCount = data.updatedCount ?? 0;
      const createdCount = data.createdCount ?? 0;
      const mediaWarning = data.missingMediaWarning || '';
      const msg = tr(
        `Імпорт Excel завершено: оновлено ${updatedCount} поз.` +
          (createdCount > 0 ? `, створено ${createdCount} нових` : '') +
          `, без змін ${data.unchangedCount ?? 0}` +
          ((data.notFoundCount ?? 0) > 0 ? `, не знайдено SKU: ${data.notFoundCount}` : '') +
          ((data.errorCount ?? 0) > 0 ? `, помилок у рядках: ${data.errorCount}` : ''),
        `Импорт Excel завершён: обновлено ${updatedCount} поз.` +
          (createdCount > 0 ? `, создано ${createdCount} новых` : '') +
          `, без изменений ${data.unchangedCount ?? 0}` +
          ((data.notFoundCount ?? 0) > 0 ? `, не найдено SKU: ${data.notFoundCount}` : '') +
          ((data.errorCount ?? 0) > 0 ? `, ошибок в строках: ${data.errorCount}` : ''),
      );
      setCatalogMsg(msg);
      setPostImportMediaWarning(mediaWarning);
      notify?.({ type: 'success', message: msg, description: mediaWarning || undefined });
      setExcelImportPreview(null);
      setExcelImportFile(null);
    } catch (err) {
      setExcelImportErr((err as { message?: string })?.message || tr('Не вдалося імпортувати каталог', 'Не удалось импортировать каталог'));
    } finally {
      setApplyingExcelImport(false);
    }
  }

  async function handleDeleteProduct(id: string, title: string) {
    setProdModalErr('');
    setCatalogMsg('');
    try {
      await deleteProductAsync({
        resource: 'products',
        id,
        successNotification: false,
        errorNotification: false,
      });
      await syncCatalogWithParent();
      await loadDiagnostics();
      setProductModalOpen(false);
      const msg = `Товар «${title}» видалено з каталогу`;
      setCatalogMsg(msg);
      notify?.({ type: 'success', message: msg });
    } catch (err) {
      setProdModalErr((err as { message?: string })?.message || 'Не вдалося видалити товар');
    }
  }

  const socialPreviewLinks = useMemo(() => normalizeSocialLinksConfig(socialForm), [socialForm]);
  const activeSocialCount = useMemo(
    () => SOCIAL_CHANNELS.filter((ch) => Boolean(safeSocialHref(socialLinks[ch.key], ch.key))).length,
    [socialLinks],
  );
  const socialFormDirty = useMemo(
    () => SOCIAL_CHANNELS.some((ch) => socialForm[ch.key].trim() !== socialLinks[ch.key].trim()),
    [socialForm, socialLinks],
  );

  async function handleSaveSocialLinks(e: FormEvent) {
    e.preventDefault();
    setSocialMsg('');
    setSocialErr('');

    for (const ch of SOCIAL_CHANNELS) {
      if (!isValidSocialUrl(ch.key, socialForm[ch.key])) {
        setSocialErr(
          tr(
            `Перевірте посилання для ${ch.label} — використовуйте https:// або коректний формат.`,
            `Проверьте ссылку для ${ch.label} — используйте https:// или корректный формат.`,
          ),
        );
        return;
      }
    }

    const normalizedPayload = normalizeSocialLinksConfig(socialForm);
    setSavingSocial(true);
    try {
      const resp = await authFetch('/api/crm/social', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalizedPayload),
      });
      const data = (await resp.json()) as { socialLinks?: SocialLinksConfig; error?: string };
      if (!resp.ok || !data.socialLinks) {
        setSocialErr(data.error || tr('Помилка збереження соцмереж', 'Ошибка сохранения соцсетей'));
      } else {
        onSocialLinksUpdated(data.socialLinks);
        setSocialForm(data.socialLinks);
        const msg = tr(
          'Соцмережі збережено — іконки у шапці та футері сайту оновлено!',
          'Соцсети сохранены — иконки в шапке и футере сайта обновлены!',
        );
        setSocialMsg(msg);
        notify?.({ type: 'success', message: msg });
      }
    } catch {
      setSocialErr(tr('Помилка з’єднання із сервером', 'Ошибка соединения с сервером'));
    } finally {
      setSavingSocial(false);
    }
  }

  async function handleDownloadBackup() {
    setBackupErr('');
    setDownloadingBackup(true);
    try {
      const resp = await authFetch('/api/crm/backup');
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        setBackupErr(data.error || 'Не вдалося завантажити бекап БД');
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `energocomfort-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify?.({ type: 'success', message: tr('Бекап БД сформовано', 'Бекап БД сформирован') });
    } catch {
      setBackupErr('Помилка завантаження бекапу бази даних');
    } finally {
      setDownloadingBackup(false);
    }
  }

  async function handleSetupTelegramWebhook() {
    setWebhookMsg('');
    setWebhookErr('');
    setSettingWebhook(true);
    try {
      const resp = await authFetch('/api/crm/telegram-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookUrlInput.trim() }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        webhookUrl?: string;
        description?: string;
        error?: string;
        info?: { configured: boolean; url: string; pendingUpdateCount: number; lastErrorMessage: string };
      };
      if (!resp.ok || !data.ok) {
        setWebhookErr(data.error || 'Не вдалося встановити Webhook');
      } else {
        setWebhookMsg(`Webhook активовано: ${data.webhookUrl || webhookUrlInput}`);
        if (data.info) setWebhookStatus(data.info);
        notify?.({ type: 'success', message: 'Telegram Webhook активовано' });
      }
    } catch {
      setWebhookErr('Помилка з’єднання із сервером');
    } finally {
      setSettingWebhook(false);
    }
  }

  async function handleSaveAnalytics(e: FormEvent) {
    e.preventDefault();
    setAnalyticsMsg('');
    setAnalyticsErr('');
    setSavingAnalytics(true);
    try {
      const resp = await authFetch('/api/crm/analytics', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          metaPixelId,
          ga4MeasurementId,
          gtmContainerId,
          analyticsEnabled,
        }),
      });
      const data = (await resp.json()) as AnalyticsConfig & { error?: string };
      if (!resp.ok) {
        setAnalyticsErr(data.error || 'Помилка збереження');
      } else {
        onAnalyticsUpdated(data);
        const msg = 'Налаштування пікселів збережено та активовано на сайті';
        setAnalyticsMsg(msg);
        notify?.({ type: 'success', message: msg });
      }
    } catch {
      setAnalyticsErr('Помилка з’єднання із сервером');
    } finally {
      setSavingAnalytics(false);
    }
  }

  async function handleSaveAdminEmails(e: FormEvent) {
    e.preventDefault();
    setEmailsMsg('');
    setEmailsErr('');
    setSavingEmails(true);
    try {
      const resp = await authFetch('/api/crm/auth/emails', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: adminEmailsInput }),
      });
      const data = (await resp.json()) as { effective?: string[]; error?: string };
      if (!resp.ok || !data.effective) {
        setEmailsErr(data.error || 'Помилка збереження списку email');
      } else {
        setEffectiveAdminEmails(data.effective);
        const msg = 'Список дозволених Google-акаунтів оновлено';
        setEmailsMsg(msg);
        notify?.({ type: 'success', message: msg });
      }
    } catch {
      setEmailsErr('Помилка з’єднання із сервером');
    } finally {
      setSavingEmails(false);
    }
  }

  async function handleCopyCurrentHost(host: string) {
    if (!host) return;
    try {
      await navigator.clipboard.writeText(host);
      setCopiedCurrentHost(true);
      window.setTimeout(() => setCopiedCurrentHost(false), 2000);
    } catch {
      setCopiedCurrentHost(false);
    }
  }

  function resetProjectForm() {
    setEditingProjectId(null);
    setProjSeg('b2c');
    setProjTag('B2C · Одеса');
    setProjTitle('');
    setProjSpecs('');
    setProjImg('/assets/energocomfort/house_6kw.png');
    setProjTask('');
    setProjSolution('');
    setProjResult('');
    setProjectFormErr('');
  }

  function startEditProject(proj: ProjectCase) {
    setEditingProjectId(proj.id);
    setProjSeg(proj.seg);
    setProjTag(proj.tag);
    setProjTitle(proj.title);
    setProjSpecs(proj.specs);
    setProjImg(proj.img);
    setProjTask(proj.task);
    setProjSolution(proj.solution);
    setProjResult(proj.result);
    setProjectFormErr('');
    setProjectFormMsg('');
    setShowProjectForm(true);
  }

  async function handleUploadProjectPhoto(file: File) {
    setProjectFormErr('');
    if (file.size > 4 * 1024 * 1024) {
      setProjectFormErr('Файл завеликий. Оберіть зображення до 4 МБ.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const resp = await authFetch('/api/crm/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setProjectFormErr(data.error || 'Помилка завантаження фото');
      } else {
        setProjImg(data.url);
      }
    } catch {
      setProjectFormErr('Не вдалося завантажити фото на сервер');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveProject(e: FormEvent) {
    e.preventDefault();
    if (!projTitle.trim()) {
      setProjectFormErr('Вкажіть назву об’єкта');
      return;
    }
    setProjectFormErr('');
    setProjectFormMsg('');
    try {
      const payload = {
        seg: projSeg,
        tag: projTag.trim(),
        title: projTitle.trim(),
        specs: projSpecs.trim(),
        img: projImg.trim(),
        task: projTask.trim(),
        solution: projSolution.trim(),
        result: projResult.trim(),
      };
      if (editingProjectId) {
        await updateProjectAsync({
          resource: 'projects',
          id: editingProjectId,
          values: payload,
          successNotification: false,
          errorNotification: false,
        });
      } else {
        await createProjectAsync({
          resource: 'projects',
          values: payload,
          successNotification: false,
          errorNotification: false,
        });
      }
      await syncProjectsWithParent();
      await loadDiagnostics();
      setShowProjectForm(false);
      const msg = editingProjectId
        ? `Об’єкт «${projTitle.trim()}» оновлено`
        : `Об’єкт «${projTitle.trim()}» додано`;
      setProjectFormMsg(msg);
      notify?.({ type: 'success', message: msg });
      resetProjectForm();
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'Помилка збереження об’єкта';
      setProjectFormErr(msg);
      notify?.({ type: 'error', message: msg });
    }
  }

  async function handleDeleteProject(id: string, title: string) {
    setProjectFormErr('');
    setProjectFormMsg('');
    try {
      await deleteProjectAsync({
        resource: 'projects',
        id,
        successNotification: false,
        errorNotification: false,
      });
      await syncProjectsWithParent();
      await loadDiagnostics();
      const msg = `Об’єкт «${title}» видалено`;
      setProjectFormMsg(msg);
      notify?.({ type: 'success', message: msg });
    } catch {
      setProjectFormErr('Не вдалося видалити об’єкт');
    }
  }

  async function handleTestTelegram() {
    setTgResult('');
    try {
      const resp = await authFetch('/api/crm/telegram-test', { method: 'POST' });
      const data = (await resp.json()) as { sent?: boolean; error?: string };
      if (resp.ok && data.sent) {
        setTgResult('Тестове повідомлення успішно надіслано у Telegram!');
        notify?.({ type: 'success', message: 'Тест у Telegram надіслано' });
      } else {
        setTgResult(data.error || 'Не вдалося надіслати тестове повідомлення у Telegram');
      }
    } catch {
      setTgResult('Помилка з’єднання із сервером');
    }
  }

  async function copyFeedUrl(pathSuffix: string, label: string) {
    const fullUrl = `${window.location.origin}${pathSuffix}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedFeed(label);
      window.setTimeout(() => setCopiedFeed(''), 2500);
    } catch {
      setCopiedFeed('');
    }
  }

  // Group Refine useMenu() items into organized CRM sidebar sections + enforce RBAC
  const menuSections = useMemo(() => {
    const getBadge = (tabId: CrmTabId): string | number | null => {
      switch (tabId) {
        case 'pipeline':
          return metrics.newCount > 0 ? metrics.newCount : null;
        case 'table':
          return metrics.total;
        case 'clients':
          return metrics.contactsCount;
        case 'tasks':
          return metrics.openTasksCount;
        case 'catalog':
          return products.length;
        case 'projects':
          return projectsList.length;
        case 'rates':
          return exchangeRateData?.effectiveRate ? `${exchangeRateData.effectiveRate.toFixed(2)} ₴` : null;
        case 'social':
          return `${activeSocialCount}/${SOCIAL_CHANNELS.length}`;
        case 'staff':
          return staffUsers.length;
        default:
          return null;
      }
    };

    const grouped = new Map<CrmMenuGroupId, Array<{ item: TreeMenuItem; meta: CrmResourceMeta; tabId: CrmTabId; badge: string | number | null }>>();
    for (const grp of MENU_GROUP_ORDER) {
      grouped.set(grp.id, []);
    }

    for (const item of menuItems) {
      const meta = (item.meta ?? {}) as CrmResourceMeta;
      if (meta.hide || !meta.tabId) continue;
      if (meta.adminOnly && !isAdmin) continue;
      if (currentUser && !canRoleAccessResource(currentUser.role, item.name, 'list')) continue;
      const groupId: CrmMenuGroupId = meta.group ?? 'sales';
      grouped.get(groupId)?.push({
        item,
        meta,
        tabId: meta.tabId,
        badge: getBadge(meta.tabId),
      });
    }

    return MENU_GROUP_ORDER.filter((g) => isAdmin || !g.adminOnly)
      .map((g) => ({
        ...g,
        entries: grouped.get(g.id) ?? [],
      }))
      .filter((sec) => sec.entries.length > 0);
  }, [
    menuItems,
    isAdmin,
    currentUser,
    metrics,
    products.length,
    projectsList.length,
    exchangeRateData?.effectiveRate,
    activeSocialCount,
    staffUsers.length,
  ]);

  const activeTabLabel = useMemo(() => {
    for (const sec of menuSections) {
      const hit = sec.entries.find((e) => e.tabId === crmTab);
      if (hit) {
        return tr(hit.meta.labelUk || hit.item.label || crmTab, hit.meta.labelRu || hit.meta.labelUk || crmTab);
      }
    }
    return 'CRM';
  }, [menuSections, crmTab]);

  return (
    <div className="relative overflow-x-clip min-h-screen py-4 sm:py-6">
      <VideoBackground position="absolute" tone="light" tint="slate" start={48} end={59} />
      <div className="relative max-w-[1680px] mx-auto px-3 sm:px-5 lg:px-6 space-y-4 sm:space-y-5">
        {/* Header Bar */}
        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-bold text-[#1769aa] mb-1.5">
              <img
                src="/icon.svg"
                alt="Energo Comfort"
                width={24}
                height={24}
                className="w-6 h-6 rounded-md shrink-0 shadow-sm"
              />
              <span className="ec-brand-wordmark text-[#061c36] uppercase tracking-[0.04em]">
                <strong className="font-extrabold">Energo</strong>{' '}
                <span className="font-medium text-[#1e4670]">Comfort</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <span>CRM</span>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="text-[#0d1f33]">{activeTabLabel}</span>
              {currentUser &&
                (isAdmin ? (
                  <button
                    type="button"
                    onClick={() => navigateToTab('staff')}
                    title={tr('Перейти до користувачів і профілю', 'Перейти к пользователям и профилю')}
                    className="ml-0.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 border border-slate-200 px-2.5 py-1 text-xs sm:text-sm font-bold text-[#0d1f33] cursor-pointer transition-colors max-w-full"
                  >
                    <span className="leading-snug break-words">
                      {currentUser.name} ({currentUser.email || `@${currentUser.login}`})
                    </span>
                    <span className="text-[#1769aa] shrink-0">· {tr('Адміністратор', 'Администратор')}</span>
                  </button>
                ) : (
                  <span className="ml-0.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs sm:text-sm font-bold text-[#0d1f33] max-w-full">
                    <span className="leading-snug break-words">
                      {currentUser.name} ({currentUser.email || `@${currentUser.login}`})
                    </span>
                    <span className="text-[#1769aa] shrink-0">
                      ·{' '}
                      {currentUser.role === 'manager'
                        ? tr('Менеджер', 'Менеджер')
                        : currentUser.role === 'engineer'
                          ? tr('Інженер', 'Инженер')
                          : tr('Монтаж', 'Монтаж')}
                    </span>
                  </span>
                ))}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0d1f33] tracking-tight">
              Energo Comfort — CRM
            </h1>
            <p className="text-sm text-[#52657a] mt-0.5">
              {tr('Замовлення, клієнти, задачі, каталог і управління даними', 'Заказы, клиенты, задачи, каталог и управление данными')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {onChangeLocale && (
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 p-0.5" aria-label={tr('Мова сайту')}>
                {(['uk', 'ru'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    lang={option}
                    aria-pressed={locale === option}
                    onClick={() => onChangeLocale(option)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                      locale === option ? 'bg-[#0d1f33] text-white shadow-xs' : 'text-slate-600 hover:text-[#0d1f33]'
                    }`}
                  >
                    {option.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              disabled={refreshingCrm}
              className="inline-flex items-center gap-2 h-9 sm:h-10 px-3.5 sm:px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${refreshingCrm ? 'animate-spin' : ''}`} />
              {refreshingCrm ? tr('Оновлюємо…', 'Обновляем…') : tr('Оновити дані', 'Обновить данные')}
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-2 h-9 sm:h-10 px-3.5 sm:px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              {tr('Повернутися на вітрину', 'Вернуться в магазин')}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 h-9 sm:h-10 px-3.5 sm:px-4 rounded-lg bg-[#0d1f33] hover:bg-[#16324f] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              {tr('Вийти')}
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm">
            <div className="text-xs sm:text-sm font-bold text-slate-500">{tr('Усього активних угод')}</div>
            <div className="font-mono text-2xl sm:text-[28px] font-extrabold text-[#0d1f33] mt-1.5 tabular-nums leading-none">{metrics.total}</div>
          </div>
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm">
            <div className="text-xs sm:text-sm font-bold text-slate-500">{tr('Нових заявок до обробки')}</div>
            <div className="font-mono text-2xl sm:text-[28px] font-extrabold text-[#1769aa] mt-1.5 tabular-nums leading-none">{metrics.newCount}</div>
          </div>
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm">
            <div className="text-xs sm:text-sm font-bold text-slate-500">{tr('Клієнти в базі', 'Клиенты в базе')}</div>
            <div className="font-mono text-2xl sm:text-[28px] font-extrabold text-[#0d1f33] mt-1.5 tabular-nums leading-none">{metrics.contactsCount}</div>
          </div>
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm">
            <div className="text-xs sm:text-sm font-bold text-slate-500">{tr('Відкритих задач', 'Открытых задач')}</div>
            <div className="font-mono text-2xl sm:text-[28px] font-extrabold text-amber-600 mt-1.5 tabular-nums leading-none">{metrics.openTasksCount}</div>
          </div>
          <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm col-span-2 lg:col-span-1">
            <div className="text-xs sm:text-sm font-bold text-slate-500">{tr('Сума у воронці')}</div>
            <div className="font-mono text-2xl sm:text-[28px] font-extrabold text-[#169374] mt-1.5 tabular-nums leading-none">
              ${metrics.pipelineUsd.toLocaleString('uk-UA')}
            </div>
          </div>
        </div>

        {/* Organized Sidebar Navigation (Refine useMenu) + Workspace Content */}
        <div className="grid grid-cols-1 lg:grid-cols-[232px_1fr] xl:grid-cols-[252px_1fr] gap-4 sm:gap-5 items-start">
          <aside aria-label={tr('Навігація CRM')} className="bg-white/95 border border-slate-200/90 rounded-2xl p-3 sm:p-4 lg:sticky lg:top-4 shadow-sm min-w-0">
            <nav className="space-y-4">
              {menuSections.map((section) => (
                <div key={section.id}>
                  <div className="px-2.5 mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    {tr(section.labelUk, section.labelRu)}
                  </div>
                  <div className="flex flex-wrap lg:flex-col gap-1">
                    {section.entries.map(({ item, meta, tabId, badge }) => {
                      const active = crmTab === tabId;
                      const Icon = TAB_ICONS[tabId] || LayoutDashboard;
                      const label = tr(meta.labelUk || item.label || tabId, meta.labelRu || meta.labelUk || tabId);
                      return (
                        <button
                          key={item.key || item.name}
                          type="button"
                          onClick={() => navigateToTab(tabId)}
                          className={`inline-flex lg:w-full items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm font-bold transition-colors cursor-pointer text-left ${
                            active
                              ? 'bg-[#0d1f33] text-white shadow-sm'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-[#0d1f33]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#f59e0b]' : 'text-slate-400'}`} />
                            <span className="whitespace-normal break-words leading-snug text-left">{label}</span>
                          </span>
                          {badge !== null && (
                            <span
                              className={`font-mono text-xs px-2 py-0.5 rounded-md tabular-nums shrink-0 ${
                                active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>

          <div className="min-w-0 space-y-4 sm:space-y-5">
            {dealActionMsg && (
              <div className="px-4 py-3 rounded-xl bg-sky-50 border border-sky-200 text-sm font-semibold text-[#1769aa]">
                {dealActionMsg}
              </div>
            )}

            {/* TAB 1: KANBAN PIPELINE */}
            {crmTab === 'pipeline' && (
              <div className="space-y-4">
                <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs sm:text-sm font-bold bg-white text-[#0d1f33] shadow-2xs">
                        <LayoutDashboard className="w-3.5 h-3.5 text-[#1769aa]" />
                        {tr('Канбан', 'Канбан')}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateToTab('table')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs sm:text-sm font-bold text-slate-600 hover:text-[#0d1f33] cursor-pointer transition-colors"
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        {tr('Список', 'Список')}
                      </button>
                    </div>
                    <span className="text-xs sm:text-sm text-slate-500">
                      {tr('Перетягніть картку між колонками або змініть етап у картці', 'Перетащите карточку между колонками или измените этап в карточке')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
                    <div className="relative flex-1 sm:flex-none min-w-[180px] sm:w-52 md:w-60">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={dealQuery}
                        onChange={(e) => setDealQuery(e.target.value)}
                        placeholder={tr('Пошук за номером, телефоном, клієнтом...')}
                        className="h-9 sm:h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm w-full"
                      />
                    </div>
                    <select
                      value={dealTypeFilter}
                      onChange={(e) => setDealTypeFilter(e.target.value as 'all' | 'order' | 'lead')}
                      className="h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white font-semibold text-[#0d1f33]"
                    >
                      <option value="all">{tr('Усі типи', 'Все типы')}</option>
                      <option value="lead">{tr('Інженерні ліди')}</option>
                      <option value="order">{tr('Замовлення з кошика')}</option>
                    </select>
                    <select
                      value={dealAssigneeFilter}
                      onChange={(e) => setDealAssigneeFilter(e.target.value)}
                      className="h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white font-semibold text-[#0d1f33]"
                    >
                      <option value="all">{tr('Усі відповідальні', 'Все ответственные')}</option>
                      {assigneeOptions.map((a) => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                    {(archivedDealsCount > 0 || showArchivedInKanban) && (
                      <button
                        type="button"
                        onClick={() => setShowArchivedInKanban((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 h-9 sm:h-10 px-3 rounded-lg border text-xs sm:text-sm font-bold cursor-pointer transition-colors whitespace-nowrap ${
                          showArchivedInKanban
                            ? 'border-slate-700 bg-slate-800 text-white'
                            : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span>{tr('Архів', 'Архив')}</span>
                        <span className="font-mono text-xs tabular-nums opacity-80">({archivedDealsCount})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCreateDealModal('lead')}
                      className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-lg bg-[#1769aa] hover:bg-[#12568c] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      {tr('Нова угода', 'Новая сделка')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateDealModal('order')}
                      className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4 text-amber-700" />
                      {tr('Нове замовлення', 'Новый заказ')}
                    </button>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
                    showArchivedInKanban ? '2xl:grid-cols-6' : '2xl:grid-cols-5'
                  } gap-3.5 items-start`}
                >
                  {kanbanStages.map((stage) => {
                    const stageDeals = kanbanDeals.filter((d) => d.stage === stage.id);
                    const stageSumUsd = stageDeals.reduce((sum, d) => sum + d.totalUsd, 0);
                    const isDropOver = dropTargetStage === stage.id;
                    return (
                      <div
                        key={stage.id}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTargetStage(stage.id);
                        }}
                        onDragLeave={() => {
                          if (dropTargetStage === stage.id) setDropTargetStage(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedDealId !== null) {
                            void handlePatchDeal(draggedDealId, { stage: stage.id });
                          }
                        }}
                        className={`rounded-2xl border border-t-[3px] ${stage.topBorderClass} p-3.5 space-y-3 min-h-[280px] min-w-0 transition-all shadow-sm ${
                          isDropOver ? 'border-[#1769aa] ring-2 ring-[#1769aa]/25 bg-sky-50/80' : 'border-slate-200/90 bg-white/95'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                          <div className="min-w-0">
                            <div className={`text-sm font-extrabold leading-snug ${stage.colorClass}`}>{tr(stage.label)}</div>
                            <div className="font-mono text-xs sm:text-sm font-bold text-slate-500 mt-0.5 tabular-nums">
                              ${stageSumUsd.toLocaleString('uk-UA')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">
                              {stageDeals.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => openCreateDealModal('lead', stage.id)}
                              title={tr('Створити угоду на цьому етапі', 'Создать сделку на этом этапе')}
                              aria-label={tr('Створити угоду на цьому етапі', 'Создать сделку на этом этапе')}
                              className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-[#1769aa]/40 text-slate-500 hover:text-[#1769aa] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {stageDeals.length === 0 ? (
                          <div className="py-10 text-center text-xs sm:text-sm text-slate-400">
                            {tr('Немає угод на цьому етапі')}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {stageDeals.map((d) => (
                              <div
                                key={d.id}
                                draggable
                                onDragStart={() => setDraggedDealId(d.id)}
                                onDragEnd={() => {
                                  setDraggedDealId(null);
                                  setDropTargetStage(null);
                                }}
                                onClick={() => setSelectedDeal(d)}
                                className={`p-3 rounded-xl border border-slate-200 bg-slate-50/75 hover:bg-white hover:border-[#1769aa] hover:shadow-xs transition-all cursor-pointer space-y-2 ${
                                  draggedDealId === d.id ? 'opacity-60 ring-2 ring-[#1769aa]/30' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono font-bold text-[#1769aa]">{d.dealNumber}</span>
                                    <span className="text-slate-300" aria-hidden="true">·</span>
                                    <span className="text-slate-500 tabular-nums">
                                      {new Date(d.createdAt).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' })}
                                    </span>
                                  </div>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                                      d.type === 'order' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-[#1769aa]'
                                    }`}
                                  >
                                    {d.type === 'order' ? tr('Кошик') : tr('Лід')}
                                  </span>
                                </div>
                                <div className="text-sm font-bold text-[#0d1f33] leading-snug break-words">{d.topic}</div>
                                <div className="text-xs sm:text-sm text-slate-600 leading-snug break-words">
                                  {d.customerName} · <span className="font-mono">{d.phone}</span>
                                </div>
                                {(d.assignee || (d.items && d.items.length > 0)) && (
                                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                                    {d.assignee ? (
                                      <span className="inline-flex items-center gap-1 font-medium min-w-0">
                                        <UserCheck className="w-3.5 h-3.5 text-[#1769aa] shrink-0" />
                                        <span className="leading-snug break-words">{d.assignee}</span>
                                      </span>
                                    ) : (
                                      <span />
                                    )}
                                    {d.items && d.items.length > 0 && (
                                      <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                                        {d.items.length} {tr('поз.')}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs sm:text-sm">
                                  <span className="text-slate-500 leading-snug break-words">{d.city || '—'}</span>
                                  <span className="font-mono text-sm font-bold text-[#0d1f33] tabular-nums shrink-0">
                                    {d.totalUsd > 0 ? `$${d.totalUsd.toLocaleString('uk-UA')}` : '—'}
                                  </span>
                                </div>
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  onPointerDown={(e) => e.stopPropagation()}
                                >
                                  <select
                                    value={d.stage}
                                    disabled={savingDeal}
                                    aria-label={tr('Етап угоди', 'Этап сделки')}
                                    onChange={(e) => void handlePatchDeal(d.id, { stage: e.target.value as DealStage })}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer"
                                  >
                                    {[...STAGES, ARCHIVED_STAGE].map((st) => (
                                      <option key={st.id} value={st.id}>
                                        {tr(st.label)}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: DEALS TABLE (TanStack Table) */}
            {crmTab === 'table' && (
              <DealsDataTable
                deals={filteredDeals}
                stages={[...STAGES, ARCHIVED_STAGE]}
                assignees={assigneeOptions}
                dealQuery={dealQuery}
                onDealQueryChange={setDealQuery}
                dealTypeFilter={dealTypeFilter}
                onDealTypeFilterChange={setDealTypeFilter}
                onSelectDeal={setSelectedDeal}
                onExportCsv={exportCsv}
                onCreateDeal={(type) => openCreateDealModal(type)}
                onSwitchToKanban={() => navigateToTab('pipeline')}
              />
            )}

            {/* TAB 2B: MANAGER QUOTE & SKU CALCULATOR */}
            {crmTab === 'calculator' && (
              <ManagerCalculatorTab
                products={products}
                contacts={contacts}
                customers={customers}
                storeUsdUahRate={exchangeRateData?.effectiveRate ?? usdUahRate ?? null}
                canCreateDeal={!currentUser || canRoleAccessResource(currentUser.role, 'deals', 'create')}
                onCreateDealFromQuote={(draft) => {
                  setCreateDealClientPrefill(draft.client ?? null);
                  setCreateDealDraft(draft);
                  setCreateDealType('order');
                  setCreateDealStage('new');
                  setCreateDealOpen(true);
                }}
              />
            )}

            {/* TAB 2A: UNIFIED CLIENTS & CONTACTS */}
            {crmTab === 'clients' && (
              <ClientsUnifiedTab
                customers={customers}
                contacts={contacts}
                currentUser={currentUser}
                authFetch={authFetch}
                onRefreshCustomers={refreshCustomers}
                onRefreshContacts={refreshContacts}
                onRefreshTasks={refreshTasks}
                onOpenDeal={(d) => setSelectedDeal(d)}
                onCreateDealForClient={(prefill) => {
                  setCreateDealClientPrefill(prefill);
                  setCreateDealDraft(null);
                  setCreateDealType('lead');
                  setCreateDealStage('new');
                  setCreateDealOpen(true);
                }}
              />
            )}

            {/* TAB 2C: TASKS (TanStack Table + Due Dates + Status Updates) */}
            {crmTab === 'tasks' && (
              <TasksTab
                tasks={tasks}
                contacts={contacts}
                deals={deals}
                assignees={assigneeOptions}
                authFetch={authFetch}
                onRefreshTasks={refreshTasks}
                onRefreshContacts={refreshContacts}
              />
            )}

            {/* TAB 2D: STAFF & ACCOUNTS MANAGEMENT (ADMIN ONLY) */}
            {crmTab === 'staff' && isAdmin && (
              <StaffTab
                staff={staffUsers}
                currentUser={currentUser}
                deals={deals}
                tasks={tasks}
                authFetch={authFetch}
                onRefreshStaff={refreshStaff}
                onRefreshProfile={refreshCurrentUser}
                onRefreshDeals={syncDealsWithParent}
                onRefreshTasks={refreshTasks}
              />
            )}

            {/* TAB 2E: EXCHANGE RATE TOOL (ADMIN ONLY) */}
            {crmTab === 'rates' && isAdmin && (
              <ExchangeRateTab
                data={exchangeRateData}
                loading={loadingExchangeRate}
                currentUser={currentUser}
                authFetch={authFetch}
                onRefresh={loadExchangeRate}
                onDataUpdated={(next) => {
                  setExchangeRateData(next);
                  if (next.effectiveRate && onExchangeRateUpdated) {
                    onExchangeRateUpdated(next.effectiveRate);
                  }
                }}
              />
            )}

            {/* TAB 3: CATALOG MANAGER (TanStack Table v9) */}
            {crmTab === 'catalog' && (
              <div className="space-y-4">
                {catalogMsg && (
                  <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-[#169374]">
                    {catalogMsg}
                  </div>
                )}

                {postImportMediaWarning && (
                  <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span className="font-semibold">{postImportMediaWarning}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAuditInitialTab('no_photo');
                          setAuditModalOpen(true);
                        }}
                        className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                      >
                        {tr('Відкрити перевірку (додати фото й опис)', 'Открыть проверку (добавить фото и описание)')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPostImportMediaWarning('')}
                        className="h-8 px-2.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-100 text-xs font-semibold cursor-pointer"
                      >
                        {tr('Сховати', 'Скрыть')}
                      </button>
                    </div>
                  </div>
                )}

                <PerformanceProfiler id="CrmView.CatalogProductList" itemCount={(catalogServerQuery.data?.items ?? catalogMatches).length}>
                  <CatalogDataTable
                    products={catalogServerQuery.data?.items ?? catalogMatches}
                    totalCatalogCount={catalogServerQuery.data?.meta?.totalCount ?? products.length}
                    hiddenCount={catalogServerQuery.data?.meta?.hiddenCount}
                    isFetching={catalogServerQuery.isFetching}
                    isError={catalogServerQuery.isError}
                    onRetry={() => void catalogServerQuery.refetch()}
                    onResetFilters={() => {
                      setCatQuery('');
                      setDebouncedCatQuery('');
                      setCatFilter('all');
                      setCatStockFilter('all');
                      setCatVisibilityFilter('all');
                    }}
                    catQuery={catQuery}
                    onCatQueryChange={setCatQuery}
                    catFilter={catFilter}
                    onCatFilterChange={setCatFilter}
                    stockFilter={catStockFilter}
                    onStockFilterChange={setCatStockFilter}
                    visibilityFilter={catVisibilityFilter}
                    onVisibilityFilterChange={setCatVisibilityFilter}
                    quickEditId={quickEditId}
                    quickTitle={quickTitle}
                    quickPrice={quickPrice}
                    quickOldPrice={quickOldPrice}
                    quickInStock={quickInStock}
                    quickIsVisible={quickIsVisible}
                    savingQuickId={savingQuickId}
                    onQuickTitleChange={setQuickTitle}
                    onQuickPriceChange={setQuickPrice}
                    onQuickOldPriceChange={setQuickOldPrice}
                    onQuickInStockChange={setQuickInStock}
                    onQuickIsVisibleChange={setQuickIsVisible}
                    onStartQuickEdit={startQuickEdit}
                    onCancelQuickEdit={() => setQuickEditId(null)}
                    onSaveQuickEdit={(p) => void saveQuickEdit(p)}
                    onToggleStockQuick={(p) => void handleToggleStockQuick(p)}
                    onToggleVisibleQuick={(p) => void handleToggleVisibleQuick(p)}
                    onBulkUpdateProducts={handleBulkUpdateProducts}
                    bulkUpdating={bulkUpdatingProducts}
                    onOpenEditModal={openEditProductModal}
                    onOpenCreateModal={openCreateProductModal}
                    onExportExcel={() => void handleExportCatalogExcel()}
                    onImportExcelFile={(file) => void handleImportCatalogExcelFile(file)}
                    exportingExcel={exportingExcel}
                    importingExcel={importingExcel}
                    onOpenAudit={() => {
                      setAuditInitialTab('all');
                      setAuditModalOpen(true);
                    }}
                    auditIssuesCount={catalogAuditReport.totalIssuesCount}
                  />
                </PerformanceProfiler>

                {/* Storage & Change Persistence Info Bar */}
                {storageInfo && (
                  <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3.5 text-sm shadow-sm">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="font-extrabold text-[#0d1f33] flex flex-wrap items-center gap-2">
                        <HardDrive className="w-4 h-4 text-[#169374] shrink-0" />
                        <span>Де зберігаються фото та зміни:</span>
                        <code className="font-mono text-[#1769aa] break-all">{storageInfo.dataDir}</code>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-500">
                        БД ({storageInfo.dbPath}, {Math.round(storageInfo.dbSizeBytes / 1024)} КБ) та завантажені фото ({storageInfo.uploadsCount} файлів у{' '}
                        <code className="font-mono">/uploads</code>) зберігаються на S3 Bucket / Railway Volume — початковий сід не перезаписує ваші правки.
                      </p>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadBackup()}
                        disabled={downloadingBackup}
                        className="inline-flex items-center gap-2 h-9 sm:h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer whitespace-nowrap"
                      >
                        <Database className="w-4 h-4 text-[#1769aa]" />
                        {downloadingBackup ? 'Готуємо бекап...' : 'Завантажити бекап БД (.json)'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3B: COMPLETED PROJECTS EDITOR */}
            {crmTab === 'projects' && (
              <div className="space-y-4 sm:space-y-5">
                <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3.5 shadow-sm">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg sm:text-xl font-extrabold text-[#0d1f33]">
                      {tr(`Редактор реалізованих об’єктів (${projectsList.length})`, `Редактор реализованных объектов (${projectsList.length})`)}
                    </h2>
                    <p className="text-sm text-[#52657a] mt-1">
                      {tr(
                        'Нові об’єкти та зміни миттєво з’являються на головній сторінці й у розділі «Проєкти». Завантажені фото зберігаються на Railway Volume.',
                        'Новые объекты и изменения сразу появляются на главной странице и в разделе «Проекты». Загруженные фото хранятся на Railway Volume.',
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                    <div className="relative flex-1 sm:flex-none min-w-[180px] sm:w-56">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={projQuery}
                        onChange={(e) => setProjQuery(e.target.value)}
                        placeholder={tr('Пошук об’єкта або локації...', 'Поиск объекта или локации...')}
                        className="h-9 sm:h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm w-full"
                      />
                    </div>
                    <select
                      value={projSegFilter}
                      onChange={(e) => setProjSegFilter(e.target.value as 'all' | 'b2b' | 'b2c')}
                      className="h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white font-semibold text-[#0d1f33]"
                    >
                      <option value="all">{tr('Усі сегменти', 'Все сегменты')}</option>
                      <option value="b2c">{tr('Для дому B2C', 'Для дома B2C')}</option>
                      <option value="b2b">{tr('Для бізнесу B2B', 'Для бизнеса B2B')}</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        resetProjectForm();
                        setProjectFormMsg('');
                        setShowProjectForm(true);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-4 rounded-lg bg-[#1769aa] hover:bg-[#12568c] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      {tr('Додати новий об’єкт', 'Добавить новый объект')}
                    </button>
                  </div>
                </div>

                {projectFormMsg && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-bold text-[#169374]">
                    {projectFormMsg}
                  </div>
                )}
                {projectFormErr && !showProjectForm && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm font-bold text-red-700">
                    {projectFormErr}
                  </div>
                )}

                <Dialog
                  open={showProjectForm}
                  onOpenChange={(isOpen) => {
                    if (!isOpen) {
                      setShowProjectForm(false);
                      resetProjectForm();
                    }
                  }}
                >
                  <DialogContent className="max-w-3xl">
                    <DialogHeader>
                      <DialogTitle>
                        {editingProjectId
                          ? tr('Редагувати об’єкт портфоліо', 'Редактировать объект портфолио')
                          : tr('Новий реалізований об’єкт', 'Новый реализованный объект')}
                      </DialogTitle>
                      <DialogDescription>
                        {tr('Заповніть параметри, фото та результат впровадження', 'Заполните параметры, фото и результат внедрения')}
                      </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSaveProject} className="p-4 sm:p-6 space-y-4 text-sm sm:text-[15px]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Сегмент', 'Сегмент')}</label>
                          <select
                            value={projSeg}
                            onChange={(e) => setProjSeg(e.target.value as 'b2b' | 'b2c')}
                            className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-[#0d1f33]"
                          >
                            <option value="b2c">{tr('Для дому B2C', 'Для дома B2C')}</option>
                            <option value="b2b">{tr('Для бізнесу B2B', 'Для бизнеса B2B')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Локація / тег', 'Локация / тег')}</label>
                          <input
                            type="text"
                            value={projTag}
                            onChange={(e) => setProjTag(e.target.value)}
                            placeholder="B2C · Одеса"
                            className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Назва об’єкта *', 'Название объекта *')}</label>
                          <input
                            type="text"
                            required
                            value={projTitle}
                            onChange={(e) => setProjTitle(e.target.value)}
                            placeholder="Приватний будинок у Чорноморську"
                            className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm font-semibold"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Ключові параметри', 'Ключевые параметры')}</label>
                          <input
                            type="text"
                            value={projSpecs}
                            onChange={(e) => setProjSpecs(e.target.value)}
                            placeholder="PV 10 кВт · Гібрид Deye 8 кВт · АКБ 15 кВт·год"
                            className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                          <label className="block text-sm font-bold text-slate-600">
                            {tr('Фото об’єкта (завантаження на сервер або URL)', 'Фото объекта (загрузка на сервер или URL)')}
                          </label>
                          <div className="flex flex-wrap items-center gap-3.5">
                            <div className="w-24 h-16 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0">
                              <SmartImage src={projImg} alt={projTitle || 'Об’єкт'} className="w-full h-full object-cover" />
                            </div>
                            <div className="flex-1 min-w-[180px] space-y-2">
                              <label className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer">
                                <Upload className="w-4 h-4 text-[#1769aa]" />
                                {uploadingPhoto ? tr('Завантажуємо...', 'Загружаем...') : tr('Завантажити фото (JPG/PNG/WebP)', 'Загрузить фото (JPG/PNG/WebP)')}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="hidden"
                                  disabled={uploadingPhoto}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) void handleUploadProjectPhoto(file);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <input
                                type="text"
                                value={projImg}
                                onChange={(e) => setProjImg(e.target.value)}
                                placeholder="/assets/energocomfort/house_6kw.png"
                                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-sm bg-white"
                              />
                            </div>
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Задача', 'Задача')}</label>
                          <textarea rows={2} value={projTask} onChange={(e) => setProjTask(e.target.value)} className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Інженерне рішення', 'Инженерное решение')}</label>
                          <textarea rows={2} value={projSolution} onChange={(e) => setProjSolution(e.target.value)} className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Результат', 'Результат')}</label>
                          <textarea rows={2} value={projResult} onChange={(e) => setProjResult(e.target.value)} className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm" />
                        </div>
                      </div>

                      {projectFormErr && <div className="text-sm font-semibold text-red-600">{projectFormErr}</div>}

                      <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            setShowProjectForm(false);
                            resetProjectForm();
                          }}
                          className="h-9 sm:h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {tr('Скасувати', 'Отмена')}
                        </button>
                        <button
                          type="submit"
                          disabled={savingProject}
                          className="h-9 sm:h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                        >
                          {savingProject
                            ? tr('Зберігаємо...', 'Сохраняем...')
                            : editingProjectId
                              ? tr('Зберегти зміни об’єкта', 'Сохранить изменения объекта')
                              : tr('Додати об’єкт', 'Добавить объект')}
                        </button>
                      </div>
                    </form>
                  </DialogContent>
                </Dialog>

                {filteredProjects.length === 0 ? (
                  <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-10 text-center text-sm text-slate-500 shadow-sm">
                    {tr('Об’єктів за заданим фільтром не знайдено', 'Объектов по заданному фильтру не найдено')}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
                    {filteredProjects.map((proj) => {
                      const confirmingDelete = confirmDeleteProjectId === proj.id;
                      return (
                        <div key={proj.id} className="bg-white/95 border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col shadow-sm">
                          <div className="relative h-44 bg-[#0d1f33]">
                            <SmartImage src={proj.img} alt={proj.title} className="w-full h-full object-cover" />
                            <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent text-xs sm:text-sm font-bold text-white flex items-center justify-between gap-2">
                              <span className="leading-snug break-words">{proj.tag}</span>
                              <span className="uppercase px-2 py-0.5 rounded bg-white/15 text-xs shrink-0">{proj.seg}</span>
                            </div>
                          </div>
                          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5 text-sm">
                            <div>
                              <h3 className="text-base sm:text-lg font-extrabold text-[#0d1f33] mb-1.5 leading-snug">{proj.title}</h3>
                              <div className="font-mono text-xs sm:text-sm font-semibold text-[#1769aa] mb-2">{proj.specs}</div>
                              <p className="text-sm text-slate-600 leading-snug break-words">{proj.task}</p>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => startEditProject(proj)}
                                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-bold text-[#0d1f33] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                {tr('Редагувати', 'Редактировать')}
                              </button>
                              {confirmingDelete ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteProjectId(null);
                                      void handleDeleteProject(proj.id, proj.title);
                                    }}
                                    className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
                                  >
                                    {tr('Підтвердити', 'Подтвердить')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteProjectId(null)}
                                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs sm:text-sm font-semibold text-slate-600 cursor-pointer"
                                  >
                                    {tr('Ні', 'Нет')}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProjectId(proj.id)}
                                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs sm:text-sm font-bold text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  {tr('Видалити', 'Удалить')}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: ANALYTICS & PIXELS (ADMIN ONLY) */}
            {crmTab === 'analytics' && isAdmin && (
              <div className="space-y-4 sm:space-y-5">
                <form onSubmit={handleSaveAnalytics} className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#0d1f33]">Meta Pixel, Google Analytics 4 (GA4) та GTM</h2>
                    <p className="text-sm text-[#52657a] mt-1">
                      Скрипти підключаються на вітрині автоматично, а ключові конверсії (`Lead`, `Purchase`, `AddToCart`) дублюються у локальний журнал.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 text-sm">
                    <div className="min-w-0">
                      <label className="block text-xs sm:text-sm font-bold text-[#0d1f33] mb-1.5">Meta (Facebook) Pixel ID</label>
                      <input
                        type="text"
                        value={metaPixelId}
                        onChange={(e) => setMetaPixelId(e.target.value)}
                        placeholder="123456789012345"
                        className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs sm:text-sm font-bold text-[#0d1f33] mb-1.5">GA4 Measurement ID</label>
                      <input
                        type="text"
                        value={ga4MeasurementId}
                        onChange={(e) => setGa4MeasurementId(e.target.value)}
                        placeholder="G-XXXXXXXXXX"
                        className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs sm:text-sm font-bold text-[#0d1f33] mb-1.5">Google Tag Manager ID</label>
                      <input
                        type="text"
                        value={gtmContainerId}
                        onChange={(e) => setGtmContainerId(e.target.value)}
                        placeholder="GTM-XXXXXXX"
                        className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm font-bold text-[#0d1f33] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={analyticsEnabled}
                      onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#1769aa]"
                    />
                    Активувати збір аналітики та відправлення подій на вітрині
                  </label>

                  {analyticsErr && <div className="text-sm font-semibold text-red-600">{analyticsErr}</div>}
                  {analyticsMsg && <div className="text-sm font-semibold text-[#169374]">{analyticsMsg}</div>}

                  <div>
                    <button
                      type="submit"
                      disabled={savingAnalytics}
                      className="h-9 sm:h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                    >
                      {savingAnalytics ? 'Зберігаємо...' : 'Зберегти налаштування аналітики'}
                    </button>
                  </div>
                </form>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4">
                  <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-2 shadow-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-[#1769aa]">Meta Pixel + Catalog DPA</div>
                    <div className="text-base sm:text-lg font-extrabold text-[#0d1f33]">
                      {/^\d{8,20}$/.test(metaPixelId) ? 'Активний та синхронізований' : 'Вкажіть Meta Pixel ID'}
                    </div>
                    <p className="text-xs sm:text-sm text-[#52657a] leading-relaxed">
                      IDs (`content_ids`) збігаються з{' '}
                      <a href="/feed.xml" target="_blank" rel="noopener noreferrer" className="font-mono text-[#1769aa] underline">
                        /feed.xml
                      </a>{' '}
                      у UAH з дедуплікацією `eventID`.
                    </p>
                  </div>
                  <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-2 shadow-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-[#1769aa]">GA4 & GTM Ecommerce</div>
                    <div className="text-base sm:text-lg font-extrabold text-[#0d1f33]">
                      {/^G-[A-Z0-9]{4,20}$/i.test(ga4MeasurementId) || /^GTM-[A-Z0-9]{4,20}$/i.test(gtmContainerId)
                        ? 'Повна воронка (`items[]`)'
                        : 'Очікує GA4 / GTM ID'}
                    </div>
                    <p className="text-xs sm:text-sm text-[#52657a] leading-relaxed break-words">
                      Трекінг: `view_item_list`, `search`, `view_item`, `add_to_cart`, `begin_checkout`, `purchase`, `generate_lead`, `calculator_used`.
                    </p>
                  </div>
                  <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-2 shadow-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-[#1769aa]">UTM / Click-ID Атрибуція</div>
                    <div className="text-base sm:text-lg font-extrabold text-[#0d1f33]">
                      {recentEvents.filter((ev) => ['generate_lead', 'purchase', 'lead_submit'].includes(ev.eventName)).length} конверсій у буфері
                    </div>
                    <p className="text-xs sm:text-sm text-[#52657a] leading-relaxed">
                      `utm_*`, `fbclid`, `gclid`, `ttclid` зберігаються у сесії й автоматично записуються в картку угоди CRM.
                    </p>
                  </div>
                </div>

                <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-base sm:text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
                      <Activity className="w-5 h-5 text-[#1769aa]" />
                      Останні події конверсій ({recentEvents.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => void loadAnalytics()}
                      className="text-sm font-bold text-[#1769aa] hover:underline cursor-pointer"
                    >
                      Оновити журнал
                    </button>
                  </div>
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs sm:text-sm font-bold text-slate-600">
                          <th className="py-2.5 px-3">Подія</th>
                          <th className="py-2.5 px-3 hidden sm:table-cell">Meta / GA4</th>
                          <th className="py-2.5 px-3 hidden lg:table-cell">Дані</th>
                          <th className="py-2.5 px-3">Час</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recentEvents.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-slate-400">Подій ще не зафіксовано</td>
                          </tr>
                        ) : (
                          recentEvents.map((ev) => (
                            <tr key={ev.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3 font-mono text-xs sm:text-sm font-bold text-[#0d1f33] break-all">
                                <div>{ev.eventName}</div>
                                <div className="sm:hidden text-[11px] font-normal text-slate-500 mt-0.5">{ev.metaEvent} / {ev.ga4Event}</div>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-xs sm:text-sm text-slate-600 hidden sm:table-cell">{ev.metaEvent} / {ev.ga4Event}</td>
                              <td className="py-2.5 px-3 font-mono text-xs text-slate-500 max-w-sm break-all hidden lg:table-cell">
                                {JSON.stringify(ev.payload)}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-xs sm:text-sm text-slate-500 whitespace-nowrap tabular-nums">
                                {new Date(ev.createdAt).toLocaleString('uk-UA')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: SOCIAL LINKS, TELEGRAM BOT & SEO / XML FEEDS (ADMIN ONLY) */}
            {crmTab === 'social' && isAdmin && (
              <div className="space-y-4 sm:space-y-5">
                <form onSubmit={handleSaveSocialLinks} className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
                        <Share2 className="w-5 h-5 text-[#1769aa] shrink-0" />
                        <span>{tr('Соціальні мережі в шапці та футері сайту', 'Социальные сети в шапке и футере сайта')}</span>
                      </h2>
                      <p className="text-sm text-[#52657a] mt-1">
                        {tr(
                          'Налаштуйте посилання на Instagram, YouTube, TikTok, Viber, Telegram і Facebook. Порожні поля автоматично приховуються з вітрини.',
                          'Настройте ссылки на Instagram, YouTube, TikTok, Viber, Telegram и Facebook. Пустые поля автоматически скрываются на сайте.',
                        )}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs sm:text-sm font-bold text-[#0d1f33] tabular-nums">
                      {tr('Активних каналів:', 'Активных каналов:')} {SOCIAL_CHANNELS.filter((ch) => Boolean(safeSocialHref(socialPreviewLinks[ch.key], ch.key))).length}/{SOCIAL_CHANNELS.length}
                    </span>
                  </div>

                  {/* Live Header & Footer Icon Previews */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="rounded-lg bg-[#0d1f33] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                      <span className="text-xs sm:text-sm font-bold text-slate-300">
                        {tr('Попередній перегляд: шапка', 'Предпросмотр: шапка')}
                      </span>
                      <SocialIcons links={socialPreviewLinks} variant="header" />
                    </div>
                    <div className="rounded-lg bg-[#081421] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                      <span className="text-xs sm:text-sm font-bold text-slate-300">
                        {tr('Попередній перегляд: футер', 'Предпросмотр: футер')}
                      </span>
                      <SocialIcons links={socialPreviewLinks} variant="footer" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 text-sm">
                    {SOCIAL_CHANNELS.map((channel) => {
                      const rawValue = socialForm[channel.key];
                      const valid = isValidSocialUrl(channel.key, rawValue);
                      const previewHref = safeSocialHref(rawValue, channel.key);
                      const isActive = Boolean(previewHref);

                      return (
                        <div
                          key={channel.key}
                          className={`rounded-xl border p-4 space-y-2.5 transition-colors min-w-0 ${
                            !valid
                              ? 'border-red-300 bg-red-50/40'
                              : isActive
                                ? 'border-slate-200 bg-white'
                                : 'border-slate-200 bg-slate-50/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`social-input-${channel.key}`}
                              className="inline-flex items-center gap-2 text-sm font-extrabold text-[#0d1f33]"
                            >
                              <span className="w-7 h-7 rounded-md bg-slate-100 text-[#0d1f33] inline-flex items-center justify-center shrink-0">
                                <SocialChannelIcon channel={channel.key} className="w-4 h-4" />
                              </span>
                              <span>{channel.label}</span>
                            </label>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                                  !valid
                                    ? 'bg-red-100 text-red-700'
                                    : isActive
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-200/70 text-slate-600'
                                }`}
                              >
                                {!valid
                                  ? tr('Некоректний формат', 'Некорректный формат')
                                  : isActive
                                    ? tr('Активна', 'Активна')
                                    : tr('Прихована', 'Скрыта')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              id={`social-input-${channel.key}`}
                              type="text"
                              value={rawValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSocialMsg('');
                                setSocialErr('');
                                setSocialForm((prev) => ({ ...prev, [channel.key]: val }));
                              }}
                              placeholder={channel.placeholder}
                              aria-invalid={!valid}
                              className={`min-w-0 flex-1 h-9 sm:h-10 px-3 rounded-lg border font-mono text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 ${
                                valid
                                  ? 'border-slate-300 focus:ring-[#1769aa]/25 focus:border-[#1769aa]'
                                  : 'border-red-400 focus:ring-red-200 focus:border-red-500'
                              }`}
                            />
                            {rawValue.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSocialMsg('');
                                  setSocialErr('');
                                  setSocialForm((prev) => ({ ...prev, [channel.key]: '' }));
                                }}
                                title={tr('Очистити поле', 'Очистить поле')}
                                aria-label={tr(`Очистити ${channel.label}`, `Очистить ${channel.label}`)}
                                className="w-9 sm:w-10 h-9 sm:h-10 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                            {previewHref && (
                              <a
                                href={previewHref}
                                target={previewHref.startsWith('http') ? '_blank' : undefined}
                                rel={previewHref.startsWith('http') ? 'noopener noreferrer' : undefined}
                                title={tr(`Відкрити ${channel.label}`, `Открыть ${channel.label}`)}
                                aria-label={tr(`Відкрити ${channel.label}`, `Открыть ${channel.label}`)}
                                className="w-9 sm:w-10 h-9 sm:h-10 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-sky-50 text-[#1769aa] inline-flex items-center justify-center"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            )}
                          </div>

                          <div className="text-xs sm:text-sm text-[#52657a]">
                            {tr(channel.hintUk, channel.hintRu)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {socialErr && <div className="text-sm font-semibold text-red-600">{socialErr}</div>}
                  {socialMsg && <div className="text-sm font-semibold text-[#169374]">{socialMsg}</div>}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={savingSocial}
                      className="h-9 sm:h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                    >
                      {savingSocial ? tr('Зберігаємо…', 'Сохраняем…') : tr('Зберегти соцмережі', 'Сохранить соцсети')}
                    </button>
                    {socialFormDirty && (
                      <button
                        type="button"
                        onClick={() => {
                          setSocialForm(socialLinks);
                          setSocialErr('');
                          setSocialMsg('');
                        }}
                        className="h-9 sm:h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0d1f33] text-sm font-bold cursor-pointer"
                      >
                        {tr('Скасувати зміни', 'Отменить изменения')}
                      </button>
                    )}
                  </div>
                </form>

                {/* Telegram Bot & Webhook Setup */}
                <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
                        <Send className="w-5 h-5 text-[#1769aa] shrink-0" />
                        <span>{tr('Інтеграція Telegram-бота та Webhook', 'Интеграция Telegram-бота и Webhook')}</span>
                      </h3>
                      <p className="text-sm text-[#52657a] mt-1">
                        {tr('Статус змінних оточення:', 'Статус переменных окружения:')}{' '}
                        <strong className={telegramConfigured ? 'text-[#169374]' : 'text-amber-700'}>
                          {telegramConfigured
                            ? tr('TELEGRAM_BOT_TOKEN і CHAT_ID задані', 'TELEGRAM_BOT_TOKEN и CHAT_ID заданы')
                            : tr('Не налаштовано у .env / Railway', 'Не настроено в .env / Railway')}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleTestTelegram()}
                      className="inline-flex items-center gap-2 h-9 sm:h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer"
                    >
                      <Send className="w-4 h-4 text-[#1769aa]" />
                      {tr('Надіслати тест у чат', 'Отправить тест в чат')}
                    </button>
                  </div>

                  {tgResult && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-sm font-semibold text-[#0d1f33]">
                      {tgResult}
                    </div>
                  )}

                  {isAdmin && (
                    <>
                      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end pt-3.5 border-t border-slate-100">
                        <div className="flex-1 min-w-0">
                          <label className="block text-xs sm:text-sm font-bold text-[#0d1f33] mb-1.5">
                            {tr('HTTPS-адреса Telegram Webhook', 'HTTPS-адрес Telegram Webhook')}
                          </label>
                          <input
                            type="url"
                            value={webhookUrlInput}
                            onChange={(e) => setWebhookUrlInput(e.target.value)}
                            placeholder="https://energocomfort.shop/api/telegram/webhook"
                            className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-xs sm:text-sm"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSetupTelegramWebhook()}
                          disabled={settingWebhook}
                          className="h-9 sm:h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold whitespace-nowrap cursor-pointer"
                        >
                          {settingWebhook ? tr('Підключаємо...', 'Подключаем...') : tr('Зареєструвати Webhook', 'Зарегистрировать Webhook')}
                        </button>
                      </div>

                      {webhookStatus && (
                        <div className="text-xs sm:text-sm font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 break-all">
                          Поточний Webhook: {webhookStatus.url || 'не встановлено'} · Черга оновлень: {webhookStatus.pendingUpdateCount}
                          {webhookStatus.lastErrorMessage ? ` · Помилка: ${webhookStatus.lastErrorMessage}` : ''}
                        </div>
                      )}
                      {webhookErr && <div className="text-sm font-semibold text-red-600">{webhookErr}</div>}
                      {webhookMsg && <div className="text-sm font-semibold text-[#169374]">{webhookMsg}</div>}
                    </>
                  )}
                </div>

                <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
                  <div>
                    <h3 className="text-lg font-extrabold text-[#0d1f33] flex items-center gap-2">
                      <Globe className="w-5 h-5 text-[#1769aa] shrink-0" />
                      <span>SEO-файли та товарні фіди для Google Shopping / Meta Catalog</span>
                    </h3>
                    <p className="text-sm text-[#52657a] mt-1">
                      Генеруються автоматично з актуальної бази товарів за встановленим комерційним курсом.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 text-sm">
                    {[
                      { path: '/sitemap.xml', title: 'Sitemap XML (Google Search Console)' },
                      { path: '/feed.xml', title: 'Google / Meta Merchant Feed (RSS 2.0)' },
                      { path: '/robots.txt', title: 'Robots.txt (правила індексації)' },
                      { path: '/llms.txt', title: 'LLMs.txt (стисла база для ШІ-пошуку)' },
                      { path: '/llms-full.txt', title: 'LLMs-Full.txt (каталог і UA/RU описи)' },
                      { path: '/.well-known/ard.json', title: 'ARD Manifest (AI Discovery 1.0)' },
                    ].map((item) => (
                      <div key={item.path} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5 min-w-0">
                        <div className="font-bold text-[#0d1f33]">{item.title}</div>
                        <div className="font-mono text-xs sm:text-sm text-[#1769aa] break-all">{item.path}</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void copyFeedUrl(item.path, item.path)}
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-bold text-[#0d1f33] cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            {copiedFeed === item.path ? 'Скопійовано!' : 'Копіювати URL'}
                          </button>
                          <a
                            href={item.path}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-bold text-[#1769aa]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Відкрити
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 6: DATA MANAGEMENT (ADMIN ONLY) */}
            {crmTab === 'deploy' && isAdmin && (
              <div className="space-y-5">
                <DataManagementTab
                  authFetch={authFetch}
                  storageInfo={storageInfo}
                  recentChanges={recentChanges}
                  downloadingBackup={downloadingBackup}
                  backupErr={backupErr}
                  onDownloadBackup={handleDownloadBackup}
                  onDataMutated={async () => {
                    await Promise.all([
                      invalidate({ invalidates: ['list'] }),
                      queryClient.invalidateQueries({ queryKey: ['crm', 'catalog'] }),
                      onRefreshDeals(),
                      onRefreshCatalog(),
                      onRefreshProjects(),
                      loadDiagnostics(),
                    ]);
                  }}
                  effectiveAdminEmails={effectiveAdminEmails}
                  adminEmailsInput={adminEmailsInput}
                  onAdminEmailsInputChange={setAdminEmailsInput}
                  savingEmails={savingEmails}
                  emailsMsg={emailsMsg}
                  emailsErr={emailsErr}
                  onSaveAdminEmails={handleSaveAdminEmails}
                  activeFirebaseConfig={activeFirebaseConfig}
                  copiedCurrentHost={copiedCurrentHost}
                  onCopyCurrentHost={handleCopyCurrentHost}
                  clientErrors={clientErrors}
                  clearingErrors={clearingErrors}
                  onRefreshDiagnostics={loadDiagnostics}
                  onClearClientErrors={handleClearClientErrors}
                />
                <PerformanceDiagnosticsPanel />
              </div>
            )}
          </div>
        </div>
      </div>

      <DealOrderDetailsModal
        deal={selectedDeal}
        stages={STAGES}
        products={products}
        contacts={contacts}
        customers={customers}
        tasks={tasks}
        assignees={assigneeOptions}
        saving={savingDeal}
        onClose={() => setSelectedDeal(null)}
        onPatchDeal={handlePatchDeal}
        onDeleteDeal={handleDeleteDeal}
      />

      {/* Product Card Editor Modal (Radix Dialog: Create & Full Edit) */}
      <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div className="font-mono text-xs sm:text-sm font-bold text-[#1769aa] mb-0.5">
              {editingProdId ? `Редагування картки · ${prodSku || editingProdId}` : 'Нова картка товару'}
            </div>
            <DialogTitle>
              {editingProdId ? prodTitle || 'Товар каталогу' : 'Додати позицію в каталог'}
            </DialogTitle>
            <DialogDescription>
              {tr('Ціна, наявність, фото та технічні характеристики одразу оновлюються на вітрині', 'Цена, наличие, фото и технические характеристики сразу обновляются на витрине')}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveProductModal} className="p-4 sm:p-6 space-y-4 text-sm sm:text-[15px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Назва товару *', 'Название товара *')}</label>
                <input
                  type="text"
                  required
                  value={prodTitle}
                  onChange={(e) => setProdTitle(e.target.value)}
                  placeholder={tr('Наприклад, Гібридний інвертор Deye SUN-8K-SG01LP1-EU', 'Например, гибридный инвертор Deye SUN-8K-SG01LP1-EU')}
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-[#0d1f33]"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">SKU (артикул)</label>
                <input
                  type="text"
                  value={prodSku}
                  onChange={(e) => setProdSku(e.target.value)}
                  placeholder="10999"
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Бренд')}</label>
                <input
                  type="text"
                  value={prodBrand}
                  onChange={(e) => setProdBrand(e.target.value)}
                  placeholder="Deye"
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Категорія', 'Категория')}</label>
                <select
                  value={prodCat}
                  onChange={(e) => {
                    const nextCat = e.target.value as ProductCategory;
                    setProdCat(nextCat);
                    if (nextCat === 'kits') setProdIsKit(true);
                  }}
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                >
                  <option value="kits">{tr('Готові рішення')}</option>
                  <option value="inverters">{tr('Інвертори')}</option>
                  <option value="batteries">{tr('Акумулятори')}</option>
                  <option value="panels">{tr('Сонячні панелі')}</option>
                  <option value="parts">{tr('Комплектуючі')}</option>
                </select>
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#0d1f33] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsKit}
                    onChange={(e) => setProdIsKit(e.target.checked)}
                    className="w-4 h-4 accent-[#1769aa]"
                  />
                  Показувати в блоці «Готові рішення»
                </label>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Ціна (USD, 0 = «За запитом»)', 'Цена (USD, 0 = «По запросу»)')}</label>
                <input
                  type="number"
                  min="0"
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  placeholder="1250"
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">{tr('Стара ціна (USD, закреслена)', 'Старая цена (USD, зачёркнутая)')}</label>
                <input
                  type="number"
                  min="0"
                  value={prodOldPrice}
                  onChange={(e) => setProdOldPrice(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">
                  {tr('Статус наявності на сайті', 'Статус наличия на сайте')}
                </label>
                <select
                  value={
                    prodInStock
                      ? 'В наявності'
                      : prodStatusLabel.toLowerCase().includes('немає') || prodStatusLabel.toLowerCase().includes('нет')
                        ? 'Немає в наявності'
                        : 'Очікується'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setProdStatusLabel(val);
                    setProdInStock(val === 'В наявності');
                  }}
                  className="w-full h-9 sm:h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="В наявності">{tr('В наявності', 'В наличии')}</option>
                  <option value="Очікується">{tr('Очікується', 'Ожидается')}</option>
                  <option value="Немає в наявності">{tr('Немає в наявності', 'Нет в наличии')}</option>
                </select>
              </div>

              <div className="flex items-center">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#0d1f33] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsVisible}
                    onChange={(e) => setProdIsVisible(e.target.checked)}
                    className="w-4 h-4 accent-[#169374]"
                  />
                  {tr('Відображати товар на сайті', 'Отображать товар на сайте')}
                </label>
              </div>
            </div>

            {/* Photo Upload + Preview */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <label className="block text-sm font-bold text-slate-600">{tr('Фото товару (завантаження на сервер або URL)', 'Фото товара (загрузка на сервер или URL)')}</label>
              <div className="flex flex-wrap items-center gap-3.5">
                <div
                  data-stage-cat={prodCat}
                  className="w-24 h-24 rounded-xl border border-sky-200/80 ec-product-stage overflow-hidden shrink-0 flex items-center justify-center p-1.5"
                >
                  <SmartImage
                    key={prodImg}
                    src={prodImg}
                    alt={prodTitle || 'Товар'}
                    wrapperClassName="relative z-[1] w-full h-full"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="flex-1 min-w-[180px] space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#0d1f33] cursor-pointer">
                      <Upload className="w-4 h-4 text-[#1769aa]" />
                      {uploadingProdPhoto ? 'Завантажуємо...' : 'Завантажити фото (JPG/PNG/WebP)'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingProdPhoto}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadProductPhoto(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setImageFinderOpen(true)}
                      className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-[#1769aa]/40 bg-[#1769aa]/5 hover:bg-[#1769aa]/10 text-sm font-bold text-[#1769aa] cursor-pointer"
                    >
                      <Search className="w-4 h-4" />
                      {tr('Знайти фото в інтернеті', 'Найти фото в интернете')}
                    </button>
                    <button
                      type="button"
                      disabled={!prodImg.trim()}
                      onClick={() => setBgRemoverOpen(true)}
                      className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-emerald-600/40 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-45 text-sm font-bold text-emerald-800 cursor-pointer"
                    >
                      <Wand2 className="w-4 h-4" />
                      {tr('Прибрати білий фон', 'Убрать белый фон')}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={prodImg}
                    onChange={(e) => setProdImg(e.target.value)}
                    placeholder="/uploads/... або https://..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-sm bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Specs Key-Value Editor */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-bold text-slate-600">Технічні характеристики</label>
                <button
                  type="button"
                  onClick={() => setProdSpecs((prev) => [...prev, ['', '']])}
                  className="text-sm font-bold text-[#1769aa] hover:underline cursor-pointer"
                >
                  + Додати рядок
                </button>
              </div>
              <div className="space-y-2">
                {prodSpecs.map(([k, v], idx) => (
                  <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <input
                      type="text"
                      value={k}
                      onChange={(e) =>
                        setProdSpecs((prev) =>
                          prev.map((row, i) => (i === idx ? [e.target.value, row[1]] : row)),
                        )
                      }
                      placeholder="Параметр (напр. Потужність)"
                      className="flex-1 min-w-[120px] h-9 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      type="text"
                      value={v}
                      onChange={(e) =>
                        setProdSpecs((prev) =>
                          prev.map((row, i) => (i === idx ? [row[0], e.target.value] : row)),
                        )
                      }
                      placeholder="Значення (напр. 8 кВт)"
                      className="flex-1 min-w-[120px] h-9 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setProdSpecs((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Видалити характеристику"
                      className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">Опис товару (UA)</label>
                <textarea
                  rows={3}
                  maxLength={6000}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  placeholder="Детальний опис українською, сумісність, гарантія..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1.5">Опис товару (RU)</label>
                <textarea
                  rows={3}
                  maxLength={6000}
                  value={prodDescriptionRu}
                  onChange={(e) => setProdDescriptionRu(e.target.value)}
                  placeholder="Подробное описание на русском, совместимость, гарантия..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            {prodModalErr && <div className="text-sm font-semibold text-red-600">{prodModalErr}</div>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <div>
                {editingProdId &&
                  (confirmDeleteProd ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingProduct}
                        onClick={() => void handleDeleteProduct(editingProdId, prodTitle)}
                        className="h-9 sm:h-10 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-bold cursor-pointer"
                      >
                        Підтвердити видалення
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProd(false)}
                        className="text-sm font-semibold text-slate-500 cursor-pointer"
                      >
                        Скасувати
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteProd(true)}
                      className="inline-flex items-center gap-1.5 text-sm font-bold text-red-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      Видалити товар
                    </button>
                  ))}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="h-9 sm:h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="h-9 sm:h-10 px-5 rounded-lg bg-[#1769aa] hover:bg-[#12568c] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                >
                  {savingProduct ? 'Зберігаємо...' : editingProdId ? 'Зберегти зміни' : 'Створити товар'}
                </button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ProductImageFinderModal
        open={imageFinderOpen}
        onOpenChange={setImageFinderOpen}
        productTitle={prodTitle}
        productBrand={prodBrand}
        productCat={prodCat}
        locale={locale}
        authFetch={authFetch}
        onSelectUploadedUrl={(url) => {
          setProdImg(url);
          setProdModalErr('');
        }}
        onSelectAndRemoveBg={(url) => {
          setProdImg(url);
          setProdModalErr('');
          window.setTimeout(() => setBgRemoverOpen(true), 60);
        }}
      />

      <BackgroundRemoverModal
        open={bgRemoverOpen}
        onOpenChange={setBgRemoverOpen}
        imageUrl={prodImg}
        productTitle={prodTitle}
        productCat={prodCat}
        locale={locale}
        authFetch={authFetch}
        onSavedUrl={(url) => {
          setProdImg(url);
          setProdModalErr('');
        }}
      />

      <Dialog
        open={excelImportPreview !== null}
        onOpenChange={(open) => {
          if (!open && !applyingExcelImport) {
            setExcelImportPreview(null);
            setExcelImportFile(null);
            setExcelImportErr('');
          }
        }}
      >
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-5 sm:p-6">
          <DialogHeader className="pb-3 border-b border-slate-200">
            <DialogTitle className="text-lg font-extrabold text-[#0d1f33]">
              {tr('Попередній перегляд імпорту Excel', 'Предпросмотр импорта Excel')}
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-500">
              {excelImportFile?.name || 'catalog.xlsx'} —{' '}
              {tr(
                'перевірте зміни цін, статусу та відображення перед застосуванням.',
                'проверьте изменения цен, статуса и отображения перед применением.',
              )}
            </DialogDescription>
          </DialogHeader>

          {excelImportPreview && (
            <div className="space-y-4 pt-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-lg font-extrabold text-[#0d1f33] tabular-nums">{excelImportPreview.totalRows}</div>
                  <div className="text-xs text-slate-500">{tr('Рядків у файлі', 'Строк в файле')}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200">
                  <div className="text-lg font-extrabold text-[#1769aa] tabular-nums">{excelImportPreview.wouldUpdateCount}</div>
                  <div className="text-xs text-sky-700">{tr('Буде оновлено', 'Будет обновлено')}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <div className="text-lg font-extrabold text-amber-700 tabular-nums">{excelImportPreview.wouldCreateCount}</div>
                  <div className="text-xs text-amber-700">{tr('Буде створено', 'Будет создано')}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-lg font-extrabold text-[#169374] tabular-nums">{excelImportPreview.unchangedCount}</div>
                  <div className="text-xs text-emerald-700">{tr('Без змін', 'Без изменений')}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                  <div className="text-lg font-extrabold text-red-700 tabular-nums">{excelImportPreview.errorCount}</div>
                  <div className="text-xs text-red-700">{tr('Помилок', 'Ошибок')}</div>
                </div>
              </div>

              {excelImportPreview.wouldCreateCount > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="font-semibold">
                    {excelImportPreview.missingMediaWarning ||
                      tr(
                        `Увага: ${excelImportPreview.wouldCreateCount} нових товарів буде створено без фото — додайте зображення (та опис UA/RU за потреби) у картці товару або через «Перевірку каталогу».`,
                        `Внимание: ${excelImportPreview.wouldCreateCount} новых товаров будет создано без фото — добавьте изображение (и описание UA/RU при необходимости) в карточке товара или через «Проверку каталога».`,
                      )}
                  </div>
                </div>
              )}

              {excelImportPreview.creates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-amber-800">
                    {tr('Нові товари (без фото; опис UA/RU — якщо заповнений у файлі)', 'Новые товары (без фото; описание UA/RU — если заполнено в файле)')}: {excelImportPreview.wouldCreateCount}
                  </div>
                  <div className="border border-amber-200 rounded-xl overflow-hidden">
                    <div className="max-h-60 overflow-auto">
                      <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-amber-700 text-white sticky top-0">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Новий SKU', 'Новый SKU')}</th>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Товар / категорія', 'Товар / категория')}</th>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Ціна / статус', 'Цена / статус')}</th>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Примітка', 'Примечание')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-100 bg-white">
                          {excelImportPreview.creates.map((item) => (
                            <tr key={`create-${item.rowNumber}-${item.sku}`} className="hover:bg-amber-50/50">
                              <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap align-top">
                                <div className="font-semibold">{item.sku}</div>
                                {item.skuAutoRenamed && (
                                  <div className="text-[11px] text-amber-700">
                                    {tr(`було ${item.originalSku}`, `было ${item.originalSku}`)}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 max-w-[260px] align-top">
                                <div className="font-medium text-[#0d1f33] truncate" title={item.title}>
                                  {item.title}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {item.categoryLabel} · {item.brand}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-xs whitespace-nowrap align-top">
                                <div className="font-bold text-[#0d1f33]">
                                  ${item.price}
                                  {item.oldPrice > item.price && (
                                    <span className="ml-1 font-normal line-through text-slate-400">${item.oldPrice}</span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {item.statusLabel} · {item.isVisible ? tr('На сайті', 'На сайте') : tr('Приховано', 'Скрыт')}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-[11px] font-semibold text-amber-700 whitespace-nowrap align-top">
                                {[
                                  tr('Без фото', 'Без фото'),
                                  !item.hasDescriptionUk ? tr('Без опису UA', 'Без описания UA') : '',
                                  !item.hasDescriptionRu ? tr('Без опису RU', 'Без описания RU') : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {excelImportPreview.changes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                    {tr('Оновлення існуючих товарів', 'Обновление существующих товаров')}: {excelImportPreview.wouldUpdateCount}
                  </div>
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-[#1D5453] text-white sticky top-0">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">SKU</th>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Товар', 'Товар')}</th>
                            <th className="px-3 py-2 text-left font-semibold">{tr('Зміни', 'Изменения')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {excelImportPreview.changes.map((chg) => (
                            <tr key={`${chg.productId}-${chg.rowNumber}`} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{chg.sku}</td>
                              <td className="px-3 py-2 font-medium text-[#0d1f33] max-w-[260px] truncate" title={chg.title}>
                                {chg.title}
                              </td>
                              <td className="px-3 py-2 space-y-0.5 text-xs">
                                {(chg.changedFields.includes('price') || chg.changedFields.includes('oldPrice')) && (
                                  <div>
                                    <span className="text-slate-500">{tr('Ціна:', 'Цена:')}</span>{' '}
                                    <span className="line-through text-slate-400">
                                      ${chg.before.price}
                                      {chg.before.oldPrice > chg.before.price ? ` (стара $${chg.before.oldPrice})` : ''}
                                    </span>{' '}
                                    →{' '}
                                    <strong className="text-[#1769aa]">
                                      ${chg.after.price}
                                      {chg.after.oldPrice > chg.after.price ? ` (стара $${chg.after.oldPrice})` : ''}
                                    </strong>
                                  </div>
                                )}
                                {chg.changedFields.includes('status') && (
                                  <div>
                                    <span className="text-slate-500">{tr('Статус:', 'Статус:')}</span>{' '}
                                    <span className="text-slate-400">{chg.before.statusLabel}</span> →{' '}
                                    <strong className="text-[#0d1f33]">{chg.after.statusLabel}</strong>
                                  </div>
                                )}
                                {chg.changedFields.includes('visibility') && (
                                  <div>
                                    <span className="text-slate-500">{tr('Сайт:', 'Сайт:')}</span>{' '}
                                    <span className="text-slate-400">
                                      {chg.before.isVisible ? tr('Відображати', 'Отображать') : tr('Не відображати', 'Не отображать')}
                                    </span>{' '}
                                    →{' '}
                                    <strong className={chg.after.isVisible ? 'text-[#169374]' : 'text-slate-700'}>
                                      {chg.after.isVisible ? tr('Відображати', 'Отображать') : tr('Не відображати', 'Не отображать')}
                                    </strong>
                                  </div>
                                )}
                                {chg.changedFields.includes('description') && (
                                  <div className="max-w-[340px] truncate" title={chg.after.description || ''}>
                                    <span className="text-slate-500">{tr('Опис (UA):', 'Описание (UA):')}</span>{' '}
                                    <strong className="text-[#1769aa]">
                                      {chg.before.description
                                        ? tr('оновлено', 'обновлено')
                                        : tr('додано', 'добавлено')}
                                    </strong>
                                    {chg.after.description ? ` — ${chg.after.description.slice(0, 70)}${chg.after.description.length > 70 ? '…' : ''}` : ''}
                                  </div>
                                )}
                                {chg.changedFields.includes('descriptionRu') && (
                                  <div className="max-w-[340px] truncate" title={chg.after.descriptionRu || ''}>
                                    <span className="text-slate-500">{tr('Опис (RU):', 'Описание (RU):')}</span>{' '}
                                    <strong className="text-[#1769aa]">
                                      {chg.before.descriptionRu
                                        ? tr('оновлено', 'обновлено')
                                        : tr('додано', 'добавлено')}
                                    </strong>
                                    {chg.after.descriptionRu ? ` — ${chg.after.descriptionRu.slice(0, 70)}${chg.after.descriptionRu.length > 70 ? '…' : ''}` : ''}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {excelImportPreview.notFoundSkus.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                  <div className="font-bold">
                    {tr('Не знайдено в каталозі (пропущено):', 'Не найдено в каталоге (пропущено):')}
                  </div>
                  <div className="font-mono break-words">{excelImportPreview.notFoundSkus.slice(0, 40).join(', ')}</div>
                </div>
              )}

              {excelImportPreview.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1 max-h-36 overflow-auto">
                  <div className="font-bold">{tr('Помилки в рядках (пропущено):', 'Ошибки в строках (пропущено):')}</div>
                  {excelImportPreview.errors.slice(0, 30).map((err, i) => (
                    <div key={`${err.rowNumber}-${i}`}>
                      Рядок {err.rowNumber}
                      {err.sku ? ` (SKU ${err.sku})` : ''}: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {excelImportErr && <div className="text-sm font-semibold text-red-600">{excelImportErr}</div>}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={applyingExcelImport}
                  onClick={() => {
                    setExcelImportPreview(null);
                    setExcelImportFile(null);
                    setExcelImportErr('');
                  }}
                  className="h-9 sm:h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {tr('Скасувати', 'Отмена')}
                </button>
                <button
                  type="button"
                  disabled={
                    applyingExcelImport ||
                    (excelImportPreview.wouldUpdateCount === 0 && excelImportPreview.wouldCreateCount === 0)
                  }
                  onClick={() => void handleConfirmExcelImport()}
                  className="h-9 sm:h-10 px-5 rounded-lg bg-[#1D5453] hover:bg-[#164241] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {applyingExcelImport
                    ? tr('Застосовуємо...', 'Применяем...')
                    : tr(
                        `Застосувати зміни (${excelImportPreview.wouldUpdateCount + excelImportPreview.wouldCreateCount})`,
                        `Применить изменения (${excelImportPreview.wouldUpdateCount + excelImportPreview.wouldCreateCount})`,
                      )}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <CatalogAuditModal
        open={auditModalOpen}
        onOpenChange={setAuditModalOpen}
        report={catalogAuditReport}
        allProducts={products}
        initialTab={auditInitialTab}
        applyingSkus={applyingAuditSkus}
        onApplySkuUpdates={handleApplyAuditSkuUpdates}
        onEditProduct={(p) => {
          setAuditModalOpen(false);
          openEditProductModal(p);
        }}
      />

      <CreateDealModal
        open={createDealOpen}
        initialType={createDealType}
        initialStage={createDealStage}
        initialClient={createDealClientPrefill}
        initialDraft={createDealDraft}
        stages={STAGES}
        products={products}
        contacts={contacts}
        customers={customers}
        assignees={assigneeOptions}
        defaultAssignee={currentUser?.assigneeLabel || currentUser?.name || ''}
        telegramConfigured={telegramConfigured}
        authFetch={authFetch}
        onClose={() => {
          setCreateDealOpen(false);
          setCreateDealClientPrefill(null);
          setCreateDealDraft(null);
        }}
        onCreated={async (createdDeal) => {
          setCreateDealDraft(null);
          await Promise.all([syncDealsWithParent(), refreshContacts(), refreshCustomers()]);
          const msg =
            createdDeal.type === 'order'
              ? tr(`Створено замовлення ${createdDeal.dealNumber}`, `Создан заказ ${createdDeal.dealNumber}`)
              : tr(`Створено угоду ${createdDeal.dealNumber}`, `Создана сделка ${createdDeal.dealNumber}`);
          setDealActionMsg(msg);
          notify?.({ type: 'success', message: msg });
        }}
      />
    </div>
  );
}