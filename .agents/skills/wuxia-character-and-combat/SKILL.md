---
name: wuxia-character-and-combat
description: Legendary Online 新国风唯美写实高颜值角色生产全链（主角走 CC4 + CCiC-Unity-Tools 2.2.7 或高精东方写实分层角色资产，55 骨/6 Socket/11 弹簧骨/浅色下摆 AO 洁面）、批量 NPC 高精少母版三区动态染色裂变、数据驱动高武动作（Playables/GAS 帧表解耦）与打击反馈验收流程。凡是制作或精修角色模型、贴图、骨骼绑定、NPC 裂变、换装、招式动画或打击反馈时必须使用本 Skill。
---

# wuxia-character-and-combat：新国风高颜值角色、NPC 裂变与高武战斗规范

本 Skill 对齐 [3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)（第 3、5 章）、[Unity6客户端全链路生产总图与工具清单](../../../docs/03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md)、[Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md) 与 `game-unity-client/sync-combat.cjs`。**严禁将历史 53 骨 MPFB2/Three.js 骨架按骨序混入 Unity 6 的 55 骨 Humanoid 体系。**

---

## 0. 角色生产 4 阶段硬闸口、人物 2.0 双阶段路线与材质避坑

### 0.1 角色生产 4 阶段硬闸口（严禁跳闸进引擎硬铺）

每次新建或重构角色前须先列清规划（定位、拆件、预算与验收标准），并严格依次过闸：

| 闸口 | 核心产出 | 过闸硬标准 |
| :---: | --- | --- |
| **Gate 1** | **立项拆件清单** | 明确角色级别（主角 / 核心 NPC / 批量裂变 NPC / 重甲 Boss）、7.5～8 头身比例、时装与挂件拆件边界、6 Socket 需求及面数上限（≤ 35k） |
| **Gate 2** | **A-Pose 概念定妆图（主人审签）** | 输出纯灰无背景、严格左右对称的正/背面 A-Pose 定妆图（明确骨相、7-2-1 配色与发冠结构），**经主人审签通过**后方可进入 3D 建模或图生 3D |
| **Gate 3** | **白模骨骼动捕验尺** | 完成保颜减面、55 骨 Humanoid 满映射、6 Socket 与 11 弹簧骨绑定，在 Unity 白模态套用 60 Hz 共享动捕实测持剑、挥斩穿插、重心与 `-rigQA` 基线 |
| **Gate 4** | **美术材质精修与 Win64 实拍验收** | 完成皮肤/眼瞳/发丝/丝绸 PBR 精修与 AO 洁面（≥ 0.65），通过 Win64 自由 3D 1.8 m 拉近看脸与 `-rigQA` 26 帧复拍目检（0 报错、无紫材质/崩溃；WebGL 与性能数值仅为后期参考指标） |

### 0.2 角色统一收口路线与 AI 3D 禁用红线

- **主角与剧情核心角色（唯一主线）**：统一走 **6800 CC4 + `soupday/CCiC-Unity-Tools 2.2.7`（或高精东方写实分层角色资产）**，建立眼球/睫毛/发片/头身衣分离的高精度主角体系，保留 55 骨 Humanoid / 6 Socket / 11 弹簧骨契约并配合 URP 17 皮肤 SSS、眼神光、发丝天使环与丝绸织纹材质（阶段 A 四件套着色器能力继续保留用于提升布料与现役资产质感）；
- **批量 NPC（低成本高精工业化裂变）**：市井/镖师/帮众等批量路人统一走 **「高精少母版 × 三区动态染色（`MaterialPropertyBlock`）× 6 Socket 挂件 × ±6% 体型微调」**，兼顾端游质感与同屏性能；
- **AI 3D（混元 3D / Tripo3D）绝对红线**：**明令禁止使用 AI 图生 3D 生成近景写实主角脸**（单网格一体塑像缺少独立角膜、睫毛与发片，近景必现泥塑蜡像感，无法靠后期着色补救），AI 3D 仅限 `0.5–1.5 m` 刚体小摆件/挂件辅助与概念参考。

### 0.3 `Silk.shader` 实测避坑备忘（Item 30 排查铁律）

