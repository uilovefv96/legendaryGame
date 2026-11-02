package com.legendary.game.persistence;

import com.legendary.game.network.session.ClientSession;
import com.legendary.game.network.session.SessionPresenceRecorder;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisURI;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.async.RedisAsyncCommands;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CompletionStage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 使用 Redis Hash 保存短期在线状态的实现。
 *
 * <p>Redis 只记录 Session 的旁路状态，不参与 Scene Tick 的移动、攻击和奖励判定。写入使用
 * Lettuce 异步 API；网络线程提交命令后立即返回，Redis 超时或不可用时由网络层记录警告，
 * 不把外部存储故障放大成玩家请求失败。</p>
 *
 * <p>写入和过期设置放在同一段 Lua 脚本中，避免只完成 HSET 而没有 TTL。下线脚本同时比较
 * {@code sessionId} 和 {@code connectionGeneration}，防止旧连接延迟回调删除新连接的状态。</p>
 */
public final class RedisPresenceStore implements SessionPresenceRecorder {
    private static final Logger log = LoggerFactory.getLogger(RedisPresenceStore.class);
    private static final String ONLINE_SCRIPT = """
            local currentGeneration = redis.call('HGET', KEYS[1], 'connectionGeneration')
            if currentGeneration == false or tonumber(currentGeneration) <= tonumber(ARGV[5]) then
                redis.call('HSET', KEYS[1],
                    'accountName', ARGV[1],
                    'accountId', ARGV[2],
                    'playerId', ARGV[3],
                    'sessionId', ARGV[4],
                    'connectionGeneration', ARGV[5],
                    'lastHeartbeatMillis', ARGV[6])
                redis.call('EXPIRE', KEYS[1], ARGV[7])
                return 1
            end
            return 0
            """;
    private static final String OFFLINE_SCRIPT = """
            if redis.call('HGET', KEYS[1], 'sessionId') == ARGV[1]
                and redis.call('HGET', KEYS[1], 'connectionGeneration') == ARGV[2] then
                return redis.call('DEL', KEYS[1])
            end
            return 0
            """;

    private final RedisClient client;
    private final StatefulRedisConnection<String, String> connection;
    private final RedisAsyncCommands<String, String> commands;
    private final String keyPrefix;
    private final long ttlSeconds;

    private RedisPresenceStore(
            RedisClient client,
            StatefulRedisConnection<String, String> connection,
            String keyPrefix,
            Duration ttl) {
        this.client = Objects.requireNonNull(client, "client");
        this.connection = Objects.requireNonNull(connection, "connection");
        this.commands = connection.async();
        this.keyPrefix = requireText(keyPrefix, "keyPrefix");
        Objects.requireNonNull(ttl, "ttl");
        if (ttl.isZero() || ttl.isNegative() || ttl.getSeconds() <= 0) {
            throw new IllegalArgumentException("ttl must contain at least one positive second");
        }
        this.ttlSeconds = ttl.getSeconds();
    }

    /** 建立一个长生命周期 Redis 连接；应用关闭时必须调用 {@link #close()}。 */
    public static RedisPresenceStore connect(String host, int port, String keyPrefix, Duration ttl) {
        return connect(host, port, "", keyPrefix, ttl);
    }

    /** 建立带可选密码的 Redis 连接；密码只从运行参数传入，不写入日志。 */
    public static RedisPresenceStore connect(
            String host,
            int port,
            String password,
            String keyPrefix,
            Duration ttl) {
        RedisURI.Builder builder = RedisURI.Builder.redis(host, port)
                .withTimeout(Duration.ofSeconds(2))
                ;
        if (password != null && !password.isBlank()) {
            builder.withAuthentication("default", password);
        }
        RedisURI uri = builder.build();
        RedisClient client = RedisClient.create(uri);
        try {
            StatefulRedisConnection<String, String> connection = client.connect();
            log.info("Redis presence store connected to {}:{}", host, port);
            return new RedisPresenceStore(client, connection, keyPrefix, ttl);
        } catch (RuntimeException exception) {
            client.shutdown();
            throw exception;
        }
    }

    @Override
    public CompletionStage<Void> recordOnline(ClientSession session) {
        return write(session, session.lastHeartbeatMillis());
    }

    @Override
    public CompletionStage<Void> recordHeartbeat(ClientSession session, long serverTimeMillis) {
        return write(session, serverTimeMillis);
    }

    @Override
    public CompletionStage<Void> recordOffline(ClientSession session) {
        String key = key(session.accountName());
        return commands.eval(
                        OFFLINE_SCRIPT,
                        ScriptOutputType.INTEGER,
                        new String[]{key},
                        session.sessionId(),
                        Long.toString(session.connectionGeneration()))
                .thenApply(ignored -> null);
    }

    /** 供可重复集成测试和管理查询读取当前短期在线状态。 */
    public CompletionStage<Optional<PresenceRecord>> find(String accountName) {
        return commands.hgetall(key(accountName)).thenApply(this::toRecord);
    }

    @Override
    public void close() {
        connection.close();
        client.shutdown();
    }

    private CompletionStage<Void> write(ClientSession session, long heartbeatMillis) {
        return commands.eval(
                        ONLINE_SCRIPT,
                        ScriptOutputType.INTEGER,
                        new String[]{key(session.accountName())},
                        session.accountName(),
                        session.accountId(),
                        session.playerId(),
                        session.sessionId(),
                        Long.toString(session.connectionGeneration()),
                        Long.toString(heartbeatMillis),
                        Long.toString(ttlSeconds))
                .thenApply(ignored -> null);
    }

    private Optional<PresenceRecord> toRecord(Map<String, String> fields) {
        if (fields.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new PresenceRecord(
                fields.get("accountName"),
                fields.get("accountId"),
                fields.get("playerId"),
                fields.get("sessionId"),
                Long.parseLong(fields.get("connectionGeneration")),
                Long.parseLong(fields.get("lastHeartbeatMillis"))));
    }

    private String key(String accountName) {
        return keyPrefix + ":" + requireText(accountName, "accountName");
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }

    public record PresenceRecord(
            String accountName,
            String accountId,
            String playerId,
            String sessionId,
            long connectionGeneration,
            long lastHeartbeatMillis) {
    }
}
