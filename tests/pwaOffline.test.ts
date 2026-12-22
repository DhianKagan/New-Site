import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';

test('PWA and favicon assets (vector SVG + all scales) exist in public/', () => {
  const requiredAssets = [
    '../public/icon.svg',
    '../public/icon-maskable.svg',
    '../public/favicon.ico',
    '../public/favicon-16x16.png',
    '../public/favicon-32x32.png',
    '../public/favicon-48x48.png',
    '../public/apple-touch-icon.png',
    '../public/pwa-192x192.png',
    '../public/pwa-512x512.png',
    '../public/pwa-maskable-512x512.png',
  ];

  for (const rel of requiredAssets) {
    const url = new URL(rel, import.meta.url);
    assert.ok(existsSync(url), `Missing PWA asset: ${rel}`);
  }
});

test('vite.config.ts configures VitePWA manifest, critical precaching, and runtime catalog/asset caching', () => {
  const viteConfig = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
  assert.ok(viteConfig.includes("VitePWA("));
  assert.ok(viteConfig.includes("registerType: 'autoUpdate'"));
  assert.ok(viteConfig.includes("short_name: 'EnergoShop'"));
  assert.ok(viteConfig.includes("lang: 'uk'"));
  assert.ok(viteConfig.includes("display: 'standalone'"));
  assert.ok(viteConfig.includes("purpose: 'maskable'"));
  assert.ok(viteConfig.includes("type: 'image/svg+xml'"));
  assert.ok(viteConfig.includes("cacheName: 'api-catalog-cache'"));
  assert.ok(viteConfig.includes("cacheName: 'storefront-assets-cache'"));
  assert.ok(viteConfig.includes("navigateFallback: '/index.html'"));
  assert.ok(viteConfig.includes("enabled: process.env.VITE_PWA_DEV === 'true'"));
  assert.doesNotMatch(viteConfig, /globPatterns:\s*\[[\s\S]*?(logo_mark\.svg|pwa-192x192\.png|icon\.svg|favicon\.ico)/);
});

test('index.html, main.tsx, tsconfig.json, and App.tsx wire PWA registration, install button, and offline catalog fallbacks', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('apple-touch-icon.png'));
  assert.ok(html.includes('apple-mobile-web-app-capable'));
  assert.ok(html.includes('icon.svg'));
  assert.ok(html.includes('favicon-16x16.png'));
  assert.ok(html.includes('favicon-32x32.png'));
  assert.ok(html.includes('favicon-48x48.png'));
  assert.ok(html.includes('favicon.ico'));

  const tsconfig = readFileSync(new URL('../tsconfig.json', import.meta.url), 'utf8');
  assert.ok(tsconfig.includes('vite-plugin-pwa/client'));

  const mainTsx = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.ok(mainTsx.includes('virtual:pwa-register'));
  assert.ok(mainTsx.includes('registerSW'));

  const appTsx = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.ok(appTsx.includes('OFFLINE_CATALOG_STORAGE_KEY'));
  assert.ok(appTsx.includes('<PWAInstallButton'));
  assert.ok(appTsx.includes('<OfflineIndicator'));
});
