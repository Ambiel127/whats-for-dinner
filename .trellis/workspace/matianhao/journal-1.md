# Journal - matianhao (Part 1)

> AI development session journal
> Started: 2026-09-29

---

## 2026-09-30 — Spec bootstrap + 依赖版本冻结

**Task:** `.trellis/tasks/00-bootstrap-guidelines` (in_progress)、`.trellis/tasks/09-29-wfd-product-planning` (planning)

**完成：**
- 填充 `.trellis/spec/backend/`（6 份）与 `.trellis/spec/frontend/`（7 份），无遗留模板占位符。
- 从 npm registry 一次性取回全部依赖版本，固化进两份 `spec/*/index.md` 的 “Version snapshot” 表（2026-09-30 快照）。React 19.3.0 / Vite 8.3.4 / TypeScript 7.0.2 / Tailwind 4.3.3 / TanStack Query 5.104.2 / React Router 8.4.0 / Zod 4.6.7 / Fastify 5.12.7 / better-sqlite3 13.0.3 / Vitest 5.0.4。
- 用户确认额外依赖：TanStack Query、React Router、Zod、`vite-plugin-pwa`（`design.md` §2 原本只写了 React/Vite/TS/Tailwind）。
- 同步 `design.md`（§2 标题改为「已确认」、新增版本冻结段、修正 `src/screens` → `src/web/screens`）、`implement.md`（门槛项勾选）、`bootstrap/prd.md`（版本指针）。

**待办：**
- `implement.md` 其余前置门槛（HTTPS 入口、菜谱授权、OCR 条款、真机）未清。
- spec 的「真实 `file:line` 代码示例」待工程初始化后回填。
- 任务仍为 planning，未运行 `task.py start`。

---

## 2026-10-14 — M2 库存落库 + 常用食材关联

**Task:** `.trellis/tasks/10-14-m2-inventory`（已提交 `f04b3c4`）

**完成：**
- 库存从内存 mock 切到 SQLite：`PATCH /api/inventory/:id`（纯 UPDATE，不写事件）、`DELETE /api/inventory/:id`（有扣减历史 → 409）。
- 新建 `src/server/modules/ingredients/`：`resolveIngredientByName`（归一化 + 规范名精确相等，M3 在此扩展别名/包含匹配）与 `ensureIngredientForName`（仅限用户亲手输入路径调用；菜谱侧 M3、OCR 侧 M5 禁止调用，否则污染词表）。
- 归一化实现放 `src/shared/ingredient-names.ts`，前后端共用，避免 mock 与后端漂移。
- 前端：`lib/{client,http,mock}.ts` 补 update/remove、5 个 mutation hook（含失效映射）、新建「常用食材」页、库存表单编辑模式、列表可点进编辑、`ProfileScreen` 真实入口。
- 迁移补 `idx_inventory_ingredient`；给全部表与字段补注释——**关键坑：SQLite 无 `COMMENT ON`，注释必须写在 `CREATE TABLE` 语句内部才会进 `sqlite_master`；表描述要放在表名与 `(` 之间**，写在语句上方会被静默丢弃。新增 `scripts/sync-schema-comments.mjs` 重写已迁移库的 `sqlite_master`。
- 门禁全绿：typecheck / lint / 100 测试 / build / `docker compose config`。

**待办：**
- M3 菜谱来源边界与推荐（`10-14-m3-recipes-recommend`，planning）：需先定「菜谱内容如何进入系统」。
- 父任务 `implement.md` 的 M3/M4 里程碑状态待随子任务推进更新。

---

## 2026-10-16 — M3 菜谱来源边界与推荐

**Task:** `.trellis/tasks/10-14-m3-recipes-recommend`（已提交 `c45f32f`）

**完成：**
- **菜谱内容来源定案：HowToCook 种子内容**（`Anduin2017/HowToCook`，The Unlicense，372 道中文家常菜）。两份调研报告落 `.trellis/tasks/10-14-m3-recipes-recommend/research/`：`recipe-content-sources.md`（海外项目 + 版权边界）、`chinese-recipe-projects.md`（国内项目盘点）。结论：CookLikeHOC/灶边无许可证、XiaChuFang Corpus 是抓取下厨房且 license Unknown、食韵味简是程序化合成数据——只有 HowToCook 授权链干净（Unlicense + PR 模板强制贡献者授权声明）。下厨房/豆果用户协议明确禁止机器人抓取，故 URL 抓取与 AI 起草一并排除。
- **构建期转换**：`scripts/import-howtocook.mjs` 解析 Markdown → `src/server/data/recipes.json`（进版本库）。三条录入路径（种子 / 手动新增 / JSON 导入）共用同一写入函数，区别只在解析器。
- **迁移 `005_recipes.sql`**：`recipes` / `recipe_ingredients` / `recipe_steps` 三表；**不为 provider payload 预留列**（换数据源不应改表）。`recipe_ingredients.ingredient_id` 用 `ON DELETE SET NULL`。
- **食材匹配阶梯扩到 4 级**（`src/server/modules/ingredients/resolver.ts`）：归一化 → 规范名精确 → 别名表精确 → 双向包含取最长。菜谱侧**只读解析，不创建 ingredients**（`ensureIngredientForName` 仅限用户亲手输入路径）。
- **推荐服务** `src/server/modules/recommend/`：手动多选 + 到期日优先两个入口；`matchKind` full/partial；基础调味品词表 `src/shared/pantry-staples.ts` 不参与 full 判定；工具词表 `src/shared/kitchen-tools.ts` 标记 `isTool`（展示保留、匹配跳过）。
- **前端**：新增 `RecommendScreen` / `RecipeFormScreen` / `RecipeImportScreen`，`ProfileScreen` 加「菜谱管理」入口；`RecipeSource.url` DTO 改为 nullable（手动新增无外部链接，合成 URL 是假事实）。
- 门禁全绿：typecheck / lint / 18 files 225 tests / build。

**踩到的坑（已写进 spec）：**
- `.gitignore` 的裸 `data/` 会连带匹配 `src/server/data/`，静默吞掉必须进版本库的种子产物 → 锚定为 `/data/`、`/backups/`。已记入 `spec/backend/generated-assets.md`。
- 解析器确定性：产物里不能有 `Date.now()`/`new Date().toISOString()`，否则同输入不同输出，无法 diff。
- 解析 HowToCook 的「操作」章节必须处理**有序列表 + 缩进子步骤**，只按 `- ` 前缀会丢掉约 90% 的步骤（`tongque0/HowToCook-json` 的 334/373 空 steps 就是这个缺陷）。
- 前端测试：`user.type` 会把 `{` 当按键描述符，粘贴 JSON 必须用 `fireEvent.change`；分段控件是 `role="tab"` 不是 `button`。已记入 `spec/frontend/quality-guidelines.md`。

**待办：**
- M4 做菜扣减与撤销（`10-14-m4-consumption`，planning）——v1.0 最后一个里程碑。
- 匹配率是内容运营问题：HowToCook 1010 个去重食材名 vs 用户库存几十条，初始「缺少食材」标签会偏多。M3 验收的是机制正确，不是匹配率达标；改善靠用户手动建别名。
