# 【已复盘降级 · 仅作 0.5–1.5 m 小摆件与避坑参考】Tripo3D 清溪渡口首批 5 件英雄地标报批与生产规范

> **⚠️ 归档横幅：【已复盘降级 · 仅作 0.5–1.5 m 小摆件与避坑参考】（2026-12-29）**
> - **H2.5 试点实证结论**：2026-12-29 使用 Tripo3D **H2.5** 实耗 **`70` 积分** 完成首批试点（渡口相关大建筑/船体测试），实测确认：**AI 图生 3D 单张 2K 贴图铺设在 5–10 m 大型古建表面时像素密度严重崩塌（远低于写实端游 `≥ 512–1024 px/m` 底线），且飞檐/斗拱/柱础呈现明显软边泥塑感，无法靠后期 Unity 光照烘焙挽救。**
> - **处置决定**：两件试点模型**仅在仓库外部留档，严禁进入写实主图**；Tripo3D 剩余 **`230` 积分**（导出权限仅限 **H2.5**）**专留 `0.5–1.5 m` 静态硬表面小摆件**（如酒坛、石灯、香炉、茶具、小摆设）与概念参考。
> - **现行替代方案**：所有 5–10 m 大型古建一律切换为 **高精写实中国古建模块化套件（Modular Kit）+ 高密度可平铺真实扫描 PBR（石/木/瓦 Trim Sheet）+ Unity 6 URP 17 写实光影四件套（GPU Baked Lightmap + APV + SSAO + 4K HDRI/大气雾/ACES）**，详见 [Unity 6 客户端全链路生产总图与工具清单](../03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md) 与 [wuxia-3d-world-pipeline](../../.agents/skills/wuxia-3d-world-pipeline/SKILL.md)。

> **历史原状态**：Gate 2 原审签稿（2026-12-29 · 现已复盘降级归档）
> **关联真源**：[大地图 Gate 1/2 规划书](../01-产品与设计/gate2-world-and-char20/world-prototype-plan.md)（历史参考）· [Unity 6 客户端全链路生产总图与工具清单](../03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md) · [混元3D资产生成与减面接入规范](../03-工业化生产管线/混元3D资产生成与减面接入规范.md)
> **使用平台**：6800 已登录的 **Tripo3D Studio（`studio.tripo3d.com`）**
> **画风红线**：**80% 真实古风 PBR 宋明砖木石雕质感 + 20% 克制水墨意境**（7-2-1 配色：青灰/沉木/黛瓦为主，暗朱/暗金点睛，严禁高饱和霓虹色与塑料卡通感）
> **包体红线**：5 件英雄地标**全部归入 `Remote_Qingxi` 远程 Addressables 分组**，**WebGL 首包（现基线 `18.323 MB`，门禁 `≤ 20 MB`）绝对 0 字节增加**；源 GLB/FBX 永存 `LEGENDARY_ASSETS_ROOT/source/tripo3d/qingxi/` 与 `us-assets:`，**严禁 `> 2 MB` 二进制进 Git**。

---

## 0. 五大英雄挂载锚点坐标与尺寸总表（100% 对齐清溪首图场景）

