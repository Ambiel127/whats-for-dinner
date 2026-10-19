# 中国国内开源菜谱项目调研

> 归属任务：`.trellis/tasks/10-14-m3-recipes-recommend`（M3 菜谱来源边界与推荐）
> 调研日期：2026-10-16
> 范围：中国国内开源菜谱项目盘点、HowToCook 专项、中文菜谱数据格式、内容版权与许可证、对本项目的建议
> 说明：本报告只核对 GitHub/Gitee/AtomGit 仓库源码、LICENSE 原文、官方页面一手来源。**「已核实事实」与「推断/建议」严格区分**。不确定项明确标注。本报告是产品决策研究，不构成法律意见。
> 前置调研：`.trellis/tasks/10-14-m3-recipes-recommend/research/recipe-content-sources.md`（海外项目，392 行）——本报告不重复其内容。

---

## 0. 结论先行

**重大发现：存在可直接导入的国内开源菜谱数据源。**

1. **`Anduin2017/HowToCook`（程序员做饭指南）是本轮最重要的发现。**
   - **许可证 = The Unlicense（公有领域弃权）**，明确允许「copy, modify, publish, use, compile, sell, or distribute... for any purpose, commercial or non-commercial」，**不要求署名**。
   - 372 道中文家常菜，纯 Markdown，**有固定章节模板**（`## 必备原料和工具` / `## 计算` / `## 操作` / `## 附加内容`），可稳定解析。
   - **它主动禁止模糊用量**（「不允许使用不精准描述的词汇，例如：`适量`、`少量`、`中量`、`适当`」），强制用 g/ml + `* 份数` 公式——**与本项目「不同单位只作参考」的定位天然契合**。
   - **结论：HowToCook 可以作为 v1.0 的种子内容源直接导入。上一轮「AI 起草 + JSON 导入」的结论不需要推翻，但可以升级为「HowToCook 导入 + AI 补充起草」。**

2. **`chenranj/proj.kitchen`（厨房计划）是 HowToCook 的现成结构化 JSON API**：342 道菜，MIT 许可，`{id,name,category,difficulty,tools,ingredients:[{name,amount}],steps[],tips}`。HowToCook 官方 README 主动推荐它。可作为「数据模型参考」与「现成解析结果」。

3. **其余国内项目要么无许可证、要么内容来源是抓取/企业报告，不适合直接导入。** 详见 §1、§4。

4. **中文场景没有类似 schema.org/Recipe 的本土事实标准。** 百度只有面向搜索展现的「结构化数据工具」，无菜谱内容规范；豆果美食内嵌了 schema.org/Recipe 数据（但放在普通 `<script>` 里，非合法 JSON-LD）；下厨房、美食杰无结构化标记。**schema.org/Recipe 仍是唯一事实标准。**

5. **中文模糊单位（少许/适量/两）没有官方标准。** 国内项目分两派：HowToCook 强制 g/ml；YunYouJun/cook、zjc17 干脆只存食材名不存量。详见 §3.3。

---

## 1. 国内开源菜谱项目盘点

> 检索方式：GitHub API 搜索（`菜谱`/`食谱`/`下厨房`/`家常菜`/`菜单 推荐`/`HowToCook` 等关键词，按 star 排序）、Gitee 站内搜索、百度搜索交叉验证。Gitee 因 API 需鉴权，改用浏览器访问 `search.gitee.com`。

### 1.1 HowToCook（`Anduin2017/HowToCook`）—— 本轮核心

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/Anduin2017/HowToCook> |
| Star / Fork | **102,829** / 11,124 |
| 创建 / 最近推送 | 2020-02-29 / 2026-10-15 |
| 许可证 | **The Unlicense**（<https://github.com/Anduin2017/HowToCook/blob/master/LICENSE>） |
| 形态 | **纯内容仓库（Markdown）**，无应用代码。官方可视化站点是独立仓库 `aiursoftweb/howtocookviewer` |
| 官网 | <https://howtocook.aiursoft.com> |

**已核实事实：目录结构**
```
dishes/
  aquatic/        28 道（水产）
  breakfast/      25 道（早餐）
  condiment/       9 道（调料）
  dessert/        19 道（甜品）
  drink/          23 道（饮品）
  meat_dish/     111 道（荤菜）
  semi-finished/  10 道（半成品）
  soup/           23 道（汤）
  staple/         59 道（主食）
  vegetable_dish/ 65 道（素菜）
  template/        1 道（示例菜模板）
tips/              厨房知识（非菜谱）
```
菜谱 `.md` 文件共 **372 个**（不含 template）。**一道菜 = 一个 `.md` 文件**，多数是「目录 + 同名 `.md`」（如 `dishes/vegetable_dish/西红柿炒鸡蛋.md` 是扁平文件；`dishes/vegetable_dish/鸡蛋羹/鸡蛋羹.md` 是目录式，同目录可放成品图与变体）。

**已核实事实：文件格式（无 frontmatter，纯 Markdown + 固定标题约定）**
以 `dishes/template/示例菜/示例菜.md` 与真实菜谱 `dishes/vegetable_dish/西红柿炒鸡蛋.md` 为准：
```markdown
# 西红柿炒鸡蛋的做法          ← 标题必须是「菜名」+「的做法」，与文件名一致

（简介段落：特点、营养、难度、预计时长）

预估烹饪难度：★★              ← ★ 数量表示难度

预估卡路里：252 大卡            ← 可选

## 必备原料和工具
* 西红柿
* 鸡蛋
* 食用油
* 盐
* 糖（可选）
* 葱花（可选）

## 计算
每次制作前需要确定计划做几份。一份正好够 1 个人食用
总量：
* 西红柿 = 1 个（约 180g） * 份数
* 鸡蛋 = 1.5 个 * 份数，向上取整
* 食用油 = 4ml * 鸡蛋/个
* 盐 = 1.5-2g * 份数
* 糖 = 0-2g * 份数
* 葱花 = 0-10g * 份数

## 操作
1. 西红柿洗净
2. 可选：去掉西红柿的外表皮
  - 开水烫表皮，然后将西红柿放入冷水，剥去外皮
3. 西红柿去蒂，切成边长不超过 4cm 的小块，即为 `西红柿块`
...
11. 关火，盛盘

## 附加内容
（注意事项、参考资料链接）
```

**已核实事实：模板中的硬约束（来自 `示例菜.md` 注释原文）**
- 「不允许使用不精准描述的词汇，例如：`适量`、`少量`、`中量`、`适当`。」
- 「对于大小不一的食材，必须给出质量参考。」
- 「请不要使用有大有小的容器作为单位！这会令人困惑，难以后续精准化。请使用毫升！」
- 「凡是需要等待的步骤必须给出`等待时间计算公式`或`结束一个步骤的判断标准`。」
- 「在描述过程时不得加入上文或原材料中未提及的食材。」
- 标题与正文之间必须有且仅有一个空行；中文与英文/数字之间必须有且仅有一个空格。

