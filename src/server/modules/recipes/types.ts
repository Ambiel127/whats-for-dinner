import type { RecipeSource, RecipeStep } from '../../../shared/schemas.js';

/**
 * 菜谱的内部形态。比 DTO 多一个 `isTool`（导入期分类，**不进 DTO**）与原料
 * 的 `name`（推荐匹配需要；DTO 只暴露 `rawText`/`ingredientId`）。
 *
 * 路由出站时用 `toRecipeDto` 映射为 `RecipeSchema`；推荐服务直接用内部形态，
 * 因此能在服务端过滤工具行，而不必把 `isTool` 泄露给前端。
 */
export type RecipeRecordIngredient = {
  rawText: string;
  name: string;
  ingredientId: string | null;
  sourceQuantity: number | null;
  sourceUnit: string | null;
  isTool: boolean;
};

export type RecipeRecord = {
  id: string;
  source: RecipeSource;
  imageUrl: string | null;
  ingredients: RecipeRecordIngredient[];
  steps: RecipeStep[];
};
