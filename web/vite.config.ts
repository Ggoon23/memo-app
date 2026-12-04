import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const API_TARGET = `http://127.0.0.1:${process.env.PORT ?? 3000}`;

/** 운영에서는 Caddy가 /invite → invite.html로 돌려준다. 개발 서버에서도 같게 맞춘다. */
function inviteRewrite(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url === '/invite' || req.url?.startsWith('/invite?')) req.url = '/invite.html';
    next();
  };
  return {
    name: 'invite-rewrite',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  plugins: [
    inviteRewrite(),
    react(),
    tailwindcss(),
    VitePWA({
      // 서비스 워커는 로그인 뒤 앱 안에서 직접 등록한다(계획서 5.3절).
      injectRegister: false,
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        // 앱 이름은 미정(계획서 12장). 정해지면 여기와 index.html, invite.html을 바꾼다.
        name: '우리 메모',
        short_name: '메모',
        lang: 'ko',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#F6F4EF',
        background_color: '#F6F4EF',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 미리 받는 것은 앱 껍데기뿐. 나머지 화면 코드는 처음 쓸 때 받아 캐시한다.
        globPatterns: ['index.html', 'assets/index-*.{js,css}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/invite/, /^\/api\//, /^\/files\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'app-chunks', expiration: { maxEntries: 60 } },
          },
        ],
      },
    }),
  ],
  build: {
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/files': { target: API_TARGET, changeOrigin: false },
    },
  },
});
