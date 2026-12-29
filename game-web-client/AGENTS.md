# game-web-client 协作规则（历史 Three.js 原型 · 封存只读）

> **[封存归档提示 — 请先阅读仓库根 [AGENTS.md](../AGENTS.md)]**
> 截至 2026-12-29，项目已按 [ADR-011](../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 正式切换为 **Unity 6000.0.30f1 LTS (URP) 自由 3D 高武时代武侠架构**，唯一主力客户端为 **[game-unity-client/](../game-unity-client/README.md)**。
> 本目录（`game-web-client/`）已**封存为只读历史原型**（参见 [game-web-client/README.md](README.md) 与 [新老兼容边界与技术债台账](../docs/02-技术架构与协议/新老兼容边界与技术债台账.md)）：
> - **默认禁止新增业务功能或美术迭代**；
> - 仅在主人明确要求维护历史原型、修复协议回归或排查 `capture-webgl.cjs` 共用 Playwright 依赖时，方适用以下历史模块约束。

## 历史模块维护边界（仅维护封存原型时适用）

1. **继承根契约**：所有 Git 纪律、中文 Commit、先审后提交与体积红线（`≤ 2 MB`）统一服从仓库根 [AGENTS.md](../AGENTS.md)。
2. **禁止破坏 Unity 依赖文件**：不得未经核对删除 `game-web-client/node_modules/@playwright/test`（被 `game-unity-client/capture-webgl.cjs` 复用）或 `visual-a01/regions/` 中被 `CityPipeline` 复用的元数据。
3. **历史分层与架构参考**：
   - 构建基线：`Vite 6` + `React 19` + `TypeScript 5.8` + `Three.js` + `Vitest` + `pnpm`；
   - 目录分层：`src/protocol/`（纯函数）· `src/network/`（WebSocket）· `src/data/`（配置）· `src/state/`（状态/寻路）· `src/audio/`（音效）· `src/renderer/`（纯 Three.js 2.5D）· `src/ui/`（React 面板）；
   - 历史 2.5D 规范已无损归档至 [docs/05-历史归档/](../docs/05-历史归档/README.md)（含 [城镇与郊外美术协作指南](../docs/05-历史归档/城镇与郊外美术协作指南.md)、[地图资产生产规范](../docs/05-历史归档/地图资产生产规范.md)）。
4. **若确需修改本目录时的验证门槛**：

```powershell
cd game-web-client
pnpm typecheck
pnpm test
pnpm build
```
