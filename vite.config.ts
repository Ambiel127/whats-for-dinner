import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(repoRoot, 'src/web');

/**
 * 前端构建。开发时 Vite 代理 `/api` 到 Fastify，使浏览器只看到
 * 一个源（cookie 行为与生产一致）；生产时由 Fastify 托管 `dist/web`。
 */
export default defineConfig({
  root: webRoot,

  // 环境变量统一放仓库根目录的 `.env`；不设 envDir 时 vite 会在 root
  // （src/web）下找，导致 APP_*/VITE_* 全部读不到。
  envDir: repoRoot,

  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: '今晚吃啥',
        short_name: '今晚吃啥',
        description: '根据现有食材推荐今晚吃什么',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#EDEDEB',
        theme_color: '#EDEDEB',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        // 只预缓存应用外壳与静态资源。
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallback: '/index.html',
        // `/api/` 永远不走 SPA 回退——否则接口错误会返回 HTML。
        navigateFallbackDenylist: [/^\/api\//],
        // 显式留空：不缓存任何 API 响应。
        // 缓存过的库存数字会直接产生错误的推荐。
        runtimeCaching: [],
      },
      devOptions: { enabled: false },
    }),
  ],

  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },

  build: {
    outDir: resolve(repoRoot, 'dist/web'),
    emptyOutDir: true,
    sourcemap: true,
  },
});
