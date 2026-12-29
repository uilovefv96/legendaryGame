# Unity 6 客户端全链路工业化生产总图与工具清单

> **文档定位（L1/L2 核心工业化生产蓝图 · 2026-12-29 彻底松绑升级）**：本总图对齐 [ADR-011](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)、[3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) 与 [Unity 6 URP 武侠视觉圣经](../art-review/unity6-urp-wuxia-style-bible.md)，落实主人最新三项顶层拍板：
> 1. **纯自由 3D 第三人称唯一设计标准**：彻底告别历史 2.5D 束缚，不再为 2.5D 妥协任何关卡高低差、屋顶落脚、立体轻功或战斗运镜（现存 `V` 键正交俯视仅降级为内部调试视角）；
> 2. **新国风唯美写实画风**：**80% 真实古风 PBR 肌理 + 20% 克制东方水墨远景与招式意境**（明确反对过度水墨化发灰），融合《天涯明月刀》清冷东方骨相 ×《燕云十六声》厚重砖木与冷兵器打击感 ×《逆水寒》精致园林烟雨、市井活城与 94.5% 留白极简 UI；
> 3. **先立工业化流水线，再直出旗舰标杆首图**：彻底摆脱早期临川 2.5D 九宫格等历史旧需求包袱，先把 4 条工业化生成链路和缺口工具补齐，再直接对标顶级大作打造第一张纯自由 3D 旗舰标杆地图！

---

## 0. Unity 6 四大工业化生产链路总览

```mermaid
flowchart LR
  subgraph L1["链路 ① 360° 自由 3D 地图链"]
    M_IN["地形/水系规划 + Poly Haven PBR + 混元地标"]
    M_MID["Blender 4.5 四面建筑/LOD + Terrain Tools + Splines"]
    M_OUT["Addressables 分块 + 四层碰撞 + 晴雨雪昼夜场景"]
    M_IN --> M_MID --> M_OUT
  end

  subgraph L2["链路 ② 高颜值主角 & NPC 染色裂变链"]
    C_IN["4060 imagegen 对称 A-Pose + 6800 混元 V3.6"]
    C_MID["Blender HIP 33.8k 保颜/55骨/6Socket/11弹簧骨/AO≥0.65"]
    C_OUT["主角母版 + 少母版×三区动态染色×6Socket×±6%体型 NPC"]
    C_IN --> C_MID --> C_OUT
  end

  subgraph L3["链路 ③ 高武动作 & 动捕物理补间链"]
    A_IN["Mixamo/开源专业棚拍动捕 + 云端视频动捕/Cascadeur 物理补间"]
    A_MID["Blender 55骨重定向 + 60Hz 帧表 + Animation Rigging IK"]
    A_OUT["Shared.controller → Playables/GAS 帧表 + Unity 变速顿帧高武剑气"]
    A_IN --> A_MID --> A_OUT
  end

  subgraph L4["链路 ④ 表现 / 音效 / 数据配置链"]
    D_IN["ShaderGraph 特效 + CC0 武侠音效 + Excel/JSON 策划表"]
    D_MID["BladeLight/顿帧对象池 + Luban 导表 + TMP 3500字库"]
    D_OUT["94.5% 留白极简 UI + 打击声画闭环 + 双端强类型数据"]
    D_IN --> D_MID --> D_OUT
  end

  M_OUT --> BUILD["Unity 6000.0.30f1 双档构建与 6 层实机验收\nPCFlagship 零妥协 | WebGL 首包 ≤ 20 MB | Player 0 MCP"]
  C_OUT --> BUILD
  A_OUT --> BUILD
  D_OUT --> BUILD
```

---

## 1. 链路 ①：360° 自由 3D 地图与场景工业化生产链

彻底取代早期 Three.js 2.5D 单面烘图切片，面向大高差地形、四面建筑、屋顶可落脚与 360° 远山天穹的立体大世界生产。

