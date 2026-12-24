# Legendary Online

Legendary Online 是一个面向 Java 游戏服务端学习和求职展示的多人 2D ARPG 垂直切片项目。

## 项目路线

```text
Web 2.5D 武侠客户端 (PixiJS + React + TS)      Java Bot / 历史 Unity 壳
        |                                               |
        | WebSocket 二进制帧 (9001/ws)                   | 原生 TCP (9000)
        +-----------------------+-----------------------+
                                |
                                | 14 字节帧头 + Protocol Buffers
                                v
                  Java 21 + Netty 游戏服务端
                                |
                                +-- Session
                                +-- Scene Tick
                                +-- 服务端权威移动和战斗
                                +-- 状态广播
```

## 就业目标

本项目不仅用于学习 Java 游戏服务端，也用于形成符合当前招聘市场要求、可在面试中演示和复盘的项目作品集。目标方向是 Java 游戏服务端工程师，同时覆盖 Java 后端岗位可迁移的网络、并发、数据和工程化能力。

结合 Boss 直聘、拉勾网、前程无忧及企业招聘页公开 JD 的共性要求，项目重点覆盖：

- Java 基础、并发编程、JVM 和代码质量。
- TCP/IP、Socket、Netty、拆包粘包、心跳和连接生命周期。
- 游戏服务端场景循环、命令队列、服务端权威逻辑和状态同步。
- MySQL、Redis、消息队列及其与实时主链路的边界。
- Linux、Maven、Git、Docker、日志、测试和性能分析。
- 系统设计、故障定位、性能验证和技术文档表达。

项目中的每项能力都必须对应代码位置、测试、运行命令或可复现的观察结果；尚未实现或尚未验证的能力不写成已完成。

## 学习方式

本项目不是只追求最终能运行的 Vibe Coding 项目，而是以掌握 Java 游戏服务端关键技能为目标。每个阶段按照以下顺序推进：

1. 先理解概念和线程模型，再阅读实现代码。
2. 为关键类和关键参数补充中文注释，解释设计原因和错误后果。
3. 用单元测试、日志、Bot 或实际连接验证行为。
4. 通过复盘问题确认能够独立解释和修改代码。

当前 Netty 代码中的注释会重点解释 `ServerBootstrap`、`EventLoopGroup`、`Channel`、`ChannelPipeline`、TCP 拆包粘包和场景 Tick 线程。后续实现新功能时，继续遵循“先讲清楚，再实现，再验证”的节奏。

项目主线客户端已切换为 Web 端（`game-web-client`：PixiJS 8 + React + TypeScript），通过 Netty WebSocket 二进制帧复用同一套 14 字节消息头与 Protobuf 协议；原生 TCP 端口继续服务于 `game-bot` 压测与回归，原 `game-client`（Unity 2D + C#）冻结为历史参考壳（详参 [ADR-008](docs/架构决策/ADR-008-客户端主线切换为Web.md)）。

## 文档入口

- [实施计划](plan/实施计划.md)：阶段任务、验收标准和质量门槛。
- [项目规划](docs/项目规划.md)：定位、架构、技术决策和范围边界。
- [协议规划](docs/协议规划.md)：TCP、消息头、Protobuf 消息和兼容性规则。
- [本地运行](docs/本地运行.md)：目标多模块工程的运行约定。
- [学习路线](docs/学习路线.md)：概念、代码阅读、实验验证和复盘问题。
- [阶段拆解与处理步骤](docs/阶段拆解与处理步骤.md)：按大单元和内部步骤描述每一步处理内容。
- [组件说明](docs/组件说明/README.md)：每个技术组件的基础知识、项目用法和学习实验。
- [Web 客户端协作规范](game-web-client/AGENTS.md)：Web 端技术栈、目录分层、权威边界与验证门槛。
- [Unity 客户端规划（已冻结）](docs/功能说明/Unity客户端规划.md)：原 Unity/C# 客户端职责、线程模型和历史联调记录。
- [个人学习画像](docs/个人学习画像.md)：已有能力、待补齐短板和阶段目标。
- [就业证据矩阵](docs/就业证据矩阵.md)：招聘要求与代码、测试和运行证据的映射。
- [Prometheus 与 Grafana 组件说明](docs/组件说明/Prometheus与Grafana.md)：指标模型、旁路采集和本地监控启动方式。
- [功能说明](docs/功能说明/README.md)：核心业务功能的学习卡和设计文档规范。
- [架构决策](docs/架构决策/README.md)：记录架构选择、替代方案和验证结果。

## 第一阶段目标

先建立 Maven 多模块工程和可启动的 Netty 服务端骨架，再完成 Protobuf 协议、Session、场景 Tick、服务端权威移动和战斗闭环。

目标验证命令：

```text
mvn clean test
```

服务端启动后应输出：

```text
Game server started
Netty listening on port 9000
Netty WebSocket listening on port 9001 (path /ws)
```

## 发展边界

第一阶段不引入微服务，不提前接入 Flink，也不提前写入未经压测验证的性能指标。主线先完成两个客户端登录、同场景移动同步、服务端权威战斗、断线清理和重连恢复。
