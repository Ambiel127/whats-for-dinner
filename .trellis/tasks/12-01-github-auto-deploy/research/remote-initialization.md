# 远端初始化与 GitHub 部署凭据（已实施，未部署）

## 范围与时间

- 执行范围：仅 VPS 目录/安全约定、空 bare cache、受限 SSH 入口、两把专用密钥、GitHub repository Secret/Variables；本地仅新增本研究文件。
- 任务已有 `in_progress` 与用户“实施”批准；读取 implement/check manifests、PRD/design/implement、全部既有 research、backend quality/database/logging 与 shared guides，以及 trellis-before-dev / web-access / agent-instructions skill。按固定字符串检索并读取相关 lessons。
- 最后远端复核时间：`2026-12-01T09:50:59Z`。
- SSH 运维均通过 `ssh baidu-vps`，显式 `BatchMode=yes StrictHostKeyChecking=yes UpdateHostKeys=no ConnectTimeout=8 ConnectionAttempts=1`。没有改本机 SSH 配置或原 known_hosts，没有绕过 TLS/SSH 校验。
- 没有 commit/push/fetch、创建仓库、改可见性、发起 Actions、构建/部署、stop/rm/restart/reload app/Caddy；没有修改 firewall/fail2ban/生产 env/卷/源 snapshot/业务数据。数据库只用 `mode=ro`、`PRAGMA query_only=ON` 与只读事务查询，不输出 payload。

## 变更清单（准确路径）

### VPS

1. **首先读取并追加** `/opt/whats-for-dinner/CLAUDE.md` 的 `GitHub deployment boundaries`，之后才创建下列路径。
   - 追加 bare cache、精确 Git release、受保护 Caddy snapshot、稳定入口/锁/成功账本、双向专用密钥、临时凭据清理、固定 Compose project/env 与定向镜像清理边界。
   - 原内容 SHA256：`1dd0bfb0f0c8c0379c7c222b054ac1af2b17e17af82428a79dad3a3cfaf1a867`。
   - 当前 SHA256：`fa227edfb699ed5dfb878ab3db1bc47abc3b0a012413813c87a1fead742025f9`。
2. `/opt/whats-for-dinner/repo.git/`：新建 root:root bare repo，目录 0700、config 0600，HEAD 名为 main，但 **无 refs/对象拉取**。
   - origin：`git@github.com:Ambiel127/whats-for-dinner.git`。
   - fetch refspec：`+refs/heads/main:refs/remotes/origin/main`（尚未执行 fetch）。
   - `core.sshCommand`：显式 identity `/root/.ssh/wfd_github_readonly`，`IdentitiesOnly=yes IdentityAgent=none BatchMode=yes StrictHostKeyChecking=yes UpdateHostKeys=no UserKnownHostsFile=/opt/whats-for-dinner/shared/github_known_hosts GlobalKnownHostsFile=/dev/null ConnectTimeout=8 ConnectionAttempts=1`。
   - config SHA256：`e86e71668d85196f78be7b366401828a27cad6602085a525cb9b3fc8a4b8a4a9`。
3. `/opt/whats-for-dinner/shared/github_known_hosts`：root:root 0600，仅 github.com 官方 ED25519 host key。
   - 信任来源：通过 GitHub CLI 的认证 HTTPS 请求 `gh api meta`，即官方 `https://api.github.com/meta` 的 `ssh_keys` 和 `ssh_key_fingerprints.SHA256_ED25519`；解码公钥计算 SHA256 并一致核验。未使用 keyscan。
   - host fingerprint：`SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`。
   - 文件 SHA256：`6233fddbb0a29afc8c4e8c699733c1a188c3a41f2fb63a2640653dc4aea624ce`。
4. `/opt/whats-for-dinner/shared/deploy-entry.sh`：root:root 0700，Bash 严格模式和 `LC_ALL=C`。
   - 拒绝任何位置参数；只接受 `SSH_ORIGINAL_COMMAND` 完整匹配 `^[0-9a-f]{40}$`，不 eval、不接受 shell 命令。
   - 输入非法 exit 64；稳定 deploy.sh 未安装/不可执行时 exit 69；否则仅 `exec /opt/whats-for-dinner/shared/deploy.sh "$SSH_ORIGINAL_COMMAND"`。
   - SHA256：`34e7283d73413c17fc36a1aeb84bb93d823f4f83ccf104849dd54c1a8614c13a`。
   - **没有安装 `/opt/whats-for-dinner/shared/deploy.sh`，没有执行任何候选发布脚本。**
5. `/root/.ssh/wfd_github_readonly` 与 `.pub`：本次新生成独立 Ed25519 单仓库只读 deploy key，root:root 0600；私钥始终留在 VPS。
   - fingerprint：`SHA256:xM+NaEBrXLnESt9Weu8SGzMhSJjwCDpGqkN+sNvrcg4`。