| 环节 | 规范与产物清单 |
| --- | --- |
| **输入物** | 标杆区块白模规划图、Poly Haven CC0 PBR 底材（`LEGENDARY_ASSETS_ROOT/environments/polyhaven/registry.json`）、混元 V3.6 精雕地标/小品原包（石狮/灯笼/酒坛/牌坊浮雕/山石）、`Looks.json` 气候与 7-2-1 配色配方 |
| **中间产出** | ① 开放格式 `.blend` 四面建筑套件与 `LOD0/LOD1/LOD2`（0–35 / 35–85 / 85–220 m）；② Unity 地形高度图/权重图（`Terrain Tools`）与河道/山道/围墙样条曲线（`Splines`）；③ 四层分离碰撞壳（`WalkSurface` 行走面 / `Environment` 相机防穿墙 / 屋檐轻功落脚层 / 调试触发层）；④ `InkSky.shader` 三环远山云海（121 / 183 / 260 m） |
| **终态产物** | 投影至 `Assets/WuxiaGame/Art/Local/` 的开放网格与贴图、按区拆分的 `Addressables` 资源组（`PC_Local` 与 `WebGL_Remote`）、支持晴/雨/雪/昼夜四态插值的可执行场景与双端构建包 |
| **验收门禁** | ① 360° 环绕与轻功登顶零世界边缘空洞、贴墙弹簧臂收缩无穿墙；② 桥梁/台阶 256 步高度采样贴地无陷脚；③ 远区卸载 `Addressables.Release(handle)` 显存收敛、0 洋红/0 控制台错；④ PC 旗舰 1080p ≥ 60 FPS（显存 ≤ 1.5 GB），WebGL 首包严格 `≤ 20,000,000` 字节 |
| **已有工具 ✅** | Blender 4.5 HIP（6800 主力烘焙/减面）、`CityPipeline/export-kit.py` & `sync.cjs`、`CanalBuilder.cs`、`WalkSurface`、`ChunkStreamManager`、`PlanarWater`、`WorldClimate`、`InkSky.shader`、`FollowCamera` 自由 3D 弹簧臂、`CoplayDev/unity-mcp v10.4.0`、`capture-map.ps1` / `-orbitBoard` / `capture-webgl.cjs` |
| **缺口工具 ⚠️ 与优先级** | **P0**：`com.unity.terrain-tools`（大高差山地/梯田/渡口地形雕刻与多材质混合）、`com.unity.splines`（自然弯曲河道、官道、山路与围墙栏杆生成）；<br>**P1**：`com.unity.cinemachine`（Cinemachine 3 自由 3D 运镜、轻功/处决电影机位与阻尼微调）、CC0 高品质东方植被库（竹林/古松/垂柳/芦苇 + GPU Instancing 风场）、四面建筑 LOD0/1/2 自动减面批处理脚本；<br>**P2**：光照探针与反射探针自动化烘焙脚本（针对室内酒楼与深檐暗部补光） |

---

## 2. 链路 ②：高颜值主角 & 批量 NPC 三区动态染色裂变链

### 主人最新产品定调（必须严格遵守）
- **批量 NPC 工业化优先**：面对大主城与坊市成百上千名活体 NPC，绝不为每个 NPC 单独重做高模，统一走 **「少母版（2～4 套高颜值基础素体/古装母版）× 三区动态染色（主布/副襟/饰带 RGB Mask + `MaterialPropertyBlock`，零材质球复制膨胀）× 6 Socket 挂件混搭（斗笠/玉冠/武器/腰饰/货担）× ±6% 体型微调（身高与肩宽比例微调）」** 批量裂变；
- **玩家自由滑块捏脸后置**：玩家侧精细滑块捏脸留待后续阶段再挂载标准素头 BlendShape 轨道，当前阶段不投入高成本捏脸 UI 与海量面捕形变，集中火力把主角高颜值定妆、时装质感与 NPC 生态做精。

