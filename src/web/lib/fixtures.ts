import type {
  ConsumptionEvent,
  Ingredient,
  InventoryItem,
  Recipe,
} from '../../shared/types';

/**
 * mock 用的种子数据。**只有 `mock.ts` 可以 import 这个文件**，
 * 让它能被 live 构建 tree-shake 掉。
 *
 * 日期在 seed 时按「今天」动态计算，保证任何时候打开原型都能看到
 * 已过期、临期、还很远、无到期日四个分支——这不是客户端做过期判断
 * （那属于数据层职责），只是种子数据贴着展示意图生成。
 */

/** 今天的 UTC 零点，之后的日期运算都以它为基准。 */
function utcMidnight(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** 相对今天 `days` 天的日历日期（`YYYY-MM-DD`，string 比较即时间顺序）。 */
function isoDateIn(days: number): string {
  return new Date(utcMidnight() + days * 86_400_000).toISOString().slice(0, 10);
}

/** 相对今天 `days` 天前的完整时间戳（事件发生时间）。 */
function isoStampDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

// ---------- 规范化食材目录（含库存外食材，供手动多选） ----------

export function seedIngredients(): Ingredient[] {
  return [
    { id: 'ing-tomato', name: '番茄', defaultUnit: '个' },
    { id: 'ing-egg', name: '鸡蛋', defaultUnit: '个' },
    { id: 'ing-scallion', name: '葱', defaultUnit: '把' },
    { id: 'ing-broccoli', name: '西兰花', defaultUnit: '颗' },
    { id: 'ing-garlic', name: '蒜', defaultUnit: '头' },
    { id: 'ing-potato', name: '土豆', defaultUnit: '个' },
    { id: 'ing-green-pepper', name: '青椒', defaultUnit: '个' },
    { id: 'ing-noodles', name: '面条', defaultUnit: '把' },
    { id: 'ing-beef', name: '牛腩', defaultUnit: '克' },
    { id: 'ing-pork-belly', name: '五花肉', defaultUnit: '克' },
    { id: 'ing-tofu', name: '豆腐', defaultUnit: '盒' },
    { id: 'ing-vinegar', name: '醋', defaultUnit: '瓶' },
  ];
}

// ---------- 库存 ----------

export function seedInventory(): InventoryItem[] {
  const createdAt = isoStampDaysAgo(6);
  return [
    {
      id: 'inv-milk',
      displayName: '全脂牛奶',
      ingredientId: null,
      quantity: 1,
      unit: '盒',
      productionDate: isoDateIn(-22),
      expiryDate: isoDateIn(-2),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-broccoli',
      displayName: '西兰花',
      ingredientId: 'ing-broccoli',
      quantity: 1,
      unit: '颗',
      productionDate: null,
      expiryDate: isoDateIn(1),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-tomato',
      displayName: '番茄',
      ingredientId: 'ing-tomato',
      quantity: 5,
      unit: '个',
      productionDate: null,
      expiryDate: isoDateIn(2),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-egg',
      displayName: '鸡蛋',
      ingredientId: 'ing-egg',
      quantity: 6,
      unit: '个',
      productionDate: null,
      expiryDate: null,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-scallion',
      displayName: '小葱',
      ingredientId: 'ing-scallion',
      quantity: 1,
      unit: '把',
      productionDate: null,
      expiryDate: isoDateIn(4),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-garlic',
      displayName: '大蒜',
      ingredientId: 'ing-garlic',
      quantity: 3,
      unit: '头',
      productionDate: null,
      expiryDate: isoDateIn(30),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-potato',
      displayName: '土豆',
      ingredientId: 'ing-potato',
      quantity: 4,
      unit: '个',
      productionDate: null,
      expiryDate: isoDateIn(5),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'inv-vinegar',
      displayName: '陈醋',
      ingredientId: 'ing-vinegar',
      quantity: 1,
      unit: '瓶',
      productionDate: null,
      expiryDate: null,
      createdAt,
      updatedAt: createdAt,
    },
    {
      // 数量为 0：从当前列表隐藏，但历史仍引用它。
      id: 'inv-tofu',
      displayName: '嫩豆腐',
      ingredientId: 'ing-tofu',
      quantity: 0,
      unit: '盒',
      productionDate: null,
      expiryDate: isoDateIn(3),
      createdAt,
      updatedAt: isoStampDaysAgo(1),
    },
  ];
}

// ---------- 菜谱（原创自有内容，占位 URL/署名在接入真实内容前保持无效域名） ----------

export function seedRecipes(): Recipe[] {
  return [
    {
      id: 'recipe-garlic-broccoli',
      source: {
        provider: 'local',
        sourceId: 'recipe-garlic-broccoli',
        title: '蒜蓉西兰花',
        url: 'https://example.invalid/recipes/garlic-broccoli',
        attributionText: '原创菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '西兰花 1 颗', ingredientId: 'ing-broccoli', sourceQuantity: 1, sourceUnit: '颗' },
        { rawText: '蒜 3 瓣', ingredientId: 'ing-garlic', sourceQuantity: 3, sourceUnit: '瓣' },
        { rawText: '盐 适量', ingredientId: null, sourceQuantity: null, sourceUnit: null },
      ],
      steps: [
        { index: 1, text: '西兰花掰小朵，淡盐水浸泡后冲洗沥干。' },
        { index: 2, text: '水开后焯 1 分钟，捞出过凉备用。' },
        { index: 3, text: '热锅下油，小火煸香蒜末。' },
        { index: 4, text: '下西兰花大火翻炒，加盐调味出锅。' },
      ],
    },
    {
      id: 'recipe-tomato-egg',
      source: {
        provider: 'local',
        sourceId: 'recipe-tomato-egg',
        title: '番茄炒蛋',
        url: 'https://example.invalid/recipes/tomato-egg',
        attributionText: '原创菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '番茄 2 个', ingredientId: 'ing-tomato', sourceQuantity: 2, sourceUnit: '个' },
        { rawText: '鸡蛋 3 个', ingredientId: 'ing-egg', sourceQuantity: 3, sourceUnit: '个' },
        { rawText: '葱 1 根', ingredientId: 'ing-scallion', sourceQuantity: 1, sourceUnit: '根' },
        { rawText: '盐 适量', ingredientId: null, sourceQuantity: null, sourceUnit: null },
      ],
      steps: [
        { index: 1, text: '番茄去蒂切块，鸡蛋打散加少许盐。' },
        { index: 2, text: '热锅下油，鸡蛋炒至凝固盛出。' },
        { index: 3, text: '下番茄炒出汁，加少许糖和盐。' },
        { index: 4, text: '倒回鸡蛋翻炒均匀，撒葱花出锅。' },
      ],
    },
    {
      id: 'recipe-tomato-noodle',
      source: {
        provider: 'local',
        sourceId: 'recipe-tomato-noodle',
        title: '番茄鸡蛋面',
        url: 'https://example.invalid/recipes/tomato-noodle',
        attributionText: '原创菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '番茄 1 个', ingredientId: 'ing-tomato', sourceQuantity: 1, sourceUnit: '个' },
        { rawText: '鸡蛋 2 个', ingredientId: 'ing-egg', sourceQuantity: 2, sourceUnit: '个' },
        { rawText: '面条 150 克', ingredientId: 'ing-noodles', sourceQuantity: 150, sourceUnit: '克' },
      ],
      steps: [
        { index: 1, text: '番茄去皮切块，鸡蛋打散炒熟盛出。' },
        { index: 2, text: '番茄炒出浓汁，加水煮开。' },
        { index: 3, text: '下面条煮至八成熟，倒入鸡蛋。' },
        { index: 4, text: '加盐调味，煮到面条合适软硬即可。' },
      ],
    },
    {
      id: 'recipe-pepper-potato',
      source: {
        provider: 'local',
        sourceId: 'recipe-pepper-potato',
        title: '青椒土豆丝',
        url: 'https://example.invalid/recipes/pepper-potato',
        attributionText: '原创菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '土豆 2 个', ingredientId: 'ing-potato', sourceQuantity: 2, sourceUnit: '个' },
        { rawText: '青椒 2 个', ingredientId: 'ing-green-pepper', sourceQuantity: 2, sourceUnit: '个' },
        { rawText: '醋 1 勺', ingredientId: 'ing-vinegar', sourceQuantity: 1, sourceUnit: '勺' },
        { rawText: '盐 适量', ingredientId: null, sourceQuantity: null, sourceUnit: null },
      ],
      steps: [
        { index: 1, text: '土豆去皮切丝，清水浸泡去淀粉。' },
        { index: 2, text: '青椒去籽切丝。' },
        { index: 3, text: '热锅下油，土豆丝大火快炒 2 分钟。' },
        { index: 4, text: '下青椒丝，沿锅边淋醋，加盐炒匀出锅。' },
      ],
    },
    {
      id: 'recipe-tomato-beef',
      source: {
        provider: 'local',
        sourceId: 'recipe-tomato-beef',
        title: '番茄牛腩',
        url: 'https://example.invalid/recipes/tomato-beef',
        attributionText: '原创菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '牛腩 500 克', ingredientId: 'ing-beef', sourceQuantity: 500, sourceUnit: '克' },
        { rawText: '番茄 2 个', ingredientId: 'ing-tomato', sourceQuantity: 2, sourceUnit: '个' },
        { rawText: '葱 1 根', ingredientId: 'ing-scallion', sourceQuantity: 1, sourceUnit: '根' },
      ],
      steps: [
        { index: 1, text: '牛腩切块冷水下锅，焯去血沫捞出。' },
        { index: 2, text: '番茄去皮切块，炒出浓汁。' },
        { index: 3, text: '下牛腩翻炒，加热水没过，小火炖 90 分钟。' },
        { index: 4, text: '加盐调味，收汁至浓稠即可。' },
      ],
    },
  ];
}

// ---------- 扣减 / 撤销历史 ----------
// 三条记录构成一对「扣减 + 撤销」和一条生效扣减：
// - evt-1：两天前做番茄炒蛋的扣减（生效 → 「最近做过」标记，14 天内）；
// - evt-2：五天前做过蒜蓉西兰花，evt-3 在四天前撤销 → 标记同步取消。
// 库存种子数量是这些事件之后的「当前值」。

export function seedConsumptionEvents(): ConsumptionEvent[] {
  return [
    {
      id: 'evt-1',
      recipeId: 'recipe-tomato-egg',
      recipeTitle: '番茄炒蛋',
      status: 'applied',
      items: [
        { inventoryItemId: 'inv-tomato', quantity: 2, unit: '个' },
        { inventoryItemId: 'inv-egg', quantity: 3, unit: '个' },
      ],
      reversesEventId: null,
      occurredAt: isoStampDaysAgo(2),
    },
    {
      id: 'evt-2',
      recipeId: 'recipe-garlic-broccoli',
      recipeTitle: '蒜蓉西兰花',
      status: 'applied',
      items: [{ inventoryItemId: 'inv-broccoli', quantity: 1, unit: '颗' }],
      reversesEventId: null,
      occurredAt: isoStampDaysAgo(5),
    },
    {
      id: 'evt-3',
      recipeId: 'recipe-garlic-broccoli',
      recipeTitle: '蒜蓉西兰花',
      status: 'undone',
      items: [{ inventoryItemId: 'inv-broccoli', quantity: 1, unit: '颗' }],
      reversesEventId: 'evt-2',
      occurredAt: isoStampDaysAgo(4),
    },
  ];
}
