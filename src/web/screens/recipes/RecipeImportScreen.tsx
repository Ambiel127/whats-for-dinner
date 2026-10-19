import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { ErrorNotice } from '../../components/ErrorNotice';
import { useImportRecipes } from '../../hooks/useImportRecipes';
import { errorMessage } from '../../lib';
import { ROUTES } from '../../routes';
import { RecipeImportRequestSchema } from '../../../shared/schemas';
import type { RecipeImportResult } from '../../../shared/types';

/**
 * JSON 导入菜谱（`design.md` §7）。
 *
 * 粘贴为主、文件为辅：用户从别处复制一段 JSON 直接粘进来，比先存成文件再
 * 选文件少两步。接受单条、裸数组、或 `{ recipes: [...] }`。
 *
 * 部分失败不是错误：服务端逐条校验并返回 `failures`，这里按条列出原因，
 * 让用户知道「哪几条没进来、为什么」，而不是整批重来。
 */
export function RecipeImportScreen() {
  const navigate = useNavigate();
  const importRecipes = useImportRecipes();
  const fileInput = useRef<HTMLInputElement>(null);

  const [text, setText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<RecipeImportResult | null>(null);

  function runImport(raw: string): void {
    setParseError(null);
    setResult(null);

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch (error) {
      // 语法错误必须在本地变成人话，不能让它变成服务端的 500。
      setParseError(
        `这段内容不是合法的 JSON：${error instanceof Error ? error.message : '无法解析'}`,
      );
      return;
    }

    const parsed = RecipeImportRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setParseError(parsed.error.issues[0]?.message ?? 'JSON 结构不符合菜谱格式');
      return;
    }

    importRecipes.mutate(parsed.data, { onSuccess: setResult });
  }

  function onPickFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    if (!file) return;
    void file.text().then((content) => {
      setText(content);
      runImport(content);
    });
    // 允许重复选同一个文件（否则第二次选它不触发 change）。
    event.target.value = '';
  }

  return (
    <AppShell title="导入菜谱" back showNav={false}>
      <div className="flex flex-col gap-4">
        <p className="rounded-card bg-surface-muted p-3 text-[13px] leading-relaxed text-ink-muted">
          粘贴 JSON 内容，或选择一个 .json 文件。可以是一条菜谱、一个数组，或
          <code className="mx-1">{'{ "recipes": [...] }'}</code>
          形式。授权标识不明确的条目会被拒绝，其余照常导入。
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="recipe-import-json" className="text-[12px] text-ink-muted">
            JSON 内容
          </label>
          <textarea
            id="recipe-import-json"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={10}
            spellCheck={false}
            placeholder={'{\n  "title": "番茄炒蛋",\n  "provider": "manual",\n  "attributionText": "自建菜谱",\n  "license": "self-authored",\n  "ingredients": [{ "name": "番茄", "sourceQuantity": 2, "sourceUnit": "个" }],\n  "steps": ["番茄切块", "炒蛋盛出", "下番茄翻炒"]\n}'}
            className="rounded-control border border-border-strong bg-surface p-3 font-mono text-[13px] leading-relaxed text-ink"
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={text.trim() === '' || importRecipes.isPending}
            onClick={() => runImport(text)}
            className="h-touch-lg rounded-control bg-brand px-6 text-[15px] font-semibold text-ink-inverse disabled:opacity-60"
          >
            {importRecipes.isPending ? '导入中…' : '开始导入'}
          </button>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-5 text-[15px] text-ink"
          >
            选择文件
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            onChange={onPickFile}
            className="hidden"
          />
        </div>

        {parseError !== null ? <ErrorNotice message={parseError} /> : null}

        {importRecipes.isError ? (
          <ErrorNotice message={errorMessage(importRecipes.error)} />
        ) : null}

        {result !== null ? (
          <section
            aria-live="polite"
            className="rounded-card border border-border-strong bg-surface p-3"
          >
            <h2 className="text-[14px] font-semibold text-ink">
              {result.imported > 0 ? `成功导入 ${result.imported} 条` : '没有导入任何菜谱'}
            </h2>

            {result.failures.length > 0 ? (
              <>
                <p className="mt-1 text-[13px] text-ink-muted">
                  {result.failures.length} 条未导入：
                </p>
                <ul className="mt-1 flex flex-col gap-1">
                  {result.failures.map((failure) => (
                    <li key={failure.index} className="text-[13px] leading-relaxed text-miss">
                      第 {failure.index + 1} 条：{failure.reason}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            <div className="mt-3 flex gap-3">
              {result.imported > 0 ? (
                <button
                  type="button"
                  onClick={() => { void navigate(ROUTES.recommend); }}
                  className="h-touch-lg rounded-control bg-brand px-5 text-[15px] font-semibold text-ink-inverse"
                >
                  去看推荐
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => { void navigate(ROUTES.profile); }}
                className="h-touch-lg rounded-control border border-border-strong bg-surface px-5 text-[15px] text-ink"
              >
                返回
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
