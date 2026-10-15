import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { StatusBadge } from '../../components/StatusBadge';
import { useConsumptionHistory } from '../../hooks/useConsumptionHistory';
import { useInventory } from '../../hooks/useInventory';
import { useUndoConsumption } from '../../hooks/useUndoConsumption';
import { errorMessage } from '../../lib';
import { ROUTES } from '../../routes';
import type { ConsumptionEvent, InventoryItem } from '../../../shared/types';

/**
 * 做菜记录（原型屏幕 7）。扣减与撤销都只是记录：撤销加回数量并
 * 新增一条撤销记录，原记录永不消失（prd.md）。
 * 商品名从当前库存映射；已被扣空移出列表的商品按快照数量照常展示。
 */
export function ConsumeHistoryScreen() {
  const history = useConsumptionHistory();
  const inventory = useInventory();
  const undo = useUndoConsumption();
  const [undoError, setUndoError] = useState<string | null>(null);

  if (history.isPending) {
    return (
      <AppShell title="做过">
        <ScreenSkeleton rows={4} />
      </AppShell>
    );
  }

  if (history.isError) {
    return (
      <AppShell title="做过">
        <ErrorNotice
          message={errorMessage(history.error)}
          onRetry={() => void history.refetch()}
        />
      </AppShell>
    );
  }

  const events = history.data;

  if (events.length === 0) {
    return (
      <AppShell title="做过">
        <EmptyState
          title="还没有做菜记录"
          description="做菜确认扣减后，记录会出现在这里。"
          action={<GoHomeAction />}
        />
      </AppShell>
    );
  }

  /** 已被撤销的扣减事件 id：这些行不再提供「撤销」入口。 */
  const undoneIds = new Set(
    events.flatMap((event) => (event.reversesEventId === null ? [] : [event.reversesEventId])),
  );

  const itemName = (items: InventoryItem[], inventoryItemId: string): string =>
    items.find((item) => item.id === inventoryItemId)?.displayName ?? '已清空的商品';

  async function onUndo(event: ConsumptionEvent): Promise<void> {
    if (undo.isPending) return;
    setUndoError(null);
    try {
      await undo.mutateAsync(event.id);
    } catch (error) {
      setUndoError(`${errorMessage(error)} 点「撤销」可重试。`);
    }
  }

  return (
    <AppShell title="做过" subtitle={`${events.length} 条记录`}>
      {undoError ? (
        <p role="alert" className="mb-3 text-[14px] font-medium text-miss">
          {undoError}
        </p>
      ) : null}

      <ul aria-label="做菜记录" className="flex flex-col gap-3">
        {events.map((event) => {
          const isUndoEvent = event.reversesEventId !== null;
          const canUndo =
            event.status === 'applied' &&
            event.reversesEventId === null &&
            !undoneIds.has(event.id);
          const busy = undo.isPending && undo.variables === event.id;

          return (
            <li key={event.id} className="rounded-card border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[16px] font-semibold text-ink">
                    {event.recipeTitle ?? '记录'}
                  </p>
                  <p className="mt-[2px] text-[13px] text-ink-muted">
                    {formatOccurredAt(event.occurredAt)}
                  </p>
                </div>
                {/* 状态文字 + 颜色双通道：只靠徽标颜色不算状态。 */}
                {event.status === 'undone' || isUndoEvent ? (
                  <StatusBadge tone="neutral">已撤销</StatusBadge>
                ) : (
                  <StatusBadge tone="ok">已扣减</StatusBadge>
                )}
              </div>

              <ul className="mt-2 flex flex-col gap-1">
                {event.items.map((entry) => (
                  <li
                    key={entry.inventoryItemId}
                    className="flex items-center justify-between gap-3 text-[14px] text-ink-body"
                  >
                    <span className="min-w-0 truncate">
                      {itemName(inventory.data ?? [], entry.inventoryItemId)}
                    </span>
                    <span className="flex-none text-ink-muted">
                      −{entry.quantity} {entry.unit}
                    </span>
                  </li>
                ))}
              </ul>

              {isUndoEvent ? (
                <p className="mt-2 text-[13px] text-ink-faint">已将上方数量加回库存。</p>
              ) : null}

              {canUndo ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`撤销 ${event.recipeTitle ?? '本次'} 的扣减`}
                  onClick={() => { void onUndo(event); }}
                  className="mt-3 h-touch min-w-touch rounded-control border border-border-strong bg-surface px-4 text-[14px] font-medium text-ink disabled:opacity-50"
                >
                  {busy ? '正在撤销…' : '撤销'}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-[12px] leading-relaxed text-ink-faint">
        撤销会把数量加回库存并保留这条记录；记录不会被删除或改写。
      </p>
    </AppShell>
  );
}

function GoHomeAction() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => { void navigate(ROUTES.home); }}
      className="h-touch rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
    >
      回首页
    </button>
  );
}

/** ISO 时间戳 → 中文短格式（本地时区；历史记录只要求可读，不参与比较）。 */
function formatOccurredAt(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
