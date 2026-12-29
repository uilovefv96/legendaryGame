---
name: character-asset-pipeline
description: Legendary Online 3D 角色、头部、衣装与模块化挂件生产与质检流程。凡是制作或精修角色素体、独立头模、换装部件、武器/剑鞘挂件，或执行 tools/asset-pipeline 与 gltf-transform 减面瘦身发布时必须使用本 Skill。
---

# character-asset-pipeline：3D 角色与模块化资产管线（历史 53 骨原型限定）

> **[历史归档作用域 — 新 Unity 6 3D 任务禁止使用]** 本 Skill 仅适用于维护已封存的 `game-web-client/`（MPFB2 53 骨 Three.js 原型）。当前 Unity 6 原创天刀角色（55 骨 Humanoid / 6 Socket / 11 弹簧骨 / 浅色下摆 AO 洁面）请改用 **[wuxia-character-and-combat](../wuxia-character-and-combat/SKILL.md)**。

本 Skill 对齐 `docs/05-历史归档/3D角色资产与动画管线方案.md`、`docs/05-历史归档/角色美术精修规范.md`、`docs/05-历史归档/模块化美术资产生产方案.md`、`tools/asset-pipeline/character-contract.json` 及 `game-web-client/AGENTS.md`，并吸收 `MengTo/Skills`（`build-rigged-game-assets`）、`majidmanzarpour/blender-game-skills`（分阶段测量与空场景回导验真）与 `CloudAI-X/threejs-skills`（`three@0.188` + `@gltf-transform/cli@4.5.1`）的质检纪律。

## 1. 资产分类、源件隔离与许可核对

动工前先明确三件事：
1. **角色 vs 怪物分型**：
   - **玩家/人形 NPC（character）**：基础素体作为持久底层，禁止把可换装武器、斗笠、披风或发冠焊死进素体；明确声明支持槽位与不兼容槽位；空手/卸装全部关闭时不得残留悬浮饰边、孤立三角片或重复武器。
   - **怪物/首领（monster）**：按战斗实体交付，只拆分需要独立动画、隐藏、掉落或判定的武器与可破坏部件，定义受击/导航包围与攻击挂点。
2. **三层隔离与许可**：高模、混元原包、`.blend` 母版与 MPFB2 `base.obj` 一律存放在仓库同级 `../legendaryGame-assets/`，**严禁将未压缩高模提交入 Git**。每件新资产须登记来源、修订与商用许可（如 MPFB2 导出底网为 CC0 1.0，插件源码 GPLv3 仅离线使用）。
3. **素体优先与混元边界**：优先使用统一拓扑素体（如 `MPFB2` 参数化男女基础素体）和同骨架外观配方（`game-web-client/src/data/roleAppearance.ts`），避免为每个角色重新硬编码整套厘米级局部修形脚本。混元 3D（网页 Studio 或 TokenHub）生成的高模默认仅作 `参考` 或 `需拆分` 静态源件，须先在候选审查台（`/?preview=candidate-lab`、`game-web-client/src/data/hunyuanCandidates.ts`）登记状态与缺陷，禁止把一体生成的无头/粘连衣身直接当裸素体或换装槽位。

## 2. Blender 几何、骨骼与挂点硬门禁

在导出 `.glb` 前，必须在 Blender 内按数值核对（不得只靠肉眼看视口）：
- **尺度与朝向**：glTF 单位为米，`+Y` 向上、`+Z` 向前，脚底踩地 `Y = 0`（Blender 空间 `Z = 0`）；脚底落地以足底/鞋底真实接触为准，严禁用剑尖、衣摆、阴影或骨架辅助体充当接地点。
- **拓扑与法线**：清除孤立顶点、重复面、退化面、多于 2 面共享的真非流形边与生成器隐藏杂物（注意区分眼睑/口腔/衣领等正常开口边界边与真非流形缺陷）；确认面法线朝外、交领内外襟层次正确、颈底自然深入衣领（约 4～6 cm）。
- **骨骼与蒙皮**：
  - 统一骨名、父子链与静止姿态（A-Pose 四肢留缝），区分必需变形骨与衣摆/发束/指节辅助骨；
  - 单顶点蒙皮影响数严格 `≤ 4` 且权重归一化，**`unweighted_vertices` 必须为 0**，禁止出现未绑定顶点或穿模拉伸尖刺；
  - 独立动作片段禁止夹带重复网格、材质或贴图。
