/**
 * 路由路径的唯一声明点。屏幕之间不手工拼字符串——
 * 一处改名，全站编译器报错。
 */
export const ROUTES = {
  login: '/login',
  home: '/',
  recommend: '/recommend',
  inventory: '/inventory',
  inventoryNew: '/inventory/new',
  history: '/history',
  profile: '/profile',
  ingredients: '/ingredients',
  recipeNew: '/recipes/new',
  recipeImport: '/recipes/import',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];

/** 菜谱详情（带路径参数，不放进静态 ROUTES 表）。 */
export const RECIPE_DETAIL_PATTERN = '/recipes/:id';
/** 扣减确认（菜谱详情的直接下级动作）。 */
export const CONSUME_CONFIRM_PATTERN = '/recipes/:id/consume';
/** 库存编辑（带路径参数，不放进静态 ROUTES 表）。 */
export const INVENTORY_EDIT_PATTERN = '/inventory/:id/edit';

export function recipeDetailPath(id: string): string {
  return `/recipes/${encodeURIComponent(id)}`;
}

export function consumeConfirmPath(id: string): string {
  return `/recipes/${encodeURIComponent(id)}/consume`;
}

export function inventoryEditPath(id: string): string {
  return `/inventory/${encodeURIComponent(id)}/edit`;
}
