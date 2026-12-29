---
name: dual-machine-unity-ops
description: Legendary Online 4060（skyler）+ 6800（DESKTOP-O8Q897J）双机同版 Unity 6000.0.30f1 LTS 协同作业规范。凡是跨机派单、建立或回收 Git worktree、避免 .unity/.asset 序列化冲突、涉及 4060 计费 Wi-Fi ≥ 500 MB 传输、同步 LEGENDARY_ASSETS_ROOT / us-assets 或执行运行态 6 层验收时必须使用本 Skill。
---

# dual-machine-unity-ops：4060 + 6800 双机 Unity 6 协同作业规范

本 Skill 对齐 [ADR-010](../../../docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)、[ADR-011](../../../docs/02-技术架构与协议/adr/ADR-011-全面切换Unity6自由3D高武架构里程碑.md)、[开发工具与会话交接](../../../docs/04-运行与交接手册/开发工具与会话交接.md) 与 [双机远程控制与 Orca 统一工作模式](../../../docs/04-运行与交接手册/双机远程控制与Orca统一工作模式.md)。

---

## 1. 双机同版 Unity 6000.0.30f1 明确分工

双机均已同版安装并激活 **`Unity 6000.0.30f1 LTS + WebGL`** Personal 许可，按算力、显存与宽带属性切分职责：

| 节点 | 核心配置与主力 AI | 明确承担职责 |
| --- | --- | --- |
| **4060（`skyler` · 传奇大管家）** | RTX 4060 8 GB / 64 GB RAM / **计费 Wi-Fi（≥ 500 MB 门槛）** / Antigravity · Gemini 主力 | 总控调度、策划选秀、`main` 集成终审、架构设计与施工蓝图、C# 流式/玩法底盘编码与独立分支验证、轻文档与 Skill 治理、Codex 云端 `imagegen` 概念定妆、本机 Unity 6000.0.30f1 调试验证、默认持有 `us-assets:` 母版写权与 Markdown 决策索引单点维护 |
| **6800（`DESKTOP-O8Q897J` · 传奇管家）** | RX 6800 16 GB / 16 GB RAM / **不计费宽带** / Codex 主力 | **外部高精写实 3D 资产包（Modular Kit / Trim Sheet / 山岩植被 / CC4）统一不限流直下并落盘至 `$env:LEGENDARY_ASSETS_ROOT`**（绝不直入 Git 爆 2 MB 门禁）、Blender 4.5 HIP 装配/减面与 55 骨精绑、Tripo3D（仅限 `0.5–1.5 m` 小摆件 / H2.5）、Unity 6000.0.30f1 GPU 光照烘焙/APV/重渲染 / Addressables / **Win64 单端日常构建与 1080p 实拍**（WebGL 裁剪仅后期发布 / 发 Web Demo 时启用）、`CoplayDev/unity-mcp v10.4.0` 实时联调 |

### 1.1 双机模型路由与省上下文协作纪律

| 节点 / 额度池 | 模型档位与标识 | 定位与边界 |
| --- | --- | --- |
| **4060 · Gemini 组（主力）** | `Orchestrator (Neon)`（`gemini-pro-orchestrator-neon`） | 复杂跨模块 Unity 系统与总控优先（Neon 高规划 + Helium 快执行） |
| **4060 · Gemini 组（主力）** | `Gemini Helium (Medium/High)`（`gemini-helium-medium` / `gemini-helium-high`） | 常规编码、策划、2D 绘图、文档归档主力（不再盲烧 Carbon） |
| **4060 · Gemini 组（极速）** | `Gemini Helium (Low)`（`gemini-helium-low`） | 快进同步、授权提交、仓库体检、只读核查 |
| **4060 · Claude 5.5（`3p` 组）** | `claude-sonnet-5-5-medium` / `claude-opus-5-5-medium` | 与 Gemini 分桶计数但**按 Token 成本等比折算、绝对额度偏紧且消耗快**；**绝不当常规主力或跑长上下文**，仅作短上下文精锐 / 跨家族盲审备用卡（审 6800 GPT 重代码、单轮 UI/架构打磨），用完即切回 Gemini |
| **6800 · Codex 池** | `gpt-6.3-astra` / `gpt-6.2-sol` | 复杂 Shader / 性能剖析 / 生图 / 重型打包用 `gpt-6.3-astra`；授权提交 / 变基推送 / 快进同步 / 批处理 / 拼图用 `gpt-6.2-sol` |

