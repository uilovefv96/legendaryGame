# 人物 2.0 颜值升级双阶段落地方案（Unity 6 URP 17 实战手册）

> **文档状态**：✅ Gate 2 主人已正式审签锁定（2026-12-29 · 人物 2.0 双阶段技术与管线配套参考）
> **关联真源**：[人物 2.0 原型规划与动作标准](../01-产品与设计/gate2-world-and-char20/character-2.0-prototype-plan.md)（面数预算、四层装配契约与挂点父骨以该文档 Gate 2 锁定值为准：游戏档旗舰 `LOD0 ≤ 35k`）· [人物 2.0 概念定妆板](../01-产品与设计/gate2-world-and-char20/char20-prototype-board.jpg) · [Unity 6 客户端全链路生产总图与工具清单](./Unity6客户端全链路生产总图与工具清单.md)
> **对标标杆**：《天涯明月刀》（清冷东方骨相 + 通透暖肤光影）×《燕云十六声》（真实丝绸织物与冷兵器质感）×《逆水寒》（湿润灵动眼神 + 飘逸发丝）
> **硬性红线**：`Unity 6000.0.30f1 LTS` + `URP 17.0.3`；**PC 旗舰档（`PCFlagship`）零妥协，日常迭代仅构建并验证 Win64 单端**（不跑日常 WebGL 构建与 FPS/显存/批次数/`0 B GC` 基准压测）；**WebGL 均衡档（`WebBalanced`）首包 `≤ 20,000,000` 字节**（历史基线 `18.323 MB`）仅作**后期发布 / 发 Web Demo 参考指标**；**4060 计费 Wi-Fi 零大包下载（所有造人软件一律装在 6800）**。

---

## 0. 执行摘要：为什么先跑「阶段 A」，再上「阶段 B」？

| 阶段 | 核心动作 | 工期与成本 | 颜值提升幅度 | 适用范围 |
| :---: | --- | :---: | :---: | --- |
| **阶段 A（立刻执行）** | **零换模**升级 `Silk.shader` → `WuxiaCharacter.shader`（4 件套材质美颜 + 1 张轻量 RGBA 分区遮罩图） | **1 天 · 0 元 · 0 流量** | 现有 5 套主角近景从“灰暗无高光蜡像”跃升至**通透皮肤 + 灵动眼神 + 发丝天使环 + 丝绸暗纹**（立竿见影 +60%） | 立即改善全员现有主角 & 16 名清溪活城 NPC |
| **阶段 B（主力升级）** | 在 **6800** 落地 **CC4 Pipeline + `soupday/CCiC-Unity-Tools` v2.2.x**（先用 30 天免费试用跑通原型，再决定转正）+ Blender 4.5 汉服/55 骨总装 | **3～5 天 · 试用 0 元（转正按需）** | 独立双层湿润眼球 + Alpha 透明发片 + 精雕东亚骨相 + 分层可换装汉服，**彻底对标一线端游近景特写** | 打造新一代男女旗舰主角 2.0（完全复用现有 55 骨 11 段武侠动捕） |

---

## 1. 现状源码诊断：当前角色近景发灰、像“一体蜡像”的 4 个精确代码根因

经只读核查 `game-unity-client/Assets/WuxiaGame/Resources/Silk.shader`（127 行）、`Looks.json`、`PCFlagship.asset`、`FlagshipRenderer.asset`、`WebBalanced.asset`、`ClientBuild.cs` 与 `CharacterTintAndVariant.cs`，发现当前角色近景质感吃亏**不仅是因为混元 3D 单网格几何，更因为现行 `Silk.shader` 存在 4 处直接拉低颜值的渲染短板**：

1. **默认主方案（`TiandaoInk`，`_InkStyle == 0`）根本没跑 PBR 与法线/高光！**
   - 核实 `Silk.shader` 第 111–115 行：在默认 `_InkStyle == 0` 分支下，Shader **完全跳过了 `_BumpMap`、`_MetallicGlossMap`、`UniversalFragmentPBR`、高光计算与主光阴影衰减 `key.shadowAttenuation`**，仅执行：
     ```hlsl
     col = base * (half3(.38, .55, .63) + key.color * d * .36 + skin * half3(.28, .12, .08));
     col += half3(.23, .57, .72) * pow(edge, 3) * (.35 + d);
     ```
   - 这导致角色整张脸被冷青蓝环境系数 `(.38, .55, .63)` 与青色边缘光 `(.23, .57, .72)` 罩灰，且完全没有皮肤油光、眼睛反光、发丝高光和丝绸织物凹凸！