**已核实事实：结构化程度**
- **没有 YAML frontmatter，没有 JSON，没有 schema.org 标记**——是「结构化约定 + 散文」。
- 「计算」章节用 `* 份数` 的乘法公式表达用量，是**可解析的**（`食材 = 数量 单位 * 份数`）。
- 「操作」章节是**有序列表**（`1.` `2.`），子步骤用缩进 `-`。
- 食材名会带「（可选）」「（别称：X）」「（推荐品牌 X）」等括号注解。

**已核实事实：许可证与内容授权**
- LICENSE 原文（Unlicense）：「This is free and unencumbered software released into the public domain. Anyone is free to copy, modify, publish, use, compile, sell, or distribute this software... for any purpose, commercial or non-commercial, and by any means.」
- 仓库根目录只有一个 `LICENSE`（Unlicense），**没有单独的「内容授权」条款**——即代码与内容统一按 Unlicense 处理。
- **推断**：Unlicense 是「公有领域弃权」，法律上等价于放弃著作权，**允许商业使用、允许修改、不要求署名**。这是国内开源菜谱项目里**授权最宽松**的一个。注意：Unlicense 是英文文本，其在中国法下的效力（能否有效放弃著作权）存在理论争议，但**其意图明确为「放弃全部权利、任人使用」**，实际风险极低。

**已核实事实：官方衍生生态**
- 官方站点后端：`aiursoftweb/howtocookviewer`（MIT，52 stars，.NET + MySQL），把 Markdown 解析进数据库。实体见 §1.8。
- README 中列出：「厨房计划：开源中文菜谱 API - 由社区贡献，人人可用」→ <https://proj.kitchen>（见 §1.2）。

---

### 1.2 厨房计划 Proj.Kitchen（`chenranj/proj.kitchen`）—— HowToCook 的现成 JSON API

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/chenranj/proj.kitchen> |
| Star | 7 |
| 创建 / 最近推送 | 2026-04-04 / 2026-07-31 |
| 许可证 | **MIT**（<https://github.com/chenranj/proj.kitchen/blob/main/LICENSE>） |
| 形态 | **静态 JSON API + 前端**（Vite/React），数据直接以文件形式发布 |
| 官网 | <https://proj.kitchen>（描述：「开源中文菜谱 API，由社区贡献，人人可用。」） |

**已核实事实：数据文件**
- `public/api/recipes.json` —— 索引数组（342 条）
- `public/api/all-recipes.json` —— 全量数组（488 KB）
- `public/api/recipes/<id>.json` —— 单菜谱（342 个文件）
- `public/api/units.json` —— 单位词表

**已核实事实：字段结构（从 `all-recipes.json` 真实摘录，`b52轰炸机`）**
```json
{
  "id": "b52轰炸机",
  "name": "B52轰炸机",
  "category": "饮品",
  "difficulty": "中等",
  "tools": ["炒锅"],
  "ingredients": [
    { "name": "甘露咖啡酒", "amount": "10ml" },
    { "name": "爱尔兰百利甜酒", "amount": "10ml" },
    { "name": "蓝天原味伏特加", "amount": "10ml" }
  ],
  "steps": [
    "在利口酒杯的最底层倒入甘露咖啡酒到 1/3 处。(10ml)",
    "顺着吧勺缓缓倒入爱尔兰百利甜酒，也是 1/3 处 (10ml)。注意要慢，保证层次分明。（太快甜酒会和咖啡混合）",
    "最后在上层倒入蓝天原味伏特加 （10ml)",
    "用打火机热一下杯口",
    "最后一步点火： 看到淡蓝色的小火苗了吗？"
  ],
  "tips": "喝的时候，现在酒吧常用的方法是提供一个吸管..."
}
```
索引文件 `recipes.json` 的条目：`{ "id": "fanqiechaodan", "name": "番茄炒蛋", "category": "家常菜", "difficulty": "简单" }`。

**已核实事实：单位词表 `units.json`**
`[{ "unit": "g", "label": "克 (g)" }, { "unit": "kg", "label": "千克 (kg)" }, { "unit": "ml", "label": "毫升 (ml)" }, { "unit": "L", "label": "升 (L)" }, { "unit": "个", ... }, { "unit": "片", ... }, { "unit": "根", ... }, { "unit": "颗", ... }, { "unit": "勺", ... }, { "unit": "茶匙", ... }, { "unit": "汤匙", ... }, { "unit": "大匙", ... }, { "unit": "小匙", ... }, { "unit": "碗", ... }, { "unit": "条", ... }]`——**一份可复用的中文菜谱单位词表**。

**已核实事实：来源**
- 菜谱名与 HowToCook 高度重合（`上汤娃娃菜`、`凉拌木耳`、`咖喱炒蟹`、`响油鳝丝`、`宫保鸡丁`、`麻婆豆腐`…），**推断其数据派生自 HowToCook**（未在仓库中找到明确声明，标注为推断）。
- HowToCook 官方 README 主动链接 proj.kitchen，视为官方认可的衍生项目。
- **注意**：proj.kitchen 的 `amount` 里**重新出现了「适量」**（如 `番茄炒蛋` 的盐/葱花/食用油），与 HowToCook 原版的「禁止模糊用量」不一致——说明它是**再编辑版**，不是 HowToCook 的逐字转换。

---

### 1.3 CookLikeHOC（`Gar-b-age/CookLikeHOC`）—— 老乡鸡菜谱

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/Gar-b-age/CookLikeHOC> |
| Star / Fork | **24,803** / 2,394 |
| 创建 / 最近推送 | 2024-04-10 / 2026-10-03 |
| 许可证 | **无（NO LICENSE）** |
| 形态 | VitePress 文档站 + 图片（`docs/` + `images/`），有 Docker 支持 |
| 官网 | <https://cooklikehoc.soilzhu.su> |

