# M4 做菜扣减与撤销：技术设计

> 复杂任务，本文件在实施前定案接口契约、事务边界与并发策略。
> 行为来源：父任务 `prd.md` §3「做菜与更新库存」、父任务 `design.md` §4.1 行为不变量。
> 已实现的代码即约束：`003_consumption.sql`（M0 建表）、`src/web/lib/mock.ts` consumption（行为契约）、`src/web/screens/consume/*`（前端已完整）、`src/server/modules/recommend/repository.ts`（只读消费 `consumption_events`）。

## 现状盘点（本任务起点）

| 层 | 状态 |
|---|---|
| 迁移 `003_consumption.sql` | ✅ 已建 `consumption_events` / `consumption_event_items`（M0 为「迁移可前向演进」提前建） |
| 后端 `src/server/modules/consumption/` | ❌ **整个模块缺失**（无 routes/service/repository/测试） |
| `src/server/http/` 路由注册 | ❌ 未挂载 consumption 路由 |
| 前端 `ConsumeConfirmScreen` / `ConsumeHistoryScreen` / 3 个 hooks | ✅ 已完整实现 |
| `src/web/lib/http.ts` `consumption.confirm/undo/history` | ⚠️ confirm/undo 抛 `not_implemented` 501 桩；history 返回 `[]` |
| 前端 `mock.ts` consumption | ✅ 完整行为契约（confirm/undo/history 均有） |
| 「最近做过」派生 | ✅ `recommend/repository.ts:findLatestAppliedEventAt` 已按 `status='applied'` + `NOT EXISTS reverses` 反查，**M4 写入事件后自动生效** |

**结论**：M4 的本质是「把 mock 的行为契约落成后端真实实现 + 接通 http.ts + 补测试 + 端到端 + 部署」。前端只需把 http.ts 的 501 桩换成真实调用。

## 接口契约（`src/shared/schemas.ts` 已定义，后端直接复用）

- `ConsumptionInputSchema`：`{ recipeId, recipeSource, recipeTitle, items[] }`；`items[].{ inventoryItemId, quantity: positive, unit }`。
- `ConsumptionEventSchema`：`{ id, recipeId, recipeTitle, status: 'applied'|'undone', items[], reversesEventId, occurredAt }`。
- `ConsumptionHistoryResponseSchema`：`{ events[] }`，按 `occurred_at` 倒序。
- REST：`POST /api/consumption`（confirm）、`POST /api/consumption/:eventId/undo`（undo）、`GET /api/consumption/history`（history）。鉴权由 `http/auth-plugin.ts` 统一施加（401 已有）。

## 事务边界与数据流（父 `design.md` §4.1 不变量 2/3）

### confirm（单事务，与 mock 契约一致）

```
BEGIN IMMEDIATE
  1. 校验：遍历 input.items，每件 inventory_item：
     - 不存在 → NotFoundError('库存里没有这件商品了')
     - quantity <= 0 → 忽略该行（与 mock 一致：`target.quantity <= 0` 报错还是跳过？定案：**报 422**，前端已过滤 0 值，双保险）
     - unit !== item.unit → ValidationError('单位已变化')（mock 抛 422 validation_failed）
  2. 写入：为每个 input.items 条目扣减（quantity = max(0, quantity - amount)），
     updated_at = now；INSERT consumption_event（status='applied', reverses_event_id=NULL）
     + consumption_event_items（记录**实际移动量**）
COMMIT
```

**关键点**：
- **事件记录实际移动量**（`design.md` §4.1：「记录的是实际移动的量而非请求的量」）。此处实际移动量 == 请求量（因为请求量是用户核对过的正数），但仍以写入后的明细为返回依据。
- 同一事务内扣减 + 写事件，`design.md` 不变量 2：确认成功即反映到库存。
- 返回 `ConsumptionEvent`（含 items）。

### undo（新事务，mock 契约一致）

```
BEGIN IMMEDIATE
  1. 查原事件 e：
     - 不存在 → NotFoundError('找不到这条扣减记录')
     - e.status === 'undone' 或存在 reverses_event_id = e.id 的撤销事件 → ConflictError('这条记录已经撤销过了')（幂等防重复）
     - e.reverses_event_id !== NULL（e 本身是撤销事件）→ NotFoundError（不可再撤销）
  2. 加回：对 e.items 每件 inventory_item 加回 quantity（若商品已被删除则跳过——inventory 有 `hasConsumptionHistory` 保护，理论上不会删，但防御处理）；
     updated_at = now
  3. 翻转原事件 status='undone' + 写撤销事件（status='undone', reverses_event_id=e.id, items=复制原明细）
COMMIT
```

