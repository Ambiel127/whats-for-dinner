import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { RecipeCard } from '../../components/RecipeCard';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { useIngredients } from '../../hooks/useIngredients';
import { useRecommendations } from '../../hooks/useRecommendations';
import { errorMessage } from '../../lib';
import { recipeDetailPath } from '../../routes';

type Mode = 'expiring' | 'manual';

/**
 * 推荐页：两个入口（`design.md` §6.2）。
 *
 * - 按临期推荐：按库存里最先到期的食材排序。
 * - 选主食材：用户手动多选，库存内外的食材都可选；完整匹配在上，部分匹配
 *   作为备选分区展示。
 *
 * 排序与 full/partial 判定全部由服务端完成，这里只稳定分组，不算日期、不重排组内
 * （`hook-guidelines.md`：`expiringInDays` 是服务端算好的）。
 */
export function RecommendScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const mode: Mode = (params.get('mode') ?? (location.state as { mode?: Mode } | null)?.mode) === 'manual' ? 'manual' : 'expiring';
  const selected = params.getAll('ingredientIds');
  function update(mode: Mode, ids: string[]): void {
    const next = new URLSearchParams();
    next.set('mode', mode);
    ids.forEach((id) => next.append('ingredientIds', id));
    setParams(next, { replace: true });
  }
  const setSelected = (ids: string[]) => update(mode, ids);

  const ingredients = useIngredients();
  const validSelected = ingredients.isSuccess ? selected.filter((id) => ingredients.data.some((ingredient) => ingredient.id === id)) : selected;
  useEffect(() => {
    if (!params.has('mode')) {
      const next = new URLSearchParams(params);
      next.set('mode', mode);
      setParams(next, { replace: true });
    }
  }, [params, mode, setParams]);
  const recommendations = useRecommendations(mode, validSelected);

  function toggle(id: string): void {
    setSelected(selected.includes(id) ? selected.filter((entry) => entry !== id) : [...selected, id]);
  }

  const manualWithoutSelection = mode === 'manual' && validSelected.length === 0;
  const manualGroups =
    mode === 'manual' && recommendations.isSuccess
      ? [
          {
            kind: 'full',
            title: '完整匹配',
            description: '包含全部所选主食材，不代表库存齐全；请查看卡片中的库存和缺失信息。',
            results: recommendations.data.results.filter((result) => result.matchKind === 'full'),
          },
          {
            kind: 'partial',
            title: '部分匹配 · 备选菜谱',
            description: '仅包含部分所选主食材；缺失信息见各张卡片。',
            results: recommendations.data.results.filter(
              (result) => result.matchKind === 'partial',
            ),
          },
        ].filter((group) => group.results.length > 0)
      : [];

  return (
    <AppShell title="推荐" subtitle="按库存和到期日挑今晚的菜">
      <SegmentedTabs
        ariaLabel="推荐方式"
        options={[
          { value: 'expiring', label: '按临期推荐' },
          { value: 'manual', label: '选主食材' },
        ]}
        value={mode}
        onChange={(next) => update(next === 'manual' ? 'manual' : 'expiring', selected)}
      />

      {selected.length !== validSelected.length ? <p role="status">部分所选食材已删除，已忽略；可以清空后重新选择。</p> : null}
      {mode === 'manual' ? (
        <section className="mb-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-ink">主食材</h2>
            <span className="text-[12px] text-ink-muted">
              {selected.length === 0 ? '可多选，库存外也能选' : `已选 ${selected.length} 项`}
            </span>
          </div>

          {ingredients.isPending ? <ScreenSkeleton rows={1} /> : null}

          {ingredients.isError ? (
            <ErrorNotice
              message="常用食材加载失败，暂时无法手动选择。"
              onRetry={() => void ingredients.refetch()}
            />
          ) : null}

          {ingredients.isSuccess ? (
            ingredients.data.length === 0 ? (
              <p className="mt-2 rounded-card bg-surface-muted p-3 text-[13px] leading-relaxed text-ink-muted">
                还没有常用食材。录入库存时会自动生成，之后就能在这里选。
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="可选主食材">
                {ingredients.data.map((ingredient) => {
                  const active = selected.includes(ingredient.id);
                  return (
                    <button
                      key={ingredient.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggle(ingredient.id)}
                      className={`min-h-touch rounded-chip border px-3 text-[13px] ${
                        active
                          ? 'border-brand bg-brand-soft font-semibold text-brand'
                          : 'border-border-strong bg-surface text-ink'
                      }`}
                    >
                      {ingredient.name}
                    </button>
                  );
                })}
              </div>
            )
          ) : null}

          {selected.length > 0 ? (
            <button
              type="button"
              onClick={() => setSelected([])}
              className="mt-2 min-h-touch text-[13px] text-ink-muted underline"
            >
              清空选择
            </button>
          ) : null}
        </section>
      ) : null}

      {/* 手动模式未选食材时不发请求，也不显示骨架——先给引导，不假装在加载。 */}
      {manualWithoutSelection ? (
        <EmptyState
          title="先选几样主食材"
          description="选好后，包含全部所选主食材的菜谱在上方，部分匹配的备选在下方分区展示。"
        />
      ) : null}

      {!manualWithoutSelection && recommendations.isPending ? <ScreenSkeleton rows={3} /> : null}

      {!manualWithoutSelection && recommendations.isError ? (
        <ErrorNotice
          message={errorMessage(recommendations.error)}
          onRetry={() => void recommendations.refetch()}
        />
      ) : null}

      {!manualWithoutSelection &&
      recommendations.isSuccess &&
      recommendations.data.results.length === 0 ? (
        <EmptyState
          title="没有匹配的菜谱"
          description={
            mode === 'manual'
              ? '换几样主食材试试，或者先录入更多库存。'
              : '先去录入一些库存，推荐就会用上它。'
          }
          action={
            <button
              type="button"
              onClick={() => { void navigate('/inventory'); }}
              className="h-touch-lg rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
            >
              去看库存
            </button>
          }
        />
      ) : null}

      {!manualWithoutSelection &&
      recommendations.isSuccess &&
      recommendations.data.results.length > 0 ? (
        mode === 'manual' ? (
          manualGroups.map((group, index) => (
            <section
              key={group.kind}
              aria-labelledby={`recommendations-${group.kind}-heading`}
              className={index > 0 ? 'mt-6 border-t border-border pt-6' : undefined}
            >
              <h2
                id={`recommendations-${group.kind}-heading`}
                className="flex items-baseline justify-between gap-2 text-base font-semibold text-ink"
              >
                {group.title}{' '}
                <span className="text-sm font-normal text-ink-muted">
                  {group.results.length} 道
                </span>
              </h2>
              <p className="mb-3 mt-1 text-sm leading-relaxed text-ink-muted">
                {group.description}
              </p>
              <ul className="flex flex-col gap-3">
                {group.results.map((recommendation) => (
                  <li key={recommendation.recipe.id}>
                    <RecipeCard
                      recommendation={recommendation}
                      onOpen={() => {
                        void navigate(recipeDetailPath(recommendation.recipe.id));
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <>
            {recommendations.data.partial ? (
              <p className="mb-3 rounded-card bg-warn-soft p-3 text-[13px] leading-relaxed text-warn">
                下面还有标着「缺 N 项」的部分匹配备选。
              </p>
            ) : null}

            <ul className="flex flex-col gap-3">
              {recommendations.data.results.map((recommendation) => (
                <li key={recommendation.recipe.id}>
                  <RecipeCard
                    recommendation={recommendation}
                    onOpen={() => {
                      void navigate(recipeDetailPath(recommendation.recipe.id));
                    }}
                  />
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}

      <p className="mt-4 rounded-card bg-surface-muted p-3 text-[12px] leading-relaxed text-ink-muted">
        到期日只用于排序，不代表食品安全判断；库存是近似状态，匹配结果不保证与现实一致。
      </p>
    </AppShell>
  );
}
