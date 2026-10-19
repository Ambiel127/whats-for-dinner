#!/usr/bin/env node
// HowToCook（Anduin2017/HowToCook，The Unlicense）Markdown → 内置 JSON。
//
// 获取源仓库（不要 vendor 进本仓库，1.6M/373 文件是噪声）：
//   git clone https://github.com/Anduin2017/HowToCook.git vendor/HowToCook
//
// 运行（Node 22 原生类型剥离，可直接 import 共享的 .ts 词表）：
//   node scripts/import-howtocook.mjs --source vendor/HowToCook
//   node scripts/import-howtocook.mjs --source /tmp/htc --out src/server/data/recipes.json
//
// 产物进版本库，可审查、可 diff、可回滚；运行时零解析成本（design.md §3.2）。
//
// 解析规则基于 372 道菜的实测（design.md §3.2）：
//   - 章节固定：必备原料和工具 / 计算 / 操作 / 附加内容（附加内容丢弃）
//   - 列表符号三种都支持：- / * / +
//   - 计算行 `名称 = 数量 单位` 与 `名称 数量 单位` 两种形态
//   - 中文数字（两/半/十…）与范围值（6-15 g）容错
//   - 解析失败不丢数据：sourceQuantity/sourceUnit 置 null，rawText 保留原文
//   - 工具行标记 isTool（展示保留、匹配跳过）
//   - 图片一律 null（v1.0 不带图，字段保留）

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isKitchenTool, stripAnnotations } from '../src/shared/kitchen-tools.ts';
import { normalizeIngredientName } from '../src/shared/ingredient-names.ts';

export { isKitchenTool, stripAnnotations };

export const SOURCE_REPO = 'https://github.com/Anduin2017/HowToCook';
export const SOURCE_COMMIT = 'f6da4528c4cb55fe0fbb5c3db17d76202b9f6ad9';
export const LICENSE = 'Unlicense';
export const ATTRIBUTION = '来源：HowToCook（程序员做饭指南）· The Unlicense';

const SECTION_INGREDIENTS = '必备原料和工具';
const SECTION_CALCULATION = '计算';
const SECTION_STEPS = '操作';

// ---------- 中文数字 ----------

const CN_DIGITS = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const CN_UNITS = { 十: 10, 百: 100, 千: 1000 };

/** `两` → 2，`半` → 0.5，`十二` → 12，`二十五` → 25。无法解析返回 null。 */
export function convertChineseNumber(text) {
  if (text === '半') return 0.5;
  let section = 0;
  let number = 0;
  for (const ch of text) {
    if (ch in CN_DIGITS) {
      number = CN_DIGITS[ch];
    } else if (ch in CN_UNITS) {
      const unit = CN_UNITS[ch];
      if (number === 0) number = 1;
      section += number * unit;
      number = 0;
    } else {
      return null;
    }
  }
  return section + number;
}

// ---------- 数量 / 单位 ----------

/** 常见单位，按长度降序匹配，保证 `毫升` 不会被 `毫` 截断。 */
const UNITS = [
  '毫升',
  '千克',
  '公斤',
  '茶匙',
  '汤匙',
  '大匙',
  '小匙',
  '克',
  '斤',
  '两',
  '升',
  '个',
  '只',
  '片',
  '根',
  '瓣',
  '颗',
  '把',
  '勺',
  '碗',
  '条',
  '块',
  '段',
  '张',
  '袋',
  '盒',
  '瓶',
  '罐',
  '杯',
  '滴',
  '粒',
  '朵',
  '棵',
  '束',
  'ml',
  'mL',
  'ML',
  'kg',
  'KG',
  'g',
  'G',
  'L',
  'l',
  'oz',
  'lb',
  '%',
].sort((a, b) => b.length - a.length);

function extractUnit(rest) {
  const text = rest.trim();
  if (text === '') return null;
  for (const unit of UNITS) {
    if (text.startsWith(unit)) return unit;
  }
  const m = /^([a-zA-Z]+|[\u4e00-\u9fa5])/.exec(text);
  return m ? m[1] : null;
}

