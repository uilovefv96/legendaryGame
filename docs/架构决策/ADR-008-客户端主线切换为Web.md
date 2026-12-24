# ADR-008：客户端主线切换为 Web（PixiJS + WebSocket）

## 状态

已采纳（2026-12-24）

## 背景

项目初期规划使用 `Unity 2D + C#` 作为最终客户端路线，目前已完成了 Unity 6.3 工程基线、C# Protobuf 生成、TCP 14 字节帧通信、Tiny Swords 贴图接入、Play Mode 8/8 回归及 Windows 双窗口移动联调。

但在进一步完善客户端视觉表现与交互体验时，暴露出两个实际矛盾：

1. **视觉迭代成本高**：Unity 客户端在 UI、动画、特效、材质、场景序列化资源上高度依赖 Editor 手工编排，难以快速迭代出高质量的 2.5D 美术与交互效果。
2. **与核心目标的投入产出比失衡**：本项目的第一定位是 **Java 游戏服务端学习与求职作品集**，服务端核心能力在 Netty、Protobuf、20 Tick/s 权威场景、断线重连与并发工程化，而非 Unity 引擎美术管线。同时面试演示时，Unity 需要安装环境或打包 `.exe`，展示成本高。

同期在 `game-server/game-network` 新增了 Netty WebSocket 二进制帧网关（默认端口 `9001`，路径 `/ws`），并基于 `Vite + React 19 + TypeScript + PixiJS 8 + protobufjs` 构建了武侠 2.5D Web 客户端（`game-web-client`），验证了浏览器端直连服务端、复用同一套 14 字节消息头与 Protobuf 协议的可行性。

## 选择

1. **客户端主线切换为 Web 端（`game-web-client`）**：统一武侠 2.5D 视觉风格，后续新玩法、特效、HUD 与多端联机演示优先在 Web 端迭代；配套建立 `game-web-client/AGENTS.md` 约束分层与服务端权威边界。
2. **服务端保持双协议入口**：`game-network` 同时保留原生 `TCP`（默认 `9000`）与 `WebSocket` 二进制帧（默认 `9001/ws`），在解码后复用完全相同的 `GameMessageDecoder`、`GameMessageEncoder`、`SessionRegistry` 与 `Scene` 分发链路。
3. **Unity 客户端（`game-client`）冻结归档**：保留代码与既有回归文档作为原生 TCP 协议参考壳，不再并行投入新美术与新玩法开发。

## 原因

- **视觉与交互迭代效率高**：PixiJS 8 + CSS/React 全代码驱动，粒子、天气、刀光、水墨 HUD 可秒级热更新，且对 AI 辅助开发极度友好。
- **求职展示零门槛**：浏览器打开两个标签页即可现场演示双人同屏联机、战斗与断线重连，后续部署到公网后打开 URL 即可试玩。
- **不削弱 Java 服务端底层能力证明**：原生 TCP 的拆包/粘包、半包测试、心跳读空闲超时与批量压测仍由 `game-network` 和 `game-bot` 完整覆盖；新增的“Netty 双协议网关复用同一套业务管道”反而增强了网络层架构表达。

**放弃的替代方案**：
- *继续主攻 Unity 2D*：需要投入大量非求职核心时间打磨 Editor 资源与动画系统，拖慢服务端与联机玩法推进。
- *Unity 与 Web 双线并行开发*：维护两套表现层成本翻倍，容易造成特性与协议漂移。

## 代价

1. 浏览器无法裸连原生 TCP，Web 客户端必须经由 Netty WebSocket 网关转接二进制帧，服务端增加一层 HTTP 升级与 `WebSocketBinaryFrameCodec` 适配。
2. `game-web-client` 的 `protoMessages.ts` 当前手工对齐 `.proto`，尚未像 Java/C# 一样接入自动代码生成，协议变更时需要严格同步并补齐前端协议测试。
3. 需要在前端持续守住“服务端权威边界”，防止将本应由服务端判定的技能位移/伤害做成纯本地视觉伪造。

## 验证

- Netty WebSocket 网关集成测试：`game-server/game-network/src/test/java/com/legendary/game/network/WebSocketGameServerTest.java`。
- 服务端原生 TCP 与协议回归：`game-server/game-network` 既有单测与 `game-bot` 联调链路保持完整。
- Web 客户端工程编译与类型检查：`game-web-client` 执行 `pnpm typecheck` 与 `pnpm build`。

## 未来变化条件

若后续项目目标转为原生手游/端游客户端岗位，或需要在客户端验证复杂本地物理、骨骼动画与原生 TCP 弱网调优，可重新解冻 `game-client`（Unity）并沿用同一份 `game_protocol.proto` 继续演进。
