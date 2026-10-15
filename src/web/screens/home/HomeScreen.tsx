import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { RecipeCard } from '../../components/RecipeCard';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { useInventory } from '../../hooks/useInventory';
import { useRecommendations } from '../../hooks/useRecommendations';
import { useSession } from '../../hooks/useSession';
import { errorMessage } from '../../lib';
import { ROUTES } from '../../routes';

/**
 * 首页（原型屏幕 1）：库存概览摘要 + 推荐入口。
 *
 * 「按临期推荐」就地展示结果；「选主食材」切到推荐页的手动多选模式。
 * 到期日只用于排序，不代表食品安全判断——判断由数据层产出，这里不算日期。
 */
export function HomeScreen() {
  const navigate = useNavigate();
  const { username, logout } = useSession();
  const inventory = useInventory();
  const recommendations = useRecommendations('expiring', []);

  const itemCount = inventory.data?.length ?? 0;

  return (
    <AppShell
      title="今晚吃啥"
      subtitle={
        inventory.isPending ? '库存加载中…' : `库存 ${itemCount} 件${username ? ` · ${username}` : ''}`
      }
      action={
        <button
          type="button"
          onClick={() => void logout()}
          className="h-touch flex-none rounded-control border border-border-strong bg-surface px-3 text-[14px] text-ink"
        >
          退出
        </button>
      }
    >
      <SegmentedTabs
        ariaLabel="推荐方式"
        options={[
          { value: 'expiring', label: '按临期推荐' },
          { value: 'manual', label: '选主食材' },
        ]}
        value="expiring"
        onChange={(tab) => {
          if (tab === 'manual') void navigate(ROUTES.recommend, { state: { mode: 'manual' } });
        }}
      />

      {recommendations.isPending ? <ScreenSkeleton rows={3} /> : null}

      {/* 空库存时推荐没有意义（全是「缺」），直接引导去录库存。 */}
      {inventory.isSuccess && inventory.data.length === 0 ? (
        <EmptyState
          title="还没有库存"
          description="录入第一件商品后，推荐就会用上它。"
          action={
            <button
              type="button"
              onClick={() => { void navigate(ROUTES.inventoryNew); }}
              className="h-touch-lg rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
            >
              去添加库存
            </button>
          }
        />
      ) : null}

      {inventory.isSuccess && inventory.data.length > 0 && recommendations.isError ? (
        <ErrorNotice
          message={errorMessage(recommendations.error)}
          onRetry={() => void recommendations.refetch()}
        />
      ) : null}

      {recommendations.isSuccess && recommendations.data.results.length === 0 ? (
        <EmptyState
          title="还没有可推荐的菜谱"
          description="先去添加一些库存，菜谱推荐会随之变化。"
          action={
            <button
              type="button"
              onClick={() => { void navigate(ROUTES.inventory); }}
              className="h-touch-lg rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
            >
              去看库存
            </button>
          }
        />
      ) : null}

      {recommendations.isSuccess && recommendations.data.results.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {recommendations.data.results.map((recommendation) => (
            <li key={recommendation.recipe.id}>
              <RecipeCard
                recommendation={recommendation}
                onOpen={() => { void navigate(`/recipes/${recommendation.recipe.id}`); }}
              />
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-4 rounded-card bg-surface-muted p-3 text-[12px] leading-relaxed text-ink-muted">
        到期日只用于排序，不代表食品安全判断；库存是近似状态，匹配结果不保证与现实一致。
      </p>
    </AppShell>
  );
}
