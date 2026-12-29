# Legendary Online 协作规则（唯一 AI 工程真源）

> **里程碑锁定（2026-12-29 · [ADR-011](docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)）**：本文件是全仓库**唯一权威 AI 工程协作真源**。项目已正式切换并锁定为**「中大型 3D 自由视角高武时代武侠游戏（长期迭代、持续发展）」**，唯一主力客户端为 **`game-unity-client/`（Unity 6000.0.30f1 LTS + URP 17）**。
>
> **历史归档隔离红线**：[docs/05-历史归档/](docs/05-历史归档/README.md)、封存的 [game-web-client/](game-web-client/README.md)（旧 Three.js 2.5D 原型）、[ADR-008](docs/02-技术架构与协议/adr/ADR-008-客户端主线切换为Web.md)、[ADR-009](docs/02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md) 与旧 2D/PixiJS 方案**仅供历史回溯，严禁作为当前任何新开发、架构设计或美术验收的依据**。

---

## 0. 文档权威层级与开工 3 问（防跑偏红线）

- **唯一权威层级（下级不得覆盖上级排期或决策）**：
  - **L0 长期目标与当前主线**：[ADR-011](docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) + [项目整体开发总规划与双机协同路线图](docs/04-运行与交接手册/项目整体开发总规划与双机协同路线图.md) + [项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md) + [产品设计](docs/01-产品与设计/产品设计.md) + [大地图 1km/2km 与人物 2.0 Gate 2 审签真源](docs/01-产品与设计/gate2-world-and-char20/README.md)（[大地图规划书](docs/01-产品与设计/gate2-world-and-char20/world-prototype-plan.md) · [人物 2.0 标准](docs/01-产品与设计/gate2-world-and-char20/character-2.0-prototype-plan.md)）+ [实施计划](plan/实施计划.md)顶部 M0～M5 里程碑主线。
  - **L1 核心技术蓝图与红线**：[3D自由高武客户端总体技术方案](docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md) + [Unity6客户端全链路生产总图与工具清单](docs/03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md) + [人物 2.0 双阶段管线方案](docs/03-工业化生产管线/character-pipeline-2.0-plan.md) + [新老兼容边界与技术债台账](docs/02-技术架构与协议/新老兼容边界与技术债台账.md) + [Unity 6 URP 当代新国风武侠视觉圣经](docs/art-review/unity6-urp-wuxia-style-bible.md) + [技术架构](docs/02-技术架构与协议/技术架构.md) + [协议规划](docs/02-技术架构与协议/协议规划.md)（历史试点复盘：[Tripo3D 清溪英雄地标规范（已降级归档）](docs/05-历史归档/tripo3d-qingxi-hero-props-proposal.md)）。
  - **L2 分层领域文档与归档**：统一收口于 [文档总索引](docs/README.md)（`01-产品与设计 / 02-技术架构与协议 / 03-工业化生产管线 / 04-运行与交接手册 / art-review / 05-历史归档`），**严禁在 `docs/` 根目录平铺新文件**。
- **跨会话开工 3 问（动工前先核对）**：
  1. **阶段核对**：任务是否落在 [实施计划](plan/实施计划.md)顶部 M0～M5 当前阶段主线内？
  2. **边界核对**：是否严守 `EngineCore` → `WuxiaGame` 单向依赖、开放资产防锁死与 [新老兼容边界](docs/02-技术架构与协议/新老兼容边界与技术债台账.md)？
  3. **基线核对**：是否已查 `git status -sb` 与 `origin/main` 基线 SHA，确认在独立 worktree 分支推进且不与另一台机器并行写同一 `.unity`/`.asset`？