2. **即便切到方案 B（`RealisticJianghu`，`_InkStyle == 1`），皮肤也只有死板加亮，毫无次表面散射（SSS）**：
   - 第 109 行仅做 `UniversalFragmentPBR(p, s).rgb + base * (skin * .18 + .12)`，明暗交界线仍是硬朗灰黑 Lambert 阴影，导致面颊、鼻梁、颈部呈现“塑料/蜡像发灰感”。
3. **单材质一锅炖，缺乏眼部/发丝/丝绸独立 BRDF 响应**：
   - 现行 `ClientBuild.PrepareCombat()` 给每套角色 FBX 的单一 `SkinnedMeshRenderer` 仅挂 1 个材质球（`Silk.shader`），贴图仅 3 张（`_Albedo`、`_MetallicSmoothness`、`_Normal`），头发、眼球、皮肤、布料全用同一套粗糙度与漫反射逻辑，**眼球没有角膜高光（“死鱼眼”主因），黑发没有天使环（“黑炭块”主因）**。
4. **后处理饱和度过度压灰**：
   - `Looks.json` 中 `TiandaoInk` 当前 `saturation = -22, contrast = -8`，叠加上述冷青底色，让角色肤色在 1.8 m 自由 3D 近景下显得失血发青（注：清溪首图已建议回调至 `saturation = -8, contrast = +6`）。

---

## 2. 阶段 A：零换模、立竿见影的 Unity 6 URP 角色材质 4 件套无痛美颜方案

> **核心设计思路**：不换现有 5 套混元 55 骨 FBX、不改 `CharacterTintAndVariant.cs` 的 `_Robe/_Edge/_Motif` 三区动态染色接口、不破 SRP Batcher、不拆多材质增加 DrawCall——仅将 `Silk.shader` 升级为 **URP 17 单 Pass 多材质分区着色器（`Linchuan/Silk` v2）**，并配 1 张可选轻量 **`512 × 512` RGBA 分区遮罩贴图（`_RegionMask`）**（在 6800 Blender Texture Paint 下给现有 5 套角色各涂 3 分钟即可完成；未涂时自动回退程序化启发式兼容，零破坏！）。

### 2.1 一张 `512 × 512` 分区遮罩图 `_RegionMask` 通道定义（单角色 WebGL 增量仅 `~28 KB`）

| 通道 | 含义 | 值域说明 | 6800 Blender 极速制作方法 |
| :---: | --- | --- | --- |
| **R** | **皮肤 + SSS 厚度** | `0` = 非皮肤；`0.5` = 额头/鼻梁薄散射；`1.0` = 脸颊/耳廓/唇周强暖散射 | UV 选中面部/颈部/手部填 `0.85`，耳廓与脸颊柔刷 `1.0`（2 分钟/人） |
| **G** | **发丝各向异性掩码** | `0` = 非头发；`1.0` = 头发区域（叠加程序化 U/V 流向噪声） | UV 选中发髻/长发填 `1.0`（1 分钟/人） |
| **B** | **眼球角膜/眼神光掩码** | `0` = 非眼球；`0.6` = 眼白湿润区；`1.0` = 瞳孔/虹膜强角膜反光区 | UV 放大左右眼虹膜点亮白色 `1.0`（30 秒/人，**提神效果最炸裂！**） |
| **A** | **丝绸/暗纹锦缎掩码** | `0` = 哑光棉麻/皮靴；`0.6` = 普通绸缎；`1.0` = 高光暗纹锦缎/金线刺绣 | 反选其余衣袍区填 `0.75`，袖口/云纹滚边刷 `1.0` |

> **向后兼容防呆**：`_RegionMask` 默认贴图为 `"black"`。Shader 内以 `half hasMask = step(0.01h, dot(region, 1.0h));` 自动检测——当未指定贴图时，R 通道回退到已有肤色色域检测，A 通道回退到布料检测，保证旧资产与预览模型 100% 不发黑不报错。

### 2.2 四件套核心渲染算法与 URP 17 HLSL 落地规范

全部变量严格放入 **`CBUFFER_START(UnityPerMaterial)`**（保证 URP 17 SRP Batcher 100% 命中，且完全保留 `_Robe/_Edge/_Motif/_HitFlash` 供 `CharacterTintAndVariant.cs` 和 `Battle.cs` 零改动调用）：

