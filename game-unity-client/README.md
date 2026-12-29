# Legendary Online · Unity 6 主力客户端

> **唯一主力客户端（[ADR-011](../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)）**：面向长期迭代的**中大型 3D 自由视角高武时代武侠游戏**。系统架构蓝图见 [3D自由高武客户端总体技术方案](../docs/02-技术架构与协议/3D自由高武客户端总体技术方案.md)，新老边界与技术债见 [新老兼容边界与技术债台账](../docs/02-技术架构与协议/新老兼容边界与技术债台账.md)，4 大配套 Skills：[unity6-urp-wuxia](../.agents/skills/unity6-urp-wuxia/SKILL.md) · [wuxia-3d-world-pipeline](../.agents/skills/wuxia-3d-world-pipeline/SKILL.md) · [wuxia-character-and-combat](../.agents/skills/wuxia-character-and-combat/SKILL.md) · [dual-machine-unity-ops](../.agents/skills/dual-machine-unity-ops/SKILL.md)。

使用 Unity **6000.0.30f1 LTS** + URP 17（4060 与 6800 双机均已同版安装并激活 Personal 许可）。Windows 与 WebGL 默认进入 [LinchuanCore4Chunk](Assets/WuxiaGame/Scenes/LinchuanCore4Chunk.unity)，Windows 加 `-studio` 可回到 [LinchuanA03](Assets/WuxiaGame/Scenes/LinchuanA03.unity) 双侠演武棚。两者均为离线样板，尚未接入服务端。旧 Unity 2D TCP 壳仅在 Git 历史中保留，不运行旧版协议生成脚本。

- `Assets/EngineCore`：通用相机、分块与高度采样、移动和 Humanoid 挂点、动作时钟、特效、HUD 接口。禁止引用业务程序集。
- `Assets/WuxiaGame`：场景、世界和双侠配方、青锋三式、演武与 HUD。业务运行程序集引用 `EngineCore`、Addressables 和输入系统；`Editor` 单独编译，负责 URP 资源和构建。

## 6800 本地启动

在本目录执行，需 Node.js、Sharp（在 `D:\develop\legendary-tools` 安装，或用 `NODE_PATH` 指向安装目录）、Blender 4.5（在 PATH 中提供 `blender` 或设 `BLENDER_EXE`）、对应 Unity 平台模块。先关闭编辑器再批处理。

```powershell
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./sync-assets.ps1
```

同步脚本依据 [世界契约](../tools/map-pipeline/world-contract.json) 和 [A03 元数据](../game-web-client/visual-a01/regions/city-a03/region.meta.json) 校验雪景切片。贴图来自资产根下 `work/tiandao-original-v1/converted/hero_tiandao_{male,female}_{0,1,2}.png`，带骨 `male.fbx`、`female.fbx` 优先取同级 `rigged/`，缺失时取 `-RigRoot`（默认 `D:\develop\experiments\three-way-tiandao-compare`）。双侠为本地预览候选，使用命名骨骼演武；正式换装、重定向和发布许可另验。副本及派生材质仅留在忽略的 `Assets/WuxiaGame/Art/Local/`，不提交母版；入库运行资产单件 ≤ 1.8 MB。

用 Unity 打开本目录，执行 `Legendary → Prepare Local Art`，打开场景后 Play。临川默认自由第三人称，按住右键拖动转镜、滚轮缩放、V 切换经典俯视；WASD 按镜头朝向移动，空格或左键连续出招（起云 → 流风 → 归雪），Shift 闪避，J 轻功，按住 F 格挡；F1/F2/F3/F4 依次换月白男侠、月白女侠、红黑男侠、青墨女侠；1/2/3 切风格，R/T/Y 切晴、雨、雪，N 切昼夜。批处理会自动同步并准备材质：

```powershell
./build.ps1 Win64
# 以下 WebGL 构建仅在后期发布 / 主人明确要求发 Web Demo 时启用（日常已取消）：
# ./build.ps1 WebGL
```

