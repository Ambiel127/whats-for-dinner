import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, createClock, type TestContext } from '../../testing/helpers.js';
import type { RecommendInput, RecommendResponse } from '../../../shared/schemas.js';
import { createInventoryItem } from '../inventory/service.js';
import { writeRecipe } from '../recipes/service.js';
import * as recommend from './service.js';
import type { RecommendDeps } from './service.js';

/**
 * 推荐服务测试。对应 `implement.md` §4 与 `design.md` §9 的验收项。
 *
 * 这里钉住的是**机制**，不是匹配率（`design.md` §8：匹配率是内容运营问题）：
 * full 优先于 partial、到期日只影响排序、过期不排除、14 天边界、
 * 工具行与基础调味品不参与判定、空库存走 empty 态而不是崩溃。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

const START = new Date('2026-10-14T08:00:00.000Z');

async function setup() {
  ctx = createTestContext();
  const clock = createClock(START);
  const { db } = await ctx.build({ now: clock.now });
  // 启动时会导入 372 道内置种子；这些测试要确定性的目录，先清掉。
  db.prepare('DELETE FROM recipes').run();
  const deps: RecommendDeps = { db, now: clock.now, newId: () => randomUUID() };
  return { db, deps, clock };
}

/** 加一件库存。`displayName` 会经 `ensureIngredientForName` 自动记入常用食材。 */
function stock(
  deps: RecommendDeps,
  displayName: string,
  expiryDate: string | null = null,
  quantity = 1,
) {
  return createInventoryItem(deps, { displayName, quantity, unit: '个', expiryDate });
}

/** 加一道菜。默认 `manual` 来源、`self-authored` 授权。 */
function recipe(
  deps: RecommendDeps,
  title: string,
  ingredientNames: string[],
  extra: { isTool?: boolean } = {},
) {
  return writeRecipe(deps, {
    title,
    provider: 'manual',
    attributionText: '测试',
    license: 'self-authored',
    ingredients: ingredientNames.map((name) => ({ name, ...extra })),
    steps: ['做'],
  });
}

/** 便捷断言：结果里每道菜的标题顺序。 */
function titles(response: RecommendResponse): string[] {
  return response.results.map((item) => item.recipe.source.title);
}

function byTitle(response: RecommendResponse, title: string) {
  const found = response.results.find((item) => item.recipe.source.title === title);
  if (!found) throw new Error(`结果里没有「${title}」：${titles(response).join(', ')}`);
  return found;
}

/** 手动多选：把给定食材名对应的 ingredientId 传进去。 */
function manual(deps: RecommendDeps, names: string[]): RecommendInput {
  const ids = names.map((name) => {
    const row = deps.db.prepare('SELECT id FROM ingredients WHERE name = ?').get(name) as
      | { id: string }
      | undefined;
    if (!row) throw new Error(`词表里没有「${name}」——先用 stock() 建一件库存`);
    return row.id;
  });
  return { mode: 'manual', ingredientIds: ids };
}

