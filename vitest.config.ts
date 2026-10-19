import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * 两个测试环境，两个目的：
 * - `server`：node 环境，走 `app.inject()` 打完整 HTTP 链路，数据库一律在
 *   `os.tmpdir()` 里（绝不碰真实 DATA_DIR/BACKUP_DIR）。
 * - `web`：jsdom 环境，只打 `api.mock`，不发任何网络请求。
 *
 * `maxWorkers` 必须限制，且必须 `isolate: false`：每个 fork 都会加载
 * better-sqlite3 原生模块（server）或 jsdom（web）。默认按 CPU 数起 worker
 * （本机 8 核 → 7 个），在内存紧张的机器上会以 Windows 原生异常
 * （exit code 134 / 0xC0000409）随机崩溃，而且崩的是哪个文件每次不同——
 * 看起来像测试失败，实际是资源耗尽。
 *
 * 只限并发不够：`isolate` 默认每个文件起一个新 worker，11 个文件就是 11 次
 * 进程 + 环境初始化，仍会崩。关掉 isolate 后 worker 被复用，同时把墙钟时间
 * 减半（41s → 19s）。共享模块状态在这里是安全的：`createTestContext` 每个
 * 测试文件都新建临时目录与独立 app，服务端代码没有模块级可变状态。
 */
export default defineConfig({
  test: {
    maxWorkers: 2,
    isolate: false,
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/server/**/*.test.ts', 'src/shared/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          // 与 server 不同：web 测试文件用 `vi.mock` 工厂各自构造 mock api，
          // 而 mock 注册表在 `isolate: false` 下按 worker 共享——两个文件
          // mock 同一个 `./lib` 时，后注册的会顶掉前一个，症状是另一个文件
          // 里「找不到 ApiRequestError」或拿到别人 `vi.fn()` 的 `undefined`。
          // web 侧没有原生模块，隔离的代价只是几秒。
          isolate: true,
          include: ['src/web/**/*.test.ts', 'src/web/**/*.test.tsx'],
          setupFiles: ['./src/web/test-setup.ts'],
        },
      },
    ],
  },
});
