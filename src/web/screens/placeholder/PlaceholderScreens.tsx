import { AppShell } from '../../components/AppShell';

/**
 * M1 会把它替换为真实的推荐页（临期优先 / 手动多选）。
 * 现在明确标注为占位，避免看起来像一个坏掉的页面。
 */
export function RecommendScreen() {
  return (
    <AppShell title="推荐" subtitle="M1 开放">
      <div className="rounded-card border border-dashed border-border-dashed bg-surface p-4">
        <p className="text-[15px] font-semibold text-ink">推荐功能尚未开放</p>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          当前版本（M0）只验证部署、登录会话与备份。库存与推荐将在 M2、M3 逐步开放。
        </p>
      </div>
    </AppShell>
  );
}

export function InventoryScreen() {
  return (
    <AppShell title="库存" subtitle="M2 开放">
      <div className="rounded-card border border-dashed border-border-dashed bg-surface p-4">
        <p className="text-[15px] font-semibold text-ink">库存管理尚未开放</p>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          M2 将提供录入、更正、删除与常用单位管理。
        </p>
      </div>
    </AppShell>
  );
}

export function HistoryScreen() {
  return (
    <AppShell title="做过" subtitle="M4 开放">
      <div className="rounded-card border border-dashed border-border-dashed bg-surface p-4">
        <p className="text-[15px] font-semibold text-ink">做菜记录尚未开放</p>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          M4 将提供扣减确认、撤销与「最近做过」记录。
        </p>
      </div>
    </AppShell>
  );
}
