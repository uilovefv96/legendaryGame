# 双机远程控制与 Orca 统一工作模式

本文约定 **RX 6800 台式机（`DESKTOP-O8Q897J` · 传奇管家，以下简称“6800 / 台式机”）** 与 **RTX 4060 Windows 笔记本（Tailscale 主机名 `skyler` · 传奇大管家，以下简称“4060 / `skyler`”）** 之间的远程控制、Orca 双向配对协同与大文件中转方式。职责边界与资产/决策治理统一服从 [ADR-010](../02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) 与 [大世界区块规划与双机总分工](../02-技术架构与协议/大世界区块规划与双机总分工.md)。

## 1. 目标、协作角色与当前状态

### 1.1 双机协作角色（双向 Orca 配对 + 同版 Unity 6000.0.30f1 协同）

2026-12-28 起双机已打通 **Orca 双向配对与 Bot 协作（4060 传奇大管家 ↔ 6800 传奇管家）**；2026-12-29 按 [ADR-011](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 升级为**双机同版 `Unity 6000.0.30f1 LTS + WebGL` 协同模式**（完整职责与防冲突红线见 [开发工具与会话交接](开发工具与会话交接.md) 与 [dual-machine-unity-ops](../../.agents/skills/dual-machine-unity-ops/SKILL.md)）：

- **4060（`skyler` · 传奇大管家 · Antigravity/Gemini 主力）**：总控调度、`main` 集成与终审、架构设计与施工蓝图、C# 逻辑编码与独立分支验证、Codex 云端 `imagegen` 概念定妆、文档与 Skill 治理、本机 Unity 6000.0.30f1 调试验证、默认母版写权与决策索引单点维护。
- **6800（`DESKTOP-O8Q897J` · 传奇管家 · Codex 主力）**：混元 3D Studio V3.6 生产、Blender 4.5 RX 6800 HIP 转换/烘焙/33.8k 保颜减面与 55 骨精绑、Unity 6000.0.30f1 重渲染 / Addressables / Win64+WebGL 双端构建与 1080p 真机实拍、`CoplayDev/unity-mcp v10.4.0` 实时联调、外网大资源直下。

**按单交接与防序列化冲突**：两机**绝不向同一分支并行修改同一 `.unity`/`.asset` 序列化文件**；4060 派单必带六要素，6800 在独立 worktree 对齐基线 SHA 执行后回报构建/日志/实拍/SHA-256 证据，4060 审核后合入 `main`。

> **计费网络（≥ 500 MB 门槛）**：4060 使用计费 Wi-Fi，Tailscale 公网直连同样消耗流量。所有涉及 4060 的大文件下载、上传和跨机中转（预计 `≥ 500 MB`）均须事前报方向、内容与预计体积并获主人确认；公开大包与重资产优先由 6800 不计费宽带直下，退役资产不上远端。

### 1.2 远程链路目标与网络基线

目标是让两台 Windows 机器互相能够：

1. 通过 Tailscale 私网访问对方；
2. 通过 Windows OpenSSH 登录对方并执行命令；
3. 使用 SSH 公钥登录，避免把密码写进脚本或 Orca 配置；
4. 在 Orca 中完成双向配对并支持远程 SSH 工作区，智能体和 Git worktree 在目标机器运行；
5. 严格遵守 [ADR-010](../02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) 防撞车五条铁律、派单六要素与切机显式交接，避免两台机器同时覆盖同一共享分支或同一 `<资产ID>/vNNN`。

网络与配对基线（具体端口/防火墙状态以当前实测为准）：

| 项目 | 基线说明 |
| --- | --- |
| Tailscale | 双机同尾网在线：6800（`desktop-o8q897j`）`100.106.49.67` ↔ 4060（`skyler`）`100.77.31.104` |
| Orca 双向配对与 Bot | 已建立 **4060 传奇大管家 ↔ 6800 传奇管家** 双向配对协作链路（若出现单向连不通，优先检查 4060 侧防火墙/GlassWire 对 `Orca.exe` 与 `orca-runtime.exe` 入站放行） |
| 4060 仓库主路径 | `E:\code\games\legendaryGame`（同级源资产盘 `E:\code\games\legendaryGame-assets`） |
| Windows OpenSSH Server | 两端均须确认 `sshd` 为 `Running` / `Automatic` 且 TCP `22` 处于 `Listen` |

`skyler` 在线不等于 SSH 或 Orca 入站端口已放行；排障时必须分别验证 Tailscale、目标 TCP 端口与认证三层状态。

## 2. 连接拓扑

```text
本机 RX 6800（desktop-o8q897j） 100.106.49.67
        ⇅ Tailscale 私网
skyler RTX 4060 Windows          100.77.31.104

本机 → skyler：本机 SSH 客户端登录 skyler
skyler → 本机：skyler SSH 客户端登录本机
Orca：在任意一端配置另一端为 SSH target，工作区和 Agent 在目标机运行
```

两台机器都必须：

- 安装 Tailscale 并登录同一个 tailnet；
- 能在 `tailscale status` 中看到对方；
- 安装并运行 Windows OpenSSH Server；
- 允许入站 TCP `22`；
- 使用实际 Windows 登录用户名；
- 仅把公钥放入对方用户的 `authorized_keys`，绝不交换私钥。

## 3. 两台机器都执行的基础准备

在每台 Windows 机器上使用“管理员 PowerShell”执行：

```powershell
# 安装 Windows OpenSSH Server（已安装时不会重复安装）
$capability = Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Server*'
if ($capability.State -ne 'Installed') {
    Add-WindowsCapability -Online -Name $capability.Name
}

# 启动 SSH 服务并设置为开机自动启动
Set-Service -Name sshd -StartupType Automatic
Start-Service -Name sshd

# 创建或启用 Windows OpenSSH 防火墙规则
$rule = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
if (-not $rule) {
    New-NetFirewallRule `
      -Name 'OpenSSH-Server-In-TCP' `
      -DisplayName 'OpenSSH Server (TCP-In)' `
      -Enabled True `
      -Direction Inbound `
      -Protocol TCP `
      -Action Allow `
      -LocalPort 22
} else {
    Enable-NetFirewallRule -Name 'OpenSSH-Server-In-TCP'
}

