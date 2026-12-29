---
name: unity6-urp-wuxia
description: 在 Legendary Online 的 game-unity-client 中修改 Unity 6 URP、EngineCore/WuxiaGame、角色与动作导入，或执行 MCP 隔离、双档构建和 Windows 实机验收时使用。
---

# Unity 6 武侠客户端

先读[工程入口](../../../game-unity-client/README.md)和[视觉圣经](../../../docs/art-review/unity6-urp-wuxia-style-bible.md)。双机均用 **6000.0.30f1**。核对远端基线、任务写权与现有改动；不要让 Editor 自动改写的无关设置混入交付。

1. **确定模块和画质档。** `Assets/EngineCore` 提供通用能力，`Assets/WuxiaGame` 单向引用它，构建和导入放 `WuxiaGame/Editor`。两个运行程序集均禁止引用 Editor 或 MCP。离线样板的动作、前冲和命中反馈不代表联网裁决；联网只报意图。默认方案 A「清雅水墨天刀」；B/C 仅对照。PC `PCFlagship` 保留 Forward+、软阴影、接触阴影和平面反射。WebGL `WebBalanced` 单独限制近灯、以水纹替代镜像，禁止为了 Web 降低 PC 档。核对目标平台 QualitySettings 和实机表现。
2. **复用配方和契约。** 地图、角色、动作分别查 [world](../../../tools/map-pipeline/world-contract.json)、[character](../../../tools/asset-pipeline/character-contract.json)、[motion](../../../tools/motion-pipeline/motion-contract.json)。显式设置 `LEGENDARY_ASSETS_ROOT`，母版改前备份；仅同步到忽略的 Local。Git 内资源与 `.meta` 成对，单件 ≤ 2 MB，角色运行资产 ≤ 1.8 MB；不入库 Library、构建、密钥或本机 MCP 配置。
3. **检查四区五角。** 复用 `sync-combat.cjs` 与共享控制器。每个 Avatar 映射 55 槽，零漏绑、每顶点 ≤ 4 个归一化影响。核对 `Socket_Weapon_R/L`（双手）、`Socket_Back_Weapon`（UpperChest）、`Socket_Head_Crown`（Head）、`Socket_Waist_Acc`（Hips）、`Socket_Chest_Vfx`（Chest）。握柄以掌轴对齐，剑尖随剑；检查跨步、格挡、连招及切人。用 `-rigQA` 对照相同相位，核对五行 `bones=55 states=11` 和近景原图。
4. **在仓库根执行**（6800 PowerShell，先关闭同工程 Editor）：

```powershell
$env:LEGENDARY_ASSETS_ROOT = 'D:\develop\code\legendaryGame-assets'
./game-unity-client/sync-assets.ps1
./game-unity-client/build.ps1 Win64 # 内部同步并调用 WuxiaGame.Editor.ClientBuild.Build
# 涉及 Web 或共用渲染时另跑 ./game-unity-client/build.ps1 WebGL
node scripts/check-repo-hygiene.mjs
git diff --check
```

检查 `%TEMP%\Linchuan-Win64.log` 中 `RESULT`、编译错误和 Player 隔离。MCP 变更按工程入口跑五步冒烟；只连回环地址，操作前确认实例与场景干净。交付写清实际平台、日志、实拍及未验项，编译成功不等同于视觉通过。
