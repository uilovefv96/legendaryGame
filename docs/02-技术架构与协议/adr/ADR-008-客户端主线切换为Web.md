# ADR-008：客户端主线切换为 Web（PixiJS + WebSocket）

## 状态

已替代（Superseded by [ADR-011（全面切换 Unity 6 自由 3D 高武架构里程碑）](ADR-011-全面切换Unity6自由3D高武架构里程碑.md)，原采纳日期 2026-12-24；本记录保留供历史架构演进追溯，原 `game-web-client/` 已封存为只读原型）

## 背景

项目初期规划使用 `Unity 2D + C#` 作为客户端路线，已完成 Unity 6.3 工程基线、C# Protobuf 生成、TCP 14 字节帧通信、Tiny Swords 贴图接入、Play Mode 8/8 回归及 Windows 双窗口移动联调。

但在进一步完善视觉表现与产品体验时，暴露出两个实际问题：

1. **视觉与交互迭代成本高**：Unity 客户端在 UI、动画、特效、场景序列化资源上高度依赖 Editor 手工编排，迭代慢。
2. **分发与试玩门槛高**：浏览器即开即玩更适合快速验证玩法与多人同屏社交裂变，无需下载安装包。

同期在 `game-server/game-network` 新增了 Netty WebSocket 二进制帧网关（默认端口 `9001`，路径 `/ws`），并基于 `Vite + React 19 + TypeScript + PixiJS 8 + protobufjs` 构建了武侠 2.5D Web 客户端（`game-web-client`），验证了浏览器端直连服务端、复用同一套 14 字节消息头与 Protobuf 协议的可行性。

## 选择

1. **客户端主线切换为 Web 端（`game-web-client`）**：统一武侠 2.5D 视觉风格，采用 `PixiJS 8`（WebGL 渲染）+ `React 19`（HUD 与业务面板），配套 `game-web-client/AGENTS.md` 约束分层与服务端权威边界。
2. **服务端保持双协议入口**：`game-network` 同时保留原生 `TCP`（默认 `9000`）与 `WebSocket` 二进制帧（默认 `9001/ws`），解码后复用完全相同的 `GameMessageDecoder`、`GameMessageEncoder`、`SessionRegistry` 与 `Scene` 分发链路。
3. **Unity 客户端（`game-client`）冻结归档**：保留代码作为原生 TCP 协议参考壳，不再并行开发新玩法。

## 代价

1. 浏览器无法裸连原生 TCP，服务端增加一层 WebSocket 升级与 `WebSocketBinaryFrameCodec` 适配。
2. `game-web-client` 的 `protoMessages.ts` 当前手工对齐 `.proto`，协议变更必须严格遵循 `.agents/skills/proto-sync/SKILL.md` 并补齐双端测试。
3. PixiJS 是渲染库而非完整游戏引擎，需要自建轻量的打击感控制器、对象池与 WebAudio 音效模块。

## 验证

- Netty WebSocket 网关集成测试：`game-server/game-network/src/test/java/com/legendary/game/network/WebSocketGameServerTest.java`。
- 服务端原生 TCP 与协议回归：`game-server/game-network` 既有单测与 `game-bot` 联调链路保持完整。
- Web 客户端工程编译与类型检查：`game-web-client` 执行 `pnpm typecheck` 与 `pnpm build`。
