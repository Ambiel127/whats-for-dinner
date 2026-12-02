# M4 实施计划

> 归属父任务 M4。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/backend/` 全部 5 份与 `.trellis/spec/frontend/` 全部 7 份。

## 前置

- [ ] M3 完成：推荐可用。
- [ ] M0 的部署验证项补完（若当时被证书/DNS/端口阻塞）。

## 实施顺序

### 1. 事件模型

- `consumption_events` + `consumption_event_items` 迁移；**history 行永不删除**。
- 事件记录**实际发生**的数量，不是请求的数量。

### 2. service 层

- `confirm()`：单事务遍历明细、clamp 到剩余量、写当前库存与事件。
- `undo()`：新事务，加回实际扣减量、新增撤销事件、原事件 `status` 置 `undone`。
- 重复提交幂等：同一 intent 不产生两条 applied 事件。
- 本轮修复：`ConsumptionInput.idempotencyKey`（UUID）贯穿确认页、HTTP、mock、service；新迁移为事件增加 nullable 唯一键与请求指纹，同键同请求重放原事件，同键不同请求 409。
- 每行记录 `min(requested, currentStock)`；混合零库存行不写明细，全部为零 409 且不占幂等键；拒绝同一请求中的重复商品。
- 验证：超量扣减再撤销、事务失败不留写入、同键并发/跨连接重试、新键独立、撤销后重放、前端失败重试 key 稳定、mock/live 一致。

### 3. 前端

- `ConsumeConfirmScreen`：默认项与预填、调整、补充库存项、「用完」；单位不同不预填。
- 撤销入口与 `ConsumeHistoryScreen`。
- mutation **不自动重试**；成功后失效 `inventory` / `consumption` / `recommendations`。

### 4. 端到端与部署

- 走通完整链路；真机与桌面检查。
- 首次生产构建 + `docker compose up --build` 部署到公网 IP 的可信 HTTPS；本轮入口切换仅操作 Caddy。

## 验证

```bash
npm run lint && npm run typecheck && npm test && npm run build
docker compose config && docker compose up --build
```

- 单测覆盖 `backend/quality-guidelines.md` 的 Data-Integrity 表：扣减原子性、库存不为负、撤销恢复实际量、撤销非破坏性、手动更正不改历史、零数量隐藏不删除、最近做过派生、无重复扣减。
- 手工验收：单位不换算、撤销记录留存、过期库存仍可展示/推荐、7 天滑动会话、3 份备份滚动。

## 本轮缺陷复盘

1. **根因分类：契约落差与测试缺口。** 库存做了 clamp，却将请求量原样写入事件；服务端没有持久化 intent，原设计还将两次 confirm 当作两个独立意图，与 PRD 的重复提交保护不一致。
2. **为何表面防护不足：** 禁用按钮和 `retry: false` 只能减少前端发起次数，无法处理响应丢失后的重试或直接重放 HTTP 请求；只检查库存不为负，也无法发现撤销凭空增加库存。
3. **防复发机制：** 必填 UUID 契约、唯一索引与 immediate 事务共同保证同一意图只写一次；先计算实际量再统一写库存/明细；单测同时断言当前库存、事件内容和撤销结果。
4. **扩展核对：** mock、HTTP、UI 必须共享重放语义；检查失败回滚、撤销后重放、重启后的持久化和旧迁移兼容，不只测试单次成功。
5. **知识落库：** 已更新 backend database/quality 与 frontend hook/quality specs；数据库规范保留请求、响应、校验矩阵、正反例与断言点。不写入全局经验库（属于本项目业务契约）。

## 本轮修复验证记录

- 已通过：`npm run typecheck`、`npm run lint`、`npm test`（22 文件、280 项）、`npm run build`、`git diff --check`；代码稳定后再次执行静态检查与构建仍通过。
- 随机顺序全量复跑：`npx vitest run --sequence.shuffle --sequence.seed=20261014`，22 文件、280 项全部通过。
- 回归覆盖：超量只记录实际扣减量，撤销加回实际量；失败回滚库存/事件/幂等键；同键重放与不同内容冲突；撤销后重放；数据库重开与重新登录后的幂等性；005→006 保留旧事件；确认页失败重试键稳定；HTTP 传递 UUID；mock 原子性与不可变撤销。
- 并发验证：除 HTTP 并发注入外，独立审查使用构建产物、临时 SQLite 文件和 worker_threads 独立连接，以共享屏障同时发起竞争。5 个同键请求返回同一事件，库存 4→3；3 个不同键各请求 2，实际记录 2+1，第三个 409 且不新增事件；并发撤销只有一次加回、另一次 409；撤销后新连接重放仍返回原 undone 事件且库存不变。该验证是跨线程/跨连接功能验证，不等于多进程或长时间压力测试。
- 本轮不自动修正旧错误事件：若旧明细曾保存超量请求值，无法可靠反推当时实际扣减量；撤销此类旧事件仍有多加库存风险，需单独核对。
- 独立审查结论：本轮两个缺陷修复通过，无剩余阻塞问题。已核对全部相关 diff 与新文件（排除 .idea/、凭据）：请求指纹覆盖菜谱引用和排序明细，且不依赖库存/撤销状态；UUID 在页面、HTTP、mock 与后端贯通；006 只新增 nullable 列和唯一索引，保留旧历史，不回写旧错误量。
- 独立审查自行执行 `npm run typecheck && npm run lint && npm test && npm run build`，22 文件、280 项通过；主会话另报告 `npx vitest run --sequence.shuffle --sequence.seed=20261014` 同样 22 文件、280 项通过。
- 审查补充 1 条前端真实恢复路径测试（`ConsumeConfirmScreen.test.tsx`）：服务端已提交但响应丢失 → 用户编辑数量仍沿用原 key → mock 实际返回 409、库存不再扣 → 取消并重新进入 → 新 key 成功确认。新增后该文件 4 项通过，typecheck/lint 与 `git diff --check` 再次通过；主会话随后执行最终 `npm test && git diff --check`，22 文件、281 项全部通过（此前 280 项为新增前结果）。业务实现无需修改。
- 本轮未提交、未部署；Docker/HTTPS、完整浏览器链路及 iPhone/Android 真机验收仍未完成，M4 不归档。

## 手动推荐分区展示（审查后用户确认）

- 需求：手动推荐的完整匹配与部分匹配分区展示，完整匹配在前，部分匹配作为备选在后；用标题、数量和分隔线区分，空分区不显示，不设数量阈值。
- 边界：仅修改 `src/web/screens/recommend/RecommendScreen.tsx` 及对应页面测试；按响应中的 `matchKind` 稳定分组，保留各组服务端顺序、现有缺失食材提示与详情入口。不修改临期推荐、API/匹配算法、零命中筛选或审查中的其他问题，不提交/部署。
- 验证：混合结果、仅完整、仅部分、空结果、无选择、组内顺序与详情导航；临期模式不增加分区。运行定向测试、typecheck、lint、全量测试与 build，再独立审查。
- 状态：页面实现及独立审查通过；未提交、未部署，不改变 M4 仍待上线验收的状态。
- 验证结果：新增页面测试 8/8，页面与原有 web 回归随机顺序合跑 23/23；根级 `npm run lint`、`npm run typecheck`、`npm run build` 通过，最终 `npm test -- --maxWorkers=1` 为 23 文件、289 项通过，`git diff --check` 通过。
- 视觉检查：使用 mock 页面核对桌面截图及 390px 内容容器收窄截图，两组标题、数量和分隔线清晰，未发现横向溢出。容器收窄不是移动端视口模拟，更不等于 iPhone/Android 真机验收；真机检查仍待完成。

## 远程执行策略（用户授权使用 baidu-vps）

- 目标：减少本地资源占用；后续依赖安装、lint/typecheck、全量测试、生产构建及 Docker 验证优先经 `ssh baidu-vps` 执行。本地保留代码编辑、定向检查和必要浏览器交互。
- 资源盘点：Ubuntu 24.04、2 核、约 3.3 GiB 内存，检查时可用约 2.6 GiB，磁盘剩余约 180 GiB；无 swap。Docker Engine 29.1.3 可用，无运行中容器；未检测到 Node/npm，`docker compose` 插件缺失，存在独立 `docker-compose`（版本尚未核实）。目前仅做只读检查，尚未安装或部署。
- 执行约束：重检查串行进行，Vitest 默认 `--maxWorkers=1`，避免安装、构建和测试同时抢占资源；运行时使用 Node 22，优先隔离容器，不依赖 VPS 全局 Node 环境。
- 同步约束：必须包含待验证的未提交/新增源码；排除 `.env`、凭据、`.git`、`.idea`、`node_modules`、构建产物及真实 data/backups。记录源码快照和精确验证命令，不把 Linux 原生依赖复制回 Windows。
- 隔离约束：先为远程项目目录写明结构、命名及清理规范，再写入源码；验证使用独立容器/临时数据库/独立卷，不覆盖现有服务或生产数据。首次准备执行环境时核实 Compose 版本与镜像可达性。
- 访问约束（本轮授权更新）：用户已明确授权安装缺失环境、将当前完整 working tree 部署到 baidu-vps 并提供公网试用；仅开放 80/443，保留 SSH/fail2ban 与无关服务。原 sslip.io 试用已被后续用户授权撤销，当前只允许 IP `106.12.130.25`，仅在取得公信 HTTPS 后提供登录，不以明文 HTTP 或自签证书替代。
- 产物与清理：保留可复查的日志和验证结果；临时容器、临时测试数据按验证完成后清理，依赖/构建缓存可复用但不无限累积。真实数据和备份不得随清理删除。

## 本轮公网部署计划（2026-10-14，执行前补充）

- 部署范围：当前 tracked + 非忽略 untracked（含 006 迁移、全部新增测试和手动推荐分区），不使用 `git archive HEAD`；排除 `.git`、`.idea`、`.env`/凭据、node_modules、dist、data、backups 与临时产物。不提交、不覆盖业务源码，不引入 OCR/API。
- 最小差距：缺远端 Compose v2、可用 Node 22 镜像与公网 TLS；只在实证必要时修改 Dockerfile/Caddyfile/Compose，并在此记录理由。
- 远端结构：先写 `/opt/whats-for-dinner/CLAUDE.md` 约定，再建 `releases/<UTC时间>-snapshot`（不可变输入及归档/hash 清单）、`shared/env`（600 独立凭据）、`shared/logs`（安装/四门禁/构建/启动审计）、`current`（当前 release 符号链接）。首次使用独立具名 data/backups 卷，绝不重置已有卷。
- 步骤 1：检查 DNS、端口/已有服务及可信镜像通路；经 Ubuntu 官方 apt 安装 Compose v2，Node 22 优先容器；不修改全局 daemon 镜像信任，不运行无关镜像。网络失败时有限探测并报告证据，必要由本机拉官方镜像 save 后传输。
- 步骤 2：生成完整 working-tree tar 与逐文件 SHA256 清单、HEAD/status 元数据；安全传到 release，远端校验归档 hash；随机强密码仅远端生成到 600 env，用户名 admin，不复制本地 env/数据库、不输出密码。
- 步骤 3：依赖安装及 `npm run lint` → `npm run typecheck` → `npm test -- --maxWorkers=1` → `npm run build` 串行，记录精确命令/版本/测试数；重任务后台日志配有限轮询。
- 步骤 4：安全验证 Compose config（不打印插值后的凭据），构建 app 镜像、验证 Caddy 配置、启动全新独立卷上的 app+caddy；只暴露 80/443。记录镜像 digest/id 与容器健康。
- 步骤 5：验证 HTTPS 信任链、HTTP 仅跳转、健康端点、迁移；备份及恢复在临时目录/临时卷进行，校验完整性与关键记录，不污染正式库存；浏览器完整链路和真机验收由主会话负责。
- 交付：URL、远端绝对路径/凭据文件路径、四门禁结果、镜像 hash、HTTPS/容器状态、备份恢复证据与未完成验收；保持任务 in_progress、未提交未归档。

### 部署最小修正与前置证据

- `.dockerignore` 原 `**/data` 会排除必须入镜像的 `src/server/data/recipes.json`；改为仅根 `/data` 与 `/backups`，保留构建时非空种子断言。
- Dockerfile 删除 `# syntax=docker/dockerfile:1`：本文件不依赖外置 frontend 特性，VPS Docker Hub 直连 12 秒超时，使用 Docker 内置 frontend 避免隐式下载。
- Caddyfile 删除全局邮箱指令：实际官方 Caddy 镜像 `caddy adapt` 在空邮箱时报 `parsing caddyfile tokens for 'email': wrong argument count or unexpected line ending after 'email'`（exit 1），有效测试邮箱则 exit 0；无邮箱 ACME 为正常签发路径，不使用虚构联系邮箱。
- Node/Caddy 从镜像代理拉取，但先在本机查询官方 Docker registry 的 linux/amd64 manifest digest 并按 digest 拉取校验：Node `sha256:d20a7b8b4184bf74fe77499b5460a3d69e582bc733d50287e40c3fe791764851`；Caddy `sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424`。未修改 daemon 配置。Node 实测 `v22.23.5`，Compose `2.40.3+ds1-0ubuntu1~24.04.1`。
- Debian 官方 CDN 包索引实测约 26.7 KB/s，20 秒仅收到 534,722/8,790,396 bytes；清华 Debian 镜像同一文件 6.38 秒完整下载（约 1.38 MB/s）。Dockerfile 增加默认仍为 `deb.debian.org` 的 `DEBIAN_MIRROR` build arg，仅本次构建覆盖 `mirrors.tuna.tsinghua.edu.cn`；APT 仍使用 Debian archive keyring 验证 Release 签名与包 hash，不使用 trusted=yes 或跳过 TLS/签名。首次慢速验证容器停止后重新串行执行，日志保留。
- 非阻塞静态缓存问题交主会话评估，本部署子任务不扩展修改业务源码。

