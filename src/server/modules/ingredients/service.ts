import type { Db } from '../../db/connection.js';
import type {
  Ingredient,
  IngredientCreateInput,
  IngredientUpdateInput,
} from '../../../shared/schemas.js';
import { ConflictError, NotFoundError, ValidationError } from '../../http/errors.js';
import { normalizeIngredientName } from '../../../shared/ingredient-names.js';
import * as repo from './repository.js';

/**
 * 常用食材服务：业务规则与事务边界所在。
 *
 * 「常用食材」是一份会自动长大的记忆（本任务 `prd.md`）：库存录入时自动创建，
 * 用户可事后改名/改默认单位。它不是需要维护的分类目录，也不是菜谱侧的写入目标。
 */

export type IngredientDeps = {
  db: Db;
  now: () => Date;
  newId: () => string;
};

export function listIngredients(deps: IngredientDeps): Ingredient[] {
  return repo.listIngredients(deps.db);
}

/**
 * 名称匹配阶梯的**唯一入口**（`design.md` §3）。
 *
 * M2 只实现第 0、1 级：归一化 + 规范名精确相等；未命中返回 `null`。
 * M3 在此扩展第 2 级（`ingredient_aliases` 精确相等）与第 3 级（双向包含，
 * 取最长匹配）。扩展时保持「有序、首个命中即停」，不要在别处另起一套匹配。
 *
 * 先查原始名（命中即返回，绝大多数情况），再退回归一化比较。归一化相等是
 * 精确相等的超集，因此两条路径不会给出互相矛盾的答案。
 */
export function resolveIngredientByName(
  deps: IngredientDeps,
  rawName: string,
): Ingredient | null {
  const trimmed = rawName.trim();
  if (trimmed === '') return null;

  const exact = repo.getIngredientByName(deps.db, trimmed);
  if (exact) return exact;

  const normalized = normalizeIngredientName(trimmed);
  return (
    repo
      .listIngredients(deps.db)
      .find((ingredient) => normalizeIngredientName(ingredient.name) === normalized) ?? null
  );
}

export function createIngredient(
  deps: IngredientDeps,
  input: IngredientCreateInput,
): Ingredient {
  const name = input.name.trim();
  if (name === '') throw new ValidationError('请输入食材名称');

  const existing = resolveIngredientByName(deps, name);
  if (existing) throw new ConflictError(`「${existing.name}」已经在常用食材里了`);

  return repo.insertIngredient(deps.db, {
    id: deps.newId(),
    name,
    defaultUnit: input.defaultUnit,
    createdAt: deps.now().toISOString(),
  });
}

export function updateIngredient(
  deps: IngredientDeps,
  id: string,
  input: IngredientUpdateInput,
): Ingredient {
  const current = repo.getIngredientById(deps.db, id);
  if (!current) throw new NotFoundError('ingredient', id);

  const name = input.name === undefined ? current.name : input.name.trim();
  if (name === '') throw new ValidationError('请输入食材名称');

  if (name !== current.name) {
    const clash = resolveIngredientByName(deps, name);
    if (clash && clash.id !== id) {
      throw new ConflictError(`「${clash.name}」已经在常用食材里了`);
    }
  }

  return repo.updateIngredient(deps.db, id, {
    name,
    defaultUnit: input.defaultUnit ?? current.defaultUnit,
  });
}

/**
 * 删除常用食材。已关联的库存商品会解除关联（`ON DELETE SET NULL`）但**不会**
 * 被级联删除——库存是用户维护的事实，不因为词表整理而消失。
 */
export function deleteIngredient(deps: IngredientDeps, id: string): void {
  const current = repo.getIngredientById(deps.db, id);
  if (!current) throw new NotFoundError('ingredient', id);
  repo.deleteIngredient(deps.db, id);
}

/**
 * 库存录入专用：命中已有常用食材则复用，未命中则新建一条。
 *
 * ⚠️ **只允许在「用户亲手输入了这个名字」的路径上调用。**
 * - 库存的手动录入（`inventory/service.ts`）：可以。
 * - 菜谱侧解析原料名（M3）：**禁止**。菜谱侧只能 `resolveIngredientByName`
 *   做只读解析，未命中就留空。换一个菜谱数据源就会把用户词表污染一遍，
 *   而父 `prd.md` 要求「更换菜谱数据源不应要求重做库存模型」。
 * - OCR 候选（M5）：**禁止**。一次批量识别会灌满噪声条目；未命中留空是安全
 *   且诚实的——M3 匹配不到就是「缺少食材」。
 *
 * 区别只在于一件事：用户是否亲手输入了这个名字（`design.md` §4）。
 */
export function ensureIngredientForName(
  deps: IngredientDeps,
  rawName: string,
  defaultUnit: string,
): Ingredient {
  const existing = resolveIngredientByName(deps, rawName);
  if (existing) return existing;
  return createIngredient(deps, { name: rawName.trim(), defaultUnit });
}
