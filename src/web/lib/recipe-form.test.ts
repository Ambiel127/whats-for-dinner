import { describe, expect, it } from 'vitest';
import { parseIngredientLines, parseStepLines } from './recipe-form';

describe('parseIngredientLines', () => {
  it('解析「名称 数量 单位」，数量与单位可省', () => {
    expect(parseIngredientLines('番茄 2 个\n鸡蛋 3 个\n盐')).toEqual([
      { name: '番茄', rawText: '番茄 2 个', sourceQuantity: 2, sourceUnit: '个' },
      { name: '鸡蛋', rawText: '鸡蛋 3 个', sourceQuantity: 3, sourceUnit: '个' },
      // 没有数量：整行当名称，不猜。
      { name: '盐', rawText: '盐' },
    ]);
  });

  it('数量不是数字时整行当名称，不丢用户输入', () => {
    expect(parseIngredientLines('食用油 适量')).toEqual([
      { name: '食用油 适量', rawText: '食用油 适量' },
    ]);
  });

  it('忽略空行与首尾空白', () => {
    expect(parseIngredientLines('\n  番茄 2 个  \n\n')).toEqual([
      { name: '番茄', rawText: '番茄 2 个', sourceQuantity: 2, sourceUnit: '个' },
    ]);
  });

  it('保留原文，供「不同单位只作参考」展示', () => {
    const [first] = parseIngredientLines('五花肉 200 g');
    expect(first?.rawText).toBe('五花肉 200 g');
    expect(first?.sourceUnit).toBe('g');
  });
});

describe('parseStepLines', () => {
  it('一行一步，忽略空行', () => {
    expect(parseStepLines('切块\n\n  打散  \n翻炒')).toEqual(['切块', '打散', '翻炒']);
  });

  it('空文本得到空数组', () => {
    expect(parseStepLines('   \n\n')).toEqual([]);
  });
});