#### 件套 ①：次表面散射皮肤（Pre-Integrated 近似 / Dual-Lobe Skin SSS + 暖色透光边缘）
- **去蜡像灰暗核心机制**：
  1. **Wrap Diffuse + 血色暖偏移（零额外 LUT 贴图开销，公式解析逼近 Pre-Integrated Skin LUT）**：
     ```hlsl
     // NdotL 原生暗部发黑发灰；皮肤走 Wrap + 三通道差异化衰减（红通道穿透更深！）
     half ndl = dot(n, key.direction);
     half wrap = saturate((ndl + _SkinWrap) / (1.0h + _SkinWrap));
     // 仅在明暗交界带 (ndl ≈ -0.25 ~ +0.35) 注入红橙色真皮散射峰，绝不把整张脸染红
     half scatterBand = smoothstep(-0.35h, 0.15h, ndl) * (1.0h - smoothstep(0.15h, 0.65h, ndl));
     half3 sssColor = _SkinScatterColor.rgb * scatterBand * skinMask * _SkinSSSStrength;
     half3 skinDiffuse = base * (key.color * (wrap * shadow + sssColor) + shGI * 1.12h);
     ```
  2. **双叶高光（Dual-Lobe Specular，模拟油脂层 + 微毛孔散射）**：
     - 宽叶（皮脂柔光，`roughness = 0.42`，权重 `0.75`）+ 窄叶（鼻梁/颧骨/唇峰清透高光，`roughness = 0.18`，权重 `0.25`），彻底消除“单高光像塑料人偶”的假面感。
  3. **暖色透光逆光边缘（Back-Lit Warm Rim）**：
     - 用 `pow(1 - NdotV, 3.2) * saturate(dot(-key.direction, v) * 0.5 + 0.5) * _SkinRimColor.rgb` 替代旧版冷青色边缘光，在晨昏侧逆光下耳廓、下颌线与指尖透出东方玉肌般的温润暖金光边。
  4. **面部 SSAO 洁面保护**：
     - 沿用 TD-02 经验，皮肤区 SSAO 下限锁 **`max(0.78h, ao)`**（浅色衣袍锁 `max(0.65h, ao)`），防止鼻翼、法令纹和眼窝被屏幕空间 AO 压出脏黑印。

#### 件套 ②：清透眼神高光 / 伪角膜反光技巧（单网格零换模“点睛术”）
- 哪怕现有混元模型眼球与眼睑粘在同一张网格上，只要 `_RegionMask.b > 0.5`（眼部遮罩），就能在片元着色器里“凭空造出一层湿润角膜”：
  1. **伪角膜穹顶法线偏移（Cornea Dome Perturb）**：将眼部法线向视线与主光方向微偏，模拟凸起透明角膜的折射立体感，同时在虹膜区屏蔽 `_BumpMap` 的粗糙法线防止眼球表面起颗粒；
  2. **双层锐利眼神光（Dual Catchlight）**：
     - **主光锐利高光点**：`pow(saturate(dot(eyeN, halfVec)), 280.0h) * _EyeCatchlightIntensity`（无论主光在什么角度，强制保底一个清脆的微偏上主高光点，避免背光时眼神死灰）；
     - **天光/环境反光月牙**：在眼部上半球叠加 `smoothstep(0.25h, 0.85h, reflectDir.y) * _EyeSkyReflect`（呈现《逆水寒》般的“水汪汪”玻璃体通透感）；
  3. **虹膜微提亮 + 巩膜去灰**：对 `eyeMask > 0.8` 区域略微提升明度与对比（`+0.12`），消除低模烘焙阴影压暗瞳孔的问题。

#### 件套 ③：发丝各向异性高光（Kajiya-Kay 双层天使环）
- **为什么发丝像黑炭**：传统 GGX 各向同性高光在黑发上只会出现一团模糊白点；东方古风高马尾/披发需要横贯发束的**双层丝绸状“天使环”**：
  ```hlsl
  // 将世界空间切线/副切线沿发丝走向微扰（免额外贴图：用 UV 高频正弦+局部细节法线扰动）
  half strandNoise = sin(i.uv.x * 180.0h + detail.x * 6.0h) * 0.5h + 0.5h;
  half3 T1 = normalize(bitangent + n * (_HairShift1 + (strandNoise - 0.5h) * _HairJitter));
  half3 T2 = normalize(bitangent + n * (_HairShift2 + (strandNoise - 0.5h) * _HairJitter * 1.4h));
  half3 H = normalize(key.direction + v);
  half spec1 = pow(sqrt(max(0.0h, 1.0h - dot(T1, H) * dot(T1, H))), _HairExp1); // 主环：偏冷清透
  half spec2 = pow(sqrt(max(0.0h, 1.0h - dot(T2, H) * dot(T2, H))), _HairExp2); // 次环：暖色偏移
  half3 hairSpec = (spec1 * _HairSpecColor1.rgb + spec2 * _HairSpecColor2.rgb * base) * key.color * (0.35h + 0.65h * shadow);
  ```
