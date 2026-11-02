# MySQL 组件说明

## 1. 组件定位

MySQL 负责保存需要跨进程、跨重启继续存在的业务事实。本阶段只落地一个最小角色档案：账号名、稳定账号 ID、稳定玩家 ID、经验和金币。

Redis 当前只保存短期在线状态，Scene 只保存运行时坐标、怪物和战斗状态。三者边界如下：

```text
MySQL      -> 长期角色事实，服务重启后仍存在
Redis      -> 在线状态、最后心跳和短期 TTL
Scene      -> 当前地图内的实时状态，由 scene-tick 串行修改
```

这不是把每次移动写入数据库。移动、攻击和 Tick 不能等待 JDBC，否则数据库抖动会直接阻塞实时链路。

## 2. 当前实现

- `game-player/PlayerProfile`：角色长期数据模型，只包含稳定身份、经验和金币。
- `game-player/PlayerProfileStore`：异步存储端口，明确区分加载成功、首次创建和失败。
- `game-player/PlayerRewardStore`：奖励事实持久化端口，明确区分首次应用、重复应用和失败。
- `game-persistence/MySqlPlayerProfileStore`：HikariCP 连接池 + MySQL Connector/J 适配器。
- `game-persistence/src/main/resources/db/schema.sql`：`player_profile` 和 `reward_ledger` 表结构。
- `deploy/mysql/docker-compose.yml`：项目独立的 MySQL 8.4 LTS 本地环境。

`MySqlPlayerProfileStore` 使用独立的 `player-persistence` 有界线程池执行 JDBC。调用方得到 `CompletionStage` 后不能在 Netty EventLoop 或 Scene Tick 线程调用 `join()`。

当前奖励持久化使用 `reward_ledger`：`reward_id` 是唯一主键，角色档案更新和流水插入在同一个事务中完成。数据库返回重复键时，适配器会核对已有流水的场景、玩家、经验和金币，只有完全相同才返回 `DUPLICATE`；相同编号但内容不同视为失败，避免把两个不同奖励错误合并。

现有 Docker 数据卷已经初始化过 `player_profile` 时，新增表需要执行一次可重复的 `schema.sql`，或后续改造成正式版本化迁移。当前项目还没有引入 Flyway/Liquibase，因此不把 `schema.sql` 当作生产迁移工具。

## 3. 表结构和身份约束

```sql
account_name  PRIMARY KEY
account_id    UNIQUE
player_id     UNIQUE
experience    UNSIGNED INT
gold          UNSIGNED INT
```

`account_name` 是当前最小登录入口；`account_id` 和 `player_id` 具有唯一约束，避免两个账号共享同一角色身份。`loadOrCreate` 使用数据库唯一键保证并发首次登录不会创建两行档案。

当前适配器发现已有账号时返回数据库中的稳定身份和数值，不使用调用方传入的临时身份覆盖已有记录。登录开启 MySQL 后，`SessionRegistry.loginAsync` 会先等待这个结果，再在 Channel 的 EventLoop 注册 Session；数据库失败不会降级成一个全新角色。

## 4. 运行本地 MySQL

本配置使用独立容器名 `legendary-mysql` 和独立数据卷 `legendary-mysql-data`，不会停止、删除或复用现有 PostgreSQL、Redis 容器：

```powershell
docker compose -f deploy/mysql/docker-compose.yml up -d
docker compose -f deploy/mysql/docker-compose.yml ps
```

默认连接参数：

```text
jdbc:mysql://127.0.0.1:3306/legendary_game
username=legendary
password=legendary
```

密码只用于本地学习环境，不应复制到生产配置或提交到真实项目。

## 5. 验证

先执行不依赖外部数据库的测试：

```powershell
mvn -pl game-server/game-player,game-server/game-persistence -am test
```

确认 MySQL 健康后执行显式集成测试：

```powershell
mvn -pl game-server/game-persistence -am test `
  "-Dgame.mysql.integration=true" `
  "-Dgame.mysql.url=jdbc:mysql://127.0.0.1:3306/legendary_game" `
  "-Dgame.mysql.username=legendary" `
  "-Dgame.mysql.password=legendary"
```

测试验证：首次账号创建、经验金币保存、再次加载返回同一稳定身份和数值；另有一次启用 MySQL 的真实服务端 + Bot 联调，确认登录返回数据库生成的稳定 `accountId/playerId`。未设置 `game.mysql.integration=true` 时，普通构建会跳过外部 MySQL 测试。

## 6. 登录接入和配置

服务端默认保持原来的进程内登录，只有显式设置 `-Dgame.mysql.enabled=true` 才启用 MySQL 角色加载：

```powershell
mvn -f game-server/game-server-bootstrap/pom.xml exec:java `
  "-Dgame.mysql.enabled=true" `
  "-Dgame.mysql.url=jdbc:mysql://127.0.0.1:3306/legendary_game" `
  "-Dgame.mysql.username=legendary" `
  "-Dgame.mysql.password=legendary"
```

登录状态按以下顺序变化：

```text
收到 LoginRequest
    -> 异步 loadOrCreate
    -> 成功：切回 Channel EventLoop，注册 Session，返回 OK
    -> 失败：不注册 Session，返回 PLAYER_PROFILE_UNAVAILABLE
    -> 同一连接重复登录：返回 LOGIN_IN_PROGRESS
```

MySQL 的 JDBC 线程池不执行 Session 或 Scene 修改；持久化线程只产生 `LoadResult`，网络 EventLoop 才完成连接绑定。这样可以明确回答“数据库慢时会不会卡住网络线程”：不会，但登录会等待或失败，不能提前进入场景。

## 7. 当前边界和复盘问题

- MySQL 仍不是默认启动必需项；显式开启后连接失败会阻止服务启动，避免出现无长期数据的假登录。
- 当前没有把坐标、攻击冷却、怪物血量写入 MySQL；这些属于实时场景状态。
- 奖励流水、事务化角色累加和 `rewardId` 幂等已经实现；数据库失败后的补偿队列、人工重试接口和完整服务重启端到端验收仍未实现。

复盘问题：

- 为什么 MySQL 连接池不能在 `Scene Tick` 线程中同步等待？
- `account_name`、`account_id` 和 `player_id` 分别解决什么身份问题？
- 为什么首次创建使用数据库唯一键，而不是先 `SELECT` 再 `INSERT`？
- 加载角色失败时，为什么不能把它当成一个全新角色继续登录？
- 为什么数据库回调完成后还要切回 Channel 的 EventLoop 才能注册 Session？
- 同一连接重复发送两个登录请求时，为什么返回 `LOGIN_IN_PROGRESS` 比覆盖前一个请求更容易保证状态一致？
- 为什么奖励流水和角色档案更新必须在同一个 MySQL 事务中？
- 为什么同一 `rewardId` 的重复提交不能再次累加经验和金币？
