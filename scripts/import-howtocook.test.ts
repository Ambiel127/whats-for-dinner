import { describe, expect, it } from 'vitest';
import {
  convertChineseNumber,
  countStats,
  isKitchenTool,
  parseCalculationLine,
  parseQuantityText,
  parseRecipe,
  parseSteps,
  stripAnnotations,
} from './import-howtocook.mjs';

/**
 * HowToCook 解析器单测。**只用 fixture 字符串，不依赖 HowToCook 仓库存在**
 * （`design.md` §9：「解析器单测用少量 fixture Markdown 验证」）。
 */

const FIXTURE = `# 西红柿炒鸡蛋的做法

一道酸甜开胃的家常菜肴，鸡蛋提供优质蛋白质。

预估烹饪难度：★★

预估卡路里：252 大卡

## 必备原料和工具

* 西红柿
- 鸡蛋
+ 密封袋
* 量杯
* 厨房秤（可选）
* 锅巴
* 神秘调料

## 计算

* 西红柿 = 1 个（约 180g） * 份数
* 鸡蛋 = 1.5 个 * 份数
* 香叶 = 两片
* 大葱 半根
* 白糖 6-15 g
* 神秘调料 少许

## 操作

1. 西红柿洗净
2. 打鸡蛋

  - 加一点盐

3. 下锅翻炒

## 附加内容

这是背景知识，不是烹饪步骤。
`;

describe('parseQuantityText', () => {
  it.each([
    ['1 个（约 180g）', 1, '个'],
    ['6-15 g', 6, 'g'],
    ['两片', 2, '片'],
    ['半根', 0.5, '根'],
    ['大约三斤', 3, '斤'],
    ['100ml', 100, 'ml'],
    ['1.5 个', 1.5, '个'],
  ])('%s → %s %s', (text, quantity, unit) => {
    expect(parseQuantityText(text)).toEqual({ quantity, unit });
  });

  it('无法解析的文本返回 null/null（不猜）', () => {
    expect(parseQuantityText('少许')).toEqual({ quantity: null, unit: null });
    expect(parseQuantityText('个人口味')).toEqual({ quantity: null, unit: null });
  });
});

describe('convertChineseNumber', () => {
  it.each([
    ['一', 1],
    ['两', 2],
    ['半', 0.5],
    ['十', 10],
    ['十二', 12],
    ['二十', 20],
    ['二十五', 25],
  ])('%s → %s', (text, expected) => {
    expect(convertChineseNumber(text)).toBe(expected);
  });

  it('非数字返回 null', () => {
    expect(convertChineseNumber('少许')).toBeNull();
  });
});