- 同时对黑发区叠加微弱冷青天光底补（`+ half3(0.03, 0.04, 0.055)`），防止阴影面死黑一片、保留发髻层次。

#### 件套 ④：古风丝绸 / 暗纹锦缎（Detail Normal + Cloth Sheen 柔光 + ClearCoat 绣纹提亮）
- **保留 80% 真实古风 PBR 肌理 + 100% 兼容现有 NPC 三区染色**：
  1. **高频织物 Detail Normal**：新增一张全员共享的 `256 × 256` 无缝平铺丝绸经纬法线图 `_WeaveDetailMap`（仅 **~42 KB**，进 `Resources` 全员共用！），以 `i.uv * _WeaveTiling`（默认 `10.0`）通过 `BlendNormalRNM` 叠加到 `_BumpMap`，1.8 m 拉近看袖口与衣襟可见细腻真丝平纹质感；
  2. **Charlie / Inverted-Gaussian 丝绸绒光（Cloth Sheen）**：在视角掠射角（`1 - NdotV`）叠加受布料本色染色的柔光 `pow(edge, 2.6h) * lerp(base, 1.0h, 0.45h) * _SilkSheenStrength`，呈现《天刀》月白绸缎的“流光盈袖”质感；
  3. **暗纹锦缎与金绣微 ClearCoat**：当 `_RegionMask.a > 0.8` 或 `_MetallicGlossMap.r > 0.2` 时，叠加一层低权重清漆高光（`smoothness = 0.86`, `weight = _SilkCoatStrength`），让云纹暗绣在转身挥剑时微微闪动，绝不出现廉价塑料油光；
  4. **统一 80% PBR + 20% 水墨的 `TiandaoInk` 渲染通道**：彻底废除旧版 `_InkStyle == 0` 跳过法线/高光的简陋分支，让默认 `TiandaoInk` 直接走升级后的 **4 件套真实 PBR + 温和暖肤 + 克制边缘光**！

### 2.3 阶段 A 精确参数表与 PCFlagship / WebBalanced 分档策略

| 材质分区 | HLSL 参数名（全入 `UnityPerMaterial`） | 推荐默认值（新国风 80/20） | `PCFlagship`（旗舰档） | `WebBalanced`（WebGL 档） |
| --- | --- | :---: | :---: | :---: |
| **通用贴图** | `_RegionMask` / `_WeaveDetailMap` | RGBA 512 / Normal 256 | 全开（512 无损 + 256 织纹） | `_RegionMask` 压 256 DXT5Crunched（~16 KB）；关闭 `_WeaveDetailMap` 采样省 1 次纹理读取 |
| **皮肤 SSS** | `_SkinWrap` / `_SkinSSSStrength` | `0.42` / `0.38` | 全开 Dual-Lobe + Wrap SSS | 保留 Wrap SSS（成本仅 4 条 ALU），合并为单叶高光 |
| **皮肤色温** | `_SkinScatterColor` / `_SkinRimColor` | `#D96846` / `#FFE2C4` | 完整暖色透光边缘 + `ao >= 0.78` | 保留暖色边缘（无 SSAO，零开销） |
| **眼神光** | `_EyeCatchlightIntensity` / `_EyeSkyReflect` | `1.35` / `0.28` | 双层角膜高光 + 天光反射月牙 | **100% 保留！**（成本 < 8 条 ALU，提颜性价比最高） |
| **发丝高光** | `_HairShift1 / _HairShift2` | `-0.12` / `+0.18` | 双层 Kajiya-Kay + UV 丝缕扰动 | 降级为单层 Kajiya-Kay 主环（省 ~10 条 ALU，仍保天使环） |
| **发丝锐度** | `_HairExp1 / _HairExp2` / `_HairJitter` | `84.0` / `32.0` / `0.22` | 主环 `#C6D4E0` + 次环 `#7A5A4A` | 单环 `#BCCBD8` |
| **丝绸织纹** | `_WeaveTiling` / `_WeaveStrength` | `10.0` / `0.35` | 启用 `_WeaveDetailMap` RNM 混法线 | `#pragma shader_feature_local _DETAIL_WEAVE` 静态裁剪关闭 |
| **丝绸柔光** | `_SilkSheenStrength` / `_SilkCoatStrength` | `0.32` / `0.24` | 完整 Sheen + 锦缎微 ClearCoat + `ao >= 0.65` | 保留 Sheen（成本极低），关闭 ClearCoat 分支 |

