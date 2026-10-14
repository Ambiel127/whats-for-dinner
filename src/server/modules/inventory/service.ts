import type { Db } from '../../db/connection.js';
import type { InventoryCreateInput, InventoryItem } from '../../../shared/schemas.js';
import * as repo from './repository.js';

/**
 * 库存服务：业务规则与事务边界所在。
 * M0 只提供列表与创建；数量更正、删除、归零隐藏等属于 M2。
 */

export type InventoryDeps = {
  db: Db;
  now: () => Date;
  newId: () => string;
};

export function listInventory(deps: InventoryDeps): InventoryItem[] {
  return repo.listPositive(deps.db);
}

export function createInventoryItem(
  deps: InventoryDeps,
  input: InventoryCreateInput,
): InventoryItem {
  const nowIso = deps.now().toISOString();
  return repo.insert(deps.db, {
    id: deps.newId(),
    displayName: input.displayName.trim(),
    ingredientId: input.ingredientId ?? null,
    quantity: input.quantity,
    unit: input.unit,
    productionDate: input.productionDate ?? null,
    expiryDate: input.expiryDate ?? null,
    createdAt: nowIso,
  });
}
