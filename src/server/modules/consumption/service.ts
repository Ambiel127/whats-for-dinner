import { createHash } from 'node:crypto';
import type {
  ConsumptionEvent,
  ConsumptionInput,
  ConsumptionItem,
} from '../../../shared/schemas.js';
import type { Db } from '../../db/connection.js';
import { ConflictError, NotFoundError, ValidationError } from '../../http/errors.js';
import * as repo from './repository.js';

/**
 * 扣减/撤销服务：业务规则与事务边界所在。
 *
 * 三条不变量（父 `design.md` §4.1）：
 * 1. 确认 = 单事务内扣减当前库存 + 写事件；成功即反映到库存。
 * 2. 撤销 = 新事务加回原数量 + 写撤销事件，并翻转原事件状态；
 *    原记录保留，绝不重放历史覆盖手动修正。
 * 3. 事件明细记录「实际移动的量」，撤销加回的也是同一份。
 *
 * 所有事务用 `BEGIN IMMEDIATE`：SQLite 单写者 + 写锁串行化，
 * 并发扣减同一商品不会超卖。
 */

export type ConsumptionDeps = {
  db: Db;
  now: () => Date;
  newId: () => string;
};

/**
 * 扣减确认。显式触发才提交（prd：看菜谱不触发）。
 * 校验失败抛错 → 路由层不落库，整个事务回滚，无部分扣减。
 */
export function confirmConsumption(
  deps: ConsumptionDeps,
  input: ConsumptionInput,
): ConsumptionEvent {
  const db = deps.db;
  // 仅按请求本身计算指纹：不包含 key、当前库存，也不依赖明细顺序。
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify({
        recipeId: input.recipeId,
        recipeSource: input.recipeSource,
        recipeTitle: input.recipeTitle,
        items: input.items
          .map(({ inventoryItemId, quantity, unit }) => ({ inventoryItemId, quantity, unit }))
          .sort((a, b) =>
            a.inventoryItemId < b.inventoryItemId
              ? -1
              : a.inventoryItemId > b.inventoryItemId
                ? 1
                : 0,
          ),
      }),
    )
    .digest('hex');

  return db
    .transaction(() => {
      const prior = repo.getEventByIdempotencyKey(db, input.idempotencyKey);
      if (prior) {
        if (prior.requestHash !== requestHash) {
          throw new ConflictError('这次确认的内容已变化，请重新进入扣减确认页');
        }
        return prior.event;
      }

      // 先校验/计算全部明细，再一次提交实际移动量，零库存行不写历史。
      const seen = new Set<string>();
      const appliedItems: ConsumptionItem[] = [];
      for (const entry of input.items) {
        if (seen.has(entry.inventoryItemId)) {
          throw new ValidationError('同一件商品不能重复扣减，请合并后重试');
        }
        seen.add(entry.inventoryItemId);
        if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) {
          throw new ValidationError('扣减数量必须是正数');
        }
        const target = repo.getInventoryStock(db, entry.inventoryItemId);
        if (!target) {
          throw new NotFoundError('inventory_item', entry.inventoryItemId);
        }
        if (target.unit !== entry.unit) {
          throw new ValidationError(`「${target.displayName}」的单位已变化，请刷新后重试`);
        }
        const applied = Math.min(entry.quantity, target.quantity);
        if (applied > 0) appliedItems.push({ ...entry, quantity: applied });
      }
      if (appliedItems.length === 0) {
        throw new ConflictError('所选商品已用完，请刷新库存后重新确认');
      }

      const now = deps.now().toISOString();
      for (const entry of appliedItems) {
        repo.moveInventoryQuantity(db, entry.inventoryItemId, -entry.quantity, now);
      }

      const event = {
        id: deps.newId(),
        recipeId: input.recipeId,
        recipeSource: input.recipeSource,
        recipeTitle: input.recipeTitle,
        items: appliedItems,
        occurredAt: now,
        idempotencyKey: input.idempotencyKey,
        requestHash,
      };
      repo.insertAppliedEvent(db, event);

      const created = repo.getEventById(db, event.id);
      if (!created) throw new Error('插入扣减事件后无法读回');
      return created;
    })
    .immediate();
}

/**
 * 撤销一条扣减。加回原数量并写撤销事件，原记录保留、status 翻转为 undone。
 * 「最近做过」由 `recommend/repository.ts` 按 `status='applied'` + 无撤销反查，
 * 翻转状态即自动取消标记，无需额外处理。
 */
export function undoConsumption(deps: ConsumptionDeps, eventId: string): ConsumptionEvent {
  const now = deps.now().toISOString();
  const db = deps.db;

  return db
    .transaction(() => {
      const original = repo.getEventById(db, eventId);
      if (!original) {
        throw new NotFoundError('consumption_event', eventId);
      }
      // 撤销事件的本身不可再撤销；已撤销的扣减不可重复撤销。
      if (original.reversesEventId !== null) {
        throw new NotFoundError('consumption_event', eventId);
      }
      if (original.status === 'undone' || repo.hasReverseFor(db, eventId)) {
        throw new ConflictError('这条记录已经撤销过了');
      }

      // 先验证整笔，再加回；不允许跨单位或缺失商品的部分撤销。
      for (const entry of original.items) {
        const target = repo.getInventoryStock(db, entry.inventoryItemId);
        if (!target || target.unit !== entry.unit) {
          throw new ConflictError('库存商品或单位已变化，请核对并更正库存单位后再撤销');
        }
      }

      for (const entry of original.items) {
        repo.moveInventoryQuantity(db, entry.inventoryItemId, entry.quantity, now);
      }

      const undoEvent = {
        id: deps.newId(),
        recipeId: original.recipeId,
        recipeSource: null,
        recipeTitle: original.recipeTitle,
        reversesEventId: eventId,
        items: original.items,
        occurredAt: now,
      };
      repo.insertUndoEvent(db, undoEvent);

      const created = repo.getEventById(db, undoEvent.id);
      if (!created) throw new Error('插入撤销事件后无法读回');
      return created;
    })
    .immediate();
}

/** 全部扣减/撤销历史，按时间倒序。撤销记录不消失。 */
export function listConsumptionHistory(deps: ConsumptionDeps): ConsumptionEvent[] {
  return repo.listEvents(deps.db);
}
