package com.legendary.game.bootstrap;

import com.legendary.game.network.GameServer;
import com.legendary.game.network.SceneEventBroadcaster;
import com.legendary.game.network.session.SessionPresenceRecorder;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.persistence.RedisPresenceStore;
import com.legendary.game.persistence.MySqlPlayerProfileStore;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.game.player.PlayerRewardStore;
import com.legendary.game.observability.GameMetrics;
import com.legendary.game.observability.PrometheusMetricsServer;
import com.legendary.game.world.Scene;
import io.micrometer.prometheusmetrics.PrometheusConfig;
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.time.Duration;

/**
 * 服务端进程入口，负责组装模块和优雅停机。
 *
 * <p>这个类类似 Spring Boot 应用中的启动类，但当前故意不引入 Spring 容器。这样可以
 * 直接看到游戏服务端的模块组装、线程启动和关闭顺序。后续如果增加 Spring Boot 管理
 * 接口，它也只作为外围模块，不负责每次移动和战斗请求。</p>
 */
public final class GameServerApplication {
    private static final Logger log = LoggerFactory.getLogger(GameServerApplication.class);

    /** 防止被当作工具类实例化。 */
    private GameServerApplication() {
    }

    /**
     * 启动场景 Tick 和 Netty 网络服务。
     *
     * <p>端口与外部依赖配置按 {@code JVM -D 系统属性 > 操作系统环境变量 > 默认值} 顺序读取，
     * 例如 {@code -Dgame.ws.port=9001} 或 {@code GAME_WS_PORT=9001}。关闭钩子由 JVM 在正常退出时
     * 调用，用于按序停止场景线程、Netty 线程组和外部连接池。</p>
     */
    public static void main(String[] args) throws Exception {
        ServerConfig config = ServerConfig.fromRuntime();
        int port = config.getInt("game.server.port", "GAME_SERVER_PORT", 9000);
        int wsPort = config.getInt("game.ws.port", "GAME_WS_PORT", 9001);
        int metricsPort = config.getInt("game.metrics.port", "GAME_METRICS_PORT", 9091);
        // 启动层统一组装运行时对象，后续 Scene 和网络层可以共享同一份 Session 状态。
        SessionRegistry sessionRegistry = new SessionRegistry();
        SessionPresenceRecorder presenceRecorder = createPresenceRecorder(config);
        PlayerProfileStore profileStore = createProfileStore(config);
        PrometheusMeterRegistry metricsRegistry = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        GameMetrics gameMetrics = new GameMetrics(metricsRegistry, sessionRegistry);
        Scene scene = new Scene(
                10_000,
                1_000,
                100,
                100,
                event -> {
                },
                gameMetrics);
        PlayerRewardStore rewardStore = profileStore instanceof PlayerRewardStore value ? value : null;
        scene.enableTownSpawnsAndRespawn();
        scene.setEventListener(new SceneEventBroadcaster(sessionRegistry, rewardStore)::onSceneEvent);
        GameServer server = new GameServer(port, wsPort, sessionRegistry, scene, presenceRecorder, profileStore);
        PrometheusMetricsServer metricsServer = null;
        try {
            metricsServer = new PrometheusMetricsServer(metricsPort, metricsRegistry);
        } catch (java.io.IOException exception) {
            // 监控端口被占用时只降级观测能力，不能让游戏 TCP 主链路无法启动。
            log.warn("Prometheus metrics disabled because port {} is unavailable", metricsPort, exception);
        }
        PrometheusMetricsServer finalMetricsServer = metricsServer;
        // 关闭顺序：先停止场景命令处理，再释放网络资源，避免新请求继续进入已关闭场景。
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            scene.close();
            server.close();
            if (finalMetricsServer != null) {
                finalMetricsServer.close();
            }
            presenceRecorder.close();
            if (profileStore != null) {
                profileStore.close();
            }
        }, "game-server-shutdown"));

        scene.start();
        if (metricsServer != null) {
            metricsServer.start();
        }
        server.start();
        log.info("Game server started");
        if (metricsServer != null) {
            log.info("Prometheus metrics listening on port {}", metricsPort);
        }
        server.awaitClose();
    }

    /**
     * Redis 是在线状态旁路，默认关闭以保证没有 Redis 时仍能启动实时服务。
     * 开启后连接失败会直接阻止启动，避免用户误以为 Redis 在线状态已经生效。
     */
    private static SessionPresenceRecorder createPresenceRecorder(ServerConfig config) {
        if (!config.getBoolean("game.redis.enabled", "GAME_REDIS_ENABLED", false)) {
            log.info("Redis presence is disabled; using in-process session state only");
            return SessionPresenceRecorder.noop();
        }

        String host = config.getString("game.redis.host", "GAME_REDIS_HOST", "127.0.0.1");
        int port = config.getInt("game.redis.port", "GAME_REDIS_PORT", 6379);
        String password = config.getString("game.redis.password", "GAME_REDIS_PASSWORD", "");
        String keyPrefix = config.getString("game.redis.key-prefix", "GAME_REDIS_KEY_PREFIX", "legendary:presence");
        long ttlSeconds = config.getLong("game.redis.ttl.seconds", "GAME_REDIS_TTL_SECONDS", 45L);
        return RedisPresenceStore.connect(host, port, password, keyPrefix, Duration.ofSeconds(ttlSeconds));
    }

    /**
     * MySQL 角色档案默认关闭，避免只想运行实时内存切片时被外部数据库绑住。
     * 显式开启后，连接失败会阻止启动，避免服务在“看似登录成功但没有长期数据”的状态下运行。
     */
    private static PlayerProfileStore createProfileStore(ServerConfig config) {
        if (!config.getBoolean("game.mysql.enabled", "GAME_MYSQL_ENABLED", false)) {
            log.info("MySQL player profile is disabled; using in-process identity state only");
            return null;
        }

        String url = config.getString(
                "game.mysql.url", "GAME_MYSQL_URL", "jdbc:mysql://127.0.0.1:3306/legendary_game");
        String username = config.getString("game.mysql.username", "GAME_MYSQL_USERNAME", "legendary");
        String password = config.getString("game.mysql.password", "GAME_MYSQL_PASSWORD", "legendary");
        int poolSize = config.getInt("game.mysql.pool-size", "GAME_MYSQL_POOL_SIZE", 4);
        return MySqlPlayerProfileStore.connect(url, username, password, poolSize);
    }
}
