# GitHub 自动部署设计

## 1. 目标、边界与证据

本任务只建立现有单机部署的持续交付路径，不重做业务或公网入口。需求和验收编号见 `prd.md`。

本地已核实：

- `docker-compose.yml` 当前使用 `whats-for-dinner:latest`；app 和 Caddy 同属一个 Compose project，数据/备份/证书均为具名卷。
- Caddy 通过相对路径 `./Caddyfile` 绑定配置，不能假定切换 `current` 软链会让运行中的 Caddy 自动重新绑定新文件。
- `Dockerfile` 默认构建 live 前端，已有依赖层缓存；运行时镜像没有 `scripts/restore.mjs`，不能凭空在 app 容器调用该文件。
- `src/server/modules/backup/service.ts` 已有 `runBackup`（`VACUUM INTO` + 备份副本完整性检查 + 保留 3 份），优先复用已编译模块，不实现在线数据库文件复制。
- 本地 main 尚无 git remote；HEAD 为 `55a48ae`，还有上一任务已经实机部署的未提交改动。GitHub CLI 已认证且具备 repo/workflow 权限，实际仓库状态待只读前置核实。
- 只读证据已齐：仓库 `Ambiel127/whats-for-dinner` 已存在且公开，目前无分支、repo Secrets 或 Deploy keys；不创建仓库、不改可见性、不强推。VPS 可连 GitHub 22/443，HTTPS Git 可用；SSH 因缺少可信 github.com ED25519 host key 在认证前失败，仓库 SSH 认证仍待实施验证。
- 生产 project 固定 `wfd-preview`；app 为 `wfd-preview-app-1`，Caddy 为 `wfd-preview-caddy-1`；网络 `wfd-preview_wfd`。四卷为 `wfd-preview_wfd-data`、`wfd-preview_wfd-backups`、`wfd-preview_wfd-caddy-data`、`wfd-preview_wfd-caddy-config`。生产凭据实际路径 `/opt/whats-for-dinner/shared/env/production.env`，0600，不读取/打印内容。
- current 指向 `/opt/whats-for-dinner/releases/20261201T063244Z-snapshot`；其 Caddyfile 是运行代理的实际文件挂载来源，shared/Caddyfile 不存在。现有 snapshot 标签可直接作为首个回退点，无须创建伪 Git 版本。
- 完整证据见 `research/verified-vps-environment.md`、`research/verified-github-access.md`；本次未修改远端服务、密钥或配置。

## 2. 最小架构

```text
main push
  → GitHub Actions（checkout 精确 SHA；Node 22；npm ci；typecheck/lint/test/build；部署脚本测试）
  → 专用 SSH 部署密钥 + 固定主机指纹
  → VPS 固定部署入口（只接收完整提交 SHA，串行锁）
  → Git 增量 fetch + 校验提交属于 main + 检出精确 SHA
  → 本地构建 whats-for-dinner:git-<完整SHA>
  → 生成并验证 SQLite 备份
  → stop app → rm app → up 新 app（Caddy 不动）
  → 容器健康 + 公网 HTTPS 检查
  → 发布成功记录 + current 指针 + 定向保留最近 3 成功版本
```

不使用 GHCR，不从 Actions 传输源码包，不新增业务 API 或数据库迁移。新源码目录从 VPS 本地 Git 对象生成；Git 下载为增量，Docker 依赖层可复用。

## 3. 文件与目录约定（先约定、后实现）

### 仓库

| 路径 | 用途与约束 |
|---|---|
| `.github/workflows/deploy.yml` | 只放此项目 main 检查/部署 workflow，不含密钥、生产 `.env` 或生成产物 |
| `scripts/deploy.sh` | VPS 发布的单一控制入口：校验、锁、fetch、build、backup、替换、健康、保留；不负责改业务数据 |
| `scripts/deploy.test.sh` | Linux 假命令/临时目录测试，不连接生产，不依赖真实凭据 |
| `DEPLOYMENT.md` | 根目录唯一自动部署运维说明：初始化、变量、查看版本、手动重试、回退、清理边界 |
| `docker-compose.yml` / `.env.example` | 增加可配置镜像标签；生产凭据仍仅来自现有 shared `.env` |
| `package.json`（如需） | 为 Linux 发布测试增加明确脚本，不改既有业务测试语义 |

新 `.github/` 目录仅保存 Actions 声明，名称 kebab-case，无临时文件；脚本沿用 `scripts/`，不引入新顶层应用模块或部署框架。运行日志和 SSH 密钥不提交。

### VPS

沿用 `/opt/whats-for-dinner/` 的既有布局与 `CLAUDE.md`；增加持久 Git 对象目录和小型发布状态，不覆盖现有 shared 配置。具体名称按前置核实对齐：