describe('手动多选：full = 命中全部所选主食材', () => {
  it('命中全部所选 → full；缺一个 → partial', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    stock(deps, '鸡蛋');
    recipe(deps, '西红柿炒鸡蛋', ['西红柿', '鸡蛋']);
    recipe(deps, '西红柿汤', ['西红柿']);

    const res = recommend.recommend(deps, manual(deps, ['西红柿', '鸡蛋']));

    expect(byTitle(res, '西红柿炒鸡蛋').matchKind).toBe('full');
    // 「西红柿汤」不含鸡蛋，所以对「西红柿+鸡蛋」这组选择是部分匹配。
    expect(byTitle(res, '西红柿汤').matchKind).toBe('partial');
    expect(byTitle(res, '西红柿汤').missingIngredientNames).toEqual(['鸡蛋']);
  });

  it('所选食材在库存之外也能选（父 prd.md：库存内外均可选）', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    // 「豆腐」只存在于词表，没有任何库存——用户仍可把它选为主食材。
    deps.db
      .prepare('INSERT INTO ingredients (id, name, default_unit, created_at) VALUES (?, ?, ?, ?)')
      .run('ing-doufu', '豆腐', '块', START.toISOString());
    recipe(deps, '西红柿豆腐汤', ['西红柿', '豆腐']);

    const res = recommend.recommend(deps, {
      mode: 'manual',
      ingredientIds: ['ing-doufu'],
    });

    expect(byTitle(res, '西红柿豆腐汤').matchKind).toBe('full');
    // 但库存匹配仍然如实反映：豆腐有词条、没库存。
    const doufu = byTitle(res, '西红柿豆腐汤').matches.find((m) => m.name === '豆腐');
    expect(doufu?.hasStock).toBe(false);
    expect(doufu?.inventoryItemIds).toEqual([]);
  });

  it('菜谱里出现多次的同一食材只算一项匹配', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '双份西红柿', ['西红柿', '西红柿']);

    const res = recommend.recommend(deps, manual(deps, ['西红柿']));

    expect(byTitle(res, '双份西红柿').matches).toHaveLength(1);
  });

  it('未命中词表的原料计入 missingIngredientNames，但不影响手动多选的 full 判定', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '西红柿炒神秘东西', ['西红柿', '词表里没有的神秘食材']);

    const res = recommend.recommend(deps, manual(deps, ['西红柿']));
    const item = byTitle(res, '西红柿炒神秘东西');

    // 所选主食材全部命中 → full。
    expect(item.matchKind).toBe('full');
    // 但未命中词表的原料必须在列，否则它在卡片上完全不可见
    // （没有 matches 项可以承载 hasStock）。
    expect(item.missingIngredientNames).toEqual(['词表里没有的神秘食材']);
  });

  it('同一未命中原料在菜谱里重复出现时只列一次', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '重复的神秘食材', ['西红柿', '神秘食材', '神秘食材']);

    const res = recommend.recommend(deps, manual(deps, ['西红柿']));

    expect(byTitle(res, '重复的神秘食材').missingIngredientNames).toEqual(['神秘食材']);
  });

  it('没有选任何主食材时，所有菜谱都是 full（没有缺失项）', async () => {
    const { deps } = await setup();
    recipe(deps, '随便一道菜', ['西红柿', '鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'manual', ingredientIds: [] });

    expect(byTitle(res, '随便一道菜').matchKind).toBe('full');
  });
});

describe('到期日优先：full = 菜谱需要的食材全部有库存', () => {
  it('全部有库存 → full；缺一样 → partial 并列出缺的名字', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    stock(deps, '鸡蛋');
    recipe(deps, '西红柿炒鸡蛋', ['西红柿', '鸡蛋']);
    recipe(deps, '西红柿豆腐汤', ['西红柿', '豆腐']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '西红柿炒鸡蛋').matchKind).toBe('full');
    expect(byTitle(res, '西红柿豆腐汤').matchKind).toBe('partial');
    expect(byTitle(res, '西红柿豆腐汤').missingIngredientNames).toEqual(['豆腐']);
  });

  it('库存为空时全部 partial，且不崩溃（empty 态）', async () => {
    const { deps } = await setup();
    recipe(deps, '西红柿炒鸡蛋', ['西红柿', '鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(res.results).toHaveLength(1);
    expect(byTitle(res, '西红柿炒鸡蛋').matchKind).toBe('partial');
    expect(res.partial).toBe(true);
  });

  it('完全没有菜谱时返回空结果而不是崩溃', async () => {
    const { deps } = await setup();

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(res).toEqual({ results: [], partial: false });
  });
});