## 公网部署执行结果（远端 UTC 2026-12-01，接续既有流水）

### 已完成的部署证据

- 公网入口：**https://wfd-106-12-130-25.sslip.io/**。本机与 VPS 均实测 HTTPS 首页 200、证书校验通过（curl `ssl_verify_result=0`）；HTTP 首页和登录 POST 均 308 到同路径 HTTPS，不提供明文登录。
- DNS：本机及 VPS 均解析到 `106.12.130.25`；备用 `106-12-130-25.sslip.io` 也由 VPS 实证解析，但未作为正式入口或申请其证书。
- 证书：Let's Encrypt（issuer `YE1`），CN 为正式入口；有效期 `2026-12-01 07:16:29 UTC` 至 `2027-03-01 07:16:28 UTC`。OpenSSL 信任链与 hostname 校验通过。证书及 ACME 状态持久化于 Caddy 专属卷，不使用自签证书或 `-k`。
- 部署目录：`/opt/whats-for-dinner/releases/20261201T063244Z-snapshot`；`/opt/whats-for-dinner/current` 已指向该 release。Compose project 为 `wfd-preview`。
- 凭据：`/opt/whats-for-dinner/shared/env/production.env`，root 所有、0600，独立随机强密码；校验长度不少于 32 字符，未输出内容、未复用本地 env。用户名/密码只由服务器环境传入 app；已扫描验证后的前端产物，不含生产密码。不要把 env、插值后 Compose 或 cookie 打印到工具输出/日志。
- 快照 provenance：原始 `source.tar.gz` 的 SHA256 为 `15d3af86d9864725e23b41de0fd799289506f139dd693e4efbf5e06b0a379350`，远端 `sha256sum -c SHA256SUMS` 通过。以 HEAD `55a48aee44b93f4439dca5ceab01a514ce15f5cf` 加完整 WIP（291 文件）同步，不是仅部署 HEAD；对初始逐文件清单核对，本地除 Dockerfile/本记录外均一致，远端业务源码全部与清单一致。
- 发现并修正远端快照的 Dockerfile 尚不含本地 `DEBIAN_MIRROR` 参数：仅增量同步该配置，原版保留于 `shared/artifacts/Dockerfile.snapshot`。原 SHA256 `1fe5bc43d4b6f7f959c63692fbae869363ac332621ba8bfcc9b98da90c79ba05` → 当前 `758f69dc4aa98143b6f1feea4eeaaaaa0eb9934afc030356d9be6db3cff25e08`。Caddyfile、.dockerignore、Compose 与本地相同，不覆盖业务源码。完整 hash 见 `shared/logs/deploy-config-hashes.log`。
- 构建与启动：`docker compose -p wfd-preview --env-file /opt/whats-for-dinner/shared/env/production.env config --quiet` exit 0；官方 Caddy 配置校验 exit 0。`docker compose ... build --build-arg DEBIAN_MIRROR=mirrors.tuna.tsinghua.edu.cn app` 记录 `BUILD_EXIT=0`；随后 `up -d --no-build --pull never`，使用已验证镜像而非启动时隐式下载，记录 `START_EXIT=0`。未改 daemon trust，未跳过 APT 签名/包 hash 或 TLS 校验。
- 生产 app 镜像 ID / repo digest：`sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97`（`whats-for-dinner:latest`）；Caddy 镜像 `sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424`。app 使用 uid/gid 1000 的 node 用户、Node `v22.23.5`。
- 运行状态：`wfd-preview-app-1` running / **healthy**、restartCount 0；`wfd-preview-caddy-1` running、restartCount 0。Compose 原配置未给 Caddy 定义 Docker HEALTHCHECK，不把其状态误写为 healthy；以真实公网 HTTPS 200 验证代理。仅发布 TCP 80/443 与 UDP 443；app 3000、Caddy admin 2019 均未绑定宿主公网端口，未修改 SSH/fail2ban 或其它服务。
- 健康与鉴权：`GET /api/health` 为 200，返回 `status=ok`、`migrationVersion=6`；未登录 `GET /api/inventory` 为 401，使用统一 unauthorized 信封。
- 迁移与持久化：新独立卷 `wfd-preview_wfd-data:/data`、`wfd-preview_wfd-backups:/backups`（另有独立 Caddy data/config 卷）。首次启动迁移 1–6、372 条菜谱、空用户库存/历史；初始即生成一致性备份。对 app **force-recreate** 后再次健康，容器 ID 改变但关键表 fingerprint 完全一致：`2b5cffb5bc23d7094552238f43ef94d53d6bfa9ab20a55b3d7130334e30d8d5e`。此操作在通知浏览器验收前完成，之后不再重启生产容器。
- 备份恢复：启动备份 `/backups/app-20261201T081440Z.db` 以只读备份卷挂入隔离临时容器，复制至其 `/tmp` 后完整性检查 ok、foreign_key_check 无错误；schema/recipes/ingredients/inventory/consumption 关键表逐行相等（含 migration 6、372 菜谱），fingerprint 与重建前一致。随后仅在恢复出的临时副本上调用真实 `runBackup` 4 次，保留最近 3 份且逐份完整性通过；未改生产库存或删除正式备份，临时容器和副本已移除。每日调度配置为 04:30（容器 UTC），保留 3 份；没有把隔离保留策略演练写成已经等待过四天的定时任务实测。
- 生产构建关键产物 `dist/server/index.js`、`dist/server/data/recipes.json`、`dist/web/index.html` 的 SHA256 与四门禁流水产物逐项一致，见 `validated-build-hashes.log` / `production-build-hashes.log`。

