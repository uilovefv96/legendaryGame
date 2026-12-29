---
name: wuxia-3d-world-pipeline
description: Legendary Online 360° 纯自由 3D 立体大世界与场景生产规范。凡是制作或修改旗舰标杆首图、临川及城郊/秘境立体地图、新国风唯美写实水墨远景天空盒、四面完整建筑与 LOD0/1/2、运河水系/拱桥/立体碰撞、Addressables 分块流送或昼夜/晴雨雪三天气时必须使用本 Skill。
---

# wuxia-3d-world-pipeline：360° 纯自由 3D 大世界与场景生产规范

本 Skill 对齐 [3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)（第 4 章）、[Unity6客户端全链路生产总图与工具清单](../../../docs/03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md)、[Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md) 与 `game-unity-client/CityPipeline/` 现行工程。

> **核心设计铁律（2026-12-29 拍板锁定）**：
> 1. **纯自由 3D 第三人称唯一标准**：所有关卡高低差、屋顶落脚、悬崖栈道、立体轻功与空间纵深一律只按纯自由 3D 第三人称设计；`V` 键俯视仅作为内部调试视角，**严禁再为 2.5D 视角妥协任何场景布局或单面切片思维**；
> 2. **80% 真实古风 PBR 肌理 + 20% 克制水墨远景**：建筑/青石/砖木/水体必须具备真实历史厚重感与 PBR 材质层次（对标《燕云十六声》×《逆水寒》），仅远山云海与大气透视采用克制东方水墨留白，**反对全屏过度水墨化发灰**；
> 3. **先建工业化管线，再直出旗舰标杆首图**：补齐 `Terrain Tools` / `Splines` / 四面建筑套件与 LOD 流水线后，直接对标顶级大作打造第一张纯自由 3D 旗舰标杆地图，不被旧 2.5D 九宫格历史需求束缚。

---

## 1. 360° 自由视角世界感红线（克制水墨天空盒 + 远山云海）

1. **禁止纯色空洞背景**：自由 3D 相机抬头与轻功登顶均会看到大面积天际线，正式 3D 场景统一使用 `InkSky.shader`（或升级版天穹），以天顶青灰过渡至地平暖金晨雾/暮霞/夜墨蓝，与 `Looks.json` 气候和昼夜（`_SkyClimate`）同步插值，替代原型期 `CameraClearFlags.SolidColor`。
2. **三层远景轮廓环（Skyring，M1-1 已实装 121 / 183 / 260 m 三环）**：
   - 近环（~121 m）：城外林带、低模山丘与城郭延展；
   - 中环（~183 m）：层叠青黛远山剪影（世界坐标射线采样消除方位角接缝，受高度雾柔和融入天际）；
   - 远环（~260 m）：缓慢流动的水墨云海带，确保玩家在任意区 360° 旋转视角或三段轻功腾空时**零世界边缘穿帮**。

---

## 2. 建筑四面完整立面、材质与 LOD0/1/2 规范

- **360° 四面封闭建模**：所有通过 `CityPipeline/export-kit.py` 及 Blender 建筑套件导出的建筑必须具备完整正立面、侧山墙、背院墙、飞檐底面与完整屋顶，**严禁缺背面、漏底面或仅做单面朝向切片**。
- **开放 PBR 源材与 SRP Batcher 友好**：材质母版统一取自 `LEGENDARY_ASSETS_ROOT/environments/polyhaven/registry.json`（CC0 1.0 许可），经 `Architecture.shader` 支持三平面世界 UV 投影、砖缝细节、法线凹凸与粗糙度变化；所有场景自定义 Shader 必须保持 `CBUFFER_START(UnityPerMaterial)` 完整布局以命中 URP SRP Batcher，禁止滥用全局 `#pragma multi_compile` 造成变体爆炸。
- **三级 LOD 预算（自由 3D 必配）**：

| 级别 | 切换距离 | 几何与合批标准 |
| --- | --- | --- |
| **`LOD0`** | `0～35 m` | 完整飞檐、斗拱、窗棂、护栏与法线细节 |
| **`LOD1`** | `35～85 m` | 合并细碎装饰件，保留檐廓与大块建筑结构，三角面压减 `55%～70%` |
| **`LOD2`** | `85～220 m` | 建筑体块剪影与单材质合批，支撑远眺与轻功高空视图 |

---

## 3. 地形、水系、拱桥、立体碰撞与相机防穿墙分层