describe('排序：full 优先，再按最先到期天数升序', () => {
  it('完整匹配排在部分匹配之前，即使部分匹配更临期', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', '2026-10-15'); // 明天到期
    stock(deps, '鸡蛋', '2026-11-30');
    recipe(deps, '部分匹配但很临期', ['西红柿', '豆腐']);
    recipe(deps, '完整匹配', ['西红柿', '鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(titles(res)).toEqual(['完整匹配', '部分匹配但很临期']);
  });

  it('同为 full 时，最先到期的排前面', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', '2026-10-20');
    stock(deps, '鸡蛋', '2026-10-16');
    recipe(deps, '用西红柿', ['西红柿']);
    recipe(deps, '用鸡蛋', ['鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(titles(res)).toEqual(['用鸡蛋', '用西红柿']);
  });

  it('没有到期日的库存排在最后（不是排最前）', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', null);
    stock(deps, '鸡蛋', '2026-12-01');
    recipe(deps, '用西红柿', ['西红柿']);
    recipe(deps, '用鸡蛋', ['鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(titles(res)).toEqual(['用鸡蛋', '用西红柿']);
  });

  it('排序确定：同 kind 同到期日时按菜谱标题升序，重复调用结果一致', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', '2026-10-20');
    recipe(deps, '菜C', ['西红柿']);
    recipe(deps, '菜A', ['西红柿']);
    recipe(deps, '菜B', ['西红柿']);

    const first = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const second = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    // 基础顺序来自 listRecipeRecords 的 `ORDER BY title, id`——种子批量导入时
    // 372 道菜的 created_at 完全相同，没有这个 tiebreaker 顺序就不可复现。
    expect(titles(first)).toEqual(['菜A', '菜B', '菜C']);
    expect(titles(second)).toEqual(titles(first));
  });
});

describe('过期库存：不隐藏、不排除、只标记', () => {
  it('已过期的食材仍然算有库存，菜谱仍然 full 并参与推荐', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', '2026-10-01'); // 13 天前就过期了
    recipe(deps, '用过期西红柿', ['西红柿']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const item = byTitle(res, '用过期西红柿');
    const match = item.matches[0];

    expect(item.matchKind).toBe('full');
    expect(match?.hasStock).toBe(true);
    expect(match?.isExpired).toBe(true);
    expect(match?.expiringInDays).toBe(-13);
  });

  it('过期项排在未过期项之后（expiringInDays 为负，不参与「最先到期」的升序）', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿', '2026-10-01'); // 已过期
    stock(deps, '鸡蛋', '2026-10-20'); // 6 天后
    recipe(deps, '用西红柿', ['西红柿']);
    recipe(deps, '用鸡蛋', ['鸡蛋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    // 过期的 expiringInDays < 0，被 expiryRank 排除在「最先到期」之外，
    // 因此排在没有到期压力的菜谱后面——但它仍在结果里。
    expect(titles(res)).toEqual(['用鸡蛋', '用西红柿']);
  });
});

describe('基础调味品与工具行不参与 full/partial 判定', () => {
  it('菜谱里的盐/油不计入缺失，也不出现在 matches 里', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '西红柿加盐', ['西红柿', '盐', '食用油']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const item = byTitle(res, '西红柿加盐');

    expect(item.matchKind).toBe('full');
    expect(item.matches.map((m) => m.name)).toEqual(['西红柿']);
    expect(item.missingIngredientNames).toEqual([]);
  });

  it('工具行（密封袋）既不算缺失也不算匹配', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '西红柿配密封袋', ['西红柿', '密封袋']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const item = byTitle(res, '西红柿配密封袋');

    expect(item.matchKind).toBe('full');
    expect(item.matches.map((m) => m.name)).toEqual(['西红柿']);
  });

  it('菜名里含调味品词不算调味品（盐焗鸡不是盐）', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '西红柿配盐焗鸡', ['西红柿', '盐焗鸡']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '西红柿配盐焗鸡').missingIngredientNames).toEqual(['盐焗鸡']);
  });
});

describe('库存件不合并：inventoryItemIds 保留具体批次', () => {
  it('同一食材的两件库存各自保留 id，数量不合并', async () => {
    const { deps } = await setup();
    const a = stock(deps, '西红柿', '2026-10-20');
    const b = stock(deps, '西红柿', '2026-10-25');
    recipe(deps, '用西红柿', ['西红柿']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const match = byTitle(res, '用西红柿').matches[0];

    expect(match?.inventoryItemIds).toEqual([a.id, b.id]);
    // 临期天数取最先到期的那一件。
    expect(match?.expiringInDays).toBe(6);
  });

  it('数量归零的商品不参与匹配（listPositive 只给正数）', async () => {
    const { deps } = await setup();
    const item = stock(deps, '西红柿');
    deps.db.prepare('UPDATE inventory_items SET quantity = 0 WHERE id = ?').run(item.id);
    recipe(deps, '用西红柿', ['西红柿']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '用西红柿').matchKind).toBe('partial');
    expect(byTitle(res, '用西红柿').matches[0]?.hasStock).toBe(false);
  });
});

