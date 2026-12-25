import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPkKey,
  buildPreviewUpdateSql,
  formatSqlBasic,
  formatSqlLiteral,
  isJsonLikeColumn,
  isLongTextColumn,
  parseJsonSafe,
  quoteIdent,
  valuesAreEquivalent,
} from '../src/components/crm/sql/sqlUtils.ts';

test('formatSqlLiteral escapes quotes and handles primitives', () => {
  assert.equal(formatSqlLiteral(null), 'NULL');
  assert.equal(formatSqlLiteral(undefined), 'NULL');
  assert.equal(formatSqlLiteral(42), '42');
  assert.equal(formatSqlLiteral(true), 'TRUE');
  assert.equal(formatSqlLiteral(false), 'FALSE');
  assert.equal(formatSqlLiteral("O'Reilly"), "'O''Reilly'");
  assert.equal(formatSqlLiteral({ a: 1 }), `'{"a":1}'`);
});

test('quoteIdent double-quotes and escapes internal double quotes', () => {
  assert.equal(quoteIdent('products'), '"products"');
  assert.equal(quoteIdent('bad"col'), '"bad""col"');
});

test('buildPreviewUpdateSql generates valid escaped PostgreSQL UPDATE preview', () => {
  const sql = buildPreviewUpdateSql('products', {
    pk: { id: 105 },
    updates: {
      title: "Deye SUN-10K 'Pro'",
      price: '2450',
      description_ru: null,
    },
    originals: {
      title: 'Deye SUN-10K',
      price: 2300,
      description_ru: 'Old',
    },
  });
  assert.equal(
    sql,
    'UPDATE "products"\nSET "title" = \'Deye SUN-10K \'\'Pro\'\'\',\n    "price" = \'2450\',\n    "description_ru" = NULL\nWHERE "id" = 105;',
  );
});

test('valuesAreEquivalent compares null, primitives, and JSON objects accurately', () => {
  assert.equal(valuesAreEquivalent(null, null), true);
  assert.equal(valuesAreEquivalent(undefined, null), true);
  assert.equal(valuesAreEquivalent('abc', null), false);
  assert.equal(valuesAreEquivalent(null, ''), false);
  assert.equal(valuesAreEquivalent(123, '123'), true);
  assert.equal(valuesAreEquivalent({ a: 1 }, '{"a":1}'), true);
  assert.equal(valuesAreEquivalent({ a: 1 }, '{"a":2}'), false);
});

test('parseJsonSafe parses objects, arrays, and valid JSON strings only', () => {
  assert.deepEqual(parseJsonSafe({ k: 'v' }), { ok: true, data: { k: 'v' } });
  assert.deepEqual(parseJsonSafe('[{"id":1}]'), { ok: true, data: [{ id: 1 }] });
  assert.deepEqual(parseJsonSafe('plain text'), { ok: false });
  assert.deepEqual(parseJsonSafe('{broken'), { ok: false });
  assert.deepEqual(parseJsonSafe(null), { ok: false });
});

test('formatSqlBasic breaks major clauses and preserves string literals untouched', () => {
  const formatted = formatSqlBasic(
    "select id, title from products where title like '%from where select%' and price > 0 order by id desc limit 10;",
  );
  assert.equal(
    formatted,
    "SELECT id, title\nFROM products\nWHERE title like '%from where select%' AND price > 0\nORDER BY id DESC\nLIMIT 10;",
  );
});

test('column helpers detect json and long text columns including description_ru', () => {
  assert.equal(isJsonLikeColumn({ name: 'specs_json', udtName: 'text' }), true);
  assert.equal(isJsonLikeColumn({ name: 'meta', udtName: 'jsonb' }), true);
  assert.equal(isJsonLikeColumn({ name: 'title', udtName: 'text' }), false);
  assert.equal(isLongTextColumn({ name: 'description_ru', udtName: 'text' }), true);
  assert.equal(isLongTextColumn({ name: 'price', udtName: 'numeric' }), false);
});

test('buildPkKey generates stable key for composite primary keys', () => {
  assert.equal(buildPkKey({ tenant: 'a', id: 7 }, ['tenant', 'id']), '["a",7]');
});
