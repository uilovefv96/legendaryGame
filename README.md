# Legendary Online

面向桌面和浏览器的**多人联机武侠 2.5D 斜视角 ARPG**（城镇与郊外探索 + 野外刷怪/首领战 + 装备成长 + 模块化换装与装饰）。

## 技术栈基线

- **[Unity 主力客户端](game-unity-client/README.md)**：Unity 6000.0.30f1 LTS + URP，Windows 与 WebGL 共源，默认进入临川四区离线演武。WASD 移动，空格或左键连续出招（起云 → 流风 → 归雪），Shift 闪避，J 轻功，按住右键格挡；F1/F2/F3/F4 依次换月白男侠、月白女侠、红黑男侠、青墨女侠；1/2/3 切风格，R/T/Y 切晴、雨、雪，N 切昼夜。在 `game-unity-client/` 设置 `$env:LEGENDARY_ASSETS_ROOT` 指向资产库，运行 `./sync-assets.ps1`、`./build.ps1 Win64`、`./build.ps1 WebGL`。
- **轻量 Web 客户端（`game-web-client`）**：`Vite 6` + `React 19` + `TypeScript 5.8` + **`Three.js` 单引擎 2.5D（锁 45° 正交视角）** + `protobufjs` + `Vitest` + `pnpm`。
- **Java 权威服务端（`game-server`）**：`Java 21` + `Maven` 多模块单体 + `Netty 4.1`（TCP `9000` + WebSocket `9001/ws` 双协议接入）+ `20 Tick/s` 单线程场景队列。
- **跨端通信协议（`game-protocol`）**：`Protocol Buffers`（`.proto` 唯一事实源）+ 14 字节大端序自定义消息头。
- **3D 资产管线**：目标为 Blender 可编辑场景、AI 局部增强与实时骨骼角色。免费优先，采购需单独确认。

## 快速启动

新机器或新会话先看[项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md)、[开发工具与会话交接](docs/04-运行与交接手册/开发工具与会话交接.md)和[本地运行](docs/04-运行与交接手册/本地运行.md)。安装依赖后，在仓库根运行 `./scripts/check-workstation.ps1` 与 `node scripts/check-repo-hygiene.mjs`。需要 MCP 时按说明选择[配置模板](.codex/config.example.toml)中的服务。

前端按 **1920×1080** 开发，2560×1440 复核。只调 A01 画面时打开 `http://127.0.0.1:5173/?preview=a01`，端口以终端为准，无需后端。可直接打开 [V01 双镜头对照](docs/art-review/S1-A01/V01.html)。

```powershell
# 1. 启动 Web 客户端（默认 http://127.0.0.1:5173/，支持无后端本地漫游）
cd game-web-client
pnpm install --frozen-lockfile
pnpm dev

# 2. 在另一个终端从完整仓库根目录启动 Java 服务端（可选，开启多人联机权威同步）
mvn -pl game-server/game-server-bootstrap -am install -DskipTests
mvn -f game-server/game-server-bootstrap/pom.xml exec:java
```

## 文档导航

全套文档已按五层目录收口至 **[文档总索引（docs/README.md）](docs/README.md)**，常用直达入口：

- **全景与业务主线**：[项目全景与工具能力总览](docs/00-项目全景与工具能力总览.md) · [产品设计](docs/01-产品与设计/产品设计.md) · [实施计划（唯一主线与 P0～P5 任务）](plan/实施计划.md) · [四轮设计决策](docs/01-产品与设计/游戏系统设计决策清单.md)
- **地图与建筑线**：[world-contract.json](tools/map-pipeline/world-contract.json) · [模块化生产方案](docs/03-工业化生产管线/模块化美术资产生产方案.md) · [地图生产规范](docs/03-工业化生产管线/地图资产生产规范.md) · [地图编辑器设计](docs/03-工业化生产管线/地图编辑器设计.md) · [区块规划与协作分工](docs/02-技术架构与协议/大世界区块规划与双机总分工.md)
- **角色、换装与武学线**：[character-contract.json](tools/asset-pipeline/character-contract.json) · [motion-contract.json](tools/motion-pipeline/motion-contract.json) · [3D角色与动画管线](docs/03-工业化生产管线/3D角色资产与动画管线方案.md) · [共享动作库与武学设计](docs/03-工业化生产管线/共享动作库与武学系统设计.md) · [资产管理与 `us-assets:` 同步](docs/03-工业化生产管线/美术资产管理规范.md)
- **运行、架构与验收**：[本地运行](docs/04-运行与交接手册/本地运行.md) · [双机远程控制与 Orca](docs/04-运行与交接手册/双机远程控制与Orca统一工作模式.md) · [技术架构](docs/02-技术架构与协议/技术架构.md) · [协议规划](docs/02-技术架构与协议/协议规划.md) · [性能与压测标准](docs/04-运行与交接手册/性能与压测验收标准.md) · [ADR-008](docs/02-技术架构与协议/adr/ADR-008-客户端主线切换为Web.md) / [ADR-009](docs/02-技术架构与协议/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md) / [ADR-010](docs/02-技术架构与协议/adr/ADR-010-双机协作收口与资产同步决策规范.md)