```text
/opt/whats-for-dinner/
  CLAUDE.md                 # 先更新目录/清理规则，再增加产物
  repo.git/                 # 仅此仓库的 Git 对象，fetch 后本地导出目标提交
  releases/git-<sha>/        # 精确提交导出的构建输入，不存生产 .env
  current -> releases/...   # 成功发布后更新；已有快照首次纳入回退点
  shared/
    .env                    # 保留现有文件与权限，不打印
    deploy.sh               # 从审查后的仓库脚本安装的稳定入口
    deploy.lock             # flock 锁；不随 release 清理
    releases.json 或文本清单 # 仅成功版本：SHA、镜像、时间、发布目录；原子替换
    ...                     # 保留现有 Caddyfile/日志/快照，名称以远端约定为准
```

自动清理仅限明确登记的 `whats-for-dinner` 旧成功镜像标签；源码 release/snapshot 保留审计记录，不自动删除，沿用远端规则的人工批准清理。尤其永久保护当前 Caddy 挂载依赖的 `20261201T063244Z-snapshot`，不能按 app 三版本规则删除它。禁止 `docker system prune`、全局 `image prune`、`compose down -v` 或删除任意外部路径。

上方 shared/.env 是概念示意；实施必须使用已核实的 `shared/env/production.env`。新增 repo.git、受管 Git release、稳定入口和状态文件前，先更新远端 CLAUDE.md；不改已有 snapshot。

## 4. 输入、版本与状态契约

### 4.1 提交

- SSH 输入仅允许一个完整的 40 位十六进制 Git SHA；拒绝分支名、shell 元字符和额外参数。Actions 传 `${{ github.sha }}`，不得把用户可控标题/消息拼入远程命令。
- fetch 仅用户指定仓库 main，校验目标对象存在且属于 main 历史，再用目标 SHA 构建；不是 `git pull && build latest`。
- Actions 的部署并发组不取消正在替换服务的运行；VPS `flock` 是最终串行边界，覆盖手动和 Actions 调用。
- 进入锁后以及替换前检查远端 main：目标若已被新提交取代则明确记录 skipped，不把线上降回排队旧提交。Actions concurrency 不承诺逐个部署所有中间版本。

### 4.2 镜像

- 唯一身份：`whats-for-dinner:git-<完整SHA>`；日志可同时展示短 SHA。镜像 OCI revision label 记录完整 SHA，不能仅根据 tag 声称构建正确。
- 每次同 SHA 重试可复用已验证本地镜像；不同时记录为多个版本。构建网络基础镜像可能变化，不承诺跨时间字节级可重复构建。
- Compose 用 `${APP_IMAGE_TAG:-latest}` 替代硬编码 tag，保留现有手动本地构建兼容性；部署显式设置完整 tag 并以 `--no-build --pull never` 启动，禁止隐式重新构建/拉取同名镜像。
- 首次接管，复用已有 `whats-for-dinner:20261201T063244Z-snapshot` 标签并登记，核对当前 app 镜像 ID 为 `sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97`；不伪造 Git SHA。新成功版本加入后，该回退镜像按最近 3 版本规则自然淘汰，源码 snapshot 仍保留。

### 4.3 成功状态

- 清单只包含成功部署的不同镜像版本，按最近成功时间排列；当前版本必在保留集合。
- 成功后原子更新 current/成功清单，再定向清理超出的旧版本。清理失败告警，不将已健康的发布误报为应用不可用，下次重试清理。
- 不把失败构建/启动登记为成功，不提前清理历史。失败候选容器与镜像可定向移除，但不能删除原有成功标签。
- 重试同一 SHA 不盲目跳过：若该镜像已经健康运行且与成功记录一致则可明确 no-op；否则按发布流程恢复，不凭清单认定服务健康。

## 5. 兼容既有生产部署

### 5.1 Project、网络和卷

首次接管以实际 app/Caddy container labels 核实 Compose project，用显式 `-p <现有project>` 固定，不从新 release 目录名推导。所有 Compose 操作显式使用 shared `.env` 和受控 project directory。

新旧 app 继续用原数据/备份卷与原网络，Caddy 证书卷不变。初始化前记录定向安全字段：容器 ID、镜像 ID、project、四个卷名、挂载路径；禁止完整 inspect/config 输出凭据。

### 5.2 Caddy

不 `down` 整个项目，也不执行不带 service 限定的 `up`。替换只针对 app：Caddy 的容器 ID、挂载和运行状态保持不变，短暂停机表现为暂时 502。已核实配置实际绑定旧 snapshot，该快照属于受保护配置来源。本任务不迁移 shared 挂载、不 reload/recreate Caddy；保留该 snapshot 即可兼容。current 切换只代表 app 成功发布，不代表代理已改读新配置。

### 5.3 停机窗口与备份