| 环节 | 规范与产物清单 |
| --- | --- |
| **输入物** | 4060 Codex 云端 `imagegen` 纯灰无背景对称 A-Pose 定妆图（7.5～8 头身东方清冷骨相）、6800 混元 V3.6 角色与刚体武器/配饰原包（如 `Qingfeng.obj` 高精古剑、斗笠、玉冠、酒葫芦） |
| **中间产出** | 6800 Blender 4.5 HIP 产出的开放资产母版（常驻 `LEGENDARY_ASSETS_ROOT` 与 `us-assets:`）：~33.8k 三角面保颜拓扑（硬限 ≤ 35k）、55 骨 Unity Humanoid 满映射、6 标准 Socket（`Weapon_R/L`、`Back_Weapon`、`Head_Crown`、`Waist_Acc`、`Chest_Vfx`）、11 根次级弹簧骨（`Hair_Back_*`/`Cloth_*`）、三通道开放 PNG + 浅色下摆 AO 洁面校准（`Silk.shader` 遮蔽下限 ≥ 0.65）+ NPC 专用 `*_DyeMask.png`（R 主衣 / G 副襟 / B 绶带饰边） |
| **终态产物** | 经 `sync-combat.cjs` 投影至 `Local/Combat/` 的主角与 NPC 母版 FBX/材质、NPC 外观裂变配置表（母版 ID + 三区色值 + Socket 挂件组合 + 体型倍率）、模块化时装槽位资产 |
| **验收门禁** | ① `-rigQA` 26 帧复拍全员 `bones=55`、0 漏绑顶点、脚底 `Y = 0`；② 自由 3D 1.8 m 拉近看脸无崩坏、肤色温润、浅色下摆无发黑脏 AO；③ 右手握柄贴合掌轴不穿衣摆；④ 同屏 20+ 染色裂变 NPC 经 `MaterialPropertyBlock` 合批渲染无显存/DrawCall 激增 |
| **已有工具 ✅** | 4060 Codex 云端 `imagegen`、6800 混元 3D Studio V3.6 + TokenHub CLI、Blender 4.5 HIP、`sync-combat.cjs`、`Silk.shader`（含 AO ≥ 0.65 洁面与边缘光）、`SpringBoneChain.cs`、`CharacterSwapController.cs`、`SwordKit.cs`、`-rigQA` 自动复拍 |
| **缺口工具 ⚠️ 与优先级** | **P0**：`Silk.shader` 三区动态染色（RGB DyeMask + `MaterialPropertyBlock`）扩展、NPC 外观裂变生成器与 6 Socket 刚体挂件批产（补齐批次 B 斗笠/玉冠/单刀/折扇/酒葫芦）；<br>**P1**：主角四槽位模块化时装拆分（`Head/Hair`、`Body/Robe`、`Mantle/Waist`、`Weapon` 共享骨骼数组）；<br>**P2（明确后置）**：标准素头 BlendShape 捏脸体系（眼距/眉角/下颌等）与捏脸 UI |

---

## 3. 链路 ③：高武动作、棚拍动捕与物理补间链

> **2026-12-29 主人正式定案**：经 4060 本地 `GVHMR` 只读摸底评估，本地部署 `GVHMR` 需下载 `6.25～9.2 GB`（远超计费流量红线）、8 GB 显存受限且受 PRL v1.0 / SMPL 非商用许可约束，投入产出比低，**正式评估弃用本地 4060 `GVHMR`**；武学动作路线正式定案为 **「Mixamo / 开源专业棚拍动捕 + 云端视频动捕（DeepMotion / Plask / Rokoko Video）/ Cascadeur 物理补间 + Unity 变速 / 顿帧 / 高武剑气特效」**。

