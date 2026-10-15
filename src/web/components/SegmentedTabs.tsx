export type SegmentedTabOption = {
  value: string;
  label: string;
};

/**
 * 分段选项卡（原型 `.tabs`）。按钮高度 ≥ 44px；选中态用文字加粗 +
 * 背景对比表达，不依赖颜色单一维度。
 */
export function SegmentedTabs({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<SegmentedTabOption>;
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="mb-4 flex rounded-control bg-surface-sunken p-[3px]"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => {
              if (!selected) {
                onChange(option.value);
              }
            }}
            className={`min-h-touch flex-1 rounded-[10px] px-2 text-[14px] ${
              selected
                ? 'bg-surface font-semibold text-ink'
                : 'text-ink-muted'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
