package com.legendary.game.observability;

import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.world.SceneMetrics;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.Objects;

/**
 * 游戏服务端核心运行指标。
 *
 * <p>指标只记录观测数据，不参与任何实时判定。即使 Prometheus 暂停抓取，Counter、Gauge
 * 和 Timer 仍然只是本地内存对象，不会让 Scene 命令失败；真正的采集由 Prometheus 通过
 * {@code /metrics} 拉取。</p>
 */
public final class GameMetrics implements SceneMetrics {
    private final Counter sceneCommandsSubmitted;
    private final Counter sceneCommandsRejected;
    private final Counter sceneTicks;
    private final Timer sceneTickDuration;
    private final AtomicInteger sceneQueueSize = new AtomicInteger();
    private final AtomicInteger scenePlayers = new AtomicInteger();
    private final AtomicInteger sceneMonsters = new AtomicInteger();
    private final AtomicLong sceneLastTickDurationNanos = new AtomicLong();

    public GameMetrics(MeterRegistry registry, SessionRegistry sessionRegistry) {
        Objects.requireNonNull(registry, "registry");
        Objects.requireNonNull(sessionRegistry, "sessionRegistry");

        sceneCommandsSubmitted = Counter.builder("legendary_scene_commands_submitted_total")
                .description("进入场景队列的命令数量")
                .register(registry);
        sceneCommandsRejected = Counter.builder("legendary_scene_commands_rejected_total")
                .description("因场景关闭或队列已满而拒绝的命令数量")
                .register(registry);
        sceneTicks = Counter.builder("legendary_scene_ticks_total")
                .description("场景 Tick 执行次数")
                .register(registry);
        sceneTickDuration = Timer.builder("legendary_scene_tick_duration")
                .description("场景 Tick 执行耗时")
                .publishPercentiles(0.5, 0.95, 0.99)
                .register(registry);
        Gauge.builder("legendary_scene_queue_size", sceneQueueSize, AtomicInteger::get)
                .description("场景命令队列当前长度")
                .register(registry);
        Gauge.builder("legendary_scene_players", scenePlayers, AtomicInteger::get)
                .description("场景内当前玩家实体数")
                .register(registry);
        Gauge.builder("legendary_scene_monsters", sceneMonsters, AtomicInteger::get)
                .description("场景内当前怪物实体数")
                .register(registry);
        Gauge.builder("legendary_scene_last_tick_duration_nanos", sceneLastTickDurationNanos, AtomicLong::get)
                .description("最近一次场景 Tick 的执行耗时，单位纳秒")
                .register(registry);
        Gauge.builder("legendary_online_sessions", sessionRegistry, SessionRegistry::onlineCount)
                .description("当前进程在线 Session 数")
                .register(registry);
    }

    @Override
    public void commandSubmitted(int queueSize) {
        sceneCommandsSubmitted.increment();
        sceneQueueSize.set(queueSize);
    }

    @Override
    public void commandRejected() {
        sceneCommandsRejected.increment();
    }

    @Override
    public void tickCompleted(long durationNanos, int processedCommands, int queueSize,
                              int playerCount, int monsterCount) {
        sceneTicks.increment();
        sceneTickDuration.record(durationNanos, java.util.concurrent.TimeUnit.NANOSECONDS);
        sceneLastTickDurationNanos.set(durationNanos);
        sceneQueueSize.set(queueSize);
        scenePlayers.set(playerCount);
        sceneMonsters.set(monsterCount);
    }
}
