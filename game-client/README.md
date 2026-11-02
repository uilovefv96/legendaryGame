# Legendary Online Unity 客户端

这个目录是最终表现层的 Unity 2D 工程入口。当前仓库没有安装 Unity Editor，因此本阶段提交的是可阅读的工程结构、共享协议生成结果和网络核心代码；Unity 场景的编辑器验收需要在安装 Unity 2022 LTS 或更新稳定版的环境中执行。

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

Unity 还需要安装与项目协议版本匹配的 `Google.Protobuf` C# runtime。建议通过 NuGetForUnity 或经过审核的 DLL 导入方式安装，不要把服务端 Java 运行时依赖复制到客户端。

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
- 本机未执行 Unity Editor 打开、场景运行和真实 C# TCP 联调；Java Bot 的同协议真实 TCP 联调已经通过。
