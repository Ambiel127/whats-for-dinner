import { AppShell } from '../../components/AppShell';

/**
 * 推荐页占位（手动多选模式属于 M3，HomeScreen 的「按临期推荐」已经可用）。
 * 明确标注为占位，避免看起来像一个坏掉的页面；M3 落地时由
 * screens/recommend/RecommendScreen.tsx 替换。
 */
export function RecommendScreen() {
  return (
    <AppShell title="推荐" subtitle="M3 开放">
      <div className="rounded-card border border-dashed border-border-dashed bg-surface p-4">
        <p className="text-[15px] font-semibold text-ink">手动选主食材推荐尚未开放</p>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          首页的「按临期推荐」现在就能用；手动多选 将在 M3 开放。
        </p>
      </div>
    </AppShell>
  );
}
