import type { InventoryItem } from '../../../shared/schemas.js';
import type { Db } from '../../db/connection.js';

/**
 * 库存仓储：唯一接触 SQL 的地方。
 * - 列名 snake_case → DTO camelCase 的转换只发生在这一层。
 * - SQL 一律参数化。
 * - 「数量 > 0」的过滤写在 SQL 里，调用方无法忘记。
 */

type InventoryRow = {
  id: string;
  display_name: string;
  ingredient_id: string | null;
  quantity: number;
  unit: string;
  production_date: string | null;
  expiry_date: string | null;
  created_at: string;
  updated_at: string;
};

function toInventoryItem(row: InventoryRow): InventoryItem {
  return {
    id: row.id,
    displayName: row.display_name,
    ingredientId: row.ingredient_id,
    quantity: row.quantity,
    unit: row.unit,
    productionDate: row.production_date,
    expiryDate: row.expiry_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 当前库存：隐藏数量为 0 的行；无到期日的排在最后（SQLite 默认把 NULL 排最前）。 */
export function listPositive(db: Db): InventoryItem[] {
  const rows = db
    .prepare(
      `SELECT * FROM inventory_items
       WHERE quantity > 0
       ORDER BY expiry_date IS NULL, expiry_date, created_at`,
    )
    .all() as InventoryRow[];
  return rows.map(toInventoryItem);
}

/** 含历史在内的行；M2 的更正/删除会用到，数量为 0 也会返回。 */
export function getById(db: Db, id: string): InventoryItem | null {
  const row = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) as
    | InventoryRow
    | undefined;
  return row ? toInventoryItem(row) : null;
}

export function insert(
  db: Db,
  item: {
    id: string;
    displayName: string;
    ingredientId: string | null;
    quantity: number;
    unit: string;
    productionDate: string | null;
    expiryDate: string | null;
    createdAt: string;
  },
): InventoryItem {
  db.prepare(
    `INSERT INTO inventory_items
       (id, display_name, ingredient_id, quantity, unit,
        production_date, expiry_date, created_at, updated_at)
     VALUES
       (@id, @displayName, @ingredientId, @quantity, @unit,
        @productionDate, @expiryDate, @createdAt, @createdAt)`,
  ).run(item);

  const created = getById(db, item.id);
  if (!created) throw new Error('insert 后无法读回库存行');
  return created;
}

/**
 * 手动更正：一次纯 `UPDATE`。
 *
 * 接收的是**已经合并好的完整值**（service 负责把「本次改了什么」与当前值
 * 合并），仓储不判断哪些字段变了。`ingredient_id` 不在这里改：改商品名
 * 不代表这件东西变成了另一种食材（见 `service.ts` 的说明）。
 */
export function updateItem(
  db: Db,
  id: string,
  values: {
    displayName: string;
    quantity: number;
    unit: string;
    expiryDate: string | null;
    updatedAt: string;
  },
): InventoryItem {
  db.prepare(
    `UPDATE inventory_items
        SET display_name = @displayName,
            quantity     = @quantity,
            unit         = @unit,
            expiry_date  = @expiryDate,
            updated_at   = @updatedAt
      WHERE id = @id`,
  ).run({ id, ...values });

  const updated = getById(db, id);
  if (!updated) throw new Error('update 后无法读回库存行');
  return updated;
}

/**
 * 这件商品是否被扣减过。
 *
 * `consumption_event_items` 对 `inventory_items` 没有级联删除，所以有历史
 * 关联的商品删除会留下孤儿行——service 据此拒绝删除（`design.md` §4.1 不变量 2）。
 */
export function hasConsumptionHistory(db: Db, inventoryItemId: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM consumption_event_items WHERE inventory_item_id = ? LIMIT 1')
    .get(inventoryItemId);
  return row !== undefined;
}

/** 物理删除。调用方必须先确认没有扣减历史。 */
export function deleteItem(db: Db, id: string): void {
  db.prepare('DELETE FROM inventory_items WHERE id = ?').run(id);
}
