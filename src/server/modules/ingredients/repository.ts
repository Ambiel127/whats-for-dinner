import type { Ingredient } from '../../../shared/schemas.js';
import type { Db } from '../../db/connection.js';

/**
 * 常用食材仓储：唯一接触 SQL 的地方。
 * - 列名 snake_case → DTO camelCase 的转换只发生在这一层。
 * - SQL 一律参数化。
 * - `ingredients` 表只由用户动作写入（见 `service.ts` 的 `ensureIngredientForName`）。
 */

type IngredientRow = {
  id: string;
  name: string;
  default_unit: string;
  created_at: string;
};

function toIngredient(row: IngredientRow): Ingredient {
  return {
    id: row.id,
    name: row.name,
    defaultUnit: row.default_unit,
  };
}

/** 全部常用食材，按名称排序，列表展示稳定。 */
export function listIngredients(db: Db): Ingredient[] {
  const rows = db
    .prepare('SELECT * FROM ingredients ORDER BY name')
    .all() as IngredientRow[];
  return rows.map(toIngredient);
}

export function getIngredientById(db: Db, id: string): Ingredient | null {
  const row = db.prepare('SELECT * FROM ingredients WHERE id = ?').get(id) as
    | IngredientRow
    | undefined;
  return row ? toIngredient(row) : null;
}

/** 规范名精确相等（未归一化）；归一化匹配在 service 层完成。 */
export function getIngredientByName(db: Db, name: string): Ingredient | null {
  const row = db.prepare('SELECT * FROM ingredients WHERE name = ?').get(name) as
    | IngredientRow
    | undefined;
  return row ? toIngredient(row) : null;
}

/**
 * 别名精确匹配（匹配阶梯第 2 级）。`ingredient_aliases.alias` 是主键，
 * 一个别名只指向一条规范化食材。M3 只读：不预置别名，也不在导入时创建。
 */
export function getIngredientByAlias(db: Db, alias: string): Ingredient | null {
  const row = db
    .prepare(
      `SELECT i.* FROM ingredient_aliases a
       JOIN ingredients i ON i.id = a.ingredient_id
       WHERE a.alias = ?`,
    )
    .get(alias) as IngredientRow | undefined;
  return row ? toIngredient(row) : null;
}

/**
 * 全部别名及其指向的规范名。供 `resolver.ts` 一次性建索引（避免逐条查库）。
 * 别名表只读：M3 不预置别名，也不在菜谱导入时创建。
 */
export function listAliases(db: Db): Array<{ alias: string; ingredientName: string }> {
  return db
    .prepare(
      `SELECT a.alias AS alias, i.name AS ingredientName
       FROM ingredient_aliases a
       JOIN ingredients i ON i.id = a.ingredient_id
       ORDER BY a.alias`,
    )
    .all() as Array<{ alias: string; ingredientName: string }>;
}

export function insertIngredient(
  db: Db,
  ingredient: { id: string; name: string; defaultUnit: string; createdAt: string },
): Ingredient {
  db.prepare(
    `INSERT INTO ingredients (id, name, default_unit, created_at)
     VALUES (@id, @name, @defaultUnit, @createdAt)`,
  ).run(ingredient);

  const created = getIngredientById(db, ingredient.id);
  if (!created) throw new Error('insert 后无法读回食材行');
  return created;
}

export function updateIngredient(
  db: Db,
  id: string,
  input: { name: string; defaultUnit: string },
): Ingredient {
  db.prepare('UPDATE ingredients SET name = @name, default_unit = @defaultUnit WHERE id = @id').run({
    id,
    ...input,
  });

  const updated = getIngredientById(db, id);
  if (!updated) throw new Error('update 后无法读回食材行');
  return updated;
}

/**
 * 删除常用食材。`inventory_items.ingredient_id` 是 `ON DELETE SET NULL`，
 * 已关联的库存商品会解除关联但**不会**被级联删除；`ingredient_aliases` 是
 * `ON DELETE CASCADE`（M3 才会用到）。
 */
export function deleteIngredient(db: Db, id: string): void {
  db.prepare('DELETE FROM ingredients WHERE id = ?').run(id);
}
