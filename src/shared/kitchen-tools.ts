/**
 * 厨具词表（纯函数，无 I/O）。
 *
 * HowToCook 的 `## 必备原料和工具` 把工具和食材混在一起（实测 2634 行中 171 行
 * 是工具，占 6.5%）。这些行**展示但不参与推荐匹配**——把「密封袋」当成库存食材
 * 去找，只会得到一堆假的「缺少食材」（`design.md` §3.3）。
 *
 * 判定用**后缀匹配**而非包含匹配：`密封袋`、`量杯`、`厨房秤` 以词根结尾；
 * 而 `锅巴`、`刀鱼`、`板栗`、`布丁`、`叉烧` 这些**食材**并不以词根结尾，
 * 包含匹配会把它们误判成工具，然后推荐出用户其实买得到的菜。
 *
 * 少数以 `子` 结尾的工具（筷子/勺子/夹子…）不在词根里，单列一份精确名单。
 */

/** 厨具词根。清洗后的名字以其中之一结尾即视为工具。 */
export const KITCHEN_TOOL_ROOTS = [
  '锅',
  '铲',
  '勺',
  '刀',
  '板',
  '碗',
  '盘',
  '盆',
  '刷',
  '筛',
  '秤',
  '杯',
  '纸',
  '袋',
  '膜',
  '机',
  '炉',
  '箱',
  '器',
  '具',
  '钳',
  '剪',
  '签',
  '叉',
  '盖',
  '屉',
  '杖',
  '针',
  '布',
  '套',
  '篮',
  '架',
  '垫',
  '罩',
  '壶',
  '瓶',
  '罐',
  '盒',
  '桶',
  '笼',
  '铛',
  '煲',
  '计',
  '网',
] as const;

/** 以 `子` 结尾、无法靠词根识别的工具全名。 */
export const KITCHEN_TOOL_WORDS = [
  '筷子',
  '勺子',
  '夹子',
  '叉子',
  '盘子',
  '杯子',
  '碟子',
  '罐子',
  '瓶子',
  '盖子',
  '盆子',
  '刀子',
  '铲子',
  '刷子',
  '筛子',
  '镊子',
  '漏网',
  '蒸笼',
] as const;

/** 去掉末尾/内部的括号注解：`糖（可选）` → `糖`，`厨房秤(可选)` → `厨房秤`。 */
export function stripAnnotations(raw: string): string {
  return raw
    .replace(/[（(][^（）()]*[）)]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 名字里的分隔符（`锡纸/油纸`、`盐、糖`），逐段判定。 */
const SEPARATORS = /[、,，/／]/;

/**
 * 这条「原料」是不是厨具。展示时保留，匹配时跳过。
 */
export function isKitchenTool(rawName: string): boolean {
  const cleaned = stripAnnotations(rawName);
  if (cleaned === '') return false;

  const parts = cleaned.split(SEPARATORS).map((part) => part.trim());
  return parts.some((part) => {
    if (part === '') return false;
    if ((KITCHEN_TOOL_WORDS as readonly string[]).includes(part)) return true;
    return KITCHEN_TOOL_ROOTS.some((root) => part.endsWith(root));
  });
}