6. `/root/.ssh/authorized_keys`：**只追加一行**，未覆盖文件或更改权限：
   - `restrict,command="/opt/whats-for-dinner/shared/deploy-entry.sh" <本次新生成 Actions 公钥> wfd-actions-deploy-20261201`。
   - 原两行字节完整保留：其 SHA256 仍为 `081d75a6fe69a481883a9728e50c5073c97ee629a347d0fe040a06eeafa1fbde`；当前共三行。
   - Actions key fingerprint：`SHA256:PrCSdLI83TliacUL+qG8XoebJz4Jko6gww5ZFLpt92I`。
   - `restrict` 禁用 PTY、端口/agent/X11 forwarding 等；forced command 拒绝任意 shell。
7. 临时生成 `/root/.ssh/wfd_actions_bootstrap[.pub]`，0600，通过 SSH 管道读入进程内存后给 `gh secret set` 的 stdin；不显示内容、没有落本地私钥副本。
   - Secret 注册与一次 sshd 受限入口认证验证后，**两份 staging 文件都已删除**。
   - sshd 验证临时 known_hosts 写入既有 `shared/artifacts/wfd-ssh-validation-*` 0600，finally 删除；最终确认无残留。
8. **未创建** deploy.lock/releases.json 或其他成功状态，不伪造上线记录；锁和成功账本格式由本地受审脚本接管。

### GitHub：Ambiel127/whats-for-dinner

- 已存在 public 空仓库保持原样，main/default branch 仍无内容；没有 push、创建或改 visibility。
- Repository Secret：仅新增 `DEPLOY_SSH_KEY`，保存新生成的 Actions→VPS 私钥。没有复用或上传个人运维私钥，没有上传 GitHub CLI token。
- Repository Variables：仅新增且已通过 API 在内存中逐值核对：
  - `DEPLOY_HOST=106.12.130.25`
  - `DEPLOY_PORT=22`
  - `DEPLOY_USER=root`
  - `DEPLOY_KNOWN_HOSTS`：单行 `106.12.130.25 ssh-ed25519 <可信 VPS 公钥>`。
- VPS host key 来源为本机已有 `C:/Users/watone/.ssh/known_hosts`；`ssh-keygen -F 106.12.130.25` 读取后与 VPS `/etc/ssh/ssh_host_ed25519_key.pub` 匹配核对。
  - VPS host fingerprint：`SHA256:DMILlKpQNoEuvceBMlEpbI3lfYggRel0+Lg3WfBJG0M`。
- GitHub Deploy Key：title `wfd-vps-readonly-20261201`，**id `171694522`**，API 返回 `read_only=true`。
- GitHub 配置只输出名称、安全元数据和公开指纹，没有输出 Secret/private key/env/token/cookie。
- `gh variable set` 的 stdin 输入末尾换行被去除；known_hosts 变量内容已逐字匹配可信公钥单行，workflow 落文件应使用 `printf '%s\n'`。

## 验证结果与真实边界

- `bash -n shared/deploy-entry.sh` 通过。
- 11 个非法输入/参数用例 exit 64：空、main、39/41 位、40 位大写、尾随参数、换行、`;id`、`$(id)`、中间空格、外部位置参数。
- 合法 40 位小写 SHA 在稳定脚本未安装时 exit 69；没有触发部署。
- 新 Actions key 通过 VPS 本机 loopback sshd 认证并请求 `id`，返回 forced-entry 拒绝 exit 64；没有获得任意 shell。这证明授权行/密钥/forced command 可用，**不等于 GitHub runner 到 VPS 的公网连通性已验证**。
- 初次 loopback host 验证用 `/dev/stdin` 作为 known_hosts 失败：`No ED25519 host key is known for 106.12.130.25 and you have requested strict checking.`，发生在认证之前；没有重复失败认证。随后使用 root-only 临时 known_hosts 正常通过并删除，没有放宽主机验证。
- `git --git-dir=/opt/whats-for-dinner/repo.git ls-remote origin HEAD refs/heads/main` exit 0、无 refs，证明新只读 deploy key + pinned host + 仓库 SSH 读取可用。**没有 fetch 不存在的 main**，也没有测试写操作。
- 最后 GitHub Secret 名称为 `[DEPLOY_SSH_KEY]`，变量为上述四项，Deploy Key read_only=true。
- 最后确认 repo 无 refs、稳定 deploy.sh 不存在、Actions staging 私钥/公钥及临时 host 文件均不存在。

## 生产只读基线与初始化后对照

初始化前后以下容器 ID、镜像、运行状态与四个 volume 名均一致；app healthy。

| 项目 | 值 |
|---|---|
| app container ID | `02df0c6ae9a2817069e3a7117d50742b0bca37aa4fe08c00ce0e5eb8cfe7700e` |
| app image ID | `sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97` |
| Caddy container ID | `2cd67cb9aee15046a94a0c466134b6e20198adb04c96ec50e463f99e05071e69` |
| Caddy image ID | `sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424` |
| Compose project | `wfd-preview` |
| data volume | `wfd-preview_wfd-data` → `/data` in app |
| backups volume | `wfd-preview_wfd-backups` → `/backups` in app |
| Caddy data volume | `wfd-preview_wfd-caddy-data` → `/data` in Caddy |
| Caddy config volume | `wfd-preview_wfd-caddy-config` → `/config` in Caddy |
| current | `/opt/whats-for-dinner/releases/20261201T063244Z-snapshot` |
| snapshot Caddyfile SHA256 | `337d10021856e0af80fa5d953f387d6871fbeb4b372f6cda3c322e5703733ea3` |
| production env | `/opt/whats-for-dinner/shared/env/production.env`，0600，未读内容/未更改 |