> **快速迭代期验证铁律（先做产品再优化）**：日常功能、地图与美术迭代**仅构建并验证 Win64 单端**（① 编译 0 报错；② 运行无紫材质 / 崩溃 / 关键报错；③ 关键功能或视觉实拍目检）。**彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线**，且**非主人明确要求优化时禁止自发编写或运行 FPS / 显存 / 批次数（`≤ 1200`）/ `0 B GC` / GPU 分项耗时基准压测**。下文 `-bench` 与 WebGL 首包指标保留供后期发布 / 专项性能优化轮次参考。

输出为 `Builds/Windows/Legendary.exe`（及发布时按需生成的 `Builds/WebGL/`），日志为 `%TEMP%\Linchuan-{Win64,WebGL}.log`。以下 Windows 演武棚 `-bench` 离线探针（预热 4 秒后统计 10 秒无垂直同步平均 FPS）**仅在主人明确要求性能压测时启用**：

```powershell
./Builds/Windows/Legendary.exe -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 -bench -logFile "$env:TEMP\Linchuan-player.log"
```

## Unity MCP 与 Player 隔离

按 [unity6-urp-wuxia](../.agents/skills/unity6-urp-wuxia/SKILL.md) 执行。双机统一使用 6000.0.30f1；[manifest](Packages/manifest.json) 锁 `CoplayDev/unity-mcp#v10.4.0`，配套提交 UPM 锁文件。6800 已有 Python 3.11.6 和 uv 0.12.23。以下在本目录、同步资产后执行：

```powershell
$unity = 'D:\develop\Unity\Editors\6000.0.30f1\Editor\Unity.exe'
$log = "$env:TEMP\unity-mcp-check.log"
$job = Start-Process $unity -WindowStyle Hidden -Wait -PassThru -ArgumentList "-batchmode -quit -projectPath `"$PWD`" -logFile `"$log`""
if ($job.ExitCode -ne 0 -or (Select-String -Path $log -Pattern 'error CS')) { throw $log }
Get-ChildItem Library/PackageCache/com.coplaydev.unity-mcp* -Recurse -Filter *.asmdef |
    ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json | Select-Object name,includePlatforms }
$env:UNITY_MCP_TELEMETRY_ENABLED = 'false'
uvx --from mcpforunityserver==10.4.0 mcp-for-unity --transport http --http-url http://127.0.0.1:8080
```

1. 检查编译退出码和日志；`MCPForUnity.Editor` 与 `MCPForUnity.Runtime` 的 `includePlatforms` 均须只有 `Editor`。
2. 保留服务终端，在 Unity 的 MCP for Unity 面板连接本地 HTTP；客户端仅连 `http://127.0.0.1:8080/mcp`，确认 Connected、`tools/list` 可用。只开放所需工具，不提交本机客户端配置。
3. 选准实例，打开干净的 `LinchuanCore4Chunk`，用 `manage_scene` 的 `get_active`、`get_hierarchy` 和 `manage_graphics` 的 `pipeline_get_info` 核对层级及当前 URP 资产（PC 为 `PCFlagship`）。
4. 用 `manage_gameobject` 创建 `_MCP_SmokeTest`，按返回 ID 读取 `mcpforunity://scene/gameobject/{id}/component/Transform` 的世界坐标 `(0,0,0)`，按 ID 删除。删除后仍可能标脏；仅在确认起始干净、无其他编辑时放弃本次临时修改重开，复读 `isDirty=false` 与原根节点数。
5. `read_console` 过滤 `error` 应为 0；停止会话与本机服务，检查 `git status --short`。`ClientBuild.Build` 会检查目标 Player 程序集、引用、源文件与构建清单。可用 `-buildTarget WebGL -executeMethod WuxiaGame.Editor.ClientBuild.CheckPlayerIsolation` 单查编译边界；该项不替代完整 WebGL 构建。Windows 另查 `Builds/Windows/Legendary_Data/Managed` 无 MCP 程序集。

