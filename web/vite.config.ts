import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const require = createRequire(import.meta.url);
const OCR_VERSION: string = require('tesseract.js/package.json').version;

/**
 * 글자 인식(유효기간 읽기)에 필요한 파일을 public/ocr/<버전>/에 복사한다. 저장소에는 넣지 않는다(.gitignore).
 * 버전을 주소에 넣어, 라이브러리를 올려도 폰에 남은 옛 파일과 섞이지 않게 한다.
 */
function ocrAssets(): Plugin {
  return {
    name: 'ocr-assets',
    buildStart() {
      const out = path.resolve(import.meta.dirname, 'public/ocr', OCR_VERSION);
      fs.mkdirSync(out, { recursive: true });
      const core = path.dirname(require.resolve('tesseract.js-core/package.json'));
      const files = [
        path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'dist/worker.min.js'),
        // 글자 인식에는 LSTM 판만 쓴다. 기기가 지원하는 것 하나만 내려받는다.
        path.join(core, 'tesseract-core-lstm.wasm.js'),
        path.join(core, 'tesseract-core-simd-lstm.wasm.js'),
        path.join(core, 'tesseract-core-relaxedsimd-lstm.wasm.js'),
        path.join(path.dirname(require.resolve('@tesseract.js-data/kor/package.json')), '4.0.0_best_int/kor.traineddata.gz'),
      ];
      for (const f of files) {
        const to = path.join(out, path.basename(f));
        if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(f).size) fs.copyFileSync(f, to);
      }
    },
  };
}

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
    ocrAssets(),
    react(),
    tailwindcss(),
    VitePWA({
      // 서비스 워커는 로그인 뒤 앱 안에서 직접 등록한다(계획서 5.3절).
      injectRegister: false,
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        // 앱 이름을 바꾸면 여기와 index.html, public/invite.html을 같이 바꾼다.
        name: 'TYMO',
        short_name: 'TYMO',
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
        navigateFallbackDenylist: [/^\/invite/, /^\/api\//, /^\/files\//, /^\/ocr\//],
        cleanupOutdatedCaches: true,
        // 푸시 받기와 알림 누르기(계획서 8.7절)
        importScripts: ['/push-sw.js'],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'app-chunks', expiration: { maxEntries: 60 } },
          },
          {
            // 글자 인식 파일(수 MB)은 한 번 받으면 다시 받지 않는다.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/ocr/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ocr', expiration: { maxEntries: 8 } },
          },
        ],
      },
    }),
  ],
  define: {
    __OCR_VERSION__: JSON.stringify(OCR_VERSION),
  },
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
