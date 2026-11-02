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
- `game-persistence/MySqlPlayerProfileStore`：HikariCP 连接池 + MySQL Connector/J 适配器。
- `game-persistence/src/main/resources/db/schema.sql`：`player_profile` 表结构。
- `deploy/mysql/docker-compose.yml`：项目独立的 MySQL 8.4 LTS 本地环境。

`MySqlPlayerProfileStore` 使用独立的 `player-persistence` 有界线程池执行 JDBC。调用方得到 `CompletionStage` 后不能在 Netty EventLoop 或 Scene Tick 线程调用 `join()`；登录加载和奖励保存的业务时机将在后续小节接入。

## 3. 表结构和身份约束

```sql
account_name  PRIMARY KEY
account_id    UNIQUE
player_id     UNIQUE
experience    UNSIGNED INT
gold          UNSIGNED INT
```

`account_name` 是当前最小登录入口；`account_id` 和 `player_id` 具有唯一约束，避免两个账号共享同一角色身份。`loadOrCreate` 使用数据库唯一键保证并发首次登录不会创建两行档案。

当前适配器发现已有账号时返回数据库中的稳定身份和数值，不使用调用方传入的临时身份覆盖已有记录。真正把这个结果接入 `SessionRegistry` 之前，还需要单独设计“异步登录完成前是否允许创建 Session”的状态机。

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

测试验证：首次账号创建、经验金币保存、再次加载返回同一稳定身份和数值。未设置 `game.mysql.integration=true` 时，普通构建会跳过外部 MySQL 测试。

## 6. 当前边界和复盘问题

- 当前没有把 MySQL 加入服务端启动必需项；数据库适配器完成后，登录接入仍是下一小节。
- 当前没有把坐标、攻击冷却、怪物血量写入 MySQL；这些属于实时场景状态。
- 当前没有实现事务化奖励流水、幂等事件和服务重启后的场景恢复。

复盘问题：

- 为什么 MySQL 连接池不能在 `Scene Tick` 线程中同步等待？
- `account_name`、`account_id` 和 `player_id` 分别解决什么身份问题？
- 为什么首次创建使用数据库唯一键，而不是先 `SELECT` 再 `INSERT`？
- 加载角色失败时，为什么不能把它当成一个全新角色继续登录？
