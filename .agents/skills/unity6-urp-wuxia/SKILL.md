---
name: unity6-urp-wuxia
description: 在 Legendary Online 的唯一主力客户端 game-unity-client 中修改 Unity 6000.0.30f1 LTS + URP 17、EngineCore/WuxiaGame 程序集、新国风唯美写实渲染与纯自由 3D 视角、Addressables 分包、CoplayDev/unity-mcp v10.4.0 隔离，或执行 Win64 单端日常构建与实机验收（WebGL 仅后期发布/发 Demo 时启用）时必须使用本 Skill。
---

# unity6-urp-wuxia：Unity 6 主力客户端工程与双档构建规范

先读 [game-unity-client/README.md](../../../game-unity-client/README.md)、[3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)、[Unity6客户端全链路生产总图与工具清单](../../../docs/03-工业化生产管线/Unity6客户端全链路生产总图与工具清单.md) 与 [Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md)。双机（4060 与 6800）统一使用 **Unity `6000.0.30f1 LTS`** + URP `17.0.3` + Addressables `2.3.16`。开工前核对 `origin/main` 基线、`.unity`/`.asset` 写权及未提交现场，防止 Editor 自动改写的无关 `ProjectSettings` 混入交付。

---

## 1. 程序集单向依赖与 Player 绝对隔离（硬红线）

- **两层单向架构**：
  - `Assets/EngineCore/`（`EngineCore.asmdef`）：通用相机、分块流送、地形高度、Humanoid 换装与弹簧骨、动作时钟、气候、HUD 接口；**严禁反向引用 `WuxiaGame`、`Unity.Addressables`、`WuxiaNet` 或任何 Editor/MCP 程序集**；
  - `Assets/WuxiaGame/`（`WuxiaGame.asmdef`）：立体大世界、演武战斗、新国风唯美写实着色器与 `InkHud`，单向引用 `EngineCore`；
  - `Assets/WuxiaGame/Editor/`（`WuxiaGame.Editor.asmdef`，`includePlatforms: ["Editor"]`）：资产准备、Addressables 配置与构建门禁。
- **离线表现与服务端权威边界**：离线演武的本地接触窗、顿帧与前冲仅作表现验证，联网（未来 `WuxiaNet`）只提交操作意图，位置/命中/伤害/奖励由服务端裁决。

---

## 2. 新国风唯美写实锁定、纯自由 3D 唯一标准与双档零妥协

- **默认美术基线（新国风唯美写实）**：在 `TiandaoInk`（参数源 `Assets/WuxiaGame/Resources/Looks.json`）基础上明确锁定 **「80% 真实古风 PBR 肌理 + 20% 克制东方水墨远景与招式意境」**——**明确反对过度水墨化导致全屏发灰失真**，吸收《天涯明月刀》（清冷高颜值东方骨相与清雅天光）×《燕云十六声》（真实历史砖木厚重感与凌厉冷兵器打击感）×《逆水寒》（精致园林烟雨、市井活城与 94.5% 留白极简 UI），遵循 7-2-1 克制配色；方案 B/C 仅作对照参考。
- **纯自由 3D 第三人称唯一设计标准**：所有新地图、关卡高低差、屋顶落脚、立体轻功与战斗运镜**一律只按「纯自由 3D 第三人称」标准设计与验收**（右键 360° 环绕 + 滚轮缩放看脸/时装 + 球形防穿墙弹簧臂 + 水墨天空远山 + 轻功 FOV 联动，桌面与 WebGL 统一非 PointerLock 拖拽）；现有 `V` 键正交俯视（含 `OcclusionCutaway`）**仅降级为内部调试视角，严禁再为 2.5D 妥协任何 3D 设计**。
- **PC 旗舰唯一验收真源与 WebGL 彻底解绑**：
  - **`URP_PC_Ultra`（`PCFlagship.asset`）为唯一画质验收真源（后期专项优化参考：RX 6800 1080p ≥ 90 FPS）**：保留 Forward+、4096 四级联阴影（82 m）、最近 6 盏重点灯 512 软阴影、512 px 平面水反射、HDR 4× MSAA 与 **Unity 6 URP 17 写实光影四件套**（见下）。**明令严禁任何美术/场景工单为了迁就 WebGL 或低配端而缩水 PC 旗舰档高精资产、PBR 分辨率、植被层次或光照烘焙质量**；
  - **`URP_WebGL_Medium`（`WebBalanced.asset`）降级为后期发布 / 发 Web Demo 时的独立裁剪参考项**：日常迭代不构建、不验收；启用时独立限制最近 6 盏无阴影灯、程序水纹替代镜像、无 SSAO、DXT1/DXT5 Crunched 贴图与中等网格压缩。

