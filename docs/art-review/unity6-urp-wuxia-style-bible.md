# Unity 6 URP 武侠视觉圣经

**已由主人于 2026-12-29 正式拍板锁定：方案 A「清雅水墨天刀」作为全项目默认 Unity 6 URP 美术基线，并按 [ADR-011](../02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 正式升级为「中大型 3D 自由视角高武时代武侠游戏」（默认自由 3D 第三人称 + 一键切 2.5D 兼容视角；PC `URP_PC_Ultra` 为唯一画质标杆，绝不为 WebGL 降配 PC）。**

后续地图（含水墨天空盒、远山云海与建筑四面立面）、人物（含浅色下摆 AO 洁面校准）统一采用 `TiandaoInk`：冷雅青灰、暖金晨雾、柔和肤色边缘光。B、C 保留作对照参考。

评审板在 6800 本机 `D:\develop\experiments\overnight-20261229\phase1-style-lookdev\style-lookdev-board.jpg`，1800×1131，242,049 字节。每行同一套双侠、临川 A03 同一落点，依次为晴天远景、晴天半身、细雨灯下。先看远景的道路与角色分离，再看发丝、脸颊和白袍，最后看雨幕是否遮住轮廓。原始 PNG、每套额外雪景与 `player.log` 同目录，均不入 Git。

## 三套方向

参数源：[风格配方](../../game-unity-client/Assets/WuxiaGame/Resources/Looks.json)、[角色 Shader](../../game-unity-client/Assets/WuxiaGame/Resources/Silk.shader)、[街景 Shader](../../game-unity-client/Assets/WuxiaGame/Resources/Courtyard.shader)。以下角度为相对街面的主光俯角与水平旋转；强度为 Unity 参数。

| 方案 | 主光 / 天空补光 / 灯强度 | ACES 后处理：Bloom / 曝光 EV / 对比 / 饱和 | 人物与环境 |
| --- | --- | --- | --- |
| A 清雅水墨天刀 `TiandaoInk` | `#FFDEAC` 1.8，32° / −54°；`#B8DFE8`；1.1 | 0.46 / +0.05 / −8 / −22 | 青灰瓦石、浅青远雾，发丝与肩线用视角边缘光，皮肤色域增加微暖补光。注意白袍与灰墙的亮度分离。 |
| B 次世代写实江湖 `RealisticJianghu` | `#FFC079` 2.7，26° / 65°；`#637A99`；3.6 | 0.43 / −0.12 / +13 / +8 | 角色走 URP PBR、法线和金属光滑度贴图，保留逆光冷侧。深檐、两盏橙光、斜光带、湿石碎光形成冷暖对比，注意背光侧眼部。 |
| C 国风轻渲染 `CelWuxia` | `#FFE4AA` 1.65，47° / −28°；`#FFD6BF`；1.6 | 0.18 / +0.16 / +7 / +22 | 半兰伯特明暗以 0.35–0.44、0.68–0.76 两个软阈值分三阶；肤色保护、轮廓压墨，暖色建筑保留纹理。 |

## 天气与空间

- 晴：按 [A03 元数据](../../game-web-client/visual-a01/regions/city-a03/region.meta.json) 拼接 `scene`，湿润系数 A/B/C 为 0.02/0.38/0.01。线性雾起点 17 m，终点为 `17 + 1 / veil`，三套 `veil` 为 0.029/0.008/0.022，雾色分别为 `#90C6CF`、`#5D7C98`、`#FFCEA9`。
- 细雨：晴景加拉伸粒子，发射率 3200/s、速度 9 m/s、寿命 0.67 s；主光 ×0.46，环境 ×0.73，灯强 ×1.35，曝光 −0.35 EV，雾系数 +0.015。湿润系数 1，灯柱石材光滑度 0.91。
- 飘雪：切换 `snowScene`，95/s、1 m/s、寿命 6 s；主光 ×0.7，冷色滤镜，雾系数 +0.03。晴、雪共用投影。
- 地图相机读取[世界契约](../../tools/map-pipeline/world-contract.json)的正交 45° / 45°、57.6 px/m；10° 特写与 24° 天气镜头仅限评审。底图仍为烘焙切片；双侠、剑、石座、灯柱、灯罩、檐口是实时几何。地面按灯位投影模拟碎反光，斜光带为着色近似，未做全场景平面反射或体积散射。
- 53 骨候选模型的肩腕姿态按骨名计算。仅对本地预览 FBX 修正手掌与袖口权重，母版不变。当前是放松持剑轮廓样板，手指抓握、关节极限和正式换装仍需独立验收。

## 画质分档与实测

[平台映射](../../game-unity-client/ProjectSettings/QualitySettings.asset)分别选择 [PCFlagship](../../game-unity-client/Assets/WuxiaGame/Data/PCFlagship.asset) 和 [WebBalanced](../../game-unity-client/Assets/WuxiaGame/Data/WebBalanced.asset)。两端共用 HLSL、天气逻辑、ACES 与 Bloom，浏览器预算独立，不回调 PC 参数。

| 档位 | 阴影与接触细节 | 画面处理 |
| --- | --- | --- |
| Windows 旗舰 | 主光 4096、四级联、42 m、高质量软阴影；[独立 Renderer](../../game-unity-client/Assets/WuxiaGame/Data/FlagshipRenderer.asset) 全分辨率 SSAO，12 采样、半径 0.18、强度 1.45 | HDR、4× MSAA、高质量 Bloom 过滤、完整湿润和灯光 |
| WebGL 均衡 | 主光 1024、单级、34 m、无 SSAO | HDR、1×、普通 Bloom 过滤；共用角色三阶色带、雨雪和灯影 |

2026-12-29，Unity 6000.0.30f1，Windows 独立端、RX 6800、D3D11、1920×1080、PCFlagship。关闭垂直同步，逐格预热 1.5 秒后按实际帧数 / 实际秒数计时约 3 秒，采样结束再编码截图。数字为离线双人样板平均 FPS，不代表联机多人、整城流送或显示器刷新率。

| 方案 | 远景 | 特写 | 雨景 |
| --- | ---: | ---: | ---: |
| A | 873.56 | 803.93 | 879.61 |
| B | 903.64 | 759.45 | 866.60 |
| C | 905.76 | 783.49 | 892.89 |

[构建与复拍](../../game-unity-client/README.md)。本轮发现首版手指拉伸、B 檐下偏暗；修正预览蒙皮并收敛灯光后按同一流程复拍。最终九格与三张雪景均为 1080p，缩略帧未检出异常洋红像素，双侠头饰、脸部完整，远景和雨景可见双脚。评审板只做等比缩放、标注和 JPEG 编码。

## WebGL 兼容性复核

同版 WebGL 构建成功。6800 本机 Chrome WebGL 2（默认 960×600 画布）日志确认使用 `WebBalanced`；依次按 `1/2/3` 比较三套晴景，`T` 切雨、`V` 切特写、`T` 切雪。六张画布截图均正常渲染双侠与场景，未见粉材质或黑屏，证据为上述目录的 `web-proof.jpg`、`web.log`。未验证其他浏览器、移动设备或 WebGL 1080p 性能。

仍需处理：浏览器默认字体缺少中文 HUD 字形，正式版本需接入可分发的中文字库；Chrome 有 `getInternalformatParameter` 提示和 Unity 内置 `Hidden/CoreSRP/CoreCopy`、`Hidden/Universal/HDRDebugView` 不支持日志。本次自定义 `Linchuan/Silk` 与 `Linchuan/Courtyard` 均有可见输出，不能据此判定所有后处理路径跨设备无误。

## 阶段 3 · 四区主城复测

[主城场景与复拍方法](../../game-unity-client/README.md) 已独立于上述演武棚。桌面档改用 Forward+ 和 82 米主光阴影距离，五盏重点灯采用 512 像素软阴影，水面另开 512 像素镜像相机。WebBalanced 按角色距离选最近六灯，不建镜像相机。主城采用有序抖动透视，仍保留屋檐投影。两条运河为样板折线，未替代全城地图契约。

RX 6800、1920×1080、PCFlagship 实测：全景 161.80、晴街 192.53、雨街 183.58、雪桥 216.92、遮挡关闭／开启 203.88／191.35、跨区步行 251.39 FPS，进程专用显存采样峰值 339 MiB。双桥拱顶 1.070／1.350 米；远端卸载两区，回中心恢复四区。仅为本机离线样板短测，不作多人城镇容量结论。

阶段 1 的 HUD 缺字已通过嵌入 Noto Sans SC 子集修复。Chrome WebGL 2、960×600 实测 A/B/C 与晴雨雪切换，截图可读“临川 · 河西广场”和青锋三式；其余区名通过字体字符表检查。上述两项 Unity 内置 Shader 不支持日志及格式查询警告仍存在。证据目录为 `D:\develop\experiments\overnight-20261229\phase3-linchuan-map`，含 `linchuan-unity-map-board.jpg`、`map.log`、`web-hud.png` 与 `web.log`。

## 阶段 2B / 4 · 主城演武

WASD 移动，空格或左键连续出招（起云 → 流风 → 归雪），Shift 闪避，J 轻功，按住右键格挡；F1/F2/F3/F4 依次换月白男侠、月白女侠、红黑男侠、青墨女侠；1/2/3 切风格，R/T/Y 切晴、雨、雪，N 切昼夜。在 `game-unity-client/` 设置 `$env:LEGENDARY_ASSETS_ROOT` 指向资产库，运行 `./sync-assets.ps1`、`./build.ps1 Win64`、`./build.ps1 WebGL`。Windows 用 `./capture-combat.ps1` 复拍。[客户端说明](../../game-unity-client/README.md) 列出依赖、帧窗与测试口径。

桌面旗舰档（URP_PC_Ultra）沿用 `PCFlagship`，WebGL 均衡档（URP_WebGL_Medium）沿用 `WebBalanced`。五套角色共用 Shared 控制器与 11 段动捕，展示用接触窗不代替服务端裁决。手腕在待机和移动时校正剑轴，剑尖主色和金边分轨采样，换人和切招时清轨。

RX 6800 Windows 独立端 1920×1080：雪景四区 36 灯下三轮连招平均 222.27 FPS；整个抓拍进程的专用显存采样峰值 431 MiB。三式命中帧 23.3、21.8、28.1，双边顿帧 45、55、75 毫秒。12 格原图包含四名主角与刺客同时演示相同招式；对峙横幅使用运河岸边机位，不代表默认游戏视距。两张评审图均只缩放、排版和 JPEG 编码。未做联网、多人同屏容量或全动作逐帧布料碰撞验收。

Chrome WebGL 2（960×600）实测四套主角热切换、风格、天气、轻功、格挡和连招，三式分别在 23.2 / 22.1 / 28.3 帧触发反馈。14 张画布无黑屏和异常洋红，中文 HUD 清晰。早期未拆包版三个 gzip 文件共 99,491,535 字节；内置 CoreCopy、HDRDebugView 兼容性提示仍在。证据见 6800 的 `overnight-20261229/phase2b-combat` 与 `phase4-final` 目录。

## 阶段 5 · 临川完整 12 块立体主城与 Addressables 首包瘦身（`1df12fe`）

2026-12-29 在基线 `1df12fe` 完成临川 12 块（北排 `A07/06/05/10`、中排 `A08/04/03/11`、南排 `A09/02/01/12`；三条运河、八座拱桥、`[-92, 68]` m 边界、101 盏灯）立体主城扩展与 Addressables 远程分包（`Bootstrap_Core` + `Bootstrap_Hero_Default` 本地首屏；`Remote_City_Outer` + `Remote_Heroes` 按需加载）：

- **WebGL 首包实测压缩至 18.323 MB**（硬门禁 `≤ 20,000,000` 字节，见 `ClientBuild.cs` `WEBGL_INITIAL_BYTES` 与 `capture-webgl.cjs` 零缓存实测）；
- **下一步 M1 视觉演进重点**：按 [3D自由高武客户端总体技术方案](../02-技术架构与协议/3D自由高武客户端总体技术方案.md) 落地自由 3D 相机、水墨天空盒与远山云海、四面建筑与 LOD0/1/2，并完成浅色长袍下摆 AO 贴图洁面复修（见技术债 TD-02 / TD-03 / TD-04）。
