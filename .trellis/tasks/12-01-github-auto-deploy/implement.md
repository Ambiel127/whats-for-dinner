# GitHub 自动部署执行计划

## 当前阶段与启动门禁

- 状态：`in_progress`；最终摘要后用户明确回复“实施”，已启动任务，批准 Git 拉取、VPS 构建、最近 3 版本、先停删旧 app 再启动新 app。启动审批已满足，无须重复等待或运行 `task.py start`。
- 本地实现、静态审查与凭据初始化已完成。首次真实 Actions 曾因 mount framing 校验失败；后续 TUNA 构建 run 完成容器替换但因 mount 次序误报未入账。经修复、恢复与协调后，真实 Actions `47044586189` 已成功并完成本次发布验收，见 `research/run-47044586189-success.md`。历史阶段证据见 `research/first-run-mount-failure.md`、`research/implementation-verification.md` 与 `research/remote-initialization.md`。
- 用户 `m05512` 已批准原两组 commit/push（主会话交接）；已推送 `093c9c343321c8d1cceb3f37f188b87e135f7f72` 与 `eb2ad3747471af1bf34871fdfe334e319dc5b84a`。稳定入口已安装，root:root 0700、旧 SHA256 `e398200f9edf439a92ad2732903e20a551481f5f04bcc06611d2d29d565b6b6c`。
- 首 run https://github.com/Ambiel127/whats-for-dinner/actions/runs/46785379841 ，head `eb2ad3747471af1bf34871fdfe334e319dc5b84a`：npm ci/typecheck/lint/**默认时限 23 文件 289 测试**/build/隔离测试全部通过；受限 SSH 部署在 fetch 的 mount 校验失败，未进入 build/backup/stop/rm/up，独立 HTTPS step skipped。既存 18 vulnerabilities（1 low/14 moderate/2 high/1 critical）不在本任务升级范围。
- 真实 Docker mount 双 LF 已只读实证；首轮修复先捕获输出再排序，保留严格四卷校验。真实 run `46827901276`（提交 `76a9d23f7236560e455f582fa9b3a22249548e83`）曾成功构建、备份并替换 app，但因 Docker `.Mounts` 顺序误报而未发布账本。随后原 app 被恢复；100 秒观察健康，可信 HTTPS `/`、`/api/health` 为 200，匿名 `/api/inventory` 为 401，SQLite 与备份完整性为 `ok`、schema 版本 1–6；Exit 137 的 SIGKILL 原因未知。修复完整挂载行确定性比较，并仅在健康、OCI revision/image ID 匹配、资源预检及 HTTPS 验证通过后，把未记账 app 纳入内存候选账本，直到新 app 所有门禁通过才持久化；VPS 临时隔离套件 **71/71**。三组修正提交 `95eac03`、`c448122`、`362357d` 已推送；稳定入口 SHA256=`021adb349338f6047a87aad40646ab6629012864027857d6c374e25bd9fb8d39`。真实 Actions `47044586189` 对 SHA `362357dda14ffcb2987a5e1f2250d0332efa343e` 全部成功：安全协调接纳 `76a9d23...`，build/backup 后 stop/rm/up、health、账本与定向保留均成功。最终 app healthy、HTTPS 状态正确，Caddy 和四卷未变；活动 DB 和发布前一致性备份均完整性 `ok`、schema=6。对备份与活动 DB 的三张业务表逐行排序后比较行数及 SHA256，结果全部一致（inventory_items=1、consumption_events=0、consumption_event_items=0）。完整证据见 `research/run-47044586189-success.md`。
- 若仓库状态、风险或可见性有未决事项，先修订计划并询问，不启用 workflow/修改线上服务。

## 0. 只读前置与取证（规划期间可执行）

- [x] 检查当前任务、git status/log、Compose/Dockerfile、现有备份模块和目录规范。
- [x] 确认 GitHub CLI 认证有效，不输出 token/私钥/生产 env。
- [x] 读取 `/opt/whats-for-dinner/CLAUDE.md`；核实 project `wfd-preview`、current/shared 布局、Caddy 快照实际挂载、镜像 ID、四卷与 Compose/git 能力（见 research）。后续初始化已确认 flock/资源预检，未做真实构建压力测试。
- [x] 规划时核实仓库已存在且公开、无分支、repo Secrets/Deploy keys 为空；VPS 到 GitHub TCP/HTTPS 可用，当时 SSH 缺可信 host key。后续专用 key/host trust 初始化与 SSH 读取验证已完成，现状以 `research/remote-initialization.md` 为准。
- [x] 证据写入 design；PRD 已按最终需求/验收结构收敛。
- [x] JSONL validate 通过（implement/check 各 8 项）；最终计划已展示并获“实施”批准。

