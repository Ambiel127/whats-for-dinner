import { afterEach, describe, expect, it } from 'vitest';
import { listMigrations } from '../../db/migrate.js';
import {
  createClock,
  createTestContext,
  loginCookie,
  sessionCookieFrom,
  TEST_PASSWORD,
  TEST_USERNAME,
  type TestContext,
} from '../../testing/helpers.js';

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

const START = new Date('2026-10-14T08:00:00.000Z');

describe('登录与会话', () => {
  it('凭据正确时下发 HttpOnly 会话 cookie', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'authenticated', username: TEST_USERNAME });

    const raw = res.headers['set-cookie'];
    const cookie = Array.isArray(raw) ? raw.join(';') : String(raw);
    expect(cookie).toContain('wfd_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    // NODE_ENV=test 时不是生产，因此不加 Secure：本地 http 开发才能登录。
    expect(cookie).not.toContain('Secure');

  });

  it('生产环境下 cookie 带 Secure 标记', async () => {
    ctx = createTestContext({ NODE_ENV: 'production' });
    const { app } = await ctx.build();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
    });

    const raw = res.headers['set-cookie'];
    const cookie = Array.isArray(raw) ? raw.join(';') : String(raw);
    expect(cookie).toContain('Secure');

  });

  it('凭据错误时返回 401，且不回显提交内容', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: 'wrong-password' },
    });

    expect(res.statusCode).toBe(401);
    const body = res.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('unauthorized');
    expect(body.error.message).toBe('用户名或密码不正确');
    expect(res.body).not.toContain('wrong-password');

  });

  it('请求体格式不合法时返回 validation_failed 信封', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: '' },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('validation_failed');
    expect(body.error.message).toBe('请输入用户名和密码');

  });

  it('有效活动会滑动续期', async () => {
    ctx = createTestContext();
    const clock = createClock(START);
    const { app } = await ctx.build({ now: clock.now });

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
    });
    const cookie = sessionCookieFrom(login);
    const firstExpiry = login.json<{ expiresAt: string }>().expiresAt;

    // 6 天后有一次主动操作。
    clock.advanceDays(6);
    const touch = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie },
    });
    expect(touch.statusCode).toBe(200);

    const newExpiry = touch.json<{ expiresAt: string }>().expiresAt;
    expect(new Date(newExpiry).getTime()).toBeGreaterThan(new Date(firstExpiry).getTime());
    // 没有固定最长有效期：续期后的过期时间始终是「当时 + TTL」。
    expect(new Date(newExpiry).getTime()).toBe(clock.current().getTime() + 7 * 86_400_000);

  });

  it('滑动续期同时重新下发带完整 Max-Age 的会话 cookie', async () => {
    ctx = createTestContext();
    const clock = createClock(START);
    const { app } = await ctx.build({ now: clock.now });

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
    });
    const cookie = sessionCookieFrom(login);

    // 浏览器端的 Max-Age 必须随数据库里的 expires_at 一起滑动，否则即使每天
    // 使用，cookie 仍会在首次下发的第 7 天被浏览器删除。这里断言响应头本身，
    // 而不只是响应体里的 expiresAt —— 后者正是这个 bug 漏掉的地方。
    clock.advanceDays(6);
    const touch = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie },
    });
    expect(touch.statusCode).toBe(200);

    const raw = touch.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : [raw];
    const renewed = list.filter(
      (entry) => typeof entry === 'string' && entry.startsWith('wfd_session='),
    );
    expect(renewed).toHaveLength(1);
    expect(renewed[0]).toContain('Max-Age=604800');

  });

  it('退出时清空 cookie，而不是续期', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logout.statusCode).toBe(200);

    const raw = logout.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : [raw];
    const sessionCookies = list.filter(
      (entry) => typeof entry === 'string' && entry.startsWith('wfd_session='),
    );
    // 只能有一个 Set-Cookie：清空。插件不得在 logout 路径上再补一个续期 cookie。
    expect(sessionCookies).toHaveLength(1);
    expect(sessionCookies[0]).toContain('Max-Age=0');

  });

  it('请求体不是合法 JSON 时返回 400 信封，且不回显解析器消息', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{bad json',
    });

    expect(res.statusCode).toBe(400);
    const body = res.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('validation_failed');
    expect(body.error.message).toBe('请求内容格式不正确，请检查后重试');
    // 解析器的原始消息（含位置等内部细节）绝不能出现在响应里。
    expect(res.body).not.toContain('Unexpected');
    expect(res.body).not.toContain('position');

  });

  it('未知的 /api/* 路由返回统一错误信封，而不是 Fastify 默认形状', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await app.inject({ method: 'GET', url: '/api/nope', headers: { cookie } });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: 'not_found', message: '找不到这条记录' },
    });

  });

  it('空闲超过 TTL 后过期，且此时不再续期', async () => {
    ctx = createTestContext();
    const clock = createClock(START);
    const { app } = await ctx.build({ now: clock.now });

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: TEST_USERNAME, password: TEST_PASSWORD },
    });
    const cookie = sessionCookieFrom(login);

    // 连续 7 天无活动 —— 注意没有任何后台请求来「保活」会话。
    clock.advanceDays(7);
    clock.advanceDays(1);

    const session = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ status: 'anonymous', username: null, expiresAt: null });

    const inventory = await app.inject({
      method: 'GET',
      url: '/api/inventory',
      headers: { cookie },
    });
    expect(inventory.statusCode).toBe(401);

  });

  it('退出后原 cookie 立即失效', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json()).toEqual({ status: 'anonymous', username: null, expiresAt: null });

    const after = await app.inject({
      method: 'GET',
      url: '/api/inventory',
      headers: { cookie },
    });
    expect(after.statusCode).toBe(401);

  });

  it('数据库里存的是 token 摘要，而不是 token 本身', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);
    const token = cookie.slice('wfd_session='.length);

    const rows = db.prepare('SELECT id FROM sessions').all() as { id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(token);
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{64}$/);

  });

  it('未登录访问所有受保护的 /api/* 都返回 401', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const requests = [
      { method: 'GET' as const, url: '/api/inventory' },
      { method: 'POST' as const, url: '/api/inventory', payload: { displayName: 'x', quantity: 1, unit: '个' } },
      { method: 'POST' as const, url: '/api/recommend', payload: { mode: 'expiring' } },
      { method: 'GET' as const, url: '/api/consumption' },
    ];

    for (const request of requests) {
      const res = await app.inject(request);
      expect(res.statusCode, `${request.method} ${request.url}`).toBe(401);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('unauthorized');
    }

  });

  it('/api/health 无需登录，并报告迁移版本', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({ method: 'GET', url: '/api/health' });

    expect(res.statusCode).toBe(200);
    // 不写死版本号：新增迁移不应让这条断言变成噪声。
    const latestMigration = listMigrations().at(-1)?.version;
    expect(res.json()).toMatchObject({ status: 'ok', migrationVersion: latestMigration });

  });
});