- **跨家族终审与熔断切换**：跨家族终审必须诚实标注实际运行模型；严禁轻档充当终审；遇到 `429` 或额度耗尽立即熔断切换至备选档位，不死等重试。
- **省上下文与降延迟纪律**：宿主已注入根仓 `AGENTS.md` 时不重复读取/粘贴全文；同仓已知 `≤ 8` 文件受控批读，`≥ 10` 文件广域取证才派只读轻子代理；长会话接近上下文高位时主动提示换会话或 `/compact`。
- **增量归档防膨胀纪律**：禁止借单次功能合入顺手整章重写历史架构文档，仅做最小增量回填。

---

## 2. Worktree 规范命名、防呆事务工作流与序列化防冲突

吸收 **`Besty0728/Unity-Skills`** 的「操作前读态校验 → 原子化变更 → 失败自动回滚保护」防呆思想与 **`Unity-Technologies/skills`** 的 Unity 6 兼容边界（**严禁引入 `com.unity.pipeline`**），将其落地为双机跨机作业铁律：

1. **可读命名规范**：新建工作树一律采用 `<模块>-<具体任务>`（如 `unity-free3d-camera`、`docs-skills-pipeline-and-gvhmr-audit`），临时验证加 `tmp-` 前缀，**禁止使用随机短 ID**；创建后立刻运行 `git worktree list --porcelain` 与 `git status --short` 核对再动手。
2. **改前读态校验（Pre-Check / Dry-Run）**：
   - 任何跨机派单或 Editor 批量改景前，先核对：`origin/main` 基线 SHA、工作区干净态、`LEGENDARY_ASSETS_ROOT` 解析路径、目标 `.unity`/`.asset` 写权归属；
   - 通过 `CoplayDev/unity-mcp v10.4.0` 操控 Editor 前，必先读取 `mcpforunity://instances` 获取完整 `Name@hash` 并验 `set_active_instance` 返回 `structuredContent.success=true`，读取 `manage_scene` 确认 `isDirty=false` 与基线根节点数后再写；
   - 批处理脚本优先支持 `-DryRun`（如 `./build.ps1 Win64 -DryRun`、`generate-unity-protocol.ps1 -DryRun`）先验路径与影响面再真实写入。
3. **原子化变更与失败自动回滚保护**：
   - 多个关联脚本/场景/资产改动按「逻辑事务」成批推进；涉及 `.unity` / `.prefab` / `.asset` 的高风险改动前，先确认基线可逆（用 WIP 提交或工作区干净起点，**严禁在共享仓多 worktree 下执行裸 `git stash pop/drop/clear`**）；
   - 任一步编译失败、控制台出现 `error`、`CheckPlayerIsolation` 阻断或实拍回归异常，**立刻停止下游扩展**，读回现场并恢复至上一个干净检查点，严禁带着半成品脏场景继续叠加修改。
4. **Unity 序列化文件单写者硬规则**：
   - **严禁**两机向同一分支并行编辑同一 `.unity` 场景、`.prefab` 预制体、`.controller` 或 `.asset`（如 `AddressableAssetSettings.asset`、`QualitySettings.asset`、`PCFlagship.asset`、`WebBalanced.asset`）；
   - 派单时必须明确**哪台机器持有目标 `.unity`/`.asset` 写权**，另一台机器只写纯 C# 脚本、JSON 配方或文档，或等前者合入 `main` 后再基于新 SHA 开分支。
5. **防撞车五条铁律**：先核 `origin/main` 与本地状态（无法核验远端标「旧快照」并停冲突写）→ 派单带齐六要素（基线 SHA、任务/资产 ID 与版本、许可要求、预算/哈希要求、允许写入目录、验收命令与镜头）→ 独立分支/worktree + 同 `<资产ID>/vNNN` 单写入者 → 切机停写并交接 SHA-256 清单 → 严禁 `git checkout -- .` 或强推共享分支。
6. **用完必回收**：工作树与本地临时分支在合入、取消或被替代后，由创建者核查并回收闲置资源；仍有唯一成果时保留并说明释放条件。

---

## 3. 流量门槛（≥ 500 MB）与开放资产同步

