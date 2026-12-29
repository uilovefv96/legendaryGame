---
name: wuxia-character-and-combat
description: Legendary Online 高颜值原创天刀角色生产全链（imagegen 对称 A-Pose → 6800 混元 V3.6 → Blender HIP 33.8k 保颜减面与 55 骨/6 Socket/11 弹簧骨/浅色下摆 AO 洁面）、模块化时装与高武动作/轻功/顿帧/剑弧验收流程。凡是制作或精修角色模型、贴图、骨骼绑定、换装、招式动画或打击反馈时必须使用本 Skill。
---

# wuxia-character-and-combat：原创天刀角色与高武战斗生产规范

本 Skill 对齐 [3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)（第 3、5 章）、[Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md) 与 `game-unity-client/sync-combat.cjs`。**严禁将历史 53 骨 MPFB2/Three.js 骨架按骨序混入 Unity 6 的 55 骨 Humanoid 体系。**

---

## 1. 开放资产原创天刀角色全链路（防引擎锁死）

高价值角色母版永存开放通用格式于 `LEGENDARY_ASSETS_ROOT`（与云端 `us-assets:`），严禁锁死在 Unity 私有资产中：

1. **概念定妆（4060 · Codex 云端 `imagegen`）**：
   - 生成正面/背面**纯灰无背景、严格左右对称 A-Pose** 定妆图；
   - 东方清雅写实 **7.5～8 头身**，符合方案 A「清雅水墨天刀」审美（月白、云白、青墨、绯玄等雅致古风层次），五官清晰、发冠饰件结构明确。
2. **图生 3D 高模（6800 · 混元 3D Studio V3.6）**：
   - 导入对称 A-Pose 原画生成 PBR 源高模，完整归档至 `LEGENDARY_ASSETS_ROOT/source/hunyuan/` 并登记来源、参数与 SHA-256。
3. **保颜瘦身与 55 骨精绑（6800 · Blender 4.5 RX 6800 HIP）**：
   - **保颜拓扑预算**：面部、发丝与领口保留高密度拓扑，全身精简至 **~33.8k 三角面（游戏档硬上限 ≤ 35k 面）**；
   - **55 骨 Unity Humanoid 满映射**：零漏绑顶点、每顶点最多 4 个归一化骨骼权重、脚底严格归零 `Y = 0`；
   - **6 个标准命名挂点（Sockets）**必须齐全且朝向正确：
     - `Socket_Weapon_R` / `Socket_Weapon_L`（左右手掌轴对齐，待机/拔剑/挥斩剑刃绝不穿衣摆）
     - `Socket_Back_Weapon`（`UpperChest`，背负武器/披风）
     - `Socket_Head_Crown`（`Head`，玉冠/发簪/斗笠）
     - `Socket_Waist_Acc`（`Hips`，剑鞘斜佩/玉佩/香囊）
     - `Socket_Chest_Vfx`（`Chest`，护体罡气/蓄力特效锚点）
   - **11 根次级弹簧骨（`SpringBoneChain`）**：统一命名 `Hair_Back_*` 与 `Cloth_*`，保证发尾与长袍下摆物理摆动自然且下摆权重平滑无拉丝；
   - **微表情与捏脸 BlendShape**：至少预留 `Blink_L`、`Blink_R`、`Brow_Frown`（由 `SpringBoneChain` 实时驱动），新母版同步预留标准捏脸扩展形变位。
4. **浅色下摆 AO 洁面标准（解决 TD-02 必查）**：
   - 浅月白/云白/浅青等亮色绸缎在烘焙 AO 与 Albedo 时，袍摆内折与脚踝暗部极易发黑显脏；
   - 规定浅色布料 AO 下限钳位 **`≥ 0.65`**，避免纯黑叠加脏影，并在 Unity `Silk.shader` 下用自由 3D 低角度近景拉近目检确认布面清透、肤色温润且不与背景灰墙糊成一片。
