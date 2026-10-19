import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 复制 tsc 不会产出的运行期输入。它们必须与编译后的 JS 保持相对位置，
 * 否则容器启动时找不到：
 *
 * - `db/migrations/*.sql` → 与 `db/migrate.js` 相邻，否则没有迁移。
 * - `data/recipes.json`   → 与 `modules/recipes/seed.js` 的 `../../data` 相邻，
 *   否则内置菜谱为空、推荐覆盖面为零。
 */

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const assets = [
  ['src/server/db/migrations', 'dist/server/db/migrations'],
  ['src/server/data', 'dist/server/data'],
];

for (const [from, to] of assets) {
  const source = join(root, from);
  const target = join(root, to);
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
  console.log(`copied ${from} -> ${to}`);
}

// 种子菜谱为空时构建失败，而不是发一个推荐永远为空的镜像。
// `design.md` §9 要求这种情况必须明确告知，不能静默降级。
const seed = JSON.parse(readFileSync(join(root, 'src/server/data/recipes.json'), 'utf8'));
const count = Array.isArray(seed?.recipes) ? seed.recipes.length : 0;
if (count === 0) {
  throw new Error('内置菜谱种子为空：先运行 `node scripts/import-howtocook.mjs`');
}
console.log(`seed recipes: ${count}`);
