# GitHub 与 VPS 网络核实（只读，2026-12-01）

## 仓库已存在，不需要创建

执行：

```text
gh repo view Ambiel127/whats-for-dinner --json nameWithOwner,isPrivate,defaultBranchRef,url
```

结果：

- nameWithOwner：`Ambiel127/whats-for-dinner`
- isPrivate：false（公开）
- url：`https://github.com/Ambiel127/whats-for-dinner`
- defaultBranchRef.name：空字符串。
- `gh api repos/Ambiel127/whats-for-dinner/branches` 定向结果 branch_count=0。
- VPS `git ls-remote https://github.com/Ambiel127/whats-for-dinner.git HEAD refs/heads/main`：exit 0，stdout/stderr 均为空。

这些证据共同支持仓库当前没有可见分支，尚无 main 可部署；不能把空 defaultBranchRef 当成不存在仓库。本轮未创建仓库、未 push/fetch、未设置默认分支。

## Secrets 与 Deploy keys

仅查询名称与安全元数据：

```text
gh secret list --repo Ambiel127/whats-for-dinner --json name --jq '{count:length,names:[.[].name]}'
gh api repos/Ambiel127/whats-for-dinner/keys --jq '{count:length,keys:[.[] | {title,read_only}]}'
```

- repository Secrets：count=0，names=[]。
- repository Deploy keys：count=0，keys=[]。
- 未输出任何公钥、私钥或 Secret 值；未生成/注册密钥。
- 不据此断言组织/Environment secrets、GitHub variables 或所有其他认证方式均不存在；本轮只查了明确要求的 repo 接口。

## VPS → GitHub

通过远端 Python socket.create_connection，单项 6 秒超时，只做 TCP 建连：

| 目标 | 结果 |
| --- | --- |
| github.com:22 | OK，约 0.09 秒 |
| github.com:443 | OK，约 0.09 秒 |
| ssh.github.com:443 | OK，约 0.10 秒 |

SSH Git 测试：

```text
git ls-remote git@github.com:Ambiel127/whats-for-dinner.git HEAD refs/heads/main
```

环境约束：`GIT_TERMINAL_PROMPT=0`；SSH BatchMode=yes、StrictHostKeyChecking=yes、UpdateHostKeys=no、ConnectTimeout=7、ConnectionAttempts=1；整体 subprocess timeout=20 秒。

结果 exit 128，关键错误：

```text
No ED25519 host key is known for github.com and you have requested strict checking.
Host key verification failed.
fatal: Could not read from remote repository.
```

结论：TCP 网络不是当前阻碍；VPS 对 github.com 缺少可用的可信主机密钥记录。失败发生在认证之前，**尚未验证 VPS 的仓库 SSH 读权限**，不能称为 Deploy key 无权限或不存在私钥。

HTTPS 对照测试以 20 秒总超时执行，并明确 credential.helper 为空、http.extraHeader 为空、http.sslVerify=true、禁止交互；exit 0，无引用。它验证 VPS 的 Git HTTPS 路径可用，但不是 SSH 认证已打通。

## 后续需要主 Agent 规划、获批后执行的配置

- 独立 Actions→VPS 部署私钥，与 VPS→GitHub 只读 deploy key 分离。
- VPS GitHub host key 必须与可信官方公布值核验后固定；不允许直接信任未经验证的 ssh-keyscan 结果，不允许 StrictHostKeyChecking=no/accept-new 绕过。
- Actions 也必须固定 VPS host key，使用非交互和有限连接超时；不要把本机现有运维私钥复用到仓库 Secret。
- 仓库公开，HTTPS 匿名 fetch 在技术上可用，但 PRD 已要求专用只读密钥职责分离，不能擅自用匿名拉取替代最终约定。
- 本轮没有验证 GitHub Actions 运行资格/额度、runner 出站到 VPS SSH、仓库管理员配置权限、Environment policies 或真实 Actions deploy。没有运行记录可以宣称自动发布已通。
