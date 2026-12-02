# 首次真实 Actions 失败与 mount 输出修复（2026-12-02）

## 当前结论与权限边界

- 首次真实运行 **失败，自动部署尚未验收**：https://github.com/Ambiel127/whats-for-dinner/actions/runs/46785379841 ，head `eb2ad3747471af1bf34871fdfe334e319dc5b84a`。
- 用户 `m05512` 已批准原两组 commit/push（由主会话交接，本子会话不重构原审批原文）；已推送 `093c9c343321c8d1cceb3f37f188b87e135f7f72`（M4 修正）和 `eb2ad3747471af1bf34871fdfe334e319dc5b84a`（自动部署）。本轮 `git log` 核对两个完整 SHA，GitHub branch main API 返回后一个 SHA。
- 原稳定脚本已安装为 `/opt/whats-for-dinner/shared/deploy.sh`，root:root **0700**，SHA256 `e398200f9edf439a92ad2732903e20a551481f5f04bcc06611d2d29d565b6b6c`。旧文档中的“未安装/未推送/未运行 Actions”是此前阶段的历史状态，不再代表现状。
- 本轮仅本地修复/验证与定向只读 gh/SSH 取证；不 commit/push、不安装或调用远端 deploy、不修改服务配置、不执行 build/backup/stop/rm/up、不写生产 env/卷/数据。本补丁提交及稳定脚本升级仍须主会话展示并取得用户新确认，原审批不自动涵盖新修正。
- 已加载 web-access；按本轮明确许可使用 SSH/gh 运维 CLI，没有启动浏览器。SSH 启用 BatchMode、StrictHostKeyChecking、UpdateHostKeys=no、有限超时；只读定向 inspect 的安全字段与 mount 模板输出，不输出完整 inspect/config/env、私钥或 Cookie。

## 真实门禁与失败阶段

`gh run view ... --json url,headSha,status,conclusion,jobs` 和定向日志核对：

| 步骤 | 真实结果 |
|---|---|
| checkout / setup-node | success |
| npm ci | success；18 vulnerabilities：1 low / 14 moderate / 2 high / 1 critical |
| typecheck / lint | success |
| 默认时限 `npm test -- --maxWorkers=1` | success；23 test files / 289 tests passed |
| live build | success |
| Isolated deployment protocol tests（含 Bash 语法/套件/示例 Compose config） | success |
| Deploy precise SHA via restricted SSH | failure，exit 1 |
| Independent public HTTPS checks | skipped |

漏洞为既存且在本任务依赖升级排除范围内，不运行 audit fix、不改依赖。旧 Windows 默认测试 288/289 与延长时限重跑仍是历史记录，但不能继续将其写作当前 Actions 默认门禁未通过。

真实日志：

```text
2026-12-02T01:16:43.8205438Z  * [new branch]      main       -> origin/main
2026-12-02T01:16:43.9310485Z [deploy eb2ad3747471af1bf34871fdfe334e319dc5b84a fetch] Unexpected persistent mounts; refusing empty/replacement volumes
2026-12-02T01:16:43.9314479Z [deploy eb2ad3747471af1bf34871fdfe334e319dc5b84a fetch] FAILED; successful state/current retained. Inspect app health; no automatic image/database rollback.
2026-12-02T01:16:43.9353356Z ##[error]Process completed with exit code 1.
```

因此 runner→VPS 受限 SSH、VPS→GitHub fetch 已真实经过；失败在 `phase=fetch` 的 `check_resources`，未进入 build/backup/stop/remove/up，不能称为构建失败、备份失败或部署成功。

## 只读字节实证与根因

`2026-12-02T01:20:11Z` 通过远端 Python subprocess 直接捕获**同一模板**的 Docker stdout bytes（模板里的 `\n` 是 Go 字符串转义，不是 Python 插入的字面换行）：

```python
fmt = r'{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}}:{{.Destination}}{{"\n"}}{{end}}{{end}}'
raw = subprocess.check_output(['docker', 'inspect', '--format', fmt, container])
```

真实输出 repr：

```text
app (61 bytes): b'wfd-preview_wfd-data:/data\nwfd-preview_wfd-backups:/backups\n\n'
caddy (71 bytes): b'wfd-preview_wfd-caddy-data:/data\nwfd-preview_wfd-caddy-config:/config\n\n'
```

四个卷名/目标路径全部正确。末尾分别是 `70730a0a` / `69670a0a`：模板每行 LF 后，Docker CLI 另加 LF。旧 `inspect ... | sort` 在 Bash 捕获之前排序，结果变为：

```text
app: b'\nwfd-preview_wfd-backups:/backups\nwfd-preview_wfd-data:/data\n'
caddy: b'\nwfd-preview_wfd-caddy-config:/config\nwfd-preview_wfd-caddy-data:/data\n'
```

