# GitHub 自动部署执行计划

## 当前阶段与启动门禁

- 状态：`in_progress`；最终摘要后用户明确回复“实施”，已启动任务，批准 Git 拉取、VPS 构建、最近 3 版本、先停删旧 app 再启动新 app。启动审批已满足，无须重复等待或运行 `task.py start`。
- 已完成本地实现、隔离测试、静态审查与专用凭据初始化；本文件、`prd.md`、`design.md` 和 JSONL 不代表已部署。验证详情见 `research/implementation-verification.md`，初始化见 `research/remote-initialization.md`。
- 稳定入口 `/opt/whats-for-dinner/shared/deploy.sh` 尚未安装；未 commit/push、未运行 Actions、真实 Docker build 或服务替换。提交仍须展示文件分组及 Conventional Commit 信息并取得确认。
- 默认测试首次为 288/289（既有 M4 测试 5000ms 超时）；仅以 `--testTimeout=15000` 重跑时 289/289。未改配置，workflow 仍用默认时限，不能将默认门禁记为完全通过。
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

已完成范围：本节脚本/说明与隔离测试，不代表生产执行。Bash 语法检查通过；WSL Ubuntu / Python 3.10.12 / 真实 flock / `WFD_TEST_NODE=node.exe` 隔离套件最终 31/31、exit 0，含首次失败→拒绝重试→按文档恢复 baseline→同 SHA 成功回归。Docker/Git/curl 为假命令，未真实恢复服务或数据库。

回退点：此阶段只跑假命令；未触碰生产服务。

## 3. Actions 与质量门禁

下列 workflow 勾选表示实现/静态审查已完成，不表示 Actions 已运行。

- [x] main push workflow：checkout 精确 SHA、Node 22、npm ci、typecheck/lint/test/build、部署脚本测试、示例 Compose config。
- [x] 最小 `contents: read`，审查并固定第三方 Actions 提交；部署 concurrency 不取消正在执行的替换，远端锁防御手动并发。
- [x] 门禁通过才安装临时专用 SSH key/known_hosts 并调用固定远程入口；不依赖可变第三方 SSH action。
- [x] PyYAML 字段检查及人工静态审查通过：远端参数只传 `${{ github.sha }}`；凭据临时文件权限正确、trap 清理，无 `set -x`。此结果不等于 actionlint/真实 Actions expression 运行验证。
- [ ] 完成 `npm ci` 与默认时限测试门禁的真实验证；actionlint、shellcheck 尚未运行（不能据字段检查声称已通过）。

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

已有验证：Windows Node 22.22.1 上 typecheck/lint、live build（372 菜谱）exit 0；默认测试首次 288/289，临时提高时限至 15000ms 后 23 文件 289/289、exit 0（114.63s），未修改配置或 workflow 默认时限。隔离部署套件 31/31、示例 Compose config quiet、PyYAML 字段检查与 diff check 均 exit 0。`npm ci`、真实 Docker build、Actions 未运行，不能视为全套门禁已通过。详情及环境边界见 `research/implementation-verification.md`。

Windows 本地不适合的 Linux/Docker 检查移到 Linux runner/VPS 隔离目录，明确记录运行环境；不能报告未运行项已通过。

## 4. 安全接管与仓库准备

