import { useState, type FormEvent } from 'react';
import { AppShell } from '../../components/AppShell';
import { EmptyState } from '../../components/EmptyState';
import { ErrorNotice, ScreenSkeleton } from '../../components/ErrorNotice';
import { useCreateIngredient } from '../../hooks/useCreateIngredient';
import { useDeleteIngredient } from '../../hooks/useDeleteIngredient';
import { useIngredients } from '../../hooks/useIngredients';
import { useUpdateIngredient } from '../../hooks/useUpdateIngredient';
import { ApiRequestError, errorMessage } from '../../lib';
import { COMMON_UNITS } from '../../../shared/units';
import {
  IngredientCreateInputSchema,
  IngredientUpdateInputSchema,
} from '../../../shared/schemas';
import type { Ingredient } from '../../../shared/types';

/**
 * 「常用食材」不是要维护的分类目录，而是一份会自动长大的记忆：
 * 库存录入时命中/新建，这里只提供事后改名、改默认单位与删除。
 * 删除食材不删库存——已关联商品的 `ingredientId` 会被置空。
 */
export function IngredientsScreen() {
  const ingredients = useIngredients();
  const create = useCreateIngredient();
  const update = useUpdateIngredient();
  const remove = useDeleteIngredient();

  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftUnit, setDraftUnit] = useState('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function startEdit(ingredient: Ingredient): void {
    setError(null);
    setConfirmingDeleteId(null);
    setEditingId(ingredient.id);
    setDraftName(ingredient.name);
    setDraftUnit(ingredient.defaultUnit);
  }

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    setError(null);

    const parsed = IngredientCreateInputSchema.safeParse({
      name: newName.trim(),
      defaultUnit: newUnit.trim(),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查填写的内容');
      return;
    }

    try {
      await create.mutateAsync(parsed.data);
      setNewName('');
      setNewUnit('');
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'unauthorized') throw err;
      setError(errorMessage(err));
    }
  }

  async function onSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId || update.isPending) return;
    setError(null);

    const parsed = IngredientUpdateInputSchema.safeParse({
      name: draftName.trim(),
      defaultUnit: draftUnit.trim(),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查填写的内容');
      return;
    }

    try {
      await update.mutateAsync({ id: editingId, input: parsed.data });
      setEditingId(null);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'unauthorized') throw err;
      setError(errorMessage(err));
    }
  }

  async function onDelete(id: string) {
    if (remove.isPending) return;
    setError(null);
    try {
      await remove.mutateAsync(id);
      setConfirmingDeleteId(null);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'unauthorized') throw err;
      setError(errorMessage(err));
      setConfirmingDeleteId(null);
    }
  }

  return (
    <AppShell
      title="常用食材"
      subtitle="录入库存时自动生成，可改名、改默认单位"
      back
      showNav={false}
    >
      <datalist id="ingredient-unit-options">
        {COMMON_UNITS.map((unit) => (
          <option key={unit} value={unit} />
        ))}
      </datalist>

      {error ? (
        <p role="alert" className="mb-3 text-[14px] text-miss">
          {error}
        </p>
      ) : null}

      {/* 新增 */}
      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-[14px] font-semibold text-ink">新增常用食材</h2>
        <form
          onSubmit={(event) => {
            void onAdd(event);
          }}
          className="mt-3 flex flex-col gap-3"
          noValidate
        >
          <input
            aria-label="新食材名称"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="食材名，如：西兰花"
            autoComplete="off"
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
          <input
            aria-label="新食材默认单位"
            value={newUnit}
            list="ingredient-unit-options"
            onChange={(event) => setNewUnit(event.target.value)}
            placeholder="默认单位，如：个"
            autoComplete="off"
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
          <button
            type="submit"
            disabled={create.isPending}
            className="h-touch-lg rounded-control bg-brand text-[15px] font-semibold text-ink-inverse disabled:opacity-60"
          >
            {create.isPending ? '添加中…' : '添加'}
          </button>
        </form>
      </section>

      {/* 列表：四态齐全 */}
      <div className="mt-4">
        {ingredients.isPending ? <ScreenSkeleton rows={3} /> : null}

        {ingredients.isError ? (
          <ErrorNotice
            message={errorMessage(ingredients.error)}
            onRetry={() => void ingredients.refetch()}
          />
        ) : null}

        {ingredients.isSuccess && ingredients.data.length === 0 ? (
          <EmptyState
            title="还没有常用食材"
            description="录入库存时，商品名会自动记在这里，不需要提前维护。"
          />
        ) : null}

        {ingredients.isSuccess && ingredients.data.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {ingredients.data.map((ingredient) => (
              <li
                key={ingredient.id}
                className="rounded-card border border-border bg-surface p-4"
              >
                {editingId === ingredient.id ? (
                  <form
                    onSubmit={(event) => {
                      void onSaveEdit(event);
                    }}
                    className="flex flex-col gap-3"
                    noValidate
                  >
                    <input
                      aria-label="食材名称"
                      value={draftName}
                      onChange={(event) => setDraftName(event.target.value)}
                      autoComplete="off"
                      className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
                    />
                    <input
                      aria-label="默认单位"
                      value={draftUnit}
                      list="ingredient-unit-options"
                      onChange={(event) => setDraftUnit(event.target.value)}
                      autoComplete="off"
                      className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={update.isPending}
                        className="h-touch-lg flex-1 rounded-control bg-brand text-[15px] font-semibold text-ink-inverse disabled:opacity-60"
                      >
                        {update.isPending ? '保存中…' : '保存'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        disabled={update.isPending}
                        className="h-touch-lg flex-1 rounded-control border border-border-strong bg-surface text-[15px] text-ink disabled:opacity-60"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                ) : confirmingDeleteId === ingredient.id ? (
                  <div role="alertdialog" aria-label="确认删除" className="flex flex-col gap-3">
                    <p className="text-[14px] leading-relaxed text-ink-body">
                      删除「{ingredient.name}」？已关联的库存商品会保留，只是不再关联。
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => { void onDelete(ingredient.id); }}
                        disabled={remove.isPending}
                        className="h-touch-lg flex-1 rounded-control bg-miss text-[15px] font-semibold text-ink-inverse disabled:opacity-60"
                      >
                        {remove.isPending ? '删除中…' : '确认删除'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDeleteId(null)}
                        disabled={remove.isPending}
                        className="h-touch-lg flex-1 rounded-control border border-border-strong bg-surface text-[15px] text-ink disabled:opacity-60"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-semibold text-ink">
                        {ingredient.name}
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-muted">
                        默认单位：{ingredient.defaultUnit}
                      </p>
                    </div>
                    <div className="flex flex-none gap-2">
                      <button
                        type="button"
                        aria-label={`改名 ${ingredient.name}`}
                        onClick={() => startEdit(ingredient)}
                        className="h-touch min-w-touch rounded-control border border-border-strong bg-surface px-3 text-[14px] text-ink"
                      >
                        改名
                      </button>
                      <button
                        type="button"
                        aria-label={`删除 ${ingredient.name}`}
                        onClick={() => {
                          setError(null);
                          setConfirmingDeleteId(ingredient.id);
                        }}
                        className="h-touch min-w-touch rounded-control border border-miss bg-surface px-3 text-[14px] text-miss"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </AppShell>
  );
}
