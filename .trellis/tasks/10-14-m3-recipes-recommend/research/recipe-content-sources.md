# 菜谱内容来源、导入格式与版权边界调研

> 归属任务：`.trellis/tasks/10-14-m3-recipes-recommend`（M3 菜谱来源边界与推荐）
> 调研日期：2026-10-16
> 范围：开源菜谱项目的数据模型与导入机制、菜谱数据格式标准、抓取/导入的法律与版权问题、对本项目的建议
> 说明：本报告只核对官方文档、GitHub 源码、法条原文与判例原文。**「已核实事实」与「推断/建议」严格区分**。本报告是产品决策研究，不构成法律意见。

---

## 0. 结论先行

- **推荐导入格式（1–2 个候选）**：
  1. **内部规范 JSON**（与 `src/shared/schemas.ts` 的 `RecipeSchema` 对齐）作为**唯一权威导入格式**——导入与手动新增共用同一套数据模型，最简单、最可控。
  2. **CookLang `.cook`** 作为**手写 / 版本控制格式**——纯文本、有正式 EBNF、git 友好、Tandoor 已实现导入器，适合「用户自己写菜谱」。
  3. **schema.org/Recipe JSON-LD** 作为**从其他工具迁移的兼容格式**（可选、非 v1.0 必需）——它是事实标准，但导入时必须由用户声明「内容来源合法」，且 `license` 未知不得落库。
- **推荐字段标准**：以内部 DTO 为准，**不直接采用 schema.org 字段名**；导入时做一层映射（`recipeIngredient` → `rawText`、`recipeInstructions` → `steps[].text`、`author`/`url` → `source.attributionText`/`source.url`）。`ingredients[].rawText` 永远保留原文，`ingredientId` 只做规范化映射。
- **导入与手动新增共用模型**：同一个 `Recipe` 结构 + 同一个 `RecipeSource`。手动新增即 `provider: 'local'`；导入保留来源 `provider`/`license`/`attributionText`。两者走**同一条写入路径**，导入器只做「解析 → 规范化 → 写库」。
- **版权红线（必须写进实现）**：
  1. `license` 未知 → **不持久化**（已有契约，`schemas.ts` 注释）。
  2. **不抓取未授权网站**（下厨房、豆果的用户协议明确禁止机器人/蜘蛛抓取）。
  3. **不能因为网站发布了 schema.org JSON-LD 就认为获得内容授权**（schema.org 的 CC BY-SA 许可只覆盖**词表**，不覆盖用词表标记的**内容**）。
  4. **图片单独处理**：图片通常是受保护的摄影作品，权利常独立于文字；无明确许可不存图。
  5. 保留 `attributionText` 原样展示；不删改署名。
  6. 个人自用/自托管不是绝对安全区：中国《著作权法》第 24 条(一)「为个人学习、研究或者欣赏」是合理使用抗辩，但**公网可访问（即使有密码）可能触及信息网络传播权**。

---

## 1. 开源菜谱项目的做法

### 1.1 Mealie（`mealie-recipes/mealie`，AGPL-3.0）

**已核实事实：数据模型**
源码 `mealie/db/models/recipe/recipe.py` 的 `RecipeModel`（`__tablename__ = "recipes"`）字段：
`id`(GUID)、`slug`、`group_id`、`user_id`、`rating`、`name`、`description`、`image`、`total_time`/`prep_time`/`perform_time`（各有 `_seconds` 版本）、`recipe_yield`、`recipe_yield_quantity`、`recipe_servings`、`date_added`、`date_updated`、`org_url`、`name_normalized`/`description_normalized`（检索用，Postgres 用 `gin_trgm_ops`）、`last_made`、`recipeCuisine`、`is_ocr_recipe`。
关系：`assets`、`nutrition`、`recipe_category`、`tools`、`recipe_ingredient`、`recipe_instructions`、`settings`、`tags`、`notes`、`extras`(ApiExtras)、`comments`、`timeline_events`、`share_tokens`、`meal_entries`。
食材与步骤拆成独立模型：`RecipeIngredientModel`（`ingredient.py`，737 行）、`RecipeInstruction`（`instruction.py`，57 行）。

**已核实事实：导入机制**
`mealie/services/recipe/import_workflow/` 是一套「编译 + 步骤」流水线：
- `compilers/`：`base.py`、`structured_data.py`、`web_page.py`、`image.py`、`transcription.py`
- `steps/`：`build_recipe.py`、`compile_source.py`、`resolve_organizers.py`、`translate_recipe.py`
- `workflow.py`、`context.py`、`recipe_conversion.py`

`compilers/structured_data.py` 的 `StructuredDataCompiler` 直接吃 **schema.org JSON / 含 `ld+json` 的 HTML / 纯文本**，无需 AI（用 `extract_json_ld_data_from_html`、`find_image`）；另有 OpenAI 编译路径（`services/openai/`）。

**已核实事实：抓取机制**
`mealie/services/scraper/`（`scraper.py`、`recipe_scraper.py`、`recipe_bulk_scraper.py`、`scraper_strategies.py`、`fetch.py`、`cleaner.py`）依赖 Python 库 `recipe_scrapers`（`safe_scrape_html`、`BROWSER_IMPERSONATIONS`、`SCRAPER_TIMEOUT`）。有 `ABCScraperStrategy` 抽象，以及 `prefer_structured_instructions`（在站点专用解析与结构化 JSON-LD 之间取舍）。