- [x] 审查本地已部署 WIP 并脱敏，候选提交排除 `.idea/`、真实 `.env`、密钥、数据库及构建缓存；独立审查见 `research/pre-push-review.md`，最终暂存清单仍须提交前复核。
- [ ] 读取 commit skill，按规范展示分组改动和 Conventional Commit message，用户确认后才 commit；不得 `git add .` 随意纳入未跟踪文件。
- [x] 为本地设置用户指定 origin；已有远程历史只允许正常 fast-forward/协调合并，不 force。
- [x] 两把专用 key 分离：GitHub Actions → VPS 的受限部署 key；VPS → 此 GitHub 仓库的只读 Deploy Key；现有个人 key 不上传 Actions。
- [x] 新 key 最小文件权限，authorized_keys 仅追加受限行；known_hosts 使用可信来源核实的主机 key，保留既有 SSH/fail2ban。
- [x] 设置仓库 `DEPLOY_SSH_KEY` Secret 与四个 Variables，未输出私钥/生产 env；受限 `shared/deploy-entry.sh` 只接受 SHA，非法输入与 loopback sshd 拒绝任意命令验证通过。尚不证明 runner 公网连通性。
- [x] 建空 `repo.git`（无 refs、未 fetch）与受限 wrapper，保留原快照/已有 snapshot 镜像标签；已记录原 project/四卷、安全字段、只读关键表计数/迁移版本与完整性，详见 `research/remote-initialization.md`。
- [ ] 安装受审稳定脚本 `shared/deploy.sh`（尚未安装），完成真实发布前备份与副本校验。脚本已实现复用旧镜像编译后备份模块及同秒冲突有限重试，但尚未在生产执行；不能调用镜像中不存在的 scripts/restore.mjs。
- [x] 保留现有 Caddy 与其绑定的 `20261201T063244Z-snapshot/Caddyfile`；本任务不 reload/recreate 代理、不迁移挂载。生产 env 使用 `shared/env/production.env`，不得误建 shared/.env。

回退点：移除新增密钥行/禁用 workflow 可撤销自动化；不得覆盖原 authorized_keys、`.env`、卷或历史快照。若初始化检验不通过，保持原应用在线，不 push 启用 workflow。

## 5. 推送并验证真实流水线

- [ ] push main，记录 Actions run URL、触发 SHA、门禁结果；等待远端构建与替换，不手工部署冒充 Actions 成功。
- [ ] 定向检查线上 app 镜像 tag/revision 与目标 SHA 一致；停止/删除/启动顺序日志正确。
- [ ] Caddy 容器 ID/证书卷和数据/备份卷名称与接管前一致；公网只用可信 HTTPS，不 `curl -k` 假验收。
- [ ] 首页与 `/api/health` 200，未认证库存 401；无凭据写入前端/日志；数据库完整性/关键表计数及迁移版本合理，不被空卷替换。
- [ ] 记录真实版本数；三版本/失败测试以自动测试覆盖，不为了验收在生产造 4 次停机。
- [x] 同 schema 镜像恢复流程已用隔离假命令测试：baseline 双 `-f` override、固定 image ID、`SCHEMA_COMPATIBLE=yes`、共享锁，以及首次失败后恢复 baseline 再同 SHA 成功。未真实恢复服务或数据库，不替代本节线上验收。
- [ ] 失败按设计处理并报告，修复后重跑同一意图；不删持久卷、不自动降级库。

## 6. 独立复核与收尾

- [x] 已完成独立 trellis-check 本地审查与最终定向复核：P1 已补齐、隔离套件 31/31，未发现未解决 P0/P1；不等于自动部署验收完成，见 `research/implementation-verification.md`。
- [ ] 真实 run 产生后，独立复核 Actions、线上镜像/容器/卷/数据和发布日志证据。
- [x] 发布安全 spec 已补充并审查（backend quality 的 SHA-pinned single-instance deployment 契约），未复制整份运维文档。
- [x] 已记录本地重跑结果及默认测试超时限制、初始化和旧 M4 WIP 独立审查/脱敏证据；未运行项明确列出，见 `research/implementation-verification.md`、`research/pre-push-review.md`。
- [ ] 完成剩余真实门禁/提交批准；提交后若有修正，按 commit skill 再次展示并确认；说明哪次 push 已实际部署。
- [ ] 实际上线后补齐运行 URL/SHA、真实保留数量及验收证据，再按工作流记录 journal、归档任务；用户未授权时不自行提交额外无关文件。

## 成功标准映射

| PRD | 证据 |
|---|---|
| A1 | 指定 GitHub 仓库提交记录、真实 Actions URL、成功 job |
| A2 | 目标 SHA/tag/OCI revision；串行/过期发布自动测试 |
| A3 | 保留/失败/重复/定向清理自动测试；真实成功清单 |
| A4 | 脚本调用序列测试、真实部署日志、Caddy/卷前后对照 |
| A5 | 可信公网 HTTPS/401、数据库/备份校验、表计数与版本 |
| A6 | SSH 受限入口和 key 职责检查、Secrets 仅名称、运维文档、回退验证边界 |
