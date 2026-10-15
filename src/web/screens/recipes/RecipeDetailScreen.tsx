import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { IngredientRow } from '../../components/IngredientRow';
import { StatusBadge } from '../../components/StatusBadge';
import { useIngredients } from '../../hooks/useIngredients';
import { useInventory } from '../../hooks/useInventory';
import { useRecipeDetail } from '../../hooks/useRecipeDetail';
import { ApiRequestError, errorMessage } from '../../lib';
import { consumeConfirmPath, ROUTES } from '../../routes';

/**
 * 菜谱详情（原型屏幕 4）。完整步骤在应用内展示，不跳外链；
 * 看菜谱本身不产生任何扣减——只有「做这道菜」进入确认页。
 * 库存/缺少标注来自库存现状，日期比较不在组件内做。
 */
export function RecipeDetailScreen({ recipeId }: { recipeId: string }) {
  const navigate = useNavigate();
  const detail = useRecipeDetail(recipeId);
  const inventory = useInventory();
  const ingredients = useIngredients();

  if (detail.isPending) {
    return (
      <AppShell title="菜谱" back>
        <ScreenSkeleton rows={5} />
      </AppShell>
    );
  }

  if (detail.isError) {
    if (detail.error instanceof ApiRequestError && detail.error.code === 'not_found') {
      return (
        <AppShell title="菜谱" back>
          <EmptyState
            title="找不到这条菜谱"
            description="它可能已下架，回首页看看其他推荐吧。"
            action={
              <button
                type="button"
                onClick={() => { void navigate(ROUTES.home); }}
                className="h-touch rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
              >
                回首页
              </button>
            }
          />
        </AppShell>
      );
    }
    return (
      <AppShell title="菜谱" back>
        <ErrorNotice
          message={errorMessage(detail.error)}
          onRetry={() => void detail.refetch()}
        />
      </AppShell>
    );
  }

  const recipe = detail.data;

  /** 规范化食材的中文名（目录未覆盖时回退到来源原文）。 */
  const ingredientName = (ingredientId: string | null): string | null =>
    ingredientId === null
      ? null
      : (ingredients.data?.find((ing) => ing.id === ingredientId)?.name ?? null);

  /** 库存里有该食材（数量 > 0）→ 有库存；映射了但没库存 → 缺少；调味品等 → 不标。 */
  const stockState = (ingredientId: string | null): 'in' | 'out' | null => {
    if (ingredientId === null) return null;
    const stocked = (inventory.data ?? []).some(
      (item) => item.ingredientId === ingredientId && item.quantity > 0,
    );
    return stocked ? 'in' : 'out';
  };

  return (
    <AppShell
      title={recipe.source.title}
      subtitle={
        recipe.source.attributionText ? (
          <StatusBadge tone="neutral">{recipe.source.attributionText}</StatusBadge>
        ) : undefined
      }
      back
    >
      <section aria-label="用料" className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-ink">用料</h2>
        <div className="mt-1">
          {recipe.ingredients.map((ingredient) => {
            const name = ingredientName(ingredient.ingredientId) ?? ingredient.rawText;
            return (
              <IngredientRow
                key={ingredient.rawText}
                name={name}
                amount={name === ingredient.rawText ? '' : ingredient.rawText}
                stock={stockState(ingredient.ingredientId)}
              />
            );
          })}
        </div>
        {ingredients.isError || inventory.isError ? (
          <p className="mt-2 text-[12px] text-ink-faint">
            库存状态加载失败，「有库存」标注可能不全。
          </p>
        ) : null}
      </section>

      <section aria-label="步骤" className="mt-3 rounded-card border border-border bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-ink">步骤</h2>
        <ol className="mt-2 flex flex-col gap-3">
          {[...recipe.steps]
            .sort((a, b) => a.index - b.index)
            .map((step) => (
              <li key={step.index} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-[24px] w-[24px] flex-none items-center justify-center rounded-badge bg-brand-soft text-[13px] font-semibold text-brand"
                >
                  {step.index}
                </span>
                <p className="text-[15px] leading-relaxed text-ink-body">{step.text}</p>
              </li>
            ))}
        </ol>
      </section>

      <div className="mt-4 mb-2">
        <button
          type="button"
          onClick={() => { void navigate(consumeConfirmPath(recipe.id)); }}
          className="h-touch-lg w-full rounded-control bg-brand text-[16px] font-semibold text-ink-inverse"
        >
          做这道菜
        </button>
        <p className="mt-2 text-center text-[12px] text-ink-faint">
          下一步会让你核对用量，确认前不会扣库存。
        </p>
      </div>
    </AppShell>
  );
}