**是否支持手动新增**：是（前端有 recipe editor）。
**是否有「书源」式可配置抓取规则**：否。抓取规则来自 `recipe_scrapers` 的**硬编码站点解析器**，用户不可配置。

---

### 1.2 Tandoor Recipes（`TandoorRecipes/recipes`，AGPL-3.0 + Commons Clause）

**已核实事实：数据模型**（`cookbook/models.py`）
- `Recipe`：`name`、`description`、`servings`、`servings_text`、`diameter`、`image`、`storage`、`file_uid`/`file_path`、`link`、`cors_link`、`keywords`(M2M)、`steps`(M2M)、`working_time`、`waiting_time`、`internal`、`nutrition`、`properties`(M2M)、`private`、`shared`、**`source_url`**、`created_by`/`created_at`/`updated_at`、`space`。
- `Ingredient`：`food`(FK)、`unit`(FK)、`amount`(Decimal)、`note`、`is_header`、`no_amount`、`order`、**`original_text`**、`space`。
- `Step`：`name`、`instruction`、`ingredients`(M2M)、`time`、`order`、`file`、`show_as_header`、`show_ingredients_table`、`step_recipe`、`space`。
- 规范化表：`Food`(TreeModel)、`Unit`、`UnitConversion`、`FoodProperty`、`PropertyType`(NUTRITION/ALLERGEN/PRICE/GOAL/OTHER)。
- 其他：`RecipeImport`、`ImportLog`、`RecipeBook`。

> 对照本项目：Tandoor 的 `Ingredient.food` ↔ 本项目的 `ingredientId`；`Ingredient.unit`/`amount` ↔ `sourceUnit`/`sourceQuantity`；`Ingredient.original_text` ↔ `rawText`；`Recipe.source_url` ↔ `source.url`。**本项目 DTO 与 Tandoor 的思路高度一致。**

**已核实事实：导入体系**（`cookbook/integration/`，每个格式一个类，继承 `Integration`）
支持导入的格式（`docs/features/import_export.md` 一手文档）：Default(Tandoor zip)、Nextcloud、Mealie、Chowdown、Safron、Paprika(`.paprikarecipes`)、ChefTap、Pepperplate、RecipeSage(JSON-LD)、Rezeptsuite.de、Domestica、MealMaster、RezKonv、OpenEats、Plantoeat、CookBook Manager(YAML)、**Cooklang(`.cook`)**、CopyMeThat、Mela、Cookmate、PDF(实验)、Gourmet、Pestle。
文档明确「**导入优先于导出**」（多数格式导出未实现，表格标 ⌚）；Default 是唯一「结构化到易于机器读取」的格式，且导入需 zip 而非裸 JSON。

**已核实事实：URL 抓取**
`cookbook/helper/recipe_url_import.py` 用 `recipe_scrapers` 的 scrape 对象转成基于 `ld+json` 的 json（`steps`/`name`/`description`/`servings`/`working_time`/`waiting_time`/`image_url`/`keywords`/`source_url`）。

**已核实事实：Paprika `.paprikarecipes` 格式**（源码 `cookbook/integration/paprika.py`）
`.paprikarecipes` = zip 内含 **gzip 压缩的 JSON**。每条 JSON 字段：`name`、`description`、`servings`、`cook_time`、`prep_time`、`directions`、`notes`、`nutritional_info`、`source`、`source_url`、`categories`、`ingredients`（**单个换行分隔的字符串**，非结构化数组）、`image_url`、`photo_data`（base64）。

**是否有「书源」式可配置抓取规则**：否。`cookbook/connectors/`（`connector.py`、`connector_manager.py`、`homeassistant.py`）是**集成连接器**（如 Home Assistant），不是抓取规则配置。

---

### 1.3 Nextcloud Cookbook（`nextcloud/cookbook`，AGPL-3.0，645 stars）

**已核实事实：数据模型 = 文件优先**
每道菜一个文件夹 + `recipe.json`（+ 图片 + 导入时保存的 `import.html`）。数据库**只做搜索索引**：`lib/Db/RecipeDb.php:8-10` 定义表 `cookbook_names`(`recipe_id`,`name`,`date_created`,`date_modified`,`user_id`)、`cookbook_keywords`、`cookbook_categories`。
`lib/Service/RecipeService.php`：`addRecipe($json, $importedHtml)` 校验 `name` 必填、写 `recipe.json`、图片 URL 下载到本地（含 SSRF 防护 `allow_local_address => false` / `LocalServerException`，注释明确 fail closed）；`downloadRecipe(string $url): File` 支持 URL 导入。

**已核实事实：导入机制**
`lib/Service/RecipeExtractionService.php`：`parse(\DOMDocument $document, ?string $url)` 依次尝试 `HttpJsonLdParser`（JSON-LD）与 `HttpMicrodataParser`（Microdata），失败抛 `HtmlParsingException`。**只解析 schema.org 结构化数据，不做站点专用规则。**

**是否有「书源」式可配置抓取规则**：否。

---

### 1.4 Grocy（`grocy/grocy`，MIT，9591 stars）