### 四门禁与日志

- 接管时原验证容器已经结束并清理；不重复安装/测试。`shared/artifacts/validate.sh` 使用 `set -eu` 串行运行，`shared/logs/validation.log` 最终到达 `ALL_FOUR_GATES_PASSED`，因此 lint、typecheck、`npm test -- --maxWorkers=1`、`VITE_API_MODE=live npm run build` 均 exit 0（Node `22.23.5` / npm `10.9.9`）。测试为 **23 文件、289 项通过**；原流水未分别落单项 exit 文件，不声称拿到了已被删除容器的 inspect 结果。该证据推导已另存 `shared/logs/gates-evidence.json`。
- 部署证据统一位于 `/opt/whats-for-dinner/shared/logs/`：`build.log`、`start.log`、`https-smoke.log`、`certificate.log`、`tls-chain.log`、`containers.log`、`persistence-before.json` / `persistence-after.json`、`restore-drill.log`、构建/配置 hash 日志。
- 本地 `git diff --check` 通过。根目录不存在 CLAUDE.md，沿用已有 AGENTS.md/Trellis 规范；远端部署目录已有 CLAUDE.md，已先读取遵守。本次接管未改业务源码、Compose、.idea 或本地 env，未提交/归档。

### 依赖安全风险（仅记录，不自动修复）

