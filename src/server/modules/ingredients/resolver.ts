import type { Db } from '../../db/connection.js';
import type { Ingredient } from '../../../shared/schemas.js';
import { normalizeIngredientName } from '../../../shared/ingredient-names.js';
import * as repo from './repository.js';

/**
 * 名称匹配阶梯的**唯一实现**（`design.md` §5.1）。
 *
 * 为什么需要一次性快照而不是每次查库：菜谱侧有 372 道菜 × 约 10 条原料，
 * 逐条查库会产生数千次全表扫描并阻塞事件循环。更重要的是**正确性**——
 * 种子在启动时导入，那一刻用户还没有任何食材，若把匹配结果静态写死，
 * 372 道菜会永久全部未匹配；而设计意图是「用户在库存里输入 HowToCook 里的
 * 名字后就能匹配上」（`design.md` §5.2）。因此匹配必须在**读取时**对当前
 * 词表实时求值。
 *
 * 阶梯有序、首个命中即停：
 * - 第 0 级：归一化（全角→半角、折叠空白、trim）。
 * - 第 1 级：规范名精确相等（先原始名，再归一化比较）。
 * - 第 2 级：`ingredient_aliases` 精确相等（`番茄` → `西红柿`）。
 * - 第 3 级：双向包含，取最长匹配（`大西红柿` ⊃ `西红柿`；`小白菜` 同时含
 *   `白菜` 与 `小白菜`，取 `小白菜`）。
 *
 * 不做相似度：`白菜`/`小白菜`/`娃娃菜` 是三种不同的菜，相似度算法会混淆，
 * 然后推荐出用户冰箱里没有的菜。静默的错误匹配比「缺少食材」这个诚实答案糟糕。
 */

export type IngredientResolver = {
  /** 未命中返回 `null`（调用方决定是「缺少食材」还是创建）。 */
  resolve(rawName: string): Ingredient | null;
};

type Indexed = { ingredient: Ingredient; normalized: string };

export function createIngredientResolver(db: Db): IngredientResolver {
  const all = repo.listIngredients(db);

  const byRawName = new Map<string, Ingredient>();
  const byNormalizedName = new Map<string, Ingredient>();
  const indexed: Indexed[] = [];

  for (const ingredient of all) {
    byRawName.set(ingredient.name, ingredient);
    const normalized = normalizeIngredientName(ingredient.name);
    if (!byNormalizedName.has(normalized)) byNormalizedName.set(normalized, ingredient);
    indexed.push({ ingredient, normalized });
  }

  // 第 3 级按长度降序，首个命中即最长匹配；同长按名字排序，保证结果稳定。
  indexed.sort(
    (a, b) => b.normalized.length - a.normalized.length || a.normalized.localeCompare(b.normalized),
  );

  const byAlias = new Map<string, Ingredient>();
  for (const alias of repo.listAliases(db)) {
    const target = byRawName.get(alias.ingredientName);
    if (!target) continue;
    if (!byAlias.has(alias.alias)) byAlias.set(alias.alias, target);
    const normalizedAlias = normalizeIngredientName(alias.alias);
    if (!byAlias.has(normalizedAlias)) byAlias.set(normalizedAlias, target);
  }

  return {
    resolve(rawName: string): Ingredient | null {
      const trimmed = rawName.trim();
      if (trimmed === '') return null;

      // 第 1 级：原始名精确相等（命中即返回，绝大多数情况）。
      const exact = byRawName.get(trimmed);
      if (exact) return exact;

      const normalized = normalizeIngredientName(trimmed);
      const normalizedExact = byNormalizedName.get(normalized);
      if (normalizedExact) return normalizedExact;

      // 第 2 级：别名表精确相等。
      const aliasHit = byAlias.get(trimmed) ?? byAlias.get(normalized);
      if (aliasHit) return aliasHit;

      // 第 3 级：双向包含，取最长匹配。
      for (const candidate of indexed) {
        const name = candidate.normalized;
        if (name === '' || name === normalized) continue;
        if (normalized.includes(name) || name.includes(normalized)) return candidate.ingredient;
      }
      return null;
    },
  };
}