| 批次 | 锚点命名（与清溪场景严格一致） | 蓝图编号与坐标 `(X, Y, Z)` / Yaw | 替代的占位原型 | 目标包围盒 `宽 W × 深 D × 高 H (m)` | 核心通行 / 碰撞硬约束 |
| :-: | --- | --- | --- | :---: | --- |
| **试水 ①** | **`HeroProp_WupengBoat`** | #03 系泊乌篷船 × 3<br>`(10.5, 0.02, -36.0)` `18°`<br>`(17.5, 0.02, -35.2)` `-12°`<br>`(22.8, 0.02, -36.5)` `35°` | 程序化 320 面轻网格 | `W 1.55 × L 5.20 × H 1.65`（吃水下延 `-0.35 m`） | 1 件模型实例化 3 次；船篷顶 `Y = 1.65 m` 留轻功落脚；**原点设在吃水线中心 `Y = 0`** |
| **试水 ②** | **`HeroProp_FerryArchway`** | #01 清溪渡口青石牌坊<br>`(0.0, 1.85, -44.0)` / `0°` | `archway_paifang` | `W 9.20 × D 2.20 × H 8.60` | **中门净宽 `≥ 4.2 m`、净高 `≥ 3.85 m` 必须完全镂空通透，严禁实心封死！** 牌坊顶 `Y_world = 10.45 m` 可轻功落脚 |
| **扩产 ③** | **`HeroProp_CliffBell`** | #23 绝壁钟亭青铜古钟<br>`(-18.0, 34.60, +84.0)` / `22°` | 亭内 180 面占位钟 | `直径 1.25 × H 1.85`（悬吊于亭梁下 `Y_local = +1.45～+3.30 m`） | 悬挂在 `lakeheart_pavilion` 内部中轴，底缘距地面 `≥ 1.35 m` 不挡人物走动；**原点设在顶钮吊环中心** |
| **扩产 ④** | **`HeroProp_TempleGate`** | #19 青云古刹山门牌坊<br>`(+4.0, 30.50, +72.0)` / `0°` | `archway_paifang`（沉栗色变体） | `W 9.20 × D 2.40 × H 8.60` | **同样要求中门 `≥ 4.2 m × 3.85 m` 彻底镂空贯通，无实心门板/照壁挡道！** 顶面 `Y_world = 39.10 m` |
| **扩产 ⑤** | **`HeroProp_TempleMainHall`** | #21 青云古刹大雄宝殿<br>`(+4.0, 32.20, +88.0)` / `0°`（坐北朝南） | `qianzhuang_bank`（4 开间重檐歇山） | `W 12.80 × D 7.80 × H 8.90`（含挑檐与高台基） | **360° 四面封闭完整建筑**（背墙/侧山墙/飞檐底面无破洞）；正门阶梯居中朝南；大殿屋脊 `Y_world = 41.10 m` 供轻功落脚 |

---

## 1. 通用铁律：为什么必须「先出图再图生 3D」，而不是纯文生 3D？

在 Tripo3D Studio 实战中，**直接纯文生 3D（Text-to-3D）生成中式牌坊和大殿时，极容易出现“门洞被实心板糊死、飞檐对称畸变、匾额出现乱码鬼画符”**，一次返工就白白浪费 35～100 积分！
**最省积分、一次成型率 > 90% 的工业化打法**：
1. 先用 4060 的 **Codex 云端 `imagegen`**（0 Tripo 积分、单图仅 ~200 KB 不触流量红线），按下方「图生 3D 参考图构图描述」产出 **纯中灰背景、正面微 3/4 视角、门洞完全透出背景灰、无阴影无文字** 的定妆图（复杂建筑如牌坊/大殿可多出一张正背图做 **Multi-View Image-to-3D**）；
2. 将定妆图上传至 6800 的 `studio.tripo3d.com`，再附上对应的英文提示词引导材质与结构；
3. 导出前先在 Tripo Studio 3D 视口旋转 360° 检查门洞通透度、底面平整度与屋脊对称度，**几何满意后再点 PBR 贴图与重拓扑（没过几何绝不花贴图积分！）**。

---

## 2. 首批 5 件英雄地标逐件提示词、构图描述与工程规范

### 地标 1：`HeroProp_WupengBoat`（江南渡口系泊乌篷船）——【第 1 批试水首选】

- **场景角色**：出生点第一眼前景（`Z = -35～-36.5 m`），停泊在清溪渡口木栈道旁，一模三用，直接决定“江南渡口烟火气”的第一印象。
- **Tripo3D 英文提示词（Prompt）**：
  > `Traditional Song-Ming dynasty Chinese Jiangnan Wupeng wooden sampan boat, curved aged dark oiled timber hull with realistic plank seams and iron nails, arched black-lacquered woven bamboo canopy covering the middle section, hollow open bow and stern decks with wooden floorboards, coiled hemp mooring rope at the bow, subtle dark brass lantern hook at the prow (no glowing light), realistic weathered PBR wood and woven bamboo texture, 80% historical realism, game-ready hero prop, isolated on solid neutral medium gray background, no water, no ground shadow, no text or watermark.`
- **中文对照提示词**：
  > 宋明江南传统木质乌篷船，微翘弧形老旧桐油深木船身带真实木板拼接缝与铁钉细节，船身中段为拱形黑漆竹编船篷（竹篾纹理清晰），船头与船尾甲板敞开中空可见船舱木踏板，船首盘绕旧麻绳缆绳并带一根细巧古铜灯钩（不发光），真实风化古风 PBR 木材与竹编质感，游戏英雄级独立摆件，纯中灰无背景，无水面、无地面阴影、无文字水印。
