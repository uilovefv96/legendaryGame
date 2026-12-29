---
name: motion-combat-bake
description: Legendary Online 共享动作库、武学招式离线烘焙、视频动捕接入与战斗表现校验流程。凡是迁移外部动作包（GameShipKit/Quaternius）、编排原创武学招式（如流云三式）、修改 motionRuntime.ts 动作合同或接入剑光与打击反馈时必须使用本 Skill。
---

# motion-combat-bake：共享动作库与武学烘焙验收流程（历史 Three.js 原型限定）

> **[历史归档作用域 — 新 Unity 6 3D 任务禁止使用]** 本 Skill 仅适用于维护已封存的 `game-web-client/`（53 骨外置 JSON 动作原型）。当前 Unity 6 55 骨 `Shared.controller`、轻功与高武打击感验收请改用 **[wuxia-character-and-combat](../wuxia-character-and-combat/SKILL.md)**。

本 Skill 对齐 `docs/05-历史归档/共享动作库与武学系统设计.md`、`docs/05-历史归档/武学动作生产与验收规范.md`、`tools/motion-pipeline/motion-contract.json` 与 `game-web-client/src/data/motionRuntime.ts`，并吸收 `MengTo/Skills`（`video-to-animations`、`character-rig`、`game-vfx`）与 `video2mocap` 的定量动作质检指标。

## 1. 权威边界与复用原则（红线）

- **表现与权威严格解耦**：动作轨道与 `motionRuntime.ts` 仅驱动骨骼姿态、接触视觉时机、取消窗口和剑光采样；**最终位移、冷却、消耗、命中判定、伤害、击杀与任务计数一律由服务端 Tick 裁决**，严禁从动画时长反推服务端战斗数值。
- **单实例单播放器**：工作台、大世界与联机表现只交换 `motionId`、`moveId`、`contactPhase`、`cancelWindowStart`、`weaponFamily` 与剑刃采样边界；禁止在大世界为同一角色复制第二套骨架或第二套 `AnimationMixer`。
- **原地动画 + 参考根位移分离**：基础移动与招式导出为原地骨骼动画，`Hips` 局部起伏保留，水平根位移仅单列作参考曲线，不直接修改实体世界坐标。

## 2. 动作来源与许可审计

在导入任何新动作源前，先在同级资产库登记来源、版本、SHA-256 与商用许可：
- **优先选用免费可商用 CC0 动作库**：如 `GameShipKit`（回归基准）、`Quaternius Universal Animation Library 2`（CC0 1.0）。
- **原创招式**：维护在声明式姿态表（如 `game-web-client/tools/liuyun.keys.mjs`），从标准待机骨架离线烘焙，确保连招交界共用起止姿态。
- **单目视频动捕（备选增强）**：
  - 仅使用自有或明确授权的真人表演素材（禁止直接把无授权商业游戏/B 站视频当作动捕商用源）；
  - 优先采用商用许可干净的 `video2mocap`（核心 Apache-2.0 + NVIDIA GEM-X 代码 Apache-2.0 / NVIDIA Open Model License + SOMA-X Apache-2.0，在 RTX 4060 的 WSL2 环境运行）；其默认启用 SAM 3D Body 特征权重（受 SAM License 武器条款约束），需规避该权重时使用 `--fast`（GEM-X `--no-imgfeat` 仅关键点模式）；
  - **商用权重黑名单**：基于 `SMPL / SMPL-X / SMPL-H` 或非商用数据集/权重的方案（如 `GVHMR`、`WHAM`、`TRAM`、`4DHumans`、`toyxyz_RGBMocap`）一律仅限研发原型对照，输出必须显式标注 `research-only`，未经商业授权严禁入正式发布包；
  - 动捕输出必须先检查定量指标：脚底滑步（`foot_skate_cm_s`）、抖动（`jitter_m_s3`）与地面穿模（`penetration_ratio`），清理达标后再进入项目重定向。

## 3. 双时钟标定与离线烘焙

### 3.1 双时钟与采样纪律（吸收自 `video-to-animations`）

