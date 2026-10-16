import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * 两个测试环境，两个目的：
 * - `server`：node 环境，走 `app.inject()` 打完整 HTTP 链路，数据库一律在
 *   `os.tmpdir()` 里（绝不碰真实 DATA_DIR/BACKUP_DIR）。
 * - `web`：jsdom 环境，只打 `api.mock`，不发任何网络请求。
 *
 * `maxWorkers` 必须限制：每个 fork 都会加载 better-sqlite3 原生模块（server）
 * 或 jsdom（web）。默认按 CPU 数起 worker（本机 8 核 → 7 个），在内存紧张的
 * 机器上会以 Windows 原生异常（exit code 134 / 0xC0000409）随机崩溃，而且
 * 崩的是哪个文件每次不同——看起来像测试失败，实际是资源耗尽。限制并发后
 * `npm test` 才是可靠的门禁。
 */
export default defineConfig({
  test: {
    maxWorkers: 2,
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