/**
 * 从一段用量文本解析数量、单位与剩余文本。
 * `1 个（约 180g）` → {1, 个, ''}；`6-15 g` → {6, g, ''}；`两片` → {2, 片, ''}；
 * `半根` → {0.5, 根, ''}；`大约三斤` → {3, 斤, ''}；`3 个鸡蛋` → {3, 个, '鸡蛋'}；
 * 无法解析 → {null, null, 原文}。
 */
function parseQuantityWithRest(text) {
  let s = String(text).trim();
  s = s.replace(/[（(][^（）()]*[）)]/g, ' ').trim();
  s = s.replace(/^(大约|大概|约|近)\s*/, '');
  s = s.replace(/[。；;，,、]+$/g, '').trim();
  if (s === '') return { quantity: null, unit: null, rest: '' };

  const range = /^([0-9]+(?:\.[0-9]+)?)(?:\s*[-~～至到]\s*([0-9]+(?:\.[0-9]+)?))?/.exec(s);
  if (range) {
    const first = Number(range[1]);
    const quantity = range[2] === undefined ? first : Math.min(first, Number(range[2]));
    return { quantity, ...splitUnit(s.slice(range[0].length)) };
  }

  const cn = /^([一二三四五六七八九十两半]+)/.exec(s);
  if (cn) {
    const quantity = convertChineseNumber(cn[1]);
    if (quantity !== null) return { quantity, ...splitUnit(s.slice(cn[0].length)) };
  }

  return { quantity: null, unit: null, rest: String(text) };
}

function splitUnit(after) {
  const unit = extractUnit(after);
  const trimmed = after.trim();
  return { unit, rest: unit === null ? trimmed : trimmed.slice(unit.length).trim() };
}

/**
 * 从一段用量文本解析数量与单位（对外接口）。
 * `1 个（约 180g）` → {1, 个}；`6-15 g` → {6, g}；`两片` → {2, 片}；
 * `半根` → {0.5, 根}；`大约三斤` → {3, 斤}；无法解析 → {null, null}。
 */
export function parseQuantityText(text) {
  const { quantity, unit } = parseQuantityWithRest(text);
  return { quantity, unit };
}

// ---------- 章节 ----------

function splitSections(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  let title = null;
  const intro = [];
  const sections = new Map();
  let current = null;
  for (const line of lines) {
    const h1 = /^#\s+(.+?)\s*$/.exec(line);
    if (h1) {
      title = h1[1];
      current = null;
      continue;
    }
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2) {
      current = h2[1];
      sections.set(current, []);
      continue;
    }
    if (current === null) intro.push(line);
    else sections.get(current).push(line);
  }
  return { title, intro, sections };
}

function cleanTitle(raw) {
  if (raw === null) return '';
  return raw.replace(/的做法\s*$/, '').trim();
}

function buildSummary(intro) {
  const kept = intro
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('预估'));
  return kept.length === 0 ? null : kept.join('\n');
}

function sectionLines(sections, name) {
  return sections.get(name) ?? [];
}

