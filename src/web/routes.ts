/**
 * 路由路径的唯一声明点。屏幕之间不手工拼字符串——
 * 一处改名，全站编译器报错。
 */
export const ROUTES = {
  login: '/login',
  home: '/',
  recommend: '/recommend',
  inventory: '/inventory',
  history: '/history',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];
