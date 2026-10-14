import { afterEach, describe, expect, it } from 'vitest';
import {
  createTestContext,
  loginCookie,
  type TestContext,
} from '../../testing/helpers.js';

/**
 * 「数量 > 0 的过滤发生在 SQL 里」和「无到期日排在最后」。
 * 后者容易出错：SQLite 默认把 NULL 排在最前。
 */

import type { FastifyInstance } from 'fastify';

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

async function seed(app: FastifyInstance, cookie: string) {
  const rows = [
    { displayName: '无到期日商品', quantity: 2, unit: '个' },
    { displayName: '晚到期商品', quantity: 3, unit: '个', expiryDate: '2026-12-31' },
    { displayName: '早到期商品', quantity: 1, unit: '个', expiryDate: '2026-10-01' },
    { displayName: '已过期商品', quantity: 1, unit: '盒', expiryDate: '2026-01-01' },
    { displayName: '已归零商品', quantity: 1, unit: '颗' },
  ];

  const created: string[] = [];
  for (const row of rows) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: row,
    });
    expect(res.statusCode).toBe(201);
    created.push(res.json<{ id: string }>().id);
  }
  return created;
}

describe('GET /api/inventory', () => {
  it('隐藏数量为 0 的行，并把无到期日的排到最后', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    await seed(app, cookie);

    // 把「已归零商品」扣到 0 —— 直接改库，模拟 M4 的扣减结果。
    db.prepare('UPDATE inventory_items SET quantity = 0 WHERE display_name = ?').run(
      '已归零商品',
    );

    const res = await app.inject({ method: 'GET', url: '/api/inventory', headers: { cookie } });
    expect(res.statusCode).toBe(200);

    const names = res
      .json<{ items: { displayName: string }[] }>()
      .items.map((item) => item.displayName);

    expect(names).toEqual([
      '已过期商品', // 2026-01-01 —— 过期不删除、不隐藏，只是按日期升序
      '早到期商品', // 2026-10-01
      '晚到期商品', // 2026-12-31
      '无到期日商品', // NULL 必须排在最后
    ]);
    expect(names).not.toContain('已归零商品');
  });

  it('未登录访问返回 401 与统一错误信封', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({ method: 'GET', url: '/api/inventory' });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: 'unauthorized', message: '登录已过期，请重新登录' },
    });
  });
});
