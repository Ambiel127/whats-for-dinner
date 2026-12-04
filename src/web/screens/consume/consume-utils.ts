import type { InventoryItem, Recipe } from '../../../shared/types';

export type DraftRow = { itemId: string; expectedUnit: string; prefilled: number | null; fromRecipe: boolean };

/** Merge only positive, known same-unit demands, then allocate actual batches. */
export function allocateConsumption(recipe: Recipe, items: InventoryItem[]) {
  const demands = new Map<string, { ingredientId: string; unit: string; quantity: number }>();
  const ids = new Set(recipe.ingredients.flatMap((ing) => ing.ingredientId ? [ing.ingredientId] : []));
  for (const ing of recipe.ingredients) {
    if (!ing.ingredientId || !ing.sourceUnit || ing.sourceQuantity === null || !Number.isFinite(ing.sourceQuantity) || ing.sourceQuantity <= 0) continue;
    const key = JSON.stringify([ing.ingredientId, ing.sourceUnit]);
    const old = demands.get(key);
    demands.set(key, { ingredientId: ing.ingredientId, unit: ing.sourceUnit, quantity: (old?.quantity ?? 0) + ing.sourceQuantity });
  }
  const batches = items.filter((item) => item.quantity > 0 && item.ingredientId !== null && ids.has(item.ingredientId)).sort((a, b) => {
    if (a.expiryDate === b.expiryDate) return a.id.localeCompare(b.id);
    if (a.expiryDate === null) return 1;
    if (b.expiryDate === null) return -1;
    return a.expiryDate.localeCompare(b.expiryDate);
  });
  const rows: DraftRow[] = batches.map((item) => {
    const demand = demands.get(JSON.stringify([item.ingredientId, item.unit]));
    const prefilled = demand ? Math.min(item.quantity, demand.quantity) : null;
    if (demand) demand.quantity -= prefilled ?? 0;
    return { itemId: item.id, expectedUnit: item.unit, prefilled, fromRecipe: true };
  });
  return { rows, shortages: [...demands.values()].filter((demand) => demand.quantity > 0) };
}

export function invalidQuantity(value: number | null, max: number): boolean {
  return value !== null && (!Number.isFinite(value) || value < 0 || value > max);
}