### 2.1 Unity 6 URP 17 写实光影四件套（PC 旗舰硬标准）

所有正式写实样板角与主城场景交付前，必须完整开启并烘焙/配置以下四件套，缺一不可：

1. **GPU Progressive Lightmapper 静态光照烘焙**：对 Modular Kit 静态古建、台基、山岩启用 Lightmap UV 与静态阴影/间接光反弹烘焙，消除死黑阴影与无层次平面感；
2. **Unity 6 APV（Adaptive Probe Volumes 自适应探针体积）**：覆盖室内外廊檐与动态角色/NPC 活动区，提供连贯的动态物体间接光与阴影过渡，替代零散手摆旧式 Light Probe 组；
3. **URP 17 SSAO（DepthNormals 强接触阴影）**：开启基于 `DepthNormals` 的全分辨率 SSAO（建筑、檐口、墙脚、台基强接触阴影，浅色丝绸下限保持 `≥ 0.65` 洁面），消灭建筑与道具漂浮感；
4. **4K 真实物理 HDRI 天空 / 远景大气雾 + 电影级 ACES Tonemapping & Color Grading**：使用 4K 真实物理 HDRI 天光提供自然环境反射与天顶渐变，配合远景大气透视雾（20% 克制东方意境）与统一 ACES 色调映射校色，杜绝塑料高光与全屏发灰。

---

## 3. 临川 12 块主城与 Addressables 分包（WebGL 20 MB 为后期参考指标）

- **临川 12 块空间布局**：北排 `A07/06/05/10`、中排 `A08/04/03/11`、南排 `A09/02/01/12`，三条运河、八座拱桥、`[-92, 68]` m 边界、101 盏灯；流送半径 PC `42/50 m`、WebGL `38/46 m`（`ChunkStreamManager` 每帧限流 1 块，代次令牌防折返竞态）。
- **Addressables 分组铁律（`CityBundles.cs`）**：
  - `PC_Local`：本地打包，含 `PC_Studio_Only`；
  - `WebGL_Remote`：`Bootstrap_Core`（A03 首发八原型、地表、材质）+ `Bootstrap_Hero_Default`（月白男侠 + 共用 11 动作）进首屏；`Remote_City_Outer` 与 `Remote_Heroes` 按原型/角色独立远端加载。
- **WebGL 首包（后期发布 / 发 Web Demo 参考指标，日常已取消）**：`ClientBuild.cs` 校核 `WEBGL_INITIAL_BYTES ≤ 20,000,000` 字节（历史 12 块主城基线 **18.323 MB**），同步输出 `.bundle.gz` 供同源服务器以 `Content-Encoding: gzip` 回传。**仅在产品成型 / 后期发布 / 主人明确要求发 Web Demo 时启用**，日常迭代严禁运行 WebGL 构建或以此压缩 PC 贴图、删减几何。
- **开放资产同步规范**：显式设置 `$env:LEGENDARY_ASSETS_ROOT`（禁止依赖相对路径），母版改前备份；同步输出仅写入被 `.gitignore` 忽略的 `Assets/WuxiaGame/Art/Local/`；Git 主仓文件与 `.meta` 成对提交，单件严守 `≤ 2 MB`。

---

## 4. `CoplayDev/unity-mcp v10.4.0` 与官方 Unity CLI 1.4.0 实测规范（6800 实测锁定）

基于 2026-12-29 6800 隔离工程实测（`Unity 6000.0.30f1 (62b05ba0686a)`），确立以下不可违背的工具选型与红线：