- **禁止默认方案跳过 Normal / Specular / PBR 硬乘冷青色**：Item 30 实测查明，`game-unity-client/Assets/WuxiaGame/Resources/Silk.shader` 在默认分支（`_InkStyle <= 0.5`）曾直接跳过 `_BumpMap` 法线、`_MetallicGlossMap` 镜面粗糙度与 `UniversalFragmentPBR` 光照，仅对 `base` 硬乘冷青色（`half3(.38,.55,.63)`）并叠加冷青边缘光，造成布料发灰死板、缺乏织纹与高光质感。
- **强制规范**：任何面向 80% 真实古风 PBR 主画风的默认角色着色器，**必须完整保留 Normal + Specular/Metallic + URP PBR 通道**，并在此基础上叠加阶段 A 四件套（SSS / 眼神光 / 天使环 / 丝绸织纹）与浅色下摆 SSAO 下限 `≥ 0.65` 保护，**严禁以水墨风格为由回退至跳过 PBR 的硬乘着色**。

---

## 1. 开放资产原创高颜值角色全链路（防引擎锁死）

高价值角色母版永存开放通用格式于 `LEGENDARY_ASSETS_ROOT`（与云端 `us-assets:`），严禁锁死在 Unity 私有资产中：

1. **概念定妆（4060 · Codex 云端 `imagegen`）**：
   - 生成正面/背面**纯灰无背景、严格左右对称 A-Pose** 定妆图；
   - **新国风唯美写实审美**：吸收《天涯明月刀》清冷东方骨相（**7.5～8 头身**）与 80% 真实古风绸缎/皮革/金属 PBR 质感（遵循 7-2-1 配色：月白、云白、青墨、靛青主辅色 + 克制朱红/暗金点睛，反对过度水墨化发灰），五官清晰、发冠饰件结构明确。
2. **高精分层主角源模（6800 · CC4 + `CCiC-Unity-Tools 2.2.7` / 外部高精写实资产）**：
   - 主角与核心剧情角色在 6800 通过 CC4 Pipeline（或经过商用授权核验的高精东方写实分层资产）导出头身/双层眼/透明发片/可换衣装分离结构，完整归档至 `LEGENDARY_ASSETS_ROOT` 并登记来源、版本与 SHA-256（**严禁再用 AI 图生 3D 一体人模做近景写实主角脸**）。
3. **Blender 4.5 总装与 55 骨精绑（6800 · RX 6800 HIP）**：
   - **保颜拓扑预算**：面部、发丝与领口保留高密度拓扑，全身精简至 **~33.8k 三角面（游戏档硬上限 ≤ 35k 面）**；
   - **55 骨 Unity Humanoid 满映射**：零漏绑顶点、每顶点最多 4 个归一化骨骼权重、脚底严格归零 `Y = 0`；
   - **6 个标准命名挂点（Sockets）**必须齐全且朝向正确：
     - `Socket_Weapon_R` / `Socket_Weapon_L`（左右手掌轴对齐，待机/拔剑/挥斩剑刃绝不穿衣摆；M1-1 已实装高精混元古剑 `Qingfeng.obj` 标样）
     - `Socket_Back_Weapon`（`UpperChest`，背负武器/披风）
     - `Socket_Head_Crown`（`Head`，玉冠/发簪/斗笠）
     - `Socket_Waist_Acc`（`Hips`，剑鞘斜佩/玉佩/香囊）
     - `Socket_Chest_Vfx`（`Chest`，护体罡气/蓄力特效锚点）
   - **11 根次级弹簧骨（`SpringBoneChain`）**：统一命名 `Hair_Back_*` 与 `Cloth_*`，保证发尾与长袍下摆物理摆动自然且下摆权重平滑无拉丝；
   - **微表情基础位**：现行母版至少保留 `Blink_L`、`Blink_R`、`Brow_Frown`（由 `SpringBoneChain` 驱动）。
