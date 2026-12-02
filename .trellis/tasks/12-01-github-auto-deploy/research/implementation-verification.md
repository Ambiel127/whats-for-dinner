# 实施与验证证据（历史本地阶段 + 首次真实 Actions）

## 最新状态（2026-12-02，优先于下方历史记录）

- 用户 `m05512` 已批准原两组 commit/push（主会话交接），已推送 `093c9c343321c8d1cceb3f37f188b87e135f7f72` 与 `eb2ad3747471af1bf34871fdfe334e319dc5b84a`。稳定 `shared/deploy.sh` 已安装 root:root 0700、hash `e398200f9edf439a92ad2732903e20a551481f5f04bcc06611d2d29d565b6b6c`。
- 首 run https://github.com/Ambiel127/whats-for-dinner/actions/runs/46785379841 ，head `eb2ad3747471af1bf34871fdfe334e319dc5b84a`，conclusion **failure**。npm ci、typecheck、lint、**默认时限 23 文件/289 测试**、live build、隔离部署脚本/示例 Compose config 全部 success。既存依赖漏洞 18 项（1 low/14 moderate/2 high/1 critical），在排除范围，未升级。
- 受限 SSH 部署 `phase=fetch` 报 `Unexpected persistent mounts; refusing empty/replacement volumes`，未进入 build/backup/stop/rm/up，独立 HTTPS step skipped；app/Caddy ID、镜像与 current 保持基线，无成功账本/候选 release。**质量门禁通过不等于部署成功**。
- 只读实证 Docker mount stdout：app 61/Caddy 71 字节、末尾双 LF；旧管道先 sort 将空行排到首部，严格 expected 不匹配。原 fake 只输出单 LF，31/31 未覆盖真实边界。
- 本轮先使保真 fake 回归 red，再修脚本为先捕获 stdout 后排序；两服务错/缺/多/重复卷、错目标、inspect 失败/中间空行仍 fail closed。WSL Ubuntu/Python 3.10.12/真实 flock/Node 22 `node.exe`：Bash 语法 + **45/45 隔离套件** exit 0；Windows typecheck/lint、diff check exit 0。shellcheck/actionlint 未运行。本轮未重跑全量业务测试/ci/build，未执行真实部署或数据库恢复。
- 本地新 hash `57e8baa0b9cefd4dde0957ee6c9adf6ad918bb001697406df3466b11ca3fd7fa`；未 commit/push/安装/调用远端部署，远端旧 hash 不变。新提交仍须用户另行确认，原 `m05512` 不自动授权本次修正。
- 完整运行/字节/红绿验证/远端对照与剩余验收：[`first-run-mount-failure.md`](./first-run-mount-failure.md)。任务继续 in_progress，等待后续获批更新稳定入口及真实 Actions；不能用旧静态结论覆盖此次真实失败，也不能再声称当前默认 Actions 门禁未通过。

---

## 以下为 2026-12-01 本地阶段历史快照（非当前状态）

下方“尚未安装/推送/运行”“默认门禁未通过”“31/31”均仅描述当时阶段，已由上述首 run 与修复实证更新；保留原验证条件和失败记录，不据此推翻新证据。

## 来源与结论边界（历史）

- 本记录整理主会话确认的实现交接 `c8e60144`、最终独立 trellis-check 定向复核，以及本任务现有 research；`c8e60144` 是交接标识，不是已提交的 Git SHA。
- 当前任务 `task.json.status=in_progress`，`task.py current --source` 指向 `.trellis/tasks/12-01-github-auto-deploy`。批准与启动已完成，不需重复等待实施审批；提交仍须展示文件分组/Conventional Commit 信息并取得确认。
- 已完成本地实现、隔离测试、静态门禁和凭据初始化；**尚未 commit/push、运行 Actions、真实 Docker build 或发布服务**。没有 Actions run URL 或新部署 SHA，不能填入虚构上线记录。
- 本次文档整理只读取本地文件、状态及脚本摘要，更新 `implement.md` 并新增本文；不改业务/脚本、不联网或操作生产、不重跑 npm 或隔离套件。下列执行结果来自已确认交接，不冒称本轮重新运行。

