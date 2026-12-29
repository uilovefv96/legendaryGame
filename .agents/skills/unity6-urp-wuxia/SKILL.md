---
name: unity6-urp-wuxia
description: 在 Legendary Online 的唯一主力客户端 game-unity-client 中修改 Unity 6000.0.30f1 LTS + URP 17、EngineCore/WuxiaGame 程序集、方案 A 渲染与双视角、Addressables 12 块分包（WebGL 首包 ≤ 20 MB）、CoplayDev/unity-mcp v10.4.0 隔离，或执行 Win64/WebGL 双档构建与实机验收时必须使用本 Skill。
---

# unity6-urp-wuxia：Unity 6 主力客户端工程与双档构建规范

先读 [game-unity-client/README.md](../../../game-unity-client/README.md)、[3D自由高武客户端总体技术方案](../../../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md) 与 [Unity 6 URP 武侠视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md)。双机（4060 与 6800）统一使用 **Unity `6000.0.30f1 LTS`** + URP `17.0.3` + Addressables `2.3.16`。开工前核对 `origin/main` 基线、`.unity`/`.asset` 写权及未提交现场，防止 Editor 自动改写的无关 `ProjectSettings` 混入交付。

---

## 1. 程序集单向依赖与 Player 绝对隔离（硬红线）

- **两层单向架构**：
  - `Assets/EngineCore/`（`EngineCore.asmdef`）：通用相机、分块流送、地形高度、Humanoid 换装与弹簧骨、动作时钟、气候、HUD 接口；**严禁反向引用 `WuxiaGame`、`Unity.Addressables`、`WuxiaNet` 或任何 Editor/MCP 程序集**；
  - `Assets/WuxiaGame/`（`WuxiaGame.asmdef`）：临川 12 块立体主城、五角演武、青锋三式、方案 A 着色器与 `InkHud`，单向引用 `EngineCore`；
  - `Assets/WuxiaGame/Editor/`（`WuxiaGame.Editor.asmdef`，`includePlatforms: ["Editor"]`）：资产准备、Addressables 配置与构建门禁。
- **离线表现与服务端权威边界**：离线演武的本地接触窗、顿帧与前冲仅作表现验证，联网（未来 `WuxiaNet`）只提交操作意图，位置/命中/伤害/奖励由服务端裁决。

---

## 2. 方案 A 视觉锁定、双档零妥协与双视角约束

- **默认美术基线**：锁定 **方案 A「清雅水墨天刀」（`TiandaoInk`）**（冷雅青灰、暖金晨雾、柔和肤色边缘光，参数源 `Assets/WuxiaGame/Resources/Looks.json`）；方案 B/C 仅作对照参考。
- **PC 旗舰零妥协原则**：
  - `URP_PC_Ultra`（`PCFlagship.asset`）：保留 Forward+、4096 四级联阴影（82 m）、最近 6 盏重点灯 512 软阴影、512 px 平面水反射、全分辨率 SSAO（`FlagshipRenderer.asset`）、HDR 4× MSAA 与 ACES Bloom。**严禁为了迁就 WebGL 或低配端降低 PC 旗舰档参数**；
  - `URP_WebGL_Medium`（`WebBalanced.asset`）：独立限制最近 6 盏无阴影灯、程序水纹替代镜像、无 SSAO、DXT1/DXT5 Crunched 贴图与中等网格压缩。
- **双视角演进约束**：默认方向为 **自由 3D 第三人称**（右键 360° 环绕 + 滚轮平滑缩放至面部特写 + 球形防穿墙弹簧臂 + 水墨天空盒与远山云海 + 轻功腾空视野，桌面与 WebGL 统一采用非 PointerLock 拖拽避免浏览器卡顿）**+ 一键切 2.5D 兼容视角**（保留 `OcclusionCutaway` 有序抖动遮挡透视）。

---

## 3. 临川 12 块主城与 Addressables 首包 ≤ 20 MB 门禁

- **临川 12 块空间布局**：北排 `A07/06/05/10`、中排 `A08/04/03/11`、南排 `A09/02/01/12`，三条运河、八座拱桥、`[-92, 68]` m 边界、101 盏灯；流送半径 PC `42/50 m`、WebGL `38/46 m`（`ChunkStreamManager` 每帧限流 1 块，代次令牌防折返竞态）。
- **Addressables 分组铁律（`CityBundles.cs`）**：
  - `PC_Local`：本地打包，含 `PC_Studio_Only`；
  - `WebGL_Remote`：`Bootstrap_Core`（A03 首发八原型、地表、材质）+ `Bootstrap_Hero_Default`（月白男侠 + 共用 11 动作）进首屏；`Remote_City_Outer` 与 `Remote_Heroes` 按原型/角色独立远端加载。
- **WebGL 首包硬门禁**：`ClientBuild.cs` 强制校核 `WEBGL_INITIAL_BYTES ≤ 20,000,000` 字节（12 块主城实测 **18.323 MB**），同步输出 `.bundle.gz` 供同源服务器以 `Content-Encoding: gzip` 回传。任何新加资源不得把首包顶破 20 MB。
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

## 5. 双机实战工具选择矩阵与标准构建验收

| 作业场景 | 首选通道 | 实测边界与关键纪律 |
| --- | --- | --- |
| 改 C# 算法、输入、单测、JSON 配置 | 普通文本编辑 | 零启动开销；编译与运行效果另验 |
| 只读探测工程版本与 UPM 包清单 | 官方 Unity CLI `1.4.0` `projects info` | 用完整路径调用 `unity.exe`；**禁装 `com.unity.pipeline`，暂不用 `script eval`** |
| 开着 Editor 读层级、调灯光/相机/材质/调试 | `CoplayDev/unity-mcp v10.4.0`（优先 `stdio`） | 49 工具；`set_active_instance` 必传完整 **`Name@hash`** 并验 `success=true`；4060 接入前独立跑五步冒烟 |
| 可重复导入、CI、Addressables、Win64/WebGL 全构建 | 指定 `Unity.exe -batchmode -quit -executeMethod` | 先关闭同工程 Editor；调用 `./build.ps1 Win64` / `./build.ps1 WebGL`（内含 `CheckPlayerIsolation`、`BuildPlayerContent` 与首包 ≤ 20 MB 校验） |
| 1080p 真机视觉与帧率回归 | batchmode 构建后启动图形 Player | 启动 `Legendary.exe` 传 `-screen-width 1920 -screen-height 1080 -screen-fullscreen 0`（如 `-combatBoard <空目录> -rigQA`、`capture-map.ps1`、`capture-combat.ps1`） |

标准批处理构建命令（执行前先关闭同工程 Unity Editor；4060 如 Unity 路径不同须显式传 `-Unity` 参数）：

```powershell
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./game-unity-client/sync-assets.ps1
./game-unity-client/build.ps1 Win64
# 涉及 WebGL、Addressables 或共用 Shader/渲染时必跑：
./game-unity-client/build.ps1 WebGL
# 仅单查 WebGL Player 隔离边界（不替代完整构建）：
# <Unity.exe> -batchmode -quit -projectPath game-unity-client -buildTarget WebGL -executeMethod WuxiaGame.Editor.ClientBuild.CheckPlayerIsolation
# 仓库根卫生与格式门禁：
node scripts/check-repo-hygiene.mjs
git diff --check
```

交付汇报必须区分：**编译通过 / 隔离检查通过 / Win64 1080p 实拍（`capture-map.ps1`、`capture-combat.ps1`）/ WebGL 冷启首包字节数（`capture-webgl.cjs`）/ 未验项**——编译成功绝不等同于视觉通过。