**已核实事实：数据模型**（`migrations/0025.sql`、`0043.sql`、`0045.sql`）
- `recipes`：`id`、`name`(TEXT NOT NULL)、`description`(TEXT)、`row_created_timestamp`。
- `recipes_pos`：`id`、`recipe_id`、`product_id`、`amount`(INTEGER)、`note`、`row_created_timestamp`。
- `recipes_nestings`（菜谱嵌套：一个菜谱可作另一个的原料）+ `recipes_nestings_resolved` 视图；视图 `recipes_fulfillment`。

**关键设计**：菜谱原料**直接外键到 `products`（库存商品）**，recipe 与 inventory 共用同一实体，**没有「规范化食材 vs 商品名」两层**。**没有步骤/instructions 模型**——Grocy 的「菜谱」本质是「一组商品 + 用量」。
**导入机制**：**无 URL 抓取/导入**，靠手动录入 + 数据生成脚本（`.devtools/data_generation_scripts/9999_lots_recipes.php`）。

---

### 1.5 RecipeSage（`julianpoy/recipesage`，974 stars，仓库未声明 license 字段）

**已核实事实：导入/导出**
`packages/express/src/routes/import/job/jsonld.ts`（JSON-LD 导入）、`recipekeeper.ts`（Recipe Keeper 导入）、`packages/express/src/routes/recipes/jsonLd.ts`（JSON-LD 导出）、`packages/express/src/routes/ml/getRecipeFromDocument.ts`、`getRecipeFromOCR.ts`、`getRecipeFromPDF.ts`。Tandoor 文档称其导出格式为 JSON-LD。

---

### 1.6 CookLang（`cooklang/spec` MIT 698 stars；`cooklang/cooklang-rs` MIT 124 stars）

**已核实事实：格式**
`cooklang/spec` 有 `EBNF.md`、`conventions.md`、`examples/*.cook`、`proposals/`（front-matter、sections、servings、yield-metadata、optional-components 等）、`tests/canonical.yaml`。

语法（`README.md` 原文）：
- `@` 定义食材，多词用 `{}` 收尾（`@ground black pepper{}`）；`{2}` 数量；`%` 分隔数量与单位（`@bacon strips{1%kg}`，分数 `{1/2%tbsp}`）。
- **空行分隔步骤**；行尾 `\` 强制步内换行。
- `--` 行注释、`[- ... -]` 块注释。
- YAML front matter（`---` 包裹，如 `title:`、`tags:`）。
- `#` 厨具；`~` 计时器（`~{25%minutes}`、命名 `~eggs{3%minutes}`）；`>` 笔记；`==Dough==`/`= Dough` 分节。
- `@onion{1}(peeled and finely chopped)` 简写处理法；`@./sauces/Hollandaise{150%g}` 引用其他菜谱；`@?chilli flakes{1%pinch}` / `#?splatter guard{}` 可选成分（可选性属于每次出现，不合并数量）。

EBNF 自述「WIP, the EBNF is outdated and doesn't contain latest changes yet」。

生态：CookCLI、Obsidian 插件、官方 iOS/Android app、playground、多编辑器语法高亮。**纯文本 → 天然适合 git 版本控制与手写。**

---

### 1.7 recipe-scrapers（`hhursev/recipe-scrapers`）——最接近「书源」的东西

**已核实事实**
`README.rst`：从 HTML 解析菜谱，支持标准 HTML 结构、**Schema.org markup（含 JSON-LD、Microdata、RDFa）或 OpenGraph**。`recipe_scrapers/` 下 `.py` 文件 **667 个**（≈ 600+ 站点专用解析器）。API：`scrape_me(url)`、`scrape_html(html, url)`、`scraper.to_json()`。
明确声明：**"This package does not circumvent or bypass any bot protection measures implemented by websites."**；聚焦纯 HTML 解析，不负责网络请求。
Mealie 与 Tandoor 均依赖它。

**推断**：这是开源生态里最接近用户所说「阅读器书源」的机制——但它是**硬编码的站点解析器集合**，不是用户可配置的规则；且它主动声明不绕过反爬。若要自建「书源式可配置抓取规则」，等于自建抓取器，与平台协议和本任务 PRD（不抓取未授权网站）直接冲突。

---

### 1.8 横向对比

| 项目 | 数据模型 | 内容存储 | 导入格式 | 导入方式 | 手动新增 | 书源式抓取规则 |
|---|---|---|---|---|---|---|
| Mealie | 规范化 SQLAlchemy 模型，食材/步骤独立表 | 数据库 | schema.org JSON/HTML、纯文本、AI 编译 | 解析文件 + 抓 URL | 是 | 否（recipe_scrapers 硬编码） |
| Tandoor | Recipe/Ingredient/Step + Food/Unit 规范化表 | 数据库 | 20+ 格式（Default zip、Nextcloud、Mealie、Paprika、CookLang…） | 解析文件 + 抓 URL | 是 | 否 |
| Nextcloud Cookbook | 文件（`recipe.json`）+ DB 仅索引 | 用户文件系统 | schema.org JSON-LD / Microdata | 解析文件 + 抓 URL | 是 | 否 |
| Grocy | `recipes` + `recipes_pos`（外键到 products），**无步骤** | 数据库 | 无 | 仅手动 | 是 | 否 |
| RecipeSage | 有 JSON-LD 导入/导出 | 数据库 | JSON-LD、Recipe Keeper、OCR、PDF | 解析文件 | 是 | 否 |
| CookLang | 纯文本标记语言 | 文件（`.cook`） | `.cook` | 解析文件 | 是（写文本） | 否 |

