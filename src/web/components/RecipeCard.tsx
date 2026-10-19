import type { IngredientMatch, Recommendation } from '../../shared/types';
import { StatusBadge } from './StatusBadge';

/** 类型守卫：把 `expiringInDays` 从 `number | null` 收窄到 `number`，不用断言。 */
function hasExpiryDays(match: IngredientMatch): match is IngredientMatch & { expiringInDays: number } {
  return match.hasStock && match.expiringInDays !== null;
}

/**
 * 推荐结果卡（原型 `.card.warn` / 推荐列表项）。
 * 整卡可点；「最近做过」只是标记——不禁用、不置顶置底、不改排序。
 */
export function RecipeCard({
  recommendation,
  onOpen,
}: {
  recommendation: Recommendation;
  onOpen: () => void;
}) {
  const { recipe, matches, matchKind, missingIngredientNames, recentlyCooked } = recommendation;

  // 到期提示取「已有库存且最先到期」的那一项：代表这道菜最该尽快做的原因。
  const dated = matches.filter(hasExpiryDays).sort((a, b) => a.expiringInDays - b.expiringInDays);
  const soonest = dated[0];
  const days = soonest?.expiringInDays ?? null;
  const expiryText =
    soonest && days !== null
      ? `${soonest.name}${expiryLabel(days)}`
      : null;

  const stockedCount = matches.filter((match) => match.hasStock).length;
  const stockText =
    matches.length === 0
      ? null
      : stockedCount === matches.length
        ? `库存齐 ${stockedCount}/${matches.length}`
        : `库存 ${stockedCount}/${matches.length}`;

  // `matches` 只包含解析到词表的原料。未命中的原料（菜谱里写了、词表里没有）
  // 没有 `ingredientId`，进不了 `matches`——不在这里点名，用户会看到一个
  // 「缺 1 项」却不知道缺什么（prd.md：部分匹配必须明确标出未命中食材）。
  const matchedNames = new Set(matches.map((match) => match.name));
  const namedMissing = missingIngredientNames.filter((name) => !matchedNames.has(name));

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-card border border-border bg-surface p-4 text-left active:bg-surface-sunken"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[17px] font-semibold text-ink">{recipe.source.title}</span>
        <span className="flex flex-none gap-[6px]">
          {recentlyCooked ? <StatusBadge tone="neutral">最近做过</StatusBadge> : null}
          {matchKind === 'partial' ? (
            <StatusBadge tone="miss">{`缺 ${missingIngredientNames.length} 项`}</StatusBadge>
          ) : null}
        </span>
      </div>

      <p className="mt-[6px] text-[13px] leading-relaxed text-ink-muted">
        {[stockText, expiryText].filter(Boolean).join(' · ') || '暂无库存信息'}
      </p>

      {namedMissing.length > 0 ? (
        <p className="mt-[6px] text-[13px] leading-relaxed text-miss">
          {`还缺：${namedMissing.join('、')}`}
        </p>
      ) : null}

      {matches.length > 0 ? (
        <div className="mt-[10px] flex flex-wrap gap-[6px]">
          {matches.map((match) => (
            <StatusBadge key={match.ingredientId} tone={match.hasStock ? 'ok' : 'miss'}>
              {`${match.name} ${match.hasStock ? '有' : '缺'}`}
            </StatusBadge>
          ))}
        </div>
      ) : null}
    </button>
  );
}

/** 临期文案由数据层的天数差派生展示，日期比较不在组件内做。 */
function expiryLabel(days: number): string {
  if (days < 0) return ' 已过期';
  if (days === 0) return ' 今天到期';
  if (days === 1) return ' 明天到期';
  return ` ${days} 天后到期`;
}
