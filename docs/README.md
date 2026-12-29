# Legendary Online 文档总索引

> 本索引按 **五层语义目录（Diátaxis + L0/L1/L2 权威层级）** 统一收口，严禁在 `docs/` 根目录平铺新文件。任何文档或目录调整须遵守 [repo-governance](../.agents/skills/repo-governance/SKILL.md) 并运行 `node scripts/check-repo-hygiene.mjs` 确保全仓 0 断链。

## 新会话 30 秒必读入口（2026-12-29 Unity 6 自由 3D 里程碑）

1. **[根 AGENTS.md](../AGENTS.md)**：唯一 AI 工程协作真源（Unity 6000.0.30f1 LTS URP 自由 3D 高武方向、两层程序集红线与 4 大主力 Skill 触发索引）；
2. **[ADR-011 全面切换 Unity 6 自由 3D 高武架构里程碑](02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)**：架构切换决策、实测数据、开放资产防锁死底线与历史归档边界；
3. **[3D自由高武客户端总体技术方案](02-技术架构与协议/3D自由高武客户端总体技术方案.md)**：未来 6 个月自由 3D 相机、高武轻功战斗、360° 立体大世界与模块化时装硬核技术蓝图；
4. **[项目全景与工具能力总览](00-项目全景与工具能力总览.md)** · **[实施计划](../plan/实施计划.md)** · **[开发工具与会话交接](04-运行与交接手册/开发工具与会话交接.md)**。

---

## 01 · 产品目标与设计决策（`docs/01-产品与设计/` · L0 最高权威）

| 文档 | 核心内容 |
| --- | --- |
| [产品设计](01-产品与设计/产品设计.md) | 中大型 3D 自由视角高武时代武侠游戏产品定位、方案 A 清雅水墨天刀、自由 3D/2.5D 双视角与端游玩法总纲 |
| [游戏系统设计决策清单](01-产品与设计/游戏系统设计决策清单.md) | 01～40 项产品与技术决策编号台账（含 ADR-011 演进修订注记） |

## 02 · 技术架构、协议与决策记录（`docs/02-技术架构与协议/` · L1）

| 文档 | 核心内容 |
| --- | --- |
| [3D自由高武客户端总体技术方案](02-技术架构与协议/3D自由高武客户端总体技术方案.md) | **核心蓝图**：`EngineCore`/`WuxiaGame`/`WuxiaNet` 分层、自由 3D/2.5D 双视角、55 骨动作与轻功、360° 立体世界与多端画质分级 |
| [新老兼容边界与技术债台账](02-技术架构与协议/新老兼容边界与技术债台账.md) | `game-web-client/` 封存边界、残留旧 `game-client` 工具清单、浅色下摆 AO、WebGL 形变/Shader 与联机演进台账 |
| [技术架构](02-技术架构与协议/技术架构.md) | Unity 6000.0.30f1 URP 主力客户端 + Java 21 Netty 权威服务端双端总体架构与并发红线 |
| [协议规划](02-技术架构与协议/协议规划.md) | 14 字节自定义消息头、Protobuf 字段演进规范与消息目录 |
| [大世界区块规划与双机总分工](02-技术架构与协议/大世界区块规划与双机总分工.md) | 临川 `A01～A12` 主城与城郊 `B00～B05` / 秘境 `C01` 空间拓扑规划与协同索引 |
| [ADR-011](02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) · [ADR-010](02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md) · [ADR-009](02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)（已替代） · [ADR-008](02-技术架构与协议/adr/ADR-008-客户端主线切换为Web.md)（已替代） | 架构决策全序列（ADR-011 为现行最高客户端架构决策） |

## 03 · 工业化生产管线与资产规范（`docs/03-工业化生产管线/` · L1/L2）

| 文档 | 核心内容 |
| --- | --- |
| [美术资产管理规范](03-工业化生产管线/美术资产管理规范.md) | 开放资产防锁死底线、三层单一真源、`LEGENDARY_ASSETS_ROOT`、`us-assets:` 同步与四步交付验收门禁 |
| [混元3D资产生成与减面接入规范](03-工业化生产管线/混元3D资产生成与减面接入规范.md) | 6800 混元 3D Studio V3.6 图生角色高模与道具/挂件源件生成、Blender HIP 33.8k 保颜减面与许可规范 |

> 注：Unity 6 自由 3D 地图、原创天刀角色/高武战斗与双机实操 SOP 已全面沉淀为 4 个项目级 Skills：[unity6-urp-wuxia](../.agents/skills/unity6-urp-wuxia/SKILL.md)、[wuxia-3d-world-pipeline](../.agents/skills/wuxia-3d-world-pipeline/SKILL.md)、[wuxia-character-and-combat](../.agents/skills/wuxia-character-and-combat/SKILL.md)、[dual-machine-unity-ops](../.agents/skills/dual-machine-unity-ops/SKILL.md)。旧 Three.js 2.5D 切片与 MPFB2 53 骨管线文档已无损归档至 `docs/05-历史归档/`。

## 04 · 运行手册、双机协作与验收（`docs/04-运行与交接手册/`）

| 文档 | 核心内容 |
| --- | --- |
| [开发工具与会话交接](04-运行与交接手册/开发工具与会话交接.md) | **新版 4060 + 6800 双机同版 Unity 6000.0.30f1 分工规范**、`.unity`/`.asset` 防冲突、≥ 500 MB 流量门槛、`unity-mcp v10.4.0` 与会话交接 |
| [双机远程控制与Orca统一工作模式](04-运行与交接手册/双机远程控制与Orca统一工作模式.md) | Tailscale + OpenSSH + Orca 双向配对（4060 传奇大管家 ↔ 6800 传奇管家）、远程 worktree 与排障清单 |
| [本地运行](04-运行与交接手册/本地运行.md) | Unity 6 主力客户端资产同步/Win64/WebGL 构建预览、Java 服务端启动命令与历史 Web 原型参考 |
| [性能与压测验收标准](04-运行与交接手册/性能与压测验收标准.md) | PC 旗舰 / WebGL 均衡画质分级实测口径、60 FPS 目标与单服 500 在线压测标准 |

## 视觉圣经、评审证据与历史归档

| 目录 / 文档 | 说明 |
| --- | --- |
| [Unity 6 URP 武侠视觉圣经](art-review/unity6-urp-wuxia-style-bible.md) | **现行视觉权威**：方案 A「清雅水墨天刀」参数、PCFlagship/WebBalanced 双档、临川 12 块与五角演武实测证据 |
| [art-review/prototypes/README.md](art-review/prototypes/README.md) · [round-01](art-review/round-01/README.md) · [S1-A01](art-review/S1-A01/README.md) · [S1-heroes](art-review/S1-heroes/README.md) | 历史评审原图与视频证据（原位保留，防断链） |
| [05-历史归档/README.md](05-历史归档/README.md) | **无损历史归档区（9 份旧 2.5D/Three.js 规范）**：仅供历史追溯，严禁作为当前 Unity 6 开发依据 |