- 构建阶段 npm 对全部依赖提示 17 项（含开发/构建依赖：2 high、1 critical）。按主会话要求另以同一快照 lockfile 运行 `npm audit --omit=dev --json`，原始结果保存为 `shared/logs/audit-production.json`，命令 exit 1 代表确有漏洞而非审计未完成；`audit-production.stderr` 及 `audit-production-exit.log` 独立留存。
- 生产依赖审计：**4 项：1 high、3 moderate、0 critical**。生产容器实际依赖树也已核对并保存 `audit-installed-tree.json`：`react-router@8.4.0`（high）、`fast-uri@3.1.8/4.2.2`、`glob@13.0.6`、`minimatch@10.2.6`（后三者 moderate）。这是包级审计结果，不是已经证明或排除了本应用的具体可利用性。
- React Router 高危公告涉及 SSR route-manifest 路径展开 DoS（`GHSA-2rq8-3rm6-2w8f`）和 vendored turbo-stream prototype pollution（`GHSA-qhgm-jj2j-75wj`）；本项目是静态 SPA，但未以此为由标记漏洞已解决。audit 提示 react-router 可升至 8.5.3；本部署未改 lockfile、未执行 audit fix，依赖升级需另行授权及回归。

### 尚待主会话/用户验收

- 已在 HTTPS 首次 200 后立即向主会话提供 URL 与凭据文件路径；浏览器完整链路、桌面交互及 iPhone/Android 真机响应式/错误恢复由主会话继续验收，本记录不替代验收结论。
- 已知静态资源统一一年 immutable 的既存缓存风险交主会话核实，本次不扩展业务修改。
- 此地址使用第三方 sslip.io 泛解析域名作为试用入口；长期稳定域名/备案/地区网络可达性不由本次成功签证保证。依赖安全告警也仍未修复。
- 状态保持 in_progress；公网试用部署完成不等于 M4 全部验收完成，不归档。