describe('「最近做过」标记：只加标识，不改排序、不隐藏', () => {
  it('没有扣减事件时恒为 null（M3 只读这条路径）', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '用西红柿', ['西红柿']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '用西红柿').recentlyCooked).toBeNull();
  });

  it('14 天内的有效扣减事件 → 有标记，expiresAt 恰为扣减时间 + 14 天', async () => {
    const { db, deps } = await setup();
    stock(deps, '西红柿');
    const record = recipe(deps, '用西红柿', ['西红柿']);
    const cookedAt = '2026-10-10T08:00:00.000Z'; // 4 天前
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, status, occurred_at)
       VALUES (?, ?, 'applied', ?)`,
    ).run('ev-1', record.id, cookedAt);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '用西红柿').recentlyCooked).toEqual({
      expiresAt: '2026-10-24T08:00:00.000Z',
    });
  });

  it('恰好 14 天前做的不算「最近做过」（边界取开区间）', async () => {
    const { db, deps } = await setup();
    stock(deps, '西红柿');
    const record = recipe(deps, '用西红柿', ['西红柿']);
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, status, occurred_at)
       VALUES (?, ?, 'applied', ?)`,
    ).run('ev-1', record.id, '2026-09-30T08:00:00.000Z'); // 恰好 14 天

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '用西红柿').recentlyCooked).toBeNull();
  });

  it('被撤销的扣减事件不再产生标记', async () => {
    const { db, deps } = await setup();
    stock(deps, '西红柿');
    const record = recipe(deps, '用西红柿', ['西红柿']);
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, status, occurred_at)
       VALUES ('ev-1', ?, 'undone', '2026-10-10T08:00:00.000Z')`,
    ).run(record.id);
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, status, reverses_event_id, occurred_at)
       VALUES ('ev-2', ?, 'undone', 'ev-1', '2026-10-11T08:00:00.000Z')`,
    ).run(record.id);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(byTitle(res, '用西红柿').recentlyCooked).toBeNull();
  });

  it('标记不改变排序：最近做过的完整匹配仍然排在部分匹配之前', async () => {
    const { db, deps } = await setup();
    stock(deps, '西红柿', '2026-10-15');
    stock(deps, '鸡蛋', '2026-11-30');
    const partial = recipe(deps, '部分匹配', ['西红柿', '豆腐']);
    recipe(deps, '完整匹配', ['西红柿', '鸡蛋']);
    db.prepare(
      `INSERT INTO consumption_events (id, recipe_id, status, occurred_at)
       VALUES ('ev-1', ?, 'applied', '2026-10-13T08:00:00.000Z')`,
    ).run(partial.id);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    // 有标记的「部分匹配」没有因此被提到前面，也没有被隐藏。
    expect(titles(res)).toEqual(['完整匹配', '部分匹配']);
    expect(byTitle(res, '部分匹配').recentlyCooked).not.toBeNull();
  });
});

describe('响应形状', () => {
  it('partial 表示结果里存在部分匹配项', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    stock(deps, '鸡蛋');
    recipe(deps, '全有', ['西红柿']);
    recipe(deps, '缺一样', ['豆腐']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(res.partial).toBe(true);
  });

  it('全部完整匹配时 partial 为 false', async () => {
    const { deps } = await setup();
    stock(deps, '西红柿');
    recipe(deps, '全有', ['西红柿']);

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });

    expect(res.partial).toBe(false);
  });

  it('DTO 里的原料用量原样带出，不做单位换算', async () => {
    const { deps } = await setup();
    writeRecipe(deps, {
      title: '带用量的菜',
      provider: 'manual',
      attributionText: '测试',
      license: 'self-authored',
      ingredients: [{ name: '西红柿', rawText: '西红柿 1 个（约 180g）', sourceQuantity: 1, sourceUnit: '个' }],
      steps: ['做'],
    });

    const res = recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] });
    const ingredient = byTitle(res, '带用量的菜').recipe.ingredients[0];

    expect(ingredient).toMatchObject({
      rawText: '西红柿 1 个（约 180g）',
      sourceQuantity: 1,
      sourceUnit: '个',
    });
  });
});

describe('推荐只读当前库存，不重放历史事件', () => {
  it('手动更正库存后立刻反映到推荐（不需要重算事件）', async () => {
    const { db, deps } = await setup();
    const item = stock(deps, '西红柿');
    recipe(deps, '用西红柿', ['西红柿']);

    expect(
      byTitle(recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] }), '用西红柿')
        .matchKind,
    ).toBe('full');

    // 手动归零：直接 UPDATE，不产生事件（design.md §4.1 不变量 1）。
    db.prepare('UPDATE inventory_items SET quantity = 0 WHERE id = ?').run(item.id);

    expect(
      byTitle(recommend.recommend(deps, { mode: 'expiring', ingredientIds: [] }), '用西红柿')
        .matchKind,
    ).toBe('partial');
  });
});