| 环节 | 规范与产物清单 |
| --- | --- |
| **输入物** | ① **基础底盘与通用动作**：Mixamo / Quaternius / GameShipKit 等开源或合规授权专业棚拍动捕；<br>② **高武武学与轻功核心招式**：云端 AI 视频动捕（DeepMotion / Plask / Rokoko Video 按需抽帧）结合 **Cascadeur** 物理重心/惯性补间精修，辅以原创关键帧手 K |
| **中间产出** | ① Blender 55 骨 Unity Humanoid 重定向 FBX（60 Hz，原地动作与确定性水平位移曲线分离）；② `moveset-manifest.json` → `moves.json` 60 Hz 招式帧表（前摇/判定窗/后摇/取消窗/霸体/弹反/无敌帧/变速曲线/顿帧）；③ 经商用许可核验的可追溯动作资产清单（`licenses/`） |
| **终态产物** | 共享 55 骨动作库、`Shared.controller`（M2 演进至 `Playables API` / `Animancer` 纯代码动画播放 + GAS Blittable Struct 招式帧表）、上下半身 `Avatar Mask`、三段轻功、斜坡/台阶脚部 IK 与 Unity 变速/顿帧/高武剑气打击表现 |
| **验收门禁** | ① 商用许可防火墙 100% 拦截无授权或 `SMPL/GVHMR/CC-BY-NC` 限制资产进入发布目录；② `-combatBoard` 核验三式命中帧、速度曲线变速与双边顿帧（40–75 ms）、零 GC 非分配物理判定（`OverlapCapsuleNonAlloc`）；③ 轻功三段腾空/登崖落瓦与自由 3D 相机 FOV 平滑联动无卡死 |
| **已有工具 ✅** | 55 骨 Unity Humanoid `Shared.controller`（11 态基线）、`HumanoidCombatController.cs`、`moveset-manifest.json` 60 Hz 帧表、Blender 4.5 动作重定向、`BladeLight.shader` 双轨剑弧、`capture-combat.ps1`、`-rigQA` |
| **缺口工具 ⚠️ 与优先级** | **P0**：`com.unity.animation.rigging`（`Animation Rigging`：斜坡/山道/台阶脚部 IK、手腕剑轴实时校准、头眼注视目标）；<br>**P1**：`Playables API`（或 `Animancer`）纯代码动作播放封装 + GAS 零 GC 招式帧表解耦、**Mixamo / 开源棚拍动捕 + 云端视频动捕（DeepMotion/Plask/Rokoko Video）/ Cascadeur 物理补间**工作流落地（本地 4060 `GVHMR` 已评估弃用）、Unity 招式变速曲线与高武剑气特效模板；<br>**P2**：可视化招式帧表编辑器（Editor 内实时预览判定胶囊、变速曲线、取消窗与剑光相位） |

---

## 4. 链路 ④：表现 / 特效 / 音效 / 数据配置链

把高武冷兵器打击感、江湖烟火声景、94.5% 留白极简 UI 与客户端/服务端共享数据表统一收口为工业化闭环。

| 环节 | 规范与产物清单 |
| --- | --- |
| **输入物** | 武侠招式/NPC/物品/任务/关卡策划配置表（Excel/JSON）、CC0/商用冷兵器/轻功/自然环境音效原片（WAV 48 kHz）、水墨笔触/火花/烟雨贴图、Noto Sans SC 开源字体 |
| **中间产出** | ① `Luban` 导出的强类型 C#（Unity `WuxiaGame`）+ Java（`game-server`）数据代码与二进制/JSON 数据包；② URP ShaderGraph 剑气/残影/受击火花与雨雪粒子预设；③ 按 Unity `optimize-audio` 分级压缩的音频资产（短打击音 DecompressOnLoad/ADPCM、长环境与古风 BGM Streaming/Vorbis）；④ TextMeshPro 分级中文字库（常用 3500 字） |
| **终态产物** | 零手写解析的双端一致数据层、对象池化的打击 VFX 与 SFX 触发器、94.5% 留白极简 `InkHud`（动静 Canvas 分离、关闭多余 `raycastTarget`） |
| **验收门禁** | ① 配置表改动一键生成双端代码，编译 0 错且零运行期字符串解析 GC；② 连续战斗 3 分钟对象池零内存泄漏、零音频爆音或通道挤占；③ 中文 HUD 零缺字方块（彻底清零 TD-07）、主屏非战斗留白率 `≥ 94%` |
| **已有工具 ✅** | `BladeLight.shader` 双轨剑弧、`Flake.shader` 与雨丝粒子、双边顿帧机制、`InkHud.cs` + `LinchuanHUD.ttf` 临时子集、Java `game-server` + `game-protocol` Protobuf |
| **缺口工具 ⚠️ 与优先级** | **P0**：**`Luban`**（跨 C# / Java 工业级数据导表工具，彻底消灭散落 JSON 硬编码）、**武侠 CC0/商用音效库 + `AudioEventBus` 音频事件管理**（剑鸣、劈砍、格挡弹反金铁声、轻功破风、踩石/踩木/踩水步态声、雨声/集市底噪）；<br>**P1**：**TextMeshPro 常用 3500 字分级字库**（清零 TD-07）、**URP ShaderGraph 20% 克制水墨特效库**（剑气波、轻功踏云残影、踏水涟漪、落叶炊烟）；<br>**P2**：FMOD / Wwise 专业互动音频中间件评估（中后期大世界动态混音按需引入） |

