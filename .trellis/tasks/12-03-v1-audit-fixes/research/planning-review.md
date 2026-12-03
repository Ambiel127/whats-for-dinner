# 规划复核：F01–F22 与恢复/会话边界

复核范围：当前工作树（HEAD `4badefda1136c5d9ee131edaac42e2ace90ad023`）、`prd.md`、`design.md`、`implement.md`、`findings.md` 及两份现有 research。未 start、未修改产品代码、未联网、未读取真实数据/凭据、未提交或部署。

## 结论

F01–F22 在 PRD、设计和执行计划中均有映射；F02 被标记为仅回归，F12 的旧阈值被明确废弃，没有发现整项遗漏。产品已确认的多批同单位合并/按日期分配、精确名/明确别名、临期零命中过滤、依赖告警范围与现有行为边界没有明显冲突。

以下 5 项仍是实施前必须补齐的规划缺口；均可用最小文档修订解决，不重开已确认的产品选择。

## 必须修订

1. **P0：F04/F05 的并发恢复文件边界还不够可执行。**
   - `design.md:61-65` 同时要求新工具互斥锁、唯一暂存路径、旧库保全和原子替换，但没有定义锁文件位置/获取时机/释放与异常清理，也没有把“同一恢复会话生成的 staging、pre-restore 副本、诊断文件”限定在目标目录之外或明确哪些文件可被清理。
   - 当前 `scripts/restore.mjs:132-151` 只按 `resolve(DATA_DIR)` 判断生产目标，且 `app.db.pre-restore-<秒级时间戳>` 可能在同秒恢复时重名；并发 restore/备份可能互相覆盖或误删侧文件。
   - **最小修订：** 在设计和 implement 中写死：先在目标目录之外（例如 DATA_DIR 的父级/工具工作目录）以 `open(..., 'wx')` 原子取得 restore lock，再做源/目标检查；锁覆盖校验、保全、替换、最终验证，`finally` 只释放本次锁。staging、旧库副本和诊断文件使用随机/单调唯一名且“存在即失败”，绝不覆盖；目标目录只允许工具创建的 `app.db` 及其副本变更。明确备份写入与 restore 的并发策略（至少 restore 不得与目标写者/另一个 restore 并行），不要把 lock 的存在误当作停机证明。

2. **P0：1–6 兼容验证与 WAL 保全的阶段契约需拆开。**
   - `design.md:54-57,61-65` 已要求支持历史 1–6 和副本前向迁移，但没有规定“迁移记录/名称/结构验证”是在迁移前如何判断各历史版本，也没有明确迁移 runner 的 `MAX(version)`/已应用集合不能绕过缺号、伪造名称或非当前版本列结构。
   - 当前 `src/server/db/migrate.ts:48-87` 会按已应用集合应用 pending，不自行证明历史序列连续；当前 `scripts/restore.mjs:49-81` 只做 integrity 和宽松 inventory，不能承担该契约。WAL 旧库保全若只文件复制仍违反 `.trellis/spec/backend/database-guidelines.md` 的在线 WAL 约束。
   - **最小修订：** 将流程明确为：源只读识别（完整 001–006 的版本、名称、预期表/列/索引及无缺号）→ 在唯一隔离副本打开并用 SQLite backup/VACUUM INTO 形成自包含副本（包含已提交 WAL）→ 仅在副本前向迁移 → 再跑完整校验；原源、原备份和目标均不迁移。对 1–6 各版本列出“迁移前允许结构/迁移后当前结构”的测试矩阵；非法空库、未来版本、缺号/伪造记录、缺列和坏 FK 在触碰目标前失败。另明确“源存在 `-wal/-shm` 时不能直接 `copyFile`，只有关闭全部写者后的 SQLite 一致性快照才可保全”。

