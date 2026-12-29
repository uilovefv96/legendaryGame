# Three.js 实战经验与后续 Web 3D 项目复用指南

> **[归档经验沉淀 — 仅供后续其他 Web 3D 项目复用，严禁干扰当前 Unity 6 主线]**
> 本档案完整沉淀本项目早期 `game-web-client/`（`Vite 6 + React 19 + TypeScript 5.8 + Three.js r188 + Vitest + Playwright`）真实开发、踩坑与性能压测经验，专供**后续开展其他轻量 Web 3D / 放置 / 战棋 / 展示类项目**直接复用。
> **边界声明**：当前《Legendary Online》唯一主力客户端已按 [ADR-011](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 正式锁定为 **`game-unity-client/`（Unity 6000.0.30f1 LTS + URP 17）**，请勿将本文任何 2.5D / Three.js 方案用于修改 `game-unity-client/`。

---

## 1. 适用边界与技术选型速查

本项目历经 `PixiJS + Three.js` 双画布 → `纯 Three.js 2.5D` → `Unity 6 URP 自由 3D` 的完整实战对照，总结出极清晰的选型分水岭：

### 1.1 Three.js 最香、ROI 最高的项目类型
- **0.6 秒级冷启展示 / 交互官网 / 3D 展厅 / 数字孪生看板**：浏览器点击即开，免安装包，实测首包压至 **4.21 MB** 时可在 **0.668 s** 内进入可交互 `READY`；
- **2.5D 放置 / 挂机 / 战棋 / 卡牌 / 模拟经营 / 轻量社交沙盒**：固定视角或有限旋转视角、场景以离线烘焙底图 + 轻量 3D 角色/摆件为主，DOM 与 3D 舞台无缝融合；
- **重业务 UI + 轻中度 3D 联动的应用**：React 19 / HTML / CSS 处理复杂表单、背包、图表、多语言高清字体与动画，远比游戏引擎原生 UI 高效；
- **极速研发工具与可视化编辑器**：依托 Vite HMR、TypeScript 与 `import.meta.env.DEV` 懒加载，可在一周内搭出地图编辑器、换装台与特效时间轴（生产 `dist/` 0 泄漏）。

### 1.2 什么时候应该果断切 Unity / 原生引擎（别硬扛）
- **中大型自由 3D 动作游戏（ARPG / MMO）**：需要 Forward+ 多光源软阴影、平面水反射、SSAO、复杂后处理与大规模 360° 立体建筑 LOD，Three.js 需自研整套渲染管线与材质工具链；
- **异构骨架 Humanoid 动捕重定向与复杂动作融合**：多体型共享动捕、Avatar Mask 上下半身分离、Root Motion、脚部 IK 与次级弹簧骨在 Unity Humanoid 中开箱即用，在 Three.js 中手工维护成本呈指数上升；
- **重物理碰撞 / 复杂立体地形与移动端原生热更**：含三段轻功、屋檐落脚、复杂 3D 碰撞分层及原生 iOS/Android 商业化热更（Addressables）的项目，直接选 Unity 6。

---

## 2. 首包极速秒开与资产瘦身架构

本项目在 `game-web-client/` 实测达成 **首包 4.21 MB / 0.668 s `READY` / 143.6 rAF/s**（临川 12 块盛雪 27 市井活体 Chrome 1080p 实测 **121.6 FPS**、城郊拱桥 **121.0 FPS**、0 报错），核心靠四道硬约束：

1. **单 WebGL 上下文 + DPR 硬上限**：
   - 严禁 `PixiJS + Three.js` 双画布叠加（见 [ADR-009](../02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)），单上下文统一深度缓冲、光照与斜向阴影；
   - 渲染器强制 `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))`，避免 2K/4K 屏无意义填充率爆炸。
2. **GLB 减面与 WebP PBR 贴图强制瘦身**：
   - 原始 AI/高模（常见 10～65 MB、1M～2M 面）**绝不直接入库**；上线前必须经 `@gltf-transform/cli` 执行 `resize`（`512×512` 常规 / `1024×1024` 重点资产）→ `webp --quality 78` → `simplify` 减面；
   - 严格守住单件挂件 `300 KB ～ 600 KB`、整角组合 `≤ 1.8 MB / ≤ 32,000 面`、单块 1024 地图切片 WebP `≤ 500 KB`（实测临川晴图 `130.6～161.9 KB`、雪图 `99.7～133.7 KB`）。
3. **`gltf-transform validate` 0 错误门禁 + 共享缓存复用**：
   - 所有入库 GLB 必须通过校验无错误；运行时走模块级 `gltfCache`（`Map<string, Promise<GLTF>>`，见 `characterAssembler.ts`），相同模板多实例用 `SkeletonUtils.clone()` 共享只读 `Geometry` 与 `Texture`，失败时立刻从缓存删除 Promise 以便重试；
   - **内存防误删铁律**：销毁单个实例时只 `dispose()` 该实例独占的 `Skeleton` 与克隆的 `Material`，**绝不 `dispose()` 缓存共享的 `Geometry` 和 `Texture`**（参见 `characterAssembler.ts:104-135` `disposeObject3DResources`）。
4. **分块懒加载 + LRU 回收 + 晴/雪按需切换**：
   - 地图按 `1024×1024` 逻辑块切分，使用**左闭右开** `[col*S, (col+1)*S)` 归属算法（`worldChunkManager.ts`）彻底消灭边界双归属；
   - 仅加载视口覆盖块 + `preloadMargin = 1` 缓冲环，超预算块按 LRU 淘汰并释放 GPU 纹理；晴/雪双态底图与雪罩按天气状态延迟加载，首屏只拉当前天气必备纹理；
   - 视野外角色/NPC 自动隐藏并**冻结骨骼动画更新**，把 CPU 蒙皮开销锁死在可视人数内。

---

## 3. 实战踩过的 6 个硬坑与根治方案（附真实源码）

### 坑 1：DOM 名牌/挂件 5Hz 滞后 & 跨 manifest Socket 挂件解析失效
- **现象 A（5Hz 滞后，`beaa2d2`）**：早期把 Three.js 投影出的头顶名牌、血条、飘字、对话气泡通过 React `setState` 节流到 5 Hz 刷新，导致镜头移动或角色疾跑时名牌明显拖影、与 60～144 Hz 画布脱节。
- **根治 A**：改用 `useImperativeHandle` 暴露命令式句柄 `WorldHudHandle.sync(frame)`（见 `game-web-client/src/renderer/three/WorldHudOverlay.tsx:28-35`），在 Three.js `requestAnimationFrame` 同帧内直接操作 DOM 节点 `transform: translate3d(...)`，绕过 React 重渲染，实现与画布 0 帧延迟贴合。
- **现象 B（跨素体 Socket 缺失）**：男女两套素体（`male_01` / `female_01`）各自维护资产清单，若共用同一件刚性挂件（如 `hat_bamboo_douli` 斗笠或武器），女角直接查自己清单会 404 或被迫复制双份文件。
- **根治 B**：在 `game-web-client/src/data/modularCatalog.ts:97-155` 与 `characterModular.ts:96,233` 严格区分部件类型——**`base` / `skinned` 蒙皮部件严禁跨素体混用**（防骨架炸裂），而**`socket` 刚性挂件在通过 `bodyPresets` 兼容校验后，优先查当前素体清单、缺失自动回退至兄弟素体清单**，实现零冗余跨素体复用。

### 坑 2：大地图跨区割裂拼缝、建筑碰撞被裁、屋顶误剔除与撞斜墙卡死
- **现象（`f8ca15a` / `781d686`）**：早期按单个区域独立烘焙并各自裁剪碰撞矩形，导致：① 相邻区域交界出现光照/雪色拼缝；② 跨区延展的整栋建筑（如演武茶楼、广场东西侧院）碰撞体在单区裁剪时被误删，角色直接穿进屋顶；③ 2.5D 前景遮挡误把桥面或屋檐错误剔除；④ 撞上 45° 斜墙时原地卡死。
- **根治**：
  1. **整图统一合烘再切块**：用统一 3D 场景一次渲染整张含重叠边大图（如 `4224×3200`）再按 `1024×1024` 切块，雪噪点采样绑定**大世界逻辑坐标原点** `worldOriginPx`（`worldWeather.ts:36-41`），从数学上根除块边界接缝；
  2. **跨区碰撞完整保留 + 贴墙滑动**：`worldManifest.ts` 的 `createWorldManifestFromRegionMetas()` 保留跨区延展建筑完整多边形碰撞，`stepWorldMovement()` 在碰撞受阻时沿墙体切线分解位移实现 45° 斜墙平滑滑动，并由 `cityBuildingCollisionOcclusion.test.ts` 做整城回归锁死；
  3. **双脚点分离采样防过桥误遮挡**：`DualStateOcclusionMaterialOptions`（`worldWeather.ts:44-53`）严格分离视觉脚点 `feet`（叠加桥拱抬升 `-liftPx` 用于遮挡椭圆范围）与平面脚点 `mapFeet`（用于采样 `heightMap` 基准高度），防止过桥时高度采样偏移到水面或栏杆。

### 坑 3：双层厚重端游 HUD + 35% 黑角暗角压死 3D 画面
- **现象（`6994804`）**：早期同时叠挂了两层厚边框面板外加常驻 35% 强度四角黑晕暗角（Vignette），直接遮挡大量画幅并把清雅古镇压得阴沉发脏。
- **根治**：重构为**路线 A+ 极简轻盈通透单层国风 HUD**（`game-web-client/src/components/WuxiaHudShowcase.tsx`、`src/styles/wuxiaHud.css`、`src/components/hud/HudAncientShell.tsx`）：
  - 移除双层叠压与常驻暗角（正常态 `data-vignette="none"`，仅低血量极克制触发 `low-hp` 预警）；
  - 将小地图统一收敛进单一舆图槽位（`WorldMinimapSvg`，`WorldHudOverlay.tsx` `hideMinimap` 开关防重复挂载），画面有效净空提升至 **94.5%**，3D 场景通透感瞬间拉满。

### 坑 4：纯程序化拼装人物（无脸单色/柱状袍）为何打不过「AI 概念图 → 图生 3D → Blender 保颜减面」
- **现象**：早期在 Three.js 尝试用程序化几何拼装（`wuxiaRig.ts`）或基础素体套低模筒裙，无论怎么微调参数，近景仍存在明显“无脸假人感”、柱状硬袍与材质塑料感，且手工调衣褶与五官的工时极高。
- **根治经验**：**程序化几何只适合做白模验证、碰撞壳或极简风格化项目**；凡是对角色颜值有要求的项目，果断采用「**对称 A-Pose 概念图 → 图生 3D 高模 → Blender 局部保颜减面（保留脸/发高密度拓扑）+ 统一标准骨架绑定 + PBR 贴图压缩**」管线，再用 `characterAssembler.ts` 的 `getSharedClothMicroMaps()` 补充轻量微织物法线细节。

### 坑 5：外部 AI 生成 3D 模型的两大隐蔽地雷（隐藏几何 + 退化切线）
- **隐患 A（隐藏内嵌废几何，`4b97598`）**：AI 生成的斗笠/头饰类模型内部经常残留“半个隐藏人头”或封底废面，肉眼在顶视图看不到，但拉近或半透明穿插时直接穿帮，且白白翻倍面数。
- **隐患 B（退化 UV 导致零长度切线，`tools/hunyuan/repair_tangents.mjs`）**：AI 网格在 UV 折叠/极点处极易产出 `(0, 0, 0)` 退化切线，在 Three.js PBR 法线贴图下表现为整片死黑或闪烁斑块，且 `gltf-transform validate` 会报警告/错误。
- **离线清洗检查清单（新项目必抄）**：
  1. 在 Blender 线框/剖面模式下检查模型内部有无隐藏孤立壳体、双面重合面与非流形边；
  2. 核对单网格/材质数量、原点位置（挂件对齐握柄/帽顶原点，角色脚底 `Y = 0`）；
  3. 对退化切线运行离线修复（参考 [tools/hunyuan/repair_tangents.mjs](../../tools/hunyuan/repair_tangents.mjs) 构造垂直法线的单位切线）；
  4. 导出后执行 `gltf-transform validate` 确认 0 Error，并在 `CandidateLab` / 空白检查台用灰模 + 线框 + 法线视图转一圈再入库。

### 坑 6：多天气（晴/雪）烘焙底图与局部动态特效如何自然融合
- **现象**：纯靠实时粒子下雪，地面和屋顶依然是光秃秃的夏天颜色，违和感极重；纯切整张雪图又会瞬间生硬闪跳。
- **根治（`worldWeather.ts` + `worldWeatherParticles.ts` + `windField.ts`）**：
  - 离线用同一 3D 场景与同一相机生成 `scene`（晴）+ `snowScene`（雪）+ `snowMask`（基于高度与表面法线坡度的积雪权重图）；
  - 客户端自定义双态地面 Shader（`createDualStateGroundMaterial`），通过单一 `snowAmount ∈ [0, 1]` 标量配合世界坐标连续噪声平滑渐变（晴 → 35% 融雪 → 100% 盛雪），无雪罩图时自动回退程序化雪罩；
  - 叠加轻量 `worldWeatherParticles.ts`（飘雪、炊烟、水雾）与 `windField.ts`（行波风场驱动旗帜、树叶与衣摆同频摆动），用极低 GPU 开销换取极高的季节沉浸感。

---

## 4. 可从 `game-web-client/` 直接抽离复用的模块清单（Starter 清单）

未来新开轻量 Web 3D / 放置 / 战棋 / 展示类 Three.js 项目，可直接拷贝或改造以下真实文件（均已带 Vitest 单测）：

| 复用类别 | 真实源码路径 | 核心复用价值 |
| --- | --- | --- |
| **1024 分块流式引擎** | `game-web-client/src/renderer/three/worldChunkManager.ts`<br>`worldChunkTexture.ts` + `worldChunkManager.test.ts` | 左闭右开边界、三档 LOD（512/1024/2048）、预加载缓冲环、跨块物件去重与 LRU 纹理释放 |
| **多档画质与资源加载** | `game-web-client/src/renderer/three/graphicsQuality.ts`<br>`glbModelLoader.ts` / `propModelLoader.ts` | DPR 上限控制、四档画质开关、GLB 共享缓存与异常清理 |
| **模块化角色与挂件装配** | `game-web-client/src/renderer/three/characterAssembler.ts`<br>`src/data/modularCatalog.ts` + `characterAssembler.test.ts` | `gltfCache` + `SkeletonUtils.clone`、共享骨架按骨名重绑、`socket` 跨清单回退、安全局部 `dispose`、织物微法线 DataTexture |
| **0 延迟 DOM 叠加层与轻盈 HUD** | `game-web-client/src/renderer/three/WorldHudOverlay.tsx`<br>`src/components/hud/HudAncientShell.tsx` + `hudEventBus.ts`<br>`src/styles/wuxiaHud.css` | `WorldHudHandle.sync()` 解决 5Hz 名牌滞后、94.5% 净空无暗角单层通透布局、纯前端事件总线解耦 |
| **晴雪双态 Shader 与行波风场** | `game-web-client/src/renderer/three/worldWeather.ts`<br>`worldWeatherParticles.ts` + `windField.ts` | 连续积雪渐变 Shader、无接缝世界坐标采样、双脚点遮挡与全局行波风场 |
| **大世界舞台与导航碰撞** | `game-web-client/src/renderer/three/WorldStreamStage.tsx`<br>`worldManifest.ts` + `cityBuildingCollisionOcclusion.test.ts` | 单 WebGL 上下文舞台容器、多边形阻挡、跨区碰撞保留与斜墙平滑滑动 |
| **1080p Playwright 视觉回归脚手架** | `game-web-client/e2e/wave1-town.visual.ts`<br>`game-web-client/e2e/world-30s.visual.ts` | `sample90Frames()` 自动采集 GPU 渲染器、Avg FPS、P50/P95/P99 帧耗时与 0 console error 断言 |
| **二进制帧头 + Protobuf WS** | `game-web-client/src/protocol/frameCodec.ts`<br>`src/network/GameSocketClient.ts` | 若新项目需联机，可直接复用纯函数帧编解码与带代次防旧回调的 WebSocket 客户端 |

---

## 5. Web 3D 自动化质量门禁（1 天可抄走的最小工程检查表）

新 Three.js 项目在 Day 1 即应配齐以下 4 道自动门禁（均已在 `game-web-client/package.json` 与 `scripts/` 跑通）：

| 门禁层 | 标准命令 / 工具 | 硬红线指标 |
| --- | --- | --- |
| **1. 静态类型与纯逻辑单测** | `pnpm typecheck && pnpm test`（Vitest） | 0 TS 错误；覆盖分块边界、碰撞防穿墙、挂件/配方校验、帧编解码与资源释放 |
| **2. 生产包体积与 DEV 零泄漏** | `pnpm build`（Vite 6） | 校验 `dist/` 不含任何开发工作台代码（`import.meta.env.DEV` 懒加载）；首屏总传输目标 `≤ 5 MB` |
| **3. 资产压缩与合法性** | `gltf-transform validate` + `tools/hunyuan/repair_tangents.mjs` | GLB `0 errors`、贴图 WebP `512～1024`、单资产 `≤ 1.8 MB`、单切片 `≤ 500 KB`、Git 单文件 `≤ 2 MB` |
| **4. 真机 Chrome 视觉与性能回归** | `pnpm test:visual`（Playwright + Chrome） | 1920×1080 主验 + 2560×1440 复核；`console error = 0`、`pageerror = 0`；常规 `≥ 60 FPS`、P95 帧时受控、截图目检无黑屏/洋红材质 |

---

## 6. 与 Blender / AI 资产管线的对接契约

直接沿用并精简自 [tools/asset-pipeline/character-contract.json](../../tools/asset-pipeline/character-contract.json) 与 [tools/map-pipeline/world-contract.json](../../tools/map-pipeline/world-contract.json)，在项目启动第一天写进 JSON 契约供导出脚本与加载器共用：

1. **坐标系与朝向统一**：
   - Blender 内部为 `+Z` 向上，导出 glTF / GLB 时统一勾选转换为 **`+Y` 向上（`gltfUpAxis: "+Y"`）、`+Z` 朝前（`gltfForwardAxis: "+Z"`）**，单位严格为 **米（`1 unit = 1 m`）**；
2. **落地与原点铁律**：
   - 角色与地面建筑/道具脚底严格落在 `Y = 0`（容差 `≤ 0.015 m`），身高相对契约误差 `≤ 1%`；
   - 武器/手持挂件原点设在**握柄掌心中心**，头饰设在**头顶佩戴点**，绝不保留世界偏移；
3. **骨骼与权重底线**（适用于带骨骼 Web 3D 角色）：
   - 单顶点骨骼影响数 `≤ 4`（WebGL 着色器硬限制），`allowUnweightedVertices: false`（0 未绑顶点）；
   - 所有挂点采用稳定 `Socket_*` 命名（如 `Socket_RightHandGrip`、`Socket_HeadGear`），运行时按名称查找，严禁按子节点下标硬编码；
4. **GLB 压缩标准流**：
   ```powershell
   npx --yes @gltf-transform/cli resize input.glb step1.glb --width 512 --height 512
   npx --yes @gltf-transform/cli webp step1.glb step2.glb --quality 78
   npx --yes @gltf-transform/cli simplify step2.glb out.glb --ratio 0.04 --error 0.005
   npx --yes @gltf-transform/cli validate out.glb
   ```
   （注意：带骨骼蒙皮或含精雕面部网格的角色，减面改在 Blender 局部保颜完成，再走 `resize + webp + validate`，避免 `simplify` 破坏面部与关节权重。）

---

## 7. 未来新 Three.js 项目「0 到 1 启动清单」（10 步 Checklist）

1. **先判赛道再立项**：核对第 1 节选型表，确认属于轻量 Web 3D / 2.5D 放置 / 战棋 / 展示类（若为重度自由 3D ARPG 则直接用 Unity 6）。
2. **建极简工程骨架**：`Vite + React + TypeScript (strict) + Three.js + Vitest + Playwright`，首日定死 `src/renderer/` 与 `src/ui/` 单向解耦边界（UI 永不直接碰 Three.js 实例）。
3. **锁单上下文与 DPR 上限**：初始化唯一 `WebGLRenderer`，强制 `DPR ≤ 1.5`、`ACESFilmicToneMapping`，并监听 `webglcontextlost` 恢复提示。
4. **首日写资产 JSON 契约**：明确单位（米）、`+Y` 向上、`Y = 0` 落地、单件体积上限（`≤ 1.8 MB` / 切片 `≤ 500 KB`）与 `Socket_*` 命名。
5. **搭通 GLB 共享缓存与安全销毁**：直接复用 `gltfCache` + `SkeletonUtils.clone()` + 局部 `dispose()`（绝不误杀共享几何与贴图），并跑通一条空场景回导/校验脚本。
6. **接通分块懒加载与视口外冻结**：若地图大于单屏，直接套用 `worldChunkManager.ts` 左闭右开分块 + LRU 淘汰 + 视口外实体停止骨骼更新。
7. **把高频 DOM 贴图迁到命令式同步**：所有跟随 3D 坐标的血条/名牌/飘字，一律走 `WorldHudHandle.sync()` 在 `rAF` 内直接更新 `translate3d`，杜绝 5Hz React 滞后。
8. **先定克制单层 HUD**：严禁双层厚边框和常驻黑角暗角，保底预留 `≥ 90%` 无遮挡 3D 视野，开发态调试面板一律 `import.meta.env.DEV` 懒加载。
9. **建离线资产清洗与首包预算**：任何外部/AI 模型入库前必过「内部废几何检查 → 切线修复 → WebP 缩图 → `gltf-transform validate`」四步，并把首屏总传输卡在 `≤ 5 MB`。
10. **第一周落地 1080p Playwright 性能基线**：拷贝 `sample90Frames()` 脚手架，每次合入跑通 `typecheck + vitest + build + 1080p visual`，用实测 FPS、P95 帧时与 0 控制台报错把关，绝不凭体感验收。
