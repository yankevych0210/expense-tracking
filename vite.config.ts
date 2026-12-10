import { type Connect, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };
import { MemoryStore, respond } from './api/sync.ts';

/** /api/sync в dev и preview — тот же код, что на Vercel, но с хранилищем в памяти */
function syncDevServer(): Plugin {
  const store = new MemoryStore();
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    if (!req.url?.startsWith('/api/sync')) return next();
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const request = new Request(`http://localhost${req.url}`, {
        method: req.method,
        headers: { 'content-type': 'application/json', ...(req.headers.origin ? { origin: req.headers.origin } : {}) },
        body: req.method === 'POST' ? Buffer.concat(chunks) : undefined
      });
      const response = await respond(request, store);
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(await response.text());
    });
  };
  return {
    name: 'kopilka-sync-dev',
    configureServer: server => void server.middlewares.use(handler),
    configurePreviewServer: server => void server.middlewares.use(handler)
  };
}

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    syncDevServer(),
    VitePWA({
      // в нативном приложении (Capacitor) service worker не нужен: файлы и так внутри приложения
      disable: mode === 'native',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Копилка — бюджет и расходы',
        short_name: 'Копилка',
        description: 'Планирование бюджета, учёт расходов и счетов. Работает офлайн.',
        lang: 'ru',
        start_url: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f4f6f5',
        theme_color: '#1f4a3d',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        importScripts: ['sw-notifications.js'],
        // Запросы к серверу синхронизации — всегда в сеть, не на index.html
        navigateFallbackDenylist: [/^\/api\//]
      }
    })
  ]
}));