4. **浅色下摆 AO 洁面标准（TD-02 已在 M1-1 验证落地，新角色必守）**：
   - 浅月白/云白/浅青绸缎在烘焙 AO 与 Albedo 时，袍摆内折与脚踝暗部严禁发黑显脏；
   - 旗舰档 SSAO 由材质采样控制，`Silk.shader` 浅色布料遮蔽系数下限强制 **`≥ 0.65`**，并在纯自由 3D 低角度近景拉近（1.8 m）目检确认布面清透、肤色温润。
5. **批量 NPC 多样性裂变原则（主人最新拍板）**：
   - **NPC 优先走低成本工业化裂变**：采用 **「少母版（2～4 套高质量男女/体型母版）× 三区动态染色（主布/副襟/饰带 RGB Mask，运行时走 `MaterialPropertyBlock` 零材质实例膨胀）× 6 Socket 挂件混搭（斗笠/玉冠/长剑/钢刀/酒葫芦/货担）× ±6% 体型微调（身高/肩宽等比微调）」**，快速量产数十种市井百姓、镖师、帮众与掌柜；
   - **玩家自由滑块捏脸后置**：玩家侧精细滑块捏脸留待后续阶段再挂标准素头 BlendShape，不阻塞当前流水线建设与首张旗舰标杆地图落地。
6. **开放格式导出与同步**：
   - 导出标准 FBX + 三通道开放 PNG（`*_Albedo.png`、`_MetallicSmoothness.png`、`_Normal.png`，NPC 染色件另附 `*_DyeMask.png`）至 `LEGENDARY_ASSETS_ROOT/work/tiandao-humanoid-rigged-v1/<actorId>/`；
   - 经 `game-unity-client/sync-combat.cjs` 同步至忽略目录 `Assets/WuxiaGame/Art/Local/Combat/`（保留已验 Humanoid `.meta` 与 GUID）；严禁把 `> 2 MB` 角色源文件提交进 Git。

---

## 2. 高武动作、数据驱动战斗（Playables + GAS 帧表）与动捕合规

### 2.1 共享 60 Hz 动作基线与 `Playables` / GAS 演进规范
吸收动作网游数据驱动最佳实践（`Playables API` / `Animancer` 纯代码动画 + GAS 招式帧表解耦）与 `Unity-Technologies/skills` 零 GC 规范（100% 兼容 `Unity 6000.0.30f1` 与 `EngineCore → WuxiaGame`）：

- **当前稳定基线**：全角色复用 `Shared.controller`（55 骨 11 态），由 `moveset-manifest.json` → `moves.json` 按 **60 Hz 帧表** 驱动。
- **M2 纯代码动画演进（`Playables API` / `Animancer` 思路）**：招式与兵器派生增多后，在 `EngineCore.Combat` 逐步引入原生 `PlayableGraph`（`AnimationClipPlayable` + `AnimationLayerMixerPlayable`）或兼容纯代码动画层，按数据表直接播放与混合 Clip，消除 Mecanim 状态机连线爆炸与过渡期字符串/状态哈希 GC；**`OnDestroy()` 必须显式调用 `playableGraph.Destroy()` 防原生内存泄漏**。
- **GAS 招式帧表解耦与零 GC 热路径**：
  - 招式逻辑与渲染彻底解耦：编辑器/配置表（未来 `Luban`）导出的招式帧表在运行时加载为 **Blittable `struct`**（`StartupFrames / ActiveFrames / RecoveryFrames / CancelFrames / SuperArmorFrames / ParryFrames / InvulnerableFrames`），招式状态机仅维护整数帧计数与整型 Tag ID，**严禁在判定热路径使用 Unity Animation Events（防装箱 GC）、LINQ、闭包 Lambda 或字符串比较**；
  - 命中判定统一使用预分配缓冲区（`Physics.OverlapCapsuleNonAlloc` / `OverlapSphereNonAlloc`），受击火花、剑气与伤害飘字走预热对象池；
  - 连招/突进坚持**确定性位移曲线差分**（抗帧率波动，方便后期 M4 服务端 20 Tick/s 同口径校验）。
