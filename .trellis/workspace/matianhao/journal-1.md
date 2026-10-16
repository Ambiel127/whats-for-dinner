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