- **MPFB2 素体导出专项清理**：使用 `MPFB2`（`game_engine` 等预设骨架）导出基础素体前，必须剔除占位/辅助网格（防止出现 `min_z = -1.0 m` 导致包围盒高度虚高至 `~2.66 m`）、将未绑定顶点补齐权重至 `0`，并复核脚底归零与 `~1.75 m` 标准人高。
- **挂点与武器轴**：显式标定持握挂点（如 `RightHand` 局部握点、掌轴、刃面方向）与佩挂挂点（左腰鞘口）；以武器自身握柄局部变换的逆对齐手掌挂点，禁止通过随意偏移武器掩盖手腕折转错误。

## 3. 烘焙、减面瘦身与清单校验

### 3.1 青衫剑客候选重建（当前 V5/V4 流程）

```powershell
# 在仓库根目录依次执行（--v5 复用 qingshan-head-v4，不会覆盖 V4 目录）
node tools/asset-pipeline/cli.mjs bake --v5
node tools/asset-pipeline/cli.mjs optimize --v5
node tools/asset-pipeline/cli.mjs validate --v5
```

### 3.2 通用静态道具 / 装备 / 挂件瘦身（`@gltf-transform/cli@4.5.1`）

客户端默认不启用未登记的几何压缩解码器，瘦身保持 `--compress false`；带法线贴图的混元高模需补切线并清理退化切线：

```powershell
# 一步减面 + 512 WebP 贴图瘦身（按目标面数调整 --simplify-ratio）
npx --yes @gltf-transform/cli optimize input.glb work.glb --simplify true --simplify-ratio 0.04 --simplify-error 0.005 --texture-size 512 --texture-compress webp --compress false

# 如 validator 提示缺切线空间，补切线并修复退化切线
npx --yes @gltf-transform/cli tangents work.glb work-tan.glb
node tools/hunyuan/repair_tangents.mjs work-tan.glb out.glb

# 严格校验 0 错误 0 警告
npx --yes @gltf-transform/cli validate out.glb
```

### 3.3 体积与贴图红线

- 贴图默认 `512×512 WebP`；
- 游戏档头身合计体积严格 `≤ 1.8 MB`（`1,800,000` 字节），单件挂件目标 `300 KB ~ 1.8 MB`；
- 独立头模与身体分离管理时，换机/同步必须同时带齐两个目录（如 `qingshan-v5/` + `qingshan-head-v4/`）。

## 4. 空场景回导验真（Roundtrip Check）

导出 `.glb` 后，**视口看起来正常不等于引擎读到的结果正常**。新增或重大改版角色必须完成两项回导核验：
1. 将导出的 `.glb` 重新导入空白 Blender 场景或用 `node tools/hunyuan/cli.mjs inspect <file.glb>` 核对三角面数、材质数、贴图格式、骨骼数、包围盒高度（误差 `≤ 1%`）与 SHA-256 摘要；
2. 确认根网格无多余未应用的 `translation/scale` 变换（蒙皮以逆绑定矩阵为准）。

## 5. 工作台多视角核对与 Three.js r188 集成纪律

启动工作台检查正面、四分之三侧面、侧面、背面与 45° 游戏视距：

```powershell
node tools/asset-pipeline/cli.mjs preview --v5
# 或进入 game-web-client 运行 pnpm.cmd dev，访问：
# /?preview=asset-lab&rev=v5&focus=run
# /?preview=asset-lab&rev=v4&focus=face / focus=collar
# /?preview=candidate-lab（审阅混元高模候选清单与拆分结论）
```

核对顺序：**先无贴图灰模看轮廓与接缝 → 再开贴图看皮肤/布料质感与投影串色 → 再切空手/持剑与所有装备开关逐项验错**。
Three.js 侧集成遵守 `three@0.188` 资源纪律：加载失败提供回退且不污染旧实例；组件卸载或切换角色时彻底释放 `Geometry`、`Material`、`Texture` 与 `AnimationMixer`，屏外实体暂停骨骼更新。

## 6. 交付前验证与发布门禁

```powershell
Push-Location game-web-client
pnpm.cmd typecheck
pnpm.cmd test qingshan qingfeng courtHero roleAppearance hunyuanCandidates
pnpm.cmd build
Pop-Location
git diff --check
```

未经明确批准，禁止执行 `publish --approved-sha256` 覆写 `public/assets/models/characters/`；候选与正式发布严格分离。
