import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorSchema,
  ConsumptionEventSchema,
  type ConsumptionInput,
  type ConsumptionItem,
} from '../../../shared/schemas.js';
import type { Db } from '../../db/connection.js';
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
          recipeId: 'r1',
          recipeSource: 'howtocook',
          recipeTitle: '西红柿炒蛋',
          items: [{ inventoryItemId: 'nope', quantity: 1, unit: '个' }],
        },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('实际扣减与持久化幂等', () => {
    it('请求超过库存只记录实际量，撤销不会凭空增加库存', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 2, '个');
      const payload = confirmation([{ inventoryItemId: tomato.id, quantity: 5, unit: '个' }]);
      const res = await postConfirmation(app, cookie, payload);
      expect(res.statusCode).toBe(201);
      const event = ConsumptionEventSchema.parse(res.json());
      expect(event.items).toEqual([{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }]);
      expect(res.json()).not.toHaveProperty('idempotencyKey');
      expect(res.json()).not.toHaveProperty('requestHash');
      expect(stockQuantity(db, tomato.id)).toBe(0);
      expect(
        db.prepare('SELECT quantity FROM consumption_event_items WHERE event_id = ?').get(event.id),
      ).toEqual({ quantity: 2 });
      const undo = await app.inject({
        method: 'POST',
        url: `/api/consumption/${event.id}/undo`,
        headers: { cookie },
      });
      expect(undo.statusCode).toBe(201);
      expect(ConsumptionEventSchema.parse(undo.json()).items).toEqual(event.items);
      expect(stockQuantity(db, tomato.id)).toBe(2);
    });

    it('混合零库存只保存正的实际明细，不更新零库存行', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 2, '个');
      const egg = await seedInventory(app, cookie, '鸡蛋', 1, '个');
      await app.inject({
        method: 'PATCH',
        url: `/api/inventory/${egg.id}`,
        headers: { cookie },
        payload: { quantity: 0 },
      });
      const before = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(egg.id);
      const res = await postConfirmation(
        app,
        cookie,
        confirmation([
          { inventoryItemId: egg.id, quantity: 3, unit: '个' },
          { inventoryItemId: tomato.id, quantity: 5, unit: '个' },
        ]),
      );
      expect(res.statusCode).toBe(201);
      const event = ConsumptionEventSchema.parse(res.json());
      expect(event.items).toEqual([{ inventoryItemId: tomato.id, quantity: 2, unit: '个' }]);
      expect(db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(egg.id)).toEqual(before);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_event_items').get()).toEqual({ n: 1 });
    });

    it('全部归零返回 conflict，不写事件/占键；补库存后原键可重试', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 1, '个');
      await app.inject({
        method: 'PATCH',
        url: `/api/inventory/${tomato.id}`,
        headers: { cookie },
        payload: { quantity: 0 },
      });
      const before = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(tomato.id);
      const payload = confirmation([{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }]);
      const failed = await postConfirmation(app, cookie, payload);
      expect(failed.statusCode).toBe(409);
      expect(ApiErrorSchema.parse(failed.json()).error.code).toBe('conflict');
      expect(db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(tomato.id)).toEqual(before);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 0 });
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_event_items').get()).toEqual({ n: 0 });
      await app.inject({
        method: 'PATCH',
        url: `/api/inventory/${tomato.id}`,
        headers: { cookie },
        payload: { quantity: 2 },
      });
      const retry = await postConfirmation(app, cookie, payload);
      expect(retry.statusCode).toBe(201);
      expect(stockQuantity(db, tomato.id)).toBe(1);
    });

    it('重复商品返回 validation_failed，而不是数据库主键错误', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const line = { inventoryItemId: tomato.id, quantity: 1, unit: '个' };
      const res = await postConfirmation(app, cookie, confirmation([line, line]));
      expect(res.statusCode).toBe(400);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('validation_failed');
      expect(stockQuantity(db, tomato.id)).toBe(4);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 0 });
    });

    it('校验失败没有保留 key；修正请求后同键可成功', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const payload = confirmation([
        { inventoryItemId: tomato.id, quantity: 2, unit: '个' },
        { inventoryItemId: 'missing-item', quantity: 1, unit: '个' },
      ]);
      const failed = await postConfirmation(app, cookie, payload);
      expect(failed.statusCode).toBe(404);
      expect(ApiErrorSchema.parse(failed.json()).error.code).toBe('not_found');
      expect(stockQuantity(db, tomato.id)).toBe(4);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 0 });
      const retry = await postConfirmation(app, cookie, {
        ...payload,
        items: payload.items.slice(0, 1),
      });
      expect(retry.statusCode).toBe(201);
      expect(stockQuantity(db, tomato.id)).toBe(2);
    });

    it('同键并发与串行重放只扣一次；新键同请求为独立意图', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const payload = confirmation([{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }]);
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => postConfirmation(app, cookie, payload)),
      );
      for (const res of responses) expect(res.statusCode).toBe(201);
      expect(new Set(responses.map((res) => ConsumptionEventSchema.parse(res.json()).id)).size).toBe(
        1,
      );
      expect(stockQuantity(db, tomato.id)).toBe(3);
      const replay = await postConfirmation(app, cookie, payload);
      expect(replay.statusCode).toBe(201);
      expect(replay.json()).toEqual(responses[0]?.json());
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 1 });
      const distinct = await postConfirmation(app, cookie, {
        ...payload,
        idempotencyKey: randomUUID(),
      });
      expect(distinct.statusCode).toBe(201);
      expect(ConsumptionEventSchema.parse(distinct.json()).id).not.toBe(
        ConsumptionEventSchema.parse(replay.json()).id,
      );
      expect(stockQuantity(db, tomato.id)).toBe(2);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 2 });
    });

    it.each(['quantity', 'unit', 'recipeId', 'recipeSource', 'recipeTitle'] as const)(
      '同键修改 %s 返回 conflict，不改变库存/事件',
      async (field) => {
        const { app, db, cookie } = await makeServer();
        const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
        const payload = confirmation([{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }]);
        expect((await postConfirmation(app, cookie, payload)).statusCode).toBe(201);
        const changed =
          field === 'quantity' || field === 'unit'
            ? {
                ...payload,
                items: [
                  {
                    inventoryItemId: tomato.id,
                    quantity: field === 'quantity' ? 2 : 1,
                    unit: field === 'unit' ? '斤' : '个',
                  },
                ],
              }
            : { ...payload, [field]: 'changed' };
        const res = await postConfirmation(app, cookie, changed);
        expect(res.statusCode).toBe(409);
        expect(ApiErrorSchema.parse(res.json()).error.code).toBe('conflict');
        expect(stockQuantity(db, tomato.id)).toBe(3);
        expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 1 });
      },
    );

    it('明细重排仍为同一请求；撤销后重放返回原事件当前 undone 状态', async () => {
      const { app, db, cookie } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 4, '个');
      const egg = await seedInventory(app, cookie, '鸡蛋', 3, '个');
      const payload = confirmation([
        { inventoryItemId: tomato.id, quantity: 1, unit: '个' },
        { inventoryItemId: egg.id, quantity: 2, unit: '个' },
      ]);
      const first = await postConfirmation(app, cookie, payload);
      expect(first.statusCode).toBe(201);
      const original = ConsumptionEventSchema.parse(first.json());
      const reordered = { ...payload, items: [...payload.items].reverse() };
      const replay = await postConfirmation(app, cookie, reordered);
      expect(replay.statusCode).toBe(201);
      expect(replay.json()).toEqual(first.json());
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/consumption/${original.id}/undo`,
            headers: { cookie },
          })
        ).statusCode,
      ).toBe(201);
      // 重放必须先查 key，即使库存单位已经手动修改也应返回原事件。
      await app.inject({
        method: 'PATCH',
        url: `/api/inventory/${tomato.id}`,
        headers: { cookie },
        payload: { unit: '盒' },
      });
      const afterUndo = await postConfirmation(app, cookie, reordered);
      expect(afterUndo.statusCode).toBe(201);
      expect(ConsumptionEventSchema.parse(afterUndo.json())).toEqual({
        ...original,
        status: 'undone',
      });
      expect(stockQuantity(db, tomato.id)).toBe(4);
      expect(stockQuantity(db, egg.id)).toBe(3);
      expect(db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({ n: 2 });
    });

    it.each([undefined, 'not-a-uuid'])('缺失或无效 key %s 返回 400', async (idempotencyKey) => {
      const { app, cookie } = await makeServer();
      const res = await postConfirmation(app, cookie, {
        ...confirmation([{ inventoryItemId: 'missing-item', quantity: 1, unit: '个' }]),
        idempotencyKey,
      });
      expect(res.statusCode).toBe(400);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('validation_failed');
    });

    it('数据库关闭重开后，重新登录仍可安全重放', async () => {
      const { app, db, cookie, now, newId } = await makeServer();
      const tomato = await seedInventory(app, cookie, '番茄', 2, '个');
      const payload = confirmation([{ inventoryItemId: tomato.id, quantity: 5, unit: '个' }]);
      const first = await postConfirmation(app, cookie, payload);
      expect(first.statusCode).toBe(201);
      expect(stockQuantity(db, tomato.id)).toBe(0);
      await app.close();
      if (!ctx) throw new Error('缺少测试 context');
      const reopened = await ctx.build({ now, newId });
      const newCookie = await loginCookie(reopened.app);
      const replay = await postConfirmation(reopened.app, newCookie, payload);
      expect(replay.statusCode).toBe(201);
      expect(replay.json()).toEqual(first.json());
      expect(stockQuantity(reopened.db, tomato.id)).toBe(0);
      expect(reopened.db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get()).toEqual({
        n: 1,
      });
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
          recipeId: null,
          recipeSource: null,
          recipeTitle: null,
          items: [{ inventoryItemId: tomato.id, quantity: 1, unit: '个' }],
        },
      });
      expect(confirmed.statusCode).toBe(201);
      const undoRes = await app.inject({
        method: 'POST',
        url: `/api/consumption/${confirmed.json<{ id: string }>().id}/undo`,
        headers: { cookie },
      });
      expect(undoRes.statusCode).toBe(201);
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
          idempotencyKey: randomUUID(),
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
          idempotencyKey: randomUUID(),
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
      const tomatoIngredientId = (db.prepare('SELECT ingredient_id FROM inventory_items WHERE id = ?').get(tomato.id) as { ingredient_id: string }).ingredient_id;
      const eggIngredientId = (db.prepare('SELECT ingredient_id FROM inventory_items WHERE id = ?').get(egg.id) as { ingredient_id: string }).ingredient_id;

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

      expect(await findRecently([tomatoIngredientId, eggIngredientId])).toBeNull();

      await app.inject({
        method: 'POST',
        url: '/api/consumption',
        headers: { cookie },
        payload: {
          idempotencyKey: randomUUID(),
          recipeId,
          recipeSource: 'manual',
          recipeTitle: '西红柿炒蛋',
          items: [
            { inventoryItemId: tomato.id, quantity: 1, unit: '个' },
            { inventoryItemId: egg.id, quantity: 1, unit: '个' },
          ],
        },
      });

      const after = await findRecently([tomatoIngredientId, eggIngredientId]);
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
      expect(await findRecently([tomatoIngredientId, eggIngredientId])).toBeNull();
    });
  });
});

function confirmation(items: ConsumptionItem[]): ConsumptionInput {
  return {
    idempotencyKey: randomUUID(),
    recipeId: null,
    recipeSource: null,
    recipeTitle: null,
    items,
  };
}

function postConfirmation(app: FastifyInstance, cookie: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/api/consumption', headers: { cookie }, payload });
}

function stockQuantity(db: Db, id: string): number {
  const row = db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(id) as {
    quantity: number;
  };
  return row.quantity;
}

function idSeq() {
  let n = 0;
  return () => `id-${++n}`;
}

it('跨单位多行撤销返回409且库存、历史和最近做过均不改变', async () => {
  const { app, db, cookie } = await makeServer();
  const first = await seedInventory(app, cookie, '番茄', 3, '个');
  const second = await seedInventory(app, cookie, '鸡蛋', 4, '个');
  const confirmed = await app.inject({
    method: 'POST', url: '/api/consumption', headers: { cookie },
    payload: {
      idempotencyKey: randomUUID(), recipeId: null, recipeSource: null, recipeTitle: '测试',
      items: [
        { inventoryItemId: first.id, quantity: 1, unit: '个' },
        { inventoryItemId: second.id, quantity: 2, unit: '个' },
      ],
    },
  });
  expect(confirmed.statusCode).toBe(201);
  const event = ConsumptionEventSchema.parse(confirmed.json());
  expect((await app.inject({ method: 'PATCH', url: `/api/inventory/${second.id}`, headers: { cookie }, payload: { unit: '盒' } })).statusCode).toBe(200);
  const before = db.serialize();
  const rejected = await app.inject({ method: 'POST', url: `/api/consumption/${event.id}/undo`, headers: { cookie } });
  expect(rejected.statusCode).toBe(409);
  expect(ApiErrorSchema.parse(rejected.json()).error.code).toBe('conflict');
  expect(db.serialize().equals(before)).toBe(true);
});