Bash 命令替换去掉尾部 LF，却保留已排到首部的 LF；expected 来自 `printf '%s\n' ... | sort`，没有额外空行。两次对照均不相等；只读诊断中移除空行后与 expected 相等，证实是输出 framing，而不是新空卷、错 project 或持久卷丢失。**修复没有采用过滤全部空行**，避免掩盖内部异常。

旧 fake Docker 用 `print('\n'.join(names))`，只输出一个尾部 LF，没有模拟模板尾 LF + CLI LF；所以此前 31/31 静态隔离结论遗漏了真实 CLI 边界。首先仅更新 fake 并加入真实 shape 回归，用未修复脚本运行：在新 shape 用例以同一错误失败、exit 1（red）。

## 最小修复与防退化

- `scripts/deploy.sh`：拆开捕获与排序。先 `mounts=$(inspect ...)`，由命令替换移除尾 LF；再 `mounts=$(printf '%s\n' "$mounts" | sort)`。Docker inspect 自身失败直接非零退出，不用宽泛过滤、sort -u、跳过检查或创建替代卷。四卷名/目标严格比较、volume labels、project/service/network 检查均保留。
- `scripts/deploy.test.sh`：所有正常 fake mount 默认输出与真实 Docker 一样的双 LF；断言 app 61/Caddy 71 字节，证明旧排序会出现首空行，并跑完整发布路径。增加 app/Caddy 错卷、缺卷、多卷、重复卷、错目标、inspect 失败和嵌入空行的拒绝用例，断言 build/stop/rm/up 未发生、current/成功账本/镜像清理不变。
- `DEPLOYMENT.md`：0750 → 0700，明确本次 root-only；解释 mount 报错的诊断边界和不能绕过校验，以及提交不会自动升级稳定脚本。
- `.trellis/spec/backend/quality-guidelines.md`：在既有 SHA-pinned single-instance deployment 场景补充 CLI framing、捕获再排序、fake 字节保真和 fail-closed 回归契约；没有新增无依据的 deployment spec 或模板副本。
- `implement.md` / `implementation-verification.md`：更新执行事实，保留历史静态验证边界，以本真实失败证据为最新结论。

## 本轮验证

- WSL **Ubuntu** / Linux，Python 3.10.12，真实 flock，Node 22 `node.exe` 执行嵌入备份 JS stub：`bash -n scripts/deploy.sh scripts/deploy.test.sh` + `WFD_TEST_NODE=node.exe bash scripts/deploy.test.sh` → **45/45，exit 0**。
- Git/Docker/curl 均为 fake，临时 base；本轮没有真实发布、数据库备份/恢复或生产容器替换。45/45 不能替代修复后真实 Actions。
- `npm run typecheck` / `npm run lint` → exit 0（本轮 Windows）；`git diff --check` → exit 0。
- shellcheck/actionlint 未安装/未运行。本轮未重新跑全量业务测试/npm ci/build；首 run 已真实通过这些门禁，不冒称修正版已在 Actions 验证。
- 本地修正版 `scripts/deploy.sh` SHA256：**`57e8baa0b9cefd4dde0957ee6c9adf6ad918bb001697406df3466b11ca3fd7fa`**。旧远端脚本仍为 `e398200f...`；本轮未安装。

## 远端未停服务对照与剩余验收

`2026-12-02T01:19Z` 至 `01:23:57Z` 的只读复核：

| 项目 | 结果 |
|---|---|
| app ID | `02df0c6ae9a2817069e3a7117d50742b0bca37aa4fe08c00ce0e5eb8cfe7700e`（与初始化基线一致） |
| app image | `sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97`；running / healthy |
| Caddy ID | `2cd67cb9aee15046a94a0c466134b6e20198adb04c96ec50e463f99e05071e69`（与基线一致） |
| Caddy image | `sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424`；running |
| current | `/opt/whats-for-dinner/releases/20261201T063244Z-snapshot` |
| `shared/successful.tsv` | 不存在；无新成功记录 |
| `releases/git-eb2ad3747471af1bf34871fdfe334e319dc5b84a` | 不存在；尚未进入源码导出/build |
| stable deploy.sh | uid/gid 0/0、0700、旧 hash 不变 |

本轮未重查活动数据库或读取生产 env，不能把 ID 不变表述成重新完成数据库完整性/备份恢复验收。未访问公网补验来冒充被 skipped 的独立 HTTPS step。

剩余：主会话审查本补丁，展示 Conventional Commit 建议并取得用户新确认；另经批准由管理员安装受审稳定脚本并核对 hash，再以新的 main 精确 SHA 触发真实 Actions。旧 run head 不应冒充新修正版；没有更新稳定入口前单纯重跑仍有同一 bug。继续验证 Docker build、旧 app 一致性备份、stop/rm/up、健康/HTTPS、Caddy/四卷/数据保留和成功账本；任务保持 in_progress，不归档。经验库由主会话按既有流程决定是否记录，本子会话未写 lessons。