## 风格评审

默认采用方案 A「清雅水墨天刀」（`TiandaoInk`），B/C 供对照。参见[视觉圣经](../docs/art-review/unity6-urp-wuxia-style-bible.md)。数字键 `1/2/3` 切换 A/B/C，演武棚中 `T` 轮换晴、雨、雪， `V` 轮换远景、特写、天气机位。演武棚独立端也可指定 `-stylePreset A|B|C`、`-weather clear|rain|snow`、`-cameraShot wide|closeup|weather`。

```powershell
./build.ps1 Win64
./Builds/Windows/Legendary.exe -studio -stylePreset B -weather rain -cameraShot weather
```

关闭手动预览窗口后执行 `./capture-styles.ps1`。需 Python 3.11、Pillow 12.2 和微软雅黑，自动启动 PC 旗舰档，逐格实拍并检查，默认输出到 `D:\develop\experiments\overnight-20261229\phase1-style-lookdev`，可用 `-Output` 指定其他目录。采样期间保持窗口可见且不操作键盘。`./build.ps1 WebGL` 使用单独的 Web Balanced 配置。

## 临川十二区样板

[同步入口](CityPipeline/sync.cjs) 取 [城市总图](../tools/map-pipeline/recipes/city-atlas.json) 的中心差值，以 A03 为原点，X/Z 单位为米。A01 为 (17.778, −17.778)，A04 为 (−25.142, −25.142)，A02 为 (−7.364, −42.919)。A05/A06 复用区域元数据，A07–A12 由配方沿相同基向量扩展，北、中、南三排依次为 A07/06/05/10、A08/04/03/11、A09/02/01/12。地形和碰撞常驻，三条运河与八座桥共用 `[-92,68]` 米边界。PC 在 42/50 米、WebGL 在 38/46 米范围内按距离载入与释放；最后一个使用原型的区块卸载后释放对应网格。离线样板的移动不代表联网裁决。

`build.ps1` 先从资产库恢复角色导入元数据，再按目标平台生成 Addressables 组和 Player。切换平台请完整执行该脚本。旧版缓存 `Assets/WuxiaGame/Art/Resources/Local` 若存在，先移出 Assets，避免重复 GUID。`PC_Local` 仅用本地包，含旧演武棚。`WebGL_Remote` 的 Bootstrap_Core 和 Bootstrap_Hero_Default 包含 A03 八种原型、地表、月白男侠和共用动作；Remote_Heroes 与 Remote_City_Outer 分别按人和原型独立加载。地名和碰撞留在首屏，F1–F4 加载中保持原角色可操作。WebGL 仅使用浏览器档贴图、网格和动作压缩，省去表情形变。

在本目录运行 `node serve-webgl.cjs 8090`（**仅后期发布 / 发 Web Demo 时启用**），打开 `http://127.0.0.1:8090/`。部署时完整保留 `Builds/WebGL` 内目录，同源提供 `ServerData/WebGL`；首屏 `.bundle` 请求返回相邻 `.bundle.gz` 并设置 `Content-Encoding: gzip`，`.wasm.gz` 类型为 `application/wasm`。构建脚本中的首屏 20,000,000 字节门禁作为**后期发布 / 发 Web Demo 参考指标**（日常迭代已取消）；启用时由 Chrome 清缓存统计至控制台 `READY A03` 的实际传输量。

复测需安装 `game-web-client` 的 Playwright 依赖和本机 Chrome。在本目录运行 `node capture-webgl.cjs D:/develop/experiments/overnight-20261229/item20-12chunk`，先冷启、切装和按 S 跨区预载湖心亭，再用仅限本机的 `?districtQA` 入口逐区取景。`initial.json` 保存逐请求响应体和传输量。随后 `./capture-map.ps1 -Output D:/develop/experiments/overnight-20261229/item20-12chunk` 在同一目录生成六格图板。

