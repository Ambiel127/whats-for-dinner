# GitHub → VPS 自动部署

## 发布契约与边界

`main` push → Actions 精确事件 SHA → Node 22 串行质量门禁 → 受限 SSH → VPS Git 增量 fetch → 精确 SHA 镜像 → **旧 app 一致性备份 → stop app → rm app → up app** → Docker healthy + 可信公网 HTTPS → 成功登记 → 保留最近 3 个成功应用版本。

只部署当前远端 main HEAD。VPS 持有 `flock` 后在构建前、备份后停机前各核对一次 main；过期请求明确 `SKIPPED`，不降级、不标成成功版本。Actions concurrency 不取消正在运行的发布，但不保证队列顺序；VPS 锁也覆盖人工重试。停机前最后一次 fetch 后 main 仍可能推进，这不是跨 GitHub/VPS 的分布式事务；后续请求在同一锁下发布新版。

- base：`/opt/whats-for-dinner`；Compose project 永远是 **`wfd-preview`**。
- 数据/备份卷：`wfd-preview_wfd-data`、`wfd-preview_wfd-backups`。
- Caddy 证书/配置卷：`wfd-preview_wfd-caddy-data`、`wfd-preview_wfd-caddy-config`。
- 网络：`wfd-preview_wfd`；app 不发布公网端口。
- env：`shared/env/production.env`（0600），**不复制进 Git/source/release，不输出内容**。
- Caddy 容器不停止、不重建、不 reload；原 `20261201T063244Z-snapshot/Caddyfile` 是实际挂载依赖，必须长期保留。切换 `current` 不会使运行代理改读新文件。
- 接受单实例切换短暂停机，不提供自动数据库回退或蓝绿。

本文件是操作契约，不是已成功上线证明。真实部署验收必须另附 Actions URL、事件 SHA、镜像/容器身份、原卷/Caddy 对照和数据检查结果。

## 一次性初始化（管理员负责，先更新远端 CLAUDE.md）

```text
/opt/whats-for-dinner/
  CLAUDE.md
  repo.git/                      # 此仓库独立 bare cache
  releases/
    20261201T063244Z-snapshot/    # 既有审计快照/Caddy 挂载来源，禁止改写或自动删除
    git-<40位SHA>/               # 从精确提交导出的源码；不放凭据
  current -> releases/...        # 健康门禁成功后才更新
  shared/
    env/production.env          # 既有生产配置
    deploy-entry.sh             # forced command wrapper
    deploy.sh                   # 稳定、root-owned 审查版脚本，不随 current 漂移
    github_known_hosts          # 从可信官方来源验证的 GitHub host key
    deploy.lock
    successful.tsv              # 成功版本审计账本，最新在首行
```

新增文件前遵守远端目录规范，保留现有 artifacts/logs/快照。安装本仓库 `scripts/deploy.sh` 为 `shared/deploy.sh`，root:root、0700（与 `deploy-entry.sh` 一致）；shell 通过 Bash 执行。本次 `DEPLOY_USER=root`，两份入口均为 root-only，不是共享组部署方案。脚本只接受一个小写 40 位 Git SHA，不接受分支名或其它选项。`WFD_DEPLOY_BASE` 仅供管理员/隔离测试覆盖目录，SSH wrapper 不向用户开放此环境变量。

### 两个独立密钥方向

1. **Actions → VPS**：专用 Ed25519 私钥仅存 repository secret `DEPLOY_SSH_KEY`。公钥在 VPS `authorized_keys` 独立追加受限行；不替换已有运维 key，不禁用 fail2ban/主机验证。
2. **VPS → GitHub**：`/root/.ssh/wfd_github_readonly`，注册为此仓库的 **只读 Deploy Key**。脚本显式 `IdentitiesOnly=yes`，使用 `shared/github_known_hosts`，`StrictHostKeyChecking=yes`，不使用个人运维私钥/token。