活动 SQLite `/var/lib/docker/volumes/wfd-preview_wfd-data/_data/app.db` 两次只读查询结果相同：

| table | count |
|---|---:|
| consumption_event_items | 0 |
| consumption_events | 0 |
| ingredient_aliases | 0 |
| ingredients | 1 |
| inventory_items | 1 |
| recipe_ingredients | 3850 |
| recipe_steps | 3525 |
| recipes | 372 |
| schema_migrations | 6 |
| sessions | 3 |

- migration versions：`[1,2,3,4,5,6]`。
- 初始化前后 `PRAGMA integrity_check` 均为 `ok`。
- 未生成新备份/恢复；此前已有备份证据见 verified-vps-environment.md。此基线不替代实际发布前一致性备份门禁。
- 已确认可用：`/usr/bin/flock`、git、ssh、ssh-keygen、docker、curl、python3。
- 预检空间：total `211247489024` bytes，used `11528753152`，free `191005184000`（约 177.9 GiB）。
- 预检 RAM：MemTotal `3469172 kB`，MemAvailable `2613344 kB`；SwapTotal/Free 均 0。未执行构建压力测试，后续仍串行和 maxWorkers=1。

## 交接与阻塞项

1. **本阶段完成，但自动部署未完成。** GitHub 仓库仍空；不提交、不 push、不启动 Actions。等主会话完成受审本地代码与检查、取得提交批准。
2. 本地脚本必须使用：identity `/root/.ssh/wfd_github_readonly`、host file `/opt/whats-for-dinner/shared/github_known_hosts`、base `/opt/whats-for-dinner`、project `wfd-preview`、env `shared/env/production.env`。
3. 审查与测试通过后，主会话才能将稳定脚本安装为 root-owned 0700 `/opt/whats-for-dinner/shared/deploy.sh`；这里没有安装 draft，更没有调用候选脚本。
4. Actions SSH remote command 必须仅为 40 位小写 SHA；不能发送 `bash -s`、入口路径、`deploy <sha>` 或额外参数。forced command 已固定稳定 wrapper 路径。
5. 真实 runner 公网连接、Actions run、构建/备份/替换/回退/三版本保留仍未执行，不得据本记录声称已验收。生产未停机。
6. main 写权限可构建并运行生产代码；受限 key 不提供对受信 main 构建逻辑的强隔离。

## 撤销 / 清理命令（仅记录，未执行）

先撤销专用 Actions 授权行与 Secret，防止后续触发；再撤销仓库读 key。不要覆盖整份 authorized_keys，不能影响个人运维入口。

```bash
# GitHub：只撤销本任务配置。
gh secret delete DEPLOY_SSH_KEY --repo Ambiel127/whats-for-dinner
gh api --method DELETE repos/Ambiel127/whats-for-dinner/keys/171694522
for name in DEPLOY_HOST DEPLOY_PORT DEPLOY_USER DEPLOY_KNOWN_HOSTS; do
  gh variable delete "$name" --repo Ambiel127/whats-for-dinner
done
```

VPS 授权行精确匹配 restrict、forced path、comment 和新密钥 fingerprint 后删除，保留其余全部字节（命令需在后续明确撤销授权时执行）：

```bash
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no baidu-vps 'python3 -' <<'PY'
from pathlib import Path
import hashlib,base64
p=Path('/root/.ssh/authorized_keys')
lines=p.read_bytes().splitlines(keepends=True)
prefix=b'restrict,command="/opt/whats-for-dinner/shared/deploy-entry.sh" ssh-ed25519 '
removed=[]
for line in lines:
    if line.startswith(prefix) and line.rstrip().endswith(b' wfd-actions-deploy-20261201'):
        blob=line[len(prefix):].split()[0]
        fp=base64.b64encode(hashlib.sha256(base64.b64decode(blob)).digest()).decode().rstrip('=')
        assert fp=='PrCSdLI83TliacUL+qG8XoebJz4Jko6gww5ZFLpt92I'
        removed.append(line)
assert len(removed)==1
p.write_bytes(b''.join(line for line in lines if line not in removed))
print('Removed only the dedicated Actions line; other access preserved.')
PY
```

确认 Secret/授权行/Deploy Key 已撤销后，可由维护者删除本任务专用远端文件（不删除 repo/release 审计记录，不动 env/卷/current/Caddy）：

```bash
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no baidu-vps \
  'rm -- /root/.ssh/wfd_github_readonly /root/.ssh/wfd_github_readonly.pub /opt/whats-for-dinner/shared/github_known_hosts /opt/whats-for-dinner/shared/deploy-entry.sh'
```

Actions staging 文件已清理，无需再次删除。repo.git 与追加规范可保留作为审计信息；若决定移除目录/调整规则，另行确认路径与状态后处理，绝不顺手清理 source snapshot、数据/备份/证书卷。