- **进阶分层与 IK**：
  - 使用 `Avatar Mask` 拆分上下半身（移动中拔收剑、格挡、用药、暗器）；
  - M2 引入 `Animation Rigging` 补齐斜坡/台阶脚部 IK、手腕剑轴实时校准与头眼注视目标；
  - 轻功向三段踏云、踏墙借力、屋檐落瓦与踏水点波演进，并与纯自由 3D 相机 FOV/臂长联动。

### 2.2 动作生产路线定案与商用许可防火墙
- **正式定案生产路线（2026-12-29 拍板，已评估弃用本地 4060 `GVHMR`）**：采用 **「Mixamo / 开源专业棚拍动捕 + 云端视频动捕（DeepMotion / Plask / Rokoko Video）/ Cascadeur 物理补间 + Unity 变速 / 顿帧 / 高武剑气特效」**，以低流量与高物理质感产出可商用高武招式与轻功动作；
- **商用许可防火墙**：所有进入正式发布包的动作原片必须为 **CC0 1.0 / Apache-2.0 / MIT / Original** 或明确商用授权来源，严禁将含 **SMPL / SMPL-X / GVHMR / CC-BY-NC** 非商用限制的资产放入正式发布目录。

### 2.3 打击感与视觉反馈硬标准（80% 冷兵器真实打击 + 20% 水墨剑意）
- **接触窗与预输入**：青锋三式接触窗（起云 `19–28`、流风 `18–26`、归雪 `22–35` 帧），前两式支持连招预输入，格挡/闪避按配置帧表可取消收招；
- **双边顿帧（Hitstop）**：受击与格挡施加 **40～75 ms** 双边短暂定格（如 `45 / 55 / 75 ms`），受击方在冻结前推进过渡帧（`~0.065 s`）避免定格在待机态；**顿帧绝不暂停网络收包**；
- **视觉反馈克制**：吸收《燕云十六声》凌厉冷兵器打击感——清晰金属火花、可控方向性震屏、受击方向微摆与克制双轨剑弧（`BladeLight.shader` 主色 + 暗金边，20% 水墨挥毫意境，禁止廉价高饱和光污染，换人与切招即时清轨）。

---

## 3. 防呆工作流与必跑 `-rigQA` 验收流程

吸收 **`Besty0728/Unity-Skills`** 的「读态校验 → 原子变更 → 读回验证 → 失败回滚」防呆思想：每次更新角色网格、贴图、权重、挂件或招式前，先核验 55 骨满映射、6 Socket 命名、归一化权重与脚底 `Y = 0`；变更后使用**不同的空输出目录**在 Windows 1080p 可见窗口执行固定相位复拍对比，任一门禁不通过即回滚本地派生资产与 `.meta`：

```powershell
$out = New-Item -Type Directory -Path "$env:TEMP\rig-$(Get-Date -Format yyyyMMdd-HHmmss)"
./game-unity-client/Builds/Windows/Legendary.exe `
  -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 `
  -combatBoard $out.FullName -rigQA -logFile "$out\player.log"
```

**逐项验收门禁（缺一不可）**：
1. **日志硬指标**：核对 `player.log` 全部 5 行均为 `bones=55 states=11`（扩招后对齐当前招式总数），0 编译/空引用/Shader 报错；
2. **帧产物完整**：检查 26 张非空原帧（覆盖五人同框、跨步、格挡、流风与右手握剑近景）；
3. **强制目检清单**：
   - 脸型与五官清晰无崩坏、肤色柔和边缘光正常；
   - 浅色下摆无发黑脏 AO（下限 ≥ 0.65）、跨步/闪避无拉丝撕裂；
   - 右手握柄与掌轴贴合、待机与挥斩剑刃不穿衣摆；
   - 热切换（`F1～F4`）继承位置与状态相位且剑光及时清轨；
   - 若涉及 NPC 裂变，额外核验三区染色 `MaterialPropertyBlock` 未触发材质实例化激增、挂件无漂浮穿模；
4. **整套演武复拍**：`./game-unity-client/capture-combat.ps1` 验证三轮连招命中帧、顿帧毫秒与画面无紫材质/崩溃/穿插（平均 FPS、专用显存峰值、`0 B GC` 等基准压测仅在主人明确要求优化时启用，日常迭代禁跑压测）。