固定 wrapper `shared/deploy-entry.sh` 的最小接口：

```bash
#!/usr/bin/env bash
set -euo pipefail
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^[0-9a-f]{40}$ ]] || exit 2
unset WFD_DEPLOY_BASE
exec /opt/whats-for-dinner/shared/deploy.sh "$SSH_ORIGINAL_COMMAND"
```

wrapper 必须 root-owned 且不可由非管理用户改写。authorized_keys 示例（只展示公钥占位，不在日志展示私钥）：

```text
restrict,command="/opt/whats-for-dinner/shared/deploy-entry.sh" ssh-ed25519 <dedicated-public-key> wfd-actions
```

`restrict` 禁止 PTY、端口/agent/X11 转发及 user rc；保持 sshd 不接受自定义部署环境。不要在远程命令里传 `bash ...`：Actions 发送的命令字符串就是 **SHA 本身**，wrapper 才负责调用稳定脚本。

main 写权限最终意味着可在生产执行构建/应用代码，forced command 不是对可信 main 的沙箱。稳定脚本升级需要管理员重新审核安装；一次普通应用部署不会自动覆写它。

### GitHub 配置

指定仓库：`Ambiel127/whats-for-dinner`，origin：`git@github.com:Ambiel127/whats-for-dinner.git`。保留现有历史，不 force push；提交文件和 Conventional Commit 信息先交用户确认。

| 类型 | 名称 | 说明 |
| --- | --- | --- |
| Secret | `DEPLOY_SSH_KEY` | 仅专用 Actions → VPS 私钥 |
| Variable | `DEPLOY_HOST` | VPS IPv4/主机名 |
| Variable | `DEPLOY_PORT` | SSH 端口（如 `22`） |
| Variable | `DEPLOY_USER` | 已授权部署用户 |
| Variable | `DEPLOY_KNOWN_HOSTS` | 可信核验的 VPS known_hosts 行；非默认端口用 `[host]:port` |

不能直接信任未经核对的 `ssh-keyscan`，不能 `StrictHostKeyChecking=no`、`accept-new` 或 `curl -k`。known_hosts 为公钥信息，可存 Variable，但依然不必输出到日志。

Actions 固定官方提交（2026-12-01 用官方 `git/ref/tags` 和 `commits/<sha>` API 核验）：

- `actions/checkout` v4.2.2：`11bd71901bbe5b1630ceea73d27597364c9af683`。
- `actions/setup-node` v4.4.0：`49933ea5288caeca8642d1e84afbd3f7d6820020`。

workflow 仅 `contents: read`、仅 main push；SSH 临时目录 0700/文件 0600，退出删除；无 xtrace。应用 Node 22，质量门禁依次为 ci/typecheck/lint/test（maxWorkers=1）/live build/脚本测试/Compose config。

## 发布、身份和保留

正常发布无需人工 SSH：经确认提交后 push main，等待 Actions。管理员可在 VPS 重试同一 SHA：

```bash
/opt/whats-for-dinner/shared/deploy.sh <40位main-HEAD-SHA>
```

受限 key 的人工调用方式（仍须固定 known_hosts/identity 等选项）：

```bash
ssh -T -i <dedicated-key> -o StrictHostKeyChecking=yes <user>@<host> <40位SHA>
```

脚本从指定仓库 fetch main 和精确 SHA，验证 commit/祖先关系；构建输入每次重新 `git archive <SHA>`，不从脏工作树或 current 构建。已保留同名 release 若与导出不同则停止，不静默改写审计源。镜像为 `whats-for-dinner:git-<完整SHA>`，OCI `org.opencontainers.image.revision` 为同一 SHA。同 SHA 可复用 revision 已验证的本地镜像，不覆盖已有成功版本的 tag；还核对成功记录中的 image ID。不存在“有 ledger 就直接报告在线健康”的捷径。

首次接管必须核对健康旧 app、现有 snapshot tag 及 image ID：

