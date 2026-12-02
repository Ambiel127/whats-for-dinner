import type { ConsumptionEvent, ConsumptionItem } from '../../../shared/schemas.js';
import type { Db } from '../../db/connection.js';

/**
 * 扣减/撤销仓储：唯一接触 SQL 的地方。
 *
 * 事件历史永不删除（`003_consumption.sql` 注释）；撤销写新事件并翻转
 * 原事件状态，不覆盖原记录。当前库存的唯一真值是 `inventory_items.quantity`，
 * 绝不通过重放事件重算。
 */

type EventRow = {
  id: string;
  recipe_id: string | null;
  recipe_source: string | null;
  recipe_title: string | null;
  status: 'applied' | 'undone';
  reverses_event_id: string | null;
  occurred_at: string;
};

type EventItemRow = {
  inventory_item_id: string;
  quantity: number;
  unit: string;
};

function toConsumptionEvent(row: EventRow, items: ConsumptionItem[]): ConsumptionEvent {
  return {
    id: row.id,
    recipeId: row.recipe_id,
    recipeTitle: row.recipe_title,
    status: row.status,
    items,
    reversesEventId: row.reverses_event_id,
    occurredAt: row.occurred_at,
  };
}

function eventItemsFor(db: Db, eventId: string): ConsumptionItem[] {
  const rows = db
    .prepare(
      `SELECT inventory_item_id, quantity, unit
         FROM consumption_event_items
        WHERE event_id = ?
        ORDER BY inventory_item_id`,
    )
    .all(eventId) as EventItemRow[];
  return rows.map((row) => ({
    inventoryItemId: row.inventory_item_id,
    quantity: row.quantity,
    unit: row.unit,
  }));
}

export function getEventById(db: Db, id: string): ConsumptionEvent | null {
  const row = db.prepare('SELECT * FROM consumption_events WHERE id = ?').get(id) as
    EventRow | undefined;
  if (!row) return null;
  return toConsumptionEvent(row, eventItemsFor(db, id));
}

/** 内部幂等元数据与公开事件分开返回，不泄漏到事件 DTO。 */
export function getEventByIdempotencyKey(
  db: Db,
  key: string,
): { event: ConsumptionEvent; requestHash: string | null } | null {
  const row = db.prepare('SELECT * FROM consumption_events WHERE idempotency_key = ?').get(key) as
    (EventRow & { request_hash: string | null }) | undefined;
  if (!row) return null;
  return {
    event: toConsumptionEvent(row, eventItemsFor(db, row.id)),
    requestHash: row.request_hash,
  };
}

/** 确认事务内读取当前库存，包括已归零的商品。 */
export function getInventoryStock(
  db: Db,
  id: string,
): { quantity: number; unit: string; displayName: string } | null {
  const row = db
    .prepare('SELECT quantity, unit, display_name FROM inventory_items WHERE id = ?')
    .get(id) as { quantity: number; unit: string; display_name: string } | undefined;
  return row ? { quantity: row.quantity, unit: row.unit, displayName: row.display_name } : null;
}

/** 确认/撤销在同一事务中移动实际数量，不重放历史或改动其他库存字段。 */
export function moveInventoryQuantity(db: Db, id: string, amount: number, updatedAt: string): void {
  db.prepare(
    `UPDATE inventory_items
        SET quantity = quantity + @amount, updated_at = @updatedAt
      WHERE id = @id`,
  ).run({ id, amount, updatedAt });
}

/** 是否存在某条撤销事件指向该事件（= 该扣减已被撤销）。 */
export function hasReverseFor(db: Db, eventId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM consumption_events
        WHERE reverses_event_id = ? AND status = 'undone' LIMIT 1`,
    )
    .get(eventId);
  return row !== undefined;
}

/** 按时间倒序的全部事件（含已撤销的），撤销记录不消失。 */
export function listEvents(db: Db): ConsumptionEvent[] {
  const rows = db
    .prepare('SELECT * FROM consumption_events ORDER BY occurred_at DESC, id DESC')
    .all() as EventRow[];
  return rows.map((row) => toConsumptionEvent(row, eventItemsFor(db, row.id)));
}

/**
 * 事务内写一条扣减事件 + 明细。`occurredAt` 由 service 传入，
 * 保证事件与库存变更同一时间戳。
 */
export function insertAppliedEvent(
  db: Db,
  event: {
    id: string;
    recipeId: string | null;
    recipeSource: string | null;
    recipeTitle: string | null;
    items: ConsumptionItem[];
    occurredAt: string;
    idempotencyKey: string;
    requestHash: string;
  },
): void {
  db.prepare(
    `INSERT INTO consumption_events
       (id, recipe_id, recipe_source, recipe_title, status, reverses_event_id, occurred_at,
        idempotency_key, request_hash)
     VALUES (@id, @recipeId, @recipeSource, @recipeTitle, 'applied', NULL, @occurredAt,
             @idempotencyKey, @requestHash)`,
  ).run({
    id: event.id,
    recipeId: event.recipeId,
    recipeSource: event.recipeSource,
    recipeTitle: event.recipeTitle,
    occurredAt: event.occurredAt,
    idempotencyKey: event.idempotencyKey,
    requestHash: event.requestHash,
  });
  insertEventItems(db, event.id, event.items);
}

/**
 * 事务内写一条撤销事件 + 明细，并把被撤销的原事件 status 翻为 'undone'。
 * 原记录保留（历史可查），不删除。
 */
export function insertUndoEvent(
  db: Db,
  event: {
    id: string;
    recipeId: string | null;
    recipeSource: string | null;
    recipeTitle: string | null;
    reversesEventId: string;
    items: ConsumptionItem[];
    occurredAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO consumption_events
       (id, recipe_id, recipe_source, recipe_title, status, reverses_event_id, occurred_at)
     VALUES (@id, @recipeId, @recipeSource, @recipeTitle, 'undone', @reversesEventId, @occurredAt)`,
  ).run({
    id: event.id,
    recipeId: event.recipeId,
    recipeSource: event.recipeSource,
    recipeTitle: event.recipeTitle,
    reversesEventId: event.reversesEventId,
    occurredAt: event.occurredAt,
  });
  insertEventItems(db, event.id, event.items);

  db.prepare(
    `UPDATE consumption_events
        SET status = 'undone'
      WHERE id = ? AND status = 'applied'`,
  ).run(event.reversesEventId);
}

function insertEventItems(db: Db, eventId: string, items: ConsumptionItem[]): void {
  const stmt = db.prepare(
    `INSERT INTO consumption_event_items (event_id, inventory_item_id, quantity, unit)
     VALUES (@eventId, @inventoryItemId, @quantity, @unit)`,
  );
  for (const item of items) {
    stmt.run({
      eventId,
      inventoryItemId: item.inventoryItemId,
      quantity: item.quantity,
      unit: item.unit,
    });
  }
}
