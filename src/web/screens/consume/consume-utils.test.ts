import { describe, expect, it } from 'vitest';
import { allocateConsumption, invalidQuantity } from './consume-utils';
import type { InventoryItem, Recipe } from '../../../shared/types';

const recipe: Recipe = { id: 'r', source: { provider: 'manual', sourceId: 'r', title: '菜', url: null, attributionText: '自制', license: 'self-authored' }, imageUrl: null, steps: [], ingredients: [
  { ingredientId: 'a', rawText: '原料 2个', sourceQuantity: 2, sourceUnit: '个' },
  { ingredientId: 'a', rawText: '再加 3个', sourceQuantity: 3, sourceUnit: '个' },
  { ingredientId: 'a', rawText: '适量', sourceQuantity: null, sourceUnit: null },
] };
function batch(id: string, quantity: number, expiryDate: string | null, unit = '个'): InventoryItem {
  return { id, ingredientId: 'a', displayName: id, quantity, unit, expiryDate, productionDate: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
}
describe('actual batch allocation', () => {
  it('merges same units, uses past expiry first, null last, retains all batches once', () => {
    const { rows, shortages } = allocateConsumption(recipe, [batch('null', 5, null), batch('future', 4, '2030-01-01'), batch('past', 2, '2020-01-01'), batch('other', 10, null, '盒')]);
    expect(rows.map((row) => [row.itemId, row.prefilled])).toEqual([['past', 2], ['future', 3], ['null', 0], ['other', null]]);
    expect(shortages).toEqual([]);
  });
  it('reports shortage without crossing units or guessing unknown amounts', () => {
    const result = allocateConsumption(recipe, [batch('a', 2, null), batch('b', 100, null, '盒')]);
    expect(result.shortages).toEqual([{ ingredientId: 'a', unit: '个', quantity: 3 }]);
    expect(result.rows[1]?.prefilled).toBeNull();
  });
  it.each([NaN, Infinity, -1, 99])('invalid input %s cannot confirm', (value) => {
    expect(invalidQuantity(value, 4)).toBe(true);
    expect(invalidQuantity(null, 4)).toBe(false);
  });
});