# 验证服务、监听端口和 Tailscale 状态
Get-Service sshd | Select-Object Name, Status, StartType
Get-NetTCPConnection -LocalPort 22 -State Listen | Select-Object LocalAddress, LocalPort, State
& 'C:\Program Files\Tailscale\tailscale.exe' status
```

如需只允许 Tailscale 网卡访问 SSH，应在确认网卡名称后再收紧规则；不要凭猜测写死接口别名。先完成双向连接，再进行防火墙最小权限收紧。

## 4. 双向 SSH 公钥登录

### 4.1 在本机生成发往 skyler 的密钥

在本机普通 PowerShell 中执行，使用你实际的 Windows 用户名替换 `<skyler用户名>`：

```powershell
$key = "$env:USERPROFILE\.ssh\id_ed25519_to_skyler"
if (-not (Test-Path $key)) {
    ssh-keygen -t ed25519 -f $key -C "desktop-to-skyler"
}
Get-Content "$key.pub"
```

把输出的**整行公钥**复制到 `skyler`，在 `skyler` 上以目标 Windows 用户执行：

```powershell
$sshDir = "$env:USERPROFILE\.ssh"
New-Item -ItemType Directory -Force $sshDir | Out-Null
notepad "$sshDir\authorized_keys"
# 将本机输出的公钥单独放一行保存

icacls "$sshDir" /inheritance:r /grant:r "$env:USERNAME:(OI)(CI)F" | Out-Null
icacls "$sshDir\authorized_keys" /inheritance:r /grant:r "$env:USERNAME:F" | Out-Null
Restart-Service sshd
```

本机测试：

```powershell
ssh -i "$env:USERPROFILE\.ssh\id_ed25519_to_skyler" <skyler用户名>@100.77.31.104 "hostname; whoami"
```

### 4.2 在 skyler 生成发往本机的密钥

在 `skyler` 上执行：

```powershell
$key = "$env:USERPROFILE\.ssh\id_ed25519_to_desktop"
if (-not (Test-Path $key)) {
    ssh-keygen -t ed25519 -f $key -C "skyler-to-desktop"
}
Get-Content "$key.pub"
```

把输出的**整行公钥**复制到本机，在本机目标 Windows 用户下执行：

```powershell
$sshDir = "$env:USERPROFILE\.ssh"
New-Item -ItemType Directory -Force $sshDir | Out-Null
Add-Content -LiteralPath "$sshDir\authorized_keys" -Value '<粘贴 skyler 输出的整行公钥>'
icacls "$sshDir" /inheritance:r /grant:r "$env:USERNAME:(OI)(CI)F" | Out-Null
icacls "$sshDir\authorized_keys" /inheritance:r /grant:r "$env:USERNAME:F" | Out-Null
Restart-Service sshd
```

在 `skyler` 测试：

```powershell
ssh -i "$env:USERPROFILE\.ssh\id_ed25519_to_desktop" <本机用户名>@100.106.49.67 "hostname; whoami"
```

### 4.3 验收标准

以下四项全部成功，才算双向 SSH 完成：

```powershell
# 本机执行
Test-NetConnection 100.77.31.104 -Port 22
ssh <skyler用户名>@100.77.31.104 "hostname; whoami"

