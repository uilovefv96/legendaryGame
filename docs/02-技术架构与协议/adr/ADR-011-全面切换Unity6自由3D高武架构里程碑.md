# ADR-011：全面切换 Unity 6 自由 3D 高武时代武侠架构里程碑

- **日期**：2026-12-29
- **状态**：已采纳并生效（主人正式拍板锁定）
- **决策记录维护人**：4060（`skyler` · 传奇大管家）
- **基线提交**：`1df12fe`（`origin/main`）
- **替代关系**：正式替代 [ADR-008（客户端主线切换为 Web）](ADR-008-客户端主线切换为Web.md) 与 [ADR-009（Web 客户端收口为纯 Three.js 单引擎 2.5D）](ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)；在 [ADR-010（双机协作收口与资产同步决策规范）](ADR-010-双机协作收口与资产同步决策规范.md) 的防撞车铁律与三层单一真源底座上，正式升级双机同版 Unity 6000.0.30f1 LTS 协同模式。

---

## 1. 背景与架构演进脉络

Legendary Online 的客户端技术路线经历了四次务实演进，每一步均基于真实实机验证结果决策：

1. **阶段一 · Unity 2D TCP 壳（`game-client/`，已归档于 Git 历史）**：验证了 C# Protobuf 与 Java Netty 14 字节帧通信，但 2D 表现上限受限。
2. **阶段二 · Web PixiJS + Three.js 双画布（[ADR-008](ADR-008-客户端主线切换为Web.md)）**：打通 Netty WebSocket（`9001/ws`）与浏览器即开即玩，但暴露前后遮挡无解与双上下文割裂问题。
3. **阶段三 · 纯 Three.js 单引擎 2.5D 锁视角（[ADR-009](ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)，`game-web-client/`）**：完成了 12 块晴雪切片、20 人市井生态与离线工作台原型，但面对“长期迭代的中大型 3D 自由视角高武武侠”愿景时，Three.js 在大型立体场景光影（Forward+ 多光源软阴影、平面水反射、SSAO）、成熟 Humanoid 动画重定向/Avatar Mask、Addressables 热更分包、桌面旗舰画质上限及多端工程管线上的自研维护成本陡增。
4. **阶段四 · 同资产跨引擎实测与 Unity 6 垂直突破（2026-12-29，`e02ad90` → `76c71e6` → `1df12fe`）**：
   - 在 Godot 4.4 与 Unity 6000.0.30f1 LTS (URP 17) 的工程成熟度、WebGL/桌面双端实机能力、Humanoid 55 骨重定向生态、Addressables 首包裁剪及 AI 实时编排工具链（`CoplayDev/unity-mcp#v10.4.0`）综合对比与实机验证后，**Unity 6 URP 垂直样板在 24 小时内连续达成四项硬指标**：
     - **方案 A「清雅水墨天刀」定型**：RX 6800 1080p `PCFlagship` 双侠演武 803～879 FPS，四区主城 161.80～251.39 FPS（专用显存峰值 339 MiB），四区雪景 36 灯三轮连招 222.27 FPS（专用显存峰值 431 MiB）；
     - **五角 55 骨 Humanoid 共享演武闭环**：4 主角 + 1 刺客共享 `Shared.controller`（11 状态、60 Hz 接触窗、45/55/75 ms 双边顿帧、6 标准挂点 + 11 次级弹簧骨）；
     - **临川完整 12 块立体主城 + Addressables 首包压缩**：`A01～A12` 三运河八拱桥 `[-92, 68]` m 立体主城落地，WebGL 首包从 99.49 MB 压降至 **18.323 MB**（硬门禁 `≤ 20,000,000` 字节，见 `ClientBuild.cs` 与 `capture-webgl.cjs`）；
     - **双机环境齐备**：4060 与 6800 均已同版安装并激活 **Unity 6000.0.30f1 LTS + WebGL** Personal 许可。

---

## 2. 核心决策（不可动摇的长期方向）

主人于 2026-12-29 正式拍板确立项目最终长期定位与五大铁律：

### 2.1 产品长期定位
> **「中大型 3D 自由视角高武时代武侠游戏（长期迭代、持续发展）」**

### 2.2 唯一主力客户端与单向分层红线
- **唯一主力客户端**：`game-unity-client/`（**Unity 6000.0.30f1 LTS + URP 17.0.3 + Addressables 2.3.16 + InputSystem 1.11.2**）；
- **强制两层单向程序集边界**：
  - `Assets/EngineCore/`（`EngineCore.asmdef`）：通用相机、分块流送、地形高度、Humanoid 运动与换装、动作时钟、VFX、气候与 HUD 接口；**严禁反向引用 `WuxiaGame`、`Unity.Addressables` 或任何业务/Editor/MCP 程序集**；
  - `Assets/WuxiaGame/`（`WuxiaGame.asmdef`）：高武武侠业务、临川世界、招式配方、UI 与着色器；单向引用 `EngineCore`；
  - `Assets/WuxiaGame/Editor/`（`WuxiaGame.Editor.asmdef`，`includePlatforms: ["Editor"]`）：资产导入、Addressables 打包与构建校验；
  - `CoplayDev/unity-mcp#v10.4.0` 仅限 Editor 运行，由 `ClientBuild.CheckPlayerIsolation()` 在编译前与构建后双门禁硬拦截，确保 Player 产物 0 污染；
  - 后续联机阶段独立演进 `Assets/WuxiaNet/`（协议与状态同步层），保持 `EngineCore` 引擎底座纯净。

