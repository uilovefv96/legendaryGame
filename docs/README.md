# Legendary Online 文档总索引

> 本索引按 **五层语义目录（Diátaxis + L0/L1/L2 权威层级）** 统一收口，严禁在 `docs/` 根目录继续平铺新增文档。任何文档或目录调整须遵守 [repo-governance](../.agents/skills/repo-governance/SKILL.md) 并运行 `node scripts/check-repo-hygiene.mjs` 确保全仓 0 断链。

## 新会话 30 秒必读入口

1. **[项目全景与工具能力总览](00-项目全景与工具能力总览.md)**：架构、三大机读契约、全部 CLI/工作台、6 个 Skill 与 `us-assets:` 四层资产规范一页看全；
2. **[实施计划](../plan/实施计划.md)**：顶部唯一业务主线与 P0～P5 阶段任务拆解；
3. **[开发工具与会话交接](04-runbooks/开发工具与会话交接.md)**：双机同步、MCP 模板与外部开源工具实测选型。

---

## 01 · 产品目标与设计决策（`docs/01-vision/` · L0 最高权威）

| 文档 | 核心内容 |
| --- | --- |
| [产品设计](01-vision/产品设计.md) | 2.5D 写实武侠 ARPG 产品定位、主城/城郊探索、端游 UI 与经济玩法总纲 |
| [游戏系统设计决策清单](01-vision/游戏系统设计决策清单.md) | 01～40 项已确认产品与技术决策编号台账（不含实现状态） |
| [城镇与郊外美术协作指南](01-vision/城镇与郊外美术协作指南.md) | A01/B01 历史厚重感评审标准、双机职责与多 Agent 协作边界 |

## 02 · 技术架构与空间分工（`docs/02-architecture/` · L1）

| 文档 | 核心内容 |
| --- | --- |
| [技术架构](02-architecture/技术架构.md) | 纯 Three.js 单引擎 2.5D + React 19 重 UI + Java 21 Netty 权威服务端分层与性能红线 |
| [协议规划](02-architecture/协议规划.md) | 14 字节自定义消息头、Protobuf 字段演进规范与消息目录 |
| [大世界区块规划与双机总分工](02-architecture/大世界区块规划与双机总分工.md) | `A01～A06 / B00～B05 / C01` 拓扑、三层量产 SOP 与 8 工作线分工 |
| [ADR-008](02-architecture/adr/ADR-008-客户端主线切换为Web.md) / [ADR-009](02-architecture/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md) | 已定稿架构决策记录 |

## 03 · 工业化生产管线与资产规范（`docs/03-pipelines/` · L1/L2）

| 文档 / 契约 | 核心内容 |
| --- | --- |
| [模块化美术资产生产方案](03-pipelines/模块化美术资产生产方案.md) | 角色换装与大主城建筑模块化部件、配方与工作台复用标准 |
| [地图资产生产规范](03-pipelines/地图资产生产规范.md) | 基于 [world-contract.json](../tools/map-pipeline/world-contract.json) 的母版、多通道切片、精绘与实景验收红线 |
| [地图编辑器设计](03-pipelines/地图编辑器设计.md) / [编辑器与角色协作约定](03-pipelines/地图编辑器与角色协作约定.md) | 独立地图编辑器双端同源导出、A01 对表与 P1 行波风场交接 |
| [3D角色资产与动画管线方案](03-pipelines/3D角色资产与动画管线方案.md) / [角色美术精修规范](03-pipelines/角色美术精修规范.md) | 基于 [character-contract.json](../tools/asset-pipeline/character-contract.json) 的 MPFB2 素体、头模、换装与瘦身规范 |
| [共享动作库与武学系统设计](03-pipelines/共享动作库与武学系统设计.md) / [武学动作生产与验收规范](03-pipelines/武学动作生产与验收规范.md) | 基于 [motion-contract.json](../tools/motion-pipeline/motion-contract.json) 的多源重定向、武学编排与 120Hz 验收 |
| [美术资产管理规范](03-pipelines/美术资产管理规范.md) | 四层存储隔离规范 + **共用美国服 `us-assets:legendaryGame-assets` (`rclone`) 同步 SOP** |

## 04 · 运行手册、交接与验收（`docs/04-runbooks/`）

| 文档 | 核心内容 |
| --- | --- |
| [本地运行](04-runbooks/本地运行.md) | Web/Java 启动命令、全部开发工作台 URL、压缩与离线视觉回归命令 |
| [开发工具与会话交接](04-runbooks/开发工具与会话交接.md) | 双机 Git 同步、`check-workstation.ps1`、MCP 配置模板与开源工具实测记录 |
| [性能与压测验收标准](04-runbooks/性能与压测验收标准.md) | 四档画质、常规 60 FPS、密集 ≥45 FPS 与单服 500 在线压测口径 |

## 评审证据与历史归档

| 目录 | 说明 |
| --- | --- |
| [art-review/round-01/README.md](art-review/round-01/README.md) | A01 古城门 v1、B01 竹溪石桥 v1 视觉基准原图（原位固定） |
| [art-review/S1-A01/README.md](art-review/S1-A01/README.md) | A01 白模、双镜头 V01 与古城门实机对照证据 |
| [art-review/S1-heroes/README.md](art-review/S1-heroes/README.md) | 青衫剑客 V1～V5、Quaternius Q1/Q2 与流云三式录像对照 |
| [archive/README.md](archive/README.md) | 无损历史归档区（已演进或早期试制流水账，仅作追溯，不再指导当前主线） |
