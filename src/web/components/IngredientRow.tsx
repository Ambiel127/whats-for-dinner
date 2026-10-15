import type { ReactNode } from 'react';
import { StatusBadge } from './StatusBadge';

/**
 * 用料一行（菜谱详情、扣减确认共用）。
 * `stock` 表达库存匹配：`in` = 有库存，`out` = 缺少，`null` = 调味品等不映射项
 * （不强制扣减，也不标「缺」）。
 */
export function IngredientRow({
  name,
  amount,
  stock,
  children,
}: {
  name: string;
  amount: string;
  stock: 'in' | 'out' | null;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border-subtle py-[11px] last:border-b-0">
      <div className="min-w-0">
        <p className="text-[15px] text-ink">{name}</p>
        <p className="mt-[2px] text-[13px] text-ink-muted">{amount}</p>
        {children}
      </div>
      {stock === 'in' ? <StatusBadge tone="ok">有库存</StatusBadge> : null}
      {stock === 'out' ? <StatusBadge tone="miss">缺少</StatusBadge> : null}
    </div>
  );
}
