import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { useCreateInventory } from '../../hooks/useCreateInventory';
import { useDeleteInventory } from '../../hooks/useDeleteInventory';
import { useIngredients } from '../../hooks/useIngredients';
import { useInventory } from '../../hooks/useInventory';
import { useUpdateInventory } from '../../hooks/useUpdateInventory';
import { ApiRequestError, errorMessage } from '../../lib';
import { ROUTES } from '../../routes';
import { COMMON_UNITS } from '../../../shared/units';
import {
  InventoryCreateInputSchema,
  InventoryUpdateInputSchema,
} from '../../../shared/schemas';
import type { InventoryItem } from '../../../shared/types';

/**
 * 库存录入 / 编辑（手动路径；拍照 OCR 属于 M5）。
 *
 * 编辑模式由路由参数 `:id` 决定：先加载列表找到该件，再把它作为初始值交给
 * 内层表单。用 `key={item.id}` 让内层 `useState` 初始化一次，避免把服务端
 * 数据镜像进 state 的 effect（`state-management.md`）。
 */
export function InventoryFormScreen({ itemId }: { itemId?: string }) {
  const navigate = useNavigate();
  const inventory = useInventory();

  if (itemId === undefined) {
    return <InventoryForm mode="create" />;
  }

  if (inventory.isPending) {
    return (
      <AppShell title="编辑库存" back showNav={false}>
        <ScreenSkeleton rows={3} />
      </AppShell>
    );
  }

  if (inventory.isError) {
    return (
      <AppShell title="编辑库存" back showNav={false}>
        <ErrorNotice
          message={errorMessage(inventory.error)}
          onRetry={() => void inventory.refetch()}
        />
      </AppShell>
    );
  }

  const item = inventory.data.find((entry) => entry.id === itemId);
  if (!item) {
    return (
      <AppShell title="编辑库存" back showNav={false}>
        <EmptyState
          title="找不到这件商品"
          description="它可能已被删除，或数量已归零后从当前列表隐藏。"
          action={
            <button
              type="button"
              onClick={() => { void navigate(ROUTES.inventory, { replace: true }); }}
              className="h-touch-lg rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
            >
              返回库存
            </button>
          }
        />
      </AppShell>
    );
  }

  return <InventoryForm key={item.id} mode="edit" item={item} />;
}

type FormProps = { mode: 'create' } | { mode: 'edit'; item: InventoryItem };

