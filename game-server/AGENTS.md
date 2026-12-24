# game-server 协作规则与工程约束

本文件是 `game-server` 服务端子系统的专属工程规范，继承仓库根 [AGENTS.md](../AGENTS.md)。

## 1. 模块边界（严禁循环依赖与越权访问）

`game-server` 采用模块化单体，各子模块职责严格隔离：

- `game-server-bootstrap`：应用入口、配置装配、服务启停与优雅停机，不包含业务规则。
- `game-network`：Netty TCP (`9000`) + WebSocket (`9001/ws`) 双协议接入、14 字节帧头与 Protobuf 编解码、`SessionRegistry`、心跳超时、顶号与断线宽限期管理、场景事件到协议包的广播转换。**不直接修改场景实体坐标、血量或战斗数值。**
- `game-world`：`20 Tick/s` 单线程 `Scene` 循环、命令队列（`SceneCommand`）、权威移动/边界/碰撞校验、怪物 AI 与刷怪循环、场景事件（`SceneEvent`）发布。**不直接依赖 Netty `Channel` 或 JDBC/Redis 客户端。**
- `game-battle`：纯战斗规则（技能冷却、范围、命中、伤害、暴击/属性公式等无状态或值对象规则），供 `game-world` 在场景 Tick 内调用，便于独立单元测试。
- `game-player`：角色档案、背包/装备/成长模型及持久化抽象接口（`PlayerProfileStore`、`PlayerRewardStore`），不依赖具体数据库驱动。
- `game-persistence`：MySQL（HikariCP + 异步 JDBC + 幂等流水事务）与 Redis（Lettuce 在线状态/缓存/排行）具体适配器实现。
- `game-observability`：Micrometer + Prometheus HTTP 指标暴露（旁路采集，端口异常不得影响游戏主链路）。

## 2. 线程模型与并发红线

1. **Netty I/O 线程禁止阻塞**：禁止在 Netty Worker `EventLoop` 中直接执行同步 JDBC/MySQL 查询、同步远程 HTTP 调用或耗时计算；所有持久化读写必须走独立异步线程池，结果回到对应连接/场景安全上下文处理。
2. **场景单线程写模型**：单个 `Scene` 内的玩家实体、怪物实体、仇恨列表、掉落物、冷却状态只能由该 `Scene` 的 Tick 线程读写；外部请求一律封装为不可变 `SceneCommand` 入队。
3. **连接代次与防竞态**：断线清理、重复登录顶号、异步加载角色与 Redis 旁路写入必须携带连接/会话代次标识，防止旧连接的延迟回调误删新会话状态。
4. **优雅停机**：停机顺序必须先停止接收新连接、停止场景调度、排空/保存关键状态，再释放 Netty `EventLoopGroup` 与外部连接池。

## 3. 配置表与玩法扩展规范

- 新增怪物类型、技能参数、地图尺寸与阻挡区、掉落表时，优先通过 `config/` 下的 JSON 配置表加载并做启动期合法性校验（缺失必填字段、非法数值时 fail-fast 报错），禁止在 `Scene.java` 中无限堆叠 `if/else` 硬编码。
- 战斗与场景事件发布优先保持“事实驱动”：状态变化由 `Scene` 产生领域事件（`SceneEvent`），由 `SceneEventBroadcaster` 映射为 Protobuf 消息并下发，避免业务层拼装字节帧。

## 4. 验证与交付门槛

每次修改服务端代码后：
- 至少执行受影响模块的聚焦测试，跨模块或协议改动必须执行根目录 `mvn clean test`；
- 新增规则必须补齐正常路径与边界/拒绝路径单测（如越界、冷却未好、距离不足、目标已死亡、重复请求幂等）；
- 涉及 MySQL/Redis 的变更需明确区分默认内存模式测试与显式外部依赖集成测试结果。