### 2.3 画质与多端分级铁律（2026-12-29 补充对齐「快速迭代期验证铁律」）
- **快速迭代期验证铁律（先做产品再优化）**：日常功能、地图与美术迭代**仅构建并验证 Win64 单端**（编译 0 报错、无紫材质/崩溃/关键报错、关键功能或视觉实拍目检），彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线，并**禁止 Codex / Gemini 执行者非主人明确要求优化时自发跑 FPS / 显存 / 批次数（`≤ 1200`）/ `0 B GC` / GPU 分项耗时基准压测**；
- **PC 桌面旗舰档（`URP_PC_Ultra` / `PCFlagship.asset`）为全项目唯一画质标杆**：保留 Forward+、4096 四级联阴影、82 m 阴影距离、重点灯软阴影、512 px 平面水反射、全分辨率 SSAO、HDR 4× MSAA 与 ACES Bloom；**严禁为了迁就 WebGL 或低配端而降低 PC 旗舰档表现**；
- **WebGL 均衡档（`URP_WebGL_Medium` / `WebBalanced.asset`）降级为后期发布 / 发 Web Demo 时的独立裁剪参考指标**：近 6 灯、水纹替代镜像、DXT Crunched 贴图、`Bootstrap_Core` + `Bootstrap_Hero_Default` 首包 `≤ 20 MB`（历史实测 18.323 MB），外围建筑与其余角色按需走 `Remote_City_Outer` / `Remote_Heroes`；
- **未来移动端（iOS / Android）**：新增独立 `URP_Mobile_High` 档位与 ASTC 贴图平台覆盖，与 PC 旗舰档彻底解耦。

### 2.4 美术风格与双视角基准锁定
- **唯一默认美术基线**：锁定 **方案 A「清雅水墨天刀」（`TiandaoInk`）**——冷雅青灰瓦石、暖金晨雾、柔和肤色边缘光与轻盈水墨留白（详见 [Unity 6 URP 武侠视觉圣经](../../art-review/unity6-urp-wuxia-style-bible.md)）；方案 B/C 仅留作对照；
- **视角架构正式升级**：由旧 2.5D 强锁正交视角升级为 **「默认自由 3D 第三人称 + 一键切换 2.5D 兼容视角」**：
  - 默认自由 3D：右键 360° 环绕旋转 + 滚轮平滑缩放（可拉近看清面部五官与时装织物）+ 球形防穿墙弹簧臂 + 水墨天空盒与远山云海层次 + 轻功腾空视野与 FOV 联动；
  - 兼容 2.5D：一键切换经典斜 45° 俯视视角，兼顾传统 ARPG 习惯与策略视野。

### 2.5 开放资产防锁死底线
- **高价值资产母版永存开放通用格式**，不锁死在任何商业引擎私有序列化文件中：
  - **角色生产链**：Codex 云端 `imagegen` 纯灰对称 A-Pose 定妆 → 6800 混元 3D Studio V3.6 图生 3D → 6800 Blender 4.5 HIP 33.8k 面保颜瘦身 + 55 骨 Unity Humanoid FBX（6 标准 Socket + 11 次级弹簧骨）；
  - **动作与环境**：CC0 / 开源商用许可动捕 FBX/BVH、Poly Haven CC0 PBR 贴图、Blender 建筑模块化源工程、纯 JSON 招式与城市配方；
  - **物理隔离与体积门禁**：源资产母版常驻 `LEGENDARY_ASSETS_ROOT`（与云端 `us-assets:legendaryGame-assets`），仅同步到被 `.gitignore` 忽略的 `game-unity-client/Assets/WuxiaGame/Art/Local/`；Git 主仓严禁新增 `> 2 MB` 二进制文件。

---

## 3. 历史路线与旧资产无损归档

- **`game-web-client/`（Three.js 轻量原型）**：封存为**只读历史原型**，不删除代码以保留历史回归及 `capture-webgl.cjs` 复用的 Playwright 依赖，但彻底摘离主入口与新功能排期（详见 [game-web-client/README.md](../../../game-web-client/README.md) 与 [新老兼容边界与技术债台账](../新老兼容边界与技术债台账.md)）；
- **旧 2.5D / Three.js 专属规范文档**：9 份已替代文档无损归档至 [docs/05-历史归档/](../../05-历史归档/README.md)，顶部贴醒目历史归档横幅，不再指导新开发；
- **Java 权威服务端（`game-server/`）与跨端协议（`game-protocol/`）**：保持现行有效资产，作为后续 M4 联机阶段的权威服务端基线，不因客户端引擎切换而推倒重写。

---

## 4. 配套落地产物与验证

本里程碑决议由以下核心文档与工具规范共同落地：
- 系统级架构蓝图：[3D自由高武客户端总体技术方案](../3D自由高武客户端总体技术方案.md)
- 新老边界与待修清单：[新老兼容边界与技术债台账](../新老兼容边界与技术债台账.md)
- 新版双机协作规范：[开发工具与会话交接](../../04-运行与交接手册/开发工具与会话交接.md)
- 4 个项目级 Unity 6 主力 Skills：`unity6-urp-wuxia`、`wuxia-3d-world-pipeline`、`wuxia-character-and-combat`、`dual-machine-unity-ops`
- 全仓门禁验证：`node scripts/check-repo-hygiene.mjs`（0 errors、0 断链）与 `git diff --check`。
