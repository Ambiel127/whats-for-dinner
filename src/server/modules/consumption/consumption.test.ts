import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  createTestContext,
  loginCookie,
  type TestContext,
} from '../../testing/helpers.js';
import { writeRecipe } from '../recipes/service.js';


/**
 * 扣减/撤销走完整 HTTP 链路：登录 → 造库存 → 确认扣减 → 断言。
 * 三条不变量（`design.md` §4.1）在此以 HTTP 层行为验证：
 *   1. 确认 = 单事务扣库存 + 写事件；
 *   2. 撤销 = 新事件加回原量 + 翻转原事件，历史不覆盖；
 *   3. 事件记录实际移动的量。
 *
 * 每个测试独立建 context（`isolate: false` 下与仓库其他测试一致），
 * 生命周期由 afterEach 的 `ctx.cleanup()` 统一回收。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

async function makeServer(now: () => Date = () => new Date('2026-10-16T00:00:00.000Z')) {
  ctx = createTestContext();
  const newId = idSeq();
  const { app, db } = await ctx.build({ now, newId });
  const cookie = await loginCookie(app);
  return { app, db, cookie, now, newId };
}

/** 造一件库存，返回 { id, unit }。 */
async function seedInventory(
  app: FastifyInstance,
  cookie: string,
  displayName: string,
  quantity: number,
  unit: string,
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/inventory',
    headers: { cookie },
    payload: { displayName, quantity, unit, expiryDate: null },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ id: string; unit: string }>();
}

