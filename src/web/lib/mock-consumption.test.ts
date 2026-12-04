import { describe, expect, it } from 'vitest';
import type { ConsumptionInput, ConsumptionItem } from '../../shared/types';
import { createMockApi } from './mock';

async function consumptionContext() {
  const api = createMockApi();
  await api.auth.login({
    username: import.meta.env.VITE_MOCK_USERNAME ?? 'admin',
    password: import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password',
  });
  const first = await api.inventory.create({ displayName: '测试食材甲', quantity: 2, unit: '个' });
  const second = await api.inventory.create({ displayName: '测试食材乙', quantity: 3, unit: '盒' });
  const input: ConsumptionInput = {
    idempotencyKey: crypto.randomUUID(),
    recipeId: 'recipe-pepper-potato',
    recipeSource: 'manual',
    recipeTitle: '测试菜谱',
    items: [{ inventoryItemId: first.id, quantity: 5, unit: first.unit }],
  };
  const baseline = await api.consumption.history();
  const quantity = async (id: string) =>
    (await api.inventory.list()).find((item) => item.id === id)?.quantity ?? 0;
  return { api, first, second, input, baseline, quantity };
}

describe('mock 扣减事务与实际数量', () => {
  it('超量只记录实际扣减；手动更正不改历史，撤销在当前量上加回且不突变旧快照', async () => {
    const { api, first, input, baseline, quantity } = await consumptionContext();
    const stockBefore = await api.inventory.list();
    const event = await api.consumption.confirm(input);
    expect(event.items).toEqual([{ inventoryItemId: first.id, quantity: 2, unit: '个' }]);
    expect(await quantity(first.id)).toBe(0);
    expect(stockBefore.find((item) => item.id === first.id)?.quantity).toBe(2);
    const historyBefore = await api.consumption.history();
    await api.inventory.update(first.id, { quantity: 7 });
    expect(await api.consumption.history()).toEqual(historyBefore);
    const stockCorrected = await api.inventory.list();

    const undo = await api.consumption.undo(event.id);
    expect(await quantity(first.id)).toBe(9);
    expect(undo.items).toEqual(event.items);
    expect(undo.reversesEventId).toBe(event.id);
    expect(undo.items).not.toBe(event.items);
    const history = await api.consumption.history();
    expect(history).toHaveLength(baseline.length + 2);
    expect(history.find((entry) => entry.id === event.id)?.status).toBe('undone');
    expect(historyBefore.find((entry) => entry.id === event.id)?.status).toBe('applied');
    expect(stockCorrected.find((item) => item.id === first.id)?.quantity).toBe(7);
    await expect(api.consumption.undo(event.id)).rejects.toMatchObject({ status: 409 });
    await expect(api.consumption.undo(undo.id)).rejects.toMatchObject({ status: 404 });
    await expect(api.inventory.remove(first.id)).rejects.toMatchObject({ status: 409 });
  });

  it.each(['missing', 'unit', 'duplicate'] as const)(
    '后续行 %s 失败不会留下部分写入或占用幂等键',
    async (failure) => {
      const { api, first, second, input, baseline, quantity } = await consumptionContext();
      const invalid: ConsumptionItem = failure === 'missing'
        ? { inventoryItemId: 'missing', quantity: 1, unit: '个' }
        : failure === 'unit'
          ? { inventoryItemId: second.id, quantity: 1, unit: '个' }
          : { inventoryItemId: first.id, quantity: 1, unit: '个' };
      await expect(api.consumption.confirm({ ...input, items: [...input.items, invalid] }))
        .rejects.toMatchObject({ status: failure === 'missing' ? 404 : 400 });
      expect(await quantity(first.id)).toBe(2);
      expect(await quantity(second.id)).toBe(3);
      expect(await api.consumption.history()).toEqual(baseline);
      await expect(api.consumption.confirm(input)).resolves.toMatchObject({ status: 'applied' });
    },
  );

  it.each([0, -1, NaN, Infinity])('无效数量 %s 返回 400 且无写入', async (invalid) => {
    const { api, input, first, baseline, quantity } = await consumptionContext();
    await expect(api.consumption.confirm({
      ...input, items: [{ inventoryItemId: first.id, quantity: invalid, unit: first.unit }],
    })).rejects.toMatchObject({ status: 400 });
    expect(await quantity(first.id)).toBe(2);
    expect(await api.consumption.history()).toEqual(baseline);
  });

  it('无效 UUID 或空明细返回 400', async () => {
    const { api, input, baseline } = await consumptionContext();
    await expect(api.consumption.confirm({ ...input, idempotencyKey: 'invalid' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(api.consumption.confirm({ ...input, items: [] }))
      .rejects.toMatchObject({ status: 400 });
    expect(await api.consumption.history()).toEqual(baseline);
  });

  it('混合零库存只记正数实际量；全零 409 不写事件不占键，补货后可重试', async () => {
    const { api, first, second, input, baseline, quantity } = await consumptionContext();
    await api.inventory.update(first.id, { quantity: 0 });
    const mixed = { ...input, items: [
      ...input.items, { inventoryItemId: second.id, quantity: 8, unit: second.unit },
    ] };
    const event = await api.consumption.confirm(mixed);
    expect(event.items).toEqual([{ inventoryItemId: second.id, quantity: 3, unit: '盒' }]);
    expect(await quantity(first.id)).toBe(0);
    expect(await quantity(second.id)).toBe(0);
    const allZero = { ...mixed, idempotencyKey: crypto.randomUUID() };
    await expect(api.consumption.confirm(allZero)).rejects.toMatchObject({ status: 409 });
    expect(await api.consumption.history()).toHaveLength(baseline.length + 1);
    await api.inventory.update(first.id, { quantity: 1 });
    const retried = await api.consumption.confirm(allZero);
    expect(retried.items).toEqual([{ inventoryItemId: first.id, quantity: 1, unit: '个' }]);
  });
});

describe('mock 确认幂等', () => {
  it('同键并发与行重排返回同一事件；撤销后重放返回当前原事件而不扣库存', async () => {
    const { api, first, second, input, baseline, quantity } = await consumptionContext();
    const payload = { ...input, items: [
      { inventoryItemId: first.id, quantity: 1, unit: first.unit },
      { inventoryItemId: second.id, quantity: 1, unit: second.unit },
    ] };
    const [a, b] = await Promise.all([
      api.consumption.confirm(payload),
      api.consumption.confirm({ ...payload, items: [...payload.items].reverse() }),
    ]);
    expect(b).toEqual(a);
    expect(await api.consumption.confirm(payload)).toEqual(a);
    expect(await quantity(first.id)).toBe(1);
    expect(await quantity(second.id)).toBe(2);
    expect(await api.consumption.history()).toHaveLength(baseline.length + 1);
    await api.consumption.undo(a.id);
    const replay = await api.consumption.confirm(payload);
    expect(replay).toEqual({ ...a, status: 'undone' });
    expect(await quantity(first.id)).toBe(2);
    expect(await quantity(second.id)).toBe(3);
    expect(await api.consumption.history()).toHaveLength(baseline.length + 2);
  });

  it.each(['recipeId', 'recipeSource', 'recipeTitle', 'quantity', 'unit', 'inventoryItemId'] as const)(
    '同键不同 %s 返回 409，不覆盖原事件',
    async (field) => {
      const { api, input, first, second, baseline, quantity } = await consumptionContext();
      const event = await api.consumption.confirm(input);
      const changed = field === 'quantity' || field === 'unit' || field === 'inventoryItemId'
        ? { ...input, items: [{
          inventoryItemId: field === 'inventoryItemId' ? second.id : first.id,
          quantity: field === 'quantity' ? 1 : 5,
          unit: field === 'unit' ? '盒' : '个',
        }] }
        : { ...input, [field]: 'changed' };
      await expect(api.consumption.confirm(changed)).rejects.toMatchObject({ status: 409 });
      expect(await api.consumption.confirm(input)).toEqual(event);
      expect(await quantity(first.id)).toBe(0);
      expect(await api.consumption.history()).toHaveLength(baseline.length + 1);
    },
  );

  it('不同键是独立意图，并发按剩余量扣减；撤销一个仍保留其他做过标记', async () => {
    const { api, input, first, quantity } = await consumptionContext();
    const initial = { ...input, items: [{ inventoryItemId: first.id, quantity: 1.5, unit: '个' }] };
    const [a, b] = await Promise.all([
      api.consumption.confirm(initial),
      api.consumption.confirm({ ...initial, idempotencyKey: crypto.randomUUID() }),
    ]);
    expect(b.id).not.toBe(a.id);
    expect(a.items[0]?.quantity).toBe(1.5);
    expect(b.items[0]?.quantity).toBe(0.5);
    expect(await quantity(first.id)).toBe(0);
    const badge = async () => (await api.recipe.recommend({ mode: 'expiring', ingredientIds: [] }))
      .results.find((result) => result.recipe.id === input.recipeId)?.recentlyCooked;
    expect(await badge()).not.toBeNull();
    await api.consumption.undo(a.id);
    expect(await badge()).not.toBeNull();
    await api.consumption.undo(b.id);
    expect(await badge()).toBeNull();
    expect(await quantity(first.id)).toBe(2);
  });

  it('幂等键状态不跨 createMockApi 实例泄漏', async () => {
    const a = await consumptionContext();
    const b = await consumptionContext();
    const input: ConsumptionInput = {
      idempotencyKey: crypto.randomUUID(), recipeId: null, recipeSource: null, recipeTitle: null,
      items: [{ inventoryItemId: 'inv-tomato', quantity: 1, unit: '个' }],
    };
    const eventA = await a.api.consumption.confirm(input);
    const eventB = await b.api.consumption.confirm(input);
    expect(eventA.id).not.toBe(eventB.id);
    expect(await a.api.consumption.confirm(input)).toEqual(eventA);
    expect(await b.api.consumption.confirm(input)).toEqual(eventB);
  });
});


it('mock rejects a cross-unit multi-line undo without partial stock/history writes', async () => {
  const { api, first, second, input } = await consumptionContext();
  input.items = [
    { inventoryItemId: first.id, quantity: 1, unit: first.unit },
    { inventoryItemId: second.id, quantity: 1, unit: second.unit },
  ];
  const event = await api.consumption.confirm(input);
  await api.inventory.update(second.id, { unit: '克' });
  const stock = await api.inventory.list();
  const history = await api.consumption.history();
  await expect(api.consumption.undo(event.id)).rejects.toMatchObject({ status: 409 });
  expect(await api.inventory.list()).toEqual(stock);
  expect(await api.consumption.history()).toEqual(history);
});