---

## 5. 全链路缺口工具补齐优先级总表

| 优先级 | 工具 / 包名 | 归属链路 | 解决的核心痛点 | 落地方式与双机责任 |
| :---: | --- | :---: | --- | --- |
| **P0** | **`com.unity.terrain-tools`** | ① 地图链 | 打造大高差山谷/渡口/竹林自然地形与多材质混合，彻底脱离平面地图 | UPM 官方包直接安装（6800 场景搭建 + 4060 规范收口） |
| **P0** | **`com.unity.splines`** | ① 地图链 | 工业化生成弯曲运河、山道、桥廊、城墙与沿路灯笼分布 | UPM 官方包直接安装，替代手抄坐标折线 |
| **P0** | **`com.unity.animation.rigging`** | ③ 动作链 | 解决斜坡/石阶/拱桥脚部悬空、手腕剑轴贴合与 NPC 目光注视 | UPM 官方包，接入 55 骨 Humanoid 与 `EngineCore` |
| **P0** | **`Luban` 数据导表链** | ④ 数据链 | 招式帧表、NPC 染色裂变、物品/任务配置一键同步 C# 与 Java 服务端 | 4060 主导搭建 `tools/luban/` 模板并接入双端 |
| **P0** | **三区动态染色 Shader + 6 Socket 挂件库** | ② 角色链 | 实现“少母版 × 三区染色 × 挂件 × ±6% 体型”批量裂变活体 NPC | 4060 改 `Silk.shader` + 6800 混元/Blender 补齐挂件 |
| **P0** | **CC0/商用武侠音效库 + 音频事件池** | ④ 表现链 | 补齐出招/金铁弹反/轻功/雨雪/步态声，打击感与世界沉浸度质变 | 6800 不计费宽带下载整理 CC0 音效源包至 `us-assets:` |
| **P1** | **`com.unity.cinemachine` (3.x)** | ① 地图/镜头 | 增强纯自由 3D 电影感运镜、轻功滞空/处决特写平滑过渡 | UPM 官方包，作为 `EngineCore.Camera` 可选增强层 |
| **P1** | **`Playables` / `Animancer` + GAS 帧表** | ③ 动作链 | 取代庞大 Mecanim 状态机，实现零 GC 纯代码招式驱动与连招扩展 | 4060 在 `EngineCore.Combat` 设计并落地 |
| **P1** | **TextMeshPro 3500 常用字库** | ④ UI 链 | 清零 TD-07 手工切字风险，支撑任务、对话与 94.5% 留白极简 UI | 4060 打包 Addressables 字库并验收 WebGL 首包 |
| **P1** | **Mixamo/棚拍 + 云端动捕/Cascadeur 工作流** | ③ 动作链 | 取代已评估弃用的本地 4060 `GVHMR`，低流量高效产出带物理重心的高武武学与轻功动作 | 6800 下载整理棚拍包 + 4060 云端抽帧/Cascadeur 物理补间与 Unity 变速顿帧调优 |
| **P2** | **标准素头 BlendShape 捏脸体系** | ② 角色链 | 后续开放玩家精细滑块捏脸与外观自定义 | 后置至标杆首图与核心玩法闭环之后 |

