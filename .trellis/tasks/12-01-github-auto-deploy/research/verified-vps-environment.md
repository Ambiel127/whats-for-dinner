# VPS 现状核实（只读，2026-12-01）

## 范围与证据方式

- 已首先执行 `ssh baidu-vps cat /opt/whats-for-dinner/CLAUDE.md`，再做定向检查。
- 已加载 `web-access` skill。本轮按调用方明确许可使用 SSH/GitHub 运维 CLI，不启动网页自动化。
- `python ./.trellis/scripts/task.py current --source` 确认任务为 `.trellis/tasks/12-01-github-auto-deploy`，来源 `session-fallback:pi_01a0eb2f-9fab-7174-bbe9-9e4de96ba8c4`；没有 task start。
- SSH 使用 BatchMode、StrictHostKeyChecking、连接超时；后续命令明确 `UpdateHostKeys=no`。未写 known_hosts、未禁用主机校验。
- Docker inspect 在远端内存解析，仅输出名称、状态、镜像、Compose 标签、挂载、网络、端口等定向安全字段；没有输出环境变量、私钥、Cookie 或完整 inspect/渲染后 config。
- 未更改远端文件、服务、配置或密钥；只读查询及读取现有备份。按 Research Agent 持久化要求，仅在本任务 research/ 保存研究结论；没有改 PRD/design/implement 或其他文件。

## 工作空间契约

`/opt/whats-for-dinner/CLAUDE.md` 要求：

- releases 下 snapshot 为审计产物，不编辑业务源码；保留 source.tar.gz、SHA256SUMS、provenance。
- 独立凭据文件 `/opt/whats-for-dinner/shared/env/production.env`，root-only 0600，绝不输出/进入源码/日志。
- current 只能在成功门禁后指向活动 release。
- Compose project 固定 `wfd-preview`，不能删除/重置数据、备份、Caddy 卷。
- install/test/build 串行、maxWorkers=1；release 清理需人工批准，保留最近三 release 且不得删除 current/凭据/数据/备份。
- 保持 SSH/fail2ban/无关服务；公网应用只开放 80/443。

注意：本任务的自动「三成功镜像保留」不等于已有规则中的「人工批准三 release 清理」。若计划自动清理 release，主 Agent 必须先协调规则；最小方案只自动清理应用镜像，不自动删源 release。

## 版本与路径

| 项目 | 已确认值 |
| --- | --- |
| current 链接与实路径 | `/opt/whats-for-dinner/releases/20261201T063244Z-snapshot` |
| releases 内容 | 仅 `20261201T063244Z-snapshot` |
| 当前 release 是否 Git checkout | 否，无 `.git` |
| Git | 2.43.0 |
| Docker Engine | 29.1.3 |
| Docker Compose | 2.40.3+ds1-0ubuntu1~24.04.1 |
| Caddy 二进制 | v2.11.9 |
| 凭据文件权限 | uid/gid 0/0，0600；上级 shared/env 为 0700（未读其内容） |

## 运行容器与镜像

### app

- 容器：`wfd-preview-app-1`；running / healthy。
- project/service：`wfd-preview` / `app`。
- 镜像引用：`whats-for-dinner:latest`。
- 镜像 ID：`sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97`。
- 同 ID 现有标签：`whats-for-dinner:20261201T063244Z-snapshot`、`whats-for-dinner:latest`。
- Compose 工作目录和文件标签分别为 snapshot 实路径、其 `docker-compose.yml`。
- 无公网端口绑定；网络 `wfd-preview_wfd`；restart `unless-stopped`。
- 数据：`wfd-preview_wfd-data` → `/data`。
- 备份：`wfd-preview_wfd-backups` → `/backups`。

### Caddy

- 容器：`wfd-preview-caddy-1`；running。
- project/service：`wfd-preview` / `caddy`。
- 镜像引用：`caddy:2-alpine`。
- 镜像 ID：`sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424`。
- RepoTags：`caddy:2-alpine` 以及 `docker.1panel.live/library/caddy@sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424`。
- Compose 工作目录标签是 `/opt/whats-for-dinner/current`，文件标签是其 `docker-compose.yml`（与 app 标签不同，不能误判为不同 project）。
- 端口：80/tcp、443/tcp、443/udp；网络 `wfd-preview_wfd`；restart `unless-stopped`。
- `wfd-preview_wfd-caddy-data` → `/data`；`wfd-preview_wfd-caddy-config` → `/config`。