- **撤销同步取消「最近做过」**：recommend/repository 用 `status='applied'` + `NOT EXISTS reverses` 反查，翻转 status 即自动失效，无需额外处理。`design.md` §4.1 要求保留原扣减与撤销历史——两者都在表里，永不删除。
- **不重放历史**：只加回当前库存，绝不重算（不变量 3）。

### 幂等 / 并发

- 重复提交：前端 mutation `retry: false`（App.tsx 全局）+ 用户一次点击一次请求。后端层面：**不引入幂等键**（`ConsumptionInputSchema` 无 idempotencyKey），靠「每个 confirm 产生独立事件」的自然语义 + 前端防重。**撤销幂等**靠 `status='undone'` 翻转（第二次 undo 得 409）。
- 并发扣减同一商品：SQLite 单写者 + `BEGIN IMMEDIATE` 串行化事务，天然避免超卖（`max(0, ...)` 兜底）。

## 错误映射（复用 `src/server/http/errors.ts`）

| 场景 | Error | HTTP |
|---|---|---|
| 库存商品不存在 | `NotFoundError` | 404 |
| 单位已变化 | `ValidationError` | 422 |
| 扣减后为负（理论不可达，防御） | `ConflictError` | 409 |
| 撤销不存在的事件 | `NotFoundError` | 404 |
| 撤销已撤销的事件 | `ConflictError` | 409 |
| 撤销一个撤销事件本身 | `NotFoundError` | 404 |

错误信封走全局 `error-handler.ts`（已实现），前端 `errorMessage()` 转可行动中文。

## 模块结构（遵循 `spec/backend/directory-structure.md`）

```
src/server/modules/consumption/
  routes.ts        # 注册 3 条路由，解析 schema，委派 service，不写业务
  service.ts       # confirm/undo/listHistory；事务边界、业务规则、依赖注入
  repository.ts    # 唯一接触 SQL：插入事件/明细、翻转 status、读历史
  consumption.test.ts  # 集成测试（temp db，见 quality-guidelines）
```

- `ConsumptionDeps = { db: Db; now: () => Date; newId: () => string }`，与 inventory/recommend 一致。
- `app.ts` 挂载 `registerConsumptionRoutes`。
- 注意：`http.ts` confirm 请求体就是 `ConsumptionInputSchema`（已定义），无新 schema。

## 测试策略（`spec/backend/quality-guidelines.md` Data-Integrity 表）

每项不变量一条测试，用 `src/server/testing/helpers.ts` 的 temp db：
1. **扣减原子性**：items 中某件校验失败 → 整个事务回滚，无部分扣减、无事件写入。
2. **库存不为负**：扣减量 > 库存量 → clamp 到 0（或拒绝——定案：**拒绝并报 validation 错**，前端已限制 max，防御性拒绝）。
3. **撤销恢复实际量**：undo 后库存 == 扣减前。
4. **撤销非破坏性**：原事件保留、status 翻转为 undone、新增撤销事件带 reverses_event_id。
5. **手动更正不改历史**：inventory updateItem 后 consumption 历史不变（已由 M2 保证，补一条联动测试）。
6. **零数量隐藏不删除**：扣减到 0 后 `listPositive` 不含，但行还在、历史还在。
7. **最近做过派生**：confirm 后 recommend 出现标记；undo 后消失。
8. **无重复扣减**：同一事件两次 undo → 第二次 409；两次相同 confirm 是两条独立事件（可接受，非 bug）。

## 端到端与部署（prd 验收）

- 本地：登录 → 推荐 → 菜谱详情 → 扣减确认 → 撤销 → 历史，全程 live 模式。
- 门禁：`npm run lint && npm run typecheck && npm test && npm run build && docker compose config`。
- 部署 v1.0：`docker compose up --build` 到真域名（前置：M0 部署验证项若阻塞需先补完）。生产 schema 更新前生成可验证备份；回退旧镜像保留数据卷，不删除数据回退（implement.md 回退点）。
- 真机检查响应式与错误恢复（桌面浏览器 + iPhone/Android）。

## 明确不做

- 不做「用一半/少量」快捷选项（前端已无）。
- 不自动单位换算（prd 不变量 5）。
- 不引入幂等键 / 请求去重层（靠前端防重 + 撤销幂等）。
- 不改 003 迁移（表结构已满足，前向演进不回改）。