- **建议图生 3D 参考图构图描述**：
  - 3/4 侧前俯视（仰角 18°），整船完整居中占画幅 80%，船身悬浮于纯中灰 `#808080` 纯色背景中（**严禁画水面、倒影、波纹或木桩！**），船舱开口清晰可见内部木板而非实心黑块，船头灯钩简洁结实无细如发丝的断件。
- **导出与 Blender HIP 后处理规范**：
  - **Tripo 导出设置**：Standard HD 模型（H3.0/H3.1）+ PBR Texture（2K）+ **三角面 / Smart Low-Poly（无需付费 Quad 重拓扑）**，导出 **GLB**；
  - **Blender HIP 精修**：减面至 **`LOD0: 4,200～5,500` 三角面 / `LOD1: 1,600` 面**；对齐总长 `5.20 m`（沿局部 `Z` 轴船头朝 `+Z`）、宽 `1.55 m`、高 `1.65 m`；**将吃水线置于 `Y = 0`（船底伸至 `Y = -0.35 m`）**，避免水面波纹下船底露缝悬空；
  - **贴图与体积**：贴图缩至 `1024 × 1024`（`Albedo / Normal / MetallicSmoothness`），Unity 侧进 `Remote_Qingxi`（LZ4/Crunched 后约 **`0.45 MB`**）；船头灯笼仍由场景现有 3 盏点光源与自发光灯体挂接，可复用轻微浮摇脚本。

---

### 地标 2：`HeroProp_FerryArchway`（清溪渡口青石木构牌坊）——【第 1 批试水·专测镂空门洞】

- **场景角色**：玩家出生点 `(0, 1.85, -46)` 正前方 2 米处的主视觉框景，所有玩家必从主门洞正中穿行，**门洞通透度是成败死线**。
- **Tripo3D 英文提示词（Prompt）**：
  > `Song-Ming dynasty Chinese Jiangnan bluestone and dark timber ceremonial archway paifang, four sturdy stone pillars with carved drum stone bases (baogushi), three completely open empty walk-through bays (wide tall central archway and two narrower side archways, strictly hollow open air between pillars with zero doors, zero walls, zero filling), multi-tiered upturned dark grey clay-tile flying eaves with carved wooden brackets (dougong), blank uncarved stone plaque tablet in the upper center beam without any characters or calligraphy, weathered bluestone with subtle moss at pillar bases, dark walnut timber, realistic historical PBR material, symmetrical front-facing architecture, isolated on solid neutral gray background, no ground plane, no cast shadow, no text.`
- **中文对照提示词**：
  > 宋明江南青石与深栗木混合古风渡口牌坊，四根挺拔立柱配精雕青石抱鼓石柱础，三间门洞（宽敞高大的中央主门洞与两侧窄偏门）**必须完全镂空通透、柱间彻底透空、绝无任何门板/栏板/实心封堵**，顶部为错落飞檐黛瓦重檐与古朴木质斗拱，正中横梁嵌一块**无字素面石匾**（严禁生成乱码文字），柱脚带克制青苔与风化包浆，严格左右对称，80% 真实古风 PBR 质感，纯中灰背景，无地面底座、无投影、无文字水印。
- **建议图生 3D 参考图构图描述**：
  - **强烈推荐双视图（正视图 + 背面图）**：绝对正平视视角，纯中灰 `#808080` 背景完整穿透三个门洞（背景灰面积占比清晰，防止 AI 把门洞误判成黑墙），横匾留纯素青石/黑漆板不写字（匾额题字「清溪渡」后期在 Unity 里用高精度 Decal 或清晰矢量贴片贴上，零乱码），四根柱脚齐平落在同一水平线上。
