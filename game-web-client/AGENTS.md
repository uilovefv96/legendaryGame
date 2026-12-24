# game-web-client 协作规则与技术约束

本文件是 `game-web-client` 模块的专属工程规范，继承并细化仓库根 [AGENTS.md](../AGENTS.md)。

## 1. 模块定位与视觉路线

- `game-web-client` 是 Legendary Online 当前的**主线客户端**。
- 视觉风格统一为**武侠 2.5D（雪落青瓦 · 江湖行）**，不再并存多套主题皮肤或旧版暗黑奇幻代码。
- 客户端只承担**表现层与输入意图采集**，核心价值是高质量演示服务端权威联机能力，而不是把游戏逻辑搬回前端。

## 2. 技术栈基线

- **构建与包管理**：`Vite 6` + `TypeScript 5.8`（严格模式）+ `pnpm`（统一使用 `pnpm`，不使用 `npm`/`yarn` 混装锁文件）。
- **UI 层**：`React 19` + 纯 CSS（`src/styles/wuxia.css`），负责登录页、HUD、技能栏、战斗日志、断线重连入口。
- **2.5D 渲染层**：`PixiJS 8`（WebGL），负责场景地图、角色/怪物精灵、插值移动、天气粒子、刀光/受击特效与镜头跟随。
- **通信与协议**：原生浏览器 `WebSocket`（`binaryType = 'arraybuffer'`）+ `protobufjs` + 14 字节自定义消息头，直连 Netty WebSocket 网关（默认 `ws://127.0.0.1:9001/ws`）。
- **测试工具（待补齐）**：协议编解码、状态防回退与工具逻辑优先使用 `Vitest` 单元测试覆盖。

## 3. 服务端权威边界（红线）

1. **绝不伪造权威状态**：客户端只能发送操作意图（移动方向、技能编号、输入序号等），不得直接计算并提交最终坐标、扣血值、怪物死亡、经验或金币。
2. **明确区分“权威行为”与“纯表现效果”**：
   - 凡是改变角色位置、造成伤害、消耗冷却、触发掉落/奖励的技能，必须由服务端定义规则并在 `.proto` 中建模。
   - 若因视觉原型阶段临时存在仅触发本地动画/粒子的演示能力（例如天气切换或尚未接入服务端的动作原型），必须在代码注释与界面文案中明确标注为“纯客户端表现”，不得伪装成服务端权威战斗逻辑；正式玩法升级时应逐步收口为服务端驱动。
3. **输入序号防回退**：本地位置更新必须校验服务端返回的 `input_sequence` / `last_input_sequence`，防止响应与广播乱序导致角色坐标回弹。

## 4. 目录分层与单文件职责约束

`src/` 严格按以下 5 层划分，禁止跨层耦合：

- `src/protocol/`：14 字节消息头编解码（`frameCodec.ts`）与 Protobuf 消息定义（`protoMessages.ts`）。**纯函数，不依赖 React、DOM 或 PixiJS。**
- `src/network/`：WebSocket 连接管理、二进制帧收发、定时心跳与重连通道（`GameSocketClient.ts`）。**不直接修改渲染对象或持有业务规则。**
- `src/state/`：权威场景状态 Store、类型定义与连接状态机（`gameTypes.ts`、`useGameClient.ts`）。负责消化服务端快照/增量事件、维护 `inputSequence` 与日志。
- `src/renderer/`：PixiJS 场景、实体视图、特效与输入拾取（`WuxiaPixiStage.tsx` 及后续拆分的场景/实体/特效子模块）。**只读状态与触发回调，不直接创建或操作 WebSocket。**
- `src/ui/`：React HUD、登录页、弹窗（`WuxiaHud.tsx`、`WuxiaLoginScreen.tsx`）。**只读状态与调用回调，不直接访问 PixiJS 内部实例。**
- `src/styles/`：武侠主题样式（`wuxia.css`）。
- `public/assets/wuxia/`：武侠主题静态美术资源。

**可维护性红线**：
- 新增功能时优先按职责拆分模块（例如将 `renderer/` 拆分为地图、实体、特效、镜头；将 `state/` 拆分为网络协议分发、状态 Reducer、技能冷却等），避免继续把所有代码堆进单个超过 500 行的文件。
- 所有定时循环（`requestAnimationFrame` / `Pixi Ticker`）、键盘监听和 WebSocket 连接必须在组件卸载或断线时彻底清理，防止内存泄漏与重复发包。

## 5. 协议同步规则

- 仓库根 `game-protocol/src/main/proto/game_protocol.proto` 是跨端协议的**唯一事实源**。
- 每次修改 `.proto` 新增消息类型、错误码或字段时，必须同步更新：
  1. `game-server/game-network` 对应编解码与分发；
  2. `game-web-client/src/protocol/frameCodec.ts` 与 `protoMessages.ts`（消息类型枚举、版本号、字段定义与注释）；
  3. 协议往返测试与 `docs/协议规划.md`。
- 禁止在前端私自约定服务端未定义的 `messageType` 或字段编号。

## 6. 验证与交付门槛

每次修改 `game-web-client` 后，交付前必须执行并汇报结果：

```powershell
cd game-web-client
pnpm typecheck
pnpm build
```

若涉及联机协议、移动、战斗或重连逻辑改动，还必须补充至少一项真实联调验证（启动 `game-server` 后在浏览器验证登录、双标签页同屏同步或重连恢复，并明确记录已验证与未验证项）。
