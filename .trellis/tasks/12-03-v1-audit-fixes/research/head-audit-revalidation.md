# 原审查 11 项：HEAD 复核与规划建议

> 本文是研究时点证据；“待产品决策”等仅记录当时状态。用户后续已确认精确名/明确别名等规则，当前决策以任务 prd.md/design.md 为准，不据本文重开已确认选择。

## 范围与证据边界

- 复核 HEAD：`362357dda14ffcb2987a5e1f2250d0332efa343e`。
- `task.py current --source` 返回 `(none)`；按调用方指定研究 `.trellis/tasks/12-03-v1-audit-fixes`，未启动任务。
- 已读当前任务 PRD、父任务 `.trellis/tasks/09-29-wfd-product-planning/prd.md`、backend index/database/quality/error-handling、frontend index/type-safety 及工作流。
- 相关产品代码、Dockerfile、.dockerignore、restore 与规范相对 HEAD 无差异。以下行号为本次读取工作树中与 HEAD 一致的内容。
- 不联网、不读凭据/实际数据库、不提交/部署。不运行恢复或备份脚本，不构建镜像。唯一运行验证为本地 Fastify `inject`，使用合成路由响应、无数据库、无监听端口。
- 上级研究代理契约要求持久化发现，与调用方“不写文件”冲突；仅创建本研究报告，未修改产品代码、任务状态或其他文件。
- 检查结束时 `.github/workflows/deploy.yml` 出现新的未提交修改，本代理未写入该文件；未将并发修改纳入 HEAD 结论。

## 总览

| 项 | 现状 |
|---|---|
| 1 编码路径鉴权 | 仍存在，合成 Fastify 路由已复现 |
| 2 Docker 排除源码 data | 已修复，不应重复修 |
| 3 撤销不核对单位 | 仍存在 |
| 4 非 DATA_DIR 覆盖及侧文件 | 仍存在 |
| 5 force 保全旧库丢 WAL | 仍存在，未必每次丢数据，取决于未 checkpoint 内容 |
| 6 最终镜像缺恢复脚本 | 仍存在；部署文档已明确限制 |
| 7 登录无应用限速 | 仍存在 |
| 8 包含匹配参与身份 | 仍存在；测试还将此行为标为待产品决策 |
| 9 非法日历日期 | 仍存在；规范示例也只校验格式 |
| 10 过期日期负数被排除 | 仍被排除于排序候选，未从推荐结果排除；属需求/测试冲突 |
| 11 应用 schema 校验 | 仍缺失；restore 有表清单输出，但不是应用校验门禁 |

## 1. 原始 URL 前缀鉴权编码绕过

**现状与证据**

- `src/server/http/auth-plugin.ts:35-39` 仅去 query、尾斜杠，不与路由解析语义对齐。
- `src/server/http/auth-plugin.ts:56-62` 以原始 `req.url` 的 `/api/` 前缀决定是否鉴权；不命中直接放行。
- `src/server/modules/inventory/routes.ts:14-16` 的库存读路由没有第二层会话校验；其他领域路由同样依赖集中守卫。
- 本地用当前安装 Fastify 注册合成 `/api/inventory`，复刻上述守卫：`/api/inventory` → 401；`/%61pi/inventory` → 200 合成响应；`/api%2Finventory`、`/%2561pi/inventory` → 404。此证据说明 Fastify 解码静态路径与守卫原始前缀不一致，不代表已探测公网入口。

**最小修复方向**：把受保护 API 的认证绑定到注册的路由/作用域，而非原始字符串前缀；公共路由显式豁免，默认拒绝。若选择规范化方案，必须与 Fastify 路由语义一致且处理非法编码，不能只补一个特定 `%61` 替换。

**验收**：通过完整 app.inject 对所有受保护 API 的普通/编码变体覆盖 GET 与写操作，匿名请求不得进入领域 handler 或产生副作用；公共登录/health 正常；畸形编码可拒绝为 400/404，但不能 500 或放行。生产入口是否保留编码路径需后续独立环境验收。

**产品决策**：无需新增产品功能；认证不可绕过属于既定公网密码保护边界。

## 2. `.dockerignore` 的 `**/data` 排除源码

**现状与证据：已修复。**

- `.dockerignore:13-15` 已改为根运行目录 `/data`、`/backups`，明确保留 `src/server/data/recipes.json`。
- `scripts/copy-runtime-assets.mjs:16-25` 复制 `src/server/data` 至 dist；`scripts/copy-runtime-assets.mjs:29-36` 对非空种子设构建门禁。
- `Dockerfile:27-29` 执行构建；`Dockerfile:52` 将 dist 带入运行镜像。