### 2.4 帧率、显存与 WebGL 20 MB 首包预算评估（阶段 A · 后期参考指标，日常不强制压测）

- **Shader 变体与 SRP Batcher**：仅新增 1 个本地关键字 `#pragma shader_feature_local _CHARACTER_FLAGSHIP`（PC 材质勾选、WebGL 材质关闭或打包时按平台剥离），变体数零膨胀；全部属性在 `CBUFFER_START(UnityPerMaterial)` 内，**SRP Batcher 100% 兼容**，同屏 16 名清溪活城 NPC 仍走 `MaterialPropertyBlock` 合批（具体合批情况以实际 Frame Debugger 实测为准）。
- **性能实测预估（基于当前 RX 6800 1080p 222 FPS / 431 MiB 显存基线）**：
  - 单 Pass 全片元新增约 `45～60` 条 `half` ALU 指令 + 2 次小贴图采样（`_RegionMask` + `_WeaveDetailMap`），按角色占屏幕 5%～18% 像素面积计：
  - **PC 旗舰档（RX 6800 1080p）**：单帧耗时增加 **`< 0.18 ms`**（FPS 波动 `< 3%`，仍稳居 `120～210+ FPS`）；显存增量：5 套主角 `_RegionMask`（512 RGBA）+ 1 张共享 `_WeaveDetailMap`（256）合计 **`< 6.5 MiB` VRAM**。
  - **WebGL 均衡档（首包守门）**：
    - `Bootstrap_Hero_Default` 仅含默认月白男侠 1 套角色：1 张 256 Crunched `_RegionMask`（`~16 KB`）+ `Silk.shader` 增量（`~4 KB`）= **首包总增量 `≤ 25 KB`**（现行 `18.323 MB` → `~18.35 MB`，距 20 MB 红线仍有 **`> 1.6 MB`** 充裕余量！）；
    - 其余 4 套主角的 `_RegionMask` 随角色进入 `Remote_Heroes`，**首包 0 增加**。

---

## 3. 阶段 B：对标一线端游的分层高颜值新主角管线（CC4 vs Daz Studio 实战选型与落地清单）

阶段 A 能把现有单网格主角“美颜到上限”，但**单网格雕塑的物理天花板**决定了它永远无法实现：① 独立的双层湿润透明角膜 + 独立眼睫毛；② 根根分明的 Alpha 透明发片（Hair Cards）飘动；③ 内外多层可换装汉服（裙摆/外衫/腰带独立物理）；④ 真正精雕细琢的东亚高颜值五官与 52 个 ARKit 级微表情。

下面对两大专业造人方案做**无水分、面向 Unity 6000.0.30f1 LTS + URP 17 商用游戏**的硬核横评。

### 3.1 Reallusion CC4 vs Daz Studio 核心实战对比表

