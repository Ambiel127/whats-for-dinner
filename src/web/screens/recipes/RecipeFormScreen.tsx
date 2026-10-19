import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { ErrorNotice } from '../../components/ErrorNotice';
import { useCreateRecipe } from '../../hooks/useCreateRecipe';
import { errorMessage } from '../../lib';
import { parseIngredientLines, parseStepLines } from '../../lib/recipe-form';
import { ROUTES, recipeDetailPath } from '../../routes';
import { KNOWN_RECIPE_LICENSES, RecipeImportInputSchema } from '../../../shared/schemas';

/**
 * 手动新增菜谱（`design.md` §7）。
 *
 * 与 JSON 导入走同一个 `RecipeImportInput` 与同一个服务端写入函数；区别只在
 * 解析器。`provider` 固定 `manual`，`license` 默认 `self-authored`——用户自己
 * 写的菜谱，授权自持。
 */
export function RecipeFormScreen() {
  const navigate = useNavigate();
  const createRecipe = useCreateRecipe();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [summary, setSummary] = useState('');
  const [ingredientsText, setIngredientsText] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [attributionText, setAttributionText] = useState('自建菜谱');
  const [license, setLicense] = useState<string>('self-authored');
  const [formError, setFormError] = useState<string | null>(null);

  const ingredients = parseIngredientLines(ingredientsText);
  const steps = parseStepLines(stepsText);

  function submit(event: FormEvent): void {
    event.preventDefault();
    setFormError(null);

    // 先在客户端用同一份冻结契约校验：错误就地显示，不用等服务端往返。
    const parsed = RecipeImportInputSchema.safeParse({
      title,
      category: category.trim() === '' ? null : category.trim(),
      summary: summary.trim() === '' ? null : summary.trim(),
      provider: 'manual',
      attributionText,
      license,
      ingredients,
      steps,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查填写的内容');
      return;
    }

    createRecipe.mutate(parsed.data, {
      onSuccess: (recipe) => {
        void navigate(recipeDetailPath(recipe.id), { replace: true });
      },
    });
  }

  return (
    <AppShell title="新增菜谱" back showNav={false}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-title" className="text-[12px] text-ink-muted">
            菜名
          </label>
          <input
            id="recipe-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：番茄炒蛋"
            maxLength={200}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-category" className="text-[12px] text-ink-muted">
            分类（可留空）
          </label>
          <input
            id="recipe-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="例如：家常菜"
            maxLength={64}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-summary" className="text-[12px] text-ink-muted">
            简介（可留空）
          </label>
          <textarea
            id="recipe-summary"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            rows={2}
            maxLength={2000}
            className="rounded-control border border-border-strong bg-surface p-3 text-[15px] leading-relaxed text-ink"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-ingredients" className="text-[12px] text-ink-muted">
            原料
          </label>
          <textarea
            id="recipe-ingredients"
            value={ingredientsText}
            onChange={(event) => setIngredientsText(event.target.value)}
            rows={5}
            placeholder={'一行一样：番茄 2 个\n鸡蛋 3 个\n盐 适量'}
            className="rounded-control border border-border-strong bg-surface p-3 text-[15px] leading-relaxed text-ink"
          />
          <p className="text-[12px] text-ink-muted">
            {ingredients.length === 0
              ? '一行一样，写成「名称 数量 单位」。数量只是参考，不写也行。'
              : `已识别 ${ingredients.length} 样原料：${ingredients
                  .map((entry) => entry.name)
                  .join('、')}`}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-steps" className="text-[12px] text-ink-muted">
            步骤
          </label>
          <textarea
            id="recipe-steps"
            value={stepsText}
            onChange={(event) => setStepsText(event.target.value)}
            rows={6}
            placeholder={'一行一步：\n番茄去蒂切块\n鸡蛋打散加少许盐\n热锅下油炒蛋盛出'}
            className="rounded-control border border-border-strong bg-surface p-3 text-[15px] leading-relaxed text-ink"
          />
          <p className="text-[12px] text-ink-muted">
            {steps.length === 0 ? '一行一步。' : `共 ${steps.length} 步。`}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-attribution" className="text-[12px] text-ink-muted">
            署名
          </label>
          <input
            id="recipe-attribution"
            value={attributionText}
            onChange={(event) => setAttributionText(event.target.value)}
            maxLength={500}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-license" className="text-[12px] text-ink-muted">
            授权标识
          </label>
          <select
            id="recipe-license"
            value={license}
            onChange={(event) => setLicense(event.target.value)}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          >
            {KNOWN_RECIPE_LICENSES.map((known) => (
              <option key={known} value={known}>
                {known}
              </option>
            ))}
          </select>
          <p className="text-[12px] text-ink-muted">
            授权不明确的菜谱不会被保存，也不会进入推荐。
          </p>
        </div>

        {formError !== null ? <ErrorNotice message={formError} /> : null}

        {createRecipe.isError ? (
          <ErrorNotice message={errorMessage(createRecipe.error)} />
        ) : null}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={createRecipe.isPending}
            className="h-touch-lg flex-1 rounded-control bg-brand text-[16px] font-semibold text-ink-inverse disabled:opacity-60"
          >
            {createRecipe.isPending ? '保存中…' : '保存菜谱'}
          </button>
          <button
            type="button"
            onClick={() => { void navigate(ROUTES.profile); }}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-5 text-[15px] text-ink"
          >
            取消
          </button>
        </div>
      </form>
    </AppShell>
  );
}
