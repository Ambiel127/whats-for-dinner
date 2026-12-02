# 最小兼容发布改法与规划边界

本文件为建议，不是已实施设计或执行结果；由主 Agent 纳入 prd/design/implement 并走审批。本轮未构建、未停止/创建容器、未改生产配置/密钥。

## 关键判断

现有单项目 Compose 足够支持要求，不需要蓝绿、镜像仓库、新数据库、新 Caddy 或重建卷。必要改动集中于 GitHub Actions、一个 VPS 发布入口、应用镜像标签参数化、发布状态/保留逻辑及测试。

### 1. 固定生产身份与状态边界

- 每一条 Compose 命令显式 `-p wfd-preview`，同一个明确的 `-f <release>/docker-compose.yml`，以及独立 `--env-file /opt/whats-for-dinner/shared/env/production.env`；不能让目录名决定 project。
- 稳定命名的原卷：`wfd-preview_wfd-data`、`wfd-preview_wfd-backups`、`wfd-preview_wfd-caddy-data`、`wfd-preview_wfd-caddy-config`；网络 `wfd-preview_wfd`。
- 最小方式保留现有 Compose 卷声明与网络 key，仅固定 -p；额外可在生产 override 显式引用 existing/external name，目的为不存在即失败而非悄悄造空卷，但不是必须为此重构所有 Compose。
- 发布前查询并核对四卷、网络及 Caddy/app project/service；任何不匹配应中止，不能尝试自动修复生产卷。
- 保留独立生产 env 文件，不 copy 到 Git checkout，不输出环境变量或完整 compose config。
- 当前 snapshot 是审计来源且不是 Git checkout，应新增独立仓库缓存/checkout 与 SHA release，不把当前 snapshot 改造成 repo。新目录结构需主 Agent 先在远端 CLAUDE.md 规划并批准，再实践。

### 2. Caddy 彻底不进入普通 app 发布路径

- 保留现有 `wfd-preview-caddy-1`、镜像、网络、证书卷及文件挂载；发布前后核对容器 ID 不变。
- 只对 service `app` 执行 stop/rm/up；禁止 `compose down`、未限定服务的 up、--remove-orphans、全局 prune、volume rm。
- `current` 切换不会更新既有 Caddy 的 bind mount；真实来源仍为 `20261201T063244Z-snapshot/Caddyfile`。该 snapshot 必须作为 Caddy 依赖长期保留，即使已不在最近三 app release 内。
- 不要宣称 shared/Caddyfile 已存在，不要仅写新文件就认为代理已读取。若未来迁移稳定 shared 挂载，必须单独审批 Caddy recreate；本任务可以完全不做该迁移。

### 3. Actions 与 SHA 契约

- 仓库现在无分支；先按主 Agent 约定整理并提交当前本地改动、发布历史到 main，不强推。仓库已经存在，不能重建。
- `push main` 触发；使用 checkout 精确事件 SHA，Node >=22（以项目实际 Node22 镜像为基线）、npm ci、npm run lint/typecheck/test/build；test/build 等串行且测试 maxWorkers=1，live 前端模式。现有 package.json 脚本已提供这几个门禁，无现有 .github workflow。
- 只有门禁成功才 SSH 调用发布入口，传递经过格式校验的完整 SHA；远端 fetch 不能等同 checkout main 最新。应先 fetch main，再验证目标对象存在且符合允许的 main 策略，然后 detached checkout 精确 SHA，检查 `HEAD == requested SHA`。
- Actions concurrency 和 VPS flock 两层串行。不要依赖 concurrency 队列按 SHA 顺序执行，也不要让 cancel-in-progress 在生产 stop/remove 中途杀死发布。
- 最简单过期策略：锁内在构建前核对目标等于远端 main HEAD；构建后切换前再次 fetch/核对，不符合即 skip（不标记成功，不清理版本）。加上已发布状态/重复 SHA 幂等防护，测试排队旧提交不得覆盖新提交。这样会主动跳过被新 main 超越的中间版本，主 Agent 在设计中明确该语义。
- 网络/主机信任/专用双向职责密钥是实施前置条件，见 verified-github-access.md；没有绕过验证的临时捷径。

### 4. 构建、备份、替换顺序

建议状态机：