| 评估维度 | **Reallusion Character Creator 4（CC4）+ Headshot 2 + `CCiC-Unity-Tools`** | **Daz Studio（Genesis 8.1 / 9）+ `Diffeomorphic` / `DazToUnity`** |
| --- | --- | --- |
| **工程定位** | **天生为实时游戏引擎（Unity / UE）而生**：CC3+ 标准低/中模游戏拓扑（裸模仅 ~25k～35k 面，自带 LOD 与减面合并材质工具 `InstaLOD`） | **天生为离线静帧渲染而生**：默认细分面数极高（带发装动辄 150k～400k+ 面）、多张 4K/8K UDIM 贴图，**必须经 Blender 重度减面与烘焙**才能进游戏 |
| **安装体积与双机落点** | 基础程序 + 核心资产包约 **15～30 GB**（官方建议预留 ≥ 30 GB SSD + 缓存区）<br>**必须只装在 6800（不计费宽带），严禁在 4060 下载！** | 软件本体 + Genesis 8.1/9 Starter Essentials 约 **5～7 GB**（买装/发包后易膨胀至 50～100+ GB）<br>**同样必须只装在 6800，严禁在 4060 下载！** |
| **商业许可与费用（最关键坑点！）** | - **30 天全功能免费试用**（实测限制：试用版限约 **30 次 FBX 导出**，且**仅允许导出 `Free Resources` 与自有几何**，商店付费素材与 Headshot 2 试用输出会被拦截或带水印）；<br>- **正式商用**：**CC4 正式版（含 Pipeline 游戏导出）约 `$299` 买断（促销常 `$199～$249`）**，Headshot 2 约 `$199` 选配；**自带基础人体生成角色商用游戏 0 版税！** | - 软件本体**永久免费**（仅限 2D 渲染图/视频免费商用）；<br>- **致命 3D 游戏授权坑**：凡是将 Daz 的 3D 网格/骨骼/贴图打进 Unity 游戏发布，**每一件用到的资产都必须单独购买 Daz Interactive License**（包括 Genesis 基础素体、每一款头发、每一套捏脸 Morph 包、每一套皮肤，单件通常 `$35～$50`），攒齐一套古风男女主角常超 **`$300～$600+`**，反而比 CC4 更贵且合规管理极繁琐！ |
| **Unity 6000.0.30f1 + URP 17 实测兼容性** | **原生顶配兼容**：<br>Victor Soupday 官方免费插件已合并为统一仓库 **`soupday/CCiC-Unity-Tools`（v2.2.x，现已迭代至 v2.2.7+）**，**明确支持 Unity 6 / URP 17**：<br>1. 内置 URP 17 Shader Graph **Skin（SSS + 皱纹系统）**、**双层角膜折射 Eye**、**各向异性 Hair Cards（支持 Forward+ 多灯）**、**Teeth/Tongue**；<br>2. 默认支持 **SRP Batcher**，且提供轻量 **WebGL/Mobile 降级 Shader 选项**！ | **必须绕道 Blender**：<br>1. **Diffeomorphic（`import_daz` v4.5.x–5.x）**已完全兼容 6800 的 **Blender 4.5 LTS**，可无损导入 `.duf` 骨骼、JCM 修正形变与材质；<br>2. 官方 `DazToUnity` 桥接对 Unity 6 RenderGraph 滞后（需找社区魔改 Fork 或切 Compatibility Mode，极易爆 Shader 错），**不建议直连 Unity 6**。 |
| **东亚古风颜值与捏脸上限** | 极高：CC3+ 支持精细东方骨相滑块（搭配 **Headshot 2** 可直接把 4060 `imagegen` 生成的《天刀》级东亚神颜正面图 1 分钟转成可动 3D 拓扑头模 + 贴图） | 极高：亚洲高颜值 Morph 生态极丰富，但几乎全部依赖付费第三方商店包 + Interactive License 叠加付费 |
| **双层眼球 / 透明发片** | **开箱自带**：标准双层眼球（内虹膜 + 外透明角膜 + 眼睑泪线 Occlusion Mesh）+ 完整 Alpha Hair Cards 体系，导入 Unity 6 自动绑好材质 | 自带双层眼球与发片，但发片多为离线 Iray 高密纤维/高面片，需在 Blender 大幅减面并手改 Unity URP AlphaClip/AlphaToMask 材质 |
| **55 骨 Humanoid 动捕兼容** | CC3+ 骨骼与 Unity Humanoid **100% 一步映射**（自动识别全部人形肌腱，导入 Unity 即可直接播放现有 `Shared.controller` 11 段武侠动捕） | Genesis 8.1/9 含大量 Twist/Pectoral 辅助骨，需经 Diffeomorphic 转 Rigify/Game Rig 或在 Blender 重映射后再进 Unity Humanoid，手腕与肩部权重微调工作量更大 |

### 3.2 最终实战选型结论

> **✅ 唯一主推方案：6800 安装 `Character Creator 4`（先跑 30 天免费试用验证全链，满意后转正 Pipeline）+ 免费开源 `soupday/CCiC-Unity-Tools` v2.2.x + 现有 `Blender 4.5 HIP` 古风汉服总装！**
>
> - **为什么不选 Daz Studio 做主力？** 免费只是“2D 渲染免费”，商用 3D 游戏每件资产都要另买 Interactive License 是典型隐性财务与法务雷区，且直连 Unity 6 URP 17 远不如 `CCiC-Unity-Tools` 丝滑。
> - **为什么先用 CC4 30 天免费试用验证？** 零花钱先用内置 `Free Resources` 在 6800 跑通 **「CC4 东亚高颜值素体/双层眼球/发片 → Blender 4.5 加古风汉服 + 6 Socket + 11 弹簧骨 → Unity 6 `CCiC-Unity-Tools` URP 17 → 挂载现有 11 段青锋剑招」** 全流程实拍！确认 1.8 m 特写达到《天刀/逆水寒》水准，再决定买 CC4 正式版（可等官网促销，或搭配 Headshot 2）。

### 3.3 角色 2.0 分层工业化全链路（对接现有 55 骨 11 段武侠动捕）

