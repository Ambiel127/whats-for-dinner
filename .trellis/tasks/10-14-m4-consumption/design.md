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

- `ConsumptionInputSchema`：`{ idempotencyKey: UUID, recipeId, recipeSource, recipeTitle, items[] }`；`items[].{ inventoryItemId, quantity: positive, unit }`，同一商品不可重复。幂等键标识一次确认意图，不是事件 id。
- `ConsumptionEventSchema`：`{ id, recipeId, recipeTitle, status: 'applied'|'undone', items[], reversesEventId, occurredAt }`。
- `ConsumptionHistoryResponseSchema`：`{ events[] }`，按 `occurred_at` 倒序。
- REST：`POST /api/consumption`（confirm）、`POST /api/consumption/:id/undo`（undo）、`GET /api/consumption/history`（history）。鉴权由 `http/auth-plugin.ts` 统一施加（401 已有）。

## 事务边界与数据流（父 `design.md` §4.1 不变量 2/3）

### confirm（单事务，与 mock 契约一致）

```
BEGIN IMMEDIATE
  1. 按 idempotencyKey 查原事件：相同请求返回原事件；不同请求报 409。
     请求指纹包含菜谱引用和按 inventoryItemId 排序的明细，重排行不改变意图。
  2. 校验所有商品存在、单位一致；重复商品或非正数请求报 400。
  3. 每行 applied = min(requested, currentStock)，只写 applied > 0 的明细；
     库存归零的行跳过，全部实际扣减为 0 则报 409，不写事件/占用键。
  4. 更新库存为 currentStock - applied，写事件与实际明细及幂等键/指纹。
COMMIT
```

**关键点**：
- **事件只记录实际移动量**，不能假设用户核对过的请求量等于提交时库存。库存 2、请求 5 → 库存 0、明细 2，撤销只加回 2。历史错误记录无法可靠反推实际量，本次不改写旧事件。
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

- 前端每次进入确认页生成一个 UUID 幂等键，重渲染与失败后的手动重试复用它；mutation 仍 `retry: false`，按钮提交中禁用。再次进入确认页代表新意图，使用新键。
- 新增 `006_consumption_idempotency.sql`：事件表 nullable `idempotency_key` / `request_hash`，幂等键唯一索引；已有事件保持 NULL。不回改 `003`。键与事件在同一事务提交，失败不占用键。
- 同键同请求（包括行序不同）返回同一事件，不再扣减；同键不同请求返回 409。撤销后重放确认仍返回原事件（status=undone），不能再次扣减。
- 用 `db.transaction(fn).immediate()` 串行化检查、扣减和事件写入；同键并发只写一次，不同键按各自事务看到的剩余量记录。SQLite 持久化去重，重启/新会话仍有效。
- mock 保持同一协议：先校验/计算全部变更再一次提交内存状态，不能半途失败后保留部分扣减。

## 错误映射（复用 `src/server/http/errors.ts`）

| 场景 | Error | HTTP |
|---|---|---|
| 库存商品不存在 | `NotFoundError` | 404 |
| 单位已变化、重复商品、无效数量/幂等键 | `ValidationError` | 400 |
| 全部商品已用完（没有实际扣减） | `ConflictError` | 409 |
| 同幂等键绑定不同请求 | `ConflictError` | 409 |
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
- `http.ts` 透传含 `idempotencyKey` 的 `ConsumptionInputSchema`；事件响应不暴露内部请求指纹。

## 测试策略（`spec/backend/quality-guidelines.md` Data-Integrity 表）

每项不变量一条测试，用 `src/server/testing/helpers.ts` 的 temp db：
1. **扣减原子性**：items 中某件校验失败 → 整个事务回滚，无部分扣减、无事件写入。
2. **库存不为负**：请求量超过库存 → clamp，事件只记录实际量；混合零库存行跳过，全部为零报 409 不写事件。
3. **撤销恢复实际量**：undo 后库存 == 扣减前。
4. **撤销非破坏性**：原事件保留、status 翻转为 undone、新增撤销事件带 reverses_event_id。
5. **手动更正不改历史**：inventory updateItem 后 consumption 历史不变（已由 M2 保证，补一条联动测试）。
6. **零数量隐藏不删除**：扣减到 0 后 `listPositive` 不含，但行还在、历史还在。
7. **最近做过派生**：confirm 后 recommend 出现标记；undo 后消失。
8. **无重复扣减**：同键重试/并发只写一条事件；行重排仍重放；同键不同输入 409；新键是新意图；失败重试不占键；撤销后确认重放不再扣；跨数据库连接/重开后仍幂等。两次 undo 第二次 409。
9. **前端与 mock 回归**：确认页重试 key 不变，新页面 key 更新；HTTP 原样发送 key；mock 超量、原子失败、撤销与重试行为与 live 一致。