describe('parseCalculationLine', () => {
  it('解析 `名称 = 数量 单位`（含 * 份数）', () => {
    expect(parseCalculationLine('* 西红柿 = 1 个（约 180g） * 份数')).toEqual({
      name: '西红柿',
      quantity: 1,
      unit: '个',
      rawText: '* 西红柿 = 1 个（约 180g） * 份数',
    });
  });

  it('解析 `名称 数量 单位`（没有等号）', () => {
    expect(parseCalculationLine('- 鳝丝 400 g')).toMatchObject({
      name: '鳝丝',
      quantity: 400,
      unit: 'g',
    });
  });

  it('解析中文数字与范围值', () => {
    expect(parseCalculationLine('- 香叶 = 两片')).toMatchObject({ name: '香叶', quantity: 2, unit: '片' });
    expect(parseCalculationLine('- 大葱 半根')).toMatchObject({ name: '大葱', quantity: 0.5, unit: '根' });
    expect(parseCalculationLine('- 白糖 6-15 g')).toMatchObject({ name: '白糖', quantity: 6, unit: 'g' });
  });

  it('解析失败时保留 rawText、数量置 null（不丢数据）', () => {
    expect(parseCalculationLine('* 神秘调料 少许')).toEqual({
      name: '神秘调料 少许',
      quantity: null,
      unit: null,
      rawText: '* 神秘调料 少许',
    });
  });

  it('括号内的冒号不是名称分隔符', () => {
    expect(parseCalculationLine('- 海鲜酱 15 g（替代：蚝油 12 g）')).toMatchObject({
      name: '海鲜酱',
      quantity: 15,
      unit: 'g',
    });
  });

  it('非列表行返回 null', () => {
    expect(parseCalculationLine('每次制作前需要确定计划做几份')).toBeNull();
  });

  // 回归：`八角`/`十三香`/`三文鱼` 这类菜名以中文数字开头。若先试
  // 「数量在前」分支，`八角 4g` 会被切成名称 `4g`、数量 8、单位 `角`。
  it('菜名以中文数字开头时不被当成数量（八角 / 十三香）', () => {
    expect(parseCalculationLine('- 八角 4g（约 2 颗）')).toMatchObject({
      name: '八角',
      quantity: 4,
      unit: 'g',
    });
    expect(parseCalculationLine('- 十三香 5 克')).toMatchObject({
      name: '十三香',
      quantity: 5,
      unit: '克',
    });
    // `五` 也是中文数字，但前面那段 `20-30g` 是纯用量，不是名称。
    expect(parseCalculationLine('- 20-30g 五花肉')).toMatchObject({
      name: '五花肉',
      quantity: 20,
      unit: 'g',
    });
  });

  // 回归：`125ml 淡奶油` 曾被非贪婪正则切成名称 `1`、数量 `25`。
  it('数量在前的行解析出真正的名称（125ml 淡奶油）', () => {
    expect(parseCalculationLine('- 125ml 淡奶油')).toMatchObject({
      name: '淡奶油',
      quantity: 125,
      unit: 'ml',
    });
  });

  it('名称里带数字不被误剥（1 : 1 蔗糖糖浆 / 1 汤匙）', () => {
    // `1` 后面不是单位，不能剥。
    expect(parseCalculationLine('- 1 : 1 蔗糖糖浆 10 克')).toMatchObject({
      name: '1 : 1 蔗糖糖浆',
      quantity: 10,
      unit: '克',
    });
    // `汤匙` 是单位但后面没剩名字，剥了会得到空名，所以保持原样。
    expect(parseCalculationLine('- 1 汤匙 = 15ml')).toMatchObject({ name: '1 汤匙' });
  });

  it('剥掉名称前缀的用量与未闭合括号（1 颗 油麦菜（约 200g） * 份数）', () => {
    expect(parseCalculationLine('* 1 颗 油麦菜（约 200g） * 份数')).toMatchObject({
      name: '油麦菜',
      quantity: 200,
      unit: 'g',
    });
  });
});

describe('parseSteps', () => {
  it('有序列表 → 步骤，缩进子项合并进父步骤', () => {
    expect(parseSteps(['1. 西红柿洗净', '2. 打鸡蛋', '', '  - 加一点盐', '3. 下锅翻炒'])).toEqual([
      '西红柿洗净',
      '打鸡蛋\n加一点盐',
      '下锅翻炒',
    ]);
  });
});

describe('isKitchenTool', () => {
  it('厨具词根后缀命中', () => {
    expect(isKitchenTool('密封袋')).toBe(true);
    expect(isKitchenTool('量杯')).toBe(true);
    expect(isKitchenTool('厨房秤（可选）')).toBe(true);
    expect(isKitchenTool('擀面杖')).toBe(true);
    expect(isKitchenTool('筷子')).toBe(true);
  });

  it('以词根结尾的食材不误判（后缀匹配而非包含匹配）', () => {
    expect(isKitchenTool('锅巴')).toBe(false);
    expect(isKitchenTool('刀鱼')).toBe(false);
    expect(isKitchenTool('板栗')).toBe(false);
    expect(isKitchenTool('布丁')).toBe(false);
    expect(isKitchenTool('叉烧')).toBe(false);
    expect(isKitchenTool('西红柿')).toBe(false);
  });
});

describe('stripAnnotations', () => {
  it('去掉全角/半角括号注解', () => {
    expect(stripAnnotations('糖（可选）')).toBe('糖');
    expect(stripAnnotations('厨房秤(可选)')).toBe('厨房秤');
    expect(stripAnnotations('咖喱块（推介乐惠蟹黄咖喱）')).toBe('咖喱块');
  });
});

