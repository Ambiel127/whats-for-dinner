import type { ReactNode } from 'react';

/**
 * 状态标签。颜色是**语义**的，不是装饰的：
 * `ok` = 库存有 · `miss` = 缺少 · `soon` = 临期 · `neutral` = 无到期日。
 *
 * 颜色永远伴随文字：色觉差异和厨房强光都会让纯颜色编码失效。
 */
const TONES = {
  ok: 'bg-ok-soft text-ok',
  miss: 'bg-miss-soft text-miss',
  soon: 'bg-soon-soft text-soon',
  neutral: 'bg-neutral-soft text-neutral',
  info: 'bg-info-soft text-info',
} as const;

export type StatusTone = keyof typeof TONES;

export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-badge px-2 py-[3px] text-[12px] font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}
