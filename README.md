# Legendary Online

面向桌面旗舰与多端扩展的**中大型 3D 自由视角高武时代武侠游戏**（无缝立体大主城与连续城郊探索 + 高武轻功动作战斗 + 高颜值原创角色与模块化时装 + 多人联机江湖社交与经济）。

> **2026-12-29 架构里程碑锁定（[ADR-011](docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)）**：项目唯一主力客户端已正式切换为 **`game-unity-client/`（Unity 6000.0.30f1 LTS + URP 17）**，锁定方案 A「清雅水墨天刀」与「默认自由 3D 第三人称 + 一键切 2.5D 兼容视角」方向。原 Three.js 轻量原型 **`game-web-client/` 已封存为只读历史参考**（见 [game-web-client/README.md](game-web-client/README.md)）。

## 技术栈基线

- **唯一主力客户端（[`game-unity-client/`](game-unity-client/README.md)）**：`Unity 6000.0.30f1 LTS` + `URP 17.0.3` + `Addressables 2.3.16` + `InputSystem 1.11.2`。
  - 强制两层单向架构：`Assets/EngineCore/`（通用引擎底座）→ `Assets/WuxiaGame/`（高武武侠业务层）+ `Assets/WuxiaGame/Editor/`（Editor 专属构建与 `CoplayDev/unity-mcp v10.4.0` 隔离校验）；
  - **快速迭代期验证铁律（先做产品再优化）**：日常功能、地图与美术迭代**仅构建并验证 Win64 单端**（编译 0 报错、无紫材质/崩溃/关键报错、关键功能或视觉实拍目检），彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线，并**禁止非主人要求下自发编写或运行 FPS / 显存 / 批次数 / `0 B GC` / GPU 分项耗时基准压测**。`PCFlagship`（Win64 / `URP_PC_Ultra`）为唯一画质验收真源，绝不为 WebGL 降配 PC；WebGL（`URP_WebGL_Medium`，首包 `≤ 20 MB`，历史 12 块临川已实测 **18.323 MB**）与帧率/显存/批次数指标统一降级为**后期发布 / 专项性能优化参考指标（仅产品成型或主人明确要求压测 / 发 Web Demo 时启用）**；未来移动端按 `URP_Mobile_High` 独立分级；
  - **反积木化 / 反泥塑化硬红线**：严禁 C# 代码拼最终古建外观，严禁用 AI 图生 3D 生成 5–10 m 大型古建或近景写实主角脸（Tripo 仅限 `0.5–1.5 m` 小摆件）；全面确立「高精写实中国古建模块化套件（Modular Kit）+ Trim Sheet PBR + 真实扫描山岩/多层 3D 植被 + Unity 6 URP 17 写实光影四件套（GPU Baked Lightmap + APV + SSAO + 4K HDRI/大气雾/ACES）+ CC4/`CCiC-Unity-Tools 2.2.7` 角色」标准，**先完成 `100 m × 100 m` 天刀级写实样板角实拍验真，主人点头后再铺开 1 km 大世界**；
  - 当前已交付临川完整 12 块立体主城（`A01～A12`、三运河八拱桥）与五角色 55 骨 Humanoid 共享演武（起云 → 流风 → 归雪、闪避、轻功、格挡、晴/雨/雪与昼夜切换）。
- **Java 权威服务端（[`game-server/`](game-server/AGENTS.md)）**：`Java 21` + `Maven` 多模块单体 + `Netty 4.1`（TCP `9000` + WebSocket `9001/ws` 双协议接入）+ `20 Tick/s` 单线程场景队列 + `MySQL` / `Redis`。
- **跨端通信协议（`game-protocol/`）**：`Protocol Buffers`（`game_protocol.proto` 唯一事实源）+ 14 字节大端序自定义消息头。
- **开放资产防锁死管线**：高精写实古建 Modular Kit、高密度可平铺真实扫描 PBR（Trim Sheet）、真实扫描山岩/多层 3D 植被、CC4 + `CCiC-Unity-Tools 2.2.7` / Blender 4.5 55 骨 Unity Humanoid FBX、CC0/开源动捕与 JSON 招式/城建配方，统一由 6800 不限流宽带落盘并永存开放格式于 `LEGENDARY_ASSETS_ROOT`（与云端 `us-assets:legendaryGame-assets`）。
- **历史封存原型（[`game-web-client/`](game-web-client/README.md)）**：原 `Vite 6 + React 19 + Three.js 2.5D` 轻量原型，已封存只读，不再开发新功能。

