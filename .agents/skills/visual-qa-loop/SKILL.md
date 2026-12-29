---
name: visual-qa-loop
description: Legendary Online 2.5D 实景视觉 QA、Three.js 性能剖析与持续返修闭环流程。凡是验收地图实景（A01/大主城/B01）、角色人景融合、遮挡明暗、行波风场、战斗反馈、多分辨率截图/录像，或排查 Three.js 帧率与渲染回归时必须使用本 Skill。
---

# visual-qa-loop：实景视觉 QA 与性能返修闭环（历史 Three.js 2.5D 原型限定）

> **[历史归档作用域 — 新 Unity 6 3D 任务禁止使用]** 本 Skill 仅适用于维护已封存的 `game-web-client/`（Three.js 2.5D 浏览器原型）。当前 Unity 6 1080p Win64/WebGL 视觉实拍与验收请改用 **[unity6-urp-wuxia](../unity6-urp-wuxia/SKILL.md)** 与 **[wuxia-3d-world-pipeline](../wuxia-3d-world-pipeline/SKILL.md)**。

本 Skill 融合项目既有验收口径（`docs/05-历史归档/地图资产生产规范.md`、`docs/04-运行与交接手册/性能与压测验收标准.md`、`docs/04-运行与交接手册/本地运行.md`）与 `MengTo/Skills`（`aaa-realism-persistence`、`optimize-threejs-games`）及 `CloudAI-X/threejs-skills`（`three@0.188` 性能剖析）的实证闭环方法。

## 1. 铁律：停止条件只能是实景证据

以下任意一条都**不算验收完成**：
- 编译/构建通过；
- 仅靠单张静态美化截图宣称过关；
- 未在真实浏览器走完路线就根据代码推断画面正确；
- **严禁通过更新/覆盖评审基准图（`docs/art-review/`）来掩盖视觉回归**。

## 2. 确定可复现测试路线与分辨率矩阵

- **分辨率口径**：以 **1920×1080** 为主验、**2560×1440** 为复核（3440×1440 不再作为默认强制项）。
- **端口独占**：`pnpm.cmd test:visual` 使用本机 Chrome 与独立 Vite 端口 **`15174`**；同一台机器禁止并发运行多个视觉测试，需要保留帧序列或录像时显式指定独立 `--output=test-results/<tag>`。
- **典型核心路线**：
  - **主城 / A01 路线**：日照区 → 绕石狮前后 → 穿门洞 → 墙后出口 → 原路折返（核对局部遮挡、门洞过墙拒、单灯落光不串墙、双人独立明暗）。
  - **大主城 / 跨区路线**：`/?preview=world&atlas=city` 切换昼夜、流畅/高清画质、跨区连续寻路与风场（无风/阵风/暂停）。
  - **角色 / 动作路线**：`/?preview=a01&art=props&hero=qingshan&rev=v5` 验证走跑切换、急停、拔收剑与演武；`/?preview=asset-lab&focus=motion` 核对握柄轴、剑尖轨迹与脚底接触。

## 3. 七步证据返修环（吸收自 `aaa-realism-persistence`）

发现画面、遮挡、穿插或手感缺陷时，严格按以下 7 步迭代，禁止盲目微调参数：

1. **Capture（留证）**：在真实游戏相机、光照与操作路径下抓取问题帧、前后相邻帧或原速/半速片段，同时保留一张未受损区域对照图（防改坏别处）。
2. **Rank（排优）**：按玩家可玩性与辨识度排序——① 丢失内容/错误阻挡/不可见攻击 → ② 尺度比例/轮廓/脚底接地/前后遮挡 → ③ 明暗层级/材质质感/时间稳定性 → ④ 局部精修。
3. **Predict（假设）**：动手前写清「一个根因、一处修改、一个能证伪它的观察现象」；必要时临时开启线框、骨骼、高度图或碰撞叠加定位，交付前务必关闭。
4. **Implement（归属修复）**：改在真正拥有该行为的模块里（几何问题回 Blender/配方，遮挡问题查 `height/light` 通道，动作问题查映射/合同），保持无关改动干净。
5. **Compare（同机位对比）**：用同一路线、同一分辨率和同一相位重拍，同时检查正常游戏视距与 1:1 放大，确认无新回归才保留改动。
6. **Escalate（二次失败升级排查）**：同一问题连续两次同类微调无效时立即停手升级——直接检查真实加载字节、世界矩阵变换、深度排序、渲染顺序、高度图编码范围（`0～12m`）或混合时钟，不再继续试运气。
7. **Continue（反向破防）**：首轮通过后，从反向路线、最差光照（夜灯/阴影交界）、重载后、低档画质下尝试复现破绽。

## 4. Three.js r188 性能剖析与四档画质边界

当出现掉帧（目标常规 `60 FPS`、密集 `≥ 45 FPS`）或卡顿时，严格“先量化、后优化、再复测”：
- **建立固定采样点**：记录设备型号、分辨率、画质档位、同屏人数、Draw Call 数、三角面数、贴图数量、帧耗时与控制台报错。
- **区分瓶颈侧**：
  - **CPU 侧**：寻路、每帧高频对象分配、React 重渲染、全量实体扫描、未暂停的屏外骨骼更新；
  - **GPU 侧**：DPR 超限（项目红线 `DPR ≤ 1.5`）、大片半透明粒子/剑光 Overdraw、重复阴影、过多独立 Draw Call、未压缩大图（单块 1024 WebP 须 `≤ 500 KB`）。
- **低风险优先修复**：复用 `Geometry`/`Material`（或合批/实例化）、对象池化特效、屏外实体暂停骨骼与隐藏、卸载彻底 `dispose()`、降低装饰性风动/粒子频率。
- **降级红线**：画质降级**只降装饰效果**（如关闭连续剑轨、减少风动分组），**绝不可隐藏关键敌人、攻击预警、可走道路边界或改变碰撞与战斗判定**。

## 5. 常用验证命令速查

区分**离线视觉回归**（`pnpm.cmd test:visual`，走 `playwright.visual.ts` 独占端口 `15174`）与**联机权威 E2E**（`pnpm.cmd test:e2e`，需真实服务端联调）：

```powershell
Push-Location game-web-client

# A01、地图编辑器与大世界聚焦回归
pnpm.cmd test:visual a01.visual.ts --grep '独立地图编辑器|大世界 1024|V02 双人' --output=test-results/map-handoff

# 30 秒实景路线（城门 -> 石桥 -> 山贼交手 -> 拾取收剑）
pnpm.cmd test:visual world-30s.visual.ts --output=test-results/world-30s

# 青衫剑客 V5 / 共享剑法工作台回归
pnpm.cmd test:visual qingshan-v5 --output=test-results/qingshan-v5
pnpm.cmd test:visual sword-motion --output=test-results/sword-motion

# 联机权威战斗 / 双客户端可见性 E2E（涉及联机改动时运行）
pnpm.cmd test:e2e combat-authority.e2e.ts multiplayer.e2e.ts

# 完整基础校验（构建后核对开发态编辑器/工作台未打入 dist/）
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd build

Pop-Location
```

## 6. 交接汇报口径

每次 QA 收口必须明确区分四项事实：
1. **已实测入口与路径**（具体 URL、分辨率、真实操作还是回放脚本）；
2. **改动前后对照证据**（截图/录像路径与实测指标）；
3. **明确未测项**（例如：离线预览通过不等于双人联机、四档硬件压测或美术最终定稿）；
4. **遗留风险与回退方式**。