**最小修复方向**：无需修改，加入防回归验收。

**验收**：后续允许构建时确认构建上下文不含根运行数据/备份，包含源码种子；最终镜像种子非空、空库启动能导入。此次未构建镜像，不能冒充镜像运行验收。

**产品决策**：无。

## 3. consumption 撤销未核对当前单位

**现状与证据：仍存在。**

- `src/server/modules/consumption/service.ts:141-145` 撤销直接加回原数值。
- `src/server/modules/consumption/repository.ts:89-94` 更新只有数量及时间，不核对单位。
- `src/server/modules/inventory/service.ts:75-80` 允许直接修改当前单位。
- 对照确认扣减 `src/server/modules/consumption/service.ts:80-85` 已核对单位，撤销遗漏。

**最小修复方向**：撤销事务中读取每件当前库存，当前单位与事件单位不一致则整单 409；不换算、不部分加回、不改写旧明细。商品缺失也不应静默跳过后宣告完整撤销。

**验收**：扣减“个”后改为“盒”，撤销返回可行动冲突；所有库存、原事件状态、撤销记录与最近做过标记均不变；混合多行中一行不匹配整单回滚；单位一致时恢复实际扣减量、重复撤销仍 409。

**产品决策**：推荐保留库存改单位能力，但阻止跨单位撤销并提示先核对库存单位。若改为“有历史就永远不许改单位”会限制既有能力，须用户确认，不能默默实施。

## 4. 任意已有非 DATA_DIR 目标覆盖与 WAL 残留

**现状与证据：仍存在。**

- `scripts/restore.mjs:132-139` 只对字符串 resolve 后等于 DATA_DIR 的目标要求 force；不是对所有已有目标保护。
- `scripts/restore.mjs:144-155` 旧库保全和 WAL/SHM 删除仅在 `isProdData && existsSync(dest)` 执行；非 DATA_DIR 的已有 app.db 直接 `copyFileSync` 覆盖。
- 侧文件可能保留并影响恢复副本；“生产目录主文件已不存在但侧文件仍在”同样不触发该清理分支。resolve 不是 realpath，目录别名/符号链接不能作为可靠安全边界。

**最小修复方向**：任何目标只要存在 app.db 或侧文件就默认拒绝；显式覆盖须离线、先完成第 5 项保全；校验源/目标不是同一实体，规范化真实路径；先验证再替换，不把“不是 DATA_DIR”当作安全证明。

**验收**：隔离目录中已有数据库或仅有 WAL/SHM、DATA_DIR 的路径别名、源目标相同均不得无确认写入；拒绝后文件字节不变；离线显式覆盖后新库只含备份内容，无旧 WAL 污染；失败仍有可用原库。

**产品决策**：无新增用户需求；CLI 破坏性覆盖契约需要在操作文档中明确。

## 5. `--force` 保留旧库时丢 WAL

**现状与证据：仍存在。**

- `scripts/restore.mjs:147-152` 只 rename 主库，再删原 WAL/SHM，未 checkpoint 或生成一致性快照。
- `src/server/db/connection.ts:14` 使用 WAL。已提交但未 checkpoint 的内容可能仅存在 WAL，保留下来的旧主文件不保证完整。
- `.trellis/spec/backend/database-guidelines.md:332-333` 明确禁止把活 WAL 库当普通文件复制。

**最小修复方向**：明确要求停止所有写者，替换前通过 SQLite backup/VACUUM INTO 生成并验证旧库自包含安全副本，成功后才能处理侧文件及替换；不能用删 WAL 代替保全。主库改名本身不是一致性备份。

**验收**：合成 WAL 库关闭自动 checkpoint，并用独立连接保持 WAL 中有已提交记录；按离线恢复协议执行后，保全副本能独立读到最新记录，恢复目标符合备份；保全失败绝不覆盖；不声称支持在线热覆盖。

**产品决策**：恢复期间接受停机是运维契约，应显式确认/记录，不引入在线热恢复。

## 6. Docker 最终镜像缺恢复脚本

**现状与证据：仍存在，文档已承认，不是部署修复已解决。**

- `Dockerfile:51-53` 只复制 node_modules、dist、package.json，无 scripts。
- `scripts/copy-runtime-assets.mjs:16-19` 也未将 restore 放入 dist。
- `DEPLOYMENT.md:234` 明确原镜像没有 `/app/scripts/restore.mjs`，不能假设容器内 `npm run backup:restore` 可用。