1. **先锁定游戏接触拍点**：把源片时间轴映射到游戏时钟，优先锁定出招接触帧（`contactPhase`）与取消窗口起点（`cancelWindowStart`），再用前摇与后摇补足节奏。
2. **每帧确定性采样**：按经过时间从基姿重建姿态（支持慢放、暂停、反向拖动），依次解算：动作混合 → 骨盆与支撑脚 → 躯干与主手 → 武器对齐 → 副手/衣摆/剑穗。
3. **先刷矩阵再采样挂点**：必须在 `updateMatrixWorld(true)` 之后读取握柄与剑尖世界坐标用于拖尾；在拔收剑、传送、中断取消或切招时立即清空轨迹历史，防止拉丝和重复触发接触反馈。

### 3.2 项目离线烘焙命令

所有烘焙脚本均在 `game-web-client` 目录下执行，且导出 JSON 必须保持 **LF 换行**（清单按原始字节算 SHA-256）：

```powershell
Push-Location game-web-client

# 1. 双骨架直刺/斩击（默认 jian-r2，加 --r1 重建首版四段）
node tools/bake-sword.mjs

# 2. Quaternius 批量迁移（jian-q1，需本地源片 UAL2_Standard_RM.glb）
node tools/bake-ual.mjs

# 3. 原创流云三式（jian-b1，读取 tools/liuyun.keys.mjs 与 V5 身体）
node tools/bake-liuyun.mjs

Pop-Location
```

修改动作节拍或新增招式时，同步更新：
- 招式配置（如 `game-web-client/src/data/liuyun.ts` / `swordSeries.ts`）；
- 运行表现合同（`game-web-client/src/data/motionRuntime.ts`）；
- 若涉及联机新技能或错误码，另按 `.agents/skills/proto-sync/SKILL.md` 对齐双端。

## 4. `120 Hz` 自动化数值回归与前后端规则对账（必跑门禁）

烘焙完成后立即运行真实模型采样回归与动作/战斗合同单测，并核对关键指标：

```powershell
Push-Location game-web-client
pnpm.cmd test swordMotion motionRuntime motionTrail worldCombat worldCombatAuthority --reporter=verbose --testTimeout=15000
Pop-Location
```

必须核查的硬门槛：
- **握姿与柄掌接触**：剑随掌时柄掌距离 `< 2 mm`，前臂与掌轴夹角无翻腕突变（V5 组合最大约 `≤ 22°`，直刺前送段 `≤ 13°`）；
- **接缝连续性**：连招分段边界前后 `0.1 ms` 内，剑尖、握点与双脚位置差 `< 1 cm`；
- **平地落脚与穿地**：后脚支撑踝偏移与身体最低点不得异常漂浮或大幅穿地；
- **异常防御**：缺必需骨、父子链错误、武器族不符时必须明确拒绝；缺片/损坏时仅单招回退内置动作并给出标识；
- **前后端技能规则对账**：凡新增或调整联机 `skillId`、冷却、射程、连段或打断条件，必须同步核对 `game-web-client/src/data/skills.json`、`game-web-client/src/state/worldCombatAuthority.ts` 与服务端 `game-server/game-battle/src/main/java/com/legendary/game/battle/AttackRules.java`，严禁让离线演武参数反向覆盖权威服规则；
- **LF 校验**：若跨机摘要不一致，先用 `git ls-files --eol -- 'game-web-client/visual-a01/jian-*/*.json'` 核对换行符。

## 5. 工作台四对照视觉复审（数据通过 ≠ 美术通过）

打开共享剑法工作台（`/?preview=asset-lab&focus=motion` 及 `study=whole|chain|dashA|dashB|liuyun|fuyun|chuanlin|huifeng`）：
1. **多视角与变速**：先看 45° 游戏视距发力与轮廓，再切侧面半速逐帧查折腕、支撑脚、肩缝、衣摆与剑鞘交接；同时开启「握柄轴」「剑尖轨迹」「脚底圆环」。
2. **一招四对照**：在同一机位、同一接触零点下，依次核对 **素招（关特效看发力）→ 挥空（仅破空/剑轨）→ 格挡（短促金属火花）→ 命中（受击反馈）**，并验证停手、接垂剑跑、取消后无残留特效。
3. **交叉定位返修**：两人同相位都错先查源片；一人多招都错先查映射；掌轴正常但脱柄先查挂点配置；腿正常但袍摆穿插先查辅助骨权重，禁止为单个角色复制特例招式。

## 6. 收口验证

```powershell
Push-Location game-web-client
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd build
Pop-Location
git diff --check
```