验证：只读 gh/ssh 命令退出码；定向输出不含凭据；规划检查不构建/停服务/创建远端配置。

## 1. 约定与基础实施

- [x] 获批后 `task.py start`，确认 `task.py current` 输出新任务；调度 implement agent 的 prompt 首行必须是 `Active task: .trellis/tasks/12-01-github-auto-deploy`。
- [x] 先读取 `trellis-before-dev` 和相应 backend/spec；新 `.github/` 目录遵守 design §3，远端新增目录前先更新 VPS `CLAUDE.md`。
- [x] 只改必要文件：Compose image tag 参数、示例非敏感变量、`scripts/deploy.sh`、`scripts/deploy.test.sh`、workflow、`DEPLOYMENT.md`，必要时 package 脚本/测试声明。
- [x] 不改既有业务逻辑、迁移、依赖版本、`.idea/`、账号或域名，不清理上一任务的无关变更。

回退点：未接管前只新增/验证脚本；原 app/Caddy/卷完全不动。

## 2. 先写可验证的部署脚本与保留测试

- [x] 脚本严格模式、单一 SHA 输入协议、flock、可信仓库 fetch、精确提交导出、过期任务跳过、镜像 revision label。
- [x] 明确固定 existing Compose project、共享 env 和稳定配置路径；禁止凭目录名生成新卷。
- [x] 分阶段：fetch/build → 一致性备份及校验 → stop app → rm app → up app → healthy/HTTPS → 成功登记 → 定向保留 3 个成功版本。
- [x] 首次 bootstrap 保留当前可用镜像；失败不修改成功清单/不清理历史，候选清理必须定向。
- [x] current 和清单原子写入，失败诊断不输出 env/cookie；清理失败单独告警。自动只清理受管 app 镜像，release/snapshot 不自动删除，Caddy 源 snapshot 长期保护。
- [x] 手动回退入口/说明校验保留镜像存在和数据库迁移兼容性，不自动覆盖生产库。

测试使用临时目录和 PATH 假 `git/docker/curl` 命令记录调用，不连生产。要求至少：

1. 非法 SHA/额外参数/错误分支对象在构建前被拒绝。
2. 构建失败、备份失败时没有 stop/rm/up，旧清单不变。
3. 精确记录 `build <SHA>` → `backup` → `stop app` → `rm app` → `up app` → `healthy` → 清理顺序；没有 down/caddy restart/卷删除。
4. 启动失败/健康超时不登记成功，不删除上一镜像；可保留诊断后明确失败。
5. 4 个成功不同版本只保留最近 3；同 SHA 重试不重复计数；current 在保留集合；bootstrap 初次也可回退。
6. 不删除其他仓库/项目镜像、任何源码 release/snapshot 或卷；拒绝污染清单导致的危险删除，确认 Caddy 源 snapshot 不受镜像淘汰影响。
7. 并发/重复/过期请求不使旧 SHA 覆盖新 SHA，锁覆盖破坏性阶段。
8. 镜像与清单已存在但容器不健康时不假报 no-op。

验证（Linux runner 或 VPS 独立测试目录）：

```bash
bash -n scripts/deploy.sh scripts/deploy.test.sh
bash scripts/deploy.test.sh
# 如 CI 安装了 shellcheck，同步检查；不能用缺失工具跳过核心行为测试。
```

已完成范围：本节脚本/说明与隔离测试，不代表生产替换成功。初版 WSL 隔离套件 31/31 未模拟真实 CLI 双 LF，首 Actions 暴露此缺口。修正 fake 后未修脚本先 red（同一 mount 报错）；修复后 Bash 语法通过，WSL Ubuntu / Python 3.10.12 / 真实 flock / `WFD_TEST_NODE=node.exe` 最终 **45/45、exit 0**，含真实 app 61/Caddy 71 字节 shape 的全流程、两服务缺/多/重复/错卷/错目标/inspect 失败/嵌入空行的 build 前拒绝，以及原 baseline 恢复与保留并发回归。Docker/Git/curl 为假命令，未真实恢复服务或数据库。

回退点：此阶段只跑假命令；未触碰生产服务。

## 3. Actions 与质量门禁

首 Actions 已实际运行；下列区分实现检查、真实门禁和未完成的发布验收，不能把门禁通过当成部署成功。

