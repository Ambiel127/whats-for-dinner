import type { Db } from '../../db/connection.js';
import type { RecipeRecord, RecipeRecordIngredient } from './types.js';

/**
 * 菜谱仓储：唯一接触 SQL 的地方。
 * - 列名 snake_case → 内部 camelCase 的转换只发生在这一层。
 * - SQL 一律参数化。
 * - 三张表一次查全、在 JS 里分组，避免 N+1（`database-guidelines.md`）。
 * - 只存授权明确的内容；本层不判断授权，授权校验在 service（写入前）。
 */

type RecipeRow = {
  id: string;
  title: string;
  category: string | null;
  summary: string | null;
  provider: string;
  source_id: string;
  source_url: string | null;
  attribution: string;
  license: string;
  image_url: string | null;
  created_at: string;
  updated_at: string;
};

type RecipeIngredientRow = {
  recipe_id: string;
  position: number;
  raw_text: string;
  name: string;
  ingredient_id: string | null;
  source_quantity: number | null;
  source_unit: string | null;
  is_tool: number;
};

type RecipeStepRow = {
  recipe_id: string;
  position: number;
  text: string;
};

function toIngredient(row: RecipeIngredientRow): RecipeRecordIngredient {
  return {
    rawText: row.raw_text,
    name: row.name,
    ingredientId: row.ingredient_id,
    sourceQuantity: row.source_quantity,
    sourceUnit: row.source_unit,
    isTool: row.is_tool === 1,
  };
}

function toRecord(
  row: RecipeRow,
  ingredientRows: RecipeIngredientRow[],
  stepRows: RecipeStepRow[],
): RecipeRecord {
  return {
    id: row.id,
    source: {
      provider: row.provider,
      sourceId: row.source_id,
      title: row.title,
      url: row.source_url,
      attributionText: row.attribution,
      license: row.license,
    },
    imageUrl: row.image_url,
    ingredients: ingredientRows.map(toIngredient),
    steps: stepRows.map((step) => ({ index: step.position, text: step.text })),
  };
}

export function insertRecipe(
  db: Db,
  row: {
    id: string;
    title: string;
    category: string | null;
    summary: string | null;
    provider: string;
    sourceId: string;
    sourceUrl: string | null;
    attribution: string;
    license: string;
    imageUrl: string | null;
    createdAt: string;
    updatedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO recipes
       (id, title, category, summary, provider, source_id, source_url,
        attribution, license, image_url, created_at, updated_at)
     VALUES
       (@id, @title, @category, @summary, @provider, @sourceId, @sourceUrl,
        @attribution, @license, @imageUrl, @createdAt, @updatedAt)`,
  ).run(row);
}

export function insertIngredients(
  db: Db,
  rows: Array<{
    recipeId: string;
    position: number;
    rawText: string;
    name: string;
    ingredientId: string | null;
    sourceQuantity: number | null;
    sourceUnit: string | null;
    isTool: boolean;
  }>,
): void {
  const statement = db.prepare(
    `INSERT INTO recipe_ingredients
       (recipe_id, position, raw_text, name, ingredient_id,
        source_quantity, source_unit, is_tool)
     VALUES
       (@recipeId, @position, @rawText, @name, @ingredientId,
        @sourceQuantity, @sourceUnit, @isTool)`,
  );
  for (const row of rows) {
    statement.run({ ...row, isTool: row.isTool ? 1 : 0 });
  }
}

export function insertSteps(
  db: Db,
  rows: Array<{ recipeId: string; position: number; text: string }>,
): void {
  const statement = db.prepare(
    `INSERT INTO recipe_steps (recipe_id, position, text)
     VALUES (@recipeId, @position, @text)`,
  );
  for (const row of rows) statement.run(row);
}

export function getRecipeRecord(db: Db, id: string): RecipeRecord | null {
  const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as RecipeRow | undefined;
  if (!row) return null;
  const ingredientRows = db
    .prepare('SELECT * FROM recipe_ingredients WHERE recipe_id = ? ORDER BY position')
    .all(id) as RecipeIngredientRow[];
  const stepRows = db
    .prepare('SELECT * FROM recipe_steps WHERE recipe_id = ? ORDER BY position')
    .all(id) as RecipeStepRow[];
  return toRecord(row, ingredientRows, stepRows);
}

/**
 * 全部菜谱。三条查询（菜谱 / 原料 / 步骤）各一次，在 JS 里按 recipe_id 分组，
 * 不做 N+1。`ORDER BY title, id` 保证列表与推荐排序稳定。
 */
export function listRecipeRecords(db: Db): RecipeRecord[] {
  const recipeRows = db
    .prepare('SELECT * FROM recipes ORDER BY title, id')
    .all() as RecipeRow[];
  const ingredientRows = db
    .prepare('SELECT * FROM recipe_ingredients ORDER BY recipe_id, position')
    .all() as RecipeIngredientRow[];
  const stepRows = db
    .prepare('SELECT * FROM recipe_steps ORDER BY recipe_id, position')
    .all() as RecipeStepRow[];

  const ingredientsByRecipe = new Map<string, RecipeIngredientRow[]>();
  for (const row of ingredientRows) {
    const list = ingredientsByRecipe.get(row.recipe_id);
    if (list) list.push(row);
    else ingredientsByRecipe.set(row.recipe_id, [row]);
  }
  const stepsByRecipe = new Map<string, RecipeStepRow[]>();
  for (const row of stepRows) {
    const list = stepsByRecipe.get(row.recipe_id);
    if (list) list.push(row);
    else stepsByRecipe.set(row.recipe_id, [row]);
  }

  return recipeRows.map((row) =>
    toRecord(row, ingredientsByRecipe.get(row.id) ?? [], stepsByRecipe.get(row.id) ?? []),
  );
}

export function countRecipes(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM recipes').get() as { n: number };
  return row.n;
}
