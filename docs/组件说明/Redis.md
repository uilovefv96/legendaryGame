# Redis 组件说明

## 1. 组件定位

Redis 是内存优先的键值数据库，常用于短期状态、缓存、分布式协调和排行榜。本项目第一版只把它用于 Session 在线状态旁路和短期重连观察，不把 Redis 放进 `Scene Tick -> 移动/攻击/奖励` 的同步判定链路。

## 2. 为什么现在引入

项目已经有进程内 `SessionRegistry`，它足以支持单进程实时切片，但服务重启或未来多进程时，其他实例无法观察在线状态。Redis 可以先补齐一个可解释的小能力：按账号记录当前 `sessionId`、`playerId`、连接代次和最后心跳，并用 TTL 避免异常宕机留下永久在线标记。

这不是角色持久化。Redis 中的在线记录丢失不会恢复经验、背包或场景实体；长期数据仍应由 MySQL 负责。

## 3. 当前实现

### 模块和入口

- `game-server/game-persistence`：Redis 适配器模块。
- `RedisPresenceStore`：使用 Lettuce 异步 API 和 Redis Hash。
- `SessionPresenceRecorder`：`game-network` 定义的存储端口，网络模块不依赖具体 Redis 类。
- `GameServerApplication`：通过 JVM 参数可选开启 Redis。

### Key 模型

```text
<key-prefix>:<accountName>
```

Hash 字段：`accountName`、`accountId`、`playerId`、`sessionId`、`connectionGeneration`、`lastHeartbeatMillis`。

默认前缀是 `legendary:presence`，默认 TTL 是 45 秒。登录和心跳都使用 Lua 脚本同时写字段和刷新 TTL；下线脚本比较 `sessionId` 与 `connectionGeneration`，旧连接的延迟回调不能删除新连接在线状态。

## 4. 线程和故障边界

`GameMessageDispatcher` 运行在 Netty EventLoop，只提交异步 Redis 命令，不调用同步 `get()` 或等待 Future。Redis 写入失败只记录警告；实时请求仍由进程内 Session 和 Scene 继续处理。

Redis 不负责：

- 玩家最终坐标、攻击命中、伤害和奖励。
- 场景命令顺序和 Tick 调度。
- 服务重启后的角色、背包和装备恢复。
- 多服路由和顶号的最终一致性协议。

开启 Redis 时，如果初始连接失败，服务端启动会失败。这是有意的配置错误显性化：用户明确要求 Redis 在线状态时，不能悄悄退回内存实现并让验收结果失真。默认关闭时，服务端不需要 Redis 也能运行。

## 5. 运行参数

```text
-Dgame.redis.enabled=true
-Dgame.redis.host=127.0.0.1
-Dgame.redis.port=6379
-Dgame.redis.password=<本机 Redis 密码>
-Dgame.redis.key-prefix=legendary:presence
-Dgame.redis.ttl.seconds=45
```

服务端实时端口和监控端口的参数保持不变。Redis 使用现有 `market-dev-redis` 的本地映射端口，不创建新容器，也不修改现有容器数据。

## 6. 验证

先确认 Redis 可读，再执行集成测试：

```text
docker exec market-dev-redis redis-cli ping
mvn -pl game-server/game-persistence -am test -Dgame.redis.integration=true
```

测试验证四件事：在线记录可读取、心跳刷新时间、旧代次下线回调不会删除新 Session、当前代次下线会删除记录。未设置 `game.redis.integration=true` 时测试会跳过外部 Redis，普通 `mvn clean test` 仍然不强制依赖 Docker。

## 7. 复盘问题

- 为什么在线状态使用 TTL，而不是只依赖 `channelInactive`？
- 为什么 `recordOffline` 需要同时比较 `sessionId` 和 `connectionGeneration`？
- Redis 不可用时，为什么实时移动仍可以继续？这会牺牲什么能力？
- Redis 在线状态和 MySQL 角色持久化分别解决什么问题？
- 如果以后多个游戏进程都写同一账号，当前 Key 模型还缺什么路由和租约约束？