### 4.1 官方 Unity CLI `1.4.0` 边界（严禁装 `com.unity.pipeline`）
- **允许用于只读工程探测**：官方便携二进制 `unity.exe`（`1.4.0`，SHA-256 `45511d85c00315d1551f5007a57ee1fd95325897025e31f3593f19db3336ebe7`；Windows 大小写不敏感，必须用完整路径与 `Editor\Unity.exe` 区分）可顺畅执行只读探测：
  ```powershell
  ./unity.exe --non-interactive --json projects info <game-unity-client路径>
  # 实测 646 ms 返回 6000.0.30f1 / URP 17.0.3 / Addressables 2.3.16 / Coplay v10.4.0
  ```
- **严禁安装 `com.unity.pipeline`（暂不启用 `unity command script eval`）**：实测 `com.unity.pipeline` `1.2.0` 与 `1.1.0` 在 `6000.0.30f1` 均报编译错退出 1（`PreviewSceneUsage.cs:81` `BuildProfile.GetScenesForBuild` 与 `PreviewBuildProfileSetup.cs:40` `BuildProfile.overrideGlobalScenes` 均报 `CS1061`）；解包 `1.0.0` / `1.0.1` 存在相同调用，而 CLI `1.4.0` 最低仅支持 `1.0.0`。**严禁向主工程 `game-unity-client` 安装 `com.unity.pipeline`**；待官方修复后先在隔离工程复验再评估启用 `script eval`。

### 4.2 实时 Editor 交互主通道：`CoplayDev/unity-mcp v10.4.0`（优先 `stdio`）
- `Packages/manifest.json` 锁定 `com.coplaydev.unity-mcp#v10.4.0`（锁提交 `a2918e7255010d5dfa7ce0dfc149f4411635f228`），`MCPForUnity.Editor` 与 `MCPForUnity.Runtime` 的 `includePlatforms` 均仅有 `Editor`。
- **优先采用已实测的 `stdio` 通道**（返回 **49 个工具**，含 `manage_camera`、`manage_components`、`manage_material`、`manage_scene`、`manage_editor`、`read_console` 等；本地桥接端口 `6400`，关闭遥测，禁止提交本机客户端配置）：

```powershell
$env:UNITY_MCP_TELEMETRY_ENABLED = 'false'
# stdio 通道（6800 已实测 49 工具通过）
uvx --from mcpforunityserver==10.4.0 mcp-for-unity --transport stdio
# 如需本地 HTTP 面板模式（仅回环地址）
uvx --from mcpforunityserver==10.4.0 mcp-for-unity --transport http --http-url http://127.0.0.1:8080
```

- **实例切换硬规则（防静默失败）**：调用 `set_active_instance` 时**严禁只传工程名**（实测只传 `Probe` 外层 `isError=false` 但业务 `structuredContent.success=false`）；必须先读 `mcpforunity://instances` 获取并传入完整 **`Name@hash`**（如 `Probe@109986db`），核对 `structuredContent.success=true` 后再继续。双机各用本机回环与各自 worktree，严禁跨机复用实例 ID 或共用端口。
- **五步冒烟**：① 核查两个 asmdef `includePlatforms` 均仅有 `Editor`；② `stdio`（或本地 HTTP）连上且 `tools/list`（49 工具）可用；③ `set_active_instance` 传完整 `Name@hash`，在干净 `LinchuanCore4Chunk` 用 `manage_scene` / `manage_graphics` 核对层级与 `PCFlagship`；④ 创建 `_MCP_SmokeTest` 读 Transform `(0,0,0)` 后删除并恢复干净态（`isDirty=false`）；⑤ `read_console` 过滤 `error` 为 0，停止服务并核对 `git status --short`。
- **Player 隔离门禁**：`ClientBuild.Build()` 强制调用 `CheckPlayerIsolation()` 拦截源码、引用与构建产物中的 MCP 残留；Win64 构建后另核查 `Builds/Windows/Legendary_Data/Managed/` 无 MCP DLL。

---

## 5. 快速迭代期验证铁律、双机工具矩阵与构建验收