```text
whats-for-dinner:20261201T063244Z-snapshot
sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97
```

该 baseline 只在首次**新版本成功**时入账，因此失败不改原状态。启动前调用旧镜像中已编译的 `/app/dist/server/modules/backup/service.js`，只打开现有 `/data/app.db`（fileMustExist），不运行迁移/buildApp。复用 `runBackup` 的 VACUUM INTO、备份副本 integrity_check、备份保留 3；只对同秒目标已存在最多延迟重试 3 次，每次 1100ms，其他错误立即失败。备份成功后才 `stop app`、`rm -f app`，再：

```bash
# 示意；实际脚本显式使用生产 env、精确 release 和固定 project。
APP_IMAGE_TAG=git-<SHA> docker compose -p wfd-preview \
  --env-file /opt/whats-for-dinner/shared/env/production.env \
  --project-directory <release> -f <release>/docker-compose.yml \
  up -d --no-deps --no-build --pull never --wait --wait-timeout 180 app
```

成功要求 Docker healthy、新 app image ID 一致、四卷/网络/project 一致、Caddy ID/挂载不变；VPS 经 CA 验证的 HTTPS 首页及 `/api/health` 200、匿名 `/api/inventory` 401。Actions 再从 runner 独立做公网检查。

`shared/successful.tsv` 每行 `image<TAB>image-id<TAB>UTC-success-time`，最新在前、版本去重。**前三行是应保留镜像集合，其余行仅为已淘汰成功版本的审计和清理重试队列，不代表仍应保留的镜像**。同 SHA 重试移动到首行，不多占版本数。所有门禁通过后，current 软链和账本分别原子 rename；账本 rename 失败时恢复旧 current。它们不是跨两个文件的原子事务：若在两次 rename 间遭 SIGKILL/断电，管理员需以真实容器 image ID、账本和 current 对照处理后重试，不能只信软链认定版本。

### 中断发布后的账本协调

如果 app 当前运行的是 `whats-for-dinner:git-<SHA>`，但该 tag 不在成功账本中，**不要手工伪造成功行或直接编辑 current/账本**。先安装经过审核的稳定入口，再用当前 main 的完整 SHA 重试发布。`deploy.sh` 只在运行 app 健康、OCI revision 与容器 image ID 一致、资源预检通过且可信 HTTPS `/`=200、`/api/health`=200、匿名 `/api/inventory`=401 时，把该运行版本加入内存候选账本；新版本完成全部门禁后，才一次性持久化新版本、已验证的旧运行版本和原有账本。任一协调检查失败都保持持久账本不变并停止发布。此流程只协调镜像/current/账本，不回退或恢复数据库。

定向清理仅作用于账本登记的 `whats-for-dinner:git-<SHA>` 或已核验 baseline tag；校验 tag/id 格式及当前 image ID。baseline 淘汰时，还仅在 `whats-for-dinner:latest` **仍等于 baseline 的原 ID** 时移除这个遗留别名，绝不覆盖/删除较新的 latest。不使用强制删除、全局 image/system/builder prune、源码删除、卷删除。清理失败只告警，下一次成功后重试。失败候选镜像不计入 3 个成功版本，保留诊断且可能占空间；管理员核对不再引用后才按明确 tag 手动清理。Docker 共享层/cache 和其它手动标签不在“三成功镜像”保证内。

### 安全查看（不要完整 inspect/config 输出环境变量）

```bash
base=/opt/whats-for-dinner
readlink -f "$base/current"
head -n 3 "$base/shared/successful.tsv"
docker inspect --format '{{.Image}} {{.State.Health.Status}}' wfd-preview-app-1
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' whats-for-dinner:git-<SHA>
docker inspect --format '{{.Id}}' wfd-preview-caddy-1
```

## 失败处理与人工镜像恢复