---

## 6. 彻底摆脱旧包袱：旗舰仿造标杆首图正式定案（已锁定方案 B）

> **2026-12-29 主人正式拍板定案**：现有临川 12 块（`LinchuanCore4Chunk`）已圆满完成 Unity 6 技术验证使命，接下来彻底摆脱历史 2.5D 九宫格旧需求包袱——先按上表补齐 P0 工业化流水线工具，随即直接打造第一张纯自由 3D 旗舰标杆首图，**正式锁定方案 B：《清溪渡口与悬崖竹林古刹》**（对标《燕云十六声·清河神仙渡》：一次打通立体山坡 `Terrain Tools` + 溪流 `Splines` + 村镇酒肆 + 悬崖竹林轻功飞崖）！原方案 A《醉月水巷坊市》保留为下一阶段主城互补大区规划。

### ✅ 已锁定首图 · 方案 B：《清溪渡口与悬崖竹林古刹》（对标《燕云十六声·清河神仙渡》）

- **空间格局（约 `180 m × 180 m` 大高差复合地形 + 峡谷云海环）**：
  - **三级立体高差动线**：低海拔（`0 m`）临水渡口木栈、溪流（`Splines`）与灰瓦村镇酒肆 → 中海拔（`+12 m`）蜿蜒青石山道与密布幽篁翠竹林（`Terrain Tools` + `Splines`）→ 高海拔（`+28 m`）悬崖绝壁古刹与观云演武台；
  - **标志性视觉锚点**：山崖飞瀑/溪流木桥 + 风吹竹浪 + 村镇酒肆暖灯烟火 + 悬崖古刹残碑与苍劲古松 + 登顶俯瞰整片山谷云海；
  - **高武探索体验**：一次打通立体山坡 `Terrain` + 溪流 `Splines` + 村镇酒肆 + 悬崖竹林轻功飞崖、踏墙借力上屋顶与竹林冷兵器对决，彻底粉碎平地 2.5D 束缚感。
- **验证价值**：全面压测 `Terrain Tools` 大高差地形、`Splines` 溪流/山道、`Animation Rigging` 斜坡/台阶脚部 IK、植被 GPU Instancing、三区染色村镇 NPC 与立体轻功探索。

### 备选归档（下一阶段互补主城）· 方案 A：《醉月水巷坊市》（对标《天涯明月刀》江南水乡 ×《逆水寒》甜水巷）

- **空间格局（约 `120 m × 120 m` 精品立体核心区 + 360° 远山烟雨环）**：S 形运河穿坊 + 三层飞檐主酒楼「醉月楼」+ 双拱青石桥 + 悬灯画舫 + 20～30 名三区染色活城 NPC；待首图方案 B 跑通全套地形、轻功与动作管线后，作为城坊主城互补大区衔接扩展。

### 双方案对照与阶段定位

| 评估维度 | ✅ 首图定案 · 方案 B：《清溪渡口与悬崖竹林古刹》 | 后续互补主城 · 方案 A：《醉月水巷坊市》 |
| --- | --- | --- |
| **对标与气质** | 《燕云十六声·清河神仙渡》：历史厚重、大高差山野、村镇酒肆、竹林飞崖 | 《天涯明月刀》江南 × 《逆水寒》甜水巷：唯美烟雨、精致坊市、灯火水影 |
| **核心卖点** | `Terrain Tools` 28 m 立体高差 + 溪流 `Splines` + 村镇酒肆 + 悬崖竹林轻功飞崖 | 平面水反射 + 三层飞檐酒楼轻功 + 染色活城 NPC |
| **管线打通度** | 一次性跑通大高差地形、溪流样条、斜坡脚部 IK、村镇建筑、植被群落与高差轻功 | 复用全套建筑/桥梁/水系/三区染色管线快速扩建主城坊市 |
| **当前排期状态** | **已正式锁定为第一张纯自由 3D 旗舰标杆首图（M2 主战场）** | **规划为下一阶段（M3）主城互补大区** |