3. **P1：F06/F13/F18 的会话锁定缺少可证明的状态/代际契约。**
   - `design.md:20-24` 说“登出开始锁定、取消在途、清理缓存、迟到响应不得回填”，但没有定义 lock 状态如何阻止 `sessionQuery`/受保护 query，或如何区分登出前与重新登录后的响应。
   - 当前 `src/web/hooks/useSession.tsx:75-92` 会在登出失败后直接写 anonymous 并 invalidate 业务查询；`src/web/App.tsx:31-43` 未显式关闭 reconnect；`src/web/lib/http.ts:9-18,68-70` 的 401 通知是全局副作用。仅写规划中的 query cache 操作不足以防止已经发出的 fetch/mutation 在清缓存后重新插入旧数据或触发旧导航。
   - **最小修订：** 在 design/implement 增加最小状态机：`active → loggingOut/locallyLocked → anonymous`，以及会话代际/操作 token；锁定态禁用 session 自动请求和所有受保护 query，所有响应/副作用提交前校验同一代际，重新登录递增代际。明确 `cancelQueries`、移除业务缓存、`refetchOnReconnect:false`、失败重试入口和 `AbortSignal` 的职责边界；网络/5xx 只显示“本地已锁定、服务端未确认”，不得把失败写成 confirmed anonymous。覆盖主动返回/离页、401、迟到读与迟到 mutation 四类验收。

4. **P1：F01 的“路由语义鉴权”未指定 Fastify hook 的可行位置。**
   - `design.md:11-16` 要求依据注册路由身份/metadata，但当前 `src/server/http/auth-plugin.ts:45-62` 使用 `onRequest` 和原始 `req.url` 前缀；Fastify 在 `onRequest` 阶段未必已提供最终 route metadata。若直接把 `routeOptions.url` 填入现 hook，可能仍不能覆盖编码路径或导致公开路由排除失效。
   - **最小修订：** 明确采用 route-scoped `preHandler`/注册时的 protected scope（公开路由显式注册在 public scope，API 默认 protected），或证明所选 hook 能取得解码后的最终路由并覆盖 catch-all。执行清单增加完整 app.inject 矩阵：普通/编码 GET 和写请求、未知 API、公开 login/logout/session/health；断言匿名请求不进入 handler、不写 Cookie/数据库，不能只测合成守卫。

5. **P1：F08 的 10 次/10 分钟限流边界与格式请求处理仍有歧义。**
   - `design.md:28-30` 已写入用户确认的全账号、单实例、成功清零和重启重置，但“格式校验失败也不得成为无界昂贵凭据校验旁路”没有定义格式失败是否消耗 10 次额度、限流检查在 schema parse 前还是后，也没有写明并发请求下窗口队列的原子更新和 `Retry-After` 舍入。
   - 这会造成实现把 malformed 请求错误计入账号凭据失败，或让大量 malformed 请求绕过统一的 429/成本边界；两者都可能偏离“10 次失败/10 分钟且可恢复”，并且不能影响已有会话。
   - **最小修订：** 明确：只有结构合法但凭据错误才进入 10 次失败队列；格式错误走廉价 4xx，不创建会话、不增加凭据失败计数（如要另设成本门禁须另行批准，不加入本任务）；每次失败/成功/过期清理在同一进程状态对象内完成，最多保留 10 个时间戳，429 的 `Retry-After = ceil(最早未过期失败 + 600s - now)`，成功清零；并发登录测试确认阈值处无会话/Cookie、已有会话仍可用、冷却后可恢复。这样不引入 IP、Redis 或新产品功能。

## 其他检查结果

- 设计保留现有实际扣减量、幂等 key、手动单位修改、历史不重写和 mock/live 分层，没有发现把既有行为误改成相反契约的条目。
- `F02` 的 Docker ignore 修复和 `F12` 阈值废弃均有明确回归边界；不应在 implement 阶段重新实现/索要决策。
- 当前 Docker runtime 仍不含 `scripts/restore.mjs`，但设计已将“单一受支持恢复入口及必要运行资产”列入 F07；实施时需把该入口与共享校验契约一起验证，不能只验证文件存在。