5. **开放格式导出与同步**：
   - 导出标准 FBX + 三通道开放 PNG（`*_Albedo.png`、`_MetallicSmoothness.png`、`_Normal.png`）至 `LEGENDARY_ASSETS_ROOT/work/tiandao-humanoid-rigged-v1/<actorId>/`；
   - 经 `game-unity-client/sync-combat.cjs` 同步至忽略目录 `Assets/WuxiaGame/Art/Local/Combat/`（保留已验 Humanoid `.meta` 与 GUID）；严禁把 `> 2 MB` 角色源文件提交进 Git。

---

## 2. 高武动作、轻功与打击感规范

### 2.1 共享 60 Hz 动作与状态架构
- **共享控制器（`Shared.controller`）**：全角色复用同一 Unity Humanoid 控制器，当前基线锁定 **11 状态**（`anim_sword_idle`、`sprint_loop`、`qinggong_jump`、`qinggong_air_loop`、`qinggong_land`、`combo_1_qiyun`、`combo_2_liufeng`、`combo_3_guixue`、`dodge_roll`、`sword_block`、`hit_react`），由 `moveset-manifest.json` → `moves.json` 严格按 **60 Hz 帧表** 驱动。
- **商用许可防火墙**：所有接入动作原片必须为 **CC0 1.0 / Apache-2.0 / MIT / Original** 或已明确授权的动捕源文件；严禁含 **SMPL / GVHMR / CC-BY-NC** 限制权重的动作进入发布包。
- **进阶分层演进**：
  - 使用 `Avatar Mask` 拆分上下半身（移动中拔收剑、格挡、用药、暗器）；
  - 连招/突进采用**确定性位移曲线差分**（抗帧率波动，方便后期服务端同口径校验）；
  - 轻功向三段踏云、踏墙借力、屋檐落瓦与踏水点波演进，并与自由 3D 相机 FOV/臂长联动。

### 2.2 打击感与视觉反馈硬标准
- **接触窗与预输入**：青锋三式接触窗（起云 `19–28`、流风 `18–26`、归雪 `22–35` 帧），前两式支持连招预输入，格挡/闪避按配置帧表可取消收招；
- **双边顿帧（Hitstop）**：受击与格挡施加 **40～75 ms** 双边短暂定格（如 `45 / 55 / 75 ms`），受击方在冻结前推进过渡帧（`~0.065 s`）避免定格在待机态；**顿帧绝不暂停网络收包**；
- **霸体、弹反与受击方向**：按招式配置表声明 `superArmorFrames`、`parryFrames`、`invulnerableFrames`，命中反馈包含火花粒子、相机可控震屏与双轨剑弧（`BladeLight.shader` 主色 + 金边，换人与切招即时清轨）。

---

## 3. 角色与战斗必跑 `-rigQA` 验收流程

角色网格、贴图、权重、握柄或招式每次修改前后，均须使用**不同的空输出目录**在 Windows 1080p 可见窗口执行固定相位复拍对比：

```powershell
$out = New-Item -Type Directory -Path "$env:TEMP\rig-$(Get-Date -Format yyyyMMdd-HHmmss)"
./game-unity-client/Builds/Windows/Legendary.exe `
  -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 `
  -combatBoard $out.FullName -rigQA -logFile "$out\player.log"
```

**逐项验收门禁（缺一不可）**：
1. **日志硬指标**：核对 `player.log` 全部 5 行均为 `bones=55 states=11`，0 编译/空引用/Shader 报错；
2. **帧产物完整**：检查 26 张非空原帧（覆盖五人同框、跨步、格挡、流风与右手握剑近景）；
3. **强制目检清单**：
   - 脸型与五官清晰无崩坏、肤色柔和边缘光正常；
   - 浅色下摆无发黑脏 AO、跨步/闪避无拉丝撕裂；
   - 右手握柄与掌轴贴合、待机与挥斩剑刃不穿衣摆；
   - 热切换（`F1～F4`）继承位置与状态相位且剑光及时清轨；
4. **整套演武复拍**：`./game-unity-client/capture-combat.ps1` 验证三轮连招命中帧、顿帧毫秒、平均 FPS 与专用显存峰值。
