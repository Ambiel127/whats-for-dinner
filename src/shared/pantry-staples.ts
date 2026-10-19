/**
 * 基础调味品词表（纯函数，无 I/O）。
 *
 * 父 `prd.md` 规定「低价值调味品不要求精确扣减」。若把盐/糖/油/醋计入
 * `full` 判定，几乎没有任何菜谱能成为完整匹配——用户不会为了「今晚吃啥」
 * 去精确维护一袋盐的库存（`design.md` §6.3）。
 *
 * 这些原料**展示但不参与 full/partial 判定**：既不出现在 `matches`，
 * 也不计入 `missingIngredientNames`。菜谱本身仍完整展示它们。
 *
 * 用归一化后的**精确相等**判定，不做包含匹配：`盐焗鸡`、`糖醋排骨` 是菜名，
 * 不是调味品；只有名字本身就是调味品时才跳过。
 */

import { normalizeIngredientName } from './ingredient-names.js';
import { stripAnnotations } from './kitchen-tools.js';

/** 基础调味品（归一化后的规范名）。 */
export const PANTRY_STAPLES = [
  '盐',
  '食盐',
  '精盐',
  '糖',
  '白糖',
  '冰糖',
  '红糖',
  '砂糖',
  '油',
  '食用油',
  '植物油',
  '橄榄油',
  '香油',
  '芝麻油',
  '花生油',
  '菜籽油',
  '醋',
  '白醋',
  '陈醋',
  '香醋',
  '米醋',
  '生抽',
  '老抽',
  '酱油',
  '料酒',
  '黄酒',
  '蚝油',
  '味精',
  '鸡精',
  '胡椒粉',
  '白胡椒粉',
  '黑胡椒粉',
  '花椒',
  '花椒粉',
  '八角',
  '桂皮',
  '香叶',
  '干辣椒',
  '辣椒粉',
  '五香粉',
  '孜然',
  '孜然粉',
  '淀粉',
  '生粉',
  '玉米淀粉',
  '土豆淀粉',
  '红薯淀粉',
  '芝麻',
  '白芝麻',
  '黑芝麻',
  '番茄酱',
  '豆瓣酱',
  '甜面酱',
  '黄豆酱',
  '辣椒酱',
] as const;

const PANTRY_STAPLE_SET = new Set<string>(PANTRY_STAPLES);

/** 这条原料是不是基础调味品（展示但不参与匹配判定）。 */
export function isPantryStaple(rawName: string): boolean {
  return PANTRY_STAPLE_SET.has(normalizeIngredientName(stripAnnotations(rawName)));
}
