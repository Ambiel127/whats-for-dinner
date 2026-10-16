import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './client';
import { createMockApi } from './mock';

/**
 * M2 前端数据层（mock 实现）的行为契约。屏幕只依赖 `ApiClient`，
 * 所以这些语义必须与后端一致：手动更正不写事件、有历史不可删、
 * 删食材把关联库存的 ingredientId 置空。
 */

async function signedIn() {
  const api = createMockApi();
  // 与 mock 的账密同源（见 `src/web/lib/mock.ts`），不依赖被 gitignore 的 `.env`。
  await api.auth.login({
    username: import.meta.env.VITE_MOCK_USERNAME ?? 'admin',
    password: import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password',
  });
  return api;
}

describe('mock 库存更正与删除', () => {
  it('手动更正直接覆盖数量，不新增扣减事件', async () => {
    const api = await signedIn();
    const eventsBefore = await api.consumption.history();
    const [item] = await api.inventory.list();
    if (!item) throw new Error('种子库存不应为空');

    const updated = await api.inventory.update(item.id, { quantity: 42 });

    expect(updated.id).toBe(item.id);
    expect(updated.quantity).toBe(42);
    expect(await api.consumption.history()).toHaveLength(eventsBefore.length);
  });

  it('有扣减历史的商品删除返回 409，无历史的可删', async () => {
    const api = await signedIn();
    const items = await api.inventory.list();
    const withHistory = items.find((entry) => entry.displayName === '番茄');
    const withoutHistory = items.find((entry) => entry.displayName === '大蒜');
    expect(withHistory).toBeDefined();
    expect(withoutHistory).toBeDefined();

    await expect(api.inventory.remove(withHistory?.id ?? '')).rejects.toMatchObject({
      code: 'conflict',
      status: 409,
    });
    // 拒绝删除后商品仍在列表。
    expect((await api.inventory.list()).some((entry) => entry.id === withHistory?.id)).toBe(true);

    await api.inventory.remove(withoutHistory?.id ?? '');
    expect((await api.inventory.list()).some((entry) => entry.id === withoutHistory?.id)).toBe(
      false,
    );
  });
});

describe('mock 常用食材', () => {
  it('新增食材后出现在目录；重名返回 409', async () => {
    const api = await signedIn();
    const created = await api.ingredients.create({ name: '菠菜', defaultUnit: '把' });
    expect(created.name).toBe('菠菜');
    expect((await api.ingredients.list()).some((ing) => ing.id === created.id)).toBe(true);

    await expect(
      api.ingredients.create({ name: '菠菜', defaultUnit: '个' }),
    ).rejects.toBeInstanceOf(ApiRequestError);
    await expect(
      api.ingredients.create({ name: '菠菜', defaultUnit: '个' }),
    ).rejects.toMatchObject({ code: 'conflict', status: 409 });
  });

  it('改名不影响已关联库存商品的显示名与关联', async () => {
    const api = await signedIn();
    const renamed = await api.ingredients.update('ing-tomato', { name: '西红柿' });
    expect(renamed.name).toBe('西红柿');

    const linked = (await api.inventory.list()).find((entry) => entry.displayName === '番茄');
    expect(linked?.ingredientId).toBe('ing-tomato');
    expect(linked?.displayName).toBe('番茄');
  });

  it('删除食材把关联库存的 ingredientId 置空，不删库存', async () => {
    const api = await signedIn();
    await api.ingredients.remove('ing-broccoli');

    const linked = (await api.inventory.list()).find((entry) => entry.id === 'inv-broccoli');
    expect(linked).toBeDefined();
    expect(linked?.ingredientId).toBeNull();
    expect((await api.ingredients.list()).some((ing) => ing.id === 'ing-broccoli')).toBe(false);
  });
});
