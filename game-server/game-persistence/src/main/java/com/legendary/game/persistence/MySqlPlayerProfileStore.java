package com.legendary.game.persistence;

import com.legendary.game.player.PlayerProfile;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.game.player.PlayerReward;
import com.legendary.game.player.PlayerRewardStore;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLIntegrityConstraintViolationException;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 使用 MySQL 保存角色长期数据的适配器。
 *
 * <p>数据库操作通过独立的有限线程池执行，不能在 Netty EventLoop 或 Scene Tick 线程中
 * 调用 {@code join()} 等待。登录恢复和奖励保存都属于实时链路外的持久化动作；数据库变慢时，
 * 调用方必须根据业务状态决定是否暂缓登录或记录补偿，而不是阻塞场景线程。</p>
 *
 * <p>当前只维护账号、角色身份、经验和金币。坐标、攻击冷却和怪物状态仍属于 Scene 的运行时
 * 状态，避免把数据库读写误放进每个 Tick。</p>
 */
public final class MySqlPlayerProfileStore implements PlayerProfileStore, PlayerRewardStore {
    private static final Logger log = LoggerFactory.getLogger(MySqlPlayerProfileStore.class);
    private static final String INSERT_SQL = """
            INSERT INTO player_profile (account_name, account_id, player_id, experience, gold)
            VALUES (?, ?, ?, 0, 0)
            """;
    private static final String SELECT_SQL = """
            SELECT account_name, account_id, player_id, experience, gold
            FROM player_profile
            WHERE account_name = ?
            """;
    private static final String SAVE_SQL = """
            UPDATE player_profile
            SET experience = ?, gold = ?, updated_at = CURRENT_TIMESTAMP
            WHERE account_name = ? AND account_id = ? AND player_id = ?
            """;
    private static final String INSERT_REWARD_SQL = """
            INSERT INTO reward_ledger (reward_id, scene_id, player_id, experience, gold)
            VALUES (?, ?, ?, ?, ?)
            """;
    private static final String SELECT_REWARD_SQL = """
            SELECT reward_id, scene_id, player_id, experience, gold
            FROM reward_ledger
            WHERE reward_id = ?
            """;
    private static final String APPLY_REWARD_SQL = """
            UPDATE player_profile
            SET experience = experience + ?, gold = gold + ?, updated_at = CURRENT_TIMESTAMP
            WHERE player_id = ?
            """;

    private final HikariDataSource dataSource;
    private final ExecutorService executor;

    private MySqlPlayerProfileStore(HikariDataSource dataSource, ExecutorService executor) {
        this.dataSource = Objects.requireNonNull(dataSource, "dataSource");
        this.executor = Objects.requireNonNull(executor, "executor");
    }

    /** 建立连接池；密码只从启动参数进入，不写入日志。 */
    public static MySqlPlayerProfileStore connect(
            String jdbcUrl,
            String username,
            String password,
            int poolSize) {
        if (poolSize <= 0) {
            throw new IllegalArgumentException("poolSize must be positive");
        }
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(requireText(jdbcUrl, "jdbcUrl"));
        config.setUsername(requireText(username, "username"));
        config.setPassword(password == null ? "" : password);
        config.setMaximumPoolSize(poolSize);
        config.setMinimumIdle(Math.min(1, poolSize));
        config.setConnectionTimeout(2_000);
        config.setPoolName("legendary-player-mysql");
        HikariDataSource dataSource = new HikariDataSource(config);
        ExecutorService executor = Executors.newFixedThreadPool(poolSize, runnable -> {
            Thread thread = new Thread(runnable, "player-persistence");
            thread.setDaemon(true);
            return thread;
        });
        log.info("MySQL player profile store connected with pool size {}", poolSize);
        return new MySqlPlayerProfileStore(dataSource, executor);
    }

    @Override
    public CompletionStage<LoadResult> loadOrCreate(
            String accountName,
            String accountId,
            String playerId) {
        return CompletableFuture.supplyAsync(
                () -> loadOrCreateBlocking(accountName, accountId, playerId), executor);
    }

    @Override
    public CompletionStage<Void> save(PlayerProfile profile) {
        Objects.requireNonNull(profile, "profile");
        return CompletableFuture.runAsync(() -> saveBlocking(profile), executor);
    }

    @Override
    public CompletionStage<PlayerRewardStore.ApplyResult> apply(PlayerReward reward) {
        Objects.requireNonNull(reward, "reward");
        return CompletableFuture.supplyAsync(() -> applyRewardBlocking(reward), executor);
    }

    @Override
    public void close() {
        executor.shutdown();
        dataSource.close();
    }

    private LoadResult loadOrCreateBlocking(String accountName, String accountId, String playerId) {
        requireText(accountName, "accountName");
        requireText(accountId, "accountId");
        requireText(playerId, "playerId");
        try (Connection connection = dataSource.getConnection()) {
            try (PreparedStatement insert = connection.prepareStatement(INSERT_SQL)) {
                insert.setString(1, accountName);
                insert.setString(2, accountId);
                insert.setString(3, playerId);
                if (insert.executeUpdate() == 1) {
                    return LoadResult.created(new PlayerProfile(accountName, accountId, playerId, 0, 0));
                }
                throw new SQLException("player profile insert did not create a row: " + accountName);
            } catch (SQLIntegrityConstraintViolationException identityConflict) {
                // 并发首次登录时，第二个 INSERT 会命中唯一键。此时再按账号名读取：
                // 如果账号行存在，说明是正常的“已创建”；如果不存在，说明冲突来自
                // 其他账号占用了 account_id/player_id，必须把它作为失败返回，不能静默登录。
                try (PreparedStatement select = connection.prepareStatement(SELECT_SQL)) {
                    select.setString(1, accountName);
                    try (ResultSet resultSet = select.executeQuery()) {
                        if (resultSet.next()) {
                            return LoadResult.loaded(readProfile(resultSet));
                        }
                    }
                }
                return LoadResult.failed(identityConflict);
            }
        } catch (SQLException | RuntimeException exception) {
            return LoadResult.failed(exception);
        }
    }