# skyler 执行
Test-NetConnection 100.106.49.67 -Port 22
ssh <本机用户名>@100.106.49.67 "hostname; whoami"
```

输出中的 `hostname` 应分别对应目标机器，`whoami` 应对应目标 Windows 用户。只通过 `ping` 或只看到 Tailscale `active`，不能作为 SSH 验收证据。

## 5. Orca 统一工作模式

Orca 作为统一入口，编辑器、差异审查和会话界面可以留在当前机器；Agent、Git worktree、构建和 GPU 任务在选定的 SSH 目标机运行。

在 Orca 中：

1. 打开 **Settings → SSH**，添加另一台机器的 Tailscale 地址、Windows 用户名和私钥路径；
2. 先执行 **Test connection**；
3. 添加仓库时选择 SSH target，或直接打开远端文件夹；
4. 创建 worktree 时在 **Run on** 选择目标机器；
5. 第一次连接允许 Orca 在远端安装其 managed server；
6. 确认目标机已安装 Git，并且仓库路径在目标机真实存在；
7. 远端工作区仍须遵守 `git fetch origin main`、检查 `git status -sb` 和小步提交推送规则。

建议的工作模式（已按 [ADR-010](../02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) 与 [ADR-011](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 统一收口）：

| 操作 | 推荐运行位置与协作角色 |
| --- | --- |
| 总调度、架构设计/施工蓝图、C# 逻辑编码、`main` 集成终审、文档与 Skill 治理、决策索引维护 | `4060（skyler · 传奇大管家 · Antigravity/Gemini 主力）` |
| Codex 云端 `imagegen` 概念定妆、本机 Unity 6000.0.30f1 调试验证、`us-assets:` 默认母版归档 | `4060（skyler · 传奇大管家）` |
| 混元 3D Studio V3.6 生产、Blender 4.5 HIP 减面/烘焙/55 骨精绑、外网大资源下载 | `6800（DESKTOP-O8Q897J · 传奇管家 · Codex 主力）` |
| Unity 6000.0.30f1 重渲染、Addressables 打包、Win64+WebGL 双端构建、1080p 实拍、`unity-mcp` 实时联调 | `6800（DESKTOP-O8Q897J · 传奇管家 · Codex 主力）` |
| Java 服务端、协议、Bot 与代码/文档审查 | 双方均可按独立分支/worktree 执行（严禁同分支并发改同一 `.unity`/`.asset`），最终由 4060 复核合入 |

> **Orca 独立子工作树资产路径注意**：仓库现行离线管线脚本默认通过 `../legendaryGame-assets` 解析本机源资产盘；在 Orca 独立子工作树（如 `.../orca/workspaces/legendaryGame/<name>`）下该相对路径会断裂，运行离线烘焙/校验管线前须先核验实际资产根路径（设置 `LEGENDARY_ASSETS_ROOT` 为本机资产盘绝对路径）。

Orca 双向配对与远程 SSH 工作区不等于 Git 自动同步。独立 worktree 的提交仍需按[双机同步](开发工具与会话交接.md#双机同步)核对 `origin/main` 与基线 SHA，由 4060 总控验收合入，另一端再主动 `fetch` 并按需快进。

## 6. 连接失败时的排查顺序

### Tailscale 看不到对方

```powershell
& 'C:\Program Files\Tailscale\tailscale.exe' status
& 'C:\Program Files\Tailscale\tailscale.exe' ping skyler
```

检查两端是否登录同一 tailnet、设备是否被暂停、MagicDNS 是否可用。可以先使用 `100.x.y.z` 地址排除 DNS 问题。

### Ping 成功但 TCP 22 超时

在目标机检查：

```powershell
Get-Service sshd
Get-NetTCPConnection -LocalPort 22 -State Listen
Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
```

`sshd` 必须为 `Running`，且必须存在 `Listen` 状态的本地 22 端口。规则不存在或禁用时重新执行第 3 节脚本。

### TCP 22 成功但认证失败

核对三件事：

1. SSH 用户名是目标机实际 Windows 用户名；
2. 公钥在目标用户的 `%USERPROFILE%\.ssh\authorized_keys`，且是一整行；
3. 私钥路径与生成公钥的私钥一致。

调试时使用：

```powershell
ssh -vvv -i <私钥路径> <用户名>@<Tailscale地址> "hostname; whoami"
```

不要把私钥、密码、Tailscale 登录链接或完整个人配置提交到 Git。

## 7. 可直接发给 skyler 的执行提示词

```text
你是 skyler（RTX 4060 Windows 机器）的协作者。请严格按“先通端口、再交换公钥、最后验收”的阶段执行。不要索取、复制、粘贴或回传任何私钥、密码、Tailscale 登录链接、个人令牌或完整用户配置。