- **大高差地形与样条道路（后续标杆图管线）**：新地图按需接入 `Terrain Tools`（地形高度与材质混合）+ `Splines`（运河岸线、官道、山道与城墙连线），逐步摆脱手写坐标折线；
- **运河与桥梁同源几何**：延续 `CanalBuilder.cs` + `CityPipeline/core.json` 原则——水面岸线与禁行区共用同一几何边界，接桥坡道与可行走拱顶共用正弦拱形高度曲线（`WalkSurface` 采样），每座桥必须通过中线 256 步采样与桥侧禁行校验。
- **水面双档表现**：PC 旗舰档（`PCFlagship`）保留 `PlanarWater` 512 px 实时镜像反射；WebGL 均衡档（`WebBalanced`）自动回退程序化水纹反射，不创建镜像相机。
- **碰撞四层分离（禁止复杂渲染网格直挂 MeshCollider）**：
  1. **行走高度层（`WalkSurface`）**：地面、台阶、拱桥、山道、广场连续可走面；
  2. **建筑与相机防穿墙层（`Environment`）**：墙柱、檐口、桥栏与山崖简化 Box/Convex 碰撞体，同时服务角色阻挡与自由 3D 相机 `SphereCast` 弹簧臂防穿墙（M1-1 实测贴墙臂长从 `6.0 m` 平滑收缩至 `2.196 m`）；
  3. **轻功屋檐与高台着陆层**：屋顶、廊檐与悬崖高台简化平面碰撞，支撑高武轻功落瓦借力与登高远眺；
  4. **调试透视触发层（`Roof` / `Foliage`）**：仅服务 `V` 键内部调试俯视的 `OcclusionCutaway`（仅 Trigger，绝不阻挡自由 3D 相机弹簧臂）。

---

## 4. Addressables 分块流送与预算红线

- **动态流送与竞态防护**：临川 12 块及后续旗舰标杆图/城郊统一由 `ChunkStreamManager` 按距载卸（PC `42/50 m`、WebGL `38/46 m`），每帧最多实例化 `1` 块（`maxLoadsPerFrame=1`），折返取消通过递增 `generation` 令牌作废迟到回调。
- **原型级引用计数与零泄漏释放**（吸收自 `Unity-Technologies/skills` Addressables 规范）：最后一个引用某建筑原型的区块卸载后，必须**成对调用 `Addressables.Release(handle)`** 释放网格与远程包句柄，严禁遗忘释放句柄导致长稳跑图显存线性爬升，也严禁在热路径频繁调用 `Resources.UnloadUnusedAssets()` 引发帧抖动。
- **双端预算守门**：
  - `URP_PC_Ultra`：Forward+、重点灯按距选最近 6 盏 512 px 软阴影灯、专用显存峰值预算 `≤ 1.5 GB`、1080p 常规 `≥ 60 FPS`；
  - `URP_WebGL_Medium`：最多 6 盏无阴影近灯，`Bootstrap_Core` + `Bootstrap_Hero_Default` 首包严格 `≤ 20,000,000` 字节（实测 18.323 MB），外围原型全入 `Remote_City_Outer`。

---

## 5. 昼夜与晴 / 细雨 / 飘雪三天气验收清单

所有新增建筑、地表与植被材质必须接入 `WorldClimate` 全局着色参数（`_WeatherWetness`、`_WeatherSnowAmount`、`_InkStyle`、`_Storm`）：
1. **晴（Clear）**：80% 真实古风砖木 PBR + 暖金天光（`#FFDEAC` 1.8）+ 20% 克制青雾远山；
2. **细雨（Rain）**：石面湿润光滑度提至 `0.96` + 涟漪法线扰动 + 拉伸雨丝粒子 + 主光衰减与灯强提升（`×1.35`）；
3. **飘雪（Snow）**：向上法线屋顶/地面自然覆雪 + `Flake.shader` 飘雪粒子 + 冷色雾气；
4. **昼夜切换（`N`）**：平滑切换日光、天空盒、雾色与灯笼/铁匠铺动态火光。

---

## 6. 场景批处理防呆与外部开源精华吸收边界

- **来源与吸收边界**：
  - 吸收 **`Unity-Technologies/skills`** 的 URP SRP Batcher 合批、Addressables 成对 `Release` 防泄漏与 Web 包体裁剪纪律；**绝不引入依赖 `com.unity.pipeline` 的不兼容规则**；
  - 吸收 **`Besty0728/Unity-Skills`** 的「**前置校验（Dry-Run/Schema）→ 原子批处理 → 读回验证 → 失败回滚**」思想：修改 `CityPipeline` 配方、场景或建筑套件时，先跑配方与路径校验，批处理导入与布景后立刻读回实例数、桥面 256 步采样及控制台 0 error，任一步失败则恢复干净 `.unity` / 本地派生资产，不留半成品脏场景。

### 场景改动必跑验收命令

```powershell
# 1. 同步最新城市配方与建筑套件（先关闭 Unity Editor）
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./game-unity-client/sync-assets.ps1
# 2. 双档构建与 1080p 自由 3D 实拍（6800 可见窗口）
./game-unity-client/build.ps1 Win64
./game-unity-client/capture-map.ps1
# 3. 自由 3D 环绕、贴墙防穿墙与轻功联动专项复拍（-orbitBoard）
# ./game-unity-client/Builds/Windows/Legendary.exe -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 -orbitBoard <空目录>
# 4. 涉及分块/首包/共用 Shader 时必跑 WebGL 校验
./game-unity-client/build.ps1 WebGL
node ./game-unity-client/capture-webgl.cjs
```

验收须核对：自由 3D 环绕无世界边缘空洞、贴墙弹簧臂收缩正常、跨桥 256 步采样、远区卸载与回中心重载计数、0 洋红异常像素、0 控制台错误及 WebGL 首包字节数。
