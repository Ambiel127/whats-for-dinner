import type { ReactNode } from 'react';

/**
 * 加载中。骨架而不是转圈：厨房里单手操作时，内容位置的稳定比动画更有用。
 */
export function ScreenSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">正在加载</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="h-touch-lg animate-pulse rounded-card border border-border bg-surface-sunken"
        />
      ))}
    </div>
  );
}

/**
 * 错误提示必须说「接下来能做什么」，而不是只报告失败。
 * `role="alert"` 让屏幕阅读器把它读出来。
 */
export function ErrorNotice({
  message,
  onRetry,
  children,
}: {
  message: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="rounded-card border border-border-strong bg-miss-soft p-4 text-miss"
    >
      <p className="text-[15px] font-semibold">出错了</p>
      <p className="mt-1 text-[14px] text-ink-body">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 h-touch min-w-touch rounded-control border border-border-strong bg-surface px-4 text-[15px] font-semibold text-ink"
        >
          重试
        </button>
      ) : null}
      {children}
    </div>
  );
}
