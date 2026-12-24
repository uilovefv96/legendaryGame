# Legendary Online Unity 客户端

这个目录是 Unity 2D 客户端工程，使用 Unity 6.3 LTS（`6000.3.27f2`）。可以在 Unity Hub 中添加此目录并打开 `Assets/Scenes/Main.unity`。

## 工程基线

刷图试玩入口、运行命令和阅读顺序见[废弃哨站试玩](../docs/功能说明/废弃哨站试玩.md)。

本节学习目标：理解 Unity 如何用场景资源创建组件实例，再调用组件的 `Start()`。

1. `ProjectSettings/ProjectVersion.txt` 记录编辑器版本；`Packages/manifest.json` 声明包依赖，`packages-lock.json` 锁定解析结果。
2. `Main.unity` 保存 `ClientRoot` 和它挂载的 `ClientStartupProbe`；场景用脚本 `.meta` 中的 GUID 引用脚本资源。迁移资源时要保留对应的 `.meta`。
3. 启动探针只输出日志。网络程序集通过 `Legendary.Client.asmdef` 引用 `Assets/Plugins/Google.Protobuf/` 下的 C# runtime；`System.Memory.dll` 和 `System.Runtime.CompilerServices.Unsafe.dll` 是该 runtime 在 Unity 中的必要依赖。

在仓库根目录可用 PowerShell 复测，无需逐项点击菜单：

~~~powershell
$editor = 'C:/Program Files/Unity/Hub/Editor/6000.3.27f2/Editor/Unity.exe'
$project = (Resolve-Path game-client).Path
$result = Join-Path $env:TEMP ('legendary-unity-' + [guid]::NewGuid() + '.xml')
$log = [IO.Path]::ChangeExtension($result, '.log')
$run = Start-Process -FilePath $editor -ArgumentList "-batchmode -nographics -projectPath `"$project`" -runTests -testPlatform PlayMode -testFilter MainSceneSmokeTest -testResults `"$result`" -logFile `"$log`"" -Wait -PassThru
if ($run.ExitCode -ne 0 -or !(Test-Path -LiteralPath $result)) { throw "Unity 测试失败，请查看 $log" }
([xml](Get-Content -LiteralPath $result -Raw)).'test-run' | Select-Object result, total, passed, failed
~~~

本机 Play Mode 验证：基础场景、登录帧和真实 TCP 登录/进场测试均已通过。真实联调测试启动 `Main` 场景，连接本地 Java Netty 服务端，等待登录成功和 `default-scene` 快照。

复习问题：为什么复制脚本时可以改目录，但不应丢掉原来的 `.meta`？单独保存一个 C# 文件为什么不会触发 `Start()`？

## 真实 TCP 回归

在仓库根目录先安装 Maven 模块，再启动一个独立的内存模式服务端：

```powershell
mvn -pl game-server/game-server-bootstrap -am install '-DskipTests'
mvn -f game-server/game-server-bootstrap/pom.xml exec:java '-Dgame.server.port=19102' '-Dgame.metrics.port=19193'
```

另开 PowerShell，将前面的 Unity 批处理命令去掉 `-testFilter MainSceneSmokeTest`，运行前设置 `$env:LEGENDARY_TEST_PORT = '19102'`。没有设置时 TCP 用例会跳过，不能算作联调通过。检查结果 XML 中三个 `Unity*Test` TCP 用例均为 `Passed`。每轮需用全新的服务端进程：默认怪物只有一只，击杀后暂不刷新。

本轮 Play Mode 共 8 个用例通过，无失败和跳过。覆盖真实奖励通知（经验 +100、金币 +10）、怪物视图销毁、双连接双向移动、宽限期到期后离场，以及同账号重连恢复位置。双连接共享一个 Unity 进程，不能替代独立窗口试玩；奖励文本也不能证明 MySQL 已落库。