**共性（已核实）**：所有项目都是**自托管个人工具**，都支持**手动新增**，导入都分「解析文件」与「抓 URL」两条路；**没有任何项目提供用户可配置的抓取规则（书源）**，也没有项目明确「只存链接不存正文」。责任默认落在自托管用户身上。

---

## 2. 菜谱数据格式标准

### 2.1 schema.org/Recipe —— 事实标准

**已核实事实**（一手来源 <https://schema.org/Recipe> 与 <https://schema.org/version/latest/schemaorg-current-https.jsonld>）
- `Recipe` 是 `schema:HowTo` 的子类（`rdfs:subClassOf schema:HowTo`）。
- Recipe 直接属性：`cookTime`、`cookingMethod`、`nutrition`、`recipeCategory`、`recipeCuisine`、`recipeIngredient`、`recipeInstructions`、`recipeYield`、`suitableForDiet`、`estimatedCost`、`performTime`、`prepTime`、`totalTime`。
- 继承自 HowTo：`step`、`steps`、`supply`、`tool`、`yield`。
- 继承自 CreativeWork（与版权/署名相关）：`author`、`creator`、`datePublished`、`dateModified`、`copyrightHolder`、`copyrightNotice`、`copyrightYear`、`license`、`acquireLicensePage`、`creditText`、`attributionText`、`citation`、`isBasedOn`、`headline`、`image`、`description`、`keywords`、`publisher`。
- 继承自 Thing：`name`、`url`、`identifier`、`sameAs`、`additionalType`。

**已核实事实：为什么网站会发布它**（一手来源 <https://developers.google.com/search/docs/appearance/structured-data/recipe>）
Google 用 Recipe 结构化数据生成 rich results / Google Images 菜谱徽章。必需属性 `name`、`image`；推荐属性含 `author`、`cookTime`、`datePublished`、`description`、`keywords`、`nutrition`、`prepTime`、`recipeCategory`、`recipeCuisine`、`recipeIngredient`、`recipeInstructions`、`recipeYield`、`totalTime`、`video`。`recipeInstructions` 推荐 `HowToStep`（`text` 为完整步骤文字）。

**已核实事实：采用率**（一手来源 W3C Web Data Commons 2024-12 抓取统计 <https://webdatacommons.org/structureddata/2024-12/stats/schema_org_subsets.html>）
`schema.org/Recipe`：**258,349,284 quads，2,746,545 URLs，37,304 Hosts（域名）**。
对照 microformats `html-mf-hrecipe`：仅 1,805 domains / 102,420 URLs / 626,903 entities（<https://webdatacommons.org/structureddata/2024-12/stats/stats.html>）。
**结论：schema.org/Recipe 是事实标准，且采用量级远超 microformats。**

### 2.2 Microformats hRecipe / h-recipe —— 仍在，但已是边缘

**已核实事实**（<https://microformats.org/wiki/h-recipe>）
页面自述为「open microformat **draft** standards suitable for embedding data in HTML」；`h-recipe` 是 microformats2 更新版；属性用 CSS class（`p-name`、`p-ingredient`、`dt-duration`、`p-yield`、`e-instructions`）；规范以 CC0 授权。仍为草案。采用量小（WDC 1,805 domains）。

### 2.3 RecipeML —— 2000 年的 XML 格式，基本停更

**已核实事实**（DTD 一手来源 <http://www.formatdata.com/recipeml/recipeml.dtd>，站点 <http://www.formatdata.com/recipeml/> 返回 200）
`RecipeML` DTD **Version 0.5，4 November 2000**，作者 James Saiya / FormatData，版权 1999,2000；PUBLIC 标识 `-//FormatData//DTD RecipeML 0.5//EN`；共 68 个 `<!ELEMENT>`，含 `recipe`、`recipeml`、`head`、`title`、`ingredients`、`ing`、`amt`、`qty`、`unit`、`directions`、`step`、`substep`、`tool`、`equipment`、`nutrition`、`nutrient`、`diet`、`source`、`menu`、`categories`、`preptime`、`steptime`、`temp`、`frac`、`range`、`percent`、`exchange`、`extension` 等。
**推断**：2000 年后未见活跃维护，生态几近消失，不宜作为导入格式。

### 2.4 各项目自定义导出格式

- **Paprika `.paprikarecipes`**：zip + gzip JSON；`ingredients` 是**换行分隔的字符串**（非结构化），`directions` 是纯文本块。**已核实**（Tandoor `cookbook/integration/paprika.py`）。缺点：食材/步骤未结构化，导入后需二次解析。
- **Mealie / Nextcloud / RecipeSage**：都基于 schema.org 或结构化 JSON；Tandoor 的 Default 格式是唯一「结构化到易于机器读取」的。
- **Recipe Keeper / CookBook Manager(YAML) / Mela / Cookmate** 等：各有私有格式，Tandoor 逐个实现导入器。

### 2.5 CookLang —— 最适合「手写菜谱 + 版本控制」