- **导出与 Blender HIP 后处理规范**：
  - **Tripo 导出设置**：建议开 **Smart Mesh + PBR（2K）**；若门洞边沿出现粘连蛛网，可在 Tripo 开启 **Quad Retopo（+5 积分）** 方便 Blender 按面环一键删干净；导出 **GLB/FBX**；
  - **Blender HIP 精修**：
    1. 核查并清理三个门洞内部任意残留杂面，实测保证 **中门净宽 `≥ 4.20 m`、净高 `≥ 3.85 m`**；
    2. 减面至 **`LOD0: 8,000～10,000` 三角面 / `LOD1: 3,200` 面**；
    3. 按蓝图精确缩放至 `W 9.20 m × D 2.20 m × H 8.60 m`，**原点归零于四柱柱脚底面几何中心 `(0, 0, 0)`**，正立面朝 `-Z`（面向南侧出生点）；
    4. 仅给四根柱脚与顶部横梁保留简化 `BoxCollider`（挂 `Environment` 层），顶檐同步更新 `RoofSurface`（世界 `Y = 10.45 m`）；
  - **贴图与体积**：PC 用 `2048`（或主纹 `2048` + 法线/光滑度 `1024`），WebGL 统一 `1024` Crunched，进 `Remote_Qingxi` 约 **`0.85 MB`**。

---

### 地标 3：`HeroProp_CliffBell`（悬崖绝壁钟亭青铜古钟）——【第 2 批扩产·稳出极品】

- **场景角色**：位于海拔 `34.60 m` 悬崖钟亭观云台核心（`(-18.0, 34.60, +84.0)`），玩家三段轻功登顶后的绝佳近景打卡文物。
- **Tripo3D 英文提示词（Prompt）**：
  > `Ancient Chinese Song-Ming dynasty cast bronze temple hanging bell (Fanzhong), monumental symmetrical bell body with flared lotus-petal scalloped lower rim, intricate low-relief cloud and geometric bands divided into rectangular panels with raised bronze bosses (meiru), sculpted twin-dragon suspension loop (Pulao handle) on top, aged dark patina bronze with subtle verdigris green oxidation in crevices and burnished warm bronze highlights on edges, completely hollow underside interior, zero text or readable calligraphy, realistic museum-grade historical PBR metal texture, isolated on solid neutral gray background, no stand, no wooden frame, no ground shadow.`
- **中文对照提示词**：
  > 宋明古刹大型铸造青铜梵钟，厚重庄严左右对称钟身，底部荷花瓣波浪形钟口且内部中空，钟身表面浮雕规整几何云雷纹框格与乳钉纹饰，顶部铸造精雕双首蒲牢龙形吊钮，历经沧桑的暗沉青铜包浆，纹饰凹缝带克制铜绿锈迹、棱边带温润摩擦铜光，**无乱码铭文文字**，博物馆级真实古风 PBR 金属质感，纯中灰无背景，不带木架底座、无地面阴影。
- **建议图生 3D 参考图构图描述**：
  - 正平视微仰 10°，青铜古钟垂直悬空居中，左右完全轴对称，顶部蒲牢龙钮粗壮完整无悬空细丝，钟身不画任何汉字（避免 AI 歪扭鬼画符），不画钟亭和撞木（撞木如需可在 Unity 中用 1 根轻量木圆柱实现动态摆动撞钟交互）。
- **导出与 Blender HIP 后处理规范**：
  - **Tripo 导出设置**：Standard HD 模型 + PBR Texture（2K）+ 三角面导出 **GLB**（圆对称器物在 Tripo 中成功率极高，无需 Quad）；
  - **Blender HIP 精修**：减面至 **`LOD0: 3,500～4,500` 三角面 / `LOD1: 1,200` 面**；缩放至外径 `1.25 m`、总高 `1.85 m`；**将原点对齐在顶部蒲牢吊环内孔中心 `(0, 0, 0)`**，挂入亭梁下可直接绕 X 轴做受击微摆动画；
  - **贴图与体积**：`1024 × 1024` PBR（突出 Metallic/Roughness 铜绿与磨亮金属反差），进 `Remote_Qingxi` 约 **`0.40 MB`**。

---

### 地标 4：`HeroProp_TempleGate`（悬崖青云古刹山门牌坊）——【第 2 批扩产·古朴沧桑版】

