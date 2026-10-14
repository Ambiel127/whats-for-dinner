import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { StatusBadge } from '../../components/StatusBadge';
import { useInventory } from '../../hooks/useInventory';
import { useSession } from '../../hooks/useSession';
import { errorMessage } from '../../api';

/**
 * 首页：库存概览。
 *
 * M0 只做到「能读懂库存条数并列出条目」；推荐、临期排序、扣减入口属于
 * M3/M4。这里的四种状态（loading / error / empty / populated）是完整实现，
 * 后续屏幕沿用同一套结构。
 *
 * 注意：这里**不**计算「还剩几天到期」。到期日排序与临期判断由服务端产出，
 * 客户端用 `Date.now()` 比较会在跨时区和午夜出错的正是这类代码。
 */
export function HomeScreen() {
  const { username, logout } = useSession();
  const inventory = useInventory();

  const itemCount = inventory.data?.length ?? 0;

  return (
    <AppShell
      title="今晚吃啥"
      subtitle={
        inventory.data ? `库存 ${itemCount} 件 · ${username}` : '库存加载中…'
      }
      action={
        <button
          type="button"
          onClick={() => void logout()}
          className="h-touch rounded-control border border-border-strong bg-surface px-3 text-[14px] text-ink"
        >
          退出
        </button>
      }
    >
      {inventory.isPending ? <ScreenSkeleton rows={3} /> : null}

      {inventory.isError ? (
        <ErrorNotice
          message={errorMessage(inventory.error)}
          onRetry={() => void inventory.refetch()}
        />
      ) : null}

      {inventory.isSuccess && itemCount === 0 ? (
        <EmptyState
          title="还没有库存"
          description="入库功能将在后续版本开放。当前版本已打通登录、会话与部署管线。"
        />
      ) : null}

      {inventory.isSuccess && itemCount > 0 ? (
        <ul className="flex flex-col gap-3">
          {inventory.data.map((item) => (
            <li
              key={item.id}
              className="rounded-card border border-border bg-surface p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[17px] font-semibold text-ink">
                    {item.displayName}
                  </p>
                  <p className="mt-1 text-[13px] text-ink-muted">
                    {item.quantity} {item.unit}
                    {item.expiryDate ? ` · 到期日 ${item.expiryDate}` : ''}
                  </p>
                </div>
                {item.expiryDate ? null : <StatusBadge tone="neutral">无到期日</StatusBadge>}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-4 rounded-card bg-surface-muted p-3 text-[12px] leading-relaxed text-ink-muted">
        到期日只用于排序，不代表食品安全判断；库存是近似状态。
      </p>
    </AppShell>
  );
}