**已核实事实**：纯文本、有正式 EBNF（虽自述 WIP）、有 YAML front matter、有 canonical metadata 提案、有 conventions（shopping list、pantry、scaling、pictures）。天然 git 友好、diff 友好、人类可读可写。
**推断**：如果本项目希望「用户自己写菜谱并纳入版本控制」，CookLang 是唯一有正式规范且被主流项目（Tandoor）支持的纯文本格式。

---

## 3. 抓取 / 导入的法律与版权问题

> 本节区分「已核实的一手法条/判例原文」与「推断」。**不构成法律意见。**

### 3.1 美国：食材清单 vs 步骤文字 —— 待遇确实不同

**已核实事实：美国版权局**
`Circular 33《Works Not Protected by Copyright》`（<https://www.copyright.gov/circs/circ33.pdf>）原文：
> "A recipe is a statement of the ingredients and procedure required for making a dish of food. **A mere listing of ingredients or contents, or a simple set of directions, is uncopyrightable.** As a result, the Office cannot register recipes consisting of a set of ingredients and a process for preparing a dish. In contrast, **a recipe that creatively explains or depicts how or why to perform a particular activity may be copyrightable.** A registration for a recipe may cover the written description or explanation of a process that appears in the work, as well as any photographs or illustrations... However, the registration **will not cover the list of ingredients** that appear in each recipe, **the underlying process for making the dish, or the resulting dish itself**."

官方 FAQ（<https://www.copyright.gov/help/faq/faq-protect.html>）：
> "A mere listing of ingredients is not protected under copyright law. However, where a recipe or formula is accompanied by **substantial literary expression** in the form of an explanation or directions, or when there is a collection of recipes as in a cookbook, there may be a basis for copyright protection."

**已核实事实：判例**
`Publications International, Ltd. v. Meredith Corp.`, 88 F.3d 473 (7th Cir. 1996)（CourtListener opinion 721354，<https://www.courtlistener.com/opinion/721354/publications-international-limited-plaintiffcounterdefendant-appellant/>）：
> "The identification of ingredients necessary for the preparation of each dish **is a statement of facts**. There is no expressive element in each listing... he was writing down an idea... **We do not view the functional listing of ingredients as original within the meaning of the Copyright Act.**"
> "The recipes involved in this case comprise the lists of required ingredients and the directions for combining them to achieve the final products. The recipes contain **no expressive elaboration** upon either of these functional components, as opposed to recipes that might spice up functional directives by weaving in creative narrative. **We do not express any opinion whether recipes are or are not per se amenable to copyright protection.**"
> 汇编分析（援引 Feist, 499 U.S. 340）：「A compilation copyright protects the order and manner of the presentation of the compilation's elements, but does not necessarily embrace those elements.」

**已核实结论**：
- **食材清单**：美国官方明确「mere listing of ingredients」不可版权。
- **步骤文字**：**不是一刀切**。「simple set of directions」不可版权；但「creatively explains」「substantial literary expression」「creative narrative」的说明文字**可以**受版权保护。
- **整本食谱集**：可能作为**汇编**受保护（保护选择与编排，不保护单条配料/步骤）。
- 判例**没有**裁定「菜谱一律不受版权保护」。

### 3.2 中国：著作权法怎么看待

**已核实事实**（一手来源：中国政府网《中华人民共和国著作权法》2020 修正 <https://www.gov.cn/guoqing/2021-10/29/content_5647633.htm>）
- **第三条**：作品是「文学、艺术和科学领域内具有**独创性**并能以一定形式表现的智力成果」。
- **第五条**：本法不适用于「（二）**单纯事实消息**」。
- **第十条**：著作权含署名权、复制权、**信息网络传播权**（第十二项：「以有线或者无线方式向公众提供，使公众可以在其选定的时间和地点获得作品的权利」）、汇编权等。
- **第十五条**：汇编作品——「汇编若干作品、作品的片段或者不构成作品的数据或者其他材料，对其内容的**选择或者编排体现独创性**的作品，为汇编作品」。
- **第二十四条（合理使用）第（一）项**：「为**个人学习、研究或者欣赏**，使用他人已经发表的作品」，可以不经许可、不付报酬，「但应当指明作者姓名或者名称、作品名称，并且不得影响该作品的正常使用，也不得不合理地损害著作权人的合法权益」。

**推断（明确标注）**：
- 食材清单（事实性、缺乏独创性）大概率落在中国法第三条「独创性」门槛之外、或接近第五条「单纯事实消息」，**单独不受保护**。
- 步骤文字若体现独创性表达（个性化叙述、比喻、经验诀窍的文学化表达），**可能构成文字作品受保护**；纯功能性指令则独创性不足。
- 中国法**没有**像美国那样有明确的「recipe」判例与版权局指引；上述是基于法条文本的推断，**不确定**。

### 3.3 schema.org JSON-LD 是网站主动暴露的 —— 抓取它是否等于获得授权？

**已核实事实**（一手来源 schema.org Terms of Service <https://schema.org/docs/terms.html>）
> "The Sponsors' copyrights in the **schema** are licensed to website publishers and other third parties under the **Creative Commons Attribution-ShareAlike License (version 3.0)**."
> "…no Sponsor shall obligated to index, read or otherwise make use of any **Schema content published by you**."