- **每次开工先列规划铁律（强制前置）**：开展任何研发、美术或地图任务前，必须先列出清晰规划——明确**目标、边界、分级尺度、执行步骤与验收标准**，经确认后再铺开执行，**严禁未定规划即盲目并行摊大饼**。
- **地图 / 角色 4 阶段硬闸口（严禁跳闸直进引擎硬铺）**：所有地图与角色生产均须逐级过闸，严禁跳过可视化原型设计与尺度/跑图时长标定直接进引擎铺正式资产：
  - **Gate 1（立项与尺度标定）**：输出策划尺度与跑图时长表（S/M/L 分级）或角色拆件清单；
  - **Gate 2（可视化原型审签）**：输出**可视化 2D 俯视原型规划图**（含比例尺/等高线/主干动线/视野焦点/跑图秒数/氛围参考）或 **A-Pose 角色概念定妆图**，**经主人审签通过**后方可进入 3D 阶段（大地图 1 km/2 km 与人物 2.0 首批已审签锁定真源见 [docs/01-产品与设计/gate2-world-and-char20/README.md](docs/01-产品与设计/gate2-world-and-char20/README.md)）；
  - **Gate 3（灰盒 / 白模验尺）**：M/L 级地图先做灰盒跑图验尺，角色先做白模 55 骨绑定与动捕验尺；
  - **Gate 4（美术精修与审美一票否决实拍验收）**：完成高精写实 Modular Kit + Trim Sheet PBR、LOD/分包、Unity 6 光影四件套与 PC 旗舰实拍验收（含「写实端游审美一票否决闸口」，WebGL 仅在后期发布 / 明确发 Web Demo 时独立裁剪校验；细则分见 [wuxia-3d-world-pipeline](.agents/skills/wuxia-3d-world-pipeline/SKILL.md) 与 [wuxia-character-and-combat](.agents/skills/wuxia-character-and-combat/SKILL.md)）。

---

## 1. 产品定位、画质与视角铁律

- **长期定位**：中大型 3D 自由视角高武时代武侠游戏（无缝大主城与连续城郊探索 + 高武轻功动作战斗 + 高颜值原创角色与模块化时装 + 多人联机社交与经济）。
- **唯一主力客户端（`game-unity-client/`）**：`Unity 6000.0.30f1 LTS` + `URP 17.0.3` + `Addressables 2.3.16` + `InputSystem 1.11.2`。4060 与 6800 双机均已同版安装并激活 Personal 许可。
- **两层单向程序集红线**：
  - `Assets/EngineCore/`（`EngineCore.asmdef`）：通用相机、分块流送、地形高度、Humanoid 运动/换装/弹簧骨、动作时钟、气候与 HUD 接口；**绝不反向引用 `WuxiaGame`、`Unity.Addressables` 或任何 Editor/MCP 程序集**；
  - `Assets/WuxiaGame/`（`WuxiaGame.asmdef`）：武侠业务、临川世界、招式配方、UI 与着色器，单向引用 `EngineCore`；
  - `Assets/WuxiaGame/Editor/`（`WuxiaGame.Editor.asmdef`，`Editor` 专属）：资产准备、Addressables 打包与 `ClientBuild.CheckPlayerIsolation()` 隔离门禁；`CoplayDev/unity-mcp#v10.4.0` 仅限 Editor，严禁污染 Player 产物。
- **快速迭代期验证铁律（先做产品再优化 · Codex / Gemini 执行者必读）**：
  - **日常仅构建并验证 Win64 单端**：日常功能、地图与美术迭代统一只跑 `./build.ps1 Win64`，彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线；
  - **禁止日常自发跑性能基准压测**：明确提醒 Codex / Gemini 执行者——**非主人明确要求优化时，禁止自发编写或运行 FPS / 显存 / 批次数（`≤ 1200`）/ `0 B GC` / GPU 分项耗时等基准压测套件**；
  - **日常验收仅看三项**：① Win64 编译 0 报错；② 运行无紫材质 / 崩溃 / 关键报错；③ 关键功能或视觉实拍目检。
  - **后期指标降级定位**：原有帧率（`≥ 90/120 FPS`）、批次数（`≤ 1200`）、显存（`≤ 3.5 GB` / `≤ 1.5 GB`）、`0 B GC`、WebGL `20 MB` 首包等指标保留工程价值，**统一降级为「后期发布 / 专项性能优化参考指标（仅产品成型或主人明确要求压测 / 发 Web Demo 时启用）」**。
