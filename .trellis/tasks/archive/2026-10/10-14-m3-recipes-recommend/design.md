# M3 技术方案：菜谱内容来源、数据模型与推荐

> 归属父任务 M3。父 `design.md` §3（架构边界）、§4.2（菜谱与推荐）、§7（交付分期）是本文件的上位约束。
> 调研依据：`research/recipe-content-sources.md`（海外项目与版权）、`research/chinese-recipe-projects.md`（国内项目）。

## 1. 决策摘要

M3 要回答一个问题：**菜谱内容从哪来，怎么进系统，怎么参与推荐。**

| 议题 | 决策 | 依据 |
|---|---|---|
| 内容来源 | **HowToCook 种子 + 手动新增 + JSON 导入**，三条路径 | §2 |
| 不做 | URL 抓取、AI 起草、内容管理后台 | §2.2 |
| 导入时机 | **构建时转换**为内置 JSON，随镜像发布 | §3.2 |
| 图片 | v1.0 **不带图**，字段保留 | §3.4 |
| 工具行 | **标记不丢弃**（`isTool`） | §3.3 |
| 匹配阶梯 | 扩展 `resolveIngredientByName` 到第 2、3 级；菜谱侧**只读不建** | §5 |
| 数据模型 | `recipes` / `recipe_ingredients` / `recipe_steps` 三表，**不为 provider payload 预留列** | §4 |
| DTO 调整 | `RecipeSource.url` 改为 nullable | §4.3 |

## 2. 内容来源

### 2.1 HowToCook 作为种子内容（已核实）

`Anduin2017/HowToCook`（程序员做饭指南），主会话克隆仓库逐项核实：

| 项 | 核实结果 |
|---|---|
| 许可证 | **The Unlicense**（LICENSE 原文：「released into the public domain… free to copy, modify, publish, use, compile, sell, or distribute」） |
| 授权链 | PR 模板强制贡献者勾选「确保内容不涉及版权内容，并授权 Unlicense」——**是明确授权，不是默认沉默** |
| 菜谱数 | **372 道**（373 个 `.md` 减 1 个模板） |
| 分类 | 11 类（水产/早餐/调料/甜品/饮品/荤菜/半成品/汤/主食/素菜 等） |
| 体量 | Markdown 共 **1.6M**，可整包内置 |
| 章节一致性 | **372/372** 全部含且仅含 4 个 `##` 章节：必备原料和工具 / 计算 / 操作 / 附加内容 |
| 图片 | 353 张，179 道菜有图 |

**Unlicense + 主动授权声明**意味着可自由复制、修改、商用、**不要求署名**。这是国内开源菜谱里授权最干净的一份。

**为什么是它**：菜谱内容问题是 v1.0 的最大不确定性（父 `design.md` §5 把「菜谱 API 授权」列为风险项）。HowToCook 一次性消除了这个风险——372 道中文家常菜、授权链完整、无需外部依赖、无需网络。

### 2.2 明确不做

| 不做 | 原因 |
|---|---|
| **URL 抓取** | 下厨房用户协议第 12/17/22 条明确禁止复制与平台外使用；robots.txt `Disallow: /recipe/*`。豆果协议 7.1 条禁止「机器人、蜘蛛等程序…下载」。且父 PRD 已规定不得以未授权抓取作为 MVP 数据源。 |
| **AI 起草** | 用户于本轮明确取消。HowToCook 已提供种子内容，AI 起草不再必要。 |
| **内容管理后台** | 用户明确要求。参考「阅读器导入书源」思路：不做 CRUD 管理界面，只做导入 + 手动新增。 |
| **可配置抓取规则（「书源」）** | 调研结论：**菜谱领域不存在这种机制**。Mealie/Tandoor/Nextcloud Cookbook 全部依赖 `recipe-scrapers` 的硬编码站点解析器（667 个），用户不可配置。小说站结构同质（章节列表+正文），菜谱站结构各异且正文无稳定锚点——规则引擎收益极低。 |
| **其他国内开源项目** | CookLikeHOC（24.8k star）**无许可证**且内容抄自企业报告；灶边**无许可证**；XiaChuFang Corpus（152 万条）**license Unknown** 且抓取下厨房；食韵味简 MIT 但 3000 道是**程序化生成的合成数据**。全部不可用。 |
| **CookLang 解析器** | 格式有价值（唯一有正式 EBNF、git 友好），但 v1.0 无手写菜谱需求。解析器接口留好，后续可加。 |

## 3. 导入管线

### 3.1 三条录入路径共用一套写入逻辑

