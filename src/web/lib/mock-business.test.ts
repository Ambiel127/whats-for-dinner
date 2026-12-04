import { expect, it } from 'vitest';
import { createMockApi } from './mock';

it('mock re-resolves original name (not rawText) after create, rename and delete; zero intersections excluded', async () => {
  const api = createMockApi();
  await api.auth.login({ username: import.meta.env.VITE_MOCK_USERNAME ?? 'admin', password: import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password' });
  const recipe = await api.recipe.create({ title: '动态菜', provider: 'manual', attributionText: '自制', license: 'self-authored', ingredients: [{ name: '独特原料', rawText: '这不是原料名称', sourceQuantity: 2, sourceUnit: '个' }], steps: [] });
  expect((await api.recipe.get(recipe.id)).ingredients[0]?.ingredientId).toBeNull();
  const item = await api.inventory.create({ displayName: '独特原料', quantity: 4, unit: '个', expiryDate: '2020-01-01' });
  expect((await api.recipe.get(recipe.id)).ingredients[0]?.ingredientId).toBe(item.ingredientId);
  expect((await api.recipe.list()).find((r) => r.id === recipe.id)?.ingredients[0]?.ingredientId).toBe(item.ingredientId);
  expect((await api.recipe.recommend({ mode: 'expiring', ingredientIds: [] })).results.some((r) => r.recipe.id === recipe.id)).toBe(true);
  expect((await api.recipe.recommend({ mode: 'manual', ingredientIds: ['not-present'] })).results).toEqual([]);
  if (!item.ingredientId) throw new Error('missing ingredient');
  await api.ingredients.update(item.ingredientId, { name: '另一个名字' });
  expect((await api.recipe.get(recipe.id)).ingredients[0]?.ingredientId).toBeNull();
  await api.ingredients.remove(item.ingredientId);
  expect((await api.recipe.get(recipe.id)).ingredients[0]?.ingredientId).toBeNull();
});
