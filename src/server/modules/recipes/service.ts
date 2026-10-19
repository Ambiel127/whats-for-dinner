import type { Db } from '../../db/connection.js';
import type {
  Recipe,
  RecipeImportFailure,
  RecipeImportInput,
  RecipeImportResult,
} from '../../../shared/schemas.js';
import {
  KNOWN_RECIPE_LICENSES,
  RecipeImportInputSchema,
} from '../../../shared/schemas.js';
import { isKitchenTool, stripAnnotations } from '../../../shared/kitchen-tools.js';
import { AppError, NotFoundError, ValidationError } from '../../http/errors.js';
import { createResolver, type IngredientResolver } from '../ingredients/service.js';
import * as repo from './repository.js';
import type { RecipeRecord } from './types.js';

/**
 * 菜谱服务：业务规则与事务边界所在。
 *
 * 三条录入路径（HowToCook 种子 / JSON 导入 / 应用内表单）产出同一个
 * `RecipeImportInput`，由 `writeRecipe` **唯一一个写入函数**落库
 * （`design.md` §3.1）。
 *
 * 两条硬约束：
 * 1. `license` 缺失或未知 → 拒绝（父 `design.md` §4.2）。
 * 2. 菜谱侧只调 `resolveIngredientByName`（只读），**绝不**调
 *    `ensureIngredientForName`。导入 372 道菜不创建任何食材条目。
 */

export type RecipeDeps = {
  db: Db;
  now: () => Date;
  newId: () => string;
};

const KNOWN_LICENSES = new Set(KNOWN_RECIPE_LICENSES.map((license) => license.toLowerCase()));

/** 授权标识是否已知。比较忽略大小写与首尾空白。 */
export function isKnownLicense(license: string): boolean {
  return KNOWN_LICENSES.has(license.trim().toLowerCase());
}

export function listRecipeRecords(deps: RecipeDeps): RecipeRecord[] {
  return repo.listRecipeRecords(deps.db);
}

/** 找不到返回 null（供 `RecipeSource.getById` 使用，不抛错）。 */
export function findRecipeRecord(deps: RecipeDeps, id: string): RecipeRecord | null {
  return repo.getRecipeRecord(deps.db, id);
}

export function getRecipeRecord(deps: RecipeDeps, id: string): RecipeRecord {
  const record = repo.getRecipeRecord(deps.db, id);
  if (!record) throw new NotFoundError('recipe', id);
  return record;
}

/**
 * 内部形态 → DTO：丢掉 `isTool` 与原料 `name`（前端不需要）。
 *
 * `ingredientId` **在读取时实时解析**，而不是回放导入时写下的值：种子在启动时
 * 导入，那一刻用户还没有任何食材，静态值会让每道菜永久显示「缺少」。用户之后
 * 在库存里输入 HowToCook 用过的名字，就应该立刻匹配上（`design.md` §5.2）。
 */
export function toRecipeDto(record: RecipeRecord, resolver: IngredientResolver): Recipe {
  return {
    id: record.id,
    source: record.source,
    imageUrl: record.imageUrl,
    ingredients: record.ingredients.map((ingredient) => ({
      rawText: ingredient.rawText,
      ingredientId: resolver.resolve(ingredient.name)?.id ?? null,
      sourceQuantity: ingredient.sourceQuantity,
      sourceUnit: ingredient.sourceUnit,
    })),
    steps: record.steps,
  };
}

export function listRecipes(deps: RecipeDeps): Recipe[] {
  const resolver = createResolver(deps);
  return listRecipeRecords(deps).map((record) => toRecipeDto(record, resolver));
}

export function getRecipe(deps: RecipeDeps, id: string): Recipe {
  return toRecipeDto(getRecipeRecord(deps, id), createResolver(deps));
}

/** 找不到返回 null（不抛错）。`RecipeSource.getById` 用这个。 */
export function findRecipe(deps: RecipeDeps, id: string): Recipe | null {
  const record = findRecipeRecord(deps, id);
  return record ? toRecipeDto(record, createResolver(deps)) : null;
}

export function countRecipes(deps: RecipeDeps): number {
  return repo.countRecipes(deps.db);
}

/**
 * 唯一写入函数。三条录入路径共用；调用方负责把外部格式解析成 `RecipeImportInput`。
 */
export function writeRecipe(deps: RecipeDeps, input: RecipeImportInput): RecipeRecord {
  const license = input.license.trim();
  if (!isKnownLicense(license)) {
    throw new ValidationError(`「${input.title.trim()}」的授权标识无法确认，已拒绝导入`);
  }

  const id = deps.newId();
  const title = input.title.trim();
  const sourceId = (input.sourceId ?? id).trim() || id;
  const timestamp = deps.now().toISOString();
  // 一次建索引，整道菜共用——不要逐条调 resolveIngredientByName。
  const resolver = createResolver(deps);

  return deps.db.transaction(() => {
    repo.insertRecipe(deps.db, {
      id,
      title,
      category: input.category?.trim() ?? null,
      summary: input.summary?.trim() ?? null,
      provider: input.provider.trim(),
      sourceId,
      sourceUrl: input.sourceUrl ?? null,
      attribution: input.attributionText.trim(),
      license,
      imageUrl: input.imageUrl ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    const ingredients = input.ingredients.map((ingredient, position) => {
      const rawName = ingredient.name.trim();
      const name = stripAnnotations(rawName) || rawName;
      // 只读解析：未命中留空，推荐时表现为「缺少食材」。绝不创建食材。
      // 这里写下的值只是导入时的快照；读取路径（toRecipeDto / recommend）
      // 一律实时重解析，因此用户后续补充食材或别名会立刻生效。
      const resolved = resolver.resolve(name);
      return {
        recipeId: id,
        position,
        rawText: ingredient.rawText?.trim() || rawName,
        name,
        ingredientId: resolved?.id ?? null,
        sourceQuantity: ingredient.sourceQuantity ?? null,
        sourceUnit: ingredient.sourceUnit ?? null,
        isTool: ingredient.isTool ?? isKitchenTool(name),
      };
    });
    repo.insertIngredients(deps.db, ingredients);

    repo.insertSteps(
      deps.db,
      input.steps.map((text, index) => ({
        recipeId: id,
        position: index + 1,
        text: text.trim(),
      })),
    );

    const created = repo.getRecipeRecord(deps.db, id);
    if (!created) throw new Error('insert 后无法读回菜谱');
    return created;
  })();
}

/**
 * 批量导入。逐条校验并汇总失败原因，而不是整批 400——用户粘贴 300 条时，
 * 一条坏记录不应让其余 299 条全部失败（`design.md` §7 导入结果摘要）。
 */
export function importRecipes(deps: RecipeDeps, items: unknown[]): RecipeImportResult {
  let imported = 0;
  const failures: RecipeImportFailure[] = [];

  items.forEach((item, index) => {
    const parsed = RecipeImportInputSchema.safeParse(item);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      failures.push({ index, reason: issue?.message ?? '记录格式不正确' });
      return;
    }
    try {
      writeRecipe(deps, parsed.data);
      imported += 1;
    } catch (err) {
      if (err instanceof AppError) {
        failures.push({ index, reason: err.message });
        return;
      }
      throw err;
    }
  });

  return { imported, failures };
}

/**
 * 启动时把内置种子导入空库。已有菜谱时不动（幂等）；返回本次导入条数。
 */
export function seedRecipesIfEmpty(deps: RecipeDeps, items: unknown[]): number {
  if (repo.countRecipes(deps.db) > 0) return 0;
  return importRecipes(deps, items).imported;
}