> **快速迭代期验证铁律（先做产品再优化 · Codex / Gemini 执行者必读）**：
> - 日常功能、地图与美术迭代**仅构建并验证 Win64 单端**（`./build.ps1 Win64`），彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线；
> - **明确禁止非主人明确要求优化时自发编写或运行 FPS / 显存 / 批次数（`≤ 1200`）/ `0 B GC` / GPU 分项耗时等基准压测套件**；
> - 日常验收仅看三项：**① Win64 编译 0 报错；② 运行无紫材质 / 崩溃 / 关键报错；③ 关键功能或视觉实拍目检**；
> - FPS（`≥ 90/120`）、批次数（`≤ 1200`）、显存（`≤ 3.5 GB` / `≤ 1.5 GB`）、`0 B GC` 与 WebGL `20 MB` 仅作**后期发布 / 专项性能优化参考指标**。

| 作业场景 | 首选通道 | 实测边界与关键纪律 |
| --- | --- | --- |
| 改 C# 算法、输入、单测、JSON 配置 | 普通文本编辑 | 零启动开销；编译与运行效果另验 |
| 只读探测工程版本与 UPM 包清单 | 官方 Unity CLI `1.4.0` `projects info` | 用完整路径调用 `unity.exe`；**禁装 `com.unity.pipeline`，暂不用 `script eval`** |
| 开着 Editor 读层级、调灯光/相机/材质/调试 | `CoplayDev/unity-mcp v10.4.0`（优先 `stdio`） | 49 工具；`set_active_instance` 必传完整 **`Name@hash`** 并验 `success=true`；4060 接入前独立跑五步冒烟 |
| 日常 Win64 单端构建 / 后期发布 WebGL | 指定 `Unity.exe -batchmode -quit -executeMethod` | 先关闭同工程 Editor；日常仅跑 `./build.ps1 Win64`（内含 `CheckPlayerIsolation`）；`./build.ps1 WebGL` 仅后期发布 / 发 Web Demo 时启用 |
| 1080p 真机功能与视觉目检 | batchmode 构建后启动图形 Player | 启动 `Legendary.exe` 传 `-screen-width 1920 -screen-height 1080 -screen-fullscreen 0`（如 `-combatBoard <空目录> -rigQA`、`capture-map.ps1`、`capture-combat.ps1`）；**日常不跑 FPS/显存/GC 基准压测** |

标准批处理构建命令（执行前先关闭同工程 Unity Editor；4060 如 Unity 路径不同须显式传 `-Unity` 参数）：

```powershell
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./game-unity-client/sync-assets.ps1
./game-unity-client/build.ps1 Win64
# 以下 WebGL 构建仅在后期发布 / 主人明确要求发 Web Demo 时启用：
# ./game-unity-client/build.ps1 WebGL
# 仅单查 WebGL Player 隔离边界（不替代完整构建）：
# <Unity.exe> -batchmode -quit -projectPath game-unity-client -buildTarget WebGL -executeMethod WuxiaGame.Editor.ClientBuild.CheckPlayerIsolation
# 仓库根卫生与格式门禁：
node scripts/check-repo-hygiene.mjs
git diff --check
```

交付汇报必须区分：**Win64 编译 0 报错 / 隔离检查通过 / 无紫材质、崩溃与关键报错 / Win64 1080p 关键功能或视觉实拍目检 / 未验项**——编译成功绝不等同于视觉通过。

### 5.1 实证优化闸口与 UI 真实视口/IME 验测

- **实证优化与减法优先闸口（仅主人明确要求优化时启用）**：日常迭代禁止自发跑基准压测；一旦主人下令专项性能优化，引入任何缓存、并发、池化或渲染优化前必先量基线并给出实测耗时/基数证据；历史未复现问题（如偶发低帧）严禁虚报涨幅；自研复杂结构出坑时优先删掉退回标准 Unity/URP 原语，不叠防御补丁；同一问题复审收敛最多 **2 轮**，不发散拉锯。
- **UI 真实视口几何与中文 IME 验测**：日常 UI/HUD 改动在 **1080p Win64 真实产物视口**核验几何边界、安全区、字号可读性与零裁切重叠（WebGL 视口仅发 Web Demo 时补测）；凡含文本输入控件，补测中文 IME（`compositionstart` / `compositionend`）确认不丢字、不误触快捷键。

---

## 6. 外部顶级开源 Unity Skills 精华吸收与兼容边界