/** 取列表项文本（`- ` / `* ` / `+ ` 三种符号）。 */
export function listItems(lines) {
  const out = [];
  for (const line of lines) {
    const m = /^\s*[-*+]\s+(.+?)\s*$/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

// ---------- 计算 ----------

/** 解析一行计算：返回 `{ name, quantity, unit, rawText }`；非列表行返回 null。 */
export function parseCalculationLine(line) {
  const rawText = String(line).trim();
  const item = /^\s*[-*+]\s+(.+?)\s*$/.exec(rawText);
  if (!item) return null;
  let body = item[1].trim();
  // 去掉 `* 份数` / `× 份数` 及其后内容
  body = body.replace(/[*×].*$/, '').trim();
  if (body === '') return null;

  // 名称 = 数量（也支持全角/半角冒号）。只认括号外的分隔符：
  // `海鲜酱 15 g（替代：蚝油 12 g）` 里的冒号在括号内，不是名称分隔符。
  const sepIndex = findTopLevelSeparator(body);
  if (sepIndex >= 0) {
    const name = body.slice(0, sepIndex).trim();
    const quantityText = body.slice(sepIndex + 1).trim();
    if (name !== '') {
      const { quantity, unit } = parseQuantityText(quantityText);
      const cleaned = cleanName(name);
      if (isUsableName(cleaned)) return { name: cleaned, quantity, unit, rawText };
    }
  }

  // 名称 数量 单位（主流形态）；数量可以在括号里（`鲤鱼 （大约 2 斤）`）。
  //
  // 从左到右扫第一个「前缀是可用名称、且剩余部分真能解析出数量」的切分点。
  // 不能用单条非贪婪正则：`1 : 1 蔗糖糖浆 10 克` 的最左匹配给出名称 `1 :`
  // （不可用），正则不会自动再试更长前缀。
  //
  // 本分支必须排在「数量在前」之前：`八角 4g`、`十三香 5 克` 的菜名以中文
  // 数字开头（八、十），先走数量分支会变成名称 `4g`、数量 8、单位 `角`。
  for (let i = 1; i < body.length; i += 1) {
    if (!/[0-9一二三四五六七八九十两半]/.test(body[i])) continue;
    const name = cleanName(body.slice(0, i));
    if (!isUsableName(name)) continue;
    const { quantity, unit } = parseQuantityText(body.slice(i).trim());
    if (quantity === null) continue;
    return { name, quantity, unit, rawText };
  }

  // 数量 单位 名称（`125ml 淡奶油`、`3 个鸡蛋`）。
  //
  // 只在正文以**阿拉伯数字**开头时尝试：中文数字开头已被上一条覆盖，而
  // `八角`/`十三香`/`三文鱼` 这类菜名不能当数量。要求识别出单位才采信——
  // `100°C 沸水 1500ml` 的 `100` 后面不是单位，宁可整行当名称也不猜。
  if (/^[0-9]/.test(body)) {
    const q = parseQuantityWithRest(body);
    const name = q.rest === '' ? '' : cleanName(q.rest);
    if (q.quantity !== null && q.unit !== null && isUsableName(name)) {
      return { name, quantity: q.quantity, unit: q.unit, rawText };
    }
  }

  // 兜底：整行作名称、数量置 null。
  // `100°C 沸水 1500ml` 这类无法可靠切分的行走到这里，保留原文可追溯，
  // 而不是编一个假名称（`design.md` §3.2）。
  return { name: cleanName(body), quantity: null, unit: null, rawText };
}

/**
 * 名称是否可用：
 * - 必须含至少一个汉字或字母：纯数字/符号（`1`、`1 :`）是解析失败的产物，
 *   不是食材名——放进去会在菜谱卡片上显示成一项叫「1」的原料。
 * - 不得含未闭合的括号（`100°C 沸水锅（直径≥`）：说明切分点选在了括号里。
 * - 不得以中文数字结尾（`十`、`十三`）：`十三香 5 克` 会在 `香` 前面切一刀，
 *   把菜名 `十三香` 切成名称 `十` + 数量 `三` + 单位 `香`。
 * - 不能本身就是一段用量（`20-30g`、`1000 ml`）：`20-30g 五花肉` 的 `五`
 *   也是中文数字，否则会把真正的菜名 `五花肉` 当成数量。
 */
function isUsableName(name) {
  if (!/[\u4e00-\u9fa5a-zA-Z]/.test(name)) return false;
  if (/[（(]/.test(name)) return false;
  if (/[一二三四五六七八九十两半]$/.test(name)) return false;
  return !/^[0-9\s.\-~～至到/]+[a-zA-Z%]*$/.test(name);
}

/** 第一个括号外的 `=` / `：` / `:` 的位置；没有则 -1。 */
function findTopLevelSeparator(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '（' || ch === '(') depth += 1;
    else if (ch === '）' || ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === '=' || ch === '：' || ch === ':')) return i;
  }
  return -1;
}

