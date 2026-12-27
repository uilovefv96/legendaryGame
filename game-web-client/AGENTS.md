# game-web-client 协作规则与技术约束

本文件是 `game-web-client` 模块的专属工程规范，继承并细化仓库根 [AGENTS.md](../AGENTS.md)。

## 1. 模块定位与视觉路线

- `game-web-client` 是 Legendary Online 的**主线客户端**，面向市场级多人联机武侠 2.5D 斜视角 ARPG。
- 视觉目标为**写实武侠城镇与自然郊外**，强调历史使用痕迹、真实建筑尺度与统一斜向投影。旧雪镇和临川原型不作为最终画风标准，详见[美术协作指南](../docs/01-vision/城镇与郊外美术协作指南.md)。
- 架构原则：**纯 `Three.js` 单引擎负责 2.5D 世界渲染、深度遮挡、角色骨骼与战斗特效；`React 19 + HTML/CSS` 负责重 UI 与高清铭牌；Java 服务端掌握游戏权威状态**。

## 2. 技术栈基线

- **构建与包管理**：`Vite 6` + `TypeScript 5.8`（严格模式）+ `pnpm`（禁止混用 `npm`/`yarn` 生成多份锁文件）。
- **UI 层**：`React 19` + 模块化 CSS（`src/styles/`），负责登录页、HUD、技能栏、背包/装备/角色面板、小地图、NPC 对话弹窗及角色头顶高清铭牌。
- **2.5D 渲染层**：**纯 `Three.js` 单引擎**（锁 45° 正交相机，`src/renderer/three/WuxiaThreeStage.tsx`），统一渲染地面贴图、2.5D 透明立牌/3D 静态地标遮挡、3D 骨骼角色与挂件、统一斜向阴影、飘雪粒子、剑气特效与镜头震屏。**禁止回退为双 WebGL 画布叠加。**
- **音频层**：原生 WebAudio 合成器（`src/audio/wuxiaAudio.ts`），提供一键静音与零阻塞加载。
- **通信与协议**：浏览器 `WebSocket`（`binaryType = 'arraybuffer'`）+ `protobufjs` + 14 字节自定义消息头，直连 Netty WebSocket 网关（默认 `ws://127.0.0.1:9001/ws`）。
- **单元测试**：`Vitest`，覆盖 14 字节帧头编解码、Protobuf 往返、寻路、状态防回退、打击感控制器与 3D 朝向/防滑步算法。

## 3. 服务端权威边界（红线）

1. **绝不伪造权威状态**：客户端只能发送操作意图（移动方向/目标、技能编号、输入序号、拾取/穿戴请求等），不得直接计算并提交最终坐标、扣血值、怪物死亡、掉落、经验或金币。
2. **明确区分“纯表现效果”与“权威玩法”**：
   - 震屏、顿帧（仅视觉冻结 40~80ms，不得暂停网络收包）、受击闪白、伤害飘字、粒子、音效、镜头缩放属于**纯客户端表现层**。
   - 凡是改变角色位置、造成伤害、消耗冷却/内力、触发击杀与掉落的技能，必须由服务端裁决并通过 `.proto` 广播同步。
3. **输入序号防回退**：本地位置更新必须校验服务端返回的 `input_sequence` / `last_input_sequence`，防止乱序广播导致坐标回弹。

## 4. 目录分层与可维护性红线

`src/` 按职责分为 7 层，禁止跨层耦合（详见 [技术架构.md](../docs/02-architecture/技术架构.md)）：

- `src/protocol/`：14 字节帧头编解码与 Protobuf 消息定义。**纯函数，禁止引用 React、DOM 或 Three.js。**
- `src/network/`：WebSocket 连接生命周期、帧收发、定时心跳与重连通道。**不持有渲染对象或 UI 状态。**
- `src/data/`：纯 JSON/TS 配置表（区域、地图可走区、NPC、技能、怪物、物品与任务）。**禁止在渲染或 Hook 中散落硬编码配置。**
- `src/state/`：权威场景状态、连接状态机、寻路逻辑、本地漫游沙盒与协议消息分发。
- `src/audio/`：WebAudio 武侠音效合成与静音管理，**纯表现模块**。
- `src/renderer/`：纯 Three.js 2.5D 舞台（`three/WuxiaThreeStage.tsx`）、角色与骨架系统（`three/ThreeWorldActors.ts`、`three/wuxiaRig.ts`）、静态道具加载与模块化挂件（`three/propModelLoader.ts`、`three/accessorySlots.ts`）、等距数学（`isoMath.ts`）、打击感（`feel.ts`）、NPC 巡逻（`npcLayer.ts`）。**只消费状态快照与事件回调，禁止直接操作 WebSocket。**
- `src/ui/`：React 登录页、HUD 与游戏面板。**禁止直接操作 Three.js 内部实例。**

## 5. 3D 美术资产与性能红线

- [A01、B01](../docs/art-review/round-01/README.md) 仅作画风对照。新场景按[地图生产规范](../docs/03-pipelines/地图资产生产规范.md)核对相机、切片、通行层与导航版本。临川离线像素坐标不得作为联机输入。编辑器独立构建，装备试穿复用渲染上下文。
- [四档画质及压测](../docs/04-runbooks/性能与压测验收标准.md)按实测记录，降级不可隐藏关键敌人、预警或改变玩法判定。
- 画面开发以 1920×1080 为主，2560×1440 复核，超宽屏选测。变更 A01 渲染、镜头或回放时另跑 `pnpm test:visual`，不自行覆盖评审基准。浏览器 MCP 可选，见[开发工具与会话交接](../docs/04-runbooks/开发工具与会话交接.md)。

- **严禁直接入库混元原始高模**：所有放入 `public/assets/models/` 的 `.glb` 必须经 `gltf-transform` 缩贴图（`512×512` WebP）与 `simplify` 减面压缩（单件挂件/角色目标 `300 KB ~ 1.8 MB`）。
- **单画布与 DPR 限制**：渲染器默认限制 `Math.min(window.devicePixelRatio || 1, 1.5)`，屏外实体自动隐藏并暂停骨骼更新。
- **资源清理**：所有 `requestAnimationFrame`、Three.js `Geometry`/`Material`/`Texture`、DOM 监听与 WebSocket 必须在卸载或断线时彻底释放。

## 6. 协议同步与验证门槛

- `game-protocol/src/main/proto/game_protocol.proto` 是跨端协议唯一事实源；任何协议改动按 `.agents/skills/proto-sync/SKILL.md` 同步执行。
- 每次修改 `game-web-client` 后，交付前必须执行并汇报结果：

```powershell
cd game-web-client
pnpm typecheck
pnpm test
pnpm build
```