- **场景角色**：位于海拔 `30.50 m` 悬崖之巅古刹入口（`(+4.0, 30.50, +72.0)`），玩家完成路线①三段飞崖落地后的第一座宏伟山门，风格要比山下渡口牌坊**更古朴、沉重、带千年风霜与禅意**。
- **Tripo3D 英文提示词（Prompt）**：
  > `Ancient weathered Chinese mountain Buddhist temple entrance gate archway (Shanmen), heavy dark aged chestnut timber pillars anchored on thick mossy bluestone pedestals, three wide completely open walk-through openings with zero closed doors, zero walls, and zero solid backing (clean hollow air passing straight through all three bays), dramatic upturned double-eave dark weathered charcoal clay-tile roof with ornate Song-style bracket sets (dougong) and subtle moss patches on roof ridges, blank aged dark lacquer horizontal plaque tablet with no writing or characters, solemn austere historical martial-arts atmosphere, 80% realistic weathered PBR stone, timber, and roof tiles, symmetrical front architecture, isolated on solid neutral gray background, no ground plane, no shadow.`
- **中文对照提示词**：
  > 千年苍古深山古刹山门牌坊，粗壮风化深栗老木立柱配厚重青苔青石须弥座柱础，三间宽阔门洞**彻底镂空贯通、绝无紧闭门板/墙体/实心封堵**，上方为飞翘沉稳的宋式重檐黛瓦大顶与精巧斗拱，瓦脊点缀克制苍苔，正中悬一块**无字暗漆古匾**，肃穆沧桑的高武古刹气质，80% 真实历史风化 PBR 砖木石瓦质感，左右对称，纯中灰背景，无地面、无阴影、无文字水印。
- **建议图生 3D 参考图构图描述**：
  - 双视图（正平视 + 背面平视），与渡口牌坊形成明显剪影区隔（渡口牌坊偏江南青石轻秀，古刹山门偏厚重深木重檐禅意），三个门洞透出完整纯净 `#808080` 中灰背景，飞檐角完整不裁边，挂灯钩位预留在中门左右柱侧。
- **导出与 Blender HIP 后处理规范**：
  - **Tripo 导出设置**：Smart Mesh + PBR（2K），按试水②的实测结果决定是否开 Quad Retopo（+5 积分）；导出 **GLB/FBX**；
  - **Blender HIP 精修**：核查并清理三门洞杂面，严守 **中门净宽 `≥ 4.20 m`、净高 `≥ 3.85 m`**；减面至 **`LOD0: 8,500～10,500` 三角面 / `LOD1: 3,400` 面**；缩放至 `W 9.20 m × D 2.40 m × H 8.60 m`，原点归零于四柱柱脚中心 `(0, 0, 0)`，正立面朝 `-Z`；同步更新顶檐 `RoofSurface`（世界 `Y = 39.10 m`）；
  - **贴图与体积**：PC `2048/1024` 混配、WebGL `1024` Crunched，进 `Remote_Qingxi` 约 **`0.85 MB`**。

---

### 地标 5：`HeroProp_TempleMainHall`（崖顶青云古刹大雄宝殿）——【第 3 批压轴·全谷制高地标】

- **场景角色**：清溪渡口全谷最高视觉终点（`(+4.0, 32.20, +88.0)`），坐北朝南俯瞰整个山谷、瀑布与渡口；玩家将围绕它 360° 环绕并在屋脊（`Y_world = 41.10 m`）落脚远眺，**必须 360° 四面封闭完整、零破面、零塑料贴图**！
- **Tripo3D 英文提示词（Prompt）**：
  > `Grand Song-Ming dynasty Chinese cliffside Buddhist temple main hall (Daxiong Baodian), fully enclosed 360-degree four-sided historical architecture on a stepped carved bluestone plinth base with central front stone stairs, four-bay wide facade with weathered dark vermilion lacquered wooden columns, closed double-leaf studded crimson temple doors and intricate wooden lattice windows, solid masonry side gable walls and rear wall, magnificent double-eave Xieshan hip-and-gable roof covered in dark charcoal ribbed clay tiles with sculpted ridge beasts (chiwen) and soaring upturned eaves, subtle weathering, dust, and crevice moss, no readable text on plaque, 80% realistic historical PBR stone, aged timber, lacquer, and tile materials, isolated on solid neutral gray background, no ground plane, no cast shadow.`
- **中文对照提示词**：
  > 宋明崖顶古刹大雄宝殿，360° 四面完整封闭建筑（正面、两侧青砖山墙与背面墙体均严密闭合无空洞），底部为带雕花压顶的青石高台基与正中踏步石阶，面阔四开间配风化暗朱漆木柱、紧闭铜钉朱门与木格雕花窗棂，顶部为气势恢宏的宋式重檐歇山黛瓦飞檐大顶与正脊螭吻兽首，细节带克制历史包浆与石缝苔痕，正中横匾无乱码字，80% 真实古风 PBR 质感，纯中灰背景，无地面、无阴影、无文字水印。