四卷均为现有 local named volume，标签 project 均是 `wfd-preview`。不能在 release 目录中省略 `-p wfd-preview`，否则会生成不同 project 前缀的新空卷，看起来像账号/库存丢失。

## Caddyfile 稳定来源：当前并不存在 shared 独立副本

- Docker 记录的 bind Source：`/opt/whats-for-dinner/current/Caddyfile`，目标 `/etc/caddy/Caddyfile`，只读。
- **容器 `/proc/self/mountinfo` 已证实实际挂载来源：** `/opt/whats-for-dinner/releases/20261201T063244Z-snapshot/Caddyfile`。
- 宿主 current/Caddyfile 与容器内文件 SHA256 相同：`337d10021856e0af80fa5d953f387d6871fbeb4b372f6cda3c322e5703733ea3`。
- `/opt/whats-for-dinner/shared/Caddyfile` 不存在；shared 当前只有 artifacts/env/logs。
- 文件权限当前 0666、root:root（事实记录，本轮未改）。
- 内容已确认保留 `default_sni {$DOMAIN}`、显式 ACME shortlived profile、Host 白名单、`reverse_proxy app:3000`、访问日志过滤 Cookie/Authorization。

**结论：** 切换 current symlink 不会把已运行容器的文件 bind mount 换到新 release；Caddy 仍读旧 snapshot 文件。不要把 current 切换当成代理配置更新方式。若要求 Caddy 不动，最小兼容做法是保留现有容器与该 snapshot 来源，不清理原 release、不 reload/recreate Caddy。未来真正迁移至 shared/Caddyfile 需要单独获批重新挂载，不属于普通 app 发布。

## 现有备份执行方式

- 当前源码备份路径：`src/server/modules/backup/service.ts`、`scheduler.ts`、`src/server/index.ts`；与本地对应文件 SHA256 全部一致。
- `startBackupScheduler()` 是 app 内 `setTimeout` 链式计划任务，不依赖宿主 cron；调用 `runBackup()`。
- `runBackup()` 执行 SQLite `VACUUM INTO ?`，再只读 `PRAGMA integrity_check`，成功后才删除超出 keep 的旧备份；不能用 cp 在线 app.db 替代。
- scheduler 用容器本地时区；运行时确认 timezone 为 UTC。代码默认 BACKUP_AT 为 04:30、KEEP 为 3，但**未读取/输出环境变量，实际配置值未核实**，不能直接声称生产每天北京时间 04:30。
- app 启动时校验最新备份，无备份才尝试初始备份；备份失败只是日志，不阻止服务 listen。因此容器 healthy 不能替代发布前强制备份门禁。
- root crontab 有 1 条有效任务，无 wfd/dinner/backup 匹配；systemd timer 没有匹配本应用的备份任务，只有系统 dpkg-db-backup。未输出无关任务内容。
- 现有备份：`app-20261201T081440Z.db`，1,630,208 bytes。
- 对此备份使用 Python SQLite `mode=ro&immutable=1` 执行 integrity_check，结果 **ok**；未打开生产活动数据库、未执行备份写入或恢复演练。
- `/app/dist/server/modules/backup/service.js` 在运行镜像中存在。
- 本地/快照有 `scripts/restore.mjs`，支持 --list、--check、--to/--from 与显式 --force；但运行镜像 **没有** `/app/scripts/restore.mjs`（Dockerfile runtime 只复制 dist/node_modules/package.json）。不要规划直接在现有容器运行 `npm run backup:restore` 并假设可用。

## 已验证的命令兼容能力

现有 Compose 的 help 已确认支持 `up --no-deps --no-build --pull --wait --wait-timeout`，`rm --force --stop`。可以只替换 app 并等待健康，无须改动 Caddy。未实际执行 stop/rm/up/build/pull。