## 端到端与部署（prd 验收）

- 本地：登录 → 推荐 → 菜谱详情 → 扣减确认 → 撤销 → 历史，全程 live 模式。
- 门禁：`npm run lint && npm run typecheck && npm test && npm run build && docker compose config`。
- 部署 v1.0：首次 `docker compose up --build` 到公网 IP 的可信 HTTPS（前置：M0 部署验证项若阻塞需先补完）。生产 schema 更新前生成可验证备份；回退旧镜像保留数据卷，不删除数据回退（implement.md 回退点）。
- 真机检查响应式与错误恢复（桌面浏览器 + iPhone/Android）。

## 本轮缺陷根因与防回归

- 原实现把「用户已确认正数」误当作「提交时库存足够」：SQL 把库存 clamp 到 0，事件却保存请求量，撤销因此虚增库存。此前名为「扣过量」的测试只提交了 0，没有覆盖 `requested > stock`；新测试必须同时断言事件实际量与撤销后的库存。
- 原设计用按钮禁用和 `retry: false` 替代服务端幂等，且错误地把重复确认定义为独立事件，与 PRD「同一 intent 不重复扣减」冲突。本次以必填 UUID、数据库唯一索引和同事务去重建立可执行约束；同请求重放与新意图由 key 区分，而不是猜测点击行为。
- mock 同样有请求量落事件和中途失败残留库存的问题，必须与 live 一起修正，不能只修后端。本次不扩展到其他 mutation，也不尝试反推/重写旧历史。

## 明确不做

- 不做「用一半/少量」快捷选项（前端已无）。
- 不自动单位换算（prd 不变量 5）。
- 不引入通用请求去重框架；幂等仅覆盖做菜确认，以事件表唯一键持久化。
- 不改 003 迁移；本轮幂等列通过 006 前向演进，已有历史保留。


## 公网入口变更（用户授权，2026-12-01 UTC）

- sslip.io 入口因百度云域名墙通知停用；当前唯一入口改为 `https://106.12.130.25/`。本节取代此前真域名/DNS 前提，不规避厂商管理限制。
- `DOMAIN` 为兼容的入口变量名，值改为 IP；Caddy 显式指定 Let's Encrypt ACME production directory 和 `profile shortlived`，避免 IP 默认 internal CA。官方说明 IP 证书有效期 160 小时，依赖 Caddy 持续运行、持久化 ACME 状态和 80/443 可达实现自动续期。
- 仅改 Caddyfile、入口环境变量与必要示例说明；停止旧代理后仅重建 Caddy（`--no-deps --no-build --pull never`），不重建 app、不改业务/认证/DB、不删卷、不输出凭据。旧域名不匹配代理路由，不再管理其证书，不能重定向继续使用。
- 回退为停止 Caddy/关闭入口并保留 app 与全部卷；备份旧 Caddyfile 仅供审计，不能自动恢复旧域名。证书或厂商阻塞如实交付错误，不降 HTTP、不自签、不换端口/隧道。
- 官方依据：https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability/ 与 https://caddyserver.com/docs/caddyfile/directives/tls 。落地前核对实际 v2.11.9 adapt JSON 的 issuer/profile，续期以配置、维护日志及 ARI 窗口为证据，不把首次签发说成已完成未来续签。

- 实测补充：首张 IP 证书签发成功，显式 `-servername 106.12.130.25` 信任校验通过；`-noservername` 与普通 curl IP 请求均报 TLS alert internal error。按官方 global `default_sni {$DOMAIN}` 为无 SNI 客户端选择 IP 证书，不设置 fallback_sni、不放开 HTTP Host 路由。只 reload Caddy，不重新签发。

- 旧入口拒绝补充：实测旧 SNI 已拒绝，但 Caddy 隐式 HTTP catch-all 仍将旧 Host 跳到旧域名 HTTPS，未知 HTTPS Host 返回空200（不是应用）。为明确停用，关闭隐式 redirect，显式只给 IP Host 做308，其余 HTTP/HTTPS Host 返回404；不添加旧域名站点或证书策略。