- fetch/build/backup/pre-stop 核验失败：不停止旧 app、不推进成功账本/current、不清理旧成功镜像。
- `Unexpected persistent mounts; refusing empty/replacement volumes`：只读核对四个原卷名及目标路径，不能绕过检查或创建替代卷。首次 Actions 已确认 Docker 模板逐行 LF 加上 CLI 末尾 LF 会令 `sort` 产生首行空白；脚本须先捕获输出移除尾部换行，再排序严格比较。缺卷、多卷、重复卷、错名/错目标仍必须拒绝。修正版仅提交到仓库不会自动更新稳定入口，管理员重新审核并获准安装前仍运行旧脚本；不要盲目重跑失败 run。
- stop/rm/up/容器健康/HTTPS 失败：返回非零，保留原成功记录/回退镜像；新 app 可能在运行、不健康，或已被删除且不存在。**不保证旧服务仍在线，不自动启动旧镜像，不自动恢复数据库。** 不输出完整环境/日志；定向查看 health/status 诊断，日志另行脱敏。
- 已有成功账本且 app 仍运行但不健康：重试不会因同 SHA 已登记而跳过，可在备份和其余门禁通过时按正常替换恢复。
- **首次接管尚无账本，候选已启动却 HTTPS 失败**：正常重试会被 baseline 身份门禁阻止，这是有意 fail closed。不能删除检查或伪造账本；先按下方 baseline override 恢复已核验、schema 兼容的 baseline，确认健康后再重试同一 SHA。
- 失败 up 后 app 不存在/停止：脚本会前置失败，须管理员按下述兼容策略恢复可运行实例后再重试；它不是“任意失败一键自愈”。
- 磁盘不足：确认 `df -h`、失败候选/tag/cache 占用和回退点，按远端人工批准清理规则处理；不先删除最后回退镜像。只删镜像 tag 不承诺释放指定字节数。

**镜像恢复不等于数据库恢复。** 新 app 启动可能已应用迁移。先确认当前 schema/目标代码兼容；不兼容则保持停机，按已验证备份恢复流程另行审批。发布前备份到 stop 之间可能有用户写入，数据库恢复会丢失备份后的写入，不能承诺零数据丢失。

### 首次失败：baseline 恢复后重试（可执行的 override）

先暂停并等待 Actions，停止其它发布调用。管理员须核对当前数据库 `schema_migrations` 与 baseline 代码的兼容性；仅版本号相同不自动证明业务语义兼容。当前 app 仍运行时可用以下只读查询（只输出迁移版本，不输出凭据或业务数据）：

```bash
docker exec -i wfd-preview-app-1 node --input-type=module <<'SCHEMA'
import Database from 'better-sqlite3';
const db = new Database('/data/app.db', { readonly: true, fileMustExist: true });
try { console.log(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()); }
finally { db.close(); }
SCHEMA
```

若 app 缺失，用另行审查的隔离只读数据库检查方案获取版本，不为了读 schema 启动未知兼容的旧 app。**不能确认兼容就不要执行下面恢复**，转到离线数据库恢复审批。下面的 `SCHEMA_COMPATIBLE=yes` 是管理员完成上述审查后的显式确认，脚本不会推断或自动设置它。

在同一个管理员 shell 完成确认后，执行：