- **画质与多端铁律（彻底解绑 PC 旗舰开发与 WebGL 预览包）**：
  - **`PCFlagship`（Win64 / `URP_PC_Ultra`）为唯一画质验收真源**：保留 Forward+、4096 阴影、重点灯软阴影、平面水反射、SSAO、GPU Baked Lightmap + APV、HDR 4× MSAA 与 4K HDRI/大气雾/ACES 校色；
  - **WebGL 均衡档（`URP_WebGL_Medium` / `WebBalanced.asset`，首包 `≤ 20 MB`）降级为「后期发布 / 发 Web Demo 时的独立裁剪参考指标」**（历史 12 块临川已实测 **18.323 MB**），彻底取消日常构建与首包门禁；未来移动端（iOS/Android）按 `URP_Mobile_High` 独立分级扩展；
  - **严禁降配红线**：明令禁止任何美术/场景开发工单因迁就 WebGL 而缩水 PC 端高精资产、PBR 分辨率、植被层次或光照烘焙质量。
- **反 Three.js 积木化 / 反 AI 泥塑化三条死红线（2026-12-29 拍板锁定）**：
  - ❌ **严禁再用 C# 代码拼最终古建外观**：代码只负责流式加载、碰撞、玩法与 GPU 实例化；
  - ❌ **严禁再用 AI 图生 3D（Tripo/混元）生成 5–10 m 大型古建或近景写实主角脸**：2026-12-29 H2.5 实耗 70 分试点已实证单张 2K 贴图在大建筑上像素密度崩塌、软边泥塑感无法靠后期烘焙挽救；Tripo 仅限 **`0.5–1.5 m` 小摆件**（余额 230 分、导出仅限 H2.5）与概念参考，严禁用于整图、动态特效或近景写实主角脸；
  - ✅ **「个人学习实用优先」高精写实五大支柱与破局顺序**：① **高精写实中国古建模块化套件（Modular Kit）** + ② **高密度可平铺真实扫描 PBR（石/木/瓦 Trim Sheet，像素密度 `≥ 512–1024 px/m`）** + ③ **真实扫描山岩/国风多层 3D 植被** + ④ **Unity 6 URP 17 写实光影四件套（GPU Baked Lightmap + APV + SSAO + 4K 真实 HDRI/大气雾/ACES 校色）** + ⑤ **CC4 / `CCiC-Unity-Tools 2.2.7` 分层角色**；**强制锁死「先完成 `100 m × 100 m` 天刀级写实样板角实拍验真，主人点头后再铺开 1 km 大世界」**。
- **美术风格与视角基准（2026-12-29 彻底松绑锁定）**：
  - **纯自由 3D 第三人称唯一设计标准**：所有新地图高低差、屋顶落脚、立体轻功与战斗运镜一律只按纯自由 3D 第三人称（右键 360° 环绕 + 滚轮拉近看脸/时装 + 球形防穿墙弹簧臂 + 4K HDRI/远山大气雾天空盒 + 轻功 FOV 联动）设计与验收；现有 `V` 键正交俯视**仅降级为内部调试视角，严禁让 2.5D 拖累后续开发**；
  - **新国风唯美写实画风（反对过度水墨化）**：锁定 **80% 真实古风 PBR 肌理 + 20% 克制东方水墨远景与招式意境**，吸收《天涯明月刀》（清冷东方骨相与清雅光影）×《燕云十六声》（真实历史砖木厚重感与凌厉冷兵器打击感）×《逆水寒》（精致园林烟雨、市井活城与 94.5% 留白极简 UI），遵循 7-2-1 克制配色；B/C 仅作对照；
  - **角色与批量 NPC 原则**：主角走 CC4 + `CCiC-Unity-Tools 2.2.7`（或高精东方写实分层角色资产）；NPC 批量多样性优先走「高精少母版 × 三区动态染色 × 6 Socket 挂件 × ±6% 体型微调」，玩家自由滑块捏脸留待后续阶段再挂标准素头 BlendShape；生产流水线与旗舰标杆规划见 [Unity6客户端全链路生产总图与工具清单](docs/03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md)。
