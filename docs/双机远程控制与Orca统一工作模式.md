# 双机远程控制与 Orca 统一工作模式

本文约定 RX 6800 台式机（以下简称“本机”）与 RTX 4060 Windows 笔记本（Tailscale 主机名 `skyler`）之间的远程控制、文件协作和 Orca 使用方式。本文只记录连接与工作流，不改变[大世界区块规划与双机总分工](大世界区块规划与双机总分工.md)中的职责边界。

## 1. 目标与当前状态

目标是让两台 Windows 机器互相能够：

1. 通过 Tailscale 私网访问对方；
2. 通过 Windows OpenSSH 登录对方并执行命令；
3. 使用 SSH 公钥登录，避免把密码写进脚本或 Orca 配置；
4. 在 Orca 中把另一台机器作为远程工作区，智能体和 Git worktree 在目标机器运行；
5. 继续遵守 `origin/main` 同步规则，避免两台机器同时覆盖同一集成入口。

已完成的本机准备：

| 项目 | 状态 |
| --- | --- |
| Tailscale | 本机已安装，版本 `1.106.6` |
| Orca | 本机已安装，版本 `1.4.323` |
| Windows OpenSSH Server | 本机 `sshd` 已运行，启动类型为 `Automatic` |
| 本机 Tailscale 地址 | `100.106.49.67` |
| `skyler` Tailscale 地址 | `100.77.31.104` |
| `skyler` 在线状态 | Tailscale 显示 `active` |
| 本机到 `skyler` 的 ICMP | 已实测可达 |
| 本机到 `skyler:22` | 当前超时，远端 SSH 服务或防火墙尚未完成 |

`skyler` 在线不等于 SSH 已开启。必须分别验证 Tailscale、TCP 22、SSH 用户认证三层状态。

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

建议的工作模式：

| 操作 | 推荐运行位置 |
| --- | --- |
| 地图烘图、Blender、RTX 4060 GPU 任务 | `skyler` |
| 角色资产、RX 6800 任务 | 本机 |
| 服务端、协议、Bot | 当前资源充足且已同步的机器 |
| 文档审查、Git diff、会话管理 | 当前打开 Orca 的机器 |

Orca 远程 SSH 工作区不等于 Git 自动同步。远端 worktree 的提交仍需推送到 `origin/main`，另一台机器再按交接手册主动 `fetch` 和快进合并。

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
请在 skyler（RTX 4060 Windows 机器）上使用“管理员 PowerShell”完成双向 SSH 的远端准备。

目标：让本机 RX 6800 通过 Tailscale 地址 100.106.49.67 连接 skyler，同时为 skyler 反向连接本机做好 SSH 服务准备。不要索取、复制或回传任何私钥、密码、Tailscale 登录链接或个人令牌。

请依次执行：

1. 确认 Tailscale 已登录并显示本机：
   & 'C:\Program Files\Tailscale\tailscale.exe' status

2. 安装、启动并设置 Windows OpenSSH Server：
   $cap = Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Server*'
   if ($cap.State -ne 'Installed') { Add-WindowsCapability -Online -Name $cap.Name }
   Set-Service sshd -StartupType Automatic
   Start-Service sshd

3. 创建或启用防火墙规则：
   $rule = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
   if (-not $rule) {
     New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (TCP-In)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
   } else { Enable-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' }

4. 输出以下诊断结果：
   Get-Service sshd | Select Name,Status,StartType
   Get-NetTCPConnection -LocalPort 22 -State Listen | Select LocalAddress,LocalPort,State
   Test-NetConnection 100.106.49.67 -Port 22
   & 'C:\Program Files\Tailscale\tailscale.exe' status

5. 如果第 3 步中的 Test-NetConnection 失败，只报告失败结果和原因判断，不要修改本机配置；如果成功，再等待本机提供公钥，将该公钥追加到当前登录用户的 $env:USERPROFILE\.ssh\authorized_keys。

请最后返回：sshd 状态、22 端口监听结果、到 100.106.49.67 的 TCP 测试结果、Tailscale 状态和 skyler 的实际 Windows 用户名。不要返回任何私钥内容。
```

## 8. 交接记录要求

连接完成后，在会话交接中只记录：

- 两台机器的主机名和 Tailscale 地址；
- 双向 `Test-NetConnection` 和 `ssh hostname; whoami` 验收结果；
- Orca SSH target 是否测试成功；
- 目标仓库路径和当前 Git 提交；
- 未完成项和下一步。

不记录密码、私钥、登录链接、个人邮箱、完整 SSH 配置或完整 Tailscale 管理页面截图。
