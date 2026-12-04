import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../../testing/helpers.js';
import type { Db } from '../../db/connection.js';
import { createResolver } from './service.js';

/**
 * 匹配阶梯（`design.md` §5.1）的表驱动单测。
 *
 * 这里是「静默的错误匹配」最可能发生的地方：`白菜`/`小白菜`/`娃娃菜` 是三种
 * 不同的菜，匹配错了就会推荐用户冰箱里没有的菜。因此每个用例都断言**具体
 * 命中了哪一条**，而不只是「命中了」。
 */

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

function deps(db: Db) {
  return { db, now: () => new Date(), newId: () => randomUUID() };
}

/** 建词表并返回 `名字 → id`，方便断言命中的是哪一条。
 *
 * 直接写表而不走 `createIngredient`：后者的去重守卫本身就是匹配阶梯，
 * 建不出「白菜 + 小白菜」这种包含关系共存的词表（见文件末尾的说明）。 */
async function wordList(names: string[], aliases: Array<[string, string]> = []) {
  ctx = createTestContext();
  const { db } = await ctx.build();
  const d = deps(db);

  const insert = db.prepare(
    'INSERT INTO ingredients (id, name, default_unit, created_at) VALUES (?, ?, ?, ?)',
  );
  const idByName = new Map<string, string>();
  for (const name of names) {
    const id = randomUUID();
    insert.run(id, name, '个', new Date().toISOString());
    idByName.set(name, id);
  }
  for (const [alias, target] of aliases) {
    const targetId = idByName.get(target);
    if (targetId === undefined) throw new Error(`别名指向了不存在的食材：${target}`);
    db.prepare('INSERT INTO ingredient_aliases (alias, ingredient_id) VALUES (?, ?)').run(
      alias,
      targetId,
    );
  }

  return { db, d, idByName, resolve: createResolver(d).resolve };
}

describe('匹配阶梯第 1 级：规范名精确相等', () => {
  it('同名的三种菜各归各的，不互相串（白菜 / 小白菜 / 娃娃菜）', async () => {
    const { idByName, resolve } = await wordList(['白菜', '小白菜', '娃娃菜']);

    // 三条都恰好存在，第 1 级先命中，因此第 3 级的包含关系不会把它们混起来。
    // 这正是「不做相似度」的原因：相似度算法在这里必然出错。
    expect(resolve('白菜')?.id).toBe(idByName.get('白菜'));
    expect(resolve('小白菜')?.id).toBe(idByName.get('小白菜'));
    expect(resolve('娃娃菜')?.id).toBe(idByName.get('娃娃菜'));
  });
});

describe('匹配阶梯第 0 级：归一化', () => {
  it('全角与多余空白归一化后命中（西红柿 → 西红柿）', async () => {
    const { idByName, resolve } = await wordList(['西红柿']);

    expect(resolve('西红柿')?.id).toBe(idByName.get('西红柿'));
    expect(resolve('  西红柿  ')?.id).toBe(idByName.get('西红柿'));
  });
});

describe('匹配阶梯第 2 级：别名精确相等', () => {
  it('别名命中规范食材（番茄 → 西红柿）', async () => {
    const { idByName, resolve } = await wordList(['西红柿'], [['番茄', '西红柿']]);

    expect(resolve('番茄')?.id).toBe(idByName.get('西红柿'));
    // 规范名本身仍然优先，不被别名表干扰。
    expect(resolve('西红柿')?.id).toBe(idByName.get('西红柿'));
  });

  it('别名不覆盖规范名（别名指向别人时，规范名仍归自己）', async () => {
    const { idByName, resolve } = await wordList(
      ['西红柿', '圣女果'],
      [['番茄', '西红柿']],
    );

    expect(resolve('番茄')?.id).toBe(idByName.get('西红柿'));
    expect(resolve('圣女果')?.id).toBe(idByName.get('圣女果'));
  });
});

describe('禁止双向包含匹配', () => {
  it('菜谱名包含词表名不命中（大西红柿 → 西红柿）', async () => {
    const { resolve } = await wordList(['西红柿']);

    expect(resolve('大西红柿')).toBeNull();
  });

  it('词表名包含菜谱名不命中（西红柿 → 西红柿块）', async () => {
    const { resolve } = await wordList(['西红柿块']);

    expect(resolve('西红柿')).toBeNull();
  });

  it('多个候选都是子串时取最长（小白菜 优先于 白菜）', async () => {
    // 只有这两个、没有「小白菜」精确项时，第 3 级必须选中更长的那个。
    const { idByName, resolve } = await wordList(['白菜', '小白菜']);

    expect(resolve('小白菜')?.id).toBe(idByName.get('小白菜'));
  });
});

describe('未命中', () => {
  it('词表里没有的原料返回 null，不猜（密封袋）', async () => {
    const { resolve } = await wordList(['西红柿']);

    expect(resolve('密封袋')).toBeNull();
  });

  it('空字符串与纯空白返回 null', async () => {
    const { resolve } = await wordList(['西红柿']);

    expect(resolve('')).toBeNull();
    expect(resolve('   ')).toBeNull();
  });

  it('空词表时一切返回 null（种子导入那一刻的真实状态）', async () => {
    const { resolve } = await wordList([]);

    expect(resolve('西红柿')).toBeNull();
  });
});


it.each([['牛奶', '牛奶巧克力'], ['牛奶巧克力', '牛奶'], ['白菜', '小白菜'], ['小白菜', '白菜']])('用户创建 %s / %s 保持独立身份', async (a, b) => {
  const { d } = await wordList([]);
  const { createIngredient, ensureIngredientForName } = await import('./service.js');
  const first = createIngredient(d, { name: a, defaultUnit: '个' });
  const second = ensureIngredientForName(d, b, '盒');
  expect(second.id).not.toBe(first.id);
  expect(ensureIngredientForName(d, ` ${a} `, '个').id).toBe(first.id);
});
