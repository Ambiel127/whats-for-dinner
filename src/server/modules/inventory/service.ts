import type { Db } from '../../db/connection.js';
import type {
  InventoryCreateInput,
  InventoryItem,
  InventoryUpdateInput,
} from '../../../shared/schemas.js';
import { ConflictError, NotFoundError } from '../../http/errors.js';
import { ensureIngredientForName } from '../ingredients/service.js';
import * as repo from './repository.js';

/**
 * 库存服务：业务规则与事务边界所在。
 *
 * M2 提供列表、录入、手动更正与删除。扣减/撤销（写事件、事务内同时改数量）
 * 属于 M4，不在这里。
 *
 * 三条不变量（`design.md` §4.1）：
 * 1. 手动更正是一次纯 `UPDATE`，**不写任何事件**，也不改写既有事件。
 * 2. 有扣减历史的商品不能删除；没有历史的误录商品可以。
 * 3. 数量归零只影响列表展示，不删除行、不影响历史。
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
  const displayName = input.displayName.trim();

  // 用户亲手输入的名字：命中已有常用食材则复用，未命中则自动记一条。
  // 这是词表唯一的自动写入路径（见 ingredients/service.ts 的约束说明）。
  const ingredientId =
    input.ingredientId ?? ensureIngredientForName(deps, displayName, input.unit).id;

  return repo.insert(deps.db, {
    id: deps.newId(),
    displayName,
    ingredientId,
    quantity: input.quantity,
    unit: input.unit,
    productionDate: input.productionDate ?? null,
    expiryDate: input.expiryDate ?? null,
    createdAt: deps.now().toISOString(),
  });
}

/**
 * 手动更正当前库存值。纯 `UPDATE`，不产生任何调整流水。
 *
 * `ingredient_id` **不随商品名改动而重新匹配**。改商品名不等于这件东西变成了
 * 另一种食材：把「牛奶」改成「伊利牛奶」若重新匹配，会新建一条品牌名食材，
 * 反而让 M3 的菜谱「牛奶」匹配不上。保持映射稳定，用户可在 M3 的食材页
 * 通过改名/合并来修正。
 *
 * `expiryDate` 的三态：`undefined` = 本次不改；`null` = 清除到期日；
 * 字符串 = 设为该日期。
 */
export function updateInventoryItem(
  deps: InventoryDeps,
  id: string,
  input: InventoryUpdateInput,
): InventoryItem {
  const current = repo.getById(deps.db, id);
  if (!current) throw new NotFoundError('inventory_item', id);

  return repo.updateItem(deps.db, id, {
    displayName: input.displayName === undefined ? current.displayName : input.displayName.trim(),
    quantity: input.quantity ?? current.quantity,
    unit: input.unit ?? current.unit,
    expiryDate: input.expiryDate === undefined ? current.expiryDate : input.expiryDate,
    updatedAt: deps.now().toISOString(),
  });
}

/**
 * 删除误录商品。有扣减/撤销历史时拒绝——历史必须可查，不能让删除把
 * `consumption_event_items` 变成孤儿行。
 *
 * 错误文案给出下一步动作，而不只是报告失败。
 */
export function deleteInventoryItem(deps: InventoryDeps, id: string): void {
  const current = repo.getById(deps.db, id);
  if (!current) throw new NotFoundError('inventory_item', id);

  if (repo.hasConsumptionHistory(deps.db, id)) {
    throw new ConflictError('这件商品有扣减记录，不能删除；把数量改成 0 就能从列表里隐藏');
  }

  repo.deleteItem(deps.db, id);
}
