import { afterEach, expect, it, vi } from 'vitest';
import { createTestContext, loginCookie, TEST_USERNAME, TEST_PASSWORD, type TestContext } from '../../testing/helpers.js';
import * as inventory from '../inventory/service.js';
import * as auth from './service.js';

let ctx: TestContext | undefined;
afterEach(async () => { vi.restoreAllMocks(); await ctx?.cleanup(); ctx = undefined; });

it('normal and encoded API reads/writes never reach anonymous handlers or change the database', async () => {
  ctx = createTestContext();
  const { app, db } = await ctx.build();
  const handler = vi.spyOn(inventory, 'createInventoryItem');
  const before = db.serialize();
  for (const prefix of ['/api', '/%61pi', '/a%70i']) {
    for (const path of ['/inventory', '/ingredients', '/recipes', '/consumption', '/recommend', '/unknown']) {
      for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const) {
        const res = await app.inject({ method, url: `${prefix}${path}`, ...(method === 'GET' ? {} : { payload: { displayName: 'test', quantity: 1, unit: '个' } }) });
        expect(res.statusCode, `${method} ${prefix}${path}`).toBe(401);
        expect(res.json()).toMatchObject({ error: { code: 'unauthorized' } });
        expect(res.headers['set-cookie']).toBeUndefined();
      }
    }
  }
  expect(handler).not.toHaveBeenCalled();
  expect(db.serialize().equals(before)).toBe(true);
  for (const url of ['/api/%', '/%zzpi/inventory', '/api%2Finventory', '/%2561pi/inventory']) {
    const res = await app.inject(url);
    expect([400, 401, 404]).toContain(res.statusCode);
  }
}, 20000);

it('public routes stay public, encoded logout only clears cookie, authenticated catch-all is JSON 404', async () => {
  ctx = createTestContext();
  const { app } = await ctx.build();
  for (const prefix of ['/api', '/%61pi']) {
    expect((await app.inject(`${prefix}/health`)).statusCode).toBe(200);
    expect((await app.inject(`${prefix}/auth/session`)).json()).toMatchObject({ status: 'anonymous' });
    expect((await app.inject({ method: 'POST', url: `${prefix}/auth/logout` })).statusCode).toBe(200);
    const login = await app.inject({ method: 'POST', url: `${prefix}/auth/login`, payload: { username: TEST_USERNAME, password: TEST_PASSWORD } });
    expect(login.statusCode).toBe(200);
    const cookie = String(login.headers['set-cookie']).split(';')[0] ?? '';
    expect((await app.inject({ url: `${prefix}/inventory`, headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ url: `${prefix}/unknown`, headers: { cookie } })).statusCode).toBe(404);
    const logout = await app.inject({ method: 'POST', url: `${prefix}/auth/logout`, headers: { cookie } });
    expect(logout.statusCode).toBe(200);
    expect(Array.isArray(logout.headers['set-cookie'])).toBe(false);
    expect(logout.headers['set-cookie']).toContain('Max-Age=0');
    expect((await app.inject({ url: '/api/inventory', headers: { cookie } })).statusCode).toBe(401);
  }
});

it('login window is bounded, concurrent-safe, shared across sources, recoverable and does not lock sessions', async () => {
  ctx = createTestContext();
  let time = Date.parse('2026-10-14T00:00:00Z');
  const { app, db } = await ctx.build({ now: () => new Date(time) });
  const cookie = await loginCookie(app);
  // 路由未进入 login 服务，因而格式错误也不可能触发凭据校验。
  const login = vi.spyOn(auth, 'login');
  const attempt = (password = 'wrong') => app.inject({ method: 'POST', url: '/%61pi/auth/login', headers: { 'x-forwarded-for': `192.0.2.${Math.floor(Math.random() * 100)}` }, payload: { username: TEST_USERNAME, password } });
  for (let i = 0; i < 15; i++) {
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} })).statusCode).toBe(400);
  }
  expect(login).not.toHaveBeenCalled();
  const responses = await Promise.all(Array.from({ length: 25 }, () => attempt()));
  expect(responses.filter((r) => r.statusCode === 401)).toHaveLength(10);
  expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(15);
  for (const r of responses) expect(r.headers['set-cookie']).toBeUndefined();
  expect(responses[24]?.headers['retry-after']).toBe('600');
  expect((await attempt(TEST_PASSWORD)).statusCode).toBe(429);
  expect((await app.inject({ url: '/api/inventory', headers: { cookie } })).statusCode).toBe(200);
  expect(db.prepare('SELECT * FROM sessions').all()).toHaveLength(1);
  time += 598999;
  expect((await attempt()).headers['retry-after']).toBe('2');
  time += 1000;
  expect((await attempt()).headers['retry-after']).toBe('1');
  time += 1;
  expect((await attempt(TEST_PASSWORD)).statusCode).toBe(200);
  // Success before the threshold clears earlier failures.
  for (let i = 0; i < 9; i++) expect((await attempt()).statusCode).toBe(401);
  expect((await attempt(TEST_PASSWORD)).statusCode).toBe(200);
  for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401);
  time += 600000;
  expect((await attempt(TEST_PASSWORD)).statusCode).toBe(200);
});