```bash
# Baseline recovery: operator-reviewed schema compatibility is mandatory.
set -euo pipefail
base=/opt/whats-for-dinner
[[ ${SCHEMA_COMPATIBLE:-} == yes ]] || { echo 'Confirm baseline/schema compatibility first' >&2; exit 1; }
exec 9>"$base/shared/deploy.lock"
flock -x 9
release="$base/releases/20261201T063244Z-snapshot"
image=whats-for-dinner:20261201T063244Z-snapshot
expected=sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$expected" ]]
[[ -f $release/docker-compose.yml && -f $base/shared/env/production.env ]]
# 原 snapshot Compose 写死 latest，因此必须带第二个 -f，不能只设 APP_IMAGE_TAG。
umask 077
override=$(mktemp "$base/shared/.baseline-restore.XXXXXX.yml")
trap 'rm -f -- "$override"' EXIT
cat > "$override" <<'OVERRIDE'
services:
  app:
    image: whats-for-dinner:20261201T063244Z-snapshot
OVERRIDE
compose=(docker compose -p wfd-preview --env-file "$base/shared/env/production.env" \
  --project-directory "$release" -f "$release/docker-compose.yml" -f "$override")
"${compose[@]}" config --quiet
"${compose[@]}" stop app
"${compose[@]}" rm -f app
"${compose[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 180 app
[[ $(docker inspect --format '{{.Image}}' wfd-preview-app-1) == "$expected" ]]
[[ $(docker inspect --format '{{.State.Health.Status}}' wfd-preview-app-1) == healthy ]]
# 此时不改 current/账本，不重打 latest，不触碰 Caddy/卷。
rm -f -- "$override"
trap - EXIT
flock -u 9
exec 9>&-
```

恢复后重新核对可信 HTTPS 200/200/401、Caddy ID、四卷/网络和数据/schema。修复造成候选 HTTPS 失败的原因；保持 `current` 原 snapshot 且不制造 `successful.tsv`。然后使用完整 main HEAD SHA 调用 `shared/deploy.sh <SHA>`；仍要经过 baseline 核验、备份、完整替换和健康门禁。若 baseline 本身也无法通过检查，停止操作而不是反复启动。

### 已有成功记录的 Git 版本恢复

兼容时管理员使用账本保留的镜像和对应 Git release；先核验记录的 image ID、原四卷/Caddy、production.env，不用 `--build`。baseline 恢复使用上方 override，不能套用下方仅适用于参数化 Compose 的示例。以下**不是 deploy.sh 的自动回退开关**：

```bash
base=/opt/whats-for-dinner
# 先禁止/等待 Actions，并取得同一锁，避免人工恢复与自动部署相撞。
exec 9>"$base/shared/deploy.lock"
flock -x 9
release="$base/releases/<retained-source-directory>"
tag='<retained-tag-without-whats-for-dinner-prefix>'
export APP_IMAGE_TAG="$tag"
[[ ${SCHEMA_COMPATIBLE:-} == yes ]] || { echo 'Confirm target/schema compatibility first' >&2; exit 1; }
image="whats-for-dinner:$tag"
expected='<image-id-from-successful.tsv>'
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$expected" ]]
# Git release 的 Compose 已支持 APP_IMAGE_TAG。
compose=(docker compose -p wfd-preview --env-file "$base/shared/env/production.env" \
  --project-directory "$release" -f "$release/docker-compose.yml")
"${compose[@]}" stop app
"${compose[@]}" rm -f app
"${compose[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 180 app
# 核对健康、可信 HTTPS、image ID、原数据/事件/schema、Caddy ID/原四卷。
# 人工恢复后先记录实际 image/release；不要伪造新的自动发布成功行。
# current/账本仍代表上次自动成功门禁，不代替实时容器身份。
```

不运行 `compose down` / `down -v` / `volume rm`。原镜像没有 `/app/scripts/restore.mjs`，不能假定 `docker exec ... npm run backup:restore` 存在。数据库恢复必须使用仓库 `scripts/restore.mjs` 所约定的离线、备份副本校验和显式目标方案，先在隔离目录完成恢复演练；未做实际恢复不能声称已验证可回退。

## 本地/CI 验证与实际验收

```bash
npm run typecheck
npm run lint
npm test -- --maxWorkers=1
VITE_API_MODE=live npm run build
bash -n scripts/deploy.sh scripts/deploy.test.sh
bash scripts/deploy.test.sh
docker compose --env-file .env.example config --quiet
git diff --check
```

