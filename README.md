# Legendary Online

面向浏览器的**多人联机武侠 2.5D 斜视角 ARPG**（城镇与郊外探索 + 野外刷怪/首领战 + 装备成长 + 模块化换装与装饰）。

## 技术栈基线

- **Web 主线客户端（`game-web-client`）**：`Vite 6` + `React 19` + `TypeScript 5.8` + **`Three.js` 单引擎 2.5D（锁 45° 正交视角）** + `protobufjs` + `Vitest` + `pnpm`。
- **Java 权威服务端（`game-server`）**：`Java 21` + `Maven` 多模块单体 + `Netty 4.1`（TCP `9000` + WebSocket `9001/ws` 双协议接入）+ `20 Tick/s` 单线程场景队列。
- **跨端通信协议（`game-protocol`）**：`Protocol Buffers`（`.proto` 唯一事实源）+ 14 字节大端序自定义消息头。
- **3D 资产管线**：目标为 Blender 可编辑场景、AI 局部增强与实时骨骼角色。免费优先，采购需单独确认。

## 快速启动

新机器或新会话先看[开发工具与会话交接](docs/开发工具与会话交接.md)和[本地依赖](docs/本地运行.md)。安装依赖后，在仓库根运行 `./scripts/check-workstation.ps1`。需要 MCP 时按说明选择[配置模板](.codex/config.example.toml)中的服务。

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

团队交接先看[四轮设计决策](docs/游戏系统设计决策清单.md)和[S0～S7 进度](plan/实施计划.md)。[A01、B01](docs/art-review/round-01/README.md) 已通过视觉评审，现有临川预览仍为原型。

- 地图接手：[实景联调优先级与昼夜对照](docs/地图实景联调与参考.md) · [编辑器和大世界入口](docs/本地运行.md#地图编辑器和大世界预览)
- [地图资产生产规范](docs/地图资产生产规范.md) · [地图编辑器设计](docs/地图编辑器设计.md) · [地图编辑器与角色协作约定](docs/地图编辑器与角色协作约定.md) · [美术资产管理规范](docs/美术资产管理规范.md)
- [模块化美术资产生产方案](docs/模块化美术资产生产方案.md)：共用人体与捏脸预设、建筑组件、组合配方和复用验收
- [性能与压测验收标准](docs/性能与压测验收标准.md)：目标、负载与证据要求

- [产品设计](docs/产品设计.md)：产品定位、区域与核心玩法循环
- [城镇与郊外美术协作指南](docs/城镇与郊外美术协作指南.md)：参考镜头、首轮样例任务、评审记录与制作环境
- [技术架构](docs/技术架构.md)：整体架构、纯 Three.js 单引擎 2.5D 与性能红线
- [协议规划](docs/协议规划.md)：14 字节帧头、Protobuf 消息目录与演进规则
- [本地运行](docs/本地运行.md)：启动命令、环境变量、Bot 压测与 3D 资产压缩命令
- [3D角色资产与动画管线方案](docs/3D角色资产与动画管线方案.md)：写实角色、骨骼、换装与压缩红线
- [角色美术精修规范](docs/角色美术精修规范.md) · [武学动作生产与验收规范](docs/武学动作生产与验收规范.md) · [青衫剑客 V5 垂剑奔跑与古城门实录](docs/art-review/S1-heroes/README.md)
- [共享动作库与武学系统设计](docs/共享动作库与武学系统设计.md) · [双骨架全身剑法工作台](docs/本地运行.md#共享剑法工作台) · [V5 直刺腕部返修对照](docs/art-review/S1-heroes/jian-r2/wrist.mp4)
- [实施计划](plan/实施计划.md)：里程碑进度与下一阶段任务清单
- [ADR-008](docs/adr/ADR-008-客户端主线切换为Web.md) / [ADR-009](docs/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)：关键架构决策记录
