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
| `docs/01-vision/` | L0 产品设计、设计决策清单、画风与美术评审标准 | 具体 CLI 命令、阶段试制流水账 |
| `docs/02-architecture/` | L1 技术架构、跨端协议规范、大世界空间分工、`adr/` 决策记录 | 临时调试记录、单次截图日志 |
| `docs/03-pipelines/` | 地图、建筑、角色、换装、动作、武学与资产管理生产规范 | 未定稿的个人草稿 |
| `docs/04-runbooks/` | 本地启动、工作台 URL、双机交接、MCP 模板与性能验收手册 | 已被替代的历史原型说明书 |
| `docs/art-review/` | 视觉基准原图与实拍评审对照（**原位固定，防脚本断链**） | 可重建的大体积临时渲染缓存 |
| `docs/archive/` | 无损归档的过时/阶段性试制文档（顶部必加 `[历史归档]` 横幅） | 仍在指导当前主线的活跃规范 |

- **业务主线与排期唯一入口**：统一写在 `plan/实施计划.md`，禁止在 `docs/` 下另起多份平行总排期表。
- **规则总入口唯一化**：根 `AGENTS.md`（加子模块 `game-server/AGENTS.md`、`game-web-client/AGENTS.md`）是唯一协作规则入口，不维护重复的多头规则文件。

## 2. 四层资产与共用美国服（`us-assets:`）摆放红线

1. **Git 仓库（`origin/main`）**：只存代码、文档、机读契约/JSON 配方与已压缩轻量化成品（单块切片 `≤500 KB`、角色/挂件 GLB `≤1.8 MB`、LF 动作 JSON）。**单文件体积上限 `2 MB`**（特殊已获批资产除外）。
2. **共用美国资产服（`us-assets:legendaryGame-assets`）**：双机（RTX 4060 / RX 6800）唯一权威源资产中枢，遵循**分目录单机独占写、异机只读 `rclone copy` 拉取**（细则见 `docs/03-pipelines/美术资产管理规范.md`）；严禁将服务器 IP、端口、用户名、私钥或 `rclone.conf` 写入仓库或文档。
3. **本机同级源资产盘（`../legendaryGame-assets/`）**：`us-assets:` 本地镜像 + `work/` 本地可重建缓存（上传云端时必须 `--exclude "*.blend1" --exclude "work/**"`）。
4. **开发态候选区（`game-web-client/visual-a01/`）**：现行主线仅认 `regions/`、`modular-male-01/`、`motions-male-01/`、`props-pack/`；禁止再在根下新建散落实验目录；仓库根历史 `assets-raw/` 已退役禁止继续写入。

## 3. 文档演进与无损归档纪律（Doc-Gardening）

- **同步更新**：修改架构、协议、三大机读契约（`world / character / motion-contract.json`）、CLI 子命令或新增工作台入口时，同步更新 `docs/00-项目全景与工具能力总览.md` 与对应子目录文档。
- **无损归档**：过时但有追溯价值的文档不得静默删除，用 `git mv` 移入 `docs/archive/` 并在首行贴归档提示横幅，同时登记至 `docs/archive/README.md`。
- **绝对不碰业务代码**：纯文档/治理任务禁止顺手修改业务源码、测试断言或数据库迁移脚本。

## 4. 交付前强制仓库体检

每次调整文档、目录、契约或新增 Skill 后，必须在仓库根目录执行并确认全绿：

```powershell
node scripts/check-repo-hygiene.mjs
git diff --check
```

体检脚本将自动核验：① 全仓 Markdown 相对链接 0 断链；② `docs/` 根白名单；③ 三大机读契约与全部 Skill 完整性；④ Git 追踪文件无超大未压缩二进制及敏感凭据泄漏。
