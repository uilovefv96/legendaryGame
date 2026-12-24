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
     * <p>端口通过 JVM 系统参数读取，例如 {@code -Dgame.server.port=9001}；没有配置时
     * 使用 9000。关闭钩子由 JVM 在正常退出时调用，用于停止场景线程和 Netty 线程组。</p>
     */
    public static void main(String[] args) throws Exception {
        int port = Integer.getInteger("game.server.port", 9000);
        int wsPort = Integer.getInteger("game.ws.port", 9001);
        int metricsPort = Integer.getInteger("game.metrics.port", 9091);
        // 启动层统一组装运行时对象，后续 Scene 和网络层可以共享同一份 Session 状态。
        SessionRegistry sessionRegistry = new SessionRegistry();
        SessionPresenceRecorder presenceRecorder = createPresenceRecorder();
        PlayerProfileStore profileStore = createProfileStore();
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
    private static SessionPresenceRecorder createPresenceRecorder() {
        if (!Boolean.getBoolean("game.redis.enabled")) {
            log.info("Redis presence is disabled; using in-process session state only");
            return SessionPresenceRecorder.noop();
        }

        String host = System.getProperty("game.redis.host", "127.0.0.1");
        int port = Integer.getInteger("game.redis.port", 6379);
        String password = System.getProperty("game.redis.password", "");
        String keyPrefix = System.getProperty("game.redis.key-prefix", "legendary:presence");
        long ttlSeconds = Long.getLong("game.redis.ttl.seconds", 45L);
        return RedisPresenceStore.connect(host, port, password, keyPrefix, Duration.ofSeconds(ttlSeconds));
    }

    /**
     * MySQL 角色档案默认关闭，避免只想运行实时内存切片时被外部数据库绑住。
     * 显式开启后，连接失败会阻止启动，避免服务在“看似登录成功但没有长期数据”的状态下运行。
     */
    private static PlayerProfileStore createProfileStore() {
        if (!Boolean.getBoolean("game.mysql.enabled")) {
            log.info("MySQL player profile is disabled; using in-process identity state only");
            return null;
        }

        String url = System.getProperty(
                "game.mysql.url", "jdbc:mysql://127.0.0.1:3306/legendary_game");
        String username = System.getProperty("game.mysql.username", "legendary");
        String password = System.getProperty("game.mysql.password", "legendary");
        int poolSize = Integer.getInteger("game.mysql.pool-size", 4);
        return MySqlPlayerProfileStore.connect(url, username, password, poolSize);
    }
}