    private void saveBlocking(PlayerProfile profile) {
        try (Connection connection = dataSource.getConnection();
                PreparedStatement update = connection.prepareStatement(SAVE_SQL)) {
            update.setInt(1, profile.experience());
            update.setInt(2, profile.gold());
            update.setString(3, profile.accountName());
            update.setString(4, profile.accountId());
            update.setString(5, profile.playerId());
            if (update.executeUpdate() != 1) {
                throw new SQLException("player profile identity mismatch: " + profile.accountName());
            }
        } catch (SQLException exception) {
            throw new IllegalStateException("failed to save player profile", exception);
        }
    }

    /**
     * 在一个事务中写入奖励流水并累加角色属性。
     *
     * <p>先写流水、后更新档案，且两步必须一起提交。若只更新档案不写流水，重试任务无法
     * 判断奖励是否已经发过；若只写流水不更新档案，玩家会看到奖励事实存在但经验金币没有
     * 增加。数据库的行锁会让同一角色的并发奖励在 UPDATE 时串行，但不会阻塞 Scene Tick。</p>
     */
    private PlayerRewardStore.ApplyResult applyRewardBlocking(PlayerReward reward) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                insertReward(connection, reward);
                updateProfileReward(connection, reward);
                connection.commit();
                return PlayerRewardStore.ApplyResult.applied();
            } catch (SQLIntegrityConstraintViolationException duplicateCandidate) {
                rollbackQuietly(connection);
                return resolveDuplicateReward(connection, reward, duplicateCandidate);
            } catch (SQLException | RuntimeException exception) {
                rollbackQuietly(connection);
                return PlayerRewardStore.ApplyResult.failed(exception);
            }
        } catch (SQLException | RuntimeException exception) {
            return PlayerRewardStore.ApplyResult.failed(exception);
        }
    }

    private void insertReward(Connection connection, PlayerReward reward) throws SQLException {
        try (PreparedStatement insert = connection.prepareStatement(INSERT_REWARD_SQL)) {
            insert.setString(1, reward.rewardId());
            insert.setString(2, reward.sceneId());
            insert.setString(3, reward.playerId());
            insert.setInt(4, reward.experience());
            insert.setInt(5, reward.gold());
            if (insert.executeUpdate() != 1) {
                throw new SQLException("reward ledger insert did not create a row: " + reward.rewardId());
            }
        }
    }

    private void updateProfileReward(Connection connection, PlayerReward reward) throws SQLException {
        try (PreparedStatement update = connection.prepareStatement(APPLY_REWARD_SQL)) {
            update.setInt(1, reward.experience());
            update.setInt(2, reward.gold());
            update.setString(3, reward.playerId());
            if (update.executeUpdate() != 1) {
                throw new SQLException("player profile not found for reward: " + reward.playerId());
            }
        }
    }

    private PlayerRewardStore.ApplyResult resolveDuplicateReward(
            Connection connection,
            PlayerReward reward,
            SQLIntegrityConstraintViolationException originalFailure) {
        try (PreparedStatement select = connection.prepareStatement(SELECT_REWARD_SQL)) {
            select.setString(1, reward.rewardId());
            try (ResultSet resultSet = select.executeQuery()) {
                if (!resultSet.next()) {
                    // 不是 reward_id 冲突，例如玩家不存在触发了外键约束；不能误报为重复。
                    return PlayerRewardStore.ApplyResult.failed(originalFailure);
                }
                RewardLedgerEntry existing = readRewardLedger(resultSet);
                if (existing.matches(reward)) {
                    return PlayerRewardStore.ApplyResult.duplicate();
                }
                return PlayerRewardStore.ApplyResult.failed(new IllegalStateException(
                        "reward id already exists with different payload: " + reward.rewardId()));
            }
        } catch (SQLException lookupFailure) {
            lookupFailure.addSuppressed(originalFailure);
            return PlayerRewardStore.ApplyResult.failed(lookupFailure);
        }
    }

    private RewardLedgerEntry readRewardLedger(ResultSet resultSet) throws SQLException {
        return new RewardLedgerEntry(
                resultSet.getString("reward_id"),
                resultSet.getString("scene_id"),
                resultSet.getString("player_id"),
                resultSet.getInt("experience"),
                resultSet.getInt("gold"));
    }

    private void rollbackQuietly(Connection connection) {
        try {
            connection.rollback();
        } catch (SQLException rollbackFailure) {
            log.warn("MySQL reward transaction rollback failed", rollbackFailure);
        }
    }

    private PlayerProfile readProfile(ResultSet resultSet) throws SQLException {
        return new PlayerProfile(
                resultSet.getString("account_name"),
                resultSet.getString("account_id"),
                resultSet.getString("player_id"),
                resultSet.getInt("experience"),
                resultSet.getInt("gold"));
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }

    private record RewardLedgerEntry(
            String rewardId,
            String sceneId,
            String playerId,
            int experience,
            int gold) {
        private boolean matches(PlayerReward reward) {
            return rewardId.equals(reward.rewardId())
                    && sceneId.equals(reward.sceneId())
                    && playerId.equals(reward.playerId())
                    && experience == reward.experience()
                    && gold == reward.gold();
        }
    }
}
