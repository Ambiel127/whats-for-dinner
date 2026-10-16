/**
 * 食材名称归一化（纯函数，无 I/O）。
 *
 * 归一化只解决「同一个名字的不同写法」：去掉首尾空白、全角转半角、折叠连续
 * 空白。它**不**做同义词（「番茄」/「西红柿」）、不做包含匹配、不做模糊相似度
 * ——前两者属于 M3 的别名表与包含匹配，后者永远不做。
 *
 * 为什么不做相似度：`白菜`、`小白菜`、`娃娃菜` 是三种不同的菜，任何相似度算法
 * 都会把它们混在一起，然后推荐出用户冰箱里没有的菜，而用户完全不知道为什么。
 * 静默的错误匹配比「缺少食材」这个诚实的答案糟糕得多（`design.md` §3）。
 *
 * 放在 `shared/` 而不是服务端：mock（默认开发模式）与后端必须用同一份实现，
 * 否则两者的匹配语义必然漂移。
 */

/** 全角 ASCII（U+FF01–U+FF5E）与半角（U+0021–U+007E）相差 0xFEE0。 */
const FULLWIDTH_OFFSET = 0xfee0;

const FULLWIDTH_ASCII = /[\uff01-\uff5e]/g;

/** JS 的 `\s` 已包含全角空格 U+3000 与不换行空格 U+00A0，无需另列。 */
const WHITESPACE_RUN = /\s+/g;

export function normalizeIngredientName(raw: string): string {
  return raw
    .replace(FULLWIDTH_ASCII, (ch) => String.fromCharCode(ch.charCodeAt(0) - FULLWIDTH_OFFSET))
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}
