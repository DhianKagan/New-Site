import { z } from 'zod';
import { isValidSocialUrl, normalizeSocialUrl, type SocialChannelKey } from '../src/lib/socialLinks.ts';

export function normalizePhoneInput(raw: string): string | null {
  const cleaned = raw.trim();
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return null;
  if (/^380\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  if (/^0\d{9}$/.test(digits)) {
    return `+38${digits}`;
  }
  if (/^\d{9}$/.test(digits)) {
    return `+380${digits}`;
  }
  return null;
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const DEAL_STAGES = ['new', 'audit', 'proposal', 'fulfillment', 'done', 'archived'] as const;
export const PRODUCT_CATEGORIES = ['kits', 'inverters', 'batteries', 'panels', 'parts'] as const;
export const CONTACT_SEGMENTS = ['b2c', 'b2b'] as const;
export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;

export const leadCreateSchema = z.object({
  customerName: z.string().max(120).optional().default(''),
  phone: z.string().min(1, 'Вкажіть номер телефону'),
  city: z.string().max(120).optional().default('Одеса'),
  channel: z.string().max(40).optional().default('Telegram'),
  topic: z.string().max(180).optional().default(''),
  taskType: z.string().max(120).optional().default(''),
  loads: z.array(z.string().max(80)).max(15).optional().default([]),
  notes: z.string().max(1500).optional().default(''),
  estimatedTotalUsd: z.coerce.number().min(0).max(5_000_000).optional().default(0),
  attribution: z.string().max(400).optional().default(''),
  website: z.string().optional().default(''),
});

export const orderCreateSchema = z.object({
  customerName: z.string().max(120).optional().default(''),
  phone: z.string().min(1, 'Вкажіть номер телефону'),
  city: z.string().max(120).optional().default('Одеса'),
  channel: z.string().max(40).optional().default('Телефон'),
  notes: z.string().max(1500).optional().default(''),
  attribution: z.string().max(400).optional().default(''),
  website: z.string().optional().default(''),
  acceptedOffer: z.boolean().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        qty: z.coerce.number().int().min(1).max(99).optional().default(1),
      }),
    )
    .min(1, 'Кошик порожній')
    .max(50),
});

export const dealPatchSchema = z.object({
  type: z.enum(['lead', 'order']).optional(),
  stage: z.enum(DEAL_STAGES).optional(),
  assignee: z.string().trim().max(120).optional(),
  customerName: z.string().trim().min(2, 'Вкажіть ім’я клієнта (мінімум 2 символи)').max(120).optional(),
  phone: z.string().trim().min(1, 'Вкажіть номер телефону').max(40).optional(),
  customerEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некоректний Email')
    .optional(),
  city: z.string().trim().max(120).optional(),
  channel: z.string().trim().max(40).optional(),
  topic: z.string().trim().max(180).optional(),
  taskType: z.string().trim().max(120).optional(),
  loads: z.array(z.string().trim().max(80)).max(15).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        qty: z.coerce.number().int().min(1).max(99).optional().default(1),
      }),
    )
    .max(50)
    .optional(),
  notes: z.string().max(3000).optional(),
  totalUsd: z.coerce.number().min(0).max(10_000_000).optional(),
});

export const CRM_CREATABLE_DEAL_STAGES = ['new', 'audit', 'proposal', 'fulfillment', 'done'] as const;

export const crmDealCreateSchema = z
  .object({
    type: z.enum(['lead', 'order']),
    stage: z.enum(CRM_CREATABLE_DEAL_STAGES).optional().default('new'),
    customerName: z.string().trim().min(2, 'Вкажіть ім’я клієнта (мінімум 2 символи)').max(120),
    phone: z.string().trim().min(1, 'Вкажіть номер телефону'),
    city: z.string().trim().max(120).optional().default('Одеса'),
    channel: z.string().trim().max(40).optional().default('CRM (вручну)'),
    topic: z.string().trim().max(180).optional().default(''),
    taskType: z.string().trim().max(120).optional().default(''),
    loads: z.array(z.string().trim().max(80)).max(15).optional().default([]),
    notes: z.string().trim().max(3000).optional().default(''),
    assignee: z.string().trim().max(120).optional().default(''),
    totalUsd: z.coerce.number().min(0).max(10_000_000).optional(),
    items: z
      .array(
        z.object({
          productId: z.string().trim().min(1),
          qty: z.coerce.number().int().min(1).max(99).optional().default(1),
        }),
      )
      .max(50)
      .optional()
      .default([]),
    contactId: z.coerce.number().int().positive().nullable().optional().default(null),
    customerId: z.coerce.number().int().positive().nullable().optional().default(null),
    customerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .max(160)
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некоректний Email')
      .optional()
      .default(''),
    sendTelegram: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'lead' && !data.topic && !data.taskType) {
      ctx.addIssue({
        code: 'custom',
        path: ['topic'],
        message: 'Вкажіть тему або тип задачі для угоди',
      });
    }
    if (data.type === 'order' && data.items.length === 0 && !data.topic) {
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Додайте хоча б один товар із каталогу або вкажіть назву замовлення',
      });
    }
  });