function cleanName(raw) {
  return stripLeadingQuantity(
    stripAnnotations(String(raw))
      .replace(/[：:，,、\s]+$/g, '')
      .replace(/(大约|大概|约|近|左右)$/g, '')
      // 行尾未闭合的左括号（`1 颗 油麦菜（约 200g） * 份数` 剥完后缀后剩下 `（约`）
      .replace(/[：:，,、\s（(]+$/g, '')
      .trim(),
  );
}

// ---------- 步骤 ----------

/** `## 操作` → 步骤文本数组；嵌套子项合并进父步骤（`\n` 连接）。 */
export function parseSteps(lines) {
  const steps = [];
  for (const line of lines) {
    const ordered = /^(\s*)(\d+)[.、)]\s*(.+?)\s*$/.exec(line);
    if (ordered) {
      const text = ordered[3];
      if (ordered[1].length > 0 && steps.length > 0) {
        steps[steps.length - 1] = `${steps[steps.length - 1]}\n${text}`;
      } else {
        steps.push(text);
      }
      continue;
    }
    const nested = /^\s+[-*+]\s+(.+?)\s*$/.exec(line);
    if (nested && steps.length > 0) {
      steps[steps.length - 1] = `${steps[steps.length - 1]}\n${nested[1]}`;
      continue;
    }
    const topBullet = /^\s*[-*+]\s+(.+?)\s*$/.exec(line);
    if (topBullet) {
      steps.push(topBullet[1]);
    }
  }
  return steps.filter((step) => step.trim() !== '');
}

// ---------- 组装 ----------

function ingredientName(raw) {
  // 原料清单里偶尔混进散文（`（那个...有摆盘需求的话，可以来点蓝莓）`）。
  // 剥掉括号注解会得到空名，而空名会让整道菜在导入时被拒（schema 要求
  // name 非空）——372 道菜里就少了这一道。保留原文兜底，不丢数据。
  const stripped = stripAnnotations(raw).trim();
  if (stripped === '') return String(raw).trim();
  return stripLeadingQuantity(stripped);
}

/**
 * 剥掉原料名开头的用量（`125ml 淡奶油` → `淡奶油`）。
 *
 * 原料清单本不该带用量（用量在 `## 计算`），但实测有少量条目写了。
 * 留着不影响匹配（第 3 级包含匹配仍能命中），但菜谱卡片上会显示成
 * 「125ml 淡奶油」这种不像食材名的东西。
 *
 * **必须识别出单位才剥**：`1 : 1 蔗糖糖浆` 的 `1` 后面不是单位，剥了就丢了
 * 真正的名字。
 */
function stripLeadingQuantity(text) {
  const m = /^([0-9]+(?:\.[0-9]+)?)\s*(.+)$/.exec(text);
  if (m === null) return text;
  const unit = extractUnit(m[2]);
  if (unit === null) return text;
  // 注意不能把单位后面整段 CJK 一起吃掉（`袋半成品薯条` 里的 `袋` 只是首字），
  // 否则 rest 为空、函数退化成不改动。
  const rest = m[2].slice(unit.length).trim();
  return rest === '' ? text : rest;
}

/**
 * 解析一道 HowToCook Markdown。返回 `RecipeImportInput` 形状的对象
 * （provider='howtocook'，license='Unlicense'，imageUrl=null）。
 */
export function parseRecipe(markdown, meta = {}) {
  const { title, intro, sections } = splitSections(markdown);
  const sourceId = meta.sourceId ?? '';
  const sourceUrl = meta.sourceUrl ?? null;
  const category = meta.category ?? null;

  const ingredientNames = listItems(sectionLines(sections, SECTION_INGREDIENTS)).map(
    (raw) => ({ rawText: raw, name: ingredientName(raw) }),
  );

  const calcEntries = [];
  for (const line of sectionLines(sections, SECTION_CALCULATION)) {
    const parsed = parseCalculationLine(line);
    if (parsed !== null && parsed.name !== '') calcEntries.push(parsed);
  }
  const calcByName = new Map();
  for (const entry of calcEntries) {
    calcByName.set(normalizeIngredientName(entry.name), entry);
  }
  // 计算行的名字可能带尾部说明（`神秘调料 少许`），精确匹配不到时用前缀兜底。
  function findCalc(name) {
    const key = normalizeIngredientName(name);
    if (key === '') return null;
    const exact = calcByName.get(key);
    if (exact) return { key, entry: exact };
    for (const entry of calcEntries) {
      const calcKey = normalizeIngredientName(entry.name);
      if (calcKey.startsWith(key)) return { key: calcKey, entry };
    }
    return null;
  }

  const ingredients = [];
  const usedCalc = new Set();
  for (const item of ingredientNames) {
    const found = findCalc(item.name);
    if (found) usedCalc.add(found.key);
    ingredients.push({
      name: item.name,
      rawText: found ? found.entry.rawText : item.rawText,
      sourceQuantity: found ? found.entry.quantity : null,
      sourceUnit: found ? found.entry.unit : null,
      isTool: isKitchenTool(item.name),
    });
  }
  // 计算章节里未在原料清单出现的条目也保留（「解析失败不丢数据」）
  for (const entry of calcEntries) {
    const key = normalizeIngredientName(entry.name);
    if (usedCalc.has(key)) continue;
    if (ingredients.some((ing) => normalizeIngredientName(ing.name) === key)) continue;
    ingredients.push({
      name: entry.name,
      rawText: entry.rawText,
      sourceQuantity: entry.quantity,
      sourceUnit: entry.unit,
      isTool: isKitchenTool(entry.name),
    });
  }

  return {
    title: cleanTitle(title),
    category,
    summary: buildSummary(intro),
    provider: 'howtocook',
    sourceId,
    sourceUrl,
    attributionText: ATTRIBUTION,
    license: LICENSE,
    imageUrl: null,
    ingredients,
    steps: parseSteps(sectionLines(sections, SECTION_STEPS)),
  };
}

