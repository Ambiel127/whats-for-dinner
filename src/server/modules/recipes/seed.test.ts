import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../../testing/helpers.js';
import { loadSeedRecipes } from './seed.js';
import { importRecipes } from './service.js';

/**
 * 内置种子产物的验收（`design.md` §9）。
 *
 * `src/server/data/recipes.json` 进版本库，是运行时唯一依赖。这里把它当作
 * 一份**已提交的数据文件**来断言：能全部导入、不创建食材、形状符合约定。
 * 重新生成种子（`node scripts/import-howtocook.mjs`）后这个文件会立刻告诉你
 * 有没有解析回归。
 *
 * 数量用下界而不是硬编码 372：更新 HowToCook 版本后条数本来就会变，但
 * 「一道都没导入」「某道菜解析崩了」必须让测试红。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

describe('内置种子菜谱', () => {
  it('种子文件存在且非空', () => {
    const items = loadSeedRecipes();

    expect(items.length).toBeGreaterThanOrEqual(300);
  });

  it('全部导入成功，没有一条被拒绝', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();
    db.prepare('DELETE FROM recipes').run();

    const items = loadSeedRecipes();
    const result = importRecipes(
      { db, now: () => new Date(), newId: () => randomUUID() },
      items,
    );

    // 失败原因汇总成一条可读消息，比只报「2 !== 0」好定位。
    const detail = result.failures
      .map((failure) => {
        const item = items[failure.index] as { title?: string } | undefined;
        return `#${failure.index} ${item?.title ?? '?'}: ${failure.reason}`;
      })
      .join('; ');
    expect(result.failures, detail).toEqual([]);
    expect(result.imported).toBe(items.length);
  });

  it('导入种子不创建任何食材（词表不被污染）', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();
    db.prepare('DELETE FROM recipes').run();
    db.prepare('DELETE FROM ingredients').run();

    importRecipes(
      { db, now: () => new Date(), newId: () => randomUUID() },
      loadSeedRecipes(),
    );

    const row = db.prepare('SELECT COUNT(*) AS n FROM ingredients').get() as { n: number };
    expect(row.n).toBe(0);
  });

  it('每条种子都有标题、原料、步骤与已知授权', async () => {
    const items = loadSeedRecipes() as Array<{
      title?: string;
      license?: string;
      ingredients?: unknown[];
      steps?: unknown[];
    }>;

    for (const item of items) {
      expect(item.title, JSON.stringify(item).slice(0, 120)).toBeTruthy();
      expect(item.license).toBe('Unlicense');
      expect(item.ingredients?.length).toBeGreaterThan(0);
      expect(item.steps?.length).toBeGreaterThan(0);
    }
  });

  it('没有空名的原料——空名会让整道菜在导入时被拒', async () => {
    const items = loadSeedRecipes() as Array<{
      title: string;
      ingredients: Array<{ name: string }>;
    }>;

    const empty = items.flatMap((item) =>
      item.ingredients
        .filter((ingredient) => ingredient.name.trim() === '')
        .map(() => item.title),
    );

    expect(empty).toEqual([]);
  });
});
