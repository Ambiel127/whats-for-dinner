import type { ReactNode } from 'react';

/**
 * 空态。空列表不是错误，但也不能是一片白：给出下一步动作。
 */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-card border border-dashed border-border-dashed bg-surface px-4 py-8 text-center">
      <p className="text-[16px] font-semibold text-ink">{title}</p>
      {description ? (
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}
