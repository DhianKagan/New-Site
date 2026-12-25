import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createSessionToken,
  isSameOriginOrCustomHeader,
  parseCookies,
  readCookieToken,
  serializeStaffSessionCookie,
  STAFF_SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../server/auth.ts';

test('parseCookies and readCookieToken safely decode staff session cookie', () => {
  const token = createSessionToken({
    userId: 7,
    name: 'Admin',
    login: 'admin',
    email: 'admin@example.com',
    role: 'admin',
    assigneeLabel: 'Admin',
  });
  const header = `other=1; ${STAFF_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; broken=%E0%A4%A`;
  const parsed = parseCookies(header);
  assert.equal(parsed.other, '1');
  assert.equal(parsed[STAFF_SESSION_COOKIE_NAME], token);
  assert.equal(parsed.broken, '%E0%A4%A');

  const extracted = readCookieToken({ headers: { cookie: header } }, STAFF_SESSION_COOKIE_NAME);
  assert.equal(extracted, token);
  assert.equal(verifySessionToken(extracted!)?.login, 'admin');
  assert.equal(readCookieToken({ headers: {} }, STAFF_SESSION_COOKIE_NAME), null);
});

test('serializeStaffSessionCookie emits HttpOnly, Secure, SameSite=None, Partitioned on HTTPS and SameSite=Lax on HTTP', () => {
  const httpsCookie = serializeStaffSessionCookie('tok.sig', { isHttps: true });
  assert.match(httpsCookie, /^ec_staff_session=tok\.sig;/);
  assert.match(httpsCookie, /Path=\//);
  assert.match(httpsCookie, /HttpOnly/);
  assert.match(httpsCookie, /Secure/);
  assert.match(httpsCookie, /SameSite=None/);
  assert.match(httpsCookie, /Partitioned/);
  assert.match(httpsCookie, /Max-Age=86400/);

  const httpCookie = serializeStaffSessionCookie('tok.sig', { isHttps: false });
  assert.match(httpCookie, /HttpOnly/);
  assert.match(httpCookie, /SameSite=Lax/);
  assert.doesNotMatch(httpCookie, /Secure/);
  assert.doesNotMatch(httpCookie, /Partitioned/);

  const clearCookie = serializeStaffSessionCookie('', { isHttps: true, maxAgeSec: 0 });
  assert.match(clearCookie, /Max-Age=0/);
  assert.match(clearCookie, /Partitioned/);
});

test('isSameOriginOrCustomHeader enforces CSRF origin protection cleanly', () => {
  assert.equal(
    isSameOriginOrCustomHeader({
      headers: { host: 'energocomfort.up.railway.app', origin: 'https://energocomfort.up.railway.app' },
    }),
    true,
  );
  assert.equal(
    isSameOriginOrCustomHeader({
      headers: {
        host: 'internal:3000',
        'x-forwarded-host': 'energocomfort.up.railway.app',
        origin: 'https://energocomfort.up.railway.app',
      },
    }),
    true,
  );
  assert.equal(
    isSameOriginOrCustomHeader({
      headers: { host: 'energocomfort.up.railway.app', origin: 'https://evil.example.com' },
    }),
    false,
  );
  assert.equal(
    isSameOriginOrCustomHeader({
      headers: { host: 'energocomfort.up.railway.app', 'x-requested-with': 'fetch' },
    }),
    true,
  );
  assert.equal(
    isSameOriginOrCustomHeader({
      headers: { host: 'energocomfort.up.railway.app' },
    }),
    false,
  );
});

test('server and App wire HttpOnly staff session persistence without localStorage tokens', () => {
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  assert.match(serverSrc, /app\.get\('\/api\/auth\/session', handleStaffSessionRestore\)/);
  assert.match(serverSrc, /app\.post\('\/api\/auth\/logout', handleStaffLogout\)/);
  assert.match(serverSrc, /setStaffSessionCookie\(req, res, token, isRequestHttps\(req\)\)/);
  assert.match(serverSrc, /clearStaffSessionCookie\(req, res, isRequestHttps\(req\)\)/);
  assert.match(serverSrc, /isSameOriginOrCustomHeader\(req\)/);

  assert.match(appSrc, /fetch\('\/api\/auth\/session'/);
  assert.match(appSrc, /fetch\('\/api\/auth\/logout'/);
  assert.match(appSrc, /!authSessionChecked/);
  assert.doesNotMatch(appSrc, /localStorage\.setItem\([^)]*adminToken/i);
  assert.doesNotMatch(appSrc, /sessionStorage\.setItem\([^)]*adminToken/i);
});