## 已实现与已初始化

- 本地实现：`scripts/deploy.sh`、`scripts/deploy.test.sh`、`.github/workflows/deploy.yml`、`DEPLOYMENT.md`，以及 Compose 镜像 tag 参数和示例配置。实现覆盖精确 SHA、flock 串行/过期跳过、旧 app 备份后 stop/rm/up、健康/HTTPS 门禁、成功账本与定向三版本保留。
- 发布安全契约已补充并审查：`.trellis/spec/backend/quality-guidelines.md` 的 `SHA-pinned single-instance deployment` 场景。代码/契约审查不是线上执行证据。
- 当前受审 `scripts/deploy.sh` SHA256：`e398200f9edf439a92ad2732903e20a551481f5f04bcc06611d2d29d565b6b6c`，本次本地读取摘要与交接一致。
- 初始化完整路径、权限、公开指纹和只读基线见 `remote-initialization.md`：已先更新远端 CLAUDE.md，创建空 bare cache、固定 host trust、SHA-only forced-command wrapper，配置两把独立专用 key、只读 GitHub Deploy Key、`DEPLOY_SSH_KEY` Secret 与四个 Variables。个人运维私钥未上传。
- 专用只读 key 的仓库 SSH 读取验证已通过；Actions key 只验证了 VPS loopback sshd 的受限入口，不证明 GitHub runner 公网连接。repo.git 无 refs、未 fetch。
- **`/opt/whats-for-dinner/shared/deploy.sh` 尚未安装**；只有 `shared/deploy-entry.sh` wrapper，合法 SHA 在稳定脚本缺失时拒绝执行。没有发布锁/成功账本或首次接管成功记录。
- 初始化前后 app/Caddy 身份、四卷、current 与只读数据库计数/迁移版本一致；详情见 `remote-initialization.md`。该对照不等于新版本发布后数据保留验收。

## 已执行检查与结果

| 检查 | 环境/结果 | 不能据此声称 |
|---|---|---|
| `npm run typecheck` | Windows，Node 22.22.1，exit 0 | Docker 内编译/真实 Actions 已通过 |
| `npm run lint` | 同上，exit 0 | shellcheck/actionlint 已运行 |
| `npm test -- --maxWorkers=1`（首次，默认时限） | 288/289；既有 M4 测试触及 5000ms 超时，首次未全通过 | 默认测试门禁完全通过或超时根因已解决 |
| `npm test -- --maxWorkers=1 --testTimeout=15000`（重跑） | 23 文件、289/289，exit 0，114.63s | workflow 默认时限已验证通过 |
| `VITE_API_MODE=live npm run build` | Windows，exit 0；372 菜谱 | 真实 Docker image 已构建 |
| `bash -n scripts/deploy.sh scripts/deploy.test.sh` | exit 0 | shell 运行路径/生产环境全部正确 |
| `WFD_TEST_NODE=node.exe bash scripts/deploy.test.sh` | WSL Ubuntu，Python 3.10.12，真实 flock；最终 31/31，exit 0 | 真实 Git fetch、Docker 替换、生产备份/恢复已验证 |
| `docker compose --env-file .env.example config --quiet` | 示例配置校验 exit 0，不输出合并配置 | 生产配置/卷/运行镜像已验证 |
| PyYAML workflow 字段检查 | exit 0；另有人工静态审查 | actionlint 或 GitHub expression 实际执行已通过 |
| `git diff --check` | 交接与审查记录 exit 0 | 凭据扫描或功能验收全部完成 |