**已核实事实：内容来源**
- README 原文：「文字超大段 copy 自 [《老乡鸡菜品溯源报告》](https://www.lxjchina.com.cn/display.asp?id=4226)，有编辑与整理」；「已添加 2026 年发布的《老乡鸡菜品溯源报告 2.0》中新出现的菜品」。
- README 明确声明：「本仓库不是老乡鸡的官方仓库」「与网站 cooklikehoc.com 无任何关联」。
- **无 LICENSE 文件**；README 未对内容授权作任何声明。
- 有大量第三方衍生 App（`Moonofweisheng/MyCookLikeHOC` MIT、`zhengBOyang887/cooklikehoc-app`、`animerqi/cooklikehoc-web` 等）。

**推断**：内容抄自企业发布的报告，且仓库**无任何许可证**。默认「保留所有权利」。**不适合直接导入本项目**。

---

### 1.4 来做菜（`YunYouJun/cook`）

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/YunYouJun/cook> |
| Star / Fork | **6,526** / 427 |
| 创建 / 最近推送 | 2022-04-13 / 2026-10-15（活跃） |
| 许可证 | **MIT** |
| 形态 | Nuxt PWA + Capacitor（Android/iOS） |
| 官网 | <https://cook.yunyoujun.cn> |

**已核实事实：数据模型（`packages/cook/src/types/recipe.ts` 原文）**
```typescript
export type Difficulty = '简单' | '普通' | '困难'

export interface RecipeItem {
  name: string          // 菜名
  link?: string         // 链接
  bv?: string           // BiliBili video id
  stuff: string[]       // 材料
  emojis?: string[]     // 根据材料生成
  difficulty?: Difficulty | ''
  tags?: string[]
  methods?: ('炒' | '煎' | '烘' | '炸')[]
  tools: string[]
}

export interface StuffItem {
  name: string
  emoji: string
  image?: string
  alias?: string        // 别名，譬如：西红柿/番茄
  icon?: string
  label?: string
}
```
**关键点**：
- **无步骤、无用量**——`RecipeItem` 只有菜名、材料、难度、标签、工具，外加一个 B 站视频 `bv` id。**它是「视频索引」，不是完整菜谱。**
- `StuffItem.alias`（西红柿/番茄）是**食材别名**字段——与本项目的 `ingredient_aliases` 需求直接相关。
- 数据在 `app/data/recipe.csv`（逗号/顿号分隔的 `stuff` 字符串）、`app/data/food.ts`、`app/data/incompatible-foods.csv`。

**已核实事实：数据来源**：README 指向腾讯文档「菜谱数据表格（飞书）」与「居家菜谱投稿」表单——**社区众包**，非抓取。代码 MIT，但**内容来源的授权状态未声明**。

**已核实事实**：微信小程序版已下架。README 原文：「因不可抗力，小程序因跳转 B 站视频而被判定为导流违规下架。」

---

### 1.5 居家实用菜谱（`zjc17/cook.zhangjc.tech`）

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/zjc17/cook.zhangjc.tech> |
| Star | 235 |
| 创建 / 最近推送 | 2022-04-28 / 2023-11-16（已停更） |
| 许可证 | **GPL-3.0** |
| 形态 | Next.js PWA |

**已核实事实：数据模型（`data/recipe.json` 真实摘录）**
```json
{
  "name": "电饭煲版广式腊肠煲饭",
  "stuff": "腊肠,米",
  "link": "https://www.bilibili.com/video/BV1NE411Q7Jj",
  "difficulty": "简单",
  "tags": "广式",
  "methods": "煲",
  "tools": "电饭煲"
}
```
- 同样是**视频索引**：`stuff` 是逗号分隔的**字符串**（非数组），`link` 是 B 站视频，**无步骤、无用量**。
- `data/laofangu.json`：`{ "link": "https://weibo.com/...", "name": "清炖狮子头", "category": "猪肉菜" }`——老饭骨微博视频索引。
- 数据来源：腾讯文档「隔离食用手册大全」+ 老饭骨微博。

---

### 1.6 灶边（`Zrwb233520/zaobian-recipes`）

| 项 | 值 |
|---|---|
| 仓库 | <https://github.com/Zrwb233520/zaobian-recipes> |
| Star | 0 |
| 创建 / 最近推送 | 2026-08-19 / 2026-08-23 |
| 许可证 | **无（LICENSE 404）** |
| 形态 | 纯静态站点（GitHub Pages） |

**已核实事实：数据模型（`data-meat.js` 真实摘录，`鱼香肉丝`）**
```javascript
{
  id: "fish-fragrant-pork",
  name: "鱼香肉丝",
  summary: "肉丝滑嫩，木耳与笋丝爽脆，酸甜咸辣的鱼香汁浓而不腻。",
  category: "meat",
  tags: ["川菜", "下饭菜", "酸甜", "微辣", "猪肉"],
  region: "四川",
  prepMin: 18, cookMin: 8, inactiveMin: 10,
  difficulty: 2,
  kcal: 425,
  nutrition: { protein: 31.8, carbs: 25.6, fat: 21.4 },
  popularity: 97, featured: true,
  equipment: ["炒锅", "锅铲", "料理碗"],
  ingredients: [
    I("猪里脊", 260, "逆纹切 4 mm 粗丝", "主料"),
    I("水发木耳", 80, "切细丝", "主料"),
    I("生抽", 15, "腌肉 5 ml、碗汁 10 ml", "调味", "ml")
  ],
  steps: [
    S("腌制肉丝", "肉丝加料酒、5 ml 生抽、盐和 6 g 淀粉抓匀...", "无需开火", 4, "肉丝吸收调料并均匀挂薄浆", ["猪里脊","料酒","生抽","盐","玉米淀粉","食用油"]),
    ...
  ],
  tip: "鱼香味的关键是泡椒炒出红油后再下配菜..."
}
```
**这是国内项目中数据模型最完整的一个**：精确到克、营养、火力、时间、熟度判断、步骤关联食材。74 道菜。图片来自 Wikimedia Commons，`assets/images/CREDITS.md` 逐张标注作者与 CC 许可。
**但：无任何许可证**，且代码/内容均为「保留所有权利」。**不能直接导入**。

---

### 1.7 食韵味简（AtomGit `wangchunyu114/cook-easy`）

| 项 | 值 |
|---|---|
| 仓库 | <https://atomgit.com/wangchunyu114/cook-easy> |
| Star | 0 |
| 创建 | 约 2026-09（21 天前，截至 2026-10-16） |
| 许可证 | **MIT** |
| 形态 | FastAPI + SQLite 后端 + Vue 3 前端，一体化部署 |
| 在线体验 | <https://cook-easy-319130-10-1452418235.sh.run.tcloudbase.com/> |

**已核实事实：数据模型（`frontend/src/types/index.ts` 原文）**
```typescript
export interface Recipe {
  id: number
  title: string
  subtitle?: string | null
  description?: string | null
  difficulty?: string | null
  time_minutes?: number | null
  emoji?: string
  cuisine?: Inferior | null       // { id, name, description? }
  category?: Inferior | null
  ingredients: string[]           // 纯字符串数组，无用量
  steps: string[]
  tags: Tag[]                     // { id, name }
}
```
- 3000 道菜，10 大菜系（川粤鲁苏浙闽湘徽京家常）× 5 类型（凉菜/热菜/汤羹/主食/甜点）。
- **数据来源关键**：README 原文「内置 3000 道中式菜谱（`backend/data/recipes.json`），覆盖 10 大菜系，**由 `generate_bulk.py` 基于社菜谱风格程序化生成**，可自行扩展」。
- **推断**：这是**程序化生成的合成数据**（不是抓取，也不是人工撰写），因此 MIT 授权干净；但**内容质量与真实性存疑**（3000 道菜由脚本批量生成），且 `ingredients`/`steps` 是**无用量、无结构的字符串数组**。

---

### 1.8 HowToCook 的衍生结构化项目（重要——证明「HowToCook → 结构化」是成熟路径）

**已核实事实：以下项目都把 HowToCook 的 Markdown 转成结构化数据**

| 项目 | Star | 许可 | 说明 |
|---|---|---|---|
| `tongque0/HowToCook-json` | 7 | MIT | **每日定时**把 HowToCook 的 md 转 JSON，产物在 `json/` |
| `ezshine/HowToCookCrawler` | 2 | MIT | 爬取 HowToCook 转 JSON |
| `z0z0r4/HowToCook-gen-json` | 0 | MIT | md → JSON |
| `DingJunyao/HowToCook_json` | 0 | 无 | md → 标准化 JSON + 食材标准化 |
| `KingPollux/howtocook-auto-api` | 0 | 无 | 自动同步的 JSON API |
| `LoCCai/HowToCook-API` | 0 | Unlicense | HowToCook API |
| `zkeq/vibe-cook-backend` | 4 | **BUSL-1.1** | FastAPI + SQLite，`import_howtocook.py`，AI 增强 |
| `aiursoftweb/howtocookviewer` | 52 | MIT | 官方站点后端，.NET + MySQL |

**已核实事实：`tongque0/HowToCook-json` 的字段结构（`internal/recipe/simpleType/simple.go` 原文）**
```go
type Simpletype struct {
    Title        string   `json:"title"`        // 名称
    Category     string   `json:"category"`     // 分类
    Image        []string `json:"image"`        // 图片
    Introduction string   `json:"introduction"` // 介绍
    Difficulty   string   `json:"difficulty"`   // 难度
    Ingredients  []string `json:"ingredients"`  // 原料
    Calculations []string `json:"calculations"` // 计算
    Steps        []string `json:"steps"`        // 步骤
    Notes        string   `json:"notes"`        // 附加内容
}
```
真实产物（`json/simpleType.json`，373 条）示例：
```json
{"title":"咖喱炒蟹","category":"aquatic","image":null,
 "introduction":"这是一道融合泰式风味的家常海鲜菜...预估卡路里：815 大卡",
 "difficulty":"★★★★",
 "ingredients":["青蟹（别称：肉蟹）","咖喱块（推介乐惠蟹黄咖喱）","洋葱","椰浆","鸡蛋","生粉（别称：淀粉）","大蒜"],
 "calculations":["肉蟹 1 只（大约 300g） * 份数","咖喱块 15g（一小块）*份数","椰浆 100ml*份数","鸡蛋 1 个 *份数","洋葱 200g *份数","大蒜 5 瓣*份数"],
 "steps":null,
 "notes":"- 做法参考：[...](https://www.bilibili.com/video/...)"}
```
- **注意 `steps: null`**：373 条中**只有 39 条解析出了 steps**——因为 HowToCook 的步骤是 `1.` `2.` 有序列表，而该解析器只捕获 `- ` 开头的行。**这是该衍生项目的解析缺陷，不是 HowToCook 的问题。** 说明「解析 HowToCook」需要正确处理有序列表与缩进子步骤。
- `ingredients` 保留了「（别称：X）」「（推介品牌 X）」注解——**可直接用于食材别名抽取**。

**已核实事实：`aiursoftweb/howtocookviewer` 的实体模型（`src/.../Entities/Recipe.cs`、`Ingredient.cs` 原文）**
```csharp
public class Recipe {
    public int Id; public required string Name; public required string Category;
    public string? GroupName;          // 目录式菜谱的变体组名
    public required string FilePath;   // 同步用的自然键
    public int Difficulty;             // 从 ★ 数量解析（1–8）
    public double? Calories;           // 从「预估卡路里：NNN大卡」解析
    public string Description;         // 难度行之前的简介
    public string Ingredients;         // 「## 必备原料和工具」原始 Markdown 块
    public string Calculation;         // 「## 计算」原始 Markdown 块
    public string Steps;               // 「## 操作」原始 Markdown 块
    public string Notes;               // 「## 附加内容」原始 Markdown 块
    public DateTime FileLastModified;
    public byte[]? Embedding;          // 1024 维 float32 向量
    public ICollection<Ingredient> ConsumedIngredients;
}
public class Ingredient {
    public int Id; public required string Name;
    public byte[]? Embedding;
    public int? CanonicalIngredientId;         // 规范化食材
    public Ingredient? CanonicalIngredient;
    public ICollection<Ingredient> Aliases;    // 自引用别名！
}
```
- **`Ingredient` 有 `CanonicalIngredientId` + 自引用 `Aliases`**——与本项目「规范化食材 + 别名」的需求完全一致，可作为设计参考。
- `Recipe` 把四个章节**原样存 Markdown 块**（不强行拆结构），只额外解析出难度与卡路里——**一种务实的折中**。

---

### 1.9 应用类项目（有 UI，非内容源）

| 项目 | Star | 许可 | 形态 / 说明 |
|---|---|---|---|
| `Decade-qiu/CookHero` | 630 | Apache-2.0 | LLM + RAG + Agent + 多模态的智能饮食平台 |
| `TryHarder-L/NiniMenu` | 206 | 无 | 情侣家庭每日菜单推荐与食谱管理 |
| `renchenxuan/Umami`（膳待家） | 206 | 无 | 本地优先健康管家，拍冰箱出菜谱 |
| `wangtianrui/NutritionMaster` | 226 | 无 | 菜谱/食谱知识图谱、饮食推荐、菜品识别 |
| `qiantao94/caipu_weixin` | 187 | 无 | 微信小程序——健康菜谱 |
| `PeOS-China/CookMan` | 206 | 无 | Android 菜谱查询 App |
| `AlexanderJ-Carter/MyCook` | 7 | NOASSERTION | 709 道家常菜，PWA + MCP Server，含 `RecipeSchema.vue` |
| `Liuziting/what-to-eat`（一饭封神，Gitee） | 59 | 见仓库 | AI 智能菜谱生成平台，支持八大菜系 |
| `shenduchat001/what-to-eat` | — | 见仓库 | 同上（GitHub 镜像） |

**推断**：这些是应用，不是可导入的内容源。多数无许可证或依赖 LLM 实时生成。

---

### 1.10 知识图谱 / 数据集

**已核实事实：`ngl567/CookBook-KG`（中式菜谱知识图谱，408 stars，无许可证，2020 停更）**
- 仓库：<https://github.com/ngl567/CookBook-KG>
- README：「通过收集网上**完全公开**的有关中式菜谱的数据，经过数据清洗和分析，转换为知识图谱的存储结构」。
- 数据文件：`KBQA/data/aifoodtime_ntriples.nt`、`KBQA/data/entities_item_mimini.json`、`visualization/entities_item.json`。
- **无许可证**；数据来源为「网上完全公开」的模糊表述，**授权不清晰**。

**已核实事实：XiaChuFang Recipe Corpus（下厨房食谱语料库）—— 规模最大的中文菜谱数据集**
- 官方页：<https://opendatalab.org.cn/OpenDataLab/XiaChuFang_Recipe_Corpus>
- 规模：**1,520,327 道中国食谱**，其中 1,242,206 道属于 30,060 道菜；415,272 位作者（脱敏）；633.3 MB。
- 论文：<https://arxiv.org/abs/2210.11431>（*Counterfactual Recipe Generation: Exploring Compositional Generalization in a Realistic Scenario*）——由清华、百度、北京通用人工智能研究院等联合发布。
- **许可证：OpenDataLab 页面标注为 `Unknown`。**
- **已核实事实：数据来源是下厨房**（语料库名即 `XiaChuFang`），即**抓取的 UGC 内容**。
- 使用方：`SmartFlowAI/TheGodOfCookery`（食神，Apache-2.0，114 stars）在 1,520,327 条数据上对 internlm-chat-7b 做 LoRA 微调；数据集通过百度网盘分发（README 原文：「150万下厨房微调数据集:提取密码8489」）。
- **推断**：这是**抓取的下厨房用户内容**，其授权状态（`Unknown`）与下厨房用户协议（禁止机器人抓取、禁止平台外使用，见前置调研 §3.5）直接冲突。**本项目不应导入。**

**已核实事实：ChineseFoodNet（`opendatalab`）**——菜品**图片**识别数据集，非文本菜谱。与内容导入无关。

---

### 1.11 下厨房 API / 爬虫类（授权高风险）

| 项目 | Star | 许可 | 说明 |
|---|---|---|---|
| `psven/XCFApp` | 415 | MIT | 高仿下厨房 App，「数据通过 Charles 抓的」 |
| `ruter/xiachufang-api` | 82 | Apache-2.0 | 下厨房 API 封装 |
| `denghuichao/recipes` | 63 | 无 | 爬取美食中国、豆果、美食天下、下厨房 |
| `Sorosliu1029/recipe-crawler` | 28 | MIT | 爬取下厨房 |
| `TheSecondStep/xcf_recipe` | 7 | MIT | 下厨房食谱推荐 MCP，基于 **1.4 GB** JSONL 下厨房数据集 |
| `wuzhy1ng/xiachufang_spider` | 4 | MIT | 爬取下厨房本周最热 1000 条 |

**推断**：这些项目的**代码**有许可证，但**数据**是抓取的下厨房内容。**代码许可不覆盖数据授权。** 导入其数据会同时违反下厨房用户协议与可能侵犯用户著作权。**本项目不应使用。**

---

### 1.12 Gitee 盘点（专门检索）

**已核实事实**：Gitee 站内搜索「菜谱」约 200 个结果，**绝大多数是毕业设计 / 学生项目，0 star**。按 star 排序后排名靠前的仍以教学项目为主。较有代表性的：
- `Liuziting/what-to-eat`（一饭封神，59 stars）——AI 智能菜谱生成平台（与 GitHub `shenduchat001/what-to-eat` 同源）。
- `RecipeMenu` 组织——「食谱菜单」，无实质内容。
- `SAC2580/健康菜谱小程序`、`SAC2580/菜谱推荐小程序`、`SAC2580/菜谱采购小程序`——基于微信小程序 + SpringBoot 的毕设系列。
- `hwikey/家庭菜谱`——「汇集家常美食的开源项目」，0 star。
- `云飞扬2001/菜谱管理器`——Java 私人菜谱管理程序，0 star。

**结论**：**Gitee 上没有可与 HowToCook 比肩的高质量中文菜谱内容仓库**。国内优质菜谱内容集中在 GitHub。

---

### 1.13 横向对比

| 项目 | 形态 | 数据模型 | 有步骤? | 有精确用量? | 许可证 | 可导入? |
|---|---|---|---|---|---|---|
| **HowToCook** | Markdown 内容仓库 | 固定章节模板（无 frontmatter） | ✅ | ✅ g/ml + `*份数` | **Unlicense（公有领域）** | ✅ **首选** |
| **proj.kitchen** | 静态 JSON API | `{id,name,category,difficulty,tools,ingredients[{name,amount}],steps[],tips}` | ✅ | ⚠️ 字符串（含「适量」） | **MIT** | ✅ 可参考/导入 |
| CookLikeHOC | VitePress 文档站 | Markdown（抄自企业报告） | ✅ | 部分 | **无** | ❌ |
| 来做菜 YunYouJun | Nuxt PWA | `{name,stuff[],bv,difficulty,tags,methods,tools}` | ❌（B站链接） | ❌ | MIT（代码） | ⚠️ 内容授权不明 |
| zjc17 | Next.js PWA | `{name,stuff(字符串),link,difficulty,tags,methods,tools}` | ❌（B站链接） | ❌ | GPL-3.0（代码） | ⚠️ 内容授权不明 |
| 灶边 zaobian | 静态站 | 完整结构化（克/营养/火力/熟度） | ✅ | ✅ 精确到克 | **无** | ❌ |
| 食韵味简 | FastAPI + Vue | `{id,title,ingredients[],steps[],cuisine,category,tags}` | ✅ | ❌（纯字符串） | **MIT** | ⚠️ 合成数据 |
| tongque0/HowToCook-json | JSON 转换器 | `{title,category,image[],introduction,difficulty,ingredients[],calculations[],steps[],notes}` | ⚠️ 仅 39/373 | ✅（calculations） | **MIT** | ✅ 参考解析器 |
| howtocookviewer | .NET + MySQL | DB 实体（含 Ingredient 别名） | ✅ | 原样存 md | MIT | ✅ 设计参考 |
| CookBook-KG | 知识图谱 | RDF/N-Triples | — | — | **无** | ❌ |
| XiaChuFang Corpus | 数据集 | 抓取的下厨房文本 | ✅ | 部分 | **Unknown** | ❌ 版权 |

---

## 2. HowToCook 特别调查（重点）

### 2.1 内容组织形式

**已核实事实**
- **一菜一文件**：`dishes/<分类>/<菜名>.md`（扁平）或 `dishes/<分类>/<菜名>/<菜名>.md`（目录式，同目录可放 `成品.jpg` 等）。
- **无 YAML frontmatter**。元数据以**约定行**表达：`预估烹饪难度：★★`、`预估卡路里：252 大卡`。
- **章节固定**：`## 必备原料和工具`、`## 计算`、`## 操作`、`## 附加内容`（模板注释明确要求）。
- **文件名 = 标题去掉「的做法」**（模板注释：「标题必须是 `菜名` + `的做法`。和文件名一致。」）。
- 图片放在菜谱同目录（如 `dishes/aquatic/小龙虾/成品.jpg`），Markdown 用 `![成品](./成品.jpg)` 引用。

### 2.2 有没有可解析的结构化数据？

**已核实事实：没有现成的结构化数据，但「可稳定解析」。**
- 仓库里只有 Markdown，**没有 JSON/YAML/CSV**。
- 但格式是**强约定**的：固定标题、固定行前缀（`* ` 食材、`1. ` 步骤、`  - ` 子步骤）、固定元数据行。
- **多个第三方项目已成功解析**（§1.8），证明解析可行；但 `tongque0` 的 `steps` 解析失败率（334/373 为空）说明**必须正确处理有序列表 + 缩进子步骤**，不能只按 `- ` 前缀。
- 食材行的括号注解（「（别称：X）」「（推介品牌 X）」「（可选）」）是**可提取的额外信息**。

### 2.3 许可证与内容授权

**已核实事实**
- 仓库仅一个 `LICENSE` = **The Unlicense**（<https://github.com/Anduin2017/HowToCook/blob/master/LICENSE>）。
- 原文关键句：「released into the public domain」「Anyone is free to copy, modify, publish, use, compile, sell, or distribute this software... for any purpose, **commercial or non-commercial**, and by any means.」「the author or authors... dedicate any and all copyright interest in the software to the public domain.」
- **允许商业使用：是。允许修改：是。要求署名：否。**
- 仓库**没有**单独的「内容授权」条款——即内容与代码同按 Unlicense。

**推断（明确标注）**
- Unlicense 的法律意图是「放弃著作权、任人使用」，是**授权最宽松**的选项。
- 严格法律层面：著作权（尤其人身权中的署名权）在中国法下能否被完全放弃，存在理论争议；但 Unlicense 的**意图与效果**是「不主张任何权利」，实际使用风险极低。
- **建议**：即便 Unlicense 不要求署名，本项目仍应在 `source.attributionText` 保留「来源：HowToCook」与仓库链接——既符合开源社区惯例，也降低任何潜在争议。

### 2.4 有没有人把它转成结构化数据 / API？

**已核实事实：有，且很多**（见 §1.8）。
- **官方认可**：HowToCook README 主动链接 `proj.kitchen`（「厨房计划：开源中文菜谱 API - 由社区贡献，人人可用」）。
- **官方站点后端**：`aiursoftweb/howtocookviewer`（MIT）把内容解析进 MySQL。
- **每日自动转换**：`tongque0/HowToCook-json`（MIT）。
- **API 类**：`LoCCai/HowToCook-API`（Unlicense）、`KingPollux/howtocook-auto-api`。
- **RAG/Agent 类**：`AnswerZhao/CookingAgent`、`Try-nothing/YummyRAG`、`kkkxy1/food-rag-cook` 等。

### 2.5 内容质量与「家常菜」场景的契合度

**已核实事实**
- 372 道菜覆盖**素菜、荤菜、水产、汤、主食、早餐、甜品、饮品、调料、半成品**——正是「家常菜」场景。
- 每道菜有**简介（含营养与难度说明）+ 难度星级 + 卡路里 + 食材 + 计算 + 步骤 + 附加内容**。
- 用量**强制精确**（g/ml + `* 份数`），**明确禁止「适量/少量」**——**与「根据库存推荐、不同单位只作参考」的产品定位高度契合**。
- 步骤**编号 + 缩进子步骤**，含「可选」分支与「判断标准」。
- 菜谱名与常见家常菜一致（西红柿炒鸡蛋、红烧肉、宫保鸡丁、麻婆豆腐、地三鲜、回锅肉、糖醋排骨…）。

**推断**：**HowToCook 的内容质量与「中文家常菜 + 库存推荐」场景的契合度，在国内开源项目里是最高的**。唯一缺口是：它没有卡路里之外的营养数据（蛋白质/脂肪/碳水），也没有「主料/辅料/调味」分组——但这些不是 M3 的硬需求。

---

## 3. 中文菜谱数据格式

### 3.1 国内有没有类似 schema.org/Recipe 的事实标准？

**已核实事实**
- **百度**：有「结构化数据工具」（<https://ziyuan.baidu.com/college/articleinfo?id=721>），但定位是「向百度提交优质结构化数据以改善搜索展现」，支持 Article、FAQPage 等类型，**没有专门的 Recipe 内容规范**。百度知识图谱开放平台（<https://kgopen.baidu.com/>）同理，是搜索展现层，不是内容格式标准。
- **豆果美食**：页面内嵌 **schema.org/Recipe** 数据。**但注意**：它不是放在 `<script type="application/ld+json">` 里，而是放在一个**普通 `<script>`** 块中（`{"@context":"https://schema.org","@type":"Recipe",...}`），**因此不是合法的 JSON-LD 标记**，搜索引擎无法按标准解析。字段：`name`、`description`、`image[]`、`author`（Person，name 为空）、`datePublished`、`keywords`、`recipeIngredient[]`（格式为 `"食材名: 用量"`，如 `"五花肉: 500克"`、`"红烧酱油: 适量"`）。
- **下厨房**：抓取菜谱页 HTML，**未发现** `application/ld+json`、`schema.org/Recipe` 或 Microdata 标记。
- **美食杰**：同样**未发现**结构化标记。

**已核实结论**：**中国没有本土的菜谱结构化数据事实标准。** 唯一被（部分）采用的是 **schema.org/Recipe**（豆果用它，但标记方式不规范；下厨房/美食杰不用）。这与前置调研 §2.1 的结论一致——schema.org/Recipe 是**全球**事实标准，中国也不例外。

### 3.2 国内菜谱 App 的导出功能

**已核实事实**
- **下厨房**：**没有「一键导出菜谱」功能**。可收藏、分享链接、截图。**批量导出整个收藏夹需要会员**（来源：百度搜索结果摘要 + 《可以导出、打印菜谱的软件推荐》测评，二手来源，标注为「未找到官方文档确认」）。**没有标准导出格式。**
- **豆果美食**：未找到导出功能的官方说明。
- **香哈**：未找到导出功能的官方说明。

**推断**：国内菜谱 App **不提供结构化导出**，用户无法把菜谱迁移出来。这进一步说明「导入现成国内菜谱文件」这条路在国内不成立——**只能从开源内容仓库（如 HowToCook）导入**。

### 3.3 中文场景特有的字段问题

**已核实事实：模糊单位（少许/适量/两）没有官方标准**
- 中文菜谱常见「少许」「适量」「少量」「两」（1 两 = 50 g）等模糊表述。
- **没有**任何官方或行业标准定义其量化值。
- 民间常见换算（来自百度搜索到的科普文章，**二手来源，非标准**）：「少许」≈ 三指捏一小撮 ≈ 1 g；「适量」≈ 1 茶匙 ≈ 5 ml。
- **HowToCook 的处理方式**：模板**明确禁止**「适量/少量/中量/适当」，强制 g/ml + `* 份数` 公式。这是国内项目里**最激进、最工程化**的处理。
- **YunYouJun/cook 与 zjc17 的处理方式**：**只存食材名，不存量**（`stuff: string[]` / `stuff: "腊肠,米"`），彻底回避单位问题。
- **proj.kitchen 的处理方式**：`amount` 是字符串（`"10ml"`、`"3个"`、`"1茶匙"`、`"适量"`），**保留原文**，同时提供 `units.json` 单位词表。
- **灶边的处理方式**：精确到克/毫升，`ingredients[].unit` 字段（默认 `g`）。
- **食韵味简**：`ingredients: string[]`，**无用量**。
- **豆果**：`recipeIngredient` 用「食材名: 用量」字符串，用量可含「适量」。

**对本项目的启示（推断）**：
- 中文单位的处理，国内项目分三派：**强制量化（HowToCook/灶边）**、**回避（YunYouJun/zjc17）**、**原样保留 + 词表（proj.kitchen）**。
- 本项目 DTO 的 `ingredients[].rawText`（保留原文）+ `sourceQuantity`/`sourceUnit`（可选结构化）**正是「原样保留」派**，与 proj.kitchen 思路一致，且更严谨。
- **HowToCook 是唯一「强制量化」且授权宽松的中文内容源**——导入它，本项目可以**天然避开「适量/少许」的解析难题**。

---

## 4. 版权与许可证

### 4.1 各项目许可证与内容授权

| 项目 | 代码许可 | 内容授权 | 备注 |
|---|---|---|---|
| **HowToCook** | **Unlicense** | **同 Unlicense（公有领域）** | 无单独内容条款；允许商用/修改/无需署名 |
| **proj.kitchen** | **MIT** | 同 MIT（推断，无单独内容条款） | 派生自 HowToCook |
| CookLikeHOC | **无** | **无** | 内容抄自《老乡鸡菜品溯源报告》 |
| 来做菜 YunYouJun | MIT | **未声明** | 数据来自社区腾讯/飞书表格 |
| zjc17 | GPL-3.0 | **未声明** | 数据来自腾讯表格 + 老饭骨微博 |
| 灶边 zaobian | **无** | **无** | 图片来自 Wikimedia Commons（逐张标 CC） |
| 食韵味简 | **MIT** | 同 MIT | 数据为程序化生成 |
| howtocookviewer | MIT | — | 仅代码 |
| tongque0/HowToCook-json | MIT | — | 仅转换器 |
| CookBook-KG | **无** | **无** | 数据来源「网上完全公开」 |
| XiaChuFang Corpus | — | **Unknown** | 抓取的下厨房 UGC |
| 下厨房爬虫类 | 各异 | **抓取内容，无授权** | 违反下厨房用户协议 |

### 4.2 HowToCook 的内容授权是否允许我们导入？

**已核实事实**：允许。
- Unlicense 原文明确「released into the public domain」「free to copy, modify, publish, use... for any purpose, commercial or non-commercial」。
- **不要求署名**，**允许商业使用**，**允许修改**。
- **结论：可以导入本项目，无需取得额外许可。**

**推断（建议）**：即便不要求，仍建议保留来源署名（`source.attributionText = "来源：HowToCook（Unlicense）"`、`source.url = <仓库链接>`），理由是：
1. 符合开源社区惯例；
2. 若 Unlicense 在中国法下的「放弃著作权」效力被质疑，保留署名可强化「合法来源」抗辩；
3. 对用户透明，符合本项目「保留来源/许可/署名」的既有契约。

### 4.3 国内开源菜谱项目有没有已知的版权争议/下架案例？

**已核实事实**
- 检索百度/GitHub/Gitee，**未找到**针对「菜谱内容」的公开著作权判例或下架案例。找到的「某厨房」类案件均为**商标权**纠纷，与菜谱内容版权无关。
- **已核实事实（间接相关）**：`YunYouJun/cook` 的**微信小程序**因「跳转 B 站视频被判定为导流违规」**下架**——这是**平台规则**问题，不是版权问题，但说明菜谱类小程序有平台合规风险。
- **已核实事实**：`CookLikeHOC` 因内容抄自企业报告，README 明确与 `cooklikehoc.com`（非官方站）切割，并声明「本仓库不是老乡鸡的官方仓库」——**存在潜在的权利人主张风险**，但截至调研未见公开争议。
- **注意**：这只说明**公开渠道没有**，不代表历史上没有发生过投诉。

### 4.4 导入某个国内开源项目的菜谱内容，需要满足什么条件？

**已核实事实（按许可证分类）**
- **Unlicense（HowToCook）**：无任何条件。允许商用、修改、分发，无需署名。
- **MIT（proj.kitchen、食韵味简、tongque0）**：需**保留版权声明与许可证文本**（MIT 要求「The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software」）。若只导入**数据**（非代码），MIT 的覆盖范围存在争议——**保守做法是同时保留署名与许可证**。
- **无许可证（CookLikeHOC、灶边、CookBook-KG）**：默认「保留所有权利」，**不得导入**。
- **Unknown / 抓取内容（XiaChuFang Corpus、下厨房爬虫）**：**不得导入**——同时违反来源平台用户协议与可能侵犯用户著作权。

**推断**：**HowToCook 是唯一「零条件」可直接导入的国内开源菜谱内容源。** proj.kitchen 需署名，但也可用。

---

## 5. 给本项目的建议

> 以下均为**建议/推断**，基于上文已核实事实。

### 5.1 有没有值得直接导入的国内开源菜谱数据源？

**有。`Anduin2017/HowToCook`（Unlicense，公有领域，372 道中文家常菜）。**

这是本轮调研的**重大发现**——v1.0 的内容问题可能直接解决：
- **授权干净**：Unlicense，可商用、可修改、无需署名。
- **场景契合**：中文家常菜，与「今晚吃啥」定位一致。
- **格式可解析**：固定章节模板，多个第三方项目已验证可行。
- **用量精确**：强制 g/ml + `* 份数`，**天然规避「适量/少许」难题**，契合本项目「不同单位只作参考」的定位。
- **持续维护**：102k star，2026-10 仍在更新。

**次选：`chenranj/proj.kitchen`（MIT，342 道 HowToCook 派生 JSON）**——可直接拿现成结构化结果，但需署名，且它重新引入了「适量」，质量不如直接解析 HowToCook。

### 5.2 导入格式与需要保留的字段

**建议：直接解析 HowToCook 的 Markdown，映射到本项目 `RecipeSchema`。**

字段映射（推断）：
| HowToCook 来源 | 本项目 DTO |
|---|---|
| `# <菜名>的做法` | `title`（去掉「的做法」） |
| 简介段落 | `description` |
| `预估烹饪难度：★★` | 难度（可选，本项目暂无此字段，可映射到 tags 或忽略） |
| `预估卡路里：NNN 大卡` | `calories`（若 DTO 有） |
| `## 必备原料和工具` 的 `* ` 行 | `ingredients[].rawText`（保留原文，含「（可选）」「（别称：X）」注解） |
| `## 计算` 的 `食材 = 数量 单位 * 份数` 行 | `ingredients[].sourceQuantity` / `sourceUnit`（解析成功时；失败则留空，`rawText` 保底） |
| `## 操作` 的 `1.` 行（含缩进 `- ` 子步骤） | `steps[].text`，`index` 按顺序生成 |
| `## 附加内容` | `notes`（若 DTO 有）或拼进 `description` |
| 分类目录名（`vegetable_dish` 等） | `tags` 或 `category` |
| 图片（同目录 `成品.jpg`） | `imageUrl`——**Unlicense 覆盖图片，可存**（但建议仍标注来源） |

**必须保留的来源字段**（对齐前置调研 §4.3 的 `RecipeSource`）：
- `source.provider = 'howtocook'`
- `source.url = 'https://github.com/Anduin2017/HowToCook/blob/master/dishes/...'`
- `source.license = 'Unlicense'`
- `source.attributionText = '来源：HowToCook（程序员做饭指南，Unlicense）'`
- `source.sourceId = <菜谱文件的相对路径>`（用于幂等去重）

**食材别名**：HowToCook 食材行的「（别称：X）」注解可直接喂给 `ingredient_aliases`；`StuffItem.alias`（YunYouJun/cook）与 `Ingredient.CanonicalIngredientId/Aliases`（howtocookviewer）可作为别名模型的设计参考。

### 5.3 如果没有，说明为什么，并确认上一轮结论是否调整

**结论：不需要推翻上一轮结论，但应升级。**

- 上一轮结论：「AI 起草 + JSON 导入」是 v1.0 的内容策略（因为海外项目都不能直接导入）。
- 本轮发现：**HowToCook 提供了可直接导入的公有领域中文家常菜内容**。
- **建议升级为**：
  1. **HowToCook 导入作为种子内容**（解决「冷启动无菜谱」问题，且授权干净）；
  2. **AI 起草 + 手动新增**作为补充（覆盖 HowToCook 没有的菜、用户自己的菜）；
  3. **JSON 导入**仍是用户迁移通道（对齐 `RecipeSchema`）。
- **不导入**：CookLikeHOC（无许可 + 抄企业报告）、灶边（无许可）、XiaChuFang Corpus（Unknown + 抓取下厨房）、下厨房/豆果爬虫数据（违反用户协议）、任何无许可证项目。
- **产品定位不变**：导入的是「你自己有权使用的内容」；HowToCook 属于明确授权可用的内容，可直接内置为种子源，但**仍应在 UI 标注来源与许可**，保持透明。

### 5.4 中文单位处理建议

- **HowToCook 已强制 g/ml**，导入后 `rawText` 保留原文即可，`sourceQuantity`/`sourceUnit` 可解析则填、不可解析则留空——**与现有 DTO 设计一致，无需改动**。
- 若导入 proj.kitchen 或其他含「适量」的源，**按「原样保留 rawText、不强行量化」处理**（对齐前置调研 §4.2）。
- 可参考 proj.kitchen 的 `units.json`（g/kg/ml/L/个/片/根/颗/勺/茶匙/汤匙/大匙/小匙/碗/条）作为**单位词表**的起点。

### 5.5 版权红线（在上一轮基础上补充）

1. **HowToCook（Unlicense）可导入**——这是新增的「安全区」。
2. **proj.kitchen（MIT）可导入，但须保留署名与许可证文本**。
3. **无许可证项目（CookLikeHOC、灶边、CookBook-KG）不得导入**——默认保留所有权利。
4. **抓取类数据（XiaChuFang Corpus、下厨房爬虫）不得导入**——违反来源平台用户协议，且可能侵犯用户著作权。
5. **图片**：HowToCook 的图片随内容按 Unlicense 发布，可存；其他来源的图片仍按「无明确许可不存」处理。
6. **保留署名**：即便 Unlicense 不要求，仍建议保留，以强化合法来源抗辩。

---

## 附录：一手来源清单

**国内开源项目（GitHub）**
- HowToCook：<https://github.com/Anduin2017/HowToCook>（LICENSE: <https://github.com/Anduin2017/HowToCook/blob/master/LICENSE>；模板：<https://github.com/Anduin2017/HowToCook/blob/master/dishes/template/示例菜/示例菜.md>）
- 厨房计划 proj.kitchen：<https://github.com/chenranj/proj.kitchen>（数据：<https://github.com/chenranj/proj.kitchen/tree/main/public/api>；单位词表：<https://github.com/chenranj/proj.kitchen/blob/main/public/api/units.json>）
- CookLikeHOC：<https://github.com/Gar-b-age/CookLikeHOC>
- 来做菜 YunYouJun/cook：<https://github.com/YunYouJun/cook>（类型：<https://github.com/YunYouJun/cook/blob/main/packages/cook/src/types/recipe.ts>）
- zjc17/cook.zhangjc.tech：<https://github.com/zjc17/cook.zhangjc.tech>
- 灶边 zaobian-recipes：<https://github.com/Zrwb233520/zaobian-recipes>
- 食韵味简 cook-easy（AtomGit）：<https://atomgit.com/wangchunyu114/cook-easy>（类型：<https://atomgit.com/wangchunyu114/cook-easy/blob/master/frontend/src/types/index.ts>）
- tongque0/HowToCook-json：<https://github.com/tongque0/HowToCook-json>（结构：<https://github.com/tongque0/HowToCook-json/blob/main/internal/recipe/simpleType/simple.go>）
- aiursoftweb/howtocookviewer：<https://github.com/aiursoftweb/howtocookviewer>（实体：<https://github.com/aiursoftweb/howtocookviewer/blob/master/src/Aiursoft.HowToCookViewer.Entities/Recipe.cs>、<https://github.com/aiursoftweb/howtocookviewer/blob/master/src/Aiursoft.HowToCookViewer.Entities/Ingredient.cs>）
- zkeq/vibe-cook-backend：<https://github.com/zkeq/vibe-cook-backend>
- ngl567/CookBook-KG：<https://github.com/ngl567/CookBook-KG>
- SmartFlowAI/TheGodOfCookery（食神）：<https://github.com/SmartFlowAI/TheGodOfCookery>
- TheSecondStep/xcf_recipe：<https://github.com/TheSecondStep/xcf_recipe>
- AlexanderJ-Carter/MyCook：<https://github.com/AlexanderJ-Carter/MyCook>

**数据集 / 格式标准**
- XiaChuFang Recipe Corpus：<https://opendatalab.org.cn/OpenDataLab/XiaChuFang_Recipe_Corpus>
- 论文（Counterfactual Recipe Generation）：<https://arxiv.org/abs/2210.11431>
- ChineseFoodNet：<https://opendatalab.org.cn/OpenDataLab/ChineseFoodNet>
- schema.org/Recipe：<https://schema.org/Recipe>
- 百度结构化数据工具：<https://ziyuan.baidu.com/college/articleinfo?id=721>
- 百度知识图谱开放平台：<https://kgopen.baidu.com/>

**平台 / 版权**
- 豆果美食菜谱页（内嵌 schema.org/Recipe）：<https://www.douguo.com/cookbook/3226604.html>
- 下厨房菜谱页（无结构化标记）：<https://www.xiachufang.com/recipe/106423167/>
- 美食杰菜谱页（无结构化标记）：<https://www.meishij.net/zuofa/xihongshichaojidan.html>
- 老乡鸡《菜品溯源报告》（CookLikeHOC 内容来源）：<https://www.lxjchina.com.cn/display.asp?id=4226>（调研时返回 404，README 引用链接）
- The Unlicense：<https://unlicense.org>
- 《中华人民共和国著作权法》（2020 修正）：<https://www.gov.cn/guoqing/2021-10/29/content_5647633.htm>

**关联内部资料**
- 上一轮海外项目调研：`.trellis/tasks/10-14-m3-recipes-recommend/research/recipe-content-sources.md`
- 冻结 DTO 契约：`src/shared/schemas.ts`
- 父任务技术方案：`.trellis/tasks/09-29-wfd-product-planning/design.md`
