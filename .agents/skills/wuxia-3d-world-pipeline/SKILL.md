---
name: wuxia-3d-world-pipeline
description: Legendary Online 360° 自由 3D 立体大世界与场景生产规范。凡是制作或修改临川 12 块及城郊/秘境立体地图、方案 A 水墨天空盒与远山云海、四面完整建筑与 LOD0/1/2、运河水系/拱桥/立体碰撞、Addressables 分块流送或昼夜/晴雨雪三天气时必须使用本 Skill。
---

# wuxia-3d-world-pipeline：360° 自由 3D 大世界与场景生产规范

本 Skill 对齐 [3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)（第 4 章）、[Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md) 与 `game-unity-client/CityPipeline/` 现行工程。**严禁再按历史 2.5D 单面切片/正交锁死思维制作新 3D 场景。**

---

## 1. 360° 自由视角世界感红线（天空盒 + 远山云海）

1. **禁止纯色空洞背景**：自由 3D 相机抬头与轻功登顶均会看到大面积天际线，正式 3D 场景必须采用方案 A「清雅水墨天刀」水墨天空盒（天顶青灰过渡至地平暖金晨雾/暮霞/夜墨蓝，与 `Looks.json` 气候和昼夜同步插值），替代原型期 `CameraClearFlags.SolidColor`。
2. **三层远景轮廓环（Skyring）**：
   - 近环：城外林带与低模城郭延展；
   - 中环：层叠青黛远山剪影（受线性/高度雾柔和融入天际，避免锐利硬切边）；
   - 远环：缓慢流动的水墨云海带，确保玩家在任意区 360° 旋转视角或三段轻功腾空时**零世界边缘穿帮**。

---

## 2. 建筑四面完整立面、材质与 LOD0/1/2 规范

- **360° 四面封闭建模**：所有通过 `CityPipeline/export-kit.py` 及 Blender 建筑套件导出的建筑必须具备完整正立面、侧山墙、背院墙、飞檐底面与完整屋顶，**严禁缺背面、漏底面或仅做单面朝向切片**。
- **开放 PBR 源材复用**：材质母版统一取自 `LEGENDARY_ASSETS_ROOT/environments/polyhaven/registry.json`（CC0 1.0 许可），经 `Architecture.shader` 支持三平面世界 UV 投影、砖缝细节、法线凹凸与粗糙度变化；严禁使用来历不明的商业贴图。
- **三级 LOD 预算（自由 3D 必配）**：

| 级别 | 切换距离 | 几何与合批标准 |
| --- | --- | --- |
| **`LOD0`** | `0～35 m` | 完整飞檐、斗拱、窗棂、护栏与法线细节 |
| **`LOD1`** | `35～85 m` | 合并细碎装饰件，保留檐廓与大块建筑结构，三角面压减 `55%～70%` |
| **`LOD2`** | `85～220 m` | 建筑体块剪影与单材质合批，支撑远眺与轻功高空视图 |

---

## 3. 水系、拱桥、立体碰撞与相机防穿墙分层

- **运河与桥梁同源几何**：延续 `CanalBuilder.cs` + `CityPipeline/core.json` 原则——水面岸线与禁行区共用同一几何边界，接桥坡道与可行走拱顶共用正弦拱形高度曲线（`WalkSurface` 采样），确保步履与闪避/击退贴合桥面不陷脚、不跌入河道；每座桥必须通过中线 256 步采样与桥侧禁行校验。
- **水面双档表现**：PC 旗舰档（`PCFlagship`）保留 `PlanarWater` 512 px 实时镜像反射；WebGL 均衡档（`WebBalanced`）自动回退程序化水纹反射，不创建镜像相机。
- **碰撞四层分离（禁止复杂渲染网格直挂 MeshCollider）**：
  1. **行走高度层（`WalkSurface`）**：地面、台阶、拱桥、广场连续可走面；
  2. **建筑与相机防穿墙层（`Environment`）**：简化 Box/Convex 碰撞体，同时服务角色阻挡与自由 3D 相机 `SphereCast` 弹簧臂防穿墙；
  3. **轻功屋檐着陆层**：屋顶与高台简化平面碰撞，支撑高武轻功落瓦借力；
  4. **2.5D 遮挡触发层（`Roof` / `Foliage`）**：供一键切 2.5D 兼容视角时 `OcclusionCutaway` 做有序抖动透视（仅 Trigger，不阻挡相机弹簧臂）。

---

## 4. Addressables 分块流送与预算红线

- **临川 12 块与大世界延展**：`A01～A12`（北 `A07/06/05/10`、中 `A08/04/03/11`、南 `A09/02/01/12`）及后续城郊 `B00～B05` 统一由 `ChunkStreamManager` 按距载卸（PC `42/50 m`、WebGL `38/46 m`），每帧最多实例化 `1` 块（`maxLoadsPerFrame=1`），折返取消通过递增 `generation` 令牌作废迟到回调。
- **原型级引用计数卸载**：最后一个引用某建筑原型的区块卸载后，立即释放其 Mesh 与远程 Addressables 句柄，防止长稳跑图显存/内存线性爬升。
- **双端预算守门**：
  - `URP_PC_Ultra`：Forward+、101 盏城灯按距选最近 6 盏软阴影灯、专用显存峰值预算 `≤ 1.5 GB`、1080p 常规 `≥ 60 FPS`；
  - `URP_WebGL_Medium`：最多 6 盏无阴影近灯，`Bootstrap_Core` + `Bootstrap_Hero_Default` 首包严格 `≤ 20,000,000` 字节（实测 18.323 MB），外围原型全入 `Remote_City_Outer`。

---

## 5. 昼夜与晴 / 细雨 / 飘雪三天气验收清单

所有新增建筑、地表与植被材质必须接入 `WorldClimate` 全局着色参数（`_WeatherWetness`、`_WeatherSnowAmount`、`_InkStyle`、`_Storm`）：
1. **晴（Clear）**：方案 A 冷雅青灰 + 暖金晨雾 + 温和主光（`#FFDEAC` 1.8）；
2. **细雨（Rain）**：石面湿润光滑度提至 `0.96` + 涟漪法线扰动 + 拉伸雨丝粒子 + 主光衰减与灯强提升（`×1.35`）；
3. **飘雪（Snow）**：向上法线屋顶/地面自然覆雪 + `Flake.shader` 飘雪粒子 + 冷色雾气；
4. **昼夜切换（`N`）**：平滑切换日光、天空盒、雾色与灯笼/铁匠铺动态火光。

### 场景改动必跑验收命令

```powershell
# 1. 同步最新城市配方与建筑套件（先关闭 Unity Editor）
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./game-unity-client/sync-assets.ps1
# 2. 双档构建与 1080p 实拍（6800 可见窗口）
./game-unity-client/build.ps1 Win64
./game-unity-client/capture-map.ps1
# 3. 涉及分块/首包/共用 Shader 时必跑 WebGL 校验
./game-unity-client/build.ps1 WebGL
node ./game-unity-client/capture-webgl.cjs
```

验收须核对：12 区全貌与跨桥 256 步采样、远区卸载与回中心重载计数、0 洋红异常像素、0 控制台错误及 WebGL 首包字节数。