**已核实结论**：
- schema.org 的 CC BY-SA 许可**只覆盖词表（vocabulary/schema）本身**，**不覆盖**用该词表标记的**内容**。
- 网站发布 JSON-LD 的**目的**是让搜索引擎（尤其 Google）生成 rich results（见 §2.1），**不是**向第三方授予内容许可。
- 因此：**「网站主动发布了 JSON-LD」≠「授权你复制其菜谱正文」**。这与本任务 PRD 的约束一致——「不能从 API 返回字段推定获得展示权或存储权」。
- **推断**：JSON-LD 可及性（技术上能抓到）与授权（法律上能用）是两件事。技术上可解析 ≠ 法律上可存储/展示。

### 3.4 开源项目如何处理这个问题

**已核实事实**：
- Mealie、Tandoor、Nextcloud Cookbook **都实现 URL 抓取并存储完整正文**（§1.1–1.3）。它们都是**自托管个人工具**，责任默认落在用户身上。
- `recipe-scrapers` 明确声明 **不绕过网站的反爬保护**（§1.7）。
- **没有**任何项目提供「只存链接不存正文」的模式。
- 在 Mealie 与 Tandoor 的 GitHub issue 中检索 `DMCA` / `copyright` / `takedown` / `legal`，**未命中**相关投诉或下架案例（结果多为依赖升级 PR）。**注意**：这只说明公开 issue 里没有，不代表历史上没有发生过投诉。

**推断**：开源生态的普遍立场是「工具中立，用户自负其责」；这不能作为本项目复制内容的依据。

### 3.5 中国平台：下厨房、豆果美食

**已核实事实：下厨房用户协议**（<https://www.xiachufang.com/regagreement/>，标题「用户协议_下厨房」）
- 第 10 条「在下厨房发布的公开信息」第 2 款：用户上传内容须「为著作权人或已取得合法授权」，且「**用户同意授予下厨房所有上述内容在全球范围内的免费、不可撤销的、永久的、可再许可或转让的独家使用权许可**」。
- 第 12 条：「你同意**不对本服务任何部分或本服务之使用或获得，进行复制、拷贝、出售、转售或用于任何其它商业目的**。」
- 第 17 条「下厨房之专属权利」：「未经下厨房或广告商明示授权，你不得修改、出租、出借、出售、散布本服务或软件之任何部份或全部……**你同意将通过由下厨房所提供的界面而非任何其它途径使用本服务。**」
- 第 21 条「用户专属权利」：侵权投诉依《信息网络传播权保护条例》处理。
- 第 22 条「重申本站之禁止行为」：「1）用户不得**截获、篡改、收集、储存**厨 studio/专栏/电子书等内容；2）用户不得对厨 studio/专栏/电子书等内容，以文字、录音、截图、录屏等方式，用于公开使用或提供给第三方使用；3）用户不得以其他方式侵犯本平台及平台之合作方知识产权；4）账号使用须遵循自用原则，禁止转让、共享账号。」

**已核实事实：下厨房 robots.txt**（<https://www.xiachufang.com/robots.txt>）
`User-agent: *`、`Crawl-delay: 10`；大量 Disallow（`/auth/`、`/page/`、`/recipe/*/?`、`/recipe/*/comments/`、`/cook/*/comments/`、`/category/*/?` 等），`/recipe/*/` 与 `/category/*/` 仅在带 `?ref=*` 时 Allow。**明确限制爬虫抓取菜谱与分类页。**

**已核实事实：豆果美食用户服务协议**（<https://www.douguo.com/privacy.html>，标题《"豆果美食"用户服务协议》）
- 第 7.1 条：「公司在"豆果美食"软件及相关服务中提供的内容（包括但不限于软件、技术、程序、网页、文字、图片、图像、音频、视频、图表、版面设计、电子文档等）的知识产权属于公司所有。……**未经公司许可，任何人不得擅自使用（包括但不限于通过任何机器人、"蜘蛛"等程序或设备监视、复制、传播、展示、镜像、上载、下载）"豆果美食"软件及相关服务中的内容。**」
- 第 7.2 条：用户不得复制、修改、出售或衍生产品。
- 第 7.3 条：用户上传内容知识产权归属用户或原始著作权人。
- 第 7.4 条：用户授予公司全球免费、非独家、可再许可的权利。
- 第 5.1 条：公司收到权利方通知可移除涉嫌侵权内容。

**已核实事实：豆果 robots.txt**（<https://www.douguo.com/robots.txt>）
`User-agent: *`、`Crawl-delay: 1`；Disallow 较少（`/app/`、`/zhcn/`、`/calory/`、`/printcook/*`、`/ajax/getCommentsList*` 等），**未在 robots.txt 禁止抓取菜谱页**（但用户协议 7.1 明确禁止机器人/蜘蛛抓取）。

**已核实结论**：下厨房与豆果的用户协议**都明确禁止以机器人/蜘蛛抓取、收集、储存平台内容，并限制在平台界面之外使用**。**从这两个平台抓取菜谱正文并存入本项目，违反其用户协议。** 本任务 PRD 已禁止此行为，此处提供了协议原文依据。

**不确定项**：中文菜谱社区是否有已公开的、针对「抓取菜谱」的授权争议判例——**未找到**一手来源。

### 3.6 个人自用 / 自托管的风险边界

