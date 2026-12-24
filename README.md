# Legendary Online（雪落青瓦 · 江湖行）

**Legendary Online** 是一款浏览器即开即玩的**多人联机武侠 2.5D 斜视角 ARPG**（安全雪镇 + 野外刷怪/BOSS + 装备成长 + 多人同屏社交）。

## 整体架构

```mermaid
flowchart TB
  subgraph Clients["客户端与测试入口"]
    Web["Web 2.5D 武侠客户端 (PixiJS 8 + React 19 + TS)"]
    Bot["Java Bot (压测/回归) / 历史 Unity 参考壳"]
  end

  subgraph Server["game-server (Java 21 + Netty 4.1)"]
    Net["game-network (14字节帧头 + Protobuf / Session / 10s重连)"]
    World["game-world & game-battle (20 Tick/s 单线程权威场景)"]
    Store["game-player & game-persistence (MySQL + Redis)"]
    Obs["game-observability (Prometheus + Grafana 9091)"]
  end

  Web -- "WebSocket 二进制帧 (9001/ws)" --> Net
  Bot -- "原生 TCP (9000)" --> Net
  Net -- "不可变 SceneCommand 入队" --> World
  World -- "异步读写 (不阻塞 Tick)" --> Store
  World -- "旁路指标采集" --> Obs
```

## 快速启动

1. **构建并运行服务端**（需要 Java 21 + Maven）：

```powershell
mvn -pl game-server/game-server-bootstrap -am install -DskipTests
mvn -f game-server/game-server-bootstrap/pom.xml exec:java
```

启动成功会输出：

```text
Game server started
Netty listening on port 9000
Netty WebSocket listening on port 9001 (path /ws)
```

2. **启动 Web 2.5D 武侠客户端**（需要 Node.js + `pnpm`）：

```powershell
cd game-web-client
pnpm install
pnpm dev
```

浏览器打开 `http://127.0.0.1:5173`，连接 `ws://127.0.0.1:9001/ws`，打开两个标签页输入不同试玩账号即可双人同屏联机。更多运行细节与 Bot/MySQL/Redis/监控启动命令见 [本地运行.md](docs/本地运行.md)。

## 核心文档导航

- [根协作规范](AGENTS.md) / [服务端规范](game-server/AGENTS.md) / [Web 客户端规范](game-web-client/AGENTS.md)
- [产品设计总纲](docs/产品设计.md)：玩法核心循环、视角坐标、战斗/怪物/成长/社交设计。
- [技术架构](docs/技术架构.md)：双协议网关、单线程权威场景、共享配置表与 Web 七层架构。
- [协议规划](docs/协议规划.md)：14 字节帧头、Protobuf 消息与演进规则。
- [本地运行](docs/本地运行.md)：启动命令、环境变量配置、Bot 压测与验证要求。
- [实施计划（M1~M4）](plan/实施计划.md)：当前阶段基线与产品化推进路线。
- [架构决策（ADR-008）](docs/adr/ADR-008-客户端主线切换为Web.md)：客户端主线切换为 Web（PixiJS + WebSocket）。
