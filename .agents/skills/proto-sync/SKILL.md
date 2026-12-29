---
name: proto-sync
description: Legendary Online 跨端协议变更与同步校验流程。凡是修改 game-protocol/src/main/proto/game_protocol.proto、新增或调整消息类型、错误码或协议字段时必须使用本 Skill，确保 Java 服务端、Web 客户端（game-web-client）、测试与协议文档保持严格一致。
---

# proto-sync：跨端协议变更同步流程

> **里程碑适配注记（[ADR-011](../../../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)）**：项目主力客户端已切换为 `game-unity-client/`（Unity 6），原 `game-web-client/` 已封存为只读历史原型。当前 `.proto` 仍为跨端唯一协议事实源：服务端 `game-server` 保持现行同步；M4 联机接入时将协议生成目标从历史 `game-client/` 迁至 `game-unity-client/Assets/WuxiaNet/Protocol/Generated/`（见技术债 TD-01）。

`game-protocol/src/main/proto/game_protocol.proto` 是本仓库的跨端协议唯一事实源。修改协议时严格按以下 6 步顺序执行，禁止跳过任何同步环节。

## 1. 修改 `.proto` Schema（先检查兼容性规则）

编辑 `game-protocol/src/main/proto/game_protocol.proto`：
- 禁止复用任何已发布字段编号；
- 删除字段时必须使用 `reserved` 保留原编号和字段名；
- 新增枚举必须保留 `*_UNSPECIFIED = 0`；
- 破坏性协议变更必须提升消息头协议版本号并记录迁移说明。

## 2. 同步服务端 `game-network` 协议映射

检查并更新以下文件（按实际变更范围）：
- `game-server/game-network/src/main/java/com/legendary/game/network/protocol/MessageType.java`：新增/对齐消息类型编号；
- `game-server/game-network/src/main/java/com/legendary/game/network/protocol/GameMessageDecoder.java` 与 `GameMessageEncoder.java`：补充新消息编解码映射；
- `game-server/game-network/src/main/java/com/legendary/game/network/protocol/GameMessageDispatcher.java` 与 `SceneEventBroadcaster.java`：接入请求分发与事件广播。

## 3. 同步 Web 客户端 `game-web-client` 协议层

检查并更新：
- `game-web-client/src/protocol/frameCodec.ts`：同步 `MessageType` 常量与帧头版本号（若有变更）；
- `game-web-client/src/protocol/protoMessages.ts`：同步 `protobufjs` Schema 字段名、字段编号、枚举值（含 `ErrorCode` 与中文错误文案格式化函数）及 TypeScript 类型定义；
- `game-web-client/src/state/`：接入新消息的发送与响应/广播处理，保持 `input_sequence` 防回退规则。

> 注：`game-client`（Unity）已冻结归档，无需默认同步；仅在明确解冻维护 Unity 参考壳时再运行 `tools/generate-unity-protocol.ps1`。

## 4. 补齐双端协议测试

- 服务端：在 `game-server/game-network/src/test/java/com/legendary/game/network/protocol/ProtocolCodecTest.java` 与 `WebSocketGameServerTest.java` 补充新消息往返编解码及边界校验测试。
- Web 客户端：在 `game-web-client/src/__tests__/` 下对应协议单测（`frameCodec.test.ts`、`protoMessages.test.ts`、`protoSync.test.ts`、`protocolHandler.test.ts`）中补充新消息编解码往返与枚举同步校验。

## 5. 更新协议文档

同步更新 `docs/02-技术架构与协议/协议规划.md` 中的：
- 消息类型编号表；
- 字段与错误码说明；
- 版本兼容性或迁移说明（若有）。

## 6. 执行双端验证

全部修改完成后，依次执行并确认全部通过：

```powershell
# 1. 重新生成 Java Protobuf 代码并运行服务端全量测试
mvn clean test

# 2. 校验 Web 客户端类型、协议单测与构建
Push-Location game-web-client
pnpm.cmd typecheck
pnpm.cmd test frameCodec protoMessages protoSync protocolHandler
pnpm.cmd build
Pop-Location

# 3. 校验格式与空白字符
git diff --check
```

验收通过前，不得声称协议变更已完成。