- 首次同步用 [Blender 导出器](CityPipeline/export-kit.py) 复用建筑套件，再从资产根的 `environments/polyhaven/registry.json` 读取九套 1K 材质。修改套件或建筑配方会重新导出。道路来自区域配方；[水道、桥和灯光参数](CityPipeline/core.json) 供样板复拍，不改共享地图契约。水面与禁行区共用岸线，接桥坡道和通行高度共用正弦拱形。
- `1/2/3` 选风格，`R/T/Y` 选天气，`N` 切昼夜。PC 用 Forward+、101 盏点灯（全景）、最近六盏重点灯软阴影和 512 像素平面反射；WebGL 最多启用最近六灯，以水纹替代镜像相机。屋檐、古树和竹林以屏幕空间有序抖动透出角色。
- 两端共用内嵌 Noto Sans SC Medium 子集（66,432 字节，见 [OFL 许可](Assets/WuxiaGame/Resources/LinchuanHUD-OFL.txt)），覆盖区名、青锋三式和操作提示。增加新文案时需同步补字。
- Windows 构建后执行 `./capture-map.ps1`，保持窗口可见，依赖同上。默认在 `D:\develop\experiments\overnight-20261229\phase3-linchuan-map` 输出原图、日志和 `linchuan-12chunk-board.jpg`。全景后跳到远区再回中心检查卸载和回载；每桥沿中线采样 256 步并检查桥侧禁行。静态机位预热 1 秒、采样 2 秒，步行按 A01 至 A03 实际路段计时。显存为 Windows 计数器按播放器 PID 采样的专用显存峰值，不是整卡显存占用。

## 主城演武与复拍

角色改前、改后分别指定不同的空目录，在可见窗口运行下列命令。`-rigQA` 配合 `-combatBoard` 在方案 A 固定相位拍摄五人同框、跨步、格挡、流风与右手近景。核对日志五行 `bones=55 states=11`，检查 26 张非空原帧。布料、手指穿插仍须目检。

```powershell
$out = New-Item -Type Directory -Path "$env:TEMP\rig-$(Get-Date -Format yyyyMMdd-HHmmss)"
./Builds/Windows/Legendary.exe -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 -combatBoard $out.FullName -rigQA -logFile "$out\player.log"
```

[角色与招式同步](sync-combat.cjs) 读取资产库 `work/tiandao-humanoid-rigged-v1/` 下五个角色目录、`animations/` 内 11 段 FBX 和 `moveset-manifest.json`。保留已验 Humanoid 导入元数据、三套材质通道及引用，输出到忽略的 `Local/Combat/`。`Legendary → Prepare Local Art` 会检查 Avatar、`Socket_Weapon_R` 和动作类型，并按源片长度与设计时长的比例生成唯一的 `Shared.controller`。旧演武棚仍单独使用双侠候选。

- 主城按 60 Hz 帧表演算，起云、流风、归雪的接触窗口为 19–28、18–26、22–35 帧；前两式可预输入下一式。原地动作与水平前冲曲线分离，走、闪、击退共用桥面高度与河岸阻挡。双方顿帧分别为 45、55、75 毫秒（末式从 85 毫秒限幅）。仅模拟离线演武，无服务端伤害或奖励。
- 距离超过 6 米时刺客返回广场巡逻，进入警戒圈后接近、出剑或格挡。热切换继承状态进度与根坐标。四套主角与刺客共享 11 根次级骨、眨眼与皱眉驱动，青金或朱红拖尾绑定剑尖。弹簧限幅并非全身布料碰撞模拟。
- Windows 执行 `./capture-combat.ps1`，需 Pillow 与微软雅黑。默认在 `D:\develop\experiments\overnight-20261229` 的 `phase2b-combat` 写入动作板、原始帧、日志和显存峰值，在 `phase4-final` 写入横幅。测帧段为 1080p 关闭垂直同步、主城雪景固定跟随镜头、三轮连续三式，不含截图编码时间。预览版直接双击 `playable-preview-win64\Legendary.exe`，保留同目录运行库。