**最小修复方向**：仅 COPY 恢复入口及其必须依赖到最终镜像，不把整份 scripts 目录或源码搬入运行镜像；与第 11 项共享校验模块时一并打包。实际恢复用停 app 后的一次性容器执行，不对正在运行的 app 做热覆盖。

**验收**：构建后无宿主源码挂载的一次性容器能执行 `--list`、`--check` 和隔离恢复演练，node 用户具有目标写权限；没有备份时给出可行动提示；不能只断言文件存在。

**产品决策**：父 PRD 要求恢复演练成功，但不限定工具必须在镜像。推荐随镜像提供可用入口；若采用独立工具容器也可满足需求，但须明确唯一受支持路径，避免两份实现。

## 7. 登录无应用限速

**现状与证据：仍存在。**

- `src/server/modules/auth/routes.ts:21-29` 解析后直接 login；`src/server/modules/auth/service.ts:61-70` 凭据失败即 401，无尝试计数/冷却。
- `src/server/app.ts:55-60,66-95` 无限速注册，且 `trustProxy: true`。若按 IP 限速，必须同时检查代理信任边界，否则不能把任意转发头当客户端身份。
- `src/server/http/errors.ts:54-57` 已有 RateLimitedError，可复用统一 429 信封。Caddy 当前配置也无登录速率策略，但本项结论仅指应用无保护。

**最小修复方向**：登录入口增加有界尝试窗口与短暂冷却，不引入 Redis；IP 来源只信任已知反代链，统一错误信封及 Retry-After。不能把整账号永久锁死作为暴力破解防护。

**验收**：注入时钟测试阈值前后、冷却恢复、不同来源、成功/失败策略、计数存储上限；429 无 Set-Cookie/会话写入，错误不回显输入；伪造 X-Forwarded-For 不得绕过部署信任策略。

**产品决策**：阈值/窗口、只计失败还是计全部尝试、成功是否清计数、进程重启是否重置、单账号共享冷却的拒绝服务风险都需定案；原 PRD 未指定数值，不应凭空写成既定要求。

## 8. 包含匹配参与身份：“牛奶巧克力 = 牛奶”

**现状与证据：仍存在。**

- `src/server/modules/ingredients/resolver.ts:79-83` 双向 includes 立即返回候选。
- `src/server/modules/ingredients/service.ts:63-64,85-88,126-128` 新建去重、改名冲突、库存自动身份复用都调用完整 resolver。
- `src/server/modules/inventory/service.ts:41-42` 未显式指定 ingredientId 时走该路径。因此已有牛奶时，牛奶巧克力会复用牛奶身份；直接新增还可能报重复。
- `src/server/modules/ingredients/resolver.test.ts:139-144` 明确承认白菜/小白菜无法正常共存，并将收紧守卫标为产品决策。不是单改一条测试即可解决的问题。

**最小修复方向**：将身份解析限制为规范化精确名及明确别名；模糊包含不能自动合并/阻止创建。菜谱读取匹配与身份建立分开，明确别名是否用于身份等价；不要自动批改既有食材 ID、库存映射或历史。

**验收**：牛奶与牛奶巧克力、白菜与小白菜在任意创建顺序均能独立存在，新增/改名不误冲突；明确别名仍按选定契约工作；库存自动录入不串 ID；推荐不能因此显示并不存在的牛奶库存。

**产品决策**：必须决定菜谱只读匹配是否也禁用包含、品牌名/切块等如何通过显式别名处理，以及既有错误映射的用户确认修正入口。仅收紧创建路径不能彻底消除菜谱侧误匹配。

## 9. schemas 接收 `2026-02-31`

**现状与证据：仍存在。**

- `src/shared/schemas.ts:15-17` 只用正则匹配形状；创建日期 `src/shared/schemas.ts:119-120`、修改到期日 `src/shared/schemas.ts:143` 复用此 schema。
- `.trellis/spec/frontend/type-safety.md` Dates Are Date-Only Strings 的示例同样仅格式验证，需要先同步真实日历日期约束，不能让修复与规范继续冲突。

**最小修复方向**：共享 IsoDate 增加年月日合法性校验（包括闰年），保留 date-only、不依赖本地时区；不要让 Date 自动滚到 3 月后接受。合法过去日期依然可录入。

**验收**：拒绝 2026-02-31、2026-02-29、00/13 月、00/32 日；接受 2024-02-29、合法过去日期以及字段允许的 null；create/update HTTP 400 且无写入；多时区结果一致。