本 Skill 已精读筛选以下头部开源仓库的工程精华，**100% 适配 `Unity 6000.0.30f1 LTS` 与 `EngineCore → WuxiaGame` 架构**，并明确吸收边界：

### 6.1 吸收自 `Unity-Technologies/skills`（Unity 官方，~1.4k★）
- **URP Volume 与 RenderGraph 渲染预算（源自 `urp-postprocessing` / `validate-urp-render-graph-renderer-feature`）**：后处理一律通过 URP Volume 框架与唯一参数源 `Looks.json` 驱动，禁止叠加冗余全屏 Pass；自定义 Renderer Feature 严格遵循 Unity 6 RenderGraph 路径并按 `PCFlagship` / `WebBalanced` 独立开关（如 `FlagshipRenderer` SSAO 走材质采样、建筑与浅色丝绸分轨控制）。
- **零 GC 热路径编码规范（源自 `project-auditor-fixes` / 运行时性能规范）**：`Update` / `LateUpdate` / `FixedUpdate` 及物理检测热路径**严禁**使用 `LINQ`、捕获变量的闭包 Lambda、每帧 `string` 拼接或会分配堆数组的 `Physics.Overlap*` / `RaycastAll`；一律使用预分配非分配缓冲（`SphereCastNonAlloc`、`OverlapCapsuleNonAlloc`）、`readonly struct`、对象池，以及静态缓存 `Shader.PropertyToID` / `Animator.StringToHash`。
- **Shader / ShaderGraph 变体与 SRP Batcher 规范（源自 `shader-graph-create-custom-node` / `optimize-web`）**：全部自定义 HLSL / ShaderGraph 材质必须保证 `CBUFFER_START(UnityPerMaterial)` 完整布局以命中 URP SRP Batcher；能用 `shader_feature_local` 绝不滥用全局 `multi_compile`，WebGL 构建配合 Shader Variant Stripping 防止包体和编译时间爆炸。
- **Addressables 引用计数防泄漏（源自 `manage-sprite-atlas` / `optimize-web`）**：凡调用 `Addressables.LoadAssetAsync` 必须持久保存 `AsyncOperationHandle`，在区块卸载或 `OnDestroy` 时**成对执行 `Addressables.Release(handle)`**；图集与外围资源坚持迟绑定按需加载，禁止在运行态高频调用 `Resources.UnloadUnusedAssets()` 导致卡顿。
- **uGUI / TextMeshPro 与 94.5% 留白极简 UI 规范（源自 `ui-ugui` / `optimize-text-mesh-pro`）**：按刷新频率动静分离 `Canvas` 避免整屏 Mesh Rebuild；非交互图标与背景全部关闭 `raycastTarget`；动态文本统一走 TextMeshPro 分级中文字库（常用 3500 字）并控制每帧字符重建。
- **严格排斥的不兼容边界**：**绝不引入任何依赖 `com.unity.pipeline` 的规则或 `unity command script eval` 自动化脚本**（6800 实测 `1.0.0～1.2.0` 在 `6000.0.30f1` 均报 `BuildProfile CS1061` 编译错）；不盲目照搬 `migrate-birp-to-urp` 或尚未启用的 `ui-uitk`（UI Toolkit）整套规范。

### 6.2 吸收自 `Besty0728/Unity-Skills`（社区热门，~1.9k★）
- **四步防呆闭环（前置读态校验 → 原子化变更 → 读回验证 → 失败自动回滚）**：通过 `CoplayDev/unity-mcp v10.4.0` 或 Editor 批处理修改场景/材质/资产前，先核验干净基线（`git status`、`Name@hash` 激活成功、`isDirty=false` 与根节点数）并优先走 `-DryRun`；批处理变更采用 `AssetDatabase.StartAssetEditing/StopAssetEditing` 或 `Undo` 分组保持原子性；改后立刻读回坐标/属性与 `read_console`（`error=0`），遇错立即终止并回退至干净基线，禁止留下半成品脏场景。
- **吸收边界**：仅吸收其事务化防呆思想并落地于已验证稳定的 `CoplayDev/unity-mcp v10.4.0` 与现有批处理脚本，**不额外引入第二套 REST 插件**，避免扩大依赖面与 Player 隔离风险。