```text
构建时：HowToCook .md  ──parse──┐
运行时：JSON 粘贴/上传   ──parse──┼──> RecipeImportInput ──> 同一写入函数 ──> SQLite
运行时：应用内表单      ──form───┘
```

三条路径产出同一个中间结构 `RecipeImportInput`，由**同一个服务函数**落库。区别只在解析器，不在写入逻辑。

### 3.2 构建时转换（HowToCook）

**决策：构建时转换为内置 JSON，不在运行时解析 Markdown。**

- 脚本 `scripts/import-howtocook.mjs`：读 HowToCook 仓库（作为 git submodule 或构建期下载）→ 解析 Markdown → 输出 `src/server/data/recipes.json`。
- 产物**进版本库**，可审查、可 diff、可回滚。
- 解析逻辑只跑一次，运行时零成本。
- 内容更新 = 更新 HowToCook 版本 → 重跑脚本 → 提交 JSON diff。

**代价**：内容更新需要重新构建镜像。可接受——菜谱内容不是高频变更数据。

**解析规则**（基于 372 道菜的实测）：

| 章节 | 规则 |
|---|---|
| `# 标题` | `去掉「的做法」后缀` → `RecipeSource.title` |
| 首段描述 | 保留为菜谱简介（可选字段） |
| `## 必备原料和工具` | 逐行取列表项 → 食材候选；用工具词表标记 `isTool` |
| `## 计算` | 解析 `名称 = 数量 单位 * 份数` → `sourceQuantity` / `sourceUnit` |
| `## 操作` | 有序列表项 → `steps[]`；嵌套子项合并进父步骤文本 |
| `## 附加内容` | 丢弃（是背景知识/变体说明，不是烹饪步骤） |

**列表符号**：实测 `- ` 5641 行、`* ` 1222 行、`+ ` 18 行——**三种都要支持**。

**`## 计算` 的解析容错**（实测 2499 行）：

| 形态 | 占比 | 处理 |
|---|---|---|
| `名称 = 数量 单位`（阿拉伯数字） | **94.3%** | 直接解析 |
| 中文数字（`香叶 = 两片`、`大葱 半根`、`草鱼 大约三斤`） | 5.7% | 中文数字转换表（一二三四五六七八九十、两、半） |
| 范围值（`白糖 6-15 g`） | 少量 | 取区间，或取中值；保留 `rawText` 原文 |
| `* 份数` 后缀 | 少量 | 剥离后缀，份数信息不参与匹配 |
| 无法解析 | 少量 | `sourceQuantity`/`sourceUnit` 置 `null`，**保留 `rawText`** |

**关键原则：解析失败不丢数据。** 任何解析不出的用量行都以 `rawText` 原文保留、数量置 null——「不同单位只作参考」的展示原则（父 `design.md` §4.1 不变量 5）本来就允许这种情况。

### 3.3 工具行的处理

`## 必备原料和工具` 把**工具和食材混在一起**（实测 2634 行中 171 行是工具，占 6.5%）：

```text
- 巴沙鱼          ← 食材
- 密封袋          ← 工具
- 量杯            ← 工具
- 厨房秤（可选）   ← 工具
```

**决策：标记而非丢弃。**

- 每条原料带 `isTool: boolean`。
- **展示时保留**（菜谱完整性：用户需要知道要准备什么工具）。
- **匹配时跳过**（推荐逻辑不把「密封袋」当成库存食材去找）。
- 词表 `src/shared/kitchen-tools.ts`：约 60 个常见厨具词根（锅/铲/勺/刀/板/碗/盘/盆/筷/夹/刷/筛/秤/杯/纸/袋/膜/机/炉/箱/器/具/钳/剪/签/叉/盖/屉/杖/针/布/套/篮/架/垫/罩/壶/瓶/罐/盒/桶…）。

**为什么不丢弃**：丢弃会让菜谱展示不完整；而「密封袋」出现在食材列表里会让用户困惑。标记是唯一同时满足两者的做法。

### 3.4 图片

**决策：v1.0 不带图。**

- 353 张图在 Unlicense 下可用，但会显著增大镜像（HowToCook 仓库 217M，图片占绝大部分）。
- 菜谱文字已足够支撑「今晚吃啥」的决策。
- `Recipe.imageUrl` 字段**保留**，全部置 `null`；UI 已处理 null（`imageUrl: z.url().nullable()`）。
- 后续如需，作为独立增量（图片打包 + 缓存策略）单独评估。

## 4. 数据模型

### 4.1 迁移 `005_recipes.sql`