- **开放资产防锁死底线**：全部高价值资产母版永存开放通用格式（高精模块化古建套件、Trim Sheet PBR、真实扫描山岩/植被、CC4/Blender 55 骨 Unity Humanoid FBX 含 6 Socket 与 11 弹簧骨、CC0/开源动捕、Poly Haven PBR、纯 JSON 招式与城建配方），统一由 6800 不限流宽带下载并存放在 `LEGENDARY_ASSETS_ROOT` 与云端 `us-assets:legendaryGame-assets`，经同步脚本进入被忽略的 `Assets/WuxiaGame/Art/Local/`；**严禁 `> 2 MB` 二进制资产直接进 Git**。

---

## 2. 服务端权威、协议与模块边界

- **Java 权威服务端（`game-server/`）**：`Java 21` + `Maven` 多模块单体 + `Netty 4.1`（TCP `9000` + WebSocket `9001/ws` 双入口）+ `20 Tick/s` 单线程场景队列 + `MySQL` / `Redis`。详细约束见 [game-server/AGENTS.md](game-server/AGENTS.md)。
- **服务端权威红线**：客户端只上报操作意图（移动方向/目标、招式 ID、输入序号）；最终坐标、碰撞、冷却、命中、伤害、掉落、奖励由服务端裁决。`game-unity-client/` 当前离线演武的本地接触窗与顿帧属于表现层验证，不替代服务端裁决。
- **跨端协议唯一事实源**：`game-protocol/src/main/proto/game_protocol.proto`（14 字节自定义消息头 + Protobuf），禁止复用已发布字段编号，删除字段必须 `reserved`，枚举保留 `*_UNSPECIFIED = 0`。协议变更必须执行 [proto-sync](.agents/skills/proto-sync/SKILL.md)。
- **封存模块边界**：`game-web-client/` 为历史 Three.js 2.5D 原型，已封存只读（见 [game-web-client/README.md](game-web-client/README.md) 与 [game-web-client/AGENTS.md](game-web-client/AGENTS.md)），不安排新功能开发。

---

## 3. 新版 4060 + 6800 双机协作分工摘要