// ---------- 目录遍历 ----------

function walkMarkdown(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'template') continue;
      out.push(...walkMarkdown(full));
    } else if (entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** 读取 `<source>/dishes` 下全部菜谱，按 sourceId 排序，保证输出稳定。 */
export function buildRecipes(sourceDir, commit) {
  const dishesDir = join(sourceDir, 'dishes');
  if (!existsSync(dishesDir)) {
    throw new Error(`找不到菜谱目录：${dishesDir}`);
  }
  const files = walkMarkdown(dishesDir).sort();
  const recipes = [];
  for (const file of files) {
    const rel = relative(dishesDir, file).split(sep).join('/');
    const sourceId = rel.replace(/\.md$/, '');
    const category = rel.includes('/') ? rel.split('/')[0] : null;
    const markdown = readFileSync(file, 'utf8');
    recipes.push(
      parseRecipe(markdown, {
        sourceId,
        sourceUrl: `${SOURCE_REPO}/blob/${commit}/dishes/${encodePath(rel)}`,
        category,
      }),
    );
  }
  recipes.sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return recipes;
}

/**
 * 产物只由（源码树 + commit）决定，不含生成时间：`design.md` §9 要求
 * 「可重复运行、同输入同输出」，而时间戳会让每次重跑都产生无意义的 diff。
 * 溯源靠 `sourceCommit`，不靠生成时间。
 */
export function buildOutput(recipes, { commit }) {
  return {
    _meta: {
      sourceRepo: SOURCE_REPO,
      sourceCommit: commit,
      license: LICENSE,
      recipeCount: recipes.length,
    },
    recipes,
  };
}

export function countStats(recipes) {
  let toolLines = 0;
  let unparsedLines = 0;
  for (const recipe of recipes) {
    for (const ingredient of recipe.ingredients) {
      if (ingredient.isTool) toolLines += 1;
      if (ingredient.sourceQuantity === null) unparsedLines += 1;
    }
  }
  return { recipeCount: recipes.length, toolLines, unparsedLines };
}

// ---------- CLI ----------

function parseArgs(argv) {
  const args = { source: 'vendor/HowToCook', out: 'src/server/data/recipes.json' };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--source') args.source = value;
    else if (flag === '--out') args.out = value;
    else if (flag === '--commit') args.commit = value;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const commit = args.commit ?? SOURCE_COMMIT;
  const recipes = buildRecipes(args.source, commit);
  const output = buildOutput(recipes, { commit });

  const outPath = join(process.cwd(), args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  const stats = countStats(recipes);
  process.stdout.write(
    `imported ${stats.recipeCount} recipes -> ${args.out}\n` +
      `  source: ${args.source} @ ${commit}\n` +
      `  tool lines: ${stats.toolLines}\n` +
      `  lines without parsed quantity: ${stats.unparsedLines}\n`,
  );
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main();
}
