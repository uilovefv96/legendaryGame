# game-web-client（历史 Three.js 轻量原型 · 封存归档）

> **[封存只读 — 仅供历史回溯，非当前主力客户端]**
> 截至 2026-12-29，项目已依据 [ADR-011（全面切换 Unity 6 自由 3D 高武架构里程碑）](../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 全面切换至 **Unity 6000.0.30f1 LTS (URP)** 自由 3D 高武时代武侠路线，唯一主力客户端为 **[game-unity-client/](../game-unity-client/README.md)**。

## 封存边界说明

1. **停止新开发**：本目录（`Vite 6 + React 19 + Three.js 2.5D` 锁视角轻量原型）不再承接任何新玩法、新地图或新角色美术需求，禁止新会话将本目录的 2.5D 架构或 `wuxiaRig` 规则误当作当前项目主线。
2. **无损保留原因**：
   - 保留 2026-12-24～2026-12-28 阶段三（纯 Three.js 2.5D 原型、晴雪切片与离线工作台）的完整工程代码与测试证据；
   - `game-unity-client/capture-webgl.cjs` 当前仍复用本目录安装的 `@playwright/test` 依赖（详见 [新老兼容边界与技术债台账](../docs/02-技术架构与协议/新老兼容边界与技术债台账.md) TD-05），因此在完成工具链解耦前不删除本目录；
   - `game-unity-client/sync-assets.ps1` 与 `CityPipeline` 仍引用 `visual-a01/regions/city-a03/region.meta.json` 等少量既有区域元数据。
3. **经验复用沉淀（面向未来其他轻量 Web 3D 项目）**：
   - 本目录实战打磨出的完整 Three.js 架构、6 大硬坑根治方案、可直接拷走的 Starter 模块清单与 10 步启动 Checklist，已系统沉淀至 **[Three.js 实战经验与后续 Web 3D 项目复用指南](../docs/05-历史归档/ThreeJS实战经验与后续Web3D项目复用指南.md)**（仅供后续其他 Web 3D / 放置 / 战棋 / 展示类项目复用，不用于修改 `game-unity-client/`）。
4. **当前《Legendary Online》现行入口指引**：
   - 仓库唯一 AI 协作规则：[AGENTS.md](../AGENTS.md)
   - Unity 6 主力客户端说明：[game-unity-client/README.md](../game-unity-client/README.md)
   - 3D 自由高武总体技术方案：[3D自由高武客户端总体技术方案](../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)