export const contactCreateSchema = z.object({
  name: z.string().trim().min(1, 'Вкажіть ім’я контакту').max(120),
  company: z.string().max(160).optional().default(''),
  phone: z.string().trim().min(1, 'Вкажіть номер телефону'),
  email: z
    .string()
    .trim()
    .max(160)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некоректний Email')
    .optional()
    .default(''),
  city: z.string().max(120).optional().default('Одеса'),
  channel: z.string().max(40).optional().default('Telegram'),
  segment: z.enum(CONTACT_SEGMENTS).optional().default('b2c'),
});

export const contactPatchSchema = contactCreateSchema.partial();

export const taskCreateSchema = z.object({
  contactId: z.coerce.number().int().positive().nullable().optional().default(null),
  dealId: z.coerce.number().int().positive().nullable().optional().default(null),
  title: z.string().trim().min(1, 'Вкажіть назву задачі').max(240),
  status: z.enum(TASK_STATUSES).optional().default('todo'),
  priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
  assignee: z.string().max(120).optional().default('Олександр (інженер)'),
  dueDate: z.string().max(32).optional().default(''),
});

export const taskPatchSchema = taskCreateSchema.partial();

export const STAFF_ROLES = ['admin', 'manager', 'engineer', 'installer'] as const;

export const noteCreateSchema = z.object({
  contactId: z.coerce.number().int().positive().nullable().optional().default(null),
  dealId: z.coerce.number().int().positive().nullable().optional().default(null),
  author: z.string().max(80).optional().default('Менеджер CRM'),
  body: z.string().trim().min(1, 'Введіть текст нотатки').max(2000),
});

export const staffCreateSchema = z.object({
  name: z.string().trim().min(2, 'Вкажіть ім’я співробітника').max(100),
  login: z
    .string()
    .trim()
    .toLowerCase()
    .max(40)
    .refine(
      (v) => !v || (/^[a-z0-9._-]+$/.test(v) && v.length >= 2),
      'Логін може містити лише латиницю, цифри, крапку, дефіс або _ (мін. 2 символи)',
    )
    .optional()
    .default(''),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некоректний Email')
    .optional()
    .default(''),
  phone: z.string().trim().max(40).optional().default(''),
  position: z.string().trim().min(1, 'Вкажіть посаду').max(80),
  role: z.enum(STAFF_ROLES).optional().default('manager'),
  assigneeLabel: z.string().trim().max(120).optional().default(''),
  password: z
    .string()
    .max(128)
    .refine((v) => !v || v.length >= 6, 'Пароль має містити щонайменше 6 символів')
    .optional()
    .default(''),
  canLogin: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true),
});

export const staffPatchSchema = staffCreateSchema.partial().extend({
  clearPassword: z.boolean().optional(),
});

export const adminLoginSchema = z.object({
  identifier: z.string().trim().max(160).optional().default(''),
  password: z.string().min(1, 'Введіть пароль').max(128),
});

