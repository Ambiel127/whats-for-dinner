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

describe('POST /api/inventory 与常用食材的关联', () => {
  it('首次录入新商品名时自动产生一条常用食材并关联上', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '西兰花', quantity: 1, unit: '个' },
    });

    expect(res.statusCode).toBe(201);
    const item = res.json<{ ingredientId: string | null }>();
    expect(item.ingredientId).not.toBeNull();

    const ingredients = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });
    expect(ingredients.json<{ name: string }[]>()).toEqual([
      expect.objectContaining({ name: '西兰花' }),
    ]);
  });

  it('再次录入同名商品复用同一条常用食材，不产生重复条目', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const first = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '西兰花', quantity: 1, unit: '个' },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '西兰花', quantity: 2, unit: '个', expiryDate: '2026-11-01' },
    });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);

    const firstId = first.json<{ id: string; ingredientId: string | null }>();
    const secondId = second.json<{ id: string; ingredientId: string | null }>();

    // 同食材不同批次各自一行，但指向同一条常用食材。
    expect(secondId.id).not.toBe(firstId.id);
    expect(secondId.ingredientId).toBe(firstId.ingredientId);

    const ingredients = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });
    expect(ingredients.json<unknown[]>()).toHaveLength(1);
  });

  it('全角/空白差异视为同一条常用食材', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const first = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '牛奶(全脂)', quantity: 1, unit: '盒' },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '  牛奶（全脂） ', quantity: 1, unit: '盒' },
    });

    const firstId = first.json<{ ingredientId: string | null }>();
    const secondId = second.json<{ ingredientId: string | null }>();
    expect(secondId.ingredientId).toBe(firstId.ingredientId);

    const ingredients = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });
    expect(ingredients.json<unknown[]>()).toHaveLength(1);
  });
});

describe('PATCH /api/inventory/:id', () => {
  async function createOne(
    app: FastifyInstance,
    cookie: string,
    payload: Record<string, unknown>,
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>();
  }

  it('手动更正数量是纯 UPDATE，不写任何事件', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 2,
      unit: '个',
    });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: { quantity: 5 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: item.id, quantity: 5 });

    // 关键断言：更正不产生调整流水（design.md §4.1 不变量 1）。
    const events = db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get() as { n: number };
    expect(events.n).toBe(0);
  });

  it('手动更正不改写既有的扣减/撤销记录', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 2,
      unit: '个',
    });

    // 直接写一条扣减 + 一条撤销，模拟 M4 的结果（M2 还没有扣减接口）。
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, recipe_source, recipe_title, status, reverses_event_id, occurred_at)
       VALUES ('e1', 'r1', 'local', '蒜蓉西兰花', 'applied', NULL, '2026-10-14T00:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO consumption_event_items (event_id, inventory_item_id, quantity, unit)
       VALUES ('e1', ?, 1, '个')`,
    ).run(item.id);
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, recipe_source, recipe_title, status, reverses_event_id, occurred_at)
       VALUES ('e2', 'r1', 'local', '蒜蓉西兰花', 'undone', 'e1', '2026-10-14T01:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO consumption_event_items (event_id, inventory_item_id, quantity, unit)
       VALUES ('e2', ?, 1, '个')`,
    ).run(item.id);

    const eventsBefore = db
      .prepare('SELECT * FROM consumption_events ORDER BY id')
      .all();
    const eventItemsBefore = db
      .prepare('SELECT * FROM consumption_event_items ORDER BY event_id, inventory_item_id')
      .all();

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: { quantity: 5 },
    });
    expect(res.statusCode).toBe(200);

    // 历史是事实，手动更正只改当前值，一个字都不能动（design.md §4.1 不变量 1）。
    expect(db.prepare('SELECT * FROM consumption_events ORDER BY id').all()).toEqual(
      eventsBefore,
    );
    expect(
      db
        .prepare('SELECT * FROM consumption_event_items ORDER BY event_id, inventory_item_id')
        .all(),
    ).toEqual(eventItemsBefore);
  });

  it('数量改成 0 后从列表隐藏，但行仍在且历史不受影响', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 2,
      unit: '个',
    });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: { quantity: 0 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ quantity: 0 });

    const list = await app.inject({ method: 'GET', url: '/api/inventory', headers: { cookie } });
    expect(list.json<{ items: unknown[] }>().items).toHaveLength(0);

    // 行没有被删除，只是不参与当前列表。
    const row = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(item.id);
    expect(row).toEqual({ quantity: 0 });
  });

  it('expiryDate 传 null 表示清除到期日', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 1,
      unit: '个',
      expiryDate: '2026-11-01',
    });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: { expiryDate: null },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ expiryDate: null });
  });

  it('不传的字段保持原值', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 2,
      unit: '个',
      expiryDate: '2026-11-01',
    });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: { quantity: 3 },
    });

    expect(res.json()).toMatchObject({
      displayName: '西兰花',
      quantity: 3,
      unit: '个',
      expiryDate: '2026-11-01',
    });
  });

  it('空 body 被拒绝（至少改一项）', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const item = await createOne(app, cookie, {
      displayName: '西兰花',
      quantity: 1,
      unit: '个',
    });

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
      payload: {},
    });

    expect(res.statusCode).toBe(400);
  });

  it('未知 id 返回 404', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/inventory/does-not-exist',
      headers: { cookie },
      payload: { quantity: 1 },
    });

    expect(res.statusCode).toBe(404);
  });
});

