# Legendary Online 协作规则

双机多 Agent 协作统一遵循 [ADR-010（双机协作收口与资产同步决策规范）](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)：**4060（`skyler` · 传奇大管家）** 负责总调度、架构与方案评审、最终集成合入、Markdown 决策索引单点维护与母版默认唯一写权；**6800（`DESKTOP-O8Q897J` · 传奇管家）** 承担独立分支/worktree 开发、测试与验收构建、RX 6800 跨显卡视觉与性能回归、按单 Blender 烘焙与算力备援（正式废止按目录固定机器独占写）。`origin/main` 是集成基线，开工、切机、改共享文件和推送前须按[双机同步](docs/04-运行与交接手册/开发工具与会话交接.md#双机同步)与防撞车五条铁律核对远端、决策 ID 与基线 SHA；无法核验远端时标「旧快照」并暂停冲突写入。工具状态以当前机器实测为准。

## 0. 文档权威层级与开工 3 问（防跑偏红线）

- **唯一权威层级（下级不得覆盖上级排期或参数）**：
  - **L0 目标与唯一当前主线**：[项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md) + [产品设计](docs/01-产品与设计/产品设计.md)（做什么）+ [实施计划](plan/实施计划.md)顶部业务主线与 P0～P5 看板（当前只做什么）。临时演示/录像切片不得反向篡改 L0 排期。
  - **L1 三大机读硬契约**：[world-contract.json](tools/map-pipeline/world-contract.json)（地图）、[character-contract.json](tools/asset-pipeline/character-contract.json)（角色与换装）、[motion-contract.json](tools/motion-pipeline/motion-contract.json)（动作与商用许可）是唯一数值事实源；配套文字见[地图生产规范](docs/03-工业化生产管线/地图资产生产规范.md)与[模块化生产方案](docs/03-工业化生产管线/模块化美术资产生产方案.md)。
  - **L2 分层领域文档与归档**：统一按五层目录收口于[文档总索引](docs/README.md)（`01-产品与设计 / 02-技术架构与协议 / 03-工业化生产管线 / 04-运行与交接手册 / 05-历史归档`），严禁在 `docs/` 根目录继续平铺新文档。项目决策记录复用既有四份权威入口（`游戏系统设计决策清单.md`、`docs/02-技术架构与协议/adr/`、`plan/实施计划.md`、三大契约），不造重复台账，由 4060 单点维护索引。
- **跨会话开工 3 问**（新建地图、架构或跨模块改动动工前，先简短核对以下三项）：
  1. **阶段核对**：本次任务是否落在[实施计划](plan/实施计划.md)顶部「当前唯一主线聚焦」内？（跨阶段抢跑必须先获确认）
  2. **工业化核对**：是否复用模块化部件与配方管线，而非新建一次性数百/上千行的单图硬编码脚本？
  3. **契约核对**：相机、尺度、高度、切片与导出元数据是否直接对齐 [world-contract.json](tools/map-pipeline/world-contract.json)？

## 1. 产品定位

- **Legendary Online** 是一款面向市场的**多人联机武侠 2.5D 斜视角 ARPG**（安全城镇与郊外探索 + 野外刷怪/BOSS + 装备成长 + 模块化换装与多人同屏社交，浏览器即开即玩）。
- 所有架构设计、代码实现、协议演进、测试与文档均以**真实可玩、可维护、可扩展、可上线运营的成熟产品标准**为准，不采用玩具式、一次性或无法演进的临时实现。
- A01、B01 v1 为视觉基准，禁止将带人物的评审图直接打包成地图。源资产与代码分离，免费优先，采购需单独确认。
- 不提前声明尚未实现、尚未测试或尚未压测的数据和功能。

## 2. 语言与文档规范

- 沟通、文档与代码注释统一使用简体中文（引用第三方 API、协议字段或标准术语除外）。
- `Java`、`Netty`、`Protocol Buffers`、`Maven`、`WebSocket`、`Three.js`、`React`、`TypeScript`、`Vite`、`Vitest`、`pnpm`、`MySQL`、`Redis`、`Kafka`、`Spring Boot` 等技术标识保留原文。
- 类名、方法名、变量名、配置键、命令和路径保持原始技术写法。
- 目录分工：
  - `docs/00-项目全景与工具能力总览.md`：架构、全工具链、工作台、契约、Skill 与 `us-assets:` 资产摆放单一总览；
  - `plan/实施计划.md`：唯一业务主线、P0～P5 任务拆解与 S0～S7 交付台账；
  - `docs/01-产品与设计/`：[产品设计](docs/01-产品与设计/产品设计.md)、[游戏系统设计决策清单](docs/01-产品与设计/游戏系统设计决策清单.md)、[城镇与郊外美术协作指南](docs/01-产品与设计/城镇与郊外美术协作指南.md)；
  - `docs/02-技术架构与协议/`：[技术架构](docs/02-技术架构与协议/技术架构.md)、[协议规划](docs/02-技术架构与协议/协议规划.md)、[大世界区块规划与双机总分工](docs/02-技术架构与协议/大世界区块规划与双机总分工.md) 与 `adr/`（含 [ADR-010](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)）；
  - `docs/03-工业化生产管线/`：[地图生产](docs/03-工业化生产管线/地图资产生产规范.md)、[编辑器](docs/03-工业化生产管线/地图编辑器设计.md)、[模块化生产](docs/03-工业化生产管线/模块化美术资产生产方案.md)、[角色与动画管线](docs/03-工业化生产管线/3D角色资产与动画管线方案.md)、[共享动作与武学](docs/03-工业化生产管线/共享动作库与武学系统设计.md)、[资产管理与共享服同步](docs/03-工业化生产管线/美术资产管理规范.md)；
  - `docs/04-运行与交接手册/`：[本地运行](docs/04-运行与交接手册/本地运行.md)、[开发工具与会话交接](docs/04-运行与交接手册/开发工具与会话交接.md)、[双机远程控制与 Orca 统一工作模式](docs/04-运行与交接手册/双机远程控制与Orca统一工作模式.md)、[性能与压测验收标准](docs/04-运行与交接手册/性能与压测验收标准.md)；
  - `docs/05-历史归档/`：无损历史归档区（仅作追溯，不再指导当前主线）。
- 修改架构、协议、配置表格式、运行方式或验收标准时，必须同步更新对应文档。

## 3. 技术栈基线

- **服务端（`game-server`）**：`Java 21` + `Maven` 多模块单体；实时网络采用 `Netty 4.1` 双协议入口——原生 `TCP`（默认 `9000`，服务于 `game-bot` 与原生客户端）与 `WebSocket` 二进制帧网关（默认 `9001/ws`，服务于 Web 客户端），两条入口共用同一套 14 字节消息头、`Protocol Buffers` 编解码、Session 与 `20 Tick/s` 单线程场景分发链路。
- **通信协议（`game-protocol`）**：`Protocol Buffers`（`.proto` 为跨端唯一事实源）+ 14 字节自定义消息头。
- **轻量 Web 客户端（`game-web-client`）**：`Vite 6` + `React 19` + `TypeScript 5.8` + **`Three.js` 单引擎 2.5D（锁 45° 正交视角，统一承载地面、2.5D 混合遮挡、3D 角色与特效）** + `protobufjs` + `Vitest` + `pnpm`，重 UI 与高清铭牌由 `React 19 + HTML/CSS` 渲染。
- **持久化与基础设施**：`MySQL`（角色与长期存档）、`Redis`（在线状态/缓存/排行）、`Prometheus + Grafana`（运行指标）；`Spring Boot` 管理端与 `Kafka` 事件流按产品里程碑后置接入，不阻塞核心玩法与实时主链路。
- **[主力客户端（`game-unity-client`）](game-unity-client/README.md)**：Unity 6000.0.30f1 LTS + URP，Windows 与 WebGL 共源。`EngineCore` 禁止反向依赖 `WuxiaGame`。
- 模块级细则分别见 [game-server/AGENTS.md](game-server/AGENTS.md) 与 [game-web-client/AGENTS.md](game-web-client/AGENTS.md)。

## 4. 服务端权威与数据驱动红线

- **服务端权威**：客户端只发送操作意图（移动方向/目标、技能编号、输入序号等）；服务端裁决最终坐标、碰撞、技能冷却/范围/命中、伤害、怪物 AI、死亡、掉落与奖励。客户端不得提交最终坐标、伤害值、奖励或怪物死亡状态。
- **线程边界**：Netty 网络线程不直接执行复杂游戏逻辑；进入场景状态变更的操作通过命令队列交由场景 Tick 单线程顺序处理，避免并发修改场景实体。
- **数据驱动优先**：地图阻挡、遮挡地标、怪物属性、技能参数、装备与外观配置优先抽离为结构化 JSON 配置表，禁止在业务代码中持续堆叠魔法数字与硬编码分支。

## 5. 协议演进规则

- `game-protocol/src/main/proto/game_protocol.proto` 是跨端协议唯一事实源。
- 已发布字段编号不得复用；删除字段使用 `reserved` 保留编号与名称；枚举保留 `*_UNSPECIFIED = 0`。
- 破坏性协议变更必须升级协议版本并记录迁移说明。
- 每次协议变更必须同步更新服务端、Web 客户端协议层、双端测试与 `docs/02-技术架构与协议/协议规划.md`（执行流程见 `.agents/skills/proto-sync/SKILL.md`）。

## 6. 实现、注释与测试验证

- 已明确的任务按范围连续推进。可复用的发现、已验证的修复、规范和交接资料及时写回项目，按独立成果小步提交、直接推送 `main`，无需逐次请示、强制 PR 或等其他工作线一起合入。若本次任务另有限制，以当次要求为准。
- 新美术方向或大范围替换仍先给 1～2 个样例；认可样例与批准批量制作、发布分开记录。采购、不可逆操作另行确认。跨机与并行任务须按 [ADR-010](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) 使用独立分支/worktree 与单写者边界，只提交自己负责的改动，保护既有未提交现场，严禁 `git checkout -- .` 或强推共享分支。

- 保持改动范围清晰，不做无关重构；新增抽象必须服务于真实复杂度。
- 关键网络、并发、协议、场景、战斗与渲染核心逻辑需补充清晰中文注释，说明设计目的、线程/权威边界与边界条件。
- 修改后必须执行与改动范围匹配的聚焦验证：
  - 服务端 / 协议 / Bot 改动：根目录执行 `mvn clean test`（或对应模块聚焦测试）；
  - Web 客户端改动：`game-web-client` 目录执行 `pnpm typecheck`、`pnpm test`、`pnpm build`；
  - 交付前执行 `git diff --check`。
- 未实际执行的测试不得声称已通过；涉及真实联调、数据库或外部服务时明确区分已验证与未验证项。

## 7. 项目级 Skills

- 仅针对高频、多步骤、易漏项的固定工程流程沉淀项目级 Skill，存放于 `.agents/skills/`（Codex 与 Antigravity 共用此目录）：
  - `repo-governance`（`.agents/skills/repo-governance/SKILL.md`）：仓库目录分层、四层资产与 `us-assets:` 同步边界及 `check-repo-hygiene.mjs` 0 断链体检流程；
  - `proto-sync`（`.agents/skills/proto-sync/SKILL.md`）：跨端协议变更与同步校验流程；
  - `map-region-pipeline`（`.agents/skills/map-region-pipeline/SKILL.md`）：地图契约校验、模块化建筑/区域配方批烘、受控精绘与地图编辑器双端导出流程；
  - `character-asset-pipeline`（`.agents/skills/character-asset-pipeline/SKILL.md`）：3D 角色素体/头模/换装挂件建模、烘焙瘦身（512 WebP、≤ 1.8 MB）与空场景回导验真流程；
  - `motion-combat-bake`（`.agents/skills/motion-combat-bake/SKILL.md`）：共享动作库迁移、武学招式离线烘焙、动捕许可门禁、`120 Hz` 回归与一招四对照验收流程；
  - [unity6-urp-wuxia](.agents/skills/unity6-urp-wuxia/SKILL.md)：Unity 6 主力客户端开发、URP 双档、角色与构建验收。
  - `visual-qa-loop`（`.agents/skills/visual-qa-loop/SKILL.md`）：1080p/1440p 实景视觉 QA、7 步证据返修环与 Three.js 性能剖析流程。
- 子代理只在任务边界清晰、适合并行推进时使用，不作为默认流程。