- **外部高精写实 3D 资产包落盘铁律**：外部高精写实 3D 资产包（古建 Modular Kit、Trim Sheet PBR、真实扫描山岩/植被、CC4 资产）**统一由 6800 不限流下载并落盘至 `$env:LEGENDARY_ASSETS_ROOT`**（同步至云端 `us-assets:`，**绝不直入 Git 爆 2 MB 门禁**）；4060 专注总控、策划选秀、C# 流式/玩法底盘与轻文档，不承担大包下载。
- **4060 计费 Wi-Fi 硬门槛**：两机 Tailscale 公网直连同样走 4060 流量。凡涉及 4060 下载、上传或跨机传输预计 **`≥ 500 MB`** 的文件/资产包/构建物，**必须先报方向、内容与预计体积，获主人明确批准后方可执行**；公开大包一律优先由 6800 直下。
- **显式资产根目录**：所有独立 worktree 运行同步/构建脚本前，必须显式设置 `$env:LEGENDARY_ASSETS_ROOT`（6800：`D:\develop\code\legendaryGame-assets`；4060：`E:\code\games\legendaryGame-assets`），不得依赖在子工作树下会断裂的 `../legendaryGame-assets`。
- **云端同步与中转**：
  - 按明确子目录执行 `rclone copy` + `rclone check`（强制排除 `work/**`、`deprecated/**`、`*.blend1`、`legendary-tools/**`）；
  - Tailscale 临时传大文件统一先入隔离目录 `work/staging/<资产ID>/vNNN/`，核对字节数与 `SHA-256` 无误后再由当前写权持有者归档，绝不直写生产目录。
- **6800 内存错峰**：6800 仅 16 GB 系统内存，仅在后期专项性能采样或发 Web Demo 打包前暂停本机 Blender/混元重任务。

---

## 4. 快速迭代期验证铁律与交付 6 层状态汇报

> **快速迭代期验证铁律（先做产品再优化 · Codex / Gemini 执行者必读）**：
> - 日常功能、地图与美术迭代**仅构建并验证 Win64 单端**，彻底取消日常 WebGL 构建与 `≤ 20 MB` 首包红线；
> - **明确禁止非主人要求下自发编写或运行 FPS / 显存 / 批次数（`≤ 1200`）/ `0 B GC` / GPU 分项耗时等基准压测套件**；
> - 日常验收仅看三项：**① Win64 编译 0 报错；② 运行无紫材质 / 崩溃 / 关键报错；③ 关键功能或视觉实拍目检**。
> - 下表第 3、5 层的 WebGL `20 MB`、FPS、显存、批次数与 `0 B GC` 指标均已降级为**「后期发布 / 专项性能优化参考指标（仅产品成型或主人明确要求压测 / 发 Web Demo 时启用）」**。

任何跨机交付汇报必须严格区分以下 **6 层状态**，严禁用前几层通过掩盖后面的缺口：

| 层级 | 核验内容 | 必须提供的客观证据 |
| --- | --- | --- |
| **1. 工作区与卫生** | 仅改授权路径、0 误改业务/无关设置、0 断链、单文件 ≤ 2 MB | `git status --short`、`git diff --check`、`node scripts/check-repo-hygiene.mjs`（默认**停未提交待审**，中文 commit 须授权后再提交） |
| **2. 隔离与构建** | `EngineCore` 零反向依赖、Player 零 MCP 污染、**Win64 单端构建 0 报错** | `ClientBuild.CheckPlayerIsolation` 日志、`RESULT ... Succeeded`、Managed 目录核查 |
| **3. 包体与实例就绪（后期参考）** | **后期发布 / 发 Web Demo 时启用**：WebGL 首包 `≤ 20,000,000` 字节；Addressables 分组与远端目录完整（**日常迭代不构建 WebGL、不卡首包**） | `WEBGL_INITIAL_BYTES` 日志、`initial.json` 零缓存总传输量（仅发布节点） |
| **4. 运行态接口/交互** | 场景启动 `READY A03`、热切换 `F1～F4`、天气/昼夜/跨区流送无紫材质、无崩溃、无关键报错 | `player.log` 0 error / 0 crash、区块卸载与回载日志 |
| **5. 副作用与资源收敛（后期参考）** | 本地母版/云端 `rclone check` 哈希一致；**FPS / 显存 / 批次数 / `0 B GC` 基准压测仅在主人明确要求优化时启用** | 资产字节数与 `SHA-256`（压测数据仅专项优化轮次附带） |
| **6. 视觉实机消费** | Win64 1080p 实拍图板 / `-rigQA` 26 帧经目检通过 | 图板与原帧路径、明确列出已验项与未验项 |
