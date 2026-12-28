---
name: repo-governance
description: Legendary Online 仓库目录结构、文档五层分类（Diátaxis）、四层资产摆放、共用美国服 us-assets 同步与 Doc-Gardening 体检流程。凡是新增/重构文档、调整目录结构、沉淀工具规范、迁移历史资产或执行交付前仓库健康巡检时必须使用本 Skill。
---

# repo-governance：仓库结构、文档分层与资产治理流程

本 Skill 融合 Harness Engineering（文档即代码守门）、Doc-Gardening（防漂移断链）与 Diátaxis 分层思想，防止多会话协作导致文档膨胀、路径错乱或高模误入 Git。

## 1. 文档摆放硬规则（严禁在 `docs/` 根继续平铺）

`docs/` 根目录**只允许**存在两份入口文件：`docs/README.md`（总索引）与 `docs/00-项目全景与工具能力总览.md`（全景总纲）。所有其他文档必须严格落入以下 6 个语义子目录之一：

| 目录 | 定位与准入内容 | 禁止混入 |
| --- | --- | --- |
| `docs/01-产品与设计/` | L0 产品设计、设计决策清单、画风与美术评审标准 | 具体 CLI 命令、阶段试制流水账 |
| `docs/02-技术架构与协议/` | L1 技术架构、跨端协议规范、大世界空间分工、`adr/` 决策记录 | 临时调试记录、单次截图日志 |
| `docs/03-工业化生产管线/` | 地图、建筑、角色、换装、动作、武学与资产管理生产规范 | 未定稿的个人草稿 |
| `docs/04-运行与交接手册/` | 本地启动、工作台 URL、双机交接、MCP 模板与性能验收手册 | 已被替代的历史原型说明书 |
| `docs/art-review/` | 视觉基准原图与实拍评审对照（**原位固定，防脚本断链**） | 可重建的大体积临时渲染缓存 |
| `docs/05-历史归档/` | 无损归档的过时/阶段性试制文档（顶部必加 `[历史归档]` 横幅） | 仍在指导当前主线的活跃规范 |

- **业务主线与排期唯一入口**：统一写在 `plan/实施计划.md`，禁止在 `docs/` 下另起多份平行总排期表。
- **统一项目决策记录（不造重复台账）**：按 `docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md` 复用四份既有权威入口——系统设计决策入 `docs/01-产品与设计/游戏系统设计决策清单.md`、架构详案入 `docs/02-技术架构与协议/adr/`、排期入 `plan/实施计划.md`、数值基线入三大契约；由 **4060（传奇大管家）** 单点维护 Markdown 决策索引，接单前必核远端 `origin/main`、决策 ID 与基线 SHA。
- **规则总入口唯一化**：根 `AGENTS.md`（加子模块 `game-server/AGENTS.md`、`game-web-client/AGENTS.md`）是唯一协作规则入口，不维护重复的多头规则文件。

## 2. 三层单一真源、四层目录与资产交付红线

1. **Git 主仓（`origin/main`）与 LFS 边界**：只存代码、文档、机读契约/JSON 配方、交付清单与已压缩轻量化成品（地图 1024 WebP 切片 `≤500 KB`、角色/挂件 GLB `≤1.8 MB`、纯 LF 动作 JSON），**单文件规范红线 `2 MB`**。重预览视频沿用现有 `.gitattributes` 原型 LFS 规则（仅 `docs/art-review/prototypes/*.mp4`），扩大 LFS 覆盖须主人单独批准。`scripts/check-repo-hygiene.mjs` 当前阈值为 `2.6 MiB` 且豁免 `.mp4`（仅 warning 告警），**仅作底线兜底，不能替代 `2 MB` 规范与四步验收门禁**。
2. **云端权威源资产库（`us-assets:legendaryGame-assets`）**：唯一母版真源。**已按 `ADR-010` 正式废止旧的「按目录固定机器独占写」规则**，统一改为「**4060 默认持有母版写权 + 按任务显式交接写权 + 同一 `<资产ID>/vNNN` 单写入者**」。按明确子目录使用 `rclone copy` + `rclone check` 同步，强制排除 `work/**`、`*.blend1`、`legendary-tools/**`；严禁将服务器 IP、端口、用户名、私钥或 `rclone.conf` 写入仓库或文档。
3. **Tailscale 临时中转与本机同级源资产盘（`../legendaryGame-assets/`）**：Tailscale 直传仅作两机临时大文件中转，统一落入隔离收件目录（staging），经 SHA-256 验签后由当前写权持有者归档，绝不直写生产目录。注意 **Orca 独立子工作树下 `../legendaryGame-assets` 相对路径会断裂**，跑离线管线前须先核验实际资产根路径（待后续补齐 `LEGENDARY_ASSETS_ROOT`）。
4. **候选区 → 正式区 → 评审区流转**：开发态候选区 `game-web-client/visual-a01/` 现行仅认 `regions/`、`modular-male-01/`、`motions-male-01/`、`props-pack/`；经四步验收门禁（合规与预算 → 契约与管线 → 正式包实机验收 → 回填关单）后入 `public/assets/`；`docs/art-review/` 仅存评审证据；仓库根历史 `assets-raw/` 已退役禁止继续写入。详规见 `docs/03-工业化生产管线/美术资产管理规范.md`。

## 3. 文档演进与无损归档纪律（Doc-Gardening）

- **同步更新**：修改架构、协议、三大机读契约（`world / character / motion-contract.json`）、CLI 子命令或新增工作台入口时，同步更新 `docs/00-项目全景与工具能力总览.md` 与对应子目录文档。
- **无损归档**：过时但有追溯价值的文档不得静默删除，用 `git mv` 移入 `docs/05-历史归档/` 并在首行贴归档提示横幅，同时登记至 `docs/05-历史归档/README.md`。
- **绝对不碰业务代码**：纯文档/治理任务禁止顺手修改业务源码、测试断言或数据库迁移脚本。

## 4. 交付前强制仓库体检

每次调整文档、目录、契约或新增 Skill 后，必须在仓库根目录执行并确认全绿：

```powershell
node scripts/check-repo-hygiene.mjs
git diff --check
```

体检脚本将自动核验：① 全仓 Markdown 相对链接 0 断链；② `docs/` 根白名单；③ 三大机读契约与全部 Skill 完整性；④ Git 追踪文件无超大未压缩二进制及敏感凭据泄漏。
