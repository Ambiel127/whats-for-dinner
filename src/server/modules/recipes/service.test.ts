import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../../testing/helpers.js';
import type { Db } from '../../db/connection.js';
import type { RecipeImportInput } from '../../../shared/schemas.js';
import * as service from './service.js';
import type { RecipeDeps } from './service.js';

/**
 * 菜谱服务测试。对应 `implement.md` §4 与 `design.md` §9 的验收项。
 *
 * 两个硬约束在这里被钉住：
 * 1. `license` 未知 → 拒绝导入（父 `design.md` §4.2）。
 * 2. **导入不创建任何食材**（`design.md` §5.2）——换一个菜谱数据源就会把
 *    用户词表污染一遍，所以这条必须有断言。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

async function setup() {
  ctx = createTestContext();
  const { db } = await ctx.build();
  const deps: RecipeDeps = { db, now: () => new Date(), newId: () => randomUUID() };
  // 启动时会导入 372 道内置种子。这些测试要的是确定性的空目录，
  // 所以先清掉——种子导入本身由 seedRecipesIfEmpty 的用例覆盖。
  db.prepare('DELETE FROM recipes').run();
  return { db, deps };
}

function countRows(db: Db, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return row.n;
}

function input(overrides: Partial<RecipeImportInput> = {}): RecipeImportInput {
  return {
    title: '西红柿炒鸡蛋',
    provider: 'manual',
    attributionText: '用户手动录入',
    license: 'self-authored',
    ingredients: [
      { name: '西红柿', sourceQuantity: 1, sourceUnit: '个' },
      { name: '鸡蛋', sourceQuantity: 1.5, sourceUnit: '个' },
    ],
    steps: ['西红柿洗净', '打鸡蛋', '下锅翻炒'],
    ...overrides,
  };
}

describe('writeRecipe：授权门槛', () => {
  it('未知的 license 被拒绝，且不落库', async () => {
    const { db, deps } = await setup();

    expect(() => service.writeRecipe(deps, input({ license: 'proprietary' }))).toThrow(
      /授权标识无法确认/,
    );
    expect(countRows(db, 'recipes')).toBe(0);
  });

  it('已知的 license 可写入，大小写与空白不敏感', async () => {
    const { deps } = await setup();

    expect(service.writeRecipe(deps, input({ license: ' unlicense ' })).source.license).toBe(
      'unlicense',
    );
    expect(service.writeRecipe(deps, input({ title: 'B', license: 'CC-BY-4.0' }))).toBeDefined();
  });

  it('isKnownLicense 只认白名单，不做前缀匹配', async () => {
    expect(service.isKnownLicense('Unlicense')).toBe(true);
    expect(service.isKnownLicense('unlicensed')).toBe(false);
    expect(service.isKnownLicense('CC-BY-4.0-extra')).toBe(false);
    expect(service.isKnownLicense('')).toBe(false);
  });
});

describe('writeRecipe：菜谱侧只读，绝不创建食材', () => {
  it('导入一道菜不新增任何 ingredients 行（词表不被污染）', async () => {
    const { db, deps } = await setup();
    const before = countRows(db, 'ingredients');

    service.writeRecipe(
      deps,
      input({
        ingredients: [
          { name: '西红柿' },
          { name: '鸡蛋' },
          { name: '密封袋' },
          { name: '这个食材词表里绝对没有' },
        ],
      }),
    );

    expect(countRows(db, 'ingredients')).toBe(before);
    expect(before).toBe(0);
  });

  it('未命中词表的原料 ingredientId 留 null，不是报错也不是新建', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(deps, input({ ingredients: [{ name: '词表里没有的东西' }] }));

    expect(record.ingredients[0]?.ingredientId).toBeNull();
    expect(record.ingredients[0]?.name).toBe('词表里没有的东西');
  });

  it('命中的原料在写入时记下 ingredientId', async () => {
    const { db, deps } = await setup();
    db.prepare(
      'INSERT INTO ingredients (id, name, default_unit, created_at) VALUES (?, ?, ?, ?)',
    ).run('ing-1', '西红柿', '个', new Date().toISOString());

    const record = service.writeRecipe(deps, input({ ingredients: [{ name: '西红柿' }] }));

    expect(record.ingredients[0]?.ingredientId).toBe('ing-1');
  });
});

describe('writeRecipe：读取路径实时重解析', () => {
  it('导入时未命中的原料，用户之后补了食材就能匹配上', async () => {
    const { db, deps } = await setup();
    const record = service.writeRecipe(deps, input({ ingredients: [{ name: '西红柿' }] }));

    // 导入那一刻用户还没有任何食材：DTO 里是「缺少食材」。
    expect(service.getRecipe(deps, record.id).ingredients[0]?.ingredientId).toBeNull();

    // 用户之后在库存里输入了 HowToCook 用过的名字。
    db.prepare(
      'INSERT INTO ingredients (id, name, default_unit, created_at) VALUES (?, ?, ?, ?)',
    ).run('ing-1', '西红柿', '个', new Date().toISOString());

    // 不需要重新导入，读出来就是匹配的（design.md §5.2）。
    expect(service.getRecipe(deps, record.id).ingredients[0]?.ingredientId).toBe('ing-1');
  });

  it('用户之后补的别名也能让旧菜谱匹配上', async () => {
    const { db, deps } = await setup();
    const record = service.writeRecipe(deps, input({ ingredients: [{ name: '番茄' }] }));
    expect(service.getRecipe(deps, record.id).ingredients[0]?.ingredientId).toBeNull();

    db.prepare(
      'INSERT INTO ingredients (id, name, default_unit, created_at) VALUES (?, ?, ?, ?)',
    ).run('ing-1', '西红柿', '个', new Date().toISOString());
    db.prepare('INSERT INTO ingredient_aliases (alias, ingredient_id) VALUES (?, ?)').run(
      '番茄',
      'ing-1',
    );

    expect(service.getRecipe(deps, record.id).ingredients[0]?.ingredientId).toBe('ing-1');
  });
});

describe('writeRecipe：工具行与 DTO 映射', () => {
  it('未显式标记的原料按词表判定 isTool', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(
      deps,
      input({ ingredients: [{ name: '密封袋' }, { name: '西红柿' }] }),
    );

    expect(record.ingredients[0]?.isTool).toBe(true);
    expect(record.ingredients[1]?.isTool).toBe(false);
  });

  it('显式 isTool 覆盖词表判定', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(
      deps,
      input({ ingredients: [{ name: '西红柿', isTool: true }] }),
    );

    expect(record.ingredients[0]?.isTool).toBe(true);
  });

  it('DTO 不泄露 isTool 与原料 name，只给 rawText/ingredientId/用量', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(
      deps,
      input({ ingredients: [{ name: '西红柿', rawText: '西红柿（切块）', sourceQuantity: 2, sourceUnit: '个' }] }),
    );

    const dto = service.getRecipe(deps, record.id);
    expect(dto.ingredients[0]).toEqual({
      rawText: '西红柿（切块）',
      ingredientId: null,
      sourceQuantity: 2,
      sourceUnit: '个',
    });
    expect(dto.ingredients[0]).not.toHaveProperty('isTool');
    expect(dto.ingredients[0]).not.toHaveProperty('name');
  });

  it('步骤 position 从 1 开始，顺序稳定', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(deps, input({ steps: ['一', '二', '三'] }));

    expect(record.steps).toEqual([
      { index: 1, text: '一' },
      { index: 2, text: '二' },
      { index: 3, text: '三' },
    ]);
  });

  it('手动新增没有来源链接时 source.url 为 null，不合成假 URL', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(deps, input());

    expect(record.source.url).toBeNull();
    expect(record.source.provider).toBe('manual');
  });

  it('sourceId 缺省时用生成的 id 兜底', async () => {
    const { deps } = await setup();
    const record = service.writeRecipe(deps, input());

    expect(record.source.sourceId).toBe(record.id);
  });
});

describe('importRecipes：逐条校验，一条坏记录不拖垮整批', () => {
  it('合法与非法混在一起时，合法的写入、非法的汇总原因', async () => {
    const { db, deps } = await setup();

    const result = service.importRecipes(deps, [
      input({ title: '好的' }),
      { title: '', provider: 'manual', attributionText: 'x', license: 'MIT' },
      input({ title: '授权未知的', license: 'nope' }),
      input({ title: '也好的' }),
    ]);

    expect(result.imported).toBe(2);
    expect(result.failures).toHaveLength(2);
    expect(result.failures.map((f) => f.index)).toEqual([1, 2]);
    expect(result.failures[0]?.reason).toBeTruthy();
    expect(result.failures[1]?.reason).toMatch(/授权标识无法确认/);
    expect(countRows(db, 'recipes')).toBe(2);
  });

  it('全部非法时 imported 为 0，且不抛错', async () => {
    const { deps } = await setup();

    const result = service.importRecipes(deps, [null, 42, 'nope']);

    expect(result.imported).toBe(0);
    expect(result.failures).toHaveLength(3);
  });
});

describe('seedRecipesIfEmpty：幂等', () => {
  it('空库导入一次，第二次不再导入', async () => {
    const { deps } = await setup();
    const items = [input({ title: '种子一' }), input({ title: '种子二' })];

    expect(service.seedRecipesIfEmpty(deps, items)).toBe(2);
    expect(service.seedRecipesIfEmpty(deps, items)).toBe(0);
    expect(service.countRecipes(deps)).toBe(2);
  });

  it('已有菜谱时一条都不导入（不覆盖用户内容）', async () => {
    const { deps } = await setup();
    service.writeRecipe(deps, input({ title: '用户自己录的' }));

    expect(service.seedRecipesIfEmpty(deps, [input({ title: '种子' })])).toBe(0);
    expect(service.listRecipeRecords(deps).map((r) => r.source.title)).toEqual(['用户自己录的']);
  });
});

describe('findRecipe / getRecipe', () => {
  it('find 找不到返回 null，get 找不到抛 NotFound', async () => {
    const { deps } = await setup();

    expect(service.findRecipe(deps, 'missing')).toBeNull();
    expect(() => service.getRecipe(deps, 'missing')).toThrow();
  });
});
