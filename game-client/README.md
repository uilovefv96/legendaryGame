# Legendary Online Unity 客户端

这个目录是 Unity 2D 客户端工程，使用 Unity 6.3 LTS（`6000.3.27f2`）。可以在 Unity Hub 中添加此目录并打开 `Assets/Scenes/Main.unity`。

## 工程基线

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
- 实体表现、动画、UI、断线重连按钮和插值仍需在 Unity 场景中逐步接入。
- 仓库内的 `Main` 基础场景、登录帧编解码和真实 C# TCP 登录/进场测试已通过 Unity 批处理验证；移动、攻击、实体表现和断线重连仍待补齐。Java Bot 的同协议真实 TCP 联调已经通过。
