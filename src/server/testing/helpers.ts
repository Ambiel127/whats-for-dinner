import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, type BuiltApp } from '../app.js';
import { loadEnv, type Env } from '../env.js';

/**
 * 测试夹具。数据库与备份目录一律在 `os.tmpdir()` 下，
 * 测试无法触碰真实数据卷。
 */

export type TestContext = {
  env: Env;
  root: string;
  /** 打开一个应用实例（每次调用都会新建，不要在同一个 context 里开两个）。 */
  build: (options?: { now?: () => Date; newId?: () => string }) => Promise<BuiltApp>;
  /** 关闭所有已打开的应用并删除临时目录。测试失败时也能安全调用。 */
  cleanup: () => Promise<void>;
};

export function createTestContext(
  overrides: Record<string, string> = {},
): TestContext {
  const root = mkdtempSync(join(tmpdir(), 'wfd-test-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    DATA_DIR: join(root, 'data'),
    BACKUP_DIR: join(root, 'backups'),
    APP_USERNAME: 'tester',
    APP_PASSWORD: 'secret-password',
    SESSION_TTL_DAYS: '7',
    LOG_LEVEL: 'silent',
    ...overrides,
  });

  // 记录打开过的实例，确保即使断言失败提前退出也能关掉数据库句柄
  // （否则 Windows 上临时目录删不掉，错误会级联覆盖真正的原因）。
  const opened: BuiltApp[] = [];

  return {
    env,
    root,
    build: async (options) => {
      const built = await buildApp({ env, ...(options === undefined ? {} : options) });
      opened.push(built);
      return built;
    },
    cleanup: async () => {
      for (const built of opened) {
        try {
          await built.app.close();
        } catch {
          // 已关闭或关闭失败都不应掩盖测试本身的失败。
        }
      }
      opened.length = 0;
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

export const TEST_USERNAME = 'tester';
export const TEST_PASSWORD = 'secret-password';

/** 从 `set-cookie` 里取出会话 cookie 的 `name=value` 片段，供后续请求复用。 */
export function sessionCookieFrom(response: {
  headers: Record<string, unknown>;
}): string {
  const raw = response.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw];
  const cookie = list.find((entry) => typeof entry === 'string' && entry.startsWith('wfd_session='));
  if (typeof cookie !== 'string') throw new Error('响应里没有 wfd_session cookie');
  const pair = cookie.split(';')[0];
  if (!pair) throw new Error('cookie 格式无法解析');
  return pair;
}

export async function loginCookie(
  app: BuiltApp['app'],
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
  });
  if (res.statusCode !== 200) {
    throw new Error(`登录失败：${res.statusCode} ${res.body}`);
  }
  return sessionCookieFrom(res);
}

/** 推进一个可变的假时钟。 */
export function createClock(start: Date) {
  let current = start;
  return {
    now: () => new Date(current),
    advanceDays: (days: number) => {
      current = new Date(current.getTime() + days * 24 * 60 * 60 * 1000);
    },
    current: () => new Date(current),
  };
}
