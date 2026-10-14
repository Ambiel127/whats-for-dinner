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