```mermaid
flowchart LR
  S1["1. CC4（6800）\n东亚高颜值头身 + 双层眼球 + Hair Cards\n导出标准 FBX + JSON（Unity 预设）"]
  S2["2. 古风多层汉服（6800）\n路径①：Blender 4.5 精修现有古装/自建裁剪\n路径②：Marvelous Designer 30天试用打版→减面烘焙"]
  S3["3. Blender 4.5 HIP 总装（6800）\n压面至 Gate 2 锁定上限 ≤ 35k（LOD1 ≤ 18k / LOD2 ≤ 8k）\n对齐 55 骨 Humanoid + 6 标准 Socket + 11 弹簧骨"]
  S4["4. Unity 6 URP 17（6800）\nsoupday/CCiC-Unity-Tools v2.2.x 一键配置\nSkin SSS / 双层 Eye / Aniso Hair + Silk v2 汉服"]
  S5["5. 动作与物理闭环\n零改动挂接 Shared.controller（11 段青锋动捕）\n轻物理用 SpringBoneChain / 旗舰广袖选配 Magica Cloth 2"]
  S1 --> S3
  S2 --> S3
  S3 --> S4 --> S5
```

#### 关键工程对接细节（6800 照抄不踩坑）

1. **分层网格与面数/贴图硬预算（已对齐 Gate 2 锁定上限，严守 PC 零妥协 + WebGL 不爆首包）**：
   - **子网格分层（4 个清晰材质槽，告别一体雕塑，旗舰总计严格 `≤ 35k` 三角面）**：
     1. `SM_Body_Head`（头身皮肤含眼睫，**`≤ 14k` 面**，2K Albedo/Normal/Roughness，PC 用 `CCiC` URP Skin/Eye Shader，WebGL 降 1K）；
     2. `SM_Eyes_Cornea`（左右独立双层眼球 + 睫毛泪线，计入上述头身 14k 预算，1K 虹膜贴图，`CCiC` URP Eye Shader）；
     3. `SM_Hair_Cards`（高马尾/束冠 Alpha 透明发片，**`≤ 6k` 面**，1K Alpha/ID/Flow/Root 贴图，`AlphaToMask On` + Kajiya-Kay 各向异性）；
     4. `SM_Hanfu_Outer`（可拆卸多层汉服长袍/腰带/护腕，**`≤ 12k` 面**，2K PBR + 三区染色 Mask，复用阶段 A 升级后的 `Linchuan/Silk` v2）+ 剑佩挂件 **`≤ 3k` 面**。
   - **总面数**：按 [人物 2.0 原型规划](../01-产品与设计/gate2-world-and-char20/character-2.0-prototype-plan.md) Gate 2 审签锁定标准，旗舰男女 `LOD0 / LOD1 / LOD2` 严格控制在 **`35k / 18k / 8k`**（覆盖早期 `38k～45k` 草案）；剧情核心 NPC `30k / 15k / 6k`；批量路人逐步替换至 `20k / 10k / 4k` + 阶段 A 美颜 Shader，绝不盲目全员上重模拖垮帧率！
   - **WebGL 首包保护（后期发布 / 发 Web Demo 参考指标）**：新主角 2.0 规划放入 **`Remote_Heroes` 远端组**，以备后期发 Web Demo 时独立控制首包 `≤ 20,000,000` 字节（日常 PC 迭代不构建 WebGL）。

2. **多层古风汉服两条获取路径**：
   - **路径 A（0 元最快落地）**：在 6800 Blender 4.5 中直接把 CC4 素体当内衬人台，拆取/精修已有的混元古风汉服轮廓（切掉旧头手脚、重拓扑出干净袖摆与裙褶 + 烘焙法线与 AO ≥ 0.65），再通过 Blender `Data Transfer` 从 CC4 骨架传递平滑权重；
   - **路径 B（一线端游旗舰绸缎褶皱）**：后期按需在 6800 装 **Marvelous Designer**（支持 30 天免费试用）按真实汉服平面纸样（交领右衽/大袖衫/马面裙/蹀躞带）物理解算自然垂坠褶皱，再在 Blender 4.5 减面烘焙法线并绑定。

