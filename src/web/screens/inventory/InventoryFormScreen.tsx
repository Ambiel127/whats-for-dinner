import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { ErrorNotice } from '../../components/ErrorNotice';
import { useCreateInventory } from '../../hooks/useCreateInventory';
import { useIngredients } from '../../hooks/useIngredients';
import { ApiRequestError, errorMessage } from '../../lib';
import { ROUTES } from '../../routes';
import { InventoryCreateInputSchema } from '../../../shared/schemas';

/**
 * 库存录入（手动路径；拍照 OCR 属于 M5）。
 * 数量是近似值；到期日可留空。校验错误就地显示，不打断已填内容。
 */
export function InventoryFormScreen() {
  const navigate = useNavigate();
  const create = useCreateInventory();
  const ingredients = useIngredients();

  const [displayName, setDisplayName] = useState('');
  const [quantityText, setQuantityText] = useState('');
  const [unit, setUnit] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 常用单位：目录里的默认单位 + 常买形态，去重。
  const unitOptions = [
    ...new Set([
      ...(ingredients.data ?? []).map((ing) => ing.defaultUnit),
      '个',
      '盒',
      '瓶',
      '袋',
    ]),
  ];

  // 名称能对上常见食材且单位还空着 → 预填该食材的默认单位。
  function suggestUnit(name: string): void {
    if (unit !== '') return;
    const matched = ingredients.data?.find(
      (ing) => name === ing.name || name.includes(ing.name),
    );
    if (matched) setUnit(matched.defaultUnit);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    setSubmitError(null);

    const quantity = Number.parseFloat(quantityText);
    const parsed = InventoryCreateInputSchema.safeParse({
      displayName: displayName.trim(),
      quantity,
      unit: unit.trim(),
      expiryDate: expiryDate === '' ? null : expiryDate,
    });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});

    try {
      await create.mutateAsync(parsed.data);
      void navigate(ROUTES.inventory, { replace: true });
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'unauthorized') {
        throw error; // 会话层已切回登录页，这里不再叠一条错误。
      }
      setSubmitError(errorMessage(error));
    }
  }

  const busy = create.isPending;

  return (
    <AppShell title="添加库存" subtitle="数量是近似值，到期日可以留空" back showNav={false}>
      {ingredients.isError ? (
        <ErrorNotice
          message="常用单位列表加载失败，仍可手动填写单位。"
          onRetry={() => void ingredients.refetch()}
        />
      ) : null}

      <form
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        className="flex flex-col gap-4 pb-6"
        noValidate
      >
        <div className="flex flex-col gap-[6px]">
          <label htmlFor="display-name" className="text-[12px] text-ink-muted">
            商品 / 食材名称
          </label>
          <input
            id="display-name"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            onBlur={(event) => suggestUnit(event.target.value.trim())}
            autoComplete="off"
            placeholder="如：全脂牛奶"
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
          <FieldError message={fieldErrors.displayName} />
        </div>

        <div className="flex flex-col gap-[6px]">
          <label htmlFor="quantity" className="text-[12px] text-ink-muted">
            数量（近似）
          </label>
          <div className="flex gap-2">
            <input
              id="quantity"
              type="number"
              inputMode="decimal"
              min={0}
              value={quantityText}
              onChange={(event) => setQuantityText(event.target.value)}
              placeholder="1"
              className="h-touch-lg w-28 rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
            />
            <input
              id="unit"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
              placeholder="单位，如：盒"
              aria-label="单位"
              className="h-touch-lg w-24 rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="常用单位">
            {unitOptions.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`单位设为 ${option}`}
                onClick={() => setUnit(option)}
                className={`min-h-touch rounded-chip border px-3 text-[13px] ${
                  unit === option
                    ? 'border-brand bg-brand-soft font-semibold text-brand'
                    : 'border-border-strong bg-surface text-ink'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <FieldError message={fieldErrors.quantity ?? fieldErrors.unit} />
        </div>

        <div className="flex flex-col gap-[6px]">
          <label htmlFor="expiry-date" className="text-[12px] text-ink-muted">
            到期日（可选）
          </label>
          <input
            id="expiry-date"
            type="date"
            value={expiryDate}
            onChange={(event) => setExpiryDate(event.target.value)}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
          <p className="text-[12px] text-ink-faint">没有明确标注就留空；它只用于推荐排序。</p>
          <FieldError message={fieldErrors.expiryDate} />
        </div>

        {submitError ? (
          <p role="alert" className="text-[14px] text-miss">
            {submitError}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="h-touch-lg rounded-control bg-brand text-[16px] font-semibold text-ink-inverse disabled:opacity-60"
        >
          {busy ? '保存中…' : '保存'}
        </button>
        <button
          type="button"
          onClick={() => { void navigate(ROUTES.inventory); }}
          disabled={busy}
          className="h-touch-lg rounded-control border border-border-strong bg-surface text-[15px] text-ink disabled:opacity-60"
        >
          取消
        </button>
      </form>
    </AppShell>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[13px] text-miss">
      {message}
    </p>
  );
}