## 回退点

- 生产 schema 更新前生成可验证备份；回退旧镜像保留数据卷，不通过删除数据回退。
- 本次为全新正式 data/backups 卷首次上线，无旧生产镜像/用户数据需要迁移前备份；启动已即时生成首份备份并完成恢复演练。后续回退/升级不得 `down -v`、删卷或重放历史重建库存；先备份、只替换应用镜像并保留这些卷。


## IP HTTPS 最小切换计划（2026-12-01 UTC，先文档后实践）

1. 读取远端规范，备份旧 Caddyfile（不备份/输出 env），记录 app 容器 ID 与只读业务表 fingerprint；及时停止旧 Caddy，终止旧域名服务和自动续期。
2. 核实官方 IP/shortlived 文档；本地 Caddyfile 显式设置 LE production issuer/profile，安全只修改 production.env 的 DOMAIN=106.12.130.25；核对 adapt JSON、validate 与 Compose config --quiet。
3. 只启动/重建 Caddy：`up -d --no-deps --no-build --pull never caddy`；保留 app、全部数据/备份/ACME 卷。单次生产签发，失败不循环强制申请。配置备份/hash 与无凭据日志保存在 shared/artifacts、shared/logs，不修改 release 业务源码。
4. 验证可信链/IP SAN/有效期及续期配置或 ARI，公网主页200、health migration6、HTTP IP跳转、未登录库存401、旧 Host/SNI 不提供应用；复核 app ID 与业务表 fingerprint 不变、git diff --check。主会话独立验证及浏览器验收。
5. 回退点：任何签发/可达性阻塞保持旧域名停用，必要停止 Caddy，保留 app 和数据，不恢复旧域名、不降级HTTP/自签、不改端口/隧道规避。既存 audit 与静态缓存风险仅保留记录，本轮不扩展修复。不新建任务、不commit、不archive。