1. 持锁、校验 SHA/project/卷/Caddy，记录旧 app 镜像 ID、成功状态与回退点。
2. 独立 release 从精确 SHA 本地构建 `whats-for-dinner:<full-sha>`，VITE_API_MODE=live，源/标签/可选 OCI revision 一致；不覆盖 latest 作为版本来源。
3. 使用**旧运行版本**的 SQLite 备份能力对旧库做一致性备份并验证，失败即中止；不能等新 app 启动自检，因为它不是 fail-fast 且可能已经迁移数据库。
4. `compose stop app`，然后 `compose rm -f app`（不要 -v）；明确顺序，不能拿隐式 recreate 声称满足先删后启。
5. `compose up -d --no-deps --no-build --pull never --wait --wait-timeout <bounded> app`，仅启动刚构建的 SHA 镜像，保持 Caddy 不动。版本已确认支持这些选项；时间预算需覆盖健康 start_period/interval/retries。
6. 检查容器 health、可信 HTTPS 首页及 /api/health、未登录库存 401；检查版本身份、原卷未变、Caddy ID 未变。健康检查不证明账号/业务数据未变，需已有业务回归方式核对而不输出凭据或业务明细。
7. 通过后原子更新 current 与成功状态，再进行应用镜像保留。current 指向要求来自 VPS CLAUDE.md，失败不能先移 current。

现有 Compose `image: whats-for-dinner:latest` 需要最小参数化（如默认 latest、发布显式 APP_IMAGE），或一个只覆写 app.image 的生产 override；不得让回退时 --build 意外构建当前 checkout。

### 5. 备份入口如何复用

- 旧容器有 `/app/dist/server/modules/backup/service.js`，可由受审计的 `docker exec ... node --input-type=module` 入口导入 runBackup，用指定 DB/备份路径及受控日志执行。此轮仅验证文件存在，没有执行写备份。
- 不应调用 buildApp 作为备份快捷方式，它可能跑迁移/初始化；也不 cp 运行中的 app.db/WAL。
- 必须处理计划备份与发布前备份同秒命名冲突（时间戳目前只到秒），使用有限重试/独立受控命名等最小方案；旧版执行入口与旧库兼容性要实测。
- 发布前备份到 stop 之间仍可能有新业务写入；应如实定义为发布前一致性回退点，而非承诺零数据损失的数据库自动回退。
- 镜像里目前无 scripts/restore.mjs，不可直接规划 `docker exec npm run backup:restore`。如果需要镜像内复用恢复工具，需明确 Dockerfile 复制范围；否则用独立受控演练流程。恢复演练会写临时文件，本轮未做。
- 新 app 启动备份自检不阻止 listen，故需要部署入口强制检查备份成功；不能只靠 app healthy。

### 6. 三成功镜像与失败边界

- 首次接管先把现有 snapshot 镜像 ID `sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97` 记作 baseline 回退点；已有 snapshot 标签可复用，它不是真正 Git SHA，不能伪造。
- 按「成功提交的不同版本」记账，不按 docker image ls 时间/标签数量；重复 SHA 不增加计数，新镜像只有健康成功才入账。
- 成功后仅保留最近三成功版本（含当前及接管期 baseline），失败不能淘汰成功版本；失败候选镜像与审计证据是单独策略，不计入三成功版本，避免失败产物无限堆积。
- 只删受管应用版本标签/已明确归属的无用镜像，不做全局 image/system/builder prune，不删 Caddy/node/无关镜像，不删持久卷。
- 同 ID 可能有 latest/snapshot/SHA 多个标签，标签删除不等于释放一个物理镜像；应按版本状态及容器引用判断，不能强制删当前 ID。
- 镜像三版本与源 release、原始 Caddy 挂载来源的保留是不同资源维度；现行远端规则要求 release 清理人工批准。不能为了「只留三镜像」删掉 Caddy 的源 snapshot。
- 健康失败时保留上一成功状态、current/成功列表不推进，并留下安全诊断。是否自动重启旧镜像需显式设计：新版本可能已迁移数据库，镜像回退不等于数据库回退，未知兼容性时不能盲目启动旧版本。

## 必须列为未知/后续验证

- GitHub Actions 真运行、Actions runner→VPS SSH、部署用户/authorized_keys/受限命令能力、可信 host key 固定、VPS SSH 仓库认证均未验证。
- 未测 VPS 当前构建资源、磁盘余量、registry/npm/apt 出站、现有 Docker build cache、真实构建时长或新版本部署；不可拿 TCP GitHub 可达当作这些已通。
- 当前 BACKUP_AT/BACKUP_KEEP 实际值未读取，已有备份完整性通过但未做本轮恢复演练；未核实数据库迁移兼容回退。
- 未运行线上登录/业务增删或读取账号；数据未重置是设计要求，不是此次已完成的发布验收。
- 内部源码/CLI help 是本次一手依据，未联网查 Compose/GitHub 最新文档；高风险 concurrency、失败回退、镜像保留应以隔离测试与真实受控发布验证。