describe('parseRecipe', () => {
  const recipe = parseRecipe(FIXTURE, {
    sourceId: 'vegetable_dish/西红柿炒鸡蛋',
    sourceUrl: 'https://example.invalid/西红柿炒鸡蛋.md',
    category: 'vegetable_dish',
  });

  it('标题去掉「的做法」后缀', () => {
    expect(recipe.title).toBe('西红柿炒鸡蛋');
  });

  it('简介保留首段描述，不含预估元数据行', () => {
    expect(recipe.summary).toContain('酸甜开胃');
    expect(recipe.summary).not.toContain('预估');
  });

  it('三种列表符号都被识别', () => {
    const names = recipe.ingredients.map((ing) => ing.name);
    expect(names).toEqual(
      expect.arrayContaining(['西红柿', '鸡蛋', '密封袋', '量杯', '厨房秤', '锅巴']),
    );
  });

  it('工具行标记 isTool，食材行不标记', () => {
    const byName = new Map(recipe.ingredients.map((ing) => [ing.name, ing]));
    expect(byName.get('密封袋')?.isTool).toBe(true);
    expect(byName.get('量杯')?.isTool).toBe(true);
    expect(byName.get('厨房秤')?.isTool).toBe(true);
    expect(byName.get('锅巴')?.isTool).toBe(false);
    expect(byName.get('西红柿')?.isTool).toBe(false);
  });

  it('计算章节的用量挂到对应原料上', () => {
    const byName = new Map(recipe.ingredients.map((ing) => [ing.name, ing]));
    expect(byName.get('西红柿')).toMatchObject({ sourceQuantity: 1, sourceUnit: '个' });
    expect(byName.get('鸡蛋')).toMatchObject({ sourceQuantity: 1.5, sourceUnit: '个' });
    expect(byName.get('香叶')).toMatchObject({ sourceQuantity: 2, sourceUnit: '片' });
    expect(byName.get('大葱')).toMatchObject({ sourceQuantity: 0.5, sourceUnit: '根' });
    expect(byName.get('白糖')).toMatchObject({ sourceQuantity: 6, sourceUnit: 'g' });
  });

  it('解析失败的计算行以 rawText 保留、数量为 null', () => {
    const mystery = recipe.ingredients.find((ing) => ing.name === '神秘调料');
    expect(mystery).toMatchObject({ sourceQuantity: null, sourceUnit: null });
    expect(mystery?.rawText).toBe('* 神秘调料 少许');
  });

  it('操作章节的有序列表 → 步骤，附加内容被丢弃', () => {
    expect(recipe.steps).toEqual(['西红柿洗净', '打鸡蛋\n加一点盐', '下锅翻炒']);
    expect(recipe.steps.join('')).not.toContain('背景知识');
  });

  it('图片一律为 null，授权为 Unlicense', () => {
    expect(recipe.imageUrl).toBeNull();
    expect(recipe.license).toBe('Unlicense');
    expect(recipe.provider).toBe('howtocook');
  });
});

describe('parseRecipe 原料清单的边缘行', () => {
  function ingredientsOf(section: string) {
    const md = `# 测试菜的做法\n\n## 必备原料和工具\n\n${section}\n\n## 计算\n\n## 操作\n\n1. 做\n`;
    return parseRecipe(md, { sourceId: 'x' }).ingredients;
  }

  // 回归：`（那个…可以来点蓝莓）` 剥掉括号后是空名，而 schema 要求 name 非空——
  // 空名会让整道菜在导入时被拒，372 道菜里就少一道。
  it('剥完括号变空的行保留原文，而不是产生空名', () => {
    const items = ingredientsOf('- （那个，有摆盘需求的话，可以来点蓝莓）');
    expect(items).toHaveLength(1);
    expect(items[0]?.name).not.toBe('');
    expect(items[0]?.name).toContain('蓝莓');
  });

  it('原料清单里内嵌的用量被剥掉（1 袋半成品薯条 → 半成品薯条）', () => {
    const names = ingredientsOf('- 1 袋半成品薯条（推荐品牌麦肯）\n- 125ml 淡奶油').map(
      (ing) => ing.name,
    );
    expect(names).toEqual(['半成品薯条', '淡奶油']);
  });
});

describe('countStats', () => {
  it('统计菜谱数、工具行数与未解析用量行数', () => {
    const recipe = parseRecipe(FIXTURE, { sourceId: 'x' });
    const stats = countStats([recipe]);
    expect(stats.recipeCount).toBe(1);
    expect(stats.toolLines).toBe(3); // 密封袋 / 量杯 / 厨房秤
    expect(stats.unparsedLines).toBeGreaterThanOrEqual(4); // 3 个工具 + 神秘调料
  });
});