export const adminSetupSchema = z.object({
  name: z.string().trim().max(100).optional().default('Головний адміністратор'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некоректний Email')
    .optional()
    .default(''),
  password: z.string().min(6, 'Пароль має містити від 6 до 128 символів').max(128),
});

export const productCreateSchema = z.object({
  title: z.string().trim().min(1, 'Вкажіть назву товару').max(220),
  sku: z.string().max(64).optional().default(''),
  cat: z.enum(PRODUCT_CATEGORIES).optional().default('parts'),
  brand: z.string().max(80).optional().default('Energo Comfort'),
  isKit: z.boolean().optional(),
  price: z.coerce.number().min(0).max(5_000_000).optional().default(0),
  oldPrice: z.coerce.number().min(0).max(5_000_000).optional().default(0),
  inStock: z.boolean().optional().default(true),
  statusLabel: z.string().max(80).optional(),
  isVisible: z.boolean().optional().default(true),
  img: z
    .string()
    .max(600)
    .refine(isSafeImageUrl, 'Некоректне посилання на зображення (дозволено /... або https://)')
    .optional()
    .default(''),
  specs: z.unknown().optional(),
  description: z.string().max(6000).optional().default(''),
  descriptionRu: z.string().max(6000).optional().default(''),
});

export const productPatchSchema = z.object({
  title: z.string().trim().min(1, 'Вкажіть назву товару').max(220).optional(),
  sku: z.string().max(64).optional(),
  cat: z.enum(PRODUCT_CATEGORIES).optional(),
  brand: z.string().max(80).optional(),
  isKit: z.boolean().optional(),
  price: z.coerce.number().min(0).max(5_000_000).optional(),
  oldPrice: z.coerce.number().min(0).max(5_000_000).optional(),
  inStock: z.boolean().optional(),
  statusLabel: z.string().max(80).optional(),
  isVisible: z.boolean().optional(),
  img: z
    .string()
    .max(600)
    .refine(isSafeImageUrl, 'Некоректне посилання на зображення (дозволено /... або https://)')
    .optional(),
  specs: z.unknown().optional(),
  description: z.string().max(6000).optional(),
  descriptionRu: z.string().max(6000).optional(),
});

export const productBulkPatchSchema = z
  .object({
    ids: z.array(z.string().trim().min(1).max(200)).min(1, 'Оберіть хоча б один товар').max(500),
    inStock: z.boolean().optional(),
    statusLabel: z.string().trim().max(80).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine(
    (data) => data.inStock !== undefined || data.statusLabel !== undefined || data.isVisible !== undefined,
    'Вкажіть статус або видимість для масового оновлення',
  );

export const productBulkSkuUpdateSchema = z.object({
  updates: z
    .array(
      z.object({
        id: z.string().trim().min(1, 'Некоректний ID товару').max(200),
        sku: z
          .string()
          .trim()
          .min(1, 'SKU не може бути порожнім')
          .max(64, 'SKU занадто довгий (макс. 64 символи)'),
      }),
    )
    .min(1, 'Немає товарів для оновлення SKU')
    .max(500),
});

export const projectCreateSchema = z.object({
  seg: z.enum(['b2b', 'b2c']).optional().default('b2c'),
  tag: z.string().max(80).optional().default(''),
  title: z.string().trim().min(1, 'Вкажіть назву об’єкта').max(180),
  img: z
    .string()
    .max(600)
    .refine(isSafeImageUrl, 'Некоректне посилання на зображення')
    .optional()
    .default(''),
  task: z.string().max(1000).optional().default(''),
  solution: z.string().max(1000).optional().default(''),
  specs: z.string().max(240).optional().default(''),
  result: z.string().max(1000).optional().default(''),
});

export const projectPatchSchema = projectCreateSchema.partial();

export const analyticsPutSchema = z.object({
  metaPixelId: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{8,20}$/.test(v), 'Некоректний Meta Pixel ID (очікуються лише цифри, 8–20 символів)')
    .optional()
    .default(''),
  ga4MeasurementId: z
    .string()
    .trim()
    .refine((v) => !v || /^G-[A-Z0-9]{4,20}$/i.test(v), 'Некоректний GA4 Measurement ID (формат G-XXXXXXXXXX)')
    .optional()
    .default(''),
  gtmContainerId: z
    .string()
    .trim()
    .refine((v) => !v || /^GTM-[A-Z0-9]{4,20}$/i.test(v), 'Некоректний GTM Container ID (формат GTM-XXXXXXX)')
    .optional()
    .default(''),
  analyticsEnabled: z.boolean().optional().default(true),
});

function socialUrlField(key: SocialChannelKey) {
  return z
    .string()
    .trim()
    .max(500, `Занадто довге посилання для ${key}`)
    .optional()
    .default('')
    .refine((v) => isValidSocialUrl(key, v), `Некоректне посилання для ${key}`)
    .transform((v) => normalizeSocialUrl(key, v));
}

export const socialPutSchema = z.object({
  telegram: socialUrlField('telegram'),
  instagram: socialUrlField('instagram'),
  facebook: socialUrlField('facebook'),
  youtube: socialUrlField('youtube'),
  viber: socialUrlField('viber'),
  tiktok: socialUrlField('tiktok'),
});

export const commercialExchangeRatePutSchema = z.object({
  rate: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(',', '.').trim() : v),
    z.coerce
      .number()
      .refine((v) => Number.isFinite(v), 'Вкажіть коректний числовий курс')
      .refine((v) => v >= 10 && v <= 500, 'Комерційний курс має бути в межах від 10 до 500 грн/USD'),
  ),
});

export const clientRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Вкажіть ваше ім’я (мінімум 2 символи)').max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Вкажіть коректний Email'),
  phone: z.string().trim().max(40).optional().default(''),
  city: z.string().trim().max(80).optional().default('Одеса'),
  password: z.string().min(6, 'Пароль має містити щонайменше 6 символів').max(128),
});

export const clientProfilePatchSchema = z.object({
  name: z.string().trim().min(2, 'Ім’я має містити щонайменше 2 символи').max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  city: z.string().trim().min(1, 'Вкажіть місто').max(80).optional(),
});

export const clientWishlistPutSchema = z.object({
  productIds: z.array(z.string().trim().min(1).max(160)).max(200),
});