- **建议图生 3D 参考图构图描述**：
  - **必须使用 4 视图或至少正/侧/背 3 视图（Multi-View Image-to-3D）**：正面图强调四开间重檐歇山对称气势与中央青石台阶，背面与侧面图明确给出完整青砖背墙与重檐封闭结构，彻底杜绝 AI 背面坍塌穿洞；严格去除草地/树木/香炉/地面投影，确保底部青石台基为水平齐整长方底面。
- **导出与 Blender HIP 后处理规范**：
  - **Tripo 导出设置**：因体量最大、细节最密，**强烈建议用 Tripo 高精度版本（Smart Mesh / H3.1+）+ PBR（2K）+ Quad Retopo（+5 积分，便于 Blender 压平底面台基与修齐屋脊）**，导出 **GLB/FBX**；
  - **Blender HIP 精修**：
    1. 检查 360° 四面封闭与飞檐底面法线朝向（`Recalculate Outside` 零翻面）；
    2. 减面至 **`LOD0: 14,000～16,000` 三角面 / `LOD1: 5,500` 面 / `LOD2: 1,800` 面**（供渡口 130 m 远眺低耗渲染）；
    3. 精确对齐 `qianzhuang_bank` 蓝图占地与屋脊高程：`W 12.80 m × D 7.80 m × H 8.90 m`，**原点设在青石台基底面几何中心 `(0, 0, 0)`**，正门朝 `-Z`（坐北朝南）；
    4. 碰撞与轻功落脚：墙体/台基配简化 `BoxCollider`（`Environment` 层），重檐屋面烘焙入 `RoofSurface`（屋脊 `Y_world = 41.10 m`）；
  - **贴图与体积**：PC 用 `2048 × 2048` PBR，WebGL 自动走 `CityBundles.cs` 降压至 `1024` Crunched，进 `Remote_Qingxi` 约 **`1.10 MB`**。

---

## 3. 5 件英雄地标包体、面数与 `Remote_Qingxi` 总预算汇总表

| 锚点名称 | `LOD0` 面数上限 | `LOD1` 面数 | PC 贴图规格 | WebGL 贴图规格 | 进 `Remote_Qingxi` 预计体积（压缩后） | 进 WebGL 20 MB 首包？ |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `HeroProp_WupengBoat` | `≤ 5,500` | `1,600` | `1024` PBR | `1024` Crunched | `~0.45 MB` | **否（0 字节）** |
| `HeroProp_FerryArchway` | `≤ 10,000` | `3,200` | `2048/1024` | `1024` Crunched | `~0.85 MB` | **否（0 字节）** |
| `HeroProp_CliffBell` | `≤ 4,500` | `1,200` | `1024` PBR | `1024` Crunched | `~0.40 MB` | **否（0 字节）** |
| `HeroProp_TempleGate` | `≤ 10,500` | `3,400` | `2048/1024` | `1024` Crunched | `~0.85 MB` | **否（0 字节）** |
| `HeroProp_TempleMainHall` | `≤ 16,000` | `5,500` | `2048` PBR | `1024` Crunched | `~1.10 MB` | **否（0 字节）** |
| **5 件合计** | **`≤ 46,500` 面** | **`14,900` 面** | — | — | **`~3.65 MB`**（叠加原清溪基础包 `~2.2 MB`，总 `Remote_Qingxi ≈ 5.8 MB`） | **WebGL 首包严格 0 增加！** |

> **Shader 复用规范**：5 件地标导入 Unity 后均绑定支持 URP SRP Batcher 与 `WorldClimate` 全局天气（`_WeatherWetness` 雨湿 / `_WeatherSnowAmount` 屋檐覆雪）的通用古建 PBR Shader（`Architecture.shader` 或自定义 `HeroPropPBR.shader`），确保晴/细雨/飘雪/昼夜四态 100% 融入清溪场景，绝不出现“大雪天唯独 Tripo 英雄地标一尘不染”的割裂感！

---

## 4. Tripo3D 积分消耗预估模板与分批验收顺序（绝不一次性乱花积分！）

### 4.1 Tripo Studio 官方各工序积分参考单价（以页面实时扣分为准）

