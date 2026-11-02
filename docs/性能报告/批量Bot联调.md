# 批量 Bot 联调记录

## 1. 目的

本记录验证 `game-bot` 的批量连接流程是否真正经过服务端 TCP、协议解析、Session 注册、场景 Tick 和移动命令，而不是只在客户端循环中创建对象。

这里的延迟是 Bot 进程观察到的阶段耗时，不是服务端单独的处理耗时，也不是生产环境容量结论。服务端 Tick 和队列指标应通过 Prometheus 端点结合本记录一起分析。

## 2. 验证环境

| 项目 | 本次值 |
|---|---|
| 操作系统 | Windows，本地开发机 |
| Java | Java 21 |
| 服务端游戏端口 | `19000` |
| 服务端监控端口 | `19091` |
| Bot 数量 | 10 |
| 账号前缀 | 每轮使用独立前缀，避免复用旧 Session |
| 服务端模式 | 单进程、单默认场景、20 Tick/s 调度目标 |
| 数据库 / Redis / Kafka | 未进入本次实时主链路 |

## 3. 普通批量移动

执行命令：

```text
mvn -f game-bot/pom.xml exec:java "-Dgame.bot.mainClass=com.legendary.game.bot.BotLoadApplication" "-Dgame.bot.port=19000" "-Dgame.bot.count=10" "-Dgame.bot.account.prefix=load-final-"
```

实测输出：

```text
attempts=10
loginSuccesses=10
reconnectSuccesses=0
completedBots=10
failures=0
loginLatencyMillis=p50=61.5334, p95=61.5959, p99=61.5959
sceneLatencyMillis=p50=14.6974, p95=16.1147, p99=16.1147
moveLatencyMillis=p50=49.7703, p95=49.8118, p99=49.8118
```

这次结果证明 10 个 Bot 都完成了登录、心跳、进入场景、场景快照校验和一次移动。它不能证明服务端可以稳定承载 10 个生产用户，因为测试持续时间、消息模型、机器资源和场景复杂度都很小。

## 4. 同进程断线重连

执行命令：

```text
mvn -f game-bot/pom.xml exec:java "-Dgame.bot.mainClass=com.legendary.game.bot.BotLoadApplication" "-Dgame.bot.port=19000" "-Dgame.bot.count=10" "-Dgame.bot.reconnect=true" "-Dgame.bot.account.prefix=load-reconnect-final-"
```

实测输出：

```text
attempts=20
loginSuccesses=20
reconnectSuccesses=10
completedBots=10
failures=0
loginLatencyMillis=p50=3.9257, p95=58.6640, p99=58.7151
sceneLatencyMillis=p50=36.0786, p95=44.7549, p99=46.0196
moveLatencyMillis=p50=8.0798, p95=45.3173, p99=45.3200
```

每个 Bot 都主动关闭第一次连接，再使用同一账号登录；`reconnectSuccesses=10` 表示服务端返回的 `playerId` 与第一次登录保持一致。这个结果只覆盖同一服务进程内的默认 10 秒宽限期，不包含服务重启、跨进程路由和持久化恢复。

## 5. 代码阅读重点

1. `BotLoadApplication.BotLoadRunner` 负责批量连接、完成计数和失败收敛；失败 Bot 也会减少 `remaining`，因此不会让批量任务无限等待。
2. `BotState` 保存单个账号的 `playerId`、输入序号和阶段时间；重连会复用账号并比较新的 `LoginResponse.playerId`。
3. `BotLoadMetrics` 只保存无标签的阶段耗时集合，避免把每个 Bot 账号作为 Prometheus 标签造成高基数。
4. Netty EventLoop 只推进轻量协议状态；重连使用 `NioEventLoopGroup` 调度，不依赖已经关闭的旧 Channel。
5. `game-bot/pom.xml` 用 `game.bot.mainClass` 属性选择 `GameBotApplication` 或 `BotLoadApplication`，避免修改默认入口。

## 6. 尚未验证

- 50、100 个 Bot 的结果和容量边界。
- 消息吞吐量、服务端单请求处理耗时和完整 Tick 分布。
- JFR、GC 停顿、CPU、堆和网络带宽关联分析。
- 多场景、怪物重置、批量攻击和战斗广播压力。
- 服务重启后的角色恢复，以及 Redis/MySQL 引入后的故障路径。

下一次性能实验应先固定测试参数和机器资源，再一次只改变 Bot 数量或消息模型；不能把本文件的 10 Bot 延迟外推成生产容量。