it('every registered protected route, including dynamic writes, is guarded by matched identity', async () => {
  ctx = createTestContext();
  const { app, db } = await ctx.build();
  const before = db.serialize();
  const routes = [
    ['GET', '/api/inventory'], ['POST', '/api/inventory'],
    ['PATCH', '/api/inventory/:id'], ['DELETE', '/api/inventory/:id'],
    ['GET', '/api/ingredients'], ['POST', '/api/ingredients'],
    ['PATCH', '/api/ingredients/:id'], ['DELETE', '/api/ingredients/:id'],
    ['GET', '/api/recipes'], ['GET', '/api/recipes/:id'],
    ['POST', '/api/recipes'], ['POST', '/api/recipes/import'],
    ['POST', '/api/consumption'], ['POST', '/api/consumption/:id/undo'],
    ['GET', '/api/consumption/history'], ['GET', '/api/recommend'],
  ] as const;
  for (const [method, route] of routes) {
    // Verify the real registration exists, rather than accidentally testing only the catch-all.
    expect(app.hasRoute({ method, url: route }), route).toBe(true);
    for (const prefix of ['/api', '/%61pi']) {
      const url = route.replace('/api', prefix).replace(':id', 'fixture-id');
      const response = await app.inject({ method, url });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  }
  expect(db.serialize().equals(before)).toBe(true);
});

it('encoded login never renews the incoming cookie on failures and emits only the new cookie on success', async () => {
  ctx = createTestContext();
  const { app } = await ctx.build();
  const cookie = await loginCookie(app);
  const attempt = (password: string) => app.inject({
    method: 'POST', url: '/%61pi/auth/%6cogin', headers: { cookie },
    payload: { username: TEST_USERNAME, password },
  });
  const success = await attempt(TEST_PASSWORD);
  expect(success.statusCode).toBe(200);
  expect(typeof success.headers['set-cookie']).toBe('string');
  expect(success.headers['set-cookie']).not.toContain(cookie);
  for (let i = 0; i < 10; i++) {
    const failure = await attempt('wrong');
    expect(failure.statusCode).toBe(401);
    expect(failure.headers['set-cookie']).toBeUndefined();
  }
  const rejected = await attempt(TEST_PASSWORD);
  expect(rejected.statusCode).toBe(429);
  expect(rejected.json()).toMatchObject({ error: { code: 'rate_limited' } });
  expect(rejected.headers['set-cookie']).toBeUndefined();
  expect((await app.inject({ url: '/api/auth/session', headers: { cookie } })).statusCode).toBe(200);
});

it('only expired failures leave the sliding window; rejected requests do not extend it; reopening resets it', async () => {
  ctx = createTestContext();
  let time = Date.parse('2026-10-14T00:00:00Z');
  const { app } = await ctx.build({ now: () => new Date(time) });
  const attempt = () => app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: TEST_USERNAME, password: 'wrong' } });
  expect((await attempt()).statusCode).toBe(401);
  time += 1000;
  for (let i = 0; i < 9; i++) expect((await attempt()).statusCode).toBe(401);
  expect((await attempt()).statusCode).toBe(429);
  time += 599000;
  expect((await attempt()).statusCode).toBe(401); // Only the first failure expired.
  const rejected = await attempt();
  expect(rejected.statusCode).toBe(429);
  expect(rejected.headers['retry-after']).toBe('1');
  time += 1000;
  for (let i = 0; i < 9; i++) expect((await attempt()).statusCode).toBe(401);
  expect((await attempt()).statusCode).toBe(429);
  await app.close();
  const reopened = await ctx.build({ now: () => new Date(time) });
  expect((await reopened.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: TEST_USERNAME, password: TEST_PASSWORD } })).statusCode).toBe(200);
});