describe('consumption', () => {
  describe('扣减确认（confirm）', () => {
    it('扣减库存并写事件，返回 201 事件', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');

      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }],
        },
      });

      expect(res.statusCode).toBe(201);
      const event = res.json<{
        id: string;
        status: string;
        recipeId: string | null;
        recipeTitle: string | null;
        items: Array<{ inventoryItemId: string; quantity: number; unit: string }>;
        occurredAt: string;
      }>();
      expect(event.id).toBeTruthy();
      expect(event.status).toBe('applied');
      expect(event.recipeId).toBe('r1');
      expect(event.recipeTitle).toBe('西红柿炒蛋');
      expect(event.items).toEqual([{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }]);
      expect(event.occurredAt).toBe('2026-10-16T00:00:00.000Z');

      // 库存真的扣了
      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(2);
    });

    it('多件一起扣，事务内原子', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const egg = await seedInventory(app, cookie, '鸡蛋', 10, '个');

      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [
            { inventoryItemId: tomato.id, quantity: 2, unit: '个' },
            { inventoryItemId: egg.id, quantity: 2, unit: '个' },
          ],
        },
      });

      expect(res.statusCode).toBe(201);
      const tomatoStock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      const eggStock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(egg.id) as {
        quantity: number;
      };
      expect(tomatoStock.quantity).toBe(2);
      expect(eggStock.quantity).toBe(8);
    });

    it('一件校验失败 → 全事务回滚，无部分扣减、无事件', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const before = (
        db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
          quantity: number;
        }
      ).quantity;

      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [
            { inventoryItemId: tomato.id, quantity: 2, unit: '个' },
            { inventoryItemId: 'missing-item', quantity: 1, unit: '个' },
          ],
        },
      });

      expect(res.statusCode).toBe(404);
      const after = (
        db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
          quantity: number;
        }
      ).quantity;
      expect(after).toBe(before);
      const ev = db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get() as {
        n: number;
      };
      expect(ev.n).toBe(0);
    });

    it('扣过量拒绝（quantity <= 0 → 400）', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');

      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 0, unit: '个' }],
        },
      });

      expect(res.statusCode).toBe(400);
      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(4);
    });

    it('单位与库存不一致 → 400', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');

      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 1, unit: '斤' }],
        },
      });

      expect(res.statusCode).toBe(400);
      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(4);
    });

    it('库存商品不存在 → 404', async () => {
      const { app, cookie } = await makeServer();
      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: 'nope', quantity: 1, unit: '个' }],
        },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('撤销（undo）', () => {
    it('撤销后库存恢复，写撤销事件，原事件保留且 status=undone', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const confirmed = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }],
        },
      });
      const eventId = confirmed.json<{ id: string }>().id;
      let stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(2);

      const res = await app.inject({
        method: 'POST',
        url: `/api/consumption/${eventId}/undo`,
        headers: { cookie },
      });

      expect(res.statusCode).toBe(201);
      const undoEvent = res.json<{ status: string; reversesEventId: string | null }>();
      expect(undoEvent.status).toBe('undone');
      expect(undoEvent.reversesEventId).toBe(eventId);
      stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(4); // 恢复原数量

      // 原事件保留、状态翻转
      const hist = await app.inject({
        method: 'GET',
        url: '/api/consumption/history',
        headers: { cookie },
      });
      const events = hist.json<{
        events: Array<{ id: string; status: string; reversesEventId: string | null }>;
      }>().events;
      const original = events.find((e) => e.id === eventId);
      expect(original?.status).toBe('undone');
      expect(events).toHaveLength(2);
    });

    it('撤销一个不存在的事件 → 404', async () => {
      const { app, cookie } = await makeServer();
      const res = await app.inject({
        method: 'POST',
        url: '/api/consumption/no-such-event/undo',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(404);
    });

    it('同一事件二次撤销 → 409', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const confirmed = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }],
        },
      });
      const eventId = confirmed.json<{ id: string }>().id;

      const first = await app.inject({
        method: 'POST',
        url: `/api/consumption/${eventId}/undo`,
        headers: { cookie },
      });
      expect(first.statusCode).toBe(201);
      const second = await app.inject({
        method: 'POST',
        url: `/api/consumption/${eventId}/undo`,
        headers: { cookie },
      });
      expect(second.statusCode).toBe(409);
      // 二次撤销没有额外加回
      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(4);
    });

    it('撤销事件的本身不可再撤销 → 404', async () => {
      const { app, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const confirmed = await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          items: [{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }],
        },
      });
      const undoRes = await app.inject({
        method: 'POST',
        url: `/api/consumption/${confirmed.json<{ id: string }>().id}/undo`,
        headers: { cookie },
      });
      const undoEventId = undoRes.json<{ id: string }>().id;

      const second = await app.inject({
        method: 'POST',
        url: `/api/consumption/${undoEventId}/undo`,
        headers: { cookie },
      });
      expect(second.statusCode).toBe(404);
    });
  });

  describe('历史与联动', () => {
    it('手动更正库存不改扣减历史', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }],
        },
      });

      // 手动把库存改成 9（用户说了算），历史应不变
      const patch = await app.inject({
        method: 'PATCH',
        url: `/api/inventory/${tomato.id}`,
        headers: { cookie },
        payload: { quantity: 9 },
      });
      expect(patch.statusCode).toBe(200);

      const hist = await app.inject({
        method: 'GET',
        url: '/api/consumption/history',
        headers: { cookie },
      });
      const events = hist.json<{ events: Array<{ items: Array<{ quantity: number }> }> }>().events;
      expect(events).toHaveLength(1);
      expect(events[0]?.items[0]?.quantity).toBe(1);
      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(9);
    });

    it('扣到 0 不清空行，历史保留', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 2, '个');
      await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }],
        },
      });

      const stock = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(tomato.id) as {
        quantity: number;
      };
      expect(stock.quantity).toBe(0);
      const hist = await app.inject({
        method: 'GET',
        url: '/api/consumption/history',
        headers: { cookie },
      });
      const events = hist.json<{ events: unknown[] }>().events;
      expect(events).toHaveLength(1);
    });

    it('扣减 → 最近做过出现；撤销 → 标记消失', async () => {
      const { app, db, cookie, now, newId } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const egg = await seedInventory(app, cookie, '鸡蛋', 10, '个');

      // 与 recommend/service.test.ts 同款：writeRecipe 造一道种子菜谱，拿到真实 id
      const record = writeRecipe(
        { db, now, newId },
        {
          title: '西红柿炒蛋',
          provider: 'manual',
          attributionText: '测试',
          license: 'self-authored',
          ingredients: [{ name: '番茄' }, { name: '鸡蛋' }],
          steps: ['做'],
        },
      );
      const recipeId = record.id;

      // 建一个能匹配到该菜谱的库存组合（full match）
      const recommend = (ids: string[]) =>
        app.inject({
          method: 'GET',
          url: `/api/recommend?mode=manual&${ids.map((id) => `ingredientIds=${id}`).join('&')}`,
          headers: { cookie },
        });
      const findRecently = async (ids: string[]) => {
        const res = await recommend(ids);
        expect(res.statusCode).toBe(200);
        const list = res.json<{
          results: Array<{
            recipe: { id: string };
            recentlyCooked: { expiresAt: string } | null;
          }>;
        }>().results;
        return list.find((r) => r.recipe.id === recipeId)?.recentlyCooked ?? null;
      };

      expect(await findRecently([tomato.id, egg.id])).toBeNull();

      await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          recipeId,
          recipeSource: 'manual',
          recipeTitle: '西红柿炒蛋',
          items: [
            { inventoryItemId: tomato.id, quantity: 1, unit: '个' },
            { inventoryItemId: egg.id, quantity: 1, unit: '个' },
          ],
        },
      });

      const after = await findRecently([tomato.id, egg.id]);
      expect(after?.expiresAt).toBe('2026-10-30T00:00:00.000Z'); // now(10-16) + 14 天

      // 撤销 → 标记消失
      const hist = await app.inject({
        method: 'GET',
        url: '/api/consumption/history',
        headers: { cookie },
      });
      const ev = hist.json<{ events: Array<{ id: string }> }>().events[0];
      expect(ev).toBeDefined();
      const undoRes = await app.inject({
        method: 'POST',
        url: `/api/consumption/${ev?.id ?? ''}/undo`,
        headers: { cookie },
      });
      expect(undoRes.statusCode).toBe(201);
      expect(await findRecently([tomato.id, egg.id])).toBeNull();
    });
  });
});

function idSeq() {
  let n = 0;
  return () => `id-${++n}`;
}
