# Legendary Online 协作规则

## 1. 产品定位

- **Legendary Online** 是一款面向市场的**多人联机武侠 2.5D 斜视角 ARPG**（安全雪镇 + 野外刷怪/BOSS + 装备成长 + 模块化换装与多人同屏社交，浏览器即开即玩）。
- 所有架构设计、代码实现、协议演进、测试与文档均以**真实可玩、可维护、可扩展、可上线运营的成熟产品标准**为准，不采用玩具式、一次性或无法演进的临时实现。
- 不提前声明尚未实现、尚未测试或尚未压测的数据和功能。

## 2. 语言与文档规范

- 沟通、文档与代码注释统一使用简体中文（引用第三方 API、协议字段或标准术语除外）。
- `Java`、`Netty`、`Protocol Buffers`、`Maven`、`WebSocket`、`Three.js`、`React`、`TypeScript`、`Vite`、`Vitest`、`pnpm`、`MySQL`、`Redis`、`Kafka`、`Spring Boot` 等技术标识保留原文。
- 类名、方法名、变量名、配置键、命令和路径保持原始技术写法。
- 目录分工：
  - `plan/实施计划.md`：里程碑与实施计划（M1~M4）。
  - `docs/产品设计.md`：玩法与系统设计总纲。
  - `docs/技术架构.md`：整体架构、纯 Three.js 单引擎 2.5D 架构与性能红线。
  - `docs/协议规划.md`：跨端通信协议规范。
  - `docs/本地运行.md`：启动、环境变量、资产压缩与验证命令。
  - `docs/3D角色资产与动画管线方案.md`：免费 AI 3D 资产提示词、挂件槽位与瘦身规范。
  - `docs/adr/`：关键架构决策记录。
- 修改架构、协议、配置表格式、运行方式或验收标准时，必须同步更新对应文档。

## 3. 技术栈基线

- **服务端（`game-server`）**：`Java 21` + `Maven` 多模块单体；实时网络采用 `Netty 4.1` 双协议入口——原生 `TCP`（默认 `9000`，服务于 `game-bot` 与原生客户端）与 `WebSocket` 二进制帧网关（默认 `9001/ws`，服务于 Web 客户端），两条入口共用同一套 14 字节消息头、`Protocol Buffers` 编解码、Session 与 `20 Tick/s` 单线程场景分发链路。
- **通信协议（`game-protocol`）**：`Protocol Buffers`（`.proto` 为跨端唯一事实源）+ 14 字节自定义消息头。
- **主线客户端（`game-web-client`）**：`Vite 6` + `React 19` + `TypeScript 5.8` + **`Three.js` 单引擎 2.5D（锁 45° 正交视角，统一承载地面、2.5D 混合遮挡、3D 角色与特效）** + `protobufjs` + `Vitest` + `pnpm`，重 UI 与高清铭牌由 `React 19 + HTML/CSS` 渲染。
- **持久化与基础设施**：`MySQL`（角色与长期存档）、`Redis`（在线状态/缓存/排行）、`Prometheus + Grafana`（运行指标）；`Spring Boot` 管理端与 `Kafka` 事件流按产品里程碑后置接入，不阻塞核心玩法与实时主链路。
- **历史客户端（`game-client`）**：原 `Unity 2D + C#` 工程已冻结为历史参考与原生 TCP 协议验证壳，不再并行开发。
- 模块级细则分别见 [game-server/AGENTS.md](game-server/AGENTS.md) 与 [game-web-client/AGENTS.md](game-web-client/AGENTS.md)。

## 4. 服务端权威与数据驱动红线

- **服务端权威**：客户端只发送操作意图（移动方向/目标、技能编号、输入序号等）；服务端裁决最终坐标、碰撞、技能冷却/范围/命中、伤害、怪物 AI、死亡、掉落与奖励。客户端不得提交最终坐标、伤害值、奖励或怪物死亡状态。
- **线程边界**：Netty 网络线程不直接执行复杂游戏逻辑；进入场景状态变更的操作通过命令队列交由场景 Tick 单线程顺序处理，避免并发修改场景实体。
- **数据驱动优先**：地图阻挡、遮挡地标、怪物属性、技能参数、装备与外观配置优先抽离为结构化 JSON 配置表，禁止在业务代码中持续堆叠魔法数字与硬编码分支。

## 5. 协议演进规则

- `game-protocol/src/main/proto/game_protocol.proto` 是跨端协议唯一事实源。
- 已发布字段编号不得复用；删除字段使用 `reserved` 保留编号与名称；枚举保留 `*_UNSPECIFIED = 0`。
- 破坏性协议变更必须升级协议版本并记录迁移说明。
- 每次协议变更必须同步更新服务端、Web 客户端协议层、双端测试与 `docs/协议规划.md`（执行流程见 `.agents/skills/proto-sync/SKILL.md`）。

## 6. 实现、注释与测试验证

- 保持改动范围清晰，不做无关重构；新增抽象必须服务于真实复杂度。
- 关键网络、并发、协议、场景、战斗与渲染核心逻辑需补充清晰中文注释，说明设计目的、线程/权威边界与边界条件。
- 修改后必须执行与改动范围匹配的聚焦验证：
  - 服务端 / 协议 / Bot 改动：根目录执行 `mvn clean test`（或对应模块聚焦测试）；
  - Web 客户端改动：`game-web-client` 目录执行 `pnpm typecheck`、`pnpm test`、`pnpm build`；
  - 交付前执行 `git diff --check`。
- 未实际执行的测试不得声称已通过；涉及真实联调、数据库或外部服务时明确区分已验证与未验证项。

## 7. 项目级 Skills

- 仅针对高频、多步骤、易漏项的固定工程流程沉淀项目级 Skill，存放于 `.agents/skills/`：
  - `proto-sync`（`.agents/skills/proto-sync/SKILL.md`）：跨端协议变更与同步校验流程。
- 子代理只在任务边界清晰、适合并行推进时使用，不作为默认流程。
