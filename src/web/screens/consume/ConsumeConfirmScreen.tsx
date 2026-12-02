import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { QuantityStepper } from '../../components/QuantityStepper';
import { useConfirmConsumption } from '../../hooks/useConfirmConsumption';
import { useInventory } from '../../hooks/useInventory';
import { useRecipeDetail } from '../../hooks/useRecipeDetail';
import { ApiRequestError, errorMessage } from '../../lib';
import { recipeDetailPath } from '../../routes';
import type { ConsumptionInput } from '../../../shared/types';
import type { InventoryItem, Recipe } from '../../../shared/types';

/**
 * 扣减确认（原型屏幕 6；prd.md 的 Must-be-tested 项）：
 * - 默认列出菜谱匹配到库存的食材项；单位相同 → 预填菜谱数量；
 *   单位不同 → 菜谱用量只作参考展示，输入框留空，**不自动换算**。
 * - 可调整数量、「用完」（该件商品当前全部库存）、补充菜谱外的库存项。
 * - 一次确认提交全部行；确认前不产生任何写入；取消则原样返回。
 */

type DraftRow = {
  /** 库存商品 id，即行的稳定 key。 */
  itemId: string;
  item: InventoryItem;
  /** 菜谱同单位时预填的数量；不同单位或未标注 → `null`（不换算、不猜）。 */
  prefilled: number | null;
  /** 是否在菜谱之内（false = 用户手动补充的菜谱外库存项）。 */
  fromRecipe: boolean;
};

/** 行的可见文案：库存量 + （异单位时的）菜谱用量参考。 */
function rowMeta(row: DraftRow, recipe: Recipe): string {
  const meta = `库存 ${row.item.quantity} ${row.item.unit}`;
  if (row.fromRecipe) {
    const source = recipe.ingredients.find((ing) => ing.ingredientId === row.item.ingredientId);
    if (source && source.sourceQuantity !== null && source.sourceUnit !== null) {
      return `${meta} · 菜谱用量：${source.sourceQuantity} ${source.sourceUnit}`;
    }
  }
  return meta;
}

