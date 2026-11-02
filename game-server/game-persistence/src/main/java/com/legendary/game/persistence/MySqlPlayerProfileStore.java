package com.legendary.game.persistence;

import com.legendary.game.player.PlayerProfile;
import com.legendary.game.player.PlayerProfileStore;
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
public final class MySqlPlayerProfileStore implements PlayerProfileStore {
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
}