- [x] main push workflow：checkout 精确 SHA、Node 22、npm ci、typecheck/lint/test/build、部署脚本测试、示例 Compose config。
- [x] 最小 `contents: read`，审查并固定第三方 Actions 提交；部署 concurrency 不取消正在执行的替换，远端锁防御手动并发。
- [x] 门禁通过才安装临时专用 SSH key/known_hosts 并调用固定远程入口；不依赖可变第三方 SSH action。
- [x] PyYAML 字段检查及人工静态审查通过：远端参数只传 `${{ github.sha }}`；凭据临时文件权限正确、trap 清理，无 `set -x`。此结果不等于 actionlint/真实 Actions expression 运行验证。
- [x] 首 Actions 中 `npm ci`、typecheck/lint、默认时限 23 文件/289 测试、live build、隔离脚本和示例 Compose config 全部通过；actionlint、shellcheck 尚未运行。

验证：

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
bash scripts/deploy.test.sh
# 仅使用 .env.example 的虚构数据，不打印合并配置。
docker compose --env-file .env.example config --quiet
git diff --check
```

当前真实门禁以首 Actions 为准：上述检查全部 success，默认测试 23 文件/289 通过；npm ci 报既存 18 项漏洞，未擅自升级。受限 SSH 部署失败、独立 HTTPS step skipped。旧 Windows 首次默认测试 288/289 与临时 15000ms 重跑 289/289 保留为历史，不再作为当前默认门禁阻塞。本轮本地 typecheck/lint、Bash 语法、45/45 Linux 隔离套件与 diff check exit 0；未重跑本轮业务测试/ci/build，未运行真实 Docker build。新旧证据分别见 `research/first-run-mount-failure.md` 与 `research/implementation-verification.md`。

Windows 本地不适合的 Linux/Docker 检查移到 Linux runner/VPS 隔离目录，明确记录运行环境；不能报告未运行项已通过。

## 4. 安全接管与仓库准备

- [x] 审查本地已部署 WIP 并脱敏，候选提交排除 `.idea/`、真实 `.env`、密钥、数据库及构建缓存；独立审查见 `research/pre-push-review.md`，最终暂存清单仍须提交前复核。
- [x] 原两组提交已按主会话展示并获用户 `m05512` 批准后 commit/push；完整 SHA 见本文件顶部。不得 `git add .` 纳入无关文件；本次修正须另展示并确认，不沿用旧批准。
- [x] 为本地设置用户指定 origin；已有远程历史只允许正常 fast-forward/协调合并，不 force。
- [x] 两把专用 key 分离：GitHub Actions → VPS 的受限部署 key；VPS → 此 GitHub 仓库的只读 Deploy Key；现有个人 key 不上传 Actions。
- [x] 新 key 最小文件权限，authorized_keys 仅追加受限行；known_hosts 使用可信来源核实的主机 key，保留既有 SSH/fail2ban。
- [x] 设置仓库 `DEPLOY_SSH_KEY` Secret 与四个 Variables，未输出私钥/生产 env；受限 wrapper 拒绝任意命令验证通过。首 Actions 已实际进入 deploy fetch，验证 runner 公网受限 SSH 与 VPS 仓库 fetch 路径。
- [x] 初始化时建立空 `repo.git` 与受限 wrapper，基线记录见 `research/remote-initialization.md`；首 run 已 fetch，不能再描述为当前无 refs。保留原快照/snapshot 镜像、project/四卷。
- [x] 稳定 `/opt/whats-for-dinner/shared/deploy.sh` 已在锁内原子安装修正版，权限 `root:root 0700`；安装 hash 与本地 `scripts/deploy.sh` 一致：`021adb349338f6047a87aad40646ab6629012864027857d6c374e25bd9fb8d39`。
- [x] 真实发布前备份与副本完整性校验成功；部署前运行镜像的备份模块生成一致性 SQLite 备份，发布后只读校验备份与活动 DB 完整性及三张关键业务表行数据一致。未做恢复演练；不能调用镜像中不存在的 scripts/restore.mjs。
- [x] 保留现有 Caddy 与其绑定的 `20261201T063244Z-snapshot/Caddyfile`；本任务不 reload/recreate 代理、不迁移挂载。生产 env 使用 `shared/env/production.env`，不得误建 shared/.env。

回退点：移除新增密钥行/禁用 workflow 可撤销自动化；不得覆盖原 authorized_keys、`.env`、卷或历史快照。若初始化检验不通过，保持原应用在线，不 push 启用 workflow。

## 5. 推送并验证真实流水线

- [x] 原两组已 push main，首 run URL/SHA/真实门禁和 fetch 阶段失败已记录于 `research/first-run-mount-failure.md`；未手动部署冒充成功。
- [x] 修正版已提交推送；精确 SHA 真实 run `47044586189` 成功，Actions URL 和运行证据见 `research/run-47044586189-success.md`。
- [x] 线上 app 镜像 tag、OCI revision 和目标 SHA `362357dda14ffcb2987a5e1f2250d0332efa343e` 一致；真实日志顺序为 build/backup → stop/rm/up → healthy → 发布账本/定向清理。
- [x] Caddy 容器 ID `2cd67cb9...` 及原挂载不变；原 app 数据卷、备份卷及 Caddy 两卷名称/目标不变；Caddy snapshot 保留。
- [x] 可信 HTTPS `/`、`/api/health` 为 200，匿名库存为 401；活动 DB 与发布前一致性备份 integrity_check 为 `ok`、schema=6。`inventory_items`、`consumption_events`、`consumption_event_items` 全行规范化哈希与行数一致（1/0/0），确认库存与事件历史没有因替换重置。
- [x] 最近 3 个成功应用镜像版本与当前镜像均在账本前三行；baseline snapshot tag 已在第四行淘汰清理，Caddy source snapshot 保留。四转三、失败保护、并发/过期请求由隔离测试覆盖，不为验收在生产造部署。
- [x] 同 schema 镜像恢复流程已用隔离假命令测试：baseline 双 `-f` override、固定 image ID、`SCHEMA_COMPATIBLE=yes`、共享锁，以及首次失败后恢复 baseline 再同 SHA 成功。未真实恢复服务或数据库，不替代本节线上验收。
- [x] 首次失败已报告并只读定位 Docker CLI 末尾双 LF → sort 首空行；保留严格四卷校验，补齐 Linux 45/45 与 spec。app/Caddy ID/镜像/current 与基线不变，无成功账本，无候选 release，未停服务。没有删除卷、降级库或写远端配置。
- [x] 修复后的真实 run 已成功；不将此前失败/未入账的 `46827901276` 误记为成功发布。完整 run URL、目标 SHA 和线上证据见 `research/run-47044586189-success.md`。

## 6. 独立复核与收尾

- [x] 首 run 前曾完成独立 trellis-check 本地审查与定向复核（31/31、当时未发现未解决 P0/P1）；真实首 run 证明该静态结论漏掉 Docker 输出 framing，不能覆盖真实失败，见 `research/implementation-verification.md`。
- [x] 独立 trellis-check 已复核修正与恢复；真实发布 run 后再次核验目标 SHA、app 健康、Caddy/四卷、可信 HTTPS/401、数据库/备份完整性及账本保留集合。此前发现的运行 SHA 与账本漂移已由新 run 按受控流程协调；更早 Exit 137 的直接原因仍未知，记录于恢复研究文档。
- [x] 发布安全 spec 已补充并审查（backend quality 的 SHA-pinned single-instance deployment 契约），未复制整份运维文档。
- [x] 已记录历史 Windows 默认超时/重跑条件、初始化与旧 M4 WIP 独立审查/脱敏证据；现补齐首 Actions 默认门禁成功及 fetch 失败、本次只读实证/45 项回归与未运行边界，见 `research/first-run-mount-failure.md`、`research/implementation-verification.md`、`research/pre-push-review.md`。
- [x] 用户确认后按三组提交并推送；修正版稳定入口安装与 SHA 核对完成。新的 Actions run 实际采用触发 SHA，并先协调未入账健康版本 `76a9d23...`，不是把旧失败 run 冒充成功。
- [ ] 更新任务 journal；提交最终部署记录后，按 Trellis 收尾流程归档任务。生产发布已完成；未做数据库恢复演练，该项边界已在运维说明和验收证据中保留。

## 成功标准映射

| PRD | 证据 |
|---|---|
| A1 | 指定 GitHub 仓库提交记录、真实 Actions URL、成功 job |
| A2 | 目标 SHA/tag/OCI revision；串行/过期发布自动测试 |
| A3 | 保留/失败/重复/定向清理自动测试；真实成功清单 |
| A4 | 脚本调用序列测试、真实部署日志、Caddy/卷前后对照 |
| A5 | 可信公网 HTTPS/401、数据库/备份校验、表计数与版本 |
| A6 | SSH 受限入口和 key 职责检查、Secrets 仅名称、运维文档、回退验证边界 |
