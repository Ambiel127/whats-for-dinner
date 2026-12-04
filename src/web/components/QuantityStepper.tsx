import { useState } from 'react';

/**
 * 数量步进器（原型 `.qty`）。加减按钮和输入框都 ≥ 44px 触控高度；
 * 数量是近似值，允许小数（如 0.5）。
 *
 * 输入框是本地缓冲：外部 setValue（如「用完」）会同步进来，
 * 但用户输入过程不会被打断。`value` 为 `null` 表示「未填」——
 * 输入框留空，加减按 0 起步；不自动换算、不替用户猜数量。
 */
export function QuantityStepper({
  value,
  onChange,
  max,
  label,
  disabled = false,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  /** 数量上限（如该件商品的当前库存）；未提供则不限制。 */
  max?: number;
  /** 无障碍名称，需含商品名，如「番茄 数量」。 */
  label: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(() => (value === null ? '' : String(value)));

  // 「用完」等外部赋值后把输入框对齐到最新值；合法且相等的输入不打扰。
  // setState 在渲染期完成派生，而不是在 effect 里触发级联渲染。
  const [lastSynced, setLastSynced] = useState(value);
  if (!Object.is(value, lastSynced)) {
    setLastSynced(value);
    setText(value === null ? '' : String(value));
  }

  const clamp = (next: number): number => {
    const capped = max !== undefined ? Math.min(next, max) : next;
    return Math.max(0, Math.round(capped * 100) / 100);
  };
  const current = value ?? 0;

  return (
    <div className="flex items-center gap-[10px]">
      <button
        type="button"
        aria-label={`减少 ${label}`}
        disabled={disabled || current <= 0}
        onClick={() => onChange(clamp(current - 1))}
        className="flex h-touch w-touch items-center justify-center rounded-control border border-border-strong bg-surface text-[18px] text-ink disabled:opacity-40"
      >
        −
      </button>

      <input
        aria-invalid={value !== null && (!Number.isFinite(value) || value < 0 || (max !== undefined && value > max))}
        type="number"
        inputMode="decimal"
        aria-label={label}
        value={text}
        min={0}
        step={1}
        placeholder="未填"
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value);
          onChange(event.target.value === '' ? null : Number(event.target.value));
        }}
        className="min-h-touch w-[64px] rounded-control border border-border-strong bg-surface px-1 py-2 text-center text-[15px] font-semibold text-ink"
      />

      <button
        type="button"
        aria-label={`增加 ${label}`}
        disabled={disabled || (max !== undefined && current >= max)}
        onClick={() => onChange(clamp(current + 1))}
        className="flex h-touch w-touch items-center justify-center rounded-control border border-border-strong bg-surface text-[18px] text-ink disabled:opacity-40"
      >
        ＋
      </button>
    </div>
  );
}
