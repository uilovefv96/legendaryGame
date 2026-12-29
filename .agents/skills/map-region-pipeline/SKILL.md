---
name: map-region-pipeline
description: Legendary Online 地图与模块化建筑工业化生产流程。凡是新增或修改地图区域配方、模块化建筑部件、大主城切片烘图、受控 ComfyUI 精绘或地图编辑器双端导出时必须使用本 Skill，确保严格对齐 world-contract.json 硬契约与零手抄坐标导流。
---

# map-region-pipeline：地图与模块化建筑生产流程（历史 2.5D 原型限定）

> **[历史归档作用域 — 新 Unity 6 3D 任务禁止使用]** 本 Skill 仅适用于维护已封存的 `game-web-client/`（2.5D 锁视角切片原型）。当前 Unity 6 自由 3D 立体大世界与场景生产请改用 **[wuxia-3d-world-pipeline](../wuxia-3d-world-pipeline/SKILL.md)**。

`tools/map-pipeline/world-contract.json` 是全大世界空间、相机、高度、切块与管线纪律的唯一机读事实源。所有地图与建筑任务必须按以下 6 步推进。

## 1. 开工 3 问与契约预检

动工前先核对三件事：
1. **阶段对齐**：确认目标区域落在 `plan/实施计划.md` 顶部「当前唯一主线聚焦」内（主城 `A01～A06` 优先；`B02～B05` 冻结至主城闭环后解冻）。
2. **严禁单图硬编码**：禁止新建类似 `b01_v3.py` / `b00_road.py` 的单图脚本，禁止按 `B01_` 对象名前缀筛选地表，禁止在 `worldManifest.ts` 手抄新区块碰撞或灯源像素坐标。
3. **锁定契约参数**：
   - 正交相机 `ORTHO`、XYZ 欧拉角 `(45°, 0°, 45°)`（严禁 0° 正南俯视或 42° 临时视角）；
   - 尺度 `57.6 px/m`、逻辑 `1m = 100` 定点单位、人偶参照 `1.75m`；
   - 高度图线性 `0～12m`；
   - 切片严格 `1024×1024`（先连续含重叠边渲染再裁切，禁止 16:9 拉伸成 2:1），单块彩图 WebP `≤ 500 KB`（`512000` 字节）。

先跑契约基线校验：

```powershell
node tools/map-pipeline/cli.mjs validate-contract
```

## 2. 模块化建筑部件与区域 JSON 配方

优先通过配置与模块组装，而非重写建模脚本：
- **建筑部件库**：核对 `tools/map-pipeline/recipes/buildings/catalog.json` 与 `tools/map-pipeline/kit/building_kit.py`。新增或改型房屋优先新增/调整 `tools/map-pipeline/recipes/buildings/*.json`。
- **部件变更反查**：改动既有门框、檐口、台基等部件时，必须跑建筑配方单测与工作台验证，确认所有引用该部件的建筑无穿插、门洞净空与台阶高差正常。
- **区域配方与总图**：新区块在 `tools/map-pipeline/recipes/regions/*.json` 登记，并在 `tools/map-pipeline/recipes/city-atlas.json`（或对应大区总图）对齐像素包围盒、跨区路网接点（`borderJunctions`）与邻接边。

可选建筑工作台离线对照验证：

```powershell
node tools/map-pipeline/cli.mjs build-workbench --variant-proof --samples 32
```

## 3. Blender 4.5 批烘与 `region.meta.json` 自动导流

在 RTX 4060 等配备 Blender 4.5 的机器上执行后台批烘（不依赖运行中的 Blender GUI 或 MCP）：

```powershell
# 单区域构建并发布切片 + region.meta.json
node tools/map-pipeline/cli.mjs build-region tools/map-pipeline/recipes/regions/<region>.json --samples 32 --publish-dir game-web-client/visual-a01/regions/<slug>

# 按大主城总图批量构建指定区域
node tools/map-pipeline/cli.mjs build-city --only A01,A02 --samples 32
```

核对每个输出目录必须包含同像素对齐的 `scene.webp`、`height.png`、`light.png`、分块 `chunks/c*_r*_*` 以及带校验值的 `region.meta.json`。地面受光通道必须通过 Collection 或 `pass_role` 属性筛选。
- **无人发布红线**：`--with-mannequin` 仅限白模/尺度评审阶段使用，正式发布切片严禁携带 1.75m 尺度人偶或临时参照物；
- **大主城总图同步**：新增或调整主城区域（`A01～A06`）后，同步核对 `game-web-client/src/data/cityCoreAtlas.ts` 与 `createWorldManifestFromRegionMetas()` 的自动拼装引用。

## 4. 可选 ComfyUI 受控精绘红线

Blender Cycles PBR 是几何与光影的唯一权威事实源。仅在明确需要材质细节增强时调用 `tools/map-pipeline/comfy_refine.py`：
- 必须显式传入 `--prompt` 与 `--style-ref`（如 `docs/art-review/round-01/A01-v1.png`）；
- `denoise` 严格锁死在 `[0.20, 0.35]` 区间；
- 精绘后必须叠回白模/高度轮廓核验：门洞、路缘、桥栏或灯源锚点一旦偏移立即退回，**严禁用挪动碰撞框来掩盖 AI 构图偏移**。

## 5. 地图编辑器权威边界与双端导出

编辑、审核逻辑标注时，严格遵守单向数据生命周期（吸收自 `MengTo/Skills` `build-game-map-editor`）：

`production source (region.meta.json) -> editor document -> isolated draft -> validated export -> reviewed source integration`

- 编辑器为只读导演态预览：隐藏图层不得删除或改写实体数据；拖拽落盘为单次原子撤销记录；不得在编辑器内直接修改在线服状态或玩家存档。
- 导出强校验必须拦截：自交/退化多边形、越界坐标、重复 ID、出生点落在阻挡内、跨区入口断链、资源缺失。
- 导出的客户端包与服务端纯定点逻辑包（`legendary.map.client.v1` / `legendary.map.server.v1`）共享 `navVersion`；**未合入仓库权威源码并跑通寻路测试前，不得宣称草稿已生效**。
- 地图文件只存稳定对象 ID、区域、通行层、锚点与预制体引用；禁止写入角色骨名、GLB 路径、招式冷却或伤害数值。

## 6. 交付前强制验证

按改动范围依次执行并汇报真实输出：

```powershell
# 1. 地图契约、建筑配方、大主城总图与 CC0 底材库校验
node tools/map-pipeline/cli.mjs validate-contract

# 2. Web 客户端类型、聚焦地图/编辑器单测与构建
Push-Location game-web-client
pnpm.cmd typecheck
pnpm.cmd test mapEditorModel regionMeta cityAtlasManifest courtLayers windField worldAtmosphere worldChunkManager worldManifest worldPropsCatalog
pnpm.cmd build
Pop-Location

# 3. 差异格式检查（同时确认生产构建 dist/ 未打入开发态编辑器）
git diff --check
```

若改动影响画面渲染、遮挡或路网，继续按 `.agents/skills/visual-qa-loop/SKILL.md` 完成 1080p/1440p 浏览器实景核验（如 `/?editor=map` 与 `/?preview=world&atlas=city`）。