3. **55 骨 Humanoid + 6 Socket + 11 段武侠动捕无缝衔接清单**：
   - CC4 导出勾选 **`Target Tool Preset = Unity 3D`** + **`Mesh` + `Delete Hidden Mesh`**（自动剔除被汉服遮盖的躯干皮肤，省面又防穿模）；
   - 在 Blender 4.5 中按项目铁律与 Avatar 人形语义追加 6 个空物体挂点并归零脚底 `Y = 0`（背与胸分开映射，严禁照抄同一 Spine02）：
     - `Socket_Weapon_R`（人形父骨 `RightHand`，对齐青锋剑柄轴向）
     - `Socket_Weapon_L`（人形父骨 `LeftHand`）
     - `Socket_Back_Weapon`（人形父骨 `UpperChest`）
     - `Socket_Head_Crown`（人形父骨 `Head`，挂玉冠/发簪/斗笠）
     - `Socket_Waist_Acc`（人形父骨 `Hips`）
     - `Socket_Chest_Vfx`（人形父骨 `Chest`）
   - 为发尾发片、汉服四区裙摆、左右广袖与披帛绑定 11 根次级骨（发 3 + 摆 4 + 袖 2 + 帛 2 = 11，命名沿用 `Hair_Back_*` 与 `Cloth_*`），**`SpringBoneChain.cs` 无需改一行代码即可自动识别并驱动飘动**；
   - 旗舰级长袖/大摆物理（选配升级）：若后期追求《逆水寒》级无穿模真布料物理，在 Unity Asset Store 引入 **Magica Cloth 2**（基于 Unity Jobs + Burst，原生兼容 Unity 6000.0.30f1，支持 Bone Cloth + Mesh Cloth 碰撞胶囊体，按 `PCFlagship` 开启、`WebBalanced` 自动降级回 `SpringBoneChain`）；
   - **Unity 端零改动接动捕**：FBX 导入设 `Rig = Humanoid / Create From This Model`，检查 Avatar 全绿（55 根标准人形映射），直接赋予 `Shared.controller`（11 段 60 Hz 动作：`sword_idle` ～ `hit_react`）并通过 `-rigQA` 26 帧复拍校验；
   - **开放资产防锁死底线**：CC4 `.ccProject` 工程、导出标准 FBX、开放 PNG 贴图全数归档至 `LEGENDARY_ASSETS_ROOT/work/hero-2.0-cc4/<actorId>/` 并同步 `us-assets:`，**绝不提交 `> 2 MB` 二进制进 Git**。

---

## 4. 主人 3 步配合清单（仅在 6800 执行，4060 零流量）

> **流量与分工承诺**：以下 3 步全部在 **6800（不计费宽带）** 操作（远程桌面或本机），**4060 零下载、零流量消耗**。主人只需完成账号与软件授权，后续插件安装、模型减面、汉服装配、55 骨绑定、Unity 6 材质调试、动捕挂载与 1080p 实拍验收 **100% 由 6800 自动化完成**。

| 步骤 | 主人只需做什么（预计总耗时 ≤ 10 分钟） | 6800 全自动接手做什么 |
| :---: | --- | --- |
| **第 1 步：启动阶段 A + 下载安装 CC4** | 在 **6800 浏览器**打开 [Reallusion 官网](https://www.reallusion.com/character-creator/download.html)，下载安装 **Reallusion Hub**（约 150 MB） | 同步并行：在主仓独立分支立即落地**阶段 A `Silk.shader` v2 四件套美颜**，当天先给现有 5 套主角出 1080p 对比图 |
| **第 2 步：登录账号 & 核验 30 天免费试用** | 在 6800 的 Reallusion Hub 中注册/登录账号，核对并开启 **Character Creator 4 → Free Trial（30 天免费试用）**，安装目录选 6800 大容量 SSD（如 `<6800-SSD>/Reallusion/`，预留 30 GB） | 下载安装完成后，6800 自动安装 **`soupday/CCiC-Unity-Tools` v2.2.x** 到独立实验分支，并准备 `Free Resources` 东亚骨相捏脸模板与 Blender 4.5 汉服/55 骨装配脚本 |
| **第 3 步：验收首例实拍并评估转正** | 对照 Gate 2 已锁定的 [人物 2.0 概念定妆板](../01-产品与设计/gate2-world-and-char20/char20-prototype-board.jpg) 检视 6800 导出的 1.8 m 近景实拍图，评估后续是否转正购买 CC4 Pipeline | 6800 自动完成：CC4 导出 FBX → Blender 4.5 穿汉服 + 挂 6 Socket + 11 弹簧骨（`≤ 35k` 面）→ Unity 6 `CCiC` URP 17 材质配置 → 挂载 11 段武侠动捕 → 输出 `-rigQA` 1.8 m 特写评审图板与 WebGL 首包字节报告 |

> **可选备选（仅当想同时免费对比 Daz 素体时）**：若希望 0 成本顺便看一眼 Daz Genesis 9 颜值，可在 6800 下载 Daz Central 登录免费账号对比；但因商用 3D 游戏每件资产都要买 Interactive License，**仍锁定 CC4 作为唯一长期主力**。
