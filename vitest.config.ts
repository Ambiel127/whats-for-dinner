import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * 两个测试环境，两个目的：
 * - `server`：node 环境，走 `app.inject()` 打完整 HTTP 链路，数据库一律在
 *   `os.tmpdir()` 里（绝不碰真实 DATA_DIR/BACKUP_DIR）。
 * - `web`：jsdom 环境，只打 `api.mock`，不发任何网络请求。
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/server/**/*.test.ts', 'src/shared/**/*.test.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['src/web/**/*.test.ts', 'src/web/**/*.test.tsx'],
          setupFiles: ['./src/web/test-setup.ts'],
        },
      },
    ],
  },
});
