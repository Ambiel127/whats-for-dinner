import type { InventoryItem, Recipe } from '../../shared/types.js';

/**
 * mock 用的种子数据。**只有 `mock.ts` 可以 import 这个文件**，
 * 让它能被 live 构建 tree-shake 掉。
 *
 * 数据刻意覆盖到期日的四个分支：已过期、即将到期、还很远、没有到期日。
 */

export function seedInventory(): InventoryItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'inv-milk',
      displayName: '全脂牛奶',
      ingredientId: 'ing-milk',
      quantity: 1,
      unit: '盒',
      productionDate: '2026-09-20',
      expiryDate: '2026-10-12',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv-broccoli',
      displayName: '西兰花',
      ingredientId: 'ing-broccoli',
      quantity: 1,
      unit: '颗',
      productionDate: null,
      expiryDate: '2026-10-15',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv-tomato',
      displayName: '番茄',
      ingredientId: 'ing-tomato',
      quantity: 5,
      unit: '个',
      productionDate: null,
      expiryDate: '2026-10-16',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv-egg',
      displayName: '鸡蛋',
      ingredientId: 'ing-egg',
      quantity: 6,
      unit: '个',
      productionDate: null,
      expiryDate: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function seedRecipes(): Recipe[] {
  return [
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
        { rawText: '盐 适量', ingredientId: null, sourceQuantity: null, sourceUnit: null },
      ],
      steps: [
        { index: 1, text: '番茄去蒂切块，鸡蛋打散加少许盐。' },
        { index: 2, text: '热锅下油，鸡蛋炒至凝固盛出。' },
        { index: 3, text: '下番茄炒出汁，加少许糖和盐。' },
        { index: 4, text: '倒回鸡蛋翻炒均匀，撒葱花出锅。' },
      ],
    },
  ];
}
