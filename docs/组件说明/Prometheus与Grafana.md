# Prometheus 与 Grafana 组件说明

## 1. 组件定位

`Prometheus` 负责按时间间隔主动拉取指标并保存时间序列；`Grafana` 负责查询这些时间序列并展示仪表盘。两者都是观测旁路，不应参与移动、攻击和奖励的实时判定。

```text
Java 游戏服务端
    -> GET /metrics
    -> Prometheus 拉取和保存
    -> Grafana 查询和展示
```

本项目没有把实时服务改造成 Spring Boot Actuator，而是在启动层使用 Micrometer 的 Prometheus Registry 和 JDK 自带 HTTP Server 暴露只读端点。这样可以先学习指标模型和采集链路，不引入与当前阶段无关的 Web 容器。

## 2. 当前指标

- `legendary_online_sessions`：进程内在线 Session 数。
- `legendary_scene_queue_size`：场景命令队列当前长度。
- `legendary_scene_commands_submitted_total`：成功进入队列的命令总数。
- `legendary_scene_commands_rejected_total`：队列满或场景关闭时拒绝的命令总数。
- `legendary_scene_last_tick_duration_nanos`：最近一次 Tick 耗时。
- `legendary_scene_tick_duration_seconds`：Tick 耗时 Timer，可查询 P50/P95/P99。

这些数字是运行时观测值，不是性能承诺。必须在指定机器人数量、消息速率和机器配置下采集后才能分析。

## 3. 启动方式

先启动游戏服务端：

```powershell
mvn -f game-server/game-server-bootstrap/pom.xml exec:java
```

默认端口：

- 游戏 TCP：`9000`
- 指标 HTTP：`9091`

验证指标端点：

```powershell
Invoke-WebRequest http://127.0.0.1:9091/metrics
```

再启动监控容器：

```powershell
docker compose -f deploy/monitoring/docker-compose.yml up -d
```

访问：

- Prometheus：`http://127.0.0.1:29091`
- Grafana：`http://127.0.0.1:3300`

监控 Compose 使用项目独立的容器名和数据卷，不会复用或删除你已有的 `centrifugo-local-prometheus`、`centrifugo-local-grafana` 和 `market-dev-redis`。Prometheus 通过 `host.docker.internal:9091` 抓取 Windows 主机上的游戏服务端。

## 4. 常见误区

1. Prometheus 抓取失败不等于游戏服务失败；游戏主链路不应该等待 Prometheus。
2. Grafana 面板显示为空时，先检查游戏服务端的 `/metrics`，再检查 Prometheus target 状态。
3. Tick P95 不是完整端到端延迟；还需要客户端发送时间、网络排队、场景排队和客户端收到时间。
4. 当前指标是单进程、单场景指标，不能直接代表多服集群容量。

## 5. 复盘问题

1. 为什么服务端暴露的是拉取端点，而不是每次 Tick 主动写 Prometheus？
2. 为什么 `SceneMetrics` 放在 `game-world` 中却不依赖 Micrometer？
3. 为什么队列长度是 Gauge，而提交数量是 Counter？
4. 如果指标 HTTP 端口被占用，为什么服务端应该降级监控而不是让游戏 TCP 服务启动失败？