export function ConsumeConfirmScreen({ recipeId }: { recipeId: string }) {
  const navigate = useNavigate();
  const detail = useRecipeDetail(recipeId);
  const inventory = useInventory();
  const confirm = useConfirmConsumption();

  /**
   * 草稿是 ephemeral UI state（state-management.md）：服务器数据只用于
   * 初始化一次，之后库存刷新不重排用户已核对的内容。
   */
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState<DraftRow[] | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number | null>>({});
  const [extraPick, setExtraPick] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const ready = detail.isSuccess && inventory.isSuccess;
  const recipe: Recipe | undefined = detail.data;
  const items: InventoryItem[] | undefined = inventory.data;

  if (ready && rows === null && recipe && items) {
    // 同一食材匹配多件库存时，预填只给第一件，避免重复预填多扣。
    const prefilledIngredientIds = new Set<string>();
    const initial: DraftRow[] = [];
    for (const recipeIngredient of recipe.ingredients) {
      if (recipeIngredient.ingredientId === null) continue;
      const item = items.find(
        (candidate) =>
          candidate.ingredientId === recipeIngredient.ingredientId && candidate.quantity > 0,
      );
      if (!item) continue;
      const sameUnit =
        recipeIngredient.sourceUnit === item.unit && recipeIngredient.sourceQuantity !== null;
      if (sameUnit) prefilledIngredientIds.add(recipeIngredient.ingredientId);
      initial.push({
        itemId: item.id,
        item,
        prefilled: sameUnit ? recipeIngredient.sourceQuantity : null,
        fromRecipe: true,
      });
    }
    setRows(initial);
    setQuantities(
      Object.fromEntries(initial.map((row) => [row.itemId, row.prefilled])),
    );
  }

  const draftRows: DraftRow[] = rows ?? [];
  const availableExtra = (items ?? []).filter(
    (item) => item.quantity > 0 && !draftRows.some((row) => row.itemId === item.id),
  );

  if (!ready) {
    const pending = detail.isPending || inventory.isPending;
    const notFound =
      detail.isError &&
      detail.error instanceof ApiRequestError &&
      detail.error.code === 'not_found';
    if (notFound) {
      return (
        <AppShell title="确认扣减" back>
          <EmptyState
            title="找不到这条菜谱"
            description="它可能已下架，回首页看看其他推荐吧。"
            action={<BackHomeAction />}
          />
        </AppShell>
      );
    }
    const error = detail.isError ? detail.error : inventory.isError ? inventory.error : null;
    if (error) {
      return (
        <AppShell title="确认扣减" back>
          <ErrorNotice
            message={errorMessage(error)}
            onRetry={() => {
              if (detail.isError) void detail.refetch();
              if (inventory.isError) void inventory.refetch();
            }}
          />
        </AppShell>
      );
    }
    if (pending) {
      return (
        <AppShell title="确认扣减" back>
          <ScreenSkeleton rows={4} />
        </AppShell>
      );
    }
  }

  if (!recipe || !items) return null;

  function setQuantity(itemId: string, quantity: number | null): void {
    setQuantities((prev) => ({ ...prev, [itemId]: quantity }));
  }

  /** 「用完」= 该件商品当前全部剩余（数量的近似上限即库存数量）。 */
  function fillMax(itemId: string): void {
    const item = (items ?? []).find((candidate) => candidate.id === itemId);
    if (item) setQuantity(itemId, item.quantity);
  }

  async function onConfirm(): Promise<void> {
    if (confirm.isPending || !recipe) return;
    setSubmitError(null);

    const entries = draftRows.flatMap((row) => {
      const quantity = quantities[row.itemId] ?? null;
      if (quantity === null || quantity <= 0) return [];
      return [{ inventoryItemId: row.itemId, quantity, unit: row.item.unit }];
    });
    if (entries.length === 0) {
      setSubmitError('请先填写至少一项要扣的数量；留空的行不会提交。');
      return;
    }
    const input: ConsumptionInput = {
      idempotencyKey,
      recipeId: recipe.id,
      recipeSource: recipe.source.provider,
      recipeTitle: recipe.source.title,
      items: entries,
    };
    try {
      await confirm.mutateAsync(input);
      void navigate(recipeDetailPath(recipe.id), { replace: true });
    } catch (error) {
      setSubmitError(
        error instanceof ApiRequestError && error.status === 409
          ? errorMessage(error)
          : `${errorMessage(error)} 点「确认扣减」可重试。`,
      );
    }
  }

  return (
    <AppShell title={recipe.source.title} subtitle="核对无误后才扣库存" back>
      <section aria-label="扣减清单" className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-ink">本次要用到的库存</h2>
        {draftRows.length === 0 ? (
          <p className="mt-2 text-[14px] text-ink-muted">
            菜谱食材没有匹配到库存，可在下方手动添加要扣的商品。
          </p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {draftRows.map((row) => (
              <li key={row.itemId} className="border-b border-border-subtle py-3 last:border-b-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink">{row.item.displayName}</p>
                    <p className="mt-[2px] text-[13px] text-ink-muted">{rowMeta(row, recipe)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fillMax(row.itemId)}
                    className="min-h-touch min-w-touch flex-none rounded-chip border border-border-strong bg-surface px-3 text-[13px] text-ink"
                  >
                    用完
                  </button>
                </div>
                {!row.fromRecipe ? (
                  <p className="mt-[2px] text-[12px] text-ink-faint">菜谱外手动添加</p>
                ) : null}
                <div className="mt-2">
                  <QuantityStepper
                    value={quantities[row.itemId] ?? null}
                    onChange={(quantity) => setQuantity(row.itemId, quantity)}
                    max={row.item.quantity}
                    label={`${row.item.displayName} 数量`}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {availableExtra.length > 0 ? (
          <div className="mt-3 flex items-center gap-2">
            <select
              aria-label="选择要补充扣减的库存商品"
              value={extraPick}
              onChange={(event) => setExtraPick(event.target.value)}
              className="h-touch min-w-0 flex-1 rounded-control border border-border-strong bg-surface px-2 text-[14px] text-ink"
            >
              <option value="">添加菜谱外的库存项…</option>
              {availableExtra.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.displayName}（{item.quantity} {item.unit}）
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={extraPick === ''}
              onClick={() => {
                const item = items.find((candidate) => candidate.id === extraPick);
                if (!item) return;
                setRows((prev) => [
                  ...(prev ?? []),
                  { itemId: item.id, item, prefilled: null, fromRecipe: false },
                ]);
                setQuantities((prev) => ({ ...prev, [item.id]: null }));
                setExtraPick('');
              }}
              className="h-touch flex-none rounded-control border border-border-strong bg-surface px-4 text-[14px] font-medium text-ink disabled:opacity-40"
            >
              添加
            </button>
          </div>
        ) : null}
      </section>

      {submitError ? (
        <p role="alert" className="mt-3 text-[14px] font-medium text-miss">
          {submitError}
        </p>
      ) : null}

      <div className="mt-4 mb-2 flex flex-col gap-2">
        <button
          type="button"
          disabled={confirm.isPending}
          onClick={() => { void onConfirm(); }}
          className="h-touch-lg rounded-control bg-brand text-[16px] font-semibold text-ink-inverse disabled:opacity-60"
        >
          {confirm.isPending ? '正在扣减…' : '确认扣减'}
        </button>
        <button
          type="button"
          disabled={confirm.isPending}
          onClick={() => { void navigate(recipeDetailPath(recipe.id)); }}
          className="h-touch-lg rounded-control border border-border-strong bg-surface text-[15px] text-ink disabled:opacity-60"
        >
          取消，不扣了
        </button>
      </div>
    </AppShell>
  );
}

function BackHomeAction() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => { void navigate('/'); }}
      className="h-touch rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse"
    >
      回首页
    </button>
  );
}
