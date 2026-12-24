# game-web-client 协作规则与技术约束

本文件是 `game-web-client` 模块的专属工程规范，继承并细化仓库根 [AGENTS.md](../AGENTS.md)。

## 1. 模块定位与视觉路线

- `game-web-client` 是 Legendary Online 的**主线客户端**，面向市场级多人联机武侠 2.5D 斜视角 ARPG（雪落青瓦 · 江湖行）。
- 视觉风格统一为**武侠 2.5D 水墨雪镇 / 江湖画风**，不并存多套割裂主题皮肤。
- 架构原则：**PixiJS 8 负责高频 WebGL 渲染与打击感表现，React 19 负责 HUD 与复杂业务面板，Java 服务端掌握游戏权威状态**。

## 2. 技术栈基线

- **构建与包管理**：`Vite 6` + `TypeScript 5.8`（严格模式）+ `pnpm`（禁止混用 `npm`/`yarn` 生成多份锁文件）。
- **UI 层**：`React 19` + 模块化 CSS（`src/styles/`），负责登录页、HUD、技能栏、背包/装备/角色面板、聊天与战斗日志、断线重连弹窗。
- **2.5D 渲染层**：`PixiJS 8`（WebGL），负责等距地图、角色/怪物精灵与动画、平滑插值、天气粒子、刀光/受击特效、镜头跟随与震屏。
- **音频层**：原生 WebAudio 合成器（`src/audio/`）或轻量音频封装，提供一键静音与音量控制，零阻塞加载。
- **通信与协议**：浏览器 `WebSocket`（`binaryType = 'arraybuffer'`）+ `protobufjs` + 14 字节自定义消息头，直连 Netty WebSocket 网关（默认 `ws://127.0.0.1:9001/ws`）。
- **单元测试**：`Vitest`，覆盖 14 字节帧头编解码、Protobuf 往返、寻路、状态防回退与打击感控制器（`GameFeelController`）。

## 3. 服务端权威边界（红线）

1. **绝不伪造权威状态**：客户端只能发送操作意图（移动方向/目标、技能编号、输入序号、拾取/穿戴请求等），不得直接计算并提交最终坐标、扣血值、怪物死亡、掉落、经验或金币。
2. **明确区分“纯表现效果”与“权威玩法”**：
   - 震屏、顿帧（仅视觉冻结 40~80ms，不得暂停网络收包）、受击闪白、伤害飘字、粒子、音效、镜头缩放属于**纯客户端表现层**。
   - 凡是改变角色位置、造成伤害、消耗冷却/内力、触发击杀与掉落的技能，必须由服务端裁决并通过 `.proto` 广播同步；任何尚未接入服务端的原型展示动作必须在代码注释中明确标记，后续逐步收口为服务端驱动。
3. **输入序号防回退**：本地位置更新必须校验服务端返回的 `input_sequence` / `last_input_sequence`，防止响应与广播乱序导致角色坐标回弹。

## 4. 目录分层与可维护性红线

`src/` 按职责分为 7 层，禁止跨层耦合（详见 [技术架构.md](../docs/技术架构.md)）：

- `src/protocol/`：14 字节帧头编解码（`frameCodec.ts`）与 Protobuf 消息定义（`protoMessages.ts`）。**纯函数，禁止引用 React、DOM 或 PixiJS。**
- `src/network/`：WebSocket 连接生命周期、帧收发、定时心跳与重连通道（`GameSocketClient.ts`）。**不持有渲染对象或 UI 状态。**
- `src/data/`：纯 JSON/TS 配置表（地图可走区与装饰、NPC 巡逻与台词、技能视觉参数、怪物外观元数据）。**禁止在渲染或 Hook 中散落硬编码配置。**
- `src/state/`：权威场景状态、连接状态机、寻路逻辑（`pathfinding.ts`）与协议消息分发。
- `src/audio/`：WebAudio 武侠音效合成与静音管理，**纯表现模块，不依赖 React 或 PixiJS。**
- `src/renderer/`：PixiJS 场景编排与子系统——等距坐标工具（`isoMath.ts`）、打击感控制器（`feel.ts`）、特效对象池（`vfxPool.ts`）、实体层、NPC 层、天气层。**只消费状态快照与触发事件回调，禁止直接操作 WebSocket。**
- `src/ui/`：React 登录页、HUD 与游戏面板。**只消费状态与调用动作回调，禁止直接操作 PixiJS 内部实例。**

**可维护性 & 性能红线**：
- **单文件上限**：新增或重构文件尽量控制在 **400 行以内**；禁止再制造 800+ 行的单文件 Hook 或渲染器上帝类。
- **对象池与 60fps 预算**：高频战斗残影、刀光、火花、伤害飘字必须使用对象池复用并设置上限，避免战斗爆发期每帧 `new` Pixi 对象导致 GC 卡顿。
- **资源清理**：所有 `Pixi Ticker`、`requestAnimationFrame`、键盘/鼠标监听、定时器和 WebSocket 必须在卸载或断线时彻底释放。

## 5. 美术与资源规范

- 静态资源统一放 `public/assets/wuxia/`，按类别分子目录（`maps/`、`characters/`、`monsters/`、`ui/`、`vfx/`）。
- 命名统一小写连字符（如 `hero-swordsman.png`、`town-snow.webp`）；大背景图优先 `.webp`（单张建议 ≤ 1.5 MB），透明角色/特效图用 `.png` 或 Sprite Sheet。
- 角色与怪物贴图默认脚底居中锚点 `(0.5, 0.90~0.95)`，确保 2.5D Y 轴深度排序（遮挡关系）自然准确。

## 6. 协议同步与验证门槛

- `game-protocol/src/main/proto/game_protocol.proto` 是跨端协议唯一事实源；任何协议改动按 `.agents/skills/proto-sync/SKILL.md` 同步执行。
- 每次修改 `game-web-client` 后，交付前必须执行并汇报结果：

```powershell
cd game-web-client
pnpm typecheck
pnpm build
```

- 接入 `Vitest` 后同步执行 `pnpm test`；涉及联机、移动、战斗或重连逻辑改动时，补充真实联调验证并明确记录已验证与未验证项。
