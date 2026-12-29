# 历史归档文档（Archive）

本目录用于**无损归档**已演进、已被新里程碑架构替代或属于早期过程性试制阶段的历史文档。

- **治理原则**：遵守 `z-init` 与 [repo-governance](../../.agents/skills/repo-governance/SKILL.md) 规范，绝不静默删除历史背景资料，也不让过期 2D/PixiJS、纯 Three.js 2.5D 锁视角旧规范继续留在主线目录误导新会话与 AI Agent。
- **使用边界**：本目录内文档**仅供历史追溯与复盘对账，严禁作为当前 Unity 6 自由 3D 高武客户端开发的架构、管线或验收依据**。现行唯一权威入口请查阅根 [AGENTS.md](../../AGENTS.md)、[ADR-011 全面切换 Unity 6 自由 3D 高武架构里程碑](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)、[3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) 与 [文档总索引](../README.md)。

## 重点经验复用沉淀（供后续其他 Web 3D / Three.js 项目直接复用）

- **[Three.js 实战经验与后续 Web 3D 项目复用指南](ThreeJS实战经验与后续Web3D项目复用指南.md)**：完整沉淀 `game-web-client/`（4.21 MB 首包 / 0.668 s READY / 143.6 rAF/s）选型分水岭、6 个实战硬坑根治方案（5Hz 名牌滞后、跨 manifest Socket 回退、跨区碰撞与遮挡、94.5% 净空轻盈 HUD、AI 模型隐藏几何与退化切线清洗、晴雪融合）、可直接拷走的源码 Starter 模块清单与 10 步启动 Checklist。（**仅服务于未来其他轻量 Web 3D 项目，不干扰当前 Unity 6 主线。**）

## 已归档清单（10 份 · 含 2026-12-29 里程碑切换与试点复盘归档）

| 归档文档 | 原路径 | 归档原因 | 现行替代入口 |
| --- | --- | --- | --- |
| [Tripo3D 清溪渡口首批 5 件英雄地标规范](tripo3d-qingxi-hero-props-proposal.md) | `docs/03-工业化生产管线/` | **已复盘降级（2026-12-29）**：H2.5 实耗 70 分试点实证 5–10 m 大建筑单张 2K 贴图像素密度崩塌、软边泥塑感无法靠后期烘焙挽救；两件试点仅外部留档不入写实主图，余额 230 分专留 `0.5–1.5 m` 小摆件（导出仅限 H2.5） | [Unity6客户端全链路生产总图与工具清单](../03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md) · [wuxia-3d-world-pipeline](../../.agents/skills/wuxia-3d-world-pipeline/SKILL.md) |
| [城镇与郊外美术协作指南](城镇与郊外美术协作指南.md) | `docs/01-产品与设计/` | 旧 2.5D 锁视角 A01/B01 评审与 Three.js 美术协作指南，已被 Unity 6 URP 方案 A「清雅水墨天刀」取代 | [Unity 6 URP 武侠视觉圣经](../art-review/unity6-urp-wuxia-style-bible.md) · [wuxia-3d-world-pipeline](../../.agents/skills/wuxia-3d-world-pipeline/SKILL.md) |
| [地图资产生产规范](地图资产生产规范.md) | `docs/03-工业化生产管线/` | 旧 45° 正交 1024 离线切片烘图 + ComfyUI 2.5D 底图规范，已切换为 360° 自由 3D 立体建筑与 Addressables 分块流送 | [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) · [wuxia-3d-world-pipeline](../../.agents/skills/wuxia-3d-world-pipeline/SKILL.md) |
| [地图编辑器设计](地图编辑器设计.md) | `docs/03-工业化生产管线/` | 旧 Web 端 `MapEditorApp.tsx` 2.5D 切片标注与寻路原型设计 | [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) · [新老兼容边界与技术债台账](../02-技术架构与协议/新老兼容边界与技术债台账.md) |
| [地图编辑器与角色协作约定](地图编辑器与角色协作约定.md) | `docs/03-工业化生产管线/` | 旧 A01 2.5D 像素标定与青衫剑客 V5 协作口径 | [wuxia-3d-world-pipeline](../../.agents/skills/wuxia-3d-world-pipeline/SKILL.md) · [wuxia-character-and-combat](../../.agents/skills/wuxia-character-and-combat/SKILL.md) |
| [模块化美术资产生产方案](模块化美术资产生产方案.md) | `docs/03-工业化生产管线/` | 旧 2.5D 建筑切片 + Three.js 换装工作台方案，已升级为 Unity 6 立体建筑套件 + 55 骨 6 Socket 模块化时装体系 | [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) · [game-unity-client/README.md](../../game-unity-client/README.md) |
| [3D角色资产与动画管线方案](3D角色资产与动画管线方案.md) | `docs/03-工业化生产管线/` | 旧 2.5D MPFB2 53 骨 GLB 与 Three.js 渲染管线，已切换为「Codex `imagegen` → 6800 混元 V3.6 → Blender HIP 33.8k 保颜瘦身 + 55 骨 Humanoid FBX」开放资产新链路 | [wuxia-character-and-combat](../../.agents/skills/wuxia-character-and-combat/SKILL.md) · [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) |
| [角色美术精修规范](角色美术精修规范.md) | `docs/03-工业化生产管线/` | 旧 Three.js 青衫剑客 V3/V4 局部返修口径，已由原创天刀角色五角验收标准取代 | [wuxia-character-and-combat](../../.agents/skills/wuxia-character-and-combat/SKILL.md) · [Unity 6 URP 武侠视觉圣经](../art-review/unity6-urp-wuxia-style-bible.md) |
| [共享动作库与武学系统设计](共享动作库与武学系统设计.md) | `docs/03-工业化生产管线/` | 旧 Three.js 外置 JSON 动作轨道与 V5 离线工作台设计，已切换为 Unity 6 Humanoid `Shared.controller` 55 骨 60 Hz 数据驱动招式体系 | [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) · [wuxia-character-and-combat](../../.agents/skills/wuxia-character-and-combat/SKILL.md) |
| [武学动作生产与验收规范](武学动作生产与验收规范.md) | `docs/03-工业化生产管线/` | 旧 V5 53 骨流云三式 `jian-r1/q1/b1` 浏览器工作台复拍流程，已切换为 Unity 6 `-rigQA` + `-combatBoard` 主城演武验收 | [wuxia-character-and-combat](../../.agents/skills/wuxia-character-and-combat/SKILL.md) · [unity6-urp-wuxia](../../.agents/skills/unity6-urp-wuxia/SKILL.md) |

## 其他历史归档入口（保留原位只读）

- **架构决策历史序列**：[ADR-008（客户端主线切换为 Web）](../02-技术架构与协议/adr/ADR-008-客户端主线切换为Web.md) 与 [ADR-009（Web 客户端收口为纯 Three.js 单引擎 2.5D）](../02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md) 保留在 `docs/02-技术架构与协议/adr/` 保持编号连续，状态均已标为**「已被 ADR-011 替代」**；
- **历史 Web 原型代码**：`game-web-client/` 封存为只读原型（见 [game-web-client/README.md](../../game-web-client/README.md) 与 [新老兼容边界与技术债台账](../02-技术架构与协议/新老兼容边界与技术债台账.md)）；
- **视觉评审原图证据**：`docs/art-review/round-01/`、`S1-A01/`、`S1-heroes/`、`prototypes/` 原位保留，确保历史追溯 0 断链。