复习问题：为什么要保存断开方的原始玩家 ID？为什么怪物旧名字消失不能证明视图已销毁？

## Windows 双窗口试玩

先按上节启动一个新服务端，只启动服务，不跑会消耗怪物的战斗回归。在仓库根目录沿用前面的 `$editor` 和 `$project`，生成 Windows x64 客户端：

~~~powershell
$build = Join-Path $env:TEMP ('legendary-win-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $build | Out-Null
$argsBuild = '-batchmode -projectPath "{0}" -buildWindows64Player "{1}/LegendaryClient.exe" -logFile "{1}/build.log" -quit' -f $project, $build
$run = Start-Process -FilePath $editor -WindowStyle Hidden -ArgumentList $argsBuild -Wait -PassThru
if ($run.ExitCode -ne 0 -or !(Test-Path "$build/LegendaryClient.exe")) { throw "构建失败，请查看 $build/build.log" }
1..2 | ForEach-Object { Start-Process -FilePath "$build/LegendaryClient.exe" -ArgumentList '-screen-fullscreen 0 -screen-width 800 -screen-height 600' }
~~~

1. 两个窗口填不同试玩账号，以及实际服务端端口（上节示例是 `19102`）。此处连接地址固定为 `127.0.0.1`；试玩账号不是生产认证。
2. 分别登录，用方向键或 WASD 错开站位，观察另一窗口是否同步移动。切走焦点后客户端仍继续处理网络消息。
3. 在新服务端的出生点 `(0,0)` 对右侧怪物按两次空格，两次至少间隔 0.2 秒。再用原账号测试重连，或在另一窗口观察宽限期结束后角色离场。

本机已完成 Windows x64 构建及两个独立窗口登录、双向键盘移动同步。击杀、奖励通知和原账号恢复已通过 Play Mode 回归，尚未完成独立窗口的对应验收。复习入口：`GameClientBootstrap.TryLogin` 负责接收表单，`Reconnect` 使用最后一次提交的设置创建连接，`Update` 消费网络回调。

## 协议代码生成

服务端和客户端共用：

```text
game-protocol/src/main/proto/game_protocol.proto
```

在仓库根目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File tools/generate-unity-protocol.ps1
```

生成结果位于 `Assets/Scripts/Protocol/Generated/`。生成文件来自 `protoc`，不手工修改；客户端业务代码通过 `Legendary.Protocol` 类型使用它们。

客户端使用与生成代码兼容的 `Google.Protobuf 3.31.1` C# runtime。DLL 来自 NuGet 包的 `netstandard2.0` 目录；只保留运行时程序集，不复制服务端 Java 依赖。

## 客户端线程边界

```text
TcpGameClient 后台接收线程
    -> 帧恢复和 Protobuf 解析
    -> ConcurrentQueue<GameClientMessage>
    -> Unity 主线程 Update
    -> SceneStateStore / GameObject / UI
```

网络线程只解析消息和入队，不能直接访问 `GameObject`、`Transform`、`Animator` 或 UI。`GameClientBootstrap` 在主线程消费队列，并把服务端权威状态交给表现层。

## 当前边界

- 已提供 TCP、14 字节消息头、Protobuf 消息队列、登录、定时心跳、进入场景、键盘移动和普通攻击输入，以及主线程状态 Store。
- 移动和攻击只发送方向、技能编号和输入序号；坐标、伤害、死亡和奖励仍由服务端返回。
- `SceneStateStore` 会按服务端输入序号拒绝旧的位置快照，避免响应和主动广播乱序时回退状态。
- `Main` 已接入 Tiny Swords 旧版的村口地面、道具和实体贴图；保留连接状态、奖励提示和重连按钮。远程玩家用约 100 ms 平滑移向服务端确认的位置，首次进场直接定位；本地玩家位置、协议和服务端判定不变。动画和正式 UI 仍待接入。导入与授权见 [客户端美术参考](../docs/功能说明/客户端美术参考.md)。
