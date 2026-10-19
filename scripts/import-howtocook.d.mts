/**
 * `scripts/import-howtocook.mjs` 的类型声明。
 *
 * 脚本是纯 Node ESM（`.mjs`），不在任何 tsconfig 项目内；测试用这份声明拿到
 * 类型，而不需要打开 `allowJs`。改动脚本导出时同步更新这里。
 */

export type ParsedIngredient = {
  name: string;
  rawText: string;
  sourceQuantity: number | null;
  sourceUnit: string | null;
  isTool: boolean;
};

export type ParsedRecipe = {
  title: string;
  category: string | null;
  summary: string | null;
  provider: 'howtocook';
  sourceId: string;
  sourceUrl: string | null;
  attributionText: string;
  license: string;
  imageUrl: null;
  ingredients: ParsedIngredient[];
  steps: string[];
};

export type RecipeMeta = {
  sourceId?: string;
  sourceUrl?: string | null;
  category?: string | null;
};

export type RecipeOutput = {
  _meta: {
    sourceRepo: string;
    sourceCommit: string;
    license: string;
    recipeCount: number;
  };
  recipes: ParsedRecipe[];
};

export const SOURCE_REPO: string;
export const SOURCE_COMMIT: string;
export const LICENSE: string;
export const ATTRIBUTION: string;

export function isKitchenTool(rawName: string): boolean;
export function stripAnnotations(raw: string): string;

export function convertChineseNumber(text: string): number | null;

export function parseQuantityText(text: string): {
  quantity: number | null;
  unit: string | null;
};

export function parseCalculationLine(line: string): {
  name: string;
  quantity: number | null;
  unit: string | null;
  rawText: string;
} | null;

export function listItems(lines: string[]): string[];

export function parseSteps(lines: string[]): string[];

export function parseRecipe(markdown: string, meta?: RecipeMeta): ParsedRecipe;

export function buildRecipes(sourceDir: string, commit: string): ParsedRecipe[];

export function buildOutput(
  recipes: ParsedRecipe[],
  meta: { commit: string },
): RecipeOutput;

export function countStats(recipes: ParsedRecipe[]): {
  recipeCount: number;
  toolLines: number;
  unparsedLines: number;
};
