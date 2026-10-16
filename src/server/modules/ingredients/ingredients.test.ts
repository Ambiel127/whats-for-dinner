import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestContext, loginCookie, type TestContext } from '../../testing/helpers.js';

/**
 * 常用食材：自动创建、同名复用、改名、删除后解除关联。
 *
 * 这些行为是 M3 推荐匹配的地基：推荐判断「库存里有没有菜谱要的食材」，
 * 靠的是 `inventory_items.ingredient_id` 这条关联，而不是字符串比较。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

type IngredientJson = { id: string; name: string; defaultUnit: string };

async function createIngredient(
  app: FastifyInstance,
  cookie: string,
  payload: Record<string, unknown>,
): Promise<{ statusCode: number; body: unknown }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/ingredients',
    headers: { cookie },
    payload,
  });
  return { statusCode: res.statusCode, body: res.json() };
}

describe('GET /api/ingredients', () => {
  it('返回裸数组（前端 http.ts 已按裸数组解析）', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    await createIngredient(app, cookie, { name: '西兰花', defaultUnit: '个' });

    const res = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<IngredientJson[]>();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0]?.name).toBe('西兰花');
  });

  it('未登录访问返回 401 与统一错误信封', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();

    const res = await app.inject({ method: 'GET', url: '/api/ingredients' });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: 'unauthorized', message: '登录已过期，请重新登录' },
    });
  });
});

describe('POST /api/ingredients', () => {
  it('创建成功并去掉首尾空白', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const created = await createIngredient(app, cookie, { name: '  西兰花  ', defaultUnit: '个' });

    expect(created.statusCode).toBe(201);
    expect(created.body).toMatchObject({ name: '西兰花', defaultUnit: '个' });
  });

  it('同名重复创建返回 409，且提示里带已有名字', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    await createIngredient(app, cookie, { name: '西兰花', defaultUnit: '个' });
    const again = await createIngredient(app, cookie, { name: '西兰花', defaultUnit: '个' });

    expect(again.statusCode).toBe(409);
    expect(again.body).toEqual({
      error: { code: 'conflict', message: '「西兰花」已经在常用食材里了' },
    });
  });

  it('全角写法视为同一条（归一化生效）', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    await createIngredient(app, cookie, { name: '牛奶(全脂)', defaultUnit: '盒' });
    const fullWidth = await createIngredient(app, cookie, { name: '牛奶（全脂）', defaultUnit: '盒' });

    expect(fullWidth.statusCode).toBe(409);

    const list = await app.inject({ method: 'GET', url: '/api/ingredients', headers: { cookie } });
    expect(list.json<IngredientJson[]>()).toHaveLength(1);
  });

  it('空名字被拒绝', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await createIngredient(app, cookie, { name: '   ', defaultUnit: '个' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ error: { code: 'validation_failed' } });
  });
});

describe('PATCH /api/ingredients/:id', () => {
  it('改名与改默认单位', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const created = await createIngredient(app, cookie, { name: '西兰花', defaultUnit: '个' });
    const { id } = created.body as IngredientJson;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${id}`,
      headers: { cookie },
      payload: { name: '西蓝花', defaultUnit: '颗' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, name: '西蓝花', defaultUnit: '颗' });
  });

  it('改成已存在的名字返回 409', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    await createIngredient(app, cookie, { name: '牛奶', defaultUnit: '盒' });
    const other = await createIngredient(app, cookie, { name: '酸奶', defaultUnit: '盒' });
    const { id } = other.body as IngredientJson;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${id}`,
      headers: { cookie },
      payload: { name: '牛奶' },
    });

    expect(res.statusCode).toBe(409);
  });

  it('改成自己原来的名字不算冲突', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const created = await createIngredient(app, cookie, { name: '西兰花', defaultUnit: '个' });
    const { id } = created.body as IngredientJson;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${id}`,
      headers: { cookie },
      payload: { name: '西兰花', defaultUnit: '颗' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ defaultUnit: '颗' });
  });

  it('改名不影响已关联库存商品的 display_name 与 ingredient_id', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    // 录入库存会自动创建并关联常用食材。
    const itemRes = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '盒马西兰花 300g', quantity: 1, unit: '个' },
    });
    expect(itemRes.statusCode).toBe(201);
    const item = itemRes.json<{ id: string; ingredientId: string | null }>();
    expect(item.ingredientId).not.toBeNull();

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${item.ingredientId}`,
      headers: { cookie },
      payload: { name: '西兰花' },
    });
    expect(renamed.statusCode).toBe(200);

    // 用户看到的商品名与系统用来匹配的关联都保持稳定（design.md §2）。
    const inventory = await app.inject({
      method: 'GET',
      url: '/api/inventory',
      headers: { cookie },
    });
    const items = inventory.json<{ items: { id: string; displayName: string; ingredientId: string | null }[] }>().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: item.id,
      displayName: '盒马西兰花 300g',
      ingredientId: item.ingredientId,
    });
  });

  it('未知 id 返回 404', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/ingredients/does-not-exist',
      headers: { cookie },
      payload: { defaultUnit: '个' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: 'not_found', message: '找不到这条记录' },
    });
  });
});

describe('DELETE /api/ingredients/:id', () => {
  it('删除后已关联的库存商品解除关联，但商品本身仍在（不级联删除）', async () => {
    ctx = createTestContext();
    const { app } = await ctx.build();
    const cookie = await loginCookie(app);

    // 录入库存会自动创建并关联常用食材。
    const itemRes = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      headers: { cookie },
      payload: { displayName: '西兰花', quantity: 2, unit: '个' },
    });
    expect(itemRes.statusCode).toBe(201);
    const item = itemRes.json<{ id: string; ingredientId: string | null }>();
    expect(item.ingredientId).not.toBeNull();

    const listBefore = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });
    const ingredientId = listBefore.json<IngredientJson[]>()[0]?.id;
    expect(ingredientId).toBeDefined();

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/ingredients/${ingredientId}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);

    // 食材没了
    const listAfter = await app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: { cookie },
    });
    expect(listAfter.json<IngredientJson[]>()).toHaveLength(0);

    // 库存商品还在，只是 ingredient_id 被置空
    const inventory = await app.inject({
      method: 'GET',
      url: '/api/inventory',
      headers: { cookie },
    });
    const items = inventory.json<{ items: { id: string; ingredientId: string | null }[] }>().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe(item.id);
    expect(items[0]?.ingredientId).toBeNull();
  });
});
