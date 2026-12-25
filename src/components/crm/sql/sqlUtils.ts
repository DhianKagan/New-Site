import type { DbColumnMeta } from '../../../types.ts';

export interface QueryHistoryItem {
  id: string;
  sql: string;
  durationMs: number;
  rowCount: number;
  command: string;
  ok: boolean;
  ranAt: string;
}

export interface StagedRowChange {
  pk: Record<string, unknown>;
  /** Column name -> new raw string value or null */
  updates: Record<string, string | null>;
  /** Column name -> original value before edit (for diff preview) */
  originals: Record<string, unknown>;
}

export const SQL_TEMPLATES: Array<{ label: string; sql: string }> = [
  {
    label: 'Останні 20 угод',
    sql: 'SELECT id, deal_number, type, stage, customer_name, phone, total_usd, assignee, created_at\nFROM deals\nORDER BY id DESC\nLIMIT 20;',
  },
  {
    label: 'Статистика каталогу',
    sql: 'SELECT cat, COUNT(*) AS total, SUM(CASE WHEN in_stock = 1 THEN 1 ELSE 0 END) AS in_stock_cnt, MIN(price) AS min_usd, MAX(price) AS max_usd\nFROM products\nGROUP BY cat\nORDER BY total DESC;',
  },
  {
    label: 'Товари з нульовою ціною',
    sql: 'SELECT id, sku, title, brand, cat, price\nFROM products\nWHERE price <= 0\nORDER BY title ASC;',
  },
  {
    label: 'Активні задачі',
    sql: "SELECT t.id, t.title, t.status, t.priority, t.assignee, t.due_date, d.deal_number\nFROM tasks t\nLEFT JOIN deals d ON d.id = t.deal_id\nWHERE t.status != 'done'\nORDER BY t.id DESC;",
  },
  {
    label: 'Налаштування (settings)',
    sql: "SELECT key, value, updated_at\nFROM settings\nWHERE key != 'admin_password_hash'\nORDER BY key ASC;",
  },
  {
    label: 'Розміри таблиць PG',
    sql: 'SELECT relname AS table_name, n_live_tup AS est_rows, pg_size_pretty(pg_total_relation_size(relid)) AS total_size\nFROM pg_stat_user_tables\nORDER BY pg_total_relation_size(relid) DESC;',
  },
];

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function formatCellPreview(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function isJsonLikeColumn(col: Pick<DbColumnMeta, 'name' | 'udtName'>): boolean {
  return col.name.endsWith('_json') || col.udtName === 'json' || col.udtName === 'jsonb';
}

export function isLongTextColumn(col: Pick<DbColumnMeta, 'name' | 'udtName'>): boolean {
  return (
    isJsonLikeColumn(col) ||
    [
      'description',
      'description_ru',
      'notes',
      'body',
      'task',
      'solution',
      'result',
      'stack',
      'component_stack',
      'value',
    ].includes(col.name)
  );
}

export function parseJsonSafe(value: unknown): { ok: true; data: unknown } | { ok: false } {
  if (value === null || value === undefined) return { ok: false };
  if (typeof value === 'object') return { ok: true, data: value };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return { ok: false };
  }
  try {
    return { ok: true, data: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

export function buildPkKey(row: Record<string, unknown>, pkCols: string[]): string {
  return JSON.stringify(pkCols.map((c) => row[c]));
}

export function extractPkObject(row: Record<string, unknown>, pkCols: string[]): Record<string, unknown> {
  const pk: Record<string, unknown> = {};
  for (const c of pkCols) pk[c] = row[c];
  return pk;
}

export function valuesAreEquivalent(original: unknown, edited: string | null): boolean {
  if (edited === null) {
    return original === null || original === undefined;
  }
  if (original === null || original === undefined) return false;
  if (typeof original === 'object') {
    return JSON.stringify(original) === edited;
  }
  return String(original) === edited;
}

export function formatSqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `'${str.replace(/'/g, "''")}'`;
}

export function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

export function buildPreviewUpdateSql(tableName: string, change: StagedRowChange): string {
  const setClauses = Object.entries(change.updates).map(
    ([col, val]) => `${quoteIdent(col)} = ${formatSqlLiteral(val)}`,
  );
  const whereClauses = Object.entries(change.pk).map(
    ([col, val]) => `${quoteIdent(col)} = ${formatSqlLiteral(val)}`,
  );
  return `UPDATE ${quoteIdent(tableName)}\nSET ${setClauses.join(',\n    ')}\nWHERE ${whereClauses.join(' AND ')};`;
}

const MAJOR_SQL_KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'FULL JOIN',
  'CROSS JOIN',
  'JOIN',
  'GROUP BY',
  'HAVING',
  'ORDER BY',
  'LIMIT',
  'OFFSET',
  'SET',
  'VALUES',
  'RETURNING',
  'UNION ALL',
  'UNION',
];

/**
 * Lightweight SQL formatter for the editor toolbar and Ctrl+Shift+F.
 * Preserves string literals untouched while uppercasing and breaking major clauses onto lines.
 */
export function formatSqlBasic(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const strings: string[] = [];
  let tokenized = trimmed.replace(/'(?:''|[^'])*'/g, (m) => {
    const idx = strings.push(m) - 1;
    return `__STR_${idx}__`;
  });
  tokenized = tokenized.replace(/\s+/g, ' ').trim();
  for (const kw of MAJOR_SQL_KEYWORDS) {
    const re = new RegExp(`\\s+\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'gi');
    tokenized = tokenized.replace(re, `\n${kw}`);
  }
  tokenized = tokenized
    .replace(/\bselect\b/gi, 'SELECT')
    .replace(/\bdistinct\b/gi, 'DISTINCT')
    .replace(/\bas\b/gi, 'AS')
    .replace(/\band\b/gi, 'AND')
    .replace(/\bor\b/gi, 'OR')
    .replace(/\basc\b/gi, 'ASC')
    .replace(/\bdesc\b/gi, 'DESC')
    .replace(/\bnull\b/gi, 'NULL')
    .replace(/\bfrom\b/gi, 'FROM')
    .replace(/\bwhere\b/gi, 'WHERE');
  tokenized = tokenized.replace(/__STR_(\d+)__/g, (_, idx) => strings[Number(idx)] ?? '');
  return tokenized.trim();
}

export function exportRowsToFile(
  rows: Array<Record<string, unknown>>,
  columns: string[],
  format: 'csv' | 'json',
  filenameBase: string,
): void {
  let content = '';
  let mime = 'application/json; charset=utf-8';
  if (format === 'json') {
    content = JSON.stringify(rows, null, 2);
  } else {
    mime = 'text/csv; charset=utf-8';
    const head = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(',');
    const body = rows.map((r) =>
      columns.map((c) => `"${formatCellPreview(r[c]).replace(/"/g, '""')}"`).join(','),
    );
    content = `\uFEFF${[head, ...body].join('\n')}`;
  }
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenameBase}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}