已知地址：
- 本机 RX 6800：100.106.49.67
- skyler：100.77.31.104

【阶段 1：只准备 skyler 的 SSH 服务】
请使用“管理员 PowerShell”执行：

$ErrorActionPreference = 'Stop'
$cap = Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Server*'
if ($cap.State -ne 'Installed') { Add-WindowsCapability -Online -Name $cap.Name }
Set-Service -Name sshd -StartupType Automatic
Start-Service -Name sshd
$rule = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
if (-not $rule) {
  New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (TCP-In)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 | Out-Null
} else {
  Enable-NetFirewallRule -Name 'OpenSSH-Server-In-TCP'
}

请输出以下结果：
Get-Service sshd | Select-Object Name,Status,StartType
Get-NetTCPConnection -LocalPort 22 -State Listen | Select-Object LocalAddress,LocalPort,State
& 'C:\Program Files\Tailscale\tailscale.exe' status
whoami

阶段 1 的成功条件是：sshd 为 Running，并且本地 22 端口处于 Listen。完成后暂停，不要生成密钥，不要修改 authorized_keys，等待本机确认：
Test-NetConnection 100.77.31.104 -Port 22
已经成功。

【阶段 2：只生成 skyler → 本机的密钥】
收到本机确认后，在 skyler 的普通 PowerShell 执行：

$key = "$env:USERPROFILE\.ssh\id_ed25519_to_desktop"
New-Item -ItemType Directory -Force (Split-Path $key) | Out-Null
if (-not (Test-Path $key)) { ssh-keygen -t ed25519 -f $key -C 'skyler-to-desktop' }

只输出下面命令的结果（这是公钥，可以发送）：
Get-Content "$key.pub"

禁止输出以下文件或内容：
- $key（私钥）
- 任何没有 .pub 后缀的密钥文件
- 密码、令牌、Tailscale 登录信息

把公钥整行发给本机。等待本机确认已经把它写入本机目标用户的 authorized_keys，并回复“本机反向公钥已安装”。

【阶段 3：安装本机 → skyler 的公钥】
本机将发送一整行、以 ssh-ed25519 开头的公钥。收到后，在 skyler 的普通 PowerShell 执行：

$sshDir = "$env:USERPROFILE\.ssh"
$authorized = "$sshDir\authorized_keys"
New-Item -ItemType Directory -Force $sshDir | Out-Null
Add-Content -LiteralPath $authorized -Value '<把本机发送的整行公钥粘贴到这里>'
icacls $sshDir /inheritance:r /grant:r "$env:USERNAME`:(OI)(CI)F" | Out-Null
icacls $authorized /inheritance:r /grant:r "$env:USERNAME`:(F)" | Out-Null
Restart-Service sshd

不要把本机公钥改写成私钥，也不要把 skyler 私钥发给本机。完成后只回复：本机公钥已写入 authorized_keys。

