import { useLayoutEffect, useRef, useState } from 'react';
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
import { allocateConsumption, invalidQuantity, type DraftRow } from './consume-utils';
import type { InventoryItem, Recipe } from '../../../shared/types';

/**
 * 扣减确认（原型屏幕 6；prd.md 的 Must-be-tested 项）：
 * - 默认列出菜谱匹配到库存的食材项；单位相同 → 预填菜谱数量；
 *   单位不同 → 菜谱用量只作参考展示，输入框留空，**不自动换算**。
 * - 可调整数量、「用完」（该件商品当前全部库存）、补充菜谱外的库存项。
 * - 一次确认提交全部行；确认前不产生任何写入；取消则原样返回。
 */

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

  const active = useRef(true);
  const routeIntent = useRef(recipeId);
  useLayoutEffect(() => {
    active.current = true;
    routeIntent.current = recipeId;
    return () => {
      active.current = false;
    };
  }, [recipeId]);
  const [result, setResult] = useState<string[] | null>(null);
  const ready = detail.isSuccess && inventory.isSuccess && inventory.isFetchedAfterMount && !inventory.isFetching;
  const recipe: Recipe | undefined = detail.data;
  const items: InventoryItem[] | undefined = inventory.data;

  if (ready && rows === null && recipe && items) {
    const initial = allocateConsumption(recipe, items).rows;
    setRows(initial);
    setQuantities(
      Object.fromEntries(initial.map((row) => [row.itemId, row.prefilled])),
    );
  }

  const draftRows = (rows ?? []).map((row) => ({ ...row, item: items?.find((item) => item.id === row.itemId) }));
  const invalid = draftRows.some((row) => !row.item || row.item.unit !== row.expectedUnit || invalidQuantity(quantities[row.itemId] ?? null, row.item.quantity));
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
    if (confirm.isPending || !recipe || invalid) return;
    setSubmitError(null);

    const entries = draftRows.flatMap((row) => {
      const quantity = quantities[row.itemId] ?? null;
      if (quantity === null || quantity <= 0) return [];
      return [{ inventoryItemId: row.itemId, quantity, unit: row.expectedUnit }];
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
      const event = await confirm.mutateAsync(input);
      if (!active.current || routeIntent.current !== recipeId) return;
      setResult(entries.map((entry) => {
        const actual = event.items.find((item) => item.inventoryItemId === entry.inventoryItemId)?.quantity ?? 0;
        const name = items?.find((item) => item.id === entry.inventoryItemId)?.displayName ?? entry.inventoryItemId;
        return `${name}：请求 ${entry.quantity} ${entry.unit}，实际扣减 ${actual} ${entry.unit}${actual < entry.quantity ? '（库存变化，少扣或未扣，请核对）' : ''}`;
      }));
    } catch (error) {
      if (!active.current || routeIntent.current !== recipeId) return;
      setSubmitError(
        error instanceof ApiRequestError && error.status === 409
          ? errorMessage(error)
          : `${errorMessage(error)} 点「确认扣减」可重试。`,
      );
    }
  }

  if (result) return (
    <AppShell title="扣减结果" back>
      <section role="status"><h2>已记录实际扣减</h2>{result.map((line) => <p key={line}>{line}</p>)}</section>
      <button type="button" className="h-touch" onClick={() => { void navigate(recipeDetailPath(recipe.id), { replace: true }); }}>返回菜谱</button>
    </AppShell>
  );

  return (
    <AppShell title={recipe.source.title} subtitle="核对无误后才扣库存" back>
      <section aria-label="扣减清单" className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-ink">本次要用到的库存</h2>
        <p>同单位需求已合并，按到期日分配；不同单位或未知数量仅供参考，请逐项核对。</p>
        {recipe.ingredients.map((ing, index) => <p key={index}>菜谱参考：{ing.rawText} {ing.sourceQuantity} {ing.sourceUnit}</p>)}
        {allocateConsumption(recipe, items).shortages.map((demand, index) => <p role="status" key={index}>库存不足：尚缺 {demand.quantity} {demand.unit}，请核对需求。</p>)}
        <button type="button" className="h-touch" onClick={() => { void inventory.refetch(); }}>刷新库存</button>
        {invalid ? <p role="alert">库存或单位已变化，或数量超出范围；请修改数量、清空跳过，单位变化请点「按当前单位核对」。</p> : null}
        {draftRows.length === 0 ? (
          <p className="mt-2 text-[14px] text-ink-muted">
            菜谱食材没有匹配到库存，可在下方手动添加要扣的商品。
          </p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {draftRows.map((row) => row.item ? (
              <li key={row.itemId} className="border-b border-border-subtle py-3 last:border-b-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink">{row.item.displayName}</p>
                    <p className="mt-[2px] text-[13px] text-ink-muted">库存 {row.item.quantity} {row.item.unit} · 到期 {row.item.expiryDate ?? '未填'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fillMax(row.itemId)}
                    className="min-h-touch min-w-touch flex-none rounded-chip border border-border-strong bg-surface px-3 text-[13px] text-ink"
                  >
                    用完
                  </button>
                </div>
                {row.expectedUnit !== row.item.unit ? <button type="button" className="min-h-touch" onClick={() => {
                  setRows((prev) => prev?.map((entry) => entry.itemId === row.itemId ? { ...entry, expectedUnit: row.item?.unit ?? entry.expectedUnit } : entry) ?? null);
                  setQuantity(row.itemId, null);
                }}>按当前单位核对（清空原数量）</button> : null}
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
            ) : <li key={row.itemId}>商品已移除或归零，请取消重新核对。</li>)}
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
                  { itemId: item.id, expectedUnit: item.unit, prefilled: null, fromRecipe: false },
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
          disabled={confirm.isPending || invalid || inventory.isFetching}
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