**已核实事实**：中国《著作权法》第 24 条(一) 允许「为个人学习、研究或者欣赏」使用他人已发表作品（合理使用），但须「指明作者姓名或者名称、作品名称」，且「不得影响该作品的正常使用，也不得不合理地损害著作权人的合法权益」。

**推断（明确标注，非法律意见）**：
- **纯本地、不联网、仅自己看**：最接近第 24 条(一)的合理使用场景，风险最低。
- **部署到公网 VPS（即使有密码、单用户）**：技术上构成「以有线或者无线方式向公众提供，使公众可以在其选定的时间和地点获得作品」的可能性存在（信息网络传播权，第十条(十二)）。密码保护降低了「向公众」的认定强度，但**不是绝对免责**。法律上是否构成侵权需个案判断。
- **导入自己写的、或自己有权使用的内容**（自有原创、CC 授权、购买的内容、自己拍摄的照片）：风险边界清晰，是安全区。
- **导入从第三方网站抓取的正文**：即使自托管，仍可能违反来源网站的协议，并可能侵犯步骤文字/图片的版权。
- **建议的产品立场**：把「导入」定位为「导入**你自己有权使用**的内容」，在 UI 上明确告知，并保留来源/许可/署名；**不内置任何第三方站点的抓取**。

---

## 4. 给本项目的建议

> 以下均为**建议/推断**，基于上文已核实事实。

### 4.1 推荐的导入格式（1–2 个候选）

**候选 A（首选）：内部规范 JSON，与 `RecipeSchema` 对齐**
- 理由：导入与手动新增**共用同一套数据模型**是最直接、最可控的路径（用户明确要求两者都保留）。导入器只做「外部格式 → 内部结构」的映射，写库路径与手动新增完全一致。
- 代价：用户不能直接「导入现成菜谱文件」，需要先有导出/转换。但这与 v1.0「本地原创菜谱」的定位一致——v1.0 的主要录入方式是**手动新增**，导入是次要能力。

**候选 B：CookLang `.cook`（手写/版本控制格式）**
- 理由：纯文本、有正式 EBNF、git 友好、Tandoor 已实现导入器（可参考其解析思路）；适合「用户自己写菜谱」。
- 代价：需要实现 CookLang 解析器（或引入库）；CookLang 的 EBNF 自述 WIP，需处理边界。若 v1.0 不做，可推迟。

**候选 C（可选，非 v1.0 必需）：schema.org/Recipe JSON-LD**
- 理由：事实标准（37,304 域名在用），Mealie/Tandoor/Nextcloud/RecipeSage 都支持；用户从其他工具迁移时最可能拿到这个格式。
- 代价：**版权风险最高**——用户可能从第三方网站导出。若支持，必须要求用户声明「内容来源合法」，且 `license` 未知不得落库。
- 建议：v1.0 可不做；若做，定位为「迁移用户自己已有的、有权使用的内容」，UI 明确告知。

**明确不建议**：Paprika `.paprikarecipes`（食材是换行字符串，未结构化，解析脆弱）、RecipeML（已停更）、任何「书源式抓取规则」（与平台协议和 PRD 冲突）。

### 4.2 推荐的字段标准

- **以内部 DTO 为准，不直接采用 schema.org 字段名**。理由：本项目 DTO 已冻结，且比 schema.org 更简洁（schema.org 的 `recipeInstructions` 有 HowToStep/HowToSection/纯文本三种形态，`recipeIngredient` 有 ItemList/PropertyValue/Text 三种形态，直接采用会引入大量分支）。
- **导入时做一层映射**（若支持 schema.org）：
  - `recipeIngredient[]`（字符串）→ `ingredients[].rawText`；`ingredientId` 留 `null`，由别名匹配后续填充。
  - `recipeInstructions`（`HowToStep.text` 或字符串）→ `steps[].text`，`index` 按顺序生成。
  - `author` / `name` → `source.attributionText` / `source.title`；`url` → `source.url`；`license` → `source.license`（缺失则拒绝落库）。
  - `image` → `imageUrl`（**仅在明确许可时**）。
- **`rawText` 永远保留来源原文**（对应 Tandoor 的 `original_text`），用于「不同单位只作参考」的展示。
- **`ingredientId` 只做规范化映射**，是推荐匹配的锚点；映射可校正（对应父任务 `ingredient_aliases` 表）。

### 4.3 「导入」与「手动新增」如何共用同一套数据模型

- 同一个 `Recipe` 结构 + 同一个 `RecipeSource`。
- **手动新增**：`provider: 'local'`，`license` 设为自有标识（如 `'self-authored'`），`attributionText` 可为空。
- **导入**：保留来源 `provider`、`license`、`attributionText`、`url`、`sourceId`。
- **同一条写入路径**：导入器只负责「解析外部格式 → 规范化 → 调用与手动新增相同的写入函数」。服务层**不 branch on provider 名称**（父任务 `design.md` 已要求）。
- `RecipeSource` 接口可替换：新增导入格式 = 新增一个 parser，不改库存与推荐模型。

### 4.4 版权上必须写进实现的红线

