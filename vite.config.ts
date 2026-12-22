import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {compression} from 'vite-plugin-compression2';
import {VitePWA} from 'vite-plugin-pwa';

const projectDir = import.meta.dirname;

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon-16x16.png',
          'favicon-32x32.png',
          'favicon-48x48.png',
          'apple-touch-icon.png',
          'assets/energocomfort/logo_mark.svg',
        ],
        manifest: {
          id: '/',
          lang: 'uk',
          name: 'Energo Comfort — СЕС та резервне живлення',
          short_name: 'EnergoShop',
          description:
            'Каталог інверторів, АКБ LiFePO4, сонячних панелей та готових систем резервного живлення в Одесі.',
          theme_color: '#0d1f33',
          background_color: '#081421',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
            {
              src: '/icon-maskable.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'maskable',
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          globPatterns: [
            'index.html',
            'assets/index-*.{js,css}',
            'assets/react-vendor-*.js',
            'assets/icons-vendor-*.js',
          ],
          globIgnores: [
            '**/*.br',
            '**/*.gz',
            'assets/aistudio/**',
            'assets/products/**',
            '**/*.webp',
            '**/*three-vendor*',
            '**/*CrmView*',
            '**/*ClientCabinetView*',
            '**/*table-vendor*',
            '**/*refine-vendor*',
            '**/*radix-vendor*',
            '**/*drizzle-vendor*',
            '**/*validation-vendor*',
            '**/*firebase-vendor*',
          ],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/uploads\//,
            /^\/sitemap\.xml$/,
            /^\/robots\.txt$/,
            /^\/feed\.xml$/,
            /^\/products\.xml$/,
            /^\/llms(?:-full)?\.txt$/,
            /^\/ai-catalog\.json$/,
            /^\/\.well-known\//,
          ],
          runtimeCaching: [
            {
              urlPattern: /^\/assets\/.*\.js$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'lazy-js-chunks-cache',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                  purgeOnQuotaError: true,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/api\/(?:catalog|projects|public\/exchange-rate|public\/config)(?:\/.*|\?.*)?$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-catalog-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 24,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                  purgeOnQuotaError: true,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/(?:assets|uploads)\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'storefront-assets-cache',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                  purgeOnQuotaError: true,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/fonts\/.*\.woff2$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'local-fonts-cache',
                expiration: {
                  maxEntries: 32,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                  purgeOnQuotaError: true,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.VITE_PWA_DEV === 'true',
          type: 'module',
          navigateFallback: '/index.html',
        },
      }),
      // Pre-compress JS, CSS, HTML, SVG, JSON, and manifest assets to .br (Brotli) and .gz (Gzip)
      compression({
        algorithms: ['brotliCompress', 'gzip'],
        threshold: 1024,
        exclude: [/\.(png|jpe?g|webp|gif|ico|woff2?|mp4|webm|br|gz)$/i],
        deleteOriginalAssets: false,
        skipIfLargerOrEqual: true,
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(projectDir, 'dist');
          const srcAssets = path.resolve(projectDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Exclude unreferenced dev media (assets/aistudio) and duplicate raster originals
      // that already have .webp siblings inside dist/ without deleting public/ sources.
      {
        name: 'prune-unused-dist-media',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(projectDir, 'dist');
          const distAistudio = path.join(distDir, 'assets', 'aistudio');
          if (fs.existsSync(distAistudio)) {
            fs.rmSync(distAistudio, {recursive: true, force: true});
          }
          const keepOriginals = new Set(['energocomfort/sto_110kw.jpg']);
          for (const subDir of ['energocomfort', 'products', 'brands']) {
            const targetDir = path.join(distDir, 'assets', subDir);
            if (!fs.existsSync(targetDir)) continue;
            for (const entry of fs.readdirSync(targetDir)) {
              if (!/\.(png|jpe?g)$/i.test(entry) || keepOriginals.has(`${subDir}/${entry}`)) continue;
              const webpSibling = path.join(targetDir, `${entry}.webp`);
              if (fs.existsSync(webpSibling)) {
                fs.rmSync(path.join(targetDir, entry), {force: true});
              }
            }
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(projectDir, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'three',
        'three/addons/controls/OrbitControls.js',
        'three/addons/environments/RoomEnvironment.js',
        'lucide-react',
        '@radix-ui/react-dialog',
        '@radix-ui/react-slot',
        '@tanstack/react-table',
        'class-variance-authority',
        'clsx',
        'tailwind-merge',
        'firebase/app',
        'firebase/auth',
      ],
    },
    build: {
      target: 'esnext',
      minify: 'esbuild' as const,
      cssMinify: 'esbuild' as const,
      chunkSizeWarningLimit: 700,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react-vendor',
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 40,
              },
              {
                name: 'three-vendor',
                test: /[\\/]node_modules[\\/]three[\\/]/,
                priority: 35,
              },
              {
                name: 'drizzle-vendor',
                test: /[\\/]node_modules[\\/]drizzle-orm[\\/]/,
                priority: 32,
              },
              {
                name: 'firebase-vendor',
                test: /[\\/]node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 30,
              },
              {
                name: 'refine-vendor',
                test: /[\\/]node_modules[\\/]@refinedev[\\/]/,
                priority: 25,
              },
              {
                name: 'table-vendor',
                test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
                priority: 22,
              },
              {
                name: 'radix-vendor',
                test: /[\\/]node_modules[\\/](@radix-ui|class-variance-authority|clsx|tailwind-merge)[\\/]/,
                priority: 18,
              },
              {
                name: 'validation-vendor',
                test: /[\\/]node_modules[\\/]zod[\\/]/,
                priority: 14,
              },
              {
                name: 'icons-vendor',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
