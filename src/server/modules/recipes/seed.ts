import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 内置种子菜谱（HowToCook，The Unlicense）的读取器。
 *
 * 产物 `src/server/data/recipes.json` 进版本库，是运行时唯一依赖；不依赖
 * HowToCook 上游可用性（`design.md` §9 回退点）。构建时 `copy-runtime-assets.mjs`
 * 会把它复制到 `dist/server/data/`。
 *
 * 文件缺失 → 返回空数组，产品仍可运行（手动新增 + JSON 导入），只是推荐
 * 覆盖面为零——由调用方明确告知，而不是静默降级。
 */

const SEED_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../data/recipes.json');

export function loadSeedRecipes(file: string = SEED_FILE): unknown[] {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    if (isMissingFile(err)) return [];
    throw err;
  }
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object') return [];
  const recipes = (parsed as { recipes?: unknown }).recipes;
  return Array.isArray(recipes) ? recipes : [];
}

function isMissingFile(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'ENOENT'
  );
}