**产品决策**：无需禁止过去日期。既有非法日期如何展示/提示需规划，不能静默修正成某个真实日期或自动改历史数据。

## 10. recommend 过期负数排除

**现状与证据：需纠正原描述。**

- `src/server/modules/recommend/service.ts:150-154` 仅将 `expiringInDays >= 0` 纳入排序候选。`src/server/modules/recommend/service.ts:142-161` 没有按过期状态过滤推荐结果。
- `src/web/lib/mock.ts:513-520` 同样逻辑。
- `src/server/modules/recommend/service.test.ts:274-285` 显式要求过期排在未过期之后；`src/server/modules/recommend/service.test.ts:259-271` 还确认过期库存有货且参与推荐。
- 与父 `.trellis/tasks/09-29-wfd-product-planning/prd.md:31-33` 实际到期日优先、更早到期、日期不作安全判断的自然语义不一致。该测试锁定的是现实现状，并非上位需求的充分证据。
- 额外影响：同食材同时有过期与未过期批次时，`src/server/modules/recommend/service.ts:64-65` 先取最早批次，若为负数，排序便完全忽略该食材，而不是继续取未来批次。

**最小修复方向**：若确认按真实到期日升序，移除非负限制，保留 null 最后，并同步 mock、测试。若用户选择未过期优先，必须先修改/澄清上位产品契约，显式分层而非隐式丢弃负数。

**验收**：同匹配组中覆盖昨日、今日、未来、无日期及同食材多批次；推荐不隐藏过期，isExpired 正确，mock/live 一致，最近做过不影响排序；full/partial 的既定优先级不被意外改变。

**产品决策**：过期是否作为最早到期排在前面必须明确。推荐遵循现 PRD 按日期升序；不得将此修复表述为恢复“被过滤的过期菜谱”。

## 11. backup/restore 只验 SQLite integrity，不验应用 schema

**现状与证据：仍存在，但 restore 已有清单输出。**

- `src/server/modules/backup/service.ts:63-71` 只跑 integrity_check；`src/server/modules/backup/service.ts:98-112` 通过即进入保留策略清理。
- `scripts/restore.mjs:49-59,104-109,125-130` 成败取决于 integrity。
- `scripts/restore.mjs:66-81` 的 inventory 函数列举表、统计可找到的四张表、读取最高版本；缺失表直接 continue，缺失迁移表为 0，不构成失败。任意合法空 SQLite 可以被称为 OK；伪造/超前迁移版本也未拒绝。
- `scripts/restore.mjs:155-164` 替换目标后才打印清单，不能保护写入前应用兼容性。
- `scripts/deploy.sh:174,189` 部署前备份亦使用此校验函数，修复共享校验要纳入部署回归。
- 当前迁移文件最高为 `006_consumption_idempotency.sql`；不能只用“最高版本号正确”代替表/列结构校验。

**最小修复方向**：统一只读备份校验契约，校验 integrity、必要表/列、迁移序列与支持版本、外键一致性；从恢复源验证到目标验证都要使用，源不合格绝不覆盖，备份不合格绝不清旧备份。旧库迁移只在隔离副本验证，不迁移原备份或生产目标来“验证”。

**验收**：空库/其他应用库、缺表缺列、伪造迁移记录、未来版本、外键坏数据拒绝；合法零业务数据库允许；当前版本可恢复且关键记录一致；支持的旧版本在副本迁移后可用；校验失败不触碰目标和已有好备份。不能以行数为 0 判断坏库。

**产品决策**：支持哪些旧备份版本、是否允许隔离副本自动前向迁移，需要明确兼容矩阵。父 PRD 已要求恢复演练通过，不能把 integrity OK 当作该验收完成。

## 规划优先级与未决项

1. 优先封堵 #1 认证绕过，以及 #3/#4/#5 的库存或恢复数据损坏风险。
2. #4/#5/#11 共用恢复安全协议，#6 为工具交付；建议一并设计但分别验收。恢复必须离线，源校验与旧库一致性保全先于替换。
3. #8 身份匹配、#10 过期排序、#3 跨单位撤销交互需用户确认；#7 限流策略及 #11 旧备份兼容范围需决策。
4. #9 需先同步日期规范；#2 仅防回归，不重复修复。
5. 本报告只完成代码研究及 #1 的合成路由机制复现；未完成产品集成回归、容器构建、恢复演练或公网安全验证。