describe('DELETE /api/inventory/:id', () => {
  it('没有扣减历史的误录商品可以删除', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    const created = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '误录商品', quantity: 1, unit: '个' },
    });
    const item = created.json<{ id: string }>();

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(204);
    expect(db.prepare('SELECT COUNT(*) AS n FROM inventory_items').get()).toEqual({ n: 0 });
  });

  it('有扣减历史的商品拒绝删除，返回 409 与可行动提示', async () => {
    ctx = createTestContext();
    const { app, db } = await ctx.build();
    const cookie = await loginCookie(app);

    const created = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '西兰花', quantity: 2, unit: '个' },
    });
    const item = created.json<{ id: string }>();

    // 直接写一条扣减历史，模拟 M4 的结果（M2 还没有扣减接口）。
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, recipe_source, recipe_title, status, occurred_at)
       VALUES ('e1', 'r1', 'local', '蒜蓉西兰花', 'applied', '2026-10-14T00:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO consumption_event_items (event_id, inventory_item_id, quantity, unit)
       VALUES ('e1', ?, 1, '个')`,
    ).run(item.id);

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/inventory/${item.id}`,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: {
        code: 'conflict',
        message: '这件商品有扣减记录，不能删除；把数量改成 0 就能从列表里隐藏',
      },
    });

    // 商品与历史都还在。
    expect(db.prepare('SELECT COUNT(*) AS n FROM inventory_items').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_event_items').get()).toEqual({ n: 1 });
  });

  it('未知 id 返回 404', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/inventory/does-not-exist',
      headers: { cookie },
    });

    expect(res.statusCode).toBe(404);
  });
});

it('writes reject impossible calendar dates without changes; legacy reads stay compatible', async () => {
  ctx = createTestContext();
  const { app, db } = await ctx.build();
  const cookie = await loginCookie(app);
  const headers = { cookie };
  const businessState = () => JSON.stringify({
    ingredients: db.prepare('SELECT * FROM ingredients ORDER BY id').all(),
    aliases: db.prepare('SELECT * FROM ingredient_aliases ORDER BY alias').all(),
    inventory: db.prepare('SELECT * FROM inventory_items ORDER BY id').all(),
  });
  const before = businessState();
  for (const date of ['2026-02-31', '1900-02-29', '2026-13-01', '0000-01-01']) {
    const res = await app.inject({ method: 'POST', url: '/api/inventory', headers,
      payload: { displayName: '日期测试', quantity: 1, unit: '个', expiryDate: date } });
    expect(res.statusCode).toBe(400);
    expect(businessState()).toBe(before);
  }
  const created = await app.inject({ method: 'POST', url: '/api/inventory', headers,
    payload: { displayName: '日期测试', quantity: 1, unit: '个', productionDate: '2000-02-29', expiryDate: '2024-02-29' } });
  expect(created.statusCode).toBe(201);
  const id = created.json<{ id: string }>().id;
  const saved = businessState();
  const invalid = await app.inject({ method: 'PATCH', url: `/api/inventory/${id}`, headers, payload: { expiryDate: '2026-02-29' } });
  expect(invalid.statusCode).toBe(400);
  expect(businessState()).toBe(saved);
  db.prepare('UPDATE inventory_items SET expiry_date = ? WHERE id = ?').run('2026-02-31', id);
  const read = await app.inject({ method: 'GET', url: '/api/inventory', headers });
  expect(read.statusCode).toBe(200);
  expect(read.json()).toMatchObject({ items: [{ expiryDate: '2026-02-31' }] });
  const clear = await app.inject({ method: 'PATCH', url: `/api/inventory/${id}`, headers, payload: { expiryDate: null } });
  expect(clear.statusCode).toBe(200);
});