1. **`license` 未知 → 不持久化**。这是 `schemas.ts` 已有的契约（`RecipeSourceSchema.license` 注释），实现必须兑现。
2. **不内置任何第三方站点的抓取**。下厨房（用户协议第 12/17/22 条 + robots.txt）与豆果（用户协议 7.1 条）都明确禁止机器人/蜘蛛抓取与平台外使用。PRD 已禁止，此处有协议原文依据。
3. **不因「网站发布了 JSON-LD」而认为获得授权**。schema.org 的 CC BY-SA 只覆盖词表，不覆盖内容（§3.3）。
4. **图片单独处理**：图片通常是受保护的摄影作品，权利常独立于文字。无明确许可 → `imageUrl` 留 `null`，不下载、不存储。
5. **保留 `attributionText` 原样展示**，不删改署名（对应 schema.org `attributionText` / `creditText`）。
6. **不能默认「菜谱不受版权保护」**。美国法下「simple directions」不受保护，但「substantial literary expression」的说明受保护；中国法下步骤文字若具独创性则可能受保护。**食材清单**相对安全（事实性），**步骤文字**需谨慎。
7. **个人自用不是绝对安全区**。公网可访问（即使有密码）可能触及信息网络传播权；产品文案应避免暗示「随便导入第三方内容都没问题」。
8. **导入能力的产品定位**：导入的是「**你自己有权使用**的内容」——自有原创、CC 授权、购买内容、自己拍摄的照片。UI 上明确告知，并让用户对来源合法性负责。

---

## 附录：一手来源清单

**开源项目源码 / 文档**
- Mealie 模型：<https://github.com/mealie-recipes/mealie/blob/mealie-next/mealie/db/models/recipe/recipe.py>
- Mealie 导入工作流：<https://github.com/mealie-recipes/mealie/tree/mealie-next/mealie/services/recipe/import_workflow>
- Mealie 抓取：<https://github.com/mealie-recipes/mealie/tree/mealie-next/mealie/services/scraper>
- Tandoor 模型：<https://github.com/TandoorRecipes/recipes/blob/develop/cookbook/models.py>
- Tandoor 导入文档：<https://github.com/TandoorRecipes/recipes/blob/develop/docs/features/import_export.md>
- Tandoor 导入器目录：<https://github.com/TandoorRecipes/recipes/tree/develop/cookbook/integration>
- Tandoor URL 导入：<https://github.com/TandoorRecipes/recipes/blob/develop/cookbook/helper/recipe_url_import.py>
- Tandoor Paprika 导入器：<https://github.com/TandoorRecipes/recipes/blob/develop/cookbook/integration/paprika.py>
- Nextcloud Cookbook DB/Service：<https://github.com/nextcloud/cookbook/blob/master/lib/Db/RecipeDb.php>、<https://github.com/nextcloud/cookbook/blob/master/lib/Service/RecipeService.php>、<https://github.com/nextcloud/cookbook/blob/master/lib/Service/RecipeExtractionService.php>
- Grocy 迁移：<https://github.com/grocy/grocy/blob/master/migrations/0025.sql>、<https://github.com/grocy/grocy/blob/master/migrations/0043.sql>
- RecipeSage 导入：<https://github.com/julianpoy/recipesage/tree/master/packages/express/src/routes/import>
- CookLang 规范：<https://github.com/cooklang/spec>（`README.md`、`EBNF.md`、`examples/Fried Rice.cook`）
- recipe-scrapers：<https://github.com/hhursev/recipe-scrapers>（`README.rst`）

**格式标准**
- schema.org/Recipe：<https://schema.org/Recipe>
- schema.org 术语表 JSON-LD：<https://schema.org/version/latest/schemaorg-current-https.jsonld>
- schema.org Terms of Service（词表 CC BY-SA 3.0）：<https://schema.org/docs/terms.html>
- Google Recipe 结构化数据：<https://developers.google.com/search/docs/appearance/structured-data/recipe>
- Microformats h-recipe：<https://microformats.org/wiki/h-recipe>
- RecipeML DTD 0.5：<http://www.formatdata.com/recipeml/recipeml.dtd>
- W3C Web Data Commons 2024-12 统计：<https://webdatacommons.org/structureddata/2024-12/stats/stats.html>、<https://webdatacommons.org/structureddata/2024-12/stats/schema_org_subsets.html>

**法律 / 版权**
- 美国版权局 Circular 33：<https://www.copyright.gov/circs/circ33.pdf>
- 美国版权局 FAQ：<https://www.copyright.gov/help/faq/faq-protect.html>
- Publications International v. Meredith, 88 F.3d 473 (7th Cir. 1996)：<https://www.courtlistener.com/opinion/721354/publications-international-limited-plaintiffcounterdefendant-appellant/>
- 《中华人民共和国著作权法》（2020 修正）：<https://www.gov.cn/guoqing/2021-10/29/content_5647633.htm>
- 下厨房用户协议：<https://www.xiachufang.com/regagreement/>
- 下厨房隐私政策：<https://www.xiachufang.com/privacy_policy/>
- 下厨房 robots.txt：<https://www.xiachufang.com/robots.txt>
- 豆果美食用户服务协议：<https://www.douguo.com/privacy.html>
- 豆果 robots.txt：<https://www.douguo.com/robots.txt>

**关联内部资料**
- 父任务菜谱 API 权利调研：`.trellis/tasks/09-29-wfd-product-planning/research/recipe-api-rights.md`
- 冻结 DTO 契约：`src/shared/schemas.ts`
- 父任务技术方案：`.trellis/tasks/09-29-wfd-product-planning/design.md`
