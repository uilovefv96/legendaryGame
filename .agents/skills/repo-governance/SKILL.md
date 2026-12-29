---
name: repo-governance
description: Legendary Online 仓库目录结构、文档五层分类（Diátaxis）、开放资产防锁死与共用美国服 us-assets 同步及 Doc-Gardening 体检流程。凡是新增/重构文档、调整目录结构、沉淀工具规范、迁移历史资产或执行交付前仓库健康巡检时必须使用本 Skill。
---

# repo-governance：仓库结构、文档分层与资产治理流程

本 Skill 对齐 [ADR-010](../../../docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)、[ADR-011](../../../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md) 与根 [AGENTS.md](../../../AGENTS.md)，融合 Harness Engineering、Doc-Gardening（防漂移断链）与 Diátaxis 分层思想，防止多会话协作导致文档膨胀、旧 2.5D 规范误导新开发或大文件误入 Git。

## 1. 文档摆放硬规则（严禁在 `docs/` 根继续平铺）

`docs/` 根目录**只允许**存在两份入口文件：`docs/README.md`（总索引）与 `docs/00-项目全景与工具能力总览.md`（全景总纲）。所有其他文档必须严格落入以下 6 个语义子目录之一：

| 目录 | 定位与准入内容 | 禁止混入 |
| --- | --- | --- |
| `docs/01-产品与设计/` | L0 产品设计、01～40 设计决策清单 | 具体 CLI 命令、已被替代的 2.5D 评审手册 |
| `docs/02-技术架构与协议/` | L1 3D 自由高武客户端总体技术方案、新老兼容边界与技术债台账、双端技术架构、协议规划、区块拓扑与 `adr/`（含 `ADR-011`） | 临时调试记录、单次截图日志 |
| `docs/03-工业化生产管线/` | 现行开放资产管理规范、混元 3D 高精资产生成规范 | 已被 Unity 6 替代的旧 2.5D 切片或 MPFB2 53 骨文档 |
| `docs/04-运行与交接手册/` | 新版 4060+6800 双机 Unity 6 分工与交接、Orca 远程模式、本地运行与性能验收标准 | 已被替代的历史原型说明书 |
| `docs/art-review/` | `unity6-urp-wuxia-style-bible.md` 视觉圣经与历史评审原图（**原位固定，防脚本断链**） | 可重建的大体积临时渲染缓存 |
| `docs/05-历史归档/` | 无损归档的旧 2.5D/Three.js 规范与试制文档（顶部必加 `[历史归档]` 横幅并登记于 `README.md`） | 仍在指导当前 Unity 6 主线的活跃规范 |

- **规则唯一真源**：仓库根 `AGENTS.md` 是唯一 AI 工程协作真源入口；子模块 `game-server/AGENTS.md` 与封存提示壳 `game-web-client/AGENTS.md` 均服从根 `AGENTS.md`。
- **现行主力 Skills（6 个活跃）**：4 个 Unity 6 核心 Skills（`unity6-urp-wuxia`、`wuxia-3d-world-pipeline`、`wuxia-character-and-combat`、`dual-machine-unity-ops`）+ 2 个通用 Skills（`repo-governance`、`proto-sync`）；4 个历史 2.5D/Three.js Skills 保留原位兼容体检脚本并已加封存边界提示。

## 2. 开放资产防锁死与 Git 体积红线

1. **开放资产母版**：高价值源资产（`imagegen` A-Pose、混元 V3.6 高模、Blender 4.5 HIP 减面/55 骨 FBX、CC0/开源动捕、Poly Haven PBR、JSON 配方）永存开放格式于 `LEGENDARY_ASSETS_ROOT` 与 `us-assets:legendaryGame-assets`，经同步脚本投影到忽略目录 `game-unity-client/Assets/WuxiaGame/Art/Local/`。
2. **Git 主仓与 LFS 边界**：单文件硬红线 **`≤ 2 MB`**（`scripts/check-repo-hygiene.mjs` 对超 2 MB 非 LFS 追踪文件报错阻断，禁止向 `LEGACY_LARGE_FILE_ALLOWLIST` 新增条目）；严禁提交 `.env.local`、`rclone.conf`、本机 MCP 配置、私钥或真实 IP。
3. **4060 计费 Wi-Fi 门槛**：凡涉及 4060 下载/上传/Tailscale 中转预计 **`≥ 500 MB`**，须先汇报并获主人批准；公开大包交由 6800 直下。

## 3. 文档演进、无损归档与零代码污染纪律

- **无损归档**：过时但有历史价值的文档不得静默删除，用 `git mv` 移入 `docs/05-历史归档/`、顶部贴归档横幅、登记至 `docs/05-历史归档/README.md`，并同步修复全仓所有相对引用链。
- **严禁污染业务代码**：纯文档/治理任务禁止修改任何 C#/Java/TypeScript/SQL/Unity 场景或业务配置，默认停在未提交状态待审。

## 4. 交付前强制仓库体检

```powershell
node scripts/check-repo-hygiene.mjs
git diff --check
git status --short
```

确保：**0 errors、0 断链、0 业务代码误改**。
