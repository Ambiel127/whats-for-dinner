import type {
  IngredientMatch,
  InventoryItem,
  Recommendation,
  RecommendInput,
  RecommendResponse,
} from '../../../shared/schemas.js';
import { isPantryStaple } from '../../../shared/pantry-staples.js';
import type { Db } from '../../db/connection.js';
import { createResolver, listIngredients } from '../ingredients/service.js';
import { listInventory } from '../inventory/service.js';
import { listRecipeRecords, toRecipeDto } from '../recipes/service.js';
import type { RecipeRecord } from '../recipes/types.js';
import * as repo from './repository.js';

/**
 * 推荐服务（`design.md` §6）。
 *
 * 只依赖规范化食材（`ingredients`）与菜谱结构（`recipes`/`recipe_ingredients`）；
 * 不 import 任何 `sources/*`，不 branch on `provider` 值——换菜谱数据源不需要
 * 改这里。
 *
 * 两条硬规则（父 `prd.md` 验收标准）：
 * - 到期日只影响排序，不是食品安全判断；过期库存不自动删除、不排除推荐。
 * - 「最近做过」只加标识，不隐藏卡片、不改变排序、不使卡片看起来不可选。
 */

export type RecommendDeps = {
  db: Db;
  now: () => Date;
  newId: () => string;
};

/** 「最近做过」标记固定保留 14 天。 */
const RECENTLY_COOKED_MS = 14 * 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` 到今天的 UTC 天数差；负数 = 已过期。与前端 mock 同一算法。 */
function daysUntil(date: string, now: Date): number {
  const [y, m, d] = date.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return 0;
  const todayUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.UTC(y, m - 1, d) - todayUtcMidnight) / 86_400_000);
}

export function recommend(deps: RecommendDeps, input: RecommendInput): RecommendResponse {
  const now = deps.now();
  const resolver = createResolver(deps);

  const nameById = new Map(listIngredients(deps).map((item) => [item.id, item.name]));

  // 当前库存（quantity > 0），已按到期日排序、无到期日的在最后。
  // 不合并不同批次的商品：`inventoryItemIds` 保留具体件数（父 design.md §4.1）。
  const stockByIngredient = new Map<string, InventoryItem[]>();
  for (const item of listInventory(deps)) {
    if (item.ingredientId === null) continue;
    const list = stockByIngredient.get(item.ingredientId);
    if (list) list.push(item);
    else stockByIngredient.set(item.ingredientId, [item]);
  }

  for (const items of stockByIngredient.values()) {
    items.sort((a, b) => {
      if (a.expiryDate === b.expiryDate) return a.id.localeCompare(b.id);
      if (a.expiryDate === null) return 1;
      if (b.expiryDate === null) return -1;
      return a.expiryDate.localeCompare(b.expiryDate);
    });
  }

  /** 某食材的库存匹配：取最先到期的一件算临期天数。过期也算——不隐藏、不排除。 */
  const matchFor = (ingredientId: string): IngredientMatch => {
    const items = stockByIngredient.get(ingredientId) ?? [];
    const soonest = items.find((item) => item.expiryDate !== null);
    const expiringInDays = soonest?.expiryDate ? daysUntil(soonest.expiryDate, now) : null;
    return {
      ingredientId,
      name: nameById.get(ingredientId) ?? ingredientId,
      inventoryItemIds: items.map((item) => item.id),
      hasStock: items.length > 0,
      expiringInDays,
      isExpired: expiringInDays !== null && expiringInDays < 0,
    };
  };

  const selected = new Set(input.ingredientIds);
  const manual = input.mode === 'manual';

  const build = (record: RecipeRecord): Recommendation => {
    // 工具行不参与匹配（`design.md` §3.3）；基础调味品展示但不参与 full/partial
    // 判定（§6.3）——否则几乎没有菜谱能成为完整匹配。
    const matchable = record.ingredients.filter(
      (ingredient) => !ingredient.isTool && !isPantryStaple(ingredient.name),
    );

    const matches: IngredientMatch[] = [];
    const hitIds = new Set<string>();
    const unmappedNames: string[] = [];

    for (const ingredient of matchable) {
      const resolved = resolver.resolve(ingredient.name);
      if (!resolved) {
        // 未匹配的原料没有 ingredientId，`IngredientMatch` 表达不了，
        // 因此不进 `matches`，但必须计入缺失（`design.md` §6.3）。
        if (!unmappedNames.includes(ingredient.name)) unmappedNames.push(ingredient.name);
        continue;
      }
      if (hitIds.has(resolved.id)) continue; // 同一食材在菜谱里出现多次只算一项
      hitIds.add(resolved.id);
      matches.push(matchFor(resolved.id));
    }

    let missingIngredientNames: string[];
    let matchKind: 'full' | 'partial';
    if (manual) {
      // 手动多选：full = 菜谱包含**全部所选主食材**（父 prd.md 验收标准）。
      //
      // `matchKind` 与 `missingIngredientNames` 必须解耦：后者还要带上未命中
      // 词表的原料。它们没有 `ingredientId`，进不了 `matches`，因此前端无法
      // 通过 `hasStock` 得知它们缺货——不列在这里就在卡片上彻底不可见，
      // 用户会看到一个「完整匹配」却发现还缺东西。
      const missingSelected = [...selected]
        .filter((id) => !hitIds.has(id))
        .map((id) => nameById.get(id) ?? id);
      missingIngredientNames = [...missingSelected, ...unmappedNames];
      matchKind = missingSelected.length === 0 ? 'full' : 'partial';
    } else {
      // 到期日优先：full = 菜谱需要的食材**全部**有库存。
      missingIngredientNames = [
        ...matches.filter((match) => !match.hasStock).map((match) => match.name),
        ...unmappedNames,
      ];
      matchKind = missingIngredientNames.length === 0 ? 'full' : 'partial';
    }

    const occurredAt = repo.findLatestAppliedEventAt(deps.db, record.id);
    const cookedAt = occurredAt === null ? null : Date.parse(occurredAt);
    const recentlyCooked =
      cookedAt !== null && Number.isFinite(cookedAt) && now.getTime() - cookedAt < RECENTLY_COOKED_MS
        ? { expiresAt: new Date(cookedAt + RECENTLY_COOKED_MS).toISOString() }
        : null;

    return {
      recipe: toRecipeDto(record, resolver),
      matches,
      missingIngredientNames,
      matchKind,
      recentlyCooked,
    };
  };

  const results = listRecipeRecords(deps).map(build).filter((result) =>
    result.matches.some((match) => manual ? selected.has(match.ingredientId) : match.hasStock),
  );

  // 排序：完整匹配在前；同组内按最先到期天数升序（无到期日的最后）。
  // 「最近做过」不参与排序——标记不隐藏也不重排。
  const kindRank = (item: Recommendation): number => (item.matchKind === 'full' ? 0 : 1);
  const expiryRank = (item: Recommendation): number => {
    const days: number[] = [];
    for (const match of item.matches) {
      if (match.hasStock && match.expiringInDays !== null) {
        days.push(match.expiringInDays);
      }
    }
    return days.length === 0 ? Number.MAX_SAFE_INTEGER : Math.min(...days);
  };
  results.sort((a, b) => {
    const kindDiff = kindRank(a) - kindRank(b);
    return kindDiff !== 0 ? kindDiff : expiryRank(a) - expiryRank(b);
  });

  return { results, partial: results.some((item) => item.matchKind === 'partial') };
}