先 fetch/build，构建失败不会停旧 app。构建成功后，调用旧运行镜像中已编译的备份模块执行一致性备份，确认备份副本完整性与原数据存在，再执行：

```text
compose stop app
compose rm -f app
compose up -d --no-deps --no-build --pull never app
```

旧容器删除；旧镜像保留至最近 3 版本清理。Compose 已核实支持 `--wait --wait-timeout`，启动等待覆盖健康检查预算。已有备份 `app-20261201T081440Z.db` 只读完整性检查为 ok，但未做本轮恢复演练；这不替代每次发布前强制备份。备份入口需对同秒文件名冲突做有限重试，不能忽略失败。旧 app 收到 SIGTERM 有原有 30s 优雅退出时间；不直接 kill。若无法定位可验证备份方式或旧服务状态异常，停止发布而不是跳过备份。备份与停服务之间仍可能有用户写入，回退数据库会丢失备份后的写入，说明书必须明确。

## 6. 健康、失败与回退

- 新 app 限时等待 Docker healthy（例如总计 180s，可按现有健康配置校准），再从 VPS 和独立外部检查可信 HTTPS `/api/health`。
- 首次真实流水线另验证首页、未认证库存 401、数据/事件统计与迁移版本不被重置，不输出业务明细、凭据或 Cookie。
- fetch/build/backup 失败：旧服务不动，原清单不动，返回非零退出码。
- 替换后不健康：返回失败，保留前一成功镜像/清单和诊断；不标记成功、不清理历史、不自动恢复数据库。
- 不默认承诺自动回退旧 app：新 app 启动可能已执行数据库迁移，盲目运行旧代码不安全。运维回退先核对迁移兼容性，兼容时同样先停删当前 app，再以保留镜像启动；不兼容时先在停机状态按已验证备份恢复方案处理。
- 本任务不引入迁移，首次自动发布可验证同 schema 镜像的回退命令/模拟测试；不为演示破坏性回退覆盖生产库。

## 7. 权限、SSH 与 Actions

- GitHub Actions：`contents: read`，在 Ubuntu runner 使用 Node 22；不向 fork/PR 部署，只允许 main push（可加受限手动重跑）。第三方 Actions 固定审查过的完整提交 SHA，不用可变主版本标签冒充固定依赖。
- Actions → VPS：专用 Ed25519 部署 key；公钥在 authorized_keys 限定固定入口、禁止 PTY、agent/X11/端口转发。入口只接受上述 SHA 协议；不得把个人 root SSH 私钥上传 GitHub。
- VPS → GitHub：独立、单仓库只读 Deploy Key；部署脚本显式选择该 identity，并使用经可信来源核对的 GitHub 主机 key。不能靠 `StrictHostKeyChecking=no` 通过。
- GitHub secrets 仅保存部署 private key；主机/端口/用户名/known_hosts 可按仓库 secret/variable 存放，但不在日志回显任何私钥或生产 env。现有 `gh` 授权仅用于设置仓库配置，不复制本机 token 到 VPS。
- 不开新公网服务、不改防火墙/fail2ban、不覆盖已有 authorized_keys 或 ssh 配置；新增行可独立撤销。部署权限可以执行 main 中的 Docker 构建，因此 main 仓库写权限实际上授予生产代码执行权，不能误称强隔离。
- runner 使用系统 OpenSSH 直接调用，避免引入额外第三方 SSH action。凭据临时文件最小权限且退出时删除，不使用 shell xtrace。

## 8. 关键取舍与待验证项

- 按用户要求单实例替换，接受短停机；不引入蓝绿复杂性。
- 最近 3 个镜像不是 3 份完整磁盘拷贝，Docker 共享层可复用；保留小型源码发布目录以支持精确配置回溯。
- 保留构建缓存以避免每次重装依赖，不做全局清理；若缓存/磁盘不足，构建前报出空间与行动，不先删最后的回退点。
- 既有 GitHub 仓库历史、VPS 出站 GitHub SSH 连通性、专用密钥安装与脚本工具可用性要在只读核实/实施初始化中验证。SSH 22 不通时可用 GitHub SSH 443，但主机名/端口与指纹必须成套验证；不未经授权公开私有仓库。
- 若远程 main 有与本地无共同祖先的历史，停止 push 并回报，不自动 force。若仓库不存在，创建私有仓库作为推荐方案需要用户确认可见性，不能默认为公开。

## 9. 审批与实施状态

最终规划已展示，用户于 2026-12-01 明确回复“实施”，任务已启动为 in_progress。本文是获批设计，不是已完成部署的证据。SSH 可信 host key/认证、runner 连通性、构建资源与真实流水线仍须按 implement.md 逐项取证；不提前声称通过。提交与推送前仍需展示提交分组及信息并取得确认。