遵循 [ADR-010](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) 防撞车五条铁律与 [ADR-011](docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 同版 Unity 6 协同升级（完整细则见 [开发工具与会话交接](docs/04-运行与交接手册/开发工具与会话交接.md) 与 [dual-machine-unity-ops](.agents/skills/dual-machine-unity-ops/SKILL.md)）：

- **4060（`skyler` · RTX 4060 8 GB · 计费 Wi-Fi 门槛 ≥ 500 MB 先汇报确认 · Antigravity/Gemini 主力）**：总控调度、`main` 集成与终审、架构设计与施工蓝图、C# 逻辑编码与独立分支验证、Codex 云端 `imagegen` 概念定妆、文档与 Skill 治理、本机 Unity 6000.0.30f1 调试验证、默认持有 `us-assets:` 母版写权与 Markdown 决策索引单点维护权。
- **6800（`DESKTOP-O8Q897J` · RX 6800 16 GB · 不计费宽带 · Codex 主力）**：外部高精写实 3D 资产包（Modular Kit / Trim Sheet / 山岩植被 / CC4）不限流直下并落盘 `LEGENDARY_ASSETS_ROOT`、Blender 4.5 RX 6800 HIP 装配/减面与 55 骨精绑、AI 3D（仅限 `0.5–1.5 m` 小摆件，余额 230 分 / 仅限 H2.5）、Unity 6000.0.30f1 GPU 光照烘焙/APV/重渲染 / Addressables / Win64 单端日常构建与 1080p 真机实拍（WebGL 裁剪仅在后期发布 / 发 Web Demo 时按需执行）、`CoplayDev/unity-mcp` 实时联调。
- **Unity 序列化防冲突硬规则**：两机**严禁**向同一分支并行修改同一 `.unity` 场景、`.prefab` 或 `.asset` 序列化文件；必须使用可读任务名独立 worktree 分支（`<模块>-<具体任务>`）并按职责切分交接，严禁 `git checkout -- .` 或强推共享分支。

---

## 4. 项目级 Skills 按需触发索引（`.agents/skills/`）

### 4.1 现行主力 Unity 6 3D 高武 Skills（4 个核心）

| Skill | 路径 | 何时必须先读 |
| --- | --- | --- |
| **`unity6-urp-wuxia`** | [SKILL.md](.agents/skills/unity6-urp-wuxia/SKILL.md) | 修改 `game-unity-client` URP 双档、写实光影四件套（GPU Lightmap + APV + SSAO + 4K HDRI/ACES）、`EngineCore`/`WuxiaGame`、Addressables、`unity-mcp v10.4.0` 隔离或执行构建验收 |
| **`wuxia-3d-world-pipeline`** | [SKILL.md](.agents/skills/wuxia-3d-world-pipeline/SKILL.md) | 制作或修改 360° 自由 3D 地图、100 m 写实样板角、高精 Modular Kit + Trim Sheet PBR、真实扫描山岩/3D 植被、桥梁/水系/碰撞与晴/雨/雪三天气 |
| **`wuxia-character-and-combat`** | [SKILL.md](.agents/skills/wuxia-character-and-combat/SKILL.md) | 生产高颜值写实角色（CC4 + `CCiC-Unity-Tools 2.2.7` 分层主角、55 骨/6 Socket/11 弹簧骨）、批量 NPC 染色裂变或高武招式/轻功/顿帧/剑弧验收 |
| **`dual-machine-unity-ops`** | [SKILL.md](.agents/skills/dual-machine-unity-ops/SKILL.md) | 跨 4060 + 6800 派单、worktree 命名与回收、Unity 场景防冲突、≥ 500 MB 流量审批、`LEGENDARY_ASSETS_ROOT` 同步与运行态 6 层验收 |

### 4.2 全仓通用治理与协议 Skills

| Skill | 路径 | 何时必须先读 |
| --- | --- | --- |
| **`repo-governance`** | [SKILL.md](.agents/skills/repo-governance/SKILL.md) | 新增/重构文档、归档历史资料、校验资产摆放与执行 `check-repo-hygiene.mjs` 0 断链体检 |
| **`proto-sync`** | [SKILL.md](.agents/skills/proto-sync/SKILL.md) | 修改 `game_protocol.proto`、新增消息或调整跨端协议字段 |

> **历史封存 Skills（仅限维护封存 `game-web-client/` 原型，新 Unity 6 任务禁止套用）**：`map-region-pipeline`、`character-asset-pipeline`、`motion-combat-bake`、`visual-qa-loop`（为兼容仓库卫生脚本暂保留原位并已贴历史提示条）。

---

## 5. 语言、代码质量、Git 与交付门禁

- **语言规范**：沟通、文档、代码注释与 Git commit message 正文统一使用**简体中文**（可保留 Conventional Commits 前缀，如 `feat(unity-client): ...`、`docs(milestone): ...`；技术标识、类名、命令与路径保持原文）。
- **先审后提交**：开发或文档任务完成且本地验证通过后，默认停在工作区**未提交状态**汇报改动摘要与验收结果，经明确授权后再按路径暂存提交；合并共享分支与推送远端按各自授权执行。
- **体积与安全红线**：Git 单文件硬限 **`≤ 2 MB`**（仅历史白名单与既定 `.gitattributes` 原型视频除外，严禁新增超限二进制）；严禁提交 `.env.local`、`rclone.conf`、本机 MCP 配置、私钥或真实内网/公网凭据。
- **聚焦验证门槛**：
  - 文档 / 治理 / Skill 改动：根目录执行 `node scripts/check-repo-hygiene.mjs`（必须 **0 errors、0 断链**）与 `git diff --check`；
  - Unity 6 客户端改动（遵循「快速迭代期验证铁律」）：在 `game-unity-client/` 执行对应 `./sync-assets.ps1`、`./build.ps1 Win64`、Player 隔离检查，验收仅看三项：① Win64 编译 0 报错；② 运行无紫材质 / 崩溃 / 关键报错；③ 关键功能或视觉实拍目检（**日常不跑 WebGL 构建，也不自发跑 FPS / 显存 / 批次数 / 0 B GC / GPU 分项耗时基准压测**）；
  - 服务端 / 协议 / Bot 改动：根目录执行 `mvn clean test`（或对应模块聚焦测试）；
  - 未实际执行的构建、测试或实机验收严禁声称已通过。
