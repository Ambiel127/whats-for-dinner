import type { Db } from '../../db/connection.js';
import type {
  Ingredient,
  IngredientCreateInput,
  IngredientUpdateInput,
} from '../../../shared/schemas.js';
import { ConflictError, NotFoundError, ValidationError } from '../../http/errors.js';
import * as repo from './repository.js';
import { createIngredientResolver, type IngredientResolver } from './resolver.js';

/** 供其它模块（菜谱、推荐）复用解析器类型，避免直接 import `resolver.js`。 */
export type { IngredientResolver };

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
 * 名称匹配阶梯的**唯一入口**（`design.md` §3、§5.1）。
 *
 * 阶梯的有序规则与实现都在 `resolver.ts`——那里能一次性建索引，供菜谱导入
 * 与推荐这种「一次要解析几千个名字」的场景复用。本函数是单次查询的便捷入口，
 * 语义与 `createIngredientResolver(db).resolve(name)` 完全一致。
 *
 * 未命中返回 `null`（调用方决定是「缺少食材」还是创建，见 `ensureIngredientForName`）。
 */
export function resolveIngredientByName(
  deps: IngredientDeps,
  rawName: string,
): Ingredient | null {
  return createIngredientResolver(deps.db).resolve(rawName);
}

/**
 * 批量解析用：建一次索引，解析任意多个名字。
 * 菜谱导入（372 道 × 约 10 条原料）与推荐必须用这个，不要逐条调
 * `resolveIngredientByName`——那会产生数千次全表扫描。
 */
export function createResolver(deps: IngredientDeps): IngredientResolver {
  return createIngredientResolver(deps.db);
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
