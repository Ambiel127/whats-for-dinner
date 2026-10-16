# M2 实施计划

> 执行顺序即依赖顺序。每步末尾给出验证方式；验证不过不进入下一步。

## 前置

- [x] 父任务 `design.md` 与 `.trellis/spec/backend/directory-structure.md`、`.trellis/spec/frontend/directory-structure.md` 已读。
- [x] 用户已批准本任务 `prd.md` 与 `design.md`（已于 2026-10-14 确认）。

## 1. 共享契约（先做，前后端都依赖）

- [x] `src/shared/schemas.ts` 新增 `InventoryUpdateInputSchema`（全字段可选、至少一项、`quantity >= 0`）、`IngredientCreateInputSchema`、`IngredientUpdateInputSchema`。
- [x] `src/shared/types.ts` 再导出上述类型。
- [x] `src/shared/units.ts` 新建 `COMMON_UNITS` 常量清单。

**验证**：`npm run typecheck`。

## 2. 数据层

- [x] 修改 `src/server/db/migrations/002_inventory.sql`，新增 `CREATE INDEX idx_inventory_ingredient ON inventory_items(ingredient_id);`。
- [x] 重置本地 dev 库（删除 `data/` 下的 sqlite 文件），确认启动时迁移从头跑通。

**验证**：`npm run dev:server` 启动无迁移错误；`sqlite3` 确认索引存在。

## 3. 后端：常用食材模块（新建）

`src/server/modules/ingredients/`：

- [x] `repository.ts`：`listIngredients`、`getIngredientById`、`getIngredientByName`、`insertIngredient`、`updateIngredient`、`deleteIngredient`。
- [x] `service.ts`：
  - `listIngredients()`、`createIngredient()`、`updateIngredient()`、`deleteIngredient()`
  - **`resolveIngredientByName(name)`** —— 匹配阶梯唯一入口。M2 只做归一化（trim / 全角转半角 / 折叠空白）+ 规范名精确相等；未命中返回 `null`。注释标明 M3 在此扩展别名与包含匹配。
  - `ensureIngredientForName(name)` —— 库存录入专用：命中则返回，未命中则创建。**函数注释必须写明：仅限用户亲手输入的路径调用；菜谱侧（M3）与 OCR 侧（M5）禁止调用，否则会污染词表。**
- [x] `routes.ts`：`GET /api/ingredients`（前端已在调用，服务端此前未注册）、`POST`、`PATCH /api/ingredients/:id`、`DELETE /api/ingredients/:id`。

**验证**：`npm test` —— 新增 service 单测：同名复用不产生重复条目；改名不影响已关联库存；删除后关联商品 `ingredient_id` 置空且商品仍在。

## 4. 后端：库存模块扩展

`src/server/modules/inventory/`：

- [x] `repository.ts`：新增 `updateInventoryItem`、`deleteInventoryItem`、`hasConsumptionHistory(itemId)`、`getInventoryItemById`。
- [x] `service.ts`：
  - `createInventoryItem` 扩展：`ingredientId` 缺省时调用 `ensureIngredientForName`。
  - `updateInventoryItem`：纯 `UPDATE`，**不写任何事件**。
  - `deleteInventoryItem`：`hasConsumptionHistory` 为真时抛 `ConflictError`。
- [x] `routes.ts`：`PATCH /api/inventory/:id`、`DELETE /api/inventory/:id`。

**验证**：`npm test` —— 单测覆盖四条不变量：手动更正不写事件；有历史删除被拒（409）；无历史可删；零数量隐藏但记录仍在。

## 5. 前端数据层接线

- [x] `src/web/lib/client.ts`：`InventoryApi` 加 `update`/`remove`；`IngredientApi` 加 `create`/`update`/`remove`。
- [x] `src/web/lib/http.ts`：实现，响应过 Zod。
- [x] `src/web/lib/mock.ts`：同样实现（接口 `satisfies`，漏一个即编译失败）。
- [x] `src/web/hooks/`：`useUpdateInventory`、`useDeleteInventory`、`useCreateIngredient`、`useUpdateIngredient`。变更后失效 `['inventory']` 与 `['ingredients']`。

**验证**：`npm run typecheck` + `npm run lint`。

## 6. 前端界面

- [x] `InventoryFormScreen.tsx`：支持编辑模式（路由带 id 时预填并 PATCH）；名称输入加已有食材补全提示（仅 UX 提示，**不做匹配**）。
- [x] `InventoryListScreen.tsx`：列表项可点进编辑；编辑页提供删除入口（有历史时展示 409 的可读提示）。
- [x] `IngredientsScreen.tsx` 新建：常用食材列表 + 增改。
- [x] `routes.ts`：加 `inventoryEdit`（`/inventory/:id/edit`）与 `ingredients`。
- [x] `ProfileScreen.tsx`：「常用食材与单位」占位改为真实入口。
- [x] 四态齐全：loading / error / empty / populated。

**验证**：`npm run dev` 手工走查：录入 → 列表 → 编辑数量 → 归零消失 → 常用食材页改名 → 删除误录项。

## 7. 全量验收

- [x] `npm run typecheck`、`npm run lint`、`npm test`、`npm run build`、`docker compose config` 全绿。
- [x] `VITE_API_MODE=live` 起服务，验证刷新后登录态与库存数据保留（M1 遗留问题的正式解决）。
- [x] 确认测试只使用临时 SQLite，不触碰 `/data`。

## 8. 收尾

- [x] 派发 `trellis-check` 做独立质量核验。
- [x] 更新 `.trellis/spec/backend/database-guidelines.md` 与 `frontend/state-management.md` 中与本次实际做法相关的条目。
- [x] 提交；父任务里程碑地图标记 M2 完成。

## 风险与回退

- **迁移改动**：dev 库无价值数据，直接重置。上线后此例外不再适用。
- **词表污染**：若发现自动创建产生大量重复，在「常用食材」页合并；M3 用别名机制吸收。
- **前端 mock 与 http 不同步**：`satisfies ApiClient` 会在编译期拦住，不要用 `as` 绕过。