function InventoryForm(props: FormProps) {
  const navigate = useNavigate();
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const create = useCreateInventory();
  const update = useUpdateInventory();
  const remove = useDeleteInventory();
  const ingredients = useIngredients();

  const editing = props.mode === 'edit';
  const item = props.mode === 'edit' ? props.item : null;

  const [displayName, setDisplayName] = useState(item?.displayName ?? '');
  const [quantityText, setQuantityText] = useState(item ? String(item.quantity) : '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  // 当前单位是否由「名称 → 默认单位」补全填入。用户一旦手改就置空，
  // 之后换名字不再自动覆盖；否则换食材时单位会停在上一件商品的默认值。
  const [autoUnit, setAutoUnit] = useState<string | null>(null);
  const [expiryDate, setExpiryDate] = useState(item?.expiryDate ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // 常用单位：目录里的默认单位 + 常买形态，去重后作为输入提示（仍可自由输入）。
  const unitOptions = [
    ...new Set([...(ingredients.data ?? []).map((ing) => ing.defaultUnit), ...COMMON_UNITS]),
  ];

  // 名称与目录完全一致时预填默认单位；只做输入提示，关联匹配只在服务端。
  // 只在单位为空、或当前单位就是上一次补全的结果时才生效——用户手填过的
  // 值不会被覆盖。换了名字而新名字没有对应食材时，连同自动填入的单位一起
  // 清掉，避免留下上一件商品的单位。
  function suggestUnit(name: string): void {
    const isAutoFilled = autoUnit !== null && unit === autoUnit;
    if (unit !== '' && !isAutoFilled) return;
    const matched = ingredients.data?.find((ing) => name === ing.name);
    if (matched) {
      setUnit(matched.defaultUnit);
      setAutoUnit(matched.defaultUnit);
      return;
    }
    if (isAutoFilled) {
      setUnit('');
      setAutoUnit(null);
    }
  }

  /** 用户手动选/填单位：从此不再被名称补全覆盖。 */
  function chooseUnit(next: string): void {
    setUnit(next);
    setAutoUnit(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending || update.isPending) return;
    setSubmitError(null);

    const payload = {
      displayName: displayName.trim(),
      quantity: Number.parseFloat(quantityText),
      unit: unit.trim(),
      expiryDate: expiryDate === '' ? null : expiryDate,
    };

    if (editing && item) {
      const parsed = InventoryUpdateInputSchema.safeParse(payload);
      if (!parsed.success) {
        setFieldErrors(collectFieldErrors(parsed.error.issues));
        return;
      }
      setFieldErrors({});
      try {
        await update.mutateAsync({ id: item.id, input: parsed.data });
        if (active.current) void navigate(ROUTES.inventory, { replace: true });
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'unauthorized') throw error;
        setSubmitError(errorMessage(error));
      }
      return;
    }

    const parsed = InventoryCreateInputSchema.safeParse(payload);
    if (!parsed.success) {
      setFieldErrors(collectFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    try {
      await create.mutateAsync(parsed.data);
      if (active.current) void navigate(ROUTES.inventory, { replace: true });
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'unauthorized') throw error;
      setSubmitError(errorMessage(error));
    }
  }

  async function onDelete() {
    if (!item || remove.isPending) return;
    setSubmitError(null);
    try {
      await remove.mutateAsync(item.id);
      if (active.current) void navigate(ROUTES.inventory, { replace: true });
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'unauthorized') throw error;
      // 409 的可读 message 由后端给出，直接展示，不自编文案。
      setSubmitError(errorMessage(error));
      setConfirmingDelete(false);
    }
  }

  const busy = create.isPending || update.isPending || remove.isPending;

  return (
    <AppShell
      title={editing ? '编辑库存' : '添加库存'}
      subtitle="数量是近似值，到期日可以留空"
      back
      showNav={false}
    >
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
            list="ingredient-name-options"
            onChange={(event) => setDisplayName(event.target.value)}
            onBlur={(event) => suggestUnit(event.target.value.trim())}
            autoComplete="off"
            placeholder="如：全脂牛奶"
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
          <datalist id="ingredient-name-options">
            {(ingredients.data ?? []).map((ing) => (
              <option key={ing.id} value={ing.name} />
            ))}
          </datalist>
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
              list="common-unit-options"
              onChange={(event) => chooseUnit(event.target.value)}
              placeholder="单位，如：盒"
              aria-label="单位"
              className="h-touch-lg w-24 rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
            />
          </div>
          <datalist id="common-unit-options">
            {unitOptions.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
          <div className="flex flex-wrap gap-2" role="group" aria-label="常用单位">
            {unitOptions.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`单位设为 ${option}`}
                onClick={() => chooseUnit(option)}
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

        {editing && item ? (
          <div className="mt-2 border-t border-border-subtle pt-4">
            {confirmingDelete ? (
              <div role="alertdialog" aria-label="确认删除" className="flex flex-col gap-3">
                <p className="text-[14px] text-ink-body">
                  确定删除「{item.displayName}」？只有从未被扣减过的误录商品可以删除。
                </p>
                <button
                  type="button"
                  onClick={() => { void onDelete(); }}
                  disabled={busy}
                  className="h-touch-lg rounded-control bg-miss text-[15px] font-semibold text-ink-inverse disabled:opacity-60"
                >
                  {remove.isPending ? '删除中…' : '确认删除'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={busy}
                  className="h-touch-lg rounded-control border border-border-strong bg-surface text-[15px] text-ink disabled:opacity-60"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                disabled={busy}
                className="h-touch-lg w-full rounded-control border border-miss bg-surface text-[15px] font-semibold text-miss disabled:opacity-60"
              >
                删除这件商品
              </button>
            )}
          </div>
        ) : null}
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

/** Zod issue 列表 → 每个字段的第一条错误（就地展示，不打断已填内容）。 */
function collectFieldErrors(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}