测试重跑只临时增加命令参数，**没有更改测试配置**；`.github/workflows/deploy.yml` 仍执行 `npm test -- --maxWorkers=1`、沿用默认时限。必须保留首次失败与重跑条件，不以 289/289 覆盖默认门禁未完全通过的事实。尚未用真实 Actions runner 判断该超时是否重现。

## 隔离测试与最终独立复核

隔离套件使用临时 base 和 PATH 假 git/docker/curl，不连生产、不读真实 env；flock 为真实 Linux 工具。嵌入备份 JS 使用 Node 与模块/时间 stub，只验证控制流，不证明旧生产模块已成功执行 VACUUM INTO 或备份恢复。

- 覆盖输入拒绝、精确 SHA/revision、build/backup/stop/rm/up/health 顺序、构建/备份/启动/HTTPS 失败不推进成功状态、四成功版本到三版本保留、重复版本去重、当前版本保护、污染清单拒绝、定向清理与 Caddy/source/卷保护、过期/并发请求和非健康同 SHA 重试。
- 最终独立 trellis-check 定向复核确认 P1 已补齐，最终隔离套件 31/31：baseline 恢复说明使用 **双 `-f` override**，因为旧 snapshot Compose 写死 latest，不能仅设置 APP_IMAGE_TAG；固定核验 baseline image ID，要求管理员显式 `SCHEMA_COMPATIBLE=yes`，并取得与自动部署相同的共享锁。
- 新增/核对回归链：首次候选 HTTPS 失败 → 无成功账本时拒绝盲目同 SHA 重试 → 按文档 override 恢复 baseline → 同 SHA 走完整流程成功。测试会拒绝未确认 schema 兼容的恢复。
- baseline 固定 ID：`sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97`；tag 为 `whats-for-dinner:20261201T063244Z-snapshot`。受保护源码 snapshot/Caddyfile 不因镜像淘汰而删除。
- 最终复核没有未解决 P0/P1，**不等于自动部署验收完成**。上述恢复使用假命令，未实际恢复生产服务，更未覆盖生产数据库。镜像恢复不等于数据库恢复；schema 不兼容时须另行验证离线备份恢复，不自动降级库。

## 公开提交前审查

- 旧 M4 WIP 已独立审查并脱敏，范围、历史扫描边界与建议分组见 `pre-push-review.md`；不能把既有 M4 业务风险或真机验收写成自动部署任务已解决。
- 候选提交排除 `.idea/`、真实 env、数据库、密钥和缓存；006 幂等迁移须与对应业务改动一起处理，不遗漏未跟踪文件。新增文件仍须最终复扫和暂存清单复核。
- 本地 origin 已为 `git@github.com:Ambiel127/whats-for-dinner.git`；未 commit/push，不覆盖远端历史。提交前仍须用户确认明确文件清单和 Conventional Commit 信息。

## 未运行与剩余门禁

1. 未运行 `npm ci`；默认时限测试首次未全通过，临时延长时限不等价于默认门禁成功。shellcheck、actionlint 未运行。
2. 未安装稳定 shared/deploy.sh，未执行真实 fetch/精确源码导出、Docker build、生产旧镜像备份模块、发布前一致性备份及副本校验、stop/rm/up、成功登记或镜像清理。
3. 未 commit/push、未运行 Actions 或验证 runner→VPS 公网 SSH；没有真实 Actions URL/事件 SHA/线上 Git 镜像 revision 证据。
4. 未执行发布后的独立可信 HTTPS 200/200/401、Caddy/四卷前后对照与业务数据/事件/schema 不重置检查。既有上线前 HTTPS、只读计数和备份完整性证据不能代替本轮验收。
5. 未实际做服务镜像恢复或数据库恢复演练；没有证明备份可恢复。三版本保留、失败与恢复链仅有隔离测试证据，不为凑版本数在生产造四次停机。
6. PRD A1–A6 的真实推送/运行/上线证据仍待补齐；任务继续 in_progress，不归档，不以本记录宣称自动部署交付完成。