export const crmCustomerCreateSchema = z.object({
  name: z.string().trim().min(2, 'Вкажіть ім’я клієнта (мінімум 2 символи)').max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Вкажіть коректний Email'),
  phone: z.string().trim().max(40).optional().default(''),
  city: z.string().trim().max(80).optional().default('Одеса'),
  password: z
    .string()
    .max(128)
    .refine((v) => !v || v.length >= 6, 'Пароль має містити щонайменше 6 символів')
    .optional()
    .default(''),
  active: z.boolean().optional().default(true),
});

export const crmCustomerPatchSchema = crmCustomerCreateSchema.partial().extend({
  clearPassword: z.boolean().optional(),
});

const DOMAIN_PATTERN_REGEX = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/i;
const EXACT_HOST_REGEX = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/i;

export const firebaseDomainsPutSchema = z.object({
  rules: z
    .array(
      z.object({
        hostPattern: z
          .string()
          .trim()
          .toLowerCase()
          .min(1, 'Вкажіть домен або маску піддомену')
          .max(253)
          .refine((v) => DOMAIN_PATTERN_REGEX.test(v), 'Некоректний формат домену (напр. crm.domain.com або *.domain.com)'),
        authDomain: z
          .string()
          .trim()
          .toLowerCase()
          .max(253)
          .refine((v) => !v || EXACT_HOST_REGEX.test(v), 'Некоректний authDomain')
          .optional()
          .default(''),
        projectId: z
          .string()
          .trim()
          .max(120)
          .refine((v) => !v || /^[a-z0-9-]+$/i.test(v), 'Некоректний Firebase projectId')
          .optional()
          .default(''),
        apiKey: z.string().trim().max(160).optional().default(''),
        appId: z.string().trim().max(160).optional().default(''),
      }),
    )
    .max(50),
});

export const CLIENT_ERROR_KINDS = ['react_boundary', 'window_error', 'unhandled_rejection'] as const;

export function scrubSensitiveErrorText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[API_KEY_REDACTED]')
    .replace(/([?&](?:token|idToken|access_token|secret|password|key)=)[^&\s]+/gi, '$1[REDACTED]');
}

export const clientErrorReportSchema = z.object({
  errorId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  kind: z.enum(CLIENT_ERROR_KINDS).default('react_boundary'),
  name: z.string().trim().min(1).max(120).default('Error'),
  message: z.string().trim().min(1).max(600),
  stack: z.string().max(4000).optional().default(''),
  componentStack: z.string().max(4000).optional().default(''),
  route: z
    .string()
    .trim()
    .max(300)
    .transform((v) => v.split('?')[0].split('#')[0] || '/')
    .optional()
    .default('/'),
  locale: z.enum(['uk', 'ru']).optional().default('uk'),
});

export const PRODUCT_REVIEW_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const productReviewBodySchema = z.object({
  authorName: z
    .string()
    .trim()
    .min(2, 'Ім’я має містити від 2 до 80 символів')
    .max(80, 'Ім’я має містити від 2 до 80 символів'),
  rating: z
    .number()
    .int('Оцінка має бути цілим числом від 1 до 5')
    .min(1, 'Оберіть оцінку від 1 до 5 зірок')
    .max(5, 'Оберіть оцінку від 1 до 5 зірок'),
  comment: z
    .string()
    .trim()
    .min(3, 'Текст відгуку має містити від 3 до 1000 символів')
    .max(1000, 'Текст відгуку має містити від 3 до 1000 символів'),
});

export const DB_IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;

export const adminDbQuerySchema = z.object({
  sql: z.string().trim().min(1, 'Введіть SQL-запит').max(20_000, 'Запит занадто довгий (макс. 20 000 символів)'),
  allowWrite: z.boolean().optional().default(false),
});

export const adminDbRowInsertSchema = z.object({
  values: z.record(z.string().regex(DB_IDENTIFIER_REGEX), z.unknown()),
});

export const adminDbRowUpdateSchema = z.object({
  pk: z.record(z.string().regex(DB_IDENTIFIER_REGEX), z.unknown()),
  updates: z.record(z.string().regex(DB_IDENTIFIER_REGEX), z.unknown()),
});

export const adminDbRowDeleteSchema = z.object({
  pks: z.array(z.record(z.string().regex(DB_IDENTIFIER_REGEX), z.unknown())).min(1).max(100),
});

export const s3RenameSchema = z.object({
  sourceKey: z.string().trim().min(1).max(400),
  targetKey: z.string().trim().min(1).max(400),
});

export const s3DeleteSchema = z.object({
  keys: z.array(z.string().trim().min(1).max(400)).min(1).max(200),
});

export const volumeDeleteSchema = z.object({
  fileNames: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
});

export const searchIndexSettingsPatchSchema = z.object({
  autoSyncEnabled: z.boolean(),
});

