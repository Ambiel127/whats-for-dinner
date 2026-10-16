import { describe, expect, it } from 'vitest';
import { normalizeIngredientName } from './ingredient-names.js';

/**
 * 纯函数表驱动测试。归一化只处理「同一个名字的不同写法」，
 * 不做同义词、不做包含、不做相似度——那些属于 M3 或永远不做。
 */
describe('normalizeIngredientName', () => {
  const cases: Array<[input: string, expected: string]> = [
    // 首尾空白
    ['  西兰花  ', '西兰花'],
    ['\t牛奶\n', '牛奶'],
    // 全角转半角（字母、数字、括号）
    ['ＡＢＣ', 'ABC'],
    ['１２３', '123'],
    ['牛奶（全脂）', '牛奶(全脂)'],
    // 全角空格与不换行空格折叠为单个半角空格
    ['牛　奶', '牛 奶'],
    ['牛\u00a0奶', '牛 奶'],
    // 连续空白折叠
    ['牛  奶', '牛 奶'],
    ['牛 \t 奶', '牛 奶'],
    // 中文不受影响
    ['娃娃菜', '娃娃菜'],
    // 空与纯空白
    ['', ''],
    ['   ', ''],
  ];

  for (const [input, expected] of cases) {
    it(`归一化 ${JSON.stringify(input)} → ${JSON.stringify(expected)}`, () => {
      expect(normalizeIngredientName(input)).toBe(expected);
    });
  }

  it('不把不同的菜混为一谈', () => {
    // 这三种菜互不相等——任何相似度算法都会错，所以这里根本不比较相似度。
    const names = ['白菜', '小白菜', '娃娃菜'].map(normalizeIngredientName);
    expect(new Set(names).size).toBe(3);
  });

  it('不做同义词映射', () => {
    expect(normalizeIngredientName('番茄')).not.toBe(normalizeIngredientName('西红柿'));
  });
});