```sql
-- 005_recipes.sql
-- 菜谱目录。只存授权明确的内容（v1.0 = HowToCook 种子 + 用户手动新增）。
-- 不为任何 provider 的原始 payload 预留列：更换数据源不应要求改表。
-- 注意：表描述必须写在表名与 `(` 之间，写在语句外会被 SQLite 丢弃
-- （见 .trellis/spec/backend/database-guidelines.md → Schema Comments）。

CREATE TABLE recipes
  -- 一道菜一行。只存授权明确的内容。
  -- 不存 provider 原始 payload：数据源格式不得焊死在表结构里。
(
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  category      TEXT,                  -- 分类，可空
  summary       TEXT,                  -- 简介，可空
  provider      TEXT NOT NULL,         -- 'howtocook' | 'manual'
  source_id     TEXT NOT NULL,         -- 来源内唯一标识
  source_url    TEXT,                  -- 可空：手动新增无外部链接
  attribution   TEXT NOT NULL,         -- 必须原样展示的署名文案
  license       TEXT NOT NULL,         -- 授权标识；未知不得落库
  image_url     TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE recipe_ingredients
  -- 菜谱的一条原料。position 保证展示顺序。
  -- ingredient_id 为 null = 未匹配（推荐时表现为「缺少食材」）。
(
  recipe_id       TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL,    -- 展示顺序
  raw_text        TEXT NOT NULL,       -- 来源原文，用于「不同单位只作参考」
  name            TEXT NOT NULL,       -- 解析出的食材名（未解析则等于 raw_text）
  -- 规范化食材关联。null = 未匹配。删食材时置空，不级联删除菜谱。
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  source_quantity REAL,
  source_unit     TEXT,
  is_tool         INTEGER NOT NULL DEFAULT 0,  -- 0/1；工具行不参与推荐匹配
  PRIMARY KEY (recipe_id, position)
);

CREATE TABLE recipe_steps
  -- 菜谱的一个烹饪步骤。position 为 1-based。
(
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,          -- 1-based
  text      TEXT NOT NULL,
  PRIMARY KEY (recipe_id, position)
);

CREATE INDEX idx_recipes_provider ON recipes(provider, source_id);
CREATE INDEX idx_recipe_ingredients_ingredient ON recipe_ingredients(ingredient_id);
```

**设计要点**：

- **`recipes` 不存 provider payload**。父 `design.md` §3 要求「不为可能的多个供应商提前构建复杂插件框架」，父 `prd.md` 要求「更换菜谱数据源不应要求重做库存模型」。存原始 payload 会把数据源格式焊死在表结构里。
- **`recipe_ingredients.ingredient_id` 用 `ON DELETE SET NULL`**：与库存一致——词表整理不应删掉菜谱。删食材后菜谱该行变「未匹配」，推荐时显示为「缺少食材」。
- **`is_tool` 是 INTEGER 0/1**：SQLite 无布尔类型，与现有表的 CHECK 约束风格一致。
- **`position` 作主键一部分**：保证顺序稳定，且天然去重。

### 4.2 与冻结 DTO 的映射

`src/shared/schemas.ts:179-210` 的 `Recipe` DTO 保持不变（除 §4.3 的一处调整）：

| DTO 字段 | 表来源 |
|---|---|
| `Recipe.id` | `recipes.id` |
| `Recipe.source.{provider,sourceId,title,url,attributionText,license}` | `recipes.{provider,source_id,title,source_url,attribution,license}` |
| `Recipe.imageUrl` | `recipes.image_url` |
| `Recipe.ingredients[].{rawText,ingredientId,sourceQuantity,sourceUnit}` | `recipe_ingredients` 对应列 |
| `Recipe.steps[].{index,text}` | `recipe_steps.position/text` |

`is_tool` **不进 DTO**——它是导入期的内部分类，推荐服务在服务端过滤，前端不需要知道。

### 4.3 DTO 调整：`RecipeSource.url` 改为 nullable

**现状**：`url: z.url()`（必填）。

**问题**：手动新增的菜谱没有外部来源 URL。用合成 URL（`local://...`）会在数据里写入一个假事实，且若 UI 将来渲染为链接就是死链。

**决策**：改为 `url: z.url().nullable()`。

**依据**：
- `source.url` 在当前 UI 中**完全未被使用**（`RecipeDetailScreen.tsx:81-84` 只用 `source.title` 和 `source.attributionText`）。
- `imageUrl` 已是 nullable，风格一致。
- nullable 是诚实的表达：没有来源链接就是没有。

这是 M3 唯一需要改动的 DTO 字段。

## 5. 食材匹配

### 5.1 扩展已有的匹配阶梯

`src/server/modules/ingredients/service.ts` 的 `resolveIngredientByName` 是**匹配的唯一入口**，其注释已规定 M3 的扩展方式：

> M2 只实现第 0、1 级：归一化 + 规范名精确相等；未命中返回 `null`。
> M3 在此扩展第 2 级（`ingredient_aliases` 精确相等）与第 3 级（双向包含，取最长匹配）。
> 扩展时保持「有序、首个命中即停」，不要在别处另起一套匹配。

M3 按此实现：

| 级 | 规则 | 例 |
|---|---|---|
| 0 | 归一化（全角→半角、折叠空白） | `西红柿 ` → `西红柿` |
| 1 | 规范名精确相等 | `西红柿` = `西红柿` |
| 2 | **别名表精确相等** | `番茄` → 别名 → `西红柿` |
| 3 | **双向包含，取最长匹配** | `大西红柿` ⊃ `西红柿`；`西红柿块` ⊃ `西红柿` |

**第 3 级的「最长匹配」**：若多个食材名都是候选的子串，取最长者。`小白菜` 同时包含 `白菜` 与 `小白菜`，取 `小白菜`。

**为什么不做相似度**：`ingredient-names.ts` 已记录理由——`白菜`/`小白菜`/`娃娃菜` 是三种不同的菜，任何相似度算法都会混淆，然后推荐出用户冰箱里没有的菜。静默的错误匹配比「缺少食材」这个诚实答案糟糕得多。

### 5.2 菜谱侧只读，绝不创建食材

`src/server/modules/ingredients/service.ts` 的 `ensureIngredientForName` 注释已明确：

> ⚠️ **只允许在「用户亲手输入了这个名字」的路径上调用。**
> - 库存的手动录入：可以。
> - 菜谱侧解析原料名（M3）：**禁止**。菜谱侧只能 `resolveIngredientByName` 做只读解析，未命中就留空。换一个菜谱数据源就会把用户词表污染一遍。

M3 严格遵守：**导入 372 道 HowToCook 菜谱不会创建任何一个食材条目。** 未匹配的原料 `ingredient_id` 留 `null`，推荐时显示为「缺少食材」。

**这是可接受的**：HowToCook 有 1010 个去重食材名，若全部灌入，用户的「常用食材」会从几十条变成一千条，且大部分永远不会被用到。用户实际库存里有什么，词表里才有什么——这个边界必须守住。

**匹配改善的正道**：用户手动维护别名（M2 已有 `ingredient_aliases` 表与接口），或在库存录入时输入 HowToCook 里的名字。

### 5.3 别名表的填充策略

M3 **不预置**任何别名。理由：预置别名等于替用户决定「番茄 = 西红柿」，而用户可能有意区分（比如「圣女果」和「番茄」）。

后续可考虑的方向（不在 M3）：导入后展示「N 个菜谱原料未匹配」，引导用户一键建立别名。这属于体验优化，不是 M3 的验收项。

## 6. 推荐服务

### 6.1 模块边界

`src/server/modules/recommend/service.ts`：

- **只依赖**规范化食材（`ingredients`）与菜谱结构（`recipes`/`recipe_ingredients`）。
- **不知道**任何来源字段格式——不 import 任何 `sources/*`，不 branch on `provider` 值。
- 通过 `RecipeSource` 接口（`src/server/modules/recipes/sources/local.ts`）取菜谱。该接口已存在，M3 只需实现 `local.ts` 的真实版本（当前是返回空数组的 M0 占位）。

### 6.2 两个入口

| 入口 | 逻辑 |
|---|---|
| **手动多选**（`mode: 'manual'`） | 用户选主食材 → 命中全部所选主食材的菜谱优先 → 不足时才展示部分匹配项并标注 |
| **到期日优先**（`mode: 'expiring'`） | 按库存中最近到期的食材排序推导候选菜谱 |

**排序规则**（父 `prd.md` 验收标准）：

- `matchKind: 'full'` 优先于 `'partial'`。
- 到期日**只影响排序**，不用于食品安全判断；过期库存不自动删除、不排除推荐。
- 14 天「最近做过」**只加标识**，不隐藏卡片、不改变排序、不使卡片看起来不可选。

### 6.3 `full` / `partial` 判定

`IngredientMatchSchema`（`src/shared/schemas.ts`）已冻结：

```ts
{ ingredientId, name, inventoryItemIds, hasStock, expiringInDays, isExpired }
```

- 对菜谱的每条**非工具**原料（`is_tool = 0`），用 `resolveIngredientByName` 解析。
- 解析到 `ingredient_id` 且该食材在库存中（`inventory_items.ingredient_id` 命中且 `quantity > 0`）→ `hasStock: true`。
- **全部**原料 `hasStock` → `matchKind: 'full'`；否则 `'partial'`。
- `ingredient_id` 为 null 的原料 → 计入 `missingIngredientNames`。

**调味品不参与 full/partial 判定**：父 `prd.md` 规定「低价值调味品不要求精确扣减」。盐/糖/油/醋等基础调味品若计入 `full` 判定，几乎没有任何菜谱能成为 `full`。需要一个基础调味品词表（`src/shared/pantry-staples.ts`），这些原料展示但**不参与匹配判定**。

## 7. 前端

| 屏幕 | 变更 |
|---|---|
| `RecommendScreen` | 接真实推荐 API；两个入口；已有/缺少标签；最近做过标识 |
| `RecipeDetailScreen` | 展示完整步骤与署名（已存在，接真实数据） |
| **新增** `RecipeImportScreen` | JSON 粘贴框（主）+ 文件上传（次）；导入结果摘要（成功 N 条 / 失败原因） |
| **新增** `RecipeFormScreen` | 手动新增单个菜谱的表单 |
| `ProfileScreen` | 「菜谱管理」入口（导入 + 手动新增）——M2 已留占位 |

**导入入口形态**：粘贴 JSON 为主（用户从别处复制内容直接粘），文件上传为辅。

## 8. 权衡与风险

| 议题 | 选择 | 代价 / 控制 |
|---|---|---|
| 构建时转换 vs 运行时解析 | 构建时 | 内容更新需重新构建镜像；换来运行时零成本、产物可 diff 可审查 |
| 带图 vs 不带图 | 不带图 | 菜谱视觉吸引力下降；换来镜像体积可控。字段保留，后续可加 |
| 工具行标记 vs 丢弃 | 标记 | 需要维护一份工具词表；换来展示完整且匹配正确 |
| 预置别名 vs 不预置 | 不预置 | 初始匹配率低（HowToCook 1010 个食材名 vs 用户库存几十条）；换来不替用户做决定。匹配率随用户录入自然提升 |
| 解析失败置 null vs 报错 | 置 null + 保留 rawText | 少量菜谱用量信息不完整；换来导入不中断、原文可追溯 |
| 菜谱侧不建食材 | 只读解析 | 初始「缺少食材」标签偏多；换来词表不被污染（父 PRD 硬约束） |

**最大风险**：HowToCook 的食材名与用户库存名不匹配 → 推荐质量低。

**控制**：
1. 用户录入库存时输入的名字若与 HowToCook 一致，自动匹配。
2. 别名表让用户手动建立映射（M2 已有能力）。
3. M3 验收不依赖匹配率达标——验收的是「机制正确」（full 优先、到期日排序、最近做过标识），不是「匹配率 80%」。匹配率是内容运营问题，不是代码问题。

## 9. 验收与回退

### 验收

父任务 `prd.md` 的验收标准全部适用。M3 补充：

- [ ] `scripts/import-howtocook.mjs` 可重复运行，产物 `src/server/data/recipes.json` 稳定（同输入同输出）。
- [ ] 372 道菜全部导入成功，无解析崩溃。
- [ ] 解析失败的用量行以 `rawText` 保留，`sourceQuantity` 为 null。
- [ ] 工具行被标记 `isTool: true`，且不出现在推荐匹配中。
- [ ] 导入**不创建任何** `ingredients` 记录（断言导入前后 `ingredients` 行数不变）。
- [ ] 手动新增菜谱可保存、可展示、可被推荐。
- [ ] JSON 导入：合法 JSON 成功；非法 JSON 给出可读错误而非 500。
- [ ] `license` 缺失或未知的导入记录**被拒绝**（父 `design.md` §4.2 硬约束）。
- [ ] 推荐：full 优先于 partial；到期日排序生效；14 天边界（恰好 14 天）；过期仍可推荐；空库存走 empty 态。
- [ ] `npm run typecheck && npm run lint && npm test && npm run build` 全绿。

### 回退点

- **HowToCook 内容不可用**（仓库消失/许可证变更）：`recipes.json` 已进版本库，不依赖上游可用性。极端情况下清空 JSON，产品仍可运行（手动新增 + JSON 导入），只是推荐覆盖面为零——需明确告知用户，而非静默降级。
- **解析器产出错误数据**：JSON 产物可 diff，问题条目可手工修正后提交。
- **迁移失败**：`005_recipes.sql` 是纯新增表，不触碰已有表；回退 = 恢复备份（父 `design.md` §6 的既有机制）。