Linux 假命令测试只使用临时 base、PATH 假 git/docker/curl，不连生产，不读真实 env；真实 `flock` 验证并发。需要 Python 3、Node 22、Bash、tar/diff/flock/coreutils。嵌入备份 JS 的碰撞控制流会用 Node 和模块/时间 stub 执行；不声称这验证了生产旧模块实际 VACUUM 或数据库恢复。Windows 可用 WSL Ubuntu：`WFD_TEST_NODE=node.exe bash scripts/deploy.test.sh`（Linux runner 直接使用 node）。

首次真实流水线另核对：Actions URL/SHA、远端 tag/revision/容器身份、先备份再 stop/rm/up 的日志、Caddy ID 和原卷、首页/health/401、数据库完整性/关键表及事件计数/schema 未被重置。不为凑 3 个版本在生产制造 4 次停机；三版本、失败、并发用隔离自动测试验证。

## 新版离线恢复工具（F04/F05/F07/F22）

以下是操作规程，不表示已经授权/执行生产恢复。工具随**新版**镜像交付：
`node /app/scripts/restore.mjs`（同 `npm run backup:restore -- ...`）。
旧镜像可能没有此入口；本地开发先执行 `npm run build:server`。
`--list` 与 `--check <file>` 不更改备份，仅在系统临时目录做一致性快照，
校验版本对应结构并前向演练到当前版本。仅接受完整应用迁移1–6，拒绝空库、
损坏库、未来版本、伪造/断续迁移、缺失结构或坏外键；零业务行允许。

恢复前必须停止所有 app/SQLite 写者及备份调度，确保源为已完成、不再被改写的
备份；不能与定时备份或部署并行。`--force` 只是覆盖确认，**不检测或证明停机**。
卷内 `.restore.lock` 只协调遵守协议的新工具。遗留锁必须人工确认没有恢复进程后
处理，工具绝不自动抢锁。不同容器内的路径别名仍共享同一卷内锁。

使用已经确认的**同版本镜像 ID**、现有目标卷和备份卷，不猜测生产卷名：

```bash
# 先在隔离临时目标卷演练；下面变量必须由操作人核对，非可直接执行的部署命令。
# 完全停止写者/备份调度后，再用一次性容器独占目标卷：
docker run --rm --network none --entrypoint node \
  -v "$TARGET_VOLUME:/data" -v "$BACKUP_VOLUME:/backups:ro" \
  "$SAME_VERSION_IMAGE_ID" /app/scripts/restore.mjs --check /backups/app-CHOSEN.db
# 空目标不用force；任何已有内容默认拒绝。明确离线覆盖才带force：
docker run --rm --network none --entrypoint node \
  -v "$TARGET_VOLUME:/data" -v "$BACKUP_VOLUME:/backups:ro" \
  "$SAME_VERSION_IMAGE_ID" /app/scripts/restore.mjs \
  --from /backups/app-CHOSEN.db --to /data --force
```

工具先用 SQLite 一致性快照（含已提交 WAL）到独占 UUID 暂存文件，验证旧版本
结构后只迁移暂存文件；原备份不迁移。覆盖前将原目标的一致性快照保存为
`app.db.pre-restore-<UUID>` 并验证，成功之前不删除旧侧文件。只有 WAL/SHM 而无
主库时拒绝，不猜测可丢弃。失败保留旧快照与 `.restore-failed-<UUID>.txt`（如已
产生保全产物/进入替换），仅清理本次暂存和自身锁。没有自动热回滚保证。

成功后先用 `--check /data/app.db` 验证，再启动同版本 app，验证健康、登录及
库存/历史后恢复备份调度。保全副本不要立刻删除。失败后保持 app 停止，按诊断
定位保全副本；先对副本 `--check`，必要时以该副本作为 `--from` 离线恢复到同卷
或隔离新卷（现有坏目标不能完成保全时，保留整个原目录供排查，使用隔离新卷），
不能直接复制活主库/WAL。恢复工具和镜像回退不能替代 schema 兼容性检查。