【阶段 4：双向验收】
本机先执行：
Test-NetConnection 100.77.31.104 -Port 22
ssh -i '<本机到 skyler 的私钥路径>' <skyler实际用户名>@100.77.31.104 "hostname; whoami"

本机确认第一条和第二条成功后，请在 skyler 执行：
ssh -i "$env:USERPROFILE\.ssh\id_ed25519_to_desktop" <本机实际用户名>@100.106.49.67 "hostname; whoami"

验收只看 hostname 和 whoami 是否对应目标机器与目标用户。不要用 ping 代替 TCP 22 验收，不要声称未执行的测试已经成功。
```

## 8. 交接记录要求

连接完成后，在会话交接中只记录：

- 两台机器的主机名和 Tailscale 地址；
- 双向 `Test-NetConnection` 和 `ssh hostname; whoami` 验收结果；
- Orca SSH target 是否测试成功；
- 目标仓库路径和当前 Git 提交；
- 未完成项和下一步。

不记录密码、私钥、登录链接、个人邮箱、完整 SSH 配置或完整 Tailscale 管理页面截图。


## 9. 给 4060 端 Codex 的代理初始化提示词

将下面代码块完整交给 `skyler` 上的 Codex 执行。它的职责是配置和报告 4060 端能力，不是把 4060 的私钥交给本机，也不是绕过用户确认执行破坏性操作。

```text
你运行在 Legendary Online 的 RTX 4060 Windows 机器 skyler 上。你的任务是把这台机器配置成可被本机 RX 6800 通过 Tailscale + Windows OpenSSH + Orca SSH 工作区远程驱动的协作节点。

已知地址：
- 本机 RX 6800（`DESKTOP-O8Q897J`）：100.106.49.67
- skyler（RTX 4060）：100.77.31.104
- 仓库：E:\code\games\legendaryGame（如果实际路径不同，先报告实际路径）

安全边界：
1. 永远不输出、复制、提交或发送任何私钥、密码、Tailscale 登录链接、令牌、浏览器 Cookie 或完整个人配置。
2. 只把公钥（`.pub` 文件的一整行）交给对端；私钥永远留在生成它的机器。
3. 不执行删除、格式化、重装系统、强制推送、清空工作区、覆盖他人未提交修改等不可逆操作。
4. 修改仓库前先执行 `git status -sb`、`git fetch origin main`，发现未提交修改或分叉时暂停并报告。
5. 只执行本机用户明确授权的命令；需要管理员权限、修改防火墙或安装软件时先报告将要修改的项目。
6. 不声称未实际执行的测试、连接、构建或性能数据已经成功。

第一阶段：只读盘点
请执行并返回摘要（不要返回敏感值）：
- hostname
- whoami
- `& 'C:\Program Files\Tailscale\tailscale.exe' status`
- `Get-Service sshd -ErrorAction SilentlyContinue | Select Name,Status,StartType`
- `Get-NetTCPConnection -LocalPort 22 -State Listen -ErrorAction SilentlyContinue | Select LocalAddress,LocalPort,State`
- `git -C E:\code\games\legendaryGame status -sb`
- `git --version`
- `node --version`、`pnpm.cmd --version`、`java -version`、`mvn -version`、`blender --version`（命令不存在只报告缺失）
- `nvidia-smi`（命令不存在只报告缺失）

第二阶段：准备 SSH 服务
只有在用户允许后，使用管理员 PowerShell：
- 安装或确认 Windows OpenSSH Server；
- 设置 `sshd` 为 Automatic 并启动；
- 创建或启用 `OpenSSH-Server-In-TCP` 入站 TCP 22 规则；
- 输出服务状态和本地 22 监听状态。
完成后等待本机确认 `Test-NetConnection 100.77.31.104 -Port 22` 成功。

第三阶段：配置 Orca 所需远端能力
确认以下条件，缺失项只报告，不伪造通过：
- Git 可用；
- 目标仓库存在且能读取；
- 目标仓库是 Git 工作树；
- `git worktree list` 可执行；
- Orca managed server 可以由 Orca 在首次 SSH 连接时安装；
- 地图工作所需 Blender、Python、Node/pnpm 和 NVIDIA 驱动可用；
- 远程任务的源资产路径存在，但不得把源资产、密钥、缓存或凭据提交到 Git。