## 快速启动（Unity 6 主力客户端）

新机器或新会话先读唯一工程契约 **[AGENTS.md](AGENTS.md)**、[项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md) 与 [开发工具与会话交接](docs/04-运行与交接手册/开发工具与会话交接.md)。

```powershell
# 1. 仓库根目录运行结构与 0 断链体检
node scripts/check-repo-hygiene.mjs

# 2. 同步开放源资产至被忽略的 Local 目录并构建 Unity 6 客户端（先关闭同工程 Editor）
cd game-unity-client
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'  # 按本机实际资产盘路径设置
./sync-assets.ps1
./build.ps1 Win64      # 输出 Builds/Windows/Legendary.exe（日常唯一构建与画质验收端）
# 以下 WebGL 命令仅在后期发布 / 主人明确要求发 Web Demo 时启用：
# ./build.ps1 WebGL    # 后期发布参考校验（首包 ≤ 20 MB 参考指标）
# node serve-webgl.cjs 8090
# 浏览器打开 http://127.0.0.1:8090/
```

如需启动 Java 权威服务端（可选，后续 M4 接入 `WuxiaNet` 联机）：

```powershell
mvn -pl game-server/game-server-bootstrap -am install -DskipTests
mvn -f game-server/game-server-bootstrap/pom.xml exec:java
```

## 文档与规范导航

全套文档已按五层目录收口至 **[文档总索引（docs/README.md）](docs/README.md)**，核心入口：

- **里程碑与总纲**：[AGENTS.md](AGENTS.md) · [ADR-011 全面切换 Unity 6 自由 3D 高武里程碑](docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) · [项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md) · [产品设计](docs/01-产品与设计/产品设计.md) · [实施计划（M0～M5 主线）](plan/实施计划.md)
- **技术架构与治理**：[3D自由高武客户端总体技术方案](docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md) · [新老兼容边界与技术债台账](docs/02-技术架构与协议/新老兼容边界与技术债台账.md) · [技术架构](docs/02-技术架构与协议/技术架构.md) · [协议规划](docs/02-技术架构与协议/协议规划.md) · [Unity 6 URP 武侠视觉圣经](docs/art-review/unity6-urp-wuxia-style-bible.md)
- **资产与双机协作**：[美术资产管理规范](docs/03-工业化生产管线/美术资产管理规范.md) · [混元3D资产生成与减面接入规范](docs/03-工业化生产管线/混元3D资产生成与减面接入规范.md) · [开发工具与会话交接](docs/04-运行与交接手册/开发工具与会话交接.md) · [双机远程控制与 Orca](docs/04-运行与交接手册/双机远程控制与Orca统一工作模式.md) · [本地运行](docs/04-运行与交接手册/本地运行.md) · [性能与压测验收标准](docs/04-运行与交接手册/性能与压测验收标准.md)
- **项目级 Unity 6 Skills**：[unity6-urp-wuxia](.agents/skills/unity6-urp-wuxia/SKILL.md) · [wuxia-3d-world-pipeline](.agents/skills/wuxia-3d-world-pipeline/SKILL.md) · [wuxia-character-and-combat](.agents/skills/wuxia-character-and-combat/SKILL.md) · [dual-machine-unity-ops](.agents/skills/dual-machine-unity-ops/SKILL.md)
- **历史归档区（仅供追溯）**：[docs/05-历史归档/](docs/05-历史归档/README.md) · [game-web-client/README.md](game-web-client/README.md) · [ADR-008](docs/02-技术架构与协议/adr/ADR-008-客户端主线切换为Web.md) / [ADR-009](docs/02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md) / [ADR-010](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)