| 操作工序 | 参考单次扣分 | 本项目省分使用策略 |
| --- | :---: | --- |
| 基础高清模型生成（H3.0 / H3.1 标准版） | `~15` 积分 | 乌篷船、青铜古钟优先用标准版，性价比最高 |
| 进阶高精度/智能拓扑生成（Smart Mesh P1.0 / P2.0） | `35 ～ 100` 积分 | 仅在标准版门洞粘连或大殿细节不足时启用 |
| PBR 贴图生成（含 Roughness / Metallic / Normal） | `10 ～ 15` 积分（HD `+10`） | **硬纪律：360° 检查几何满意后再点贴图，废稿直接丢弃不贴图！** |
| 四边面重拓扑（Quad Retopo） | `+5 ～ 30` 积分 | **仅大殿和需修门洞的牌坊按需开启**；乌篷船与古钟直接导出三角面交给 6800 Blender 4.5 免费减面！ |
| Smart UV 展开 | `~20` 积分 | 默认模型自带 UV 可用则**不开**；仅在纹理拉伸严重时补开 |

> **商用与导出权限提醒**：Tripo Free 账号（200 积分/月）**默认非商用且模型公开，导出格式受限**；若当前 6800 登录账号为 Free 试水号，先仅做 1～2 件验证效果与扣分；正式商用发布资产需确保在付费商业订阅（如 Pro 3,000 积分/月，开启 Private 模式）下生成并登记 `licenses/` 凭证！

### 4.2 三阶段分批执行与熔断验收顺序（按此表逐步报批扣分）

| 阶段 | 生产目标 | 单件预估积分（含 1 次小重试缓冲） | 本批总预算上限 | 过关验收门禁（不通过立即停手止损！） |
| :---: | --- | :---: | :---: | --- |
| **第 1 批（试水验货）** | ① `HeroProp_WupengBoat`（乌篷船）<br>② `HeroProp_FerryArchway`（渡口牌坊） | 船：`25～50` 分<br>牌坊：`45～120` 分 | **`≤ 170` 积分** | 1. 实测页面真实扣分与账号导出权限（GLB + 完整 PBR 通道）；<br>2. **验证渡口牌坊三门洞完全通透无实心封堵**；<br>3. 6800 导入清溪场景替换占位并出 1080p 对比图验收 |
| **第 2 批（稳健扩产）** | ③ `HeroProp_CliffBell`（绝壁古钟）<br>④ `HeroProp_TempleGate`（古刹山门） | 古钟：`25～45` 分<br>山门：`45～110` 分 | **`≤ 155` 积分** | 复用第 1 批验证通过的最佳模型版本与参数；验古钟龙钮不断裂、山门三洞全透、挂亭/落地缩放严丝合缝 |
| **第 3 批（压轴收官）** | ⑤ `HeroProp_TempleMainHall`（大雄宝殿） | 大殿：`65～160` 分（多视图精出） | **`≤ 160` 积分** | 360° 四面封闭零破洞、重檐歇山飞檐对称、轻功落屋脊碰撞精确、6 格清溪 1080p 旗舰图板 + WebGL `Remote_Qingxi` 复验通过 |
| **全部 5 件合计** | **5 件清溪渡口英雄地标** | — | **`~205 ～ 485` 积分** | **先花 ≤ 170 分看实机真效，满意再批后续 315 分，绝不盲目梭哈！** |

---

## 5. 执行前 3 项熔断核验清单（开工前必查）

- [ ] **第 1 批试水范围**：由 4060 `imagegen` 先出 `HeroProp_WupengBoat`（乌篷船）与 `HeroProp_FerryArchway`（渡口牌坊）纯灰底定妆图，再在 6800 Tripo3D Studio 跑第 1 批试水（严格控制预算上限 `≤ 170` 积分）；
- [ ] **Tripo 账号商用档位核验**：核对 6800 已登录的 `studio.tripo3d.com` 为 **Free 试水号** 还是 **Pro/付费商用号**，决定当前批次是仅作技术试水还是直接登记 `licenses/` 归档为正式商用资产；
- [ ] **分批替换顺序**：严格按 **「乌篷船 + 渡口牌坊（出生点第一眼冲击最大）→ 古钟 + 山门 → 大雄宝殿」** 分批替换清溪渡口占位锚点并执行 1080p 与 `Remote_Qingxi` 复验。