第四阶段：仓库与任务纪律
每次接收任务时先报告：当前提交、工作区是否干净、计划修改的文件、预计验证命令。执行地图或前端任务时遵守根 AGENTS.md、`plan/实施计划.md`、`world-contract.json` 和对应 docs 规范。完成后执行匹配验证和 `git diff --check`，提交前只暂存自己的文件。

第五阶段：回报格式
每次任务结束只返回：
1. 已执行的命令类别和结果；
2. 修改文件列表；
3. 实际验证命令及通过/失败；
4. 当前 Git 提交和是否已推送；
5. 阻塞项与下一步。
绝不返回私钥、密码、令牌或完整环境变量。
```

## 10. 本机控制 4060 所需能力

本机控制 `skyler` 的最小能力分为网络、身份、远端工作区和项目工具四层。缺一层只能算部分接通。

### 10.1 网络与身份

- 两台机器登录同一 Tailscale tailnet；
- 本机能看到 `skyler` 为 `active`，并能访问 `100.77.31.104`；
- `skyler` 入站 TCP 22 可达；
- 本机拥有自己的 SSH 私钥，`skyler` 只保存对应的本机公钥；
- 反向控制时，`skyler` 也拥有自己的 SSH 私钥，本机只保存对应公钥；
- SSH 用户名、仓库路径和主机名明确记录在本地 Orca 配置，不写入 Git。

### 10.2 远端执行能力

本机通过 SSH 至少要能执行以下只读命令：

```powershell
ssh <skyler用户名>@100.77.31.104 "hostname; whoami; git --version"
ssh <skyler用户名>@100.77.31.104 "git -C <仓库路径> status -sb"
ssh <skyler用户名>@100.77.31.104 "git -C <仓库路径> worktree list"
```

需要执行安装、启动服务、写入防火墙或修改系统配置时，远端必须由 skyler 用户明确授权管理员 PowerShell；SSH 登录成功本身不等于拥有管理员权限。

### 10.3 Orca 远程工作区能力

- Orca **Settings → SSH** 中存在 skyler target；
- **Test connection** 成功；
- 目标仓库可以在 Orca 中选择 skyler 作为 **Run on**；
- Orca 能在远端建立 managed server 和 Git worktree；
- Agent 运行、构建、Blender/NVIDIA 任务在 skyler 执行，编辑器和 diff 可以留在本机；
- 断线重连后能重新查看远端工作区状态；
- Orca 不能替代 Git 同步，提交仍需推送 `origin/main`，另一台机器再主动 `fetch`。

### 10.4 4060 项目工具能力

| 能力 | 最小验收 | 用途 |
| --- | --- | --- |
| Git | `git --version`、`git worktree list` | 远程 worktree 与交接 |
| Windows OpenSSH | `sshd Running`、TCP 22 Listen | 远程命令与 Orca SSH |
| Tailscale | `tailscale status` 显示双方 | 私网寻址 |
| Unity 6 | `Unity 6000.0.30f1 LTS` + WebGL 模块 | 本机调试验证与独立分支复测 |
| Node.js/pnpm | `node --version`、`pnpm.cmd --version` | 资产同步、仓库卫生与 WebGL 预览脚本 |
| Python | `python --version` | 地图管线脚本 |
| Blender | `blender --version` | 4060 地图/角色/动作 Blender 烘图与导出 |
| NVIDIA 驱动 | `nvidia-smi` | OptiX/GPU 任务验证 |
| Orca | SSH target 测试、远端 worktree 创建 | 统一智能体工作模式 |

缺失工具可以列为安装计划，但不能在报告中写成已安装。安装工具、启用服务和修改防火墙都要记录版本、实际命令和结果。

## 11. 本机控制 4060 的验收清单

```powershell
# 网络和 SSH
Test-NetConnection 100.77.31.104 -Port 22
ssh <skyler用户名>@100.77.31.104 "hostname; whoami; git --version"
ssh <skyler用户名>@100.77.31.104 "git -C <仓库路径> status -sb"
ssh <skyler用户名>@100.77.31.104 "git -C <仓库路径> worktree list"

# 远端工具盘点
ssh <skyler用户名>@100.77.31.104 "node --version; pnpm.cmd --version; python --version; blender --version; nvidia-smi"
```

只有网络、身份、远端命令、Git worktree 和 Orca Test connection 全部成功，才可声明“本机可以控制 4060”。