此前“公网部署执行结果”是切换前历史证据，旧 URL 与证书不再作为当前交付入口。

- IP 签发后的定向门禁发现无 SNI 握手失败（curl35 / tlsv1 alert internal error），而显式 IP SNI 验证通过。按 https://caddyserver.com/docs/caddyfile/options#default-sni 增加 `default_sni`，validate/adapt 后只 reload；复验无 SNI、IP SNI、旧域名 SNI/Host，不强制重签证书。

- 旧入口拒绝补充：实测旧 SNI 已拒绝，但 Caddy 隐式 HTTP catch-all 仍将旧 Host 跳到旧域名 HTTPS，未知 HTTPS Host 返回空200（不是应用）。为明确停用，关闭隐式 redirect，显式只给 IP Host 做308，其余 HTTP/HTTPS Host 返回404；不添加旧域名站点或证书策略。


## IP HTTPS 切换结果（2026-12-01 UTC，当前入口）

- **当前 URL：https://106.12.130.25/**。旧 sslip.io URL 已停用，前述域名部署记录仅为历史，不应再提供给用户。未观察到本次公网 IP 被厂商拦截；不代表长期可达性或厂商合规审批结论。
- 先备份旧 Caddyfile 并于 `08:35:20 UTC` 停止旧 Caddy；随后仅重建 Caddy、两次 reload 修正无 SNI 默认选择及未知 Host 拒绝。app 未重建/重启，未改业务/认证/DB，无端口/隧道规避。production.env 仅将 DOMAIN 改为 IP，权限仍0600；账号密码保持原值，未输出 env/cookie/私钥。
- Caddy v2.11.9：Compose `config --quiet`、`caddy adapt`、`caddy validate` 均 exit0。最终 adapt 唯一自动管理 subject 为 `106.12.130.25`，issuer 为 LE production、profile=`shortlived`，无 sslip.io；默认 SNI 为IP。关闭隐式 HTTP catch-all redirect，IP Host 显式308同路径，其余 Host404。旧证书/ACME 状态留在原持久卷用于审计，不再有旧域名自动管理策略。
- 首次/单次 IP 生产签发成功：Let's Encrypt YE1，SAN `IP Address:106.12.130.25`，subject为空（正常 IP 证书）；有效期 `2026-12-01 07:38:05 UTC` 至 `2026-12-07 23:38:04 UTC`（159h59m59s，160小时 profile）。SHA256 fingerprint `41:8D:1C:67:D7:3E:87:5E:43:12:21:C5:06:4A:93:6E:67:F8:48:26:C4:0F:88:65:4A:FA:CB:9C:2C:16:CE:5E`。未自签、未使用 `-k`、未反复强制签发。
- 无 SNI 与显式IP SNI：OpenSSL `-verify_ip 106.12.130.25 -verify_return_error -brief` 均 Verification OK；本地直连 curl `--noproxy '*'` 首页200、`ssl_verify_result=0`，health200/migration6、未登录库存401。HTTP IP `/api/health` 308到相同路径HTTPS。
- 两个旧 Host（`wfd-106-12-130-25.sslip.io`、`106-12-130-25.sslip.io`）loopback HTTP、无SNI IP HTTPS＋旧Host均404；IP SNI＋旧Host也404；旧 SNI 握手均拒绝，不提供应用、不到IP重定向、不再自动申请续期旧域名。
- 自动续期证据：运行日志已启动 background certificate maintenance、成功加载自动TLS管理IP；LE ARI窗口 `2026-12-04 14:31:54–17:42:44 UTC`，证书下载前最后记录 selected_time `17:18:24 UTC`。Caddy data/config 卷及持续运行保持不变；ARI会后续重新查询，选定时间可能调整。此为续期机制/排期证据，尚未等到首次实际续签，不声称已续签成功。
- app ID 前后相同：`02df0c6ae9a2817069e3a7117d50742b0bca37aa4fe08c00ce0e5eb8cfe7700e`，running/healthy、restartCount0。Caddy ID `2cd67cb9aee15046a94a0c466134b6e20198adb04c96ec50e463f99e05071e69` running、restartCount0。只读业务表 fingerprint 前后相等：`bae67856371f0f7d872ba2256fbc88331f52db8512e22b0e004a2b4836f260bb`；migration6、recipes372、ingredients1、inventory_items1、consumption_events0、consumption_event_items0。sessions不纳入业务 fingerprint（主会话登录/退出会正常改变它），未删除/重放任何库存历史。
- 生产业务状态只读核验通过；真实商品名称、数量及其他业务明细不写入公开仓库。
- 审计：`/opt/whats-for-dinner/shared/artifacts/Caddyfile.before-ip-20261201T083520Z`、`Caddyfile.ip`；`shared/logs/ip-{adapt.json,adapt.stderr,validate.log,start.log,reload.log,acme.log,certificate.log,tls-chain.log,smoke.log,config-hashes.log,data-before.json,data-after.json,app-after.log}` 及 `20261201T083520Z-ip-*`。远端仅修改 release 的 Caddyfile，原归档/hash不改写，新配置hash单独记录。未修改远端业务源码。
- 本地修改边界：M4 prd/design/implement、Caddyfile、.env.example；其他25项WIP与.idea保留。`git diff --check` exit0（已有CRLF转换警告不影响退出码）；未重跑已有289项业务测试，因只改入口配置且未重建app。已知 npm audit（生产1high/3moderate）和静态缓存风险未修复，继续留存。未commit、未archive，仍待真机等完整验收。
