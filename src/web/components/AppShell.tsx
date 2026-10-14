import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

/**
 * 应用外壳。手机优先：`h-dvh` 而不是 `h-screen`（`100vh` 在 iOS Safari 上
 * 会把底部导航推到工具栏下面）。
 */
export function AppShell({
  title,
  subtitle,
  action,
  children,
  showNav = true,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  showNav?: boolean;
}) {
  return (
    <div className="mx-auto flex h-dvh w-full max-w-[480px] flex-col bg-surface">
      <header className="flex flex-none items-start justify-between gap-3 px-[18px] pt-3 pb-2">
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-bold text-ink">{title}</h1>
          {subtitle ? <div className="mt-1 text-[13px] text-ink-muted">{subtitle}</div> : null}
        </div>
        {action}
      </header>

      <div className="flex-1 overflow-y-auto px-[18px] pb-4">{children}</div>

      {showNav ? <BottomNav /> : null}
    </div>
  );
}
