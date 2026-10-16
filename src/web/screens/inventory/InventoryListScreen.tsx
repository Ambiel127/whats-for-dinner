import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { StatusBadge } from '../../components/StatusBadge';
import { useInventory } from '../../hooks/useInventory';
import { errorMessage } from '../../lib';
import { inventoryEditPath, ROUTES } from '../../routes';

/**
 * 库存列表（原型屏幕 5）。排序与临期判断由数据层产出：
 * 到期日升序、无到期日的最后、数量归零的隐藏。
 */
export function InventoryListScreen() {
  const navigate = useNavigate();
  const inventory = useInventory();

  return (
    <AppShell
      title="我的库存"
      subtitle={inventory.data ? `${inventory.data.length} 件` : '加载中…'}
    >
      {inventory.isPending ? <ScreenSkeleton rows={4} /> : null}

      {inventory.isError ? (
        <ErrorNotice
          message={errorMessage(inventory.error)}
          onRetry={() => void inventory.refetch()}
        />
      ) : null}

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
              手动添加
            </button>
          }
        />
      ) : null}

      {inventory.isSuccess && inventory.data.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {inventory.data.map((item) => {
            const expiry = item.expiryDate ? expiryUi(item.expiryDate) : null;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => { void navigate(inventoryEditPath(item.id)); }}
                  aria-label={`编辑 ${item.displayName}`}
                  className={`flex min-h-touch w-full items-start justify-between gap-3 rounded-card border bg-surface p-4 text-left ${
                    expiry?.tone === 'soon' ? 'border-warn-border bg-warn-soft' : 'border-border'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[17px] font-semibold text-ink">{item.displayName}</p>
                    <p className="mt-1 text-[13px] text-ink-muted">
                      {item.quantity} {item.unit}
                      {item.expiryDate ? ` · 到期日 ${item.expiryDate}` : ' · 无到期日'}
                    </p>
                  </div>
                  {expiry ? (
                    // 状态用文字+颜色双通道：色觉差异与厨房强光都不依赖颜色。
                    <StatusBadge tone={expiry.tone}>{expiry.label}</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">无到期日</StatusBadge>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {inventory.isSuccess && inventory.data.length > 0 ? (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => { void navigate(ROUTES.inventoryNew); }}
            className="h-touch-lg w-full rounded-control bg-brand text-[16px] font-semibold text-ink-inverse"
          >
            手动添加
          </button>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-muted">
            数量归零的商品会从列表隐藏，扣减/撤销历史仍可查；过期商品不会被自动删除或隐藏。
          </p>
        </div>
      ) : null}
    </AppShell>
  );
}

type ExpiryUi = { label: string; tone: 'soon' | 'ok' };

/**
 * 到期徽标的文案与色调。`days` 来自数据层的日期字符串比较，这里只挑词——
 * 临期阈值（3 天内）也属于展示约定，不是业务规则。
 */
function expiryUi(expiryDate: string): ExpiryUi {
  const [y, m, d] = expiryDate.split('-').map(Number);
  const expiryUtc = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((expiryUtc - todayUtc) / 86_400_000);

  if (days < 0) return { label: days === -1 ? '已过期 1 天' : `已过期 ${-days} 天`, tone: 'soon' };
  if (days === 0) return { label: '今天到期', tone: 'soon' };
  if (days === 1) return { label: '明天到期', tone: 'soon' };
  if (days <= 3) return { label: `${days} 天后到期`, tone: 'soon' };
  return { label: `${days} 天`, tone: 'ok' };
}
