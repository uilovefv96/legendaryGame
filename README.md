# Legendary Online（雪落青瓦 · 江湖行）

面向浏览器的**多人联机武侠 2.5D 斜视角 ARPG**（安全雪镇 + 野外刷怪/首领战 + 装备成长 + 模块化换装与装饰）。

## 技术栈基线

- **Web 主线客户端（`game-web-client`）**：`Vite 6` + `React 19` + `TypeScript 5.8` + **`Three.js` 单引擎 2.5D（锁 45° 正交视角）** + `protobufjs` + `Vitest` + `pnpm`。
- **Java 权威服务端（`game-server`）**：`Java 21` + `Maven` 多模块单体 + `Netty 4.1`（TCP `9000` + WebSocket `9001/ws` 双协议接入）+ `20 Tick/s` 单线程场景队列。
- **跨端通信协议（`game-protocol`）**：`Protocol Buffers`（`.proto` 唯一事实源）+ 14 字节大端序自定义消息头。
- **3D 资产管线**：全免费自产路线（精修国风分体骨架 + 混元 3D 静态武器/挂件/地标 + `gltf-transform` 缩贴图与减面压缩）。

## 快速启动

```powershell
# 1. 启动 Web 客户端（默认 http://127.0.0.1:5173/，支持无后端本地漫游）
cd game-web-client
pnpm install
pnpm dev

# 2. 启动 Java 服务端（可选，开启多人联机权威同步）
mvn -pl game-server/game-server-bootstrap -am install -DskipTests
mvn -f game-server/game-server-bootstrap/pom.xml exec:java
```

## 文档导航

- [产品设计](docs/产品设计.md)：产品定位、三区地图与核心玩法循环
- [技术架构](docs/技术架构.md)：整体架构、纯 Three.js 单引擎 2.5D 与性能红线
- [协议规划](docs/协议规划.md)：14 字节帧头、Protobuf 消息目录与演进规则
- [本地运行](docs/本地运行.md)：启动命令、环境变量、Bot 压测与 3D 资产压缩命令
- [3D角色资产与动画管线方案](docs/3D角色资产与动画管线方案.md)：防粘腿提示词规范、挂件槽位与压缩红线
- [实施计划](plan/实施计划.md)：里程碑进度与下一阶段任务清单
- [ADR-008](docs/adr/ADR-008-客户端主线切换为Web.md) / [ADR-009](docs/adr/ADR-009-Web客户端收口为纯Three.js单引擎2.5D.md)：关键架构决策记录
