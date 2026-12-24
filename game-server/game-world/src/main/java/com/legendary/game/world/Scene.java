package com.legendary.game.world;

import com.legendary.game.battle.AttackRules;
import java.util.Objects;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 单场景 Tick 线程。
 *
 * <p>场景是游戏服务端的核心串行化边界：玩家、怪物和战斗状态原则上只在场景线程
 * 中修改。网络线程收到移动或攻击请求后，不直接调用实体对象，而是把一个命令放入
 * {@code commandQueue}，由下一次 Tick 按顺序执行。</p>
 *
 * <p>这样做的好处是减少场景对象之间的并发修改和锁竞争，也让同一个 Tick 内的命令
 * 顺序可测试、可复盘。代价是命令不会立即执行，而是要等待下一个 Tick；后续需要通过
 * Tick 耗时、队列长度和处理数量来观察系统是否积压。</p>
 */
public final class Scene implements AutoCloseable {
    private static final Logger log = LoggerFactory.getLogger(Scene.class);

    /** 当前阶段只开放一个默认场景，避免在进入场景之前引入场景路由复杂度。 */
    public static final String DEFAULT_SCENE_ID = "default-scene";
    /** 第一版地图使用固定整数坐标，合法坐标范围为 0（含）到宽高（不含）。 */
    private static final int DEFAULT_MAP_WIDTH = 100;
    private static final int DEFAULT_MAP_HEIGHT = 100;
    /** 20 Tick/s 的调度周期；这是调度目标，不是性能承诺。 */
    public static final long TICK_PERIOD_MILLIS = 50;
    /** 当前阶段用于防止单次 Tick 无限消耗积压命令的默认上限。 */
    private static final int DEFAULT_MAX_COMMANDS_PER_TICK = 1_000;
    /** 当前阶段用于限制跨线程待处理命令数量的默认容量。 */
    private static final int DEFAULT_QUEUE_CAPACITY = 10_000;

    /**
     * 网络线程向场景提交的命令队列。
     *
     * <p>使用有界队列是为了让积压成为可观察的失败状态，而不是让内存随着输入速率无限
     * 增长。队列满时由提交方决定是否丢弃、限流或返回业务错误；当前阶段只返回
     * {@code false}，暂不制定具体的移动丢弃策略。</p>
     */
    private final BlockingQueue<SceneCommand> commandQueue;
    /** 单次 Tick 最多处理的命令数，避免积压时饿死实体更新和广播。 */
    private final int maxCommandsPerTick;
    private final int mapWidth;
    private final int mapHeight;
    private final SceneMetrics metrics;
    /** 场景状态变化的输出端口，由网络层或测试注入。 */
    private volatile SceneEventListener eventListener;
    /**
     * 当前场景中的玩家状态。
     *
     * <p>这个 Map 只允许在 {@code scene-tick} 线程读写。网络线程只能通过
     * {@link SceneCommand} 间接改变它。</p>
     */
    private final Map<String, ScenePlayerSnapshot> playersById = new LinkedHashMap<>();
    /** 当前场景的怪物状态，只允许 scene-tick 线程修改。 */
    private final Map<String, MonsterState> monstersById = new LinkedHashMap<>();
    /** 开启自动刷新后记录各怪物的出生点与刷新延迟（仅在 scene-tick 线程访问）。 */
    private final Map<String, MonsterSpawnPoint> spawnPointsById = new LinkedHashMap<>();
    private final Map<String, Long> pendingRespawnTickById = new LinkedHashMap<>();
    private boolean autoRespawnEnabled;
    private static final long MONSTER_RESPAWN_DELAY_TICKS = 120;
    /** 攻击输入序号和冷却都属于场景状态，不能由网络线程直接更新。 */
    private final Map<String, Integer> lastAttackInputByPlayer = new LinkedHashMap<>();
    private final Map<String, Long> lastAttackTickByPlayer = new LinkedHashMap<>();
    /** 场景 Tick 序号用于实现确定性的技能冷却。 */
    private long tickSequence;
    /** 单线程调度器；它保证当前场景的 Tick 不会被多个线程同时执行。 */
    private final ScheduledExecutorService tickExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread thread = new Thread(r, "scene-tick");
        thread.setDaemon(true);
        return thread;
    });
    /** 防止重复 start 导致同一个场景被多个定时任务同时驱动。 */
    private final AtomicBoolean started = new AtomicBoolean();
    /** 防止 close 后继续接受新命令。 */
    private final AtomicBoolean closed = new AtomicBoolean();
    /**
     * 断线宽限期的代次记录。它允许旧连接的延迟任务在新连接建立后失效，避免误删恢复中的玩家。
     */
    private final ConcurrentMap<String, Long> latestConnectionGeneration = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, PendingLeave> pendingLeaves = new ConcurrentHashMap<>();

    public Scene() {
        this(DEFAULT_QUEUE_CAPACITY, DEFAULT_MAX_COMMANDS_PER_TICK,
                DEFAULT_MAP_WIDTH, DEFAULT_MAP_HEIGHT, event -> {
                }, SceneMetrics.NOOP);
    }

    /**
     * 创建可配置的场景。
     *
     * @param queueCapacity 命令队列容量，必须大于 0
     * @param maxCommandsPerTick 单次 Tick 最多处理的命令数，必须大于 0
     */
    public Scene(int queueCapacity, int maxCommandsPerTick) {
        this(queueCapacity, maxCommandsPerTick, DEFAULT_MAP_WIDTH, DEFAULT_MAP_HEIGHT, event -> {
        }, SceneMetrics.NOOP);
    }

    /**
     * 创建带事件监听器的场景。
     *
     * @param eventListener 状态变化监听器；不能为空
     */
    public Scene(int queueCapacity, int maxCommandsPerTick, SceneEventListener eventListener) {
        this(queueCapacity, maxCommandsPerTick, DEFAULT_MAP_WIDTH, DEFAULT_MAP_HEIGHT, eventListener,
                SceneMetrics.NOOP);
    }

    /**
     * 创建可配置地图边界的场景。
     *
     * @param mapWidth 地图横向大小，合法 x 为 {@code [0, mapWidth)
     * @param mapHeight 地图纵向大小，合法 y 为 {@code [0, mapHeight)
     */
    public Scene(
            int queueCapacity,
            int maxCommandsPerTick,
            int mapWidth,
            int mapHeight,
            SceneEventListener eventListener) {
        this(queueCapacity, maxCommandsPerTick, mapWidth, mapHeight, eventListener, SceneMetrics.NOOP);
    }

    /** 创建带监控指标适配器的场景；指标适配器不能改变场景状态。 */
    public Scene(
            int queueCapacity,
            int maxCommandsPerTick,
            int mapWidth,
            int mapHeight,
            SceneEventListener eventListener,
            SceneMetrics metrics) {
        if (queueCapacity <= 0) {
            throw new IllegalArgumentException("queueCapacity must be positive");
        }
        if (maxCommandsPerTick <= 0) {
            throw new IllegalArgumentException("maxCommandsPerTick must be positive");
        }
        if (mapWidth <= 0 || mapHeight <= 0) {
            throw new IllegalArgumentException("map dimensions must be positive");
        }
        this.commandQueue = new ArrayBlockingQueue<>(queueCapacity);
        this.maxCommandsPerTick = maxCommandsPerTick;
        this.mapWidth = mapWidth;
        this.mapHeight = mapHeight;
        this.eventListener = Objects.requireNonNull(eventListener, "eventListener");
        this.metrics = Objects.requireNonNull(metrics, "metrics");
        monstersById.put("monster-001", new MonsterState("monster-001", 1, 0, 20));
        spawnPointsById.put("monster-001", new MonsterSpawnPoint("monster-001", 1, 0, 20));
    }

    /**
     * 为正式游玩的古镇场景启用多怪分布与击杀后自动刷新。
     *
     * <p>该方法需在 {@link #start()} 之前调用，避免影响仅测试单怪行为的单元测试。</p>
     */
    public void enableTownSpawnsAndRespawn() {
        autoRespawnEnabled = true;
        registerSpawn("monster-002", 3, 0, 30);
        registerSpawn("monster-003", 0, 3, 25);
    }

    private void registerSpawn(String monsterId, int x, int y, int maxHealth) {
        MonsterSpawnPoint point = new MonsterSpawnPoint(monsterId, x, y, maxHealth);
        spawnPointsById.put(monsterId, point);
        monstersById.putIfAbsent(monsterId, new MonsterState(monsterId, x, y, maxHealth));
    }

    /**
     * 启动场景循环。
     *
     * <p>50 毫秒一次等价于目标 20 Tick/s。这里的周期是调度目标，不是性能承诺；如果
     * 某次 Tick 执行超过 50 毫秒，后续需要通过指标判断是否发生积压。</p>
     */
    public void start() {
        if (closed.get()) {
            throw new IllegalStateException("scene is already closed");
        }
        if (started.compareAndSet(false, true)) {
            tickExecutor.scheduleAtFixedRate(this::tick, 0, TICK_PERIOD_MILLIS, TimeUnit.MILLISECONDS);
        }
    }

    /**
     * 投递场景命令。
     *
     * <p>调用方可以来自 Netty EventLoop 或测试线程。方法返回 {@code false} 时表示队列
     * 已满或场景已关闭，调用方不能把“提交成功”当作“命令已经执行”。</p>
     */
    public boolean submit(SceneCommand command) {
        Objects.requireNonNull(command, "command");
        if (closed.get() || !commandQueue.offer(command)) {
            metrics.commandRejected();
            return false;
        }
        metrics.commandSubmitted(commandQueue.size());
        return true;
    }

    /**
     * 为断线玩家安排延迟离场。
     *
     * <p>调度器线程只负责到期后投递命令，玩家 Map 仍然只由 scene-tick 线程修改。连接代次
     * 是关键：旧连接的任务即使晚于新连接回调，也不能覆盖新连接的取消操作。</p>
     */
    public void scheduleLeave(String playerId, long connectionGeneration, long gracePeriodMillis) {
        Objects.requireNonNull(playerId, "playerId");
        if (gracePeriodMillis < 0) {
            throw new IllegalArgumentException("gracePeriodMillis must not be negative");
        }
        // EmbeddedChannel 在测试结束时可能先触发 channelInactive、再关闭 Scene；此时不再接受
        // 延迟任务，避免把正常资源释放误判成场景调度错误。
        if (closed.get()) {
            return;
        }
        latestConnectionGeneration.compute(playerId, (ignored, latest) -> {
            if (latest != null && latest > connectionGeneration) {
                return latest;
            }
            return connectionGeneration;
        });
        Long latest = latestConnectionGeneration.get(playerId);
        if (latest == null || latest != connectionGeneration) {
            return;
        }
        pendingLeaves.compute(playerId, (ignored, current) -> {
            if (current != null && current.connectionGeneration() >= connectionGeneration) {
                return current;
            }
            try {
                ScheduledFuture<?> future = tickExecutor.schedule(
                        () -> submit(new LeaveSceneCommand(playerId, connectionGeneration, ignoredResult -> {
                        })),
                        gracePeriodMillis,
                        TimeUnit.MILLISECONDS);
                return new PendingLeave(connectionGeneration, future);
            } catch (RejectedExecutionException rejected) {
                // close 与断线回调并发时，场景已经不再接受新调度；这条连接不会再恢复到该场景。
                return current;
            }
        });
    }

    /** 新连接建立后取消旧连接留下的延迟离场任务。 */
    public void cancelScheduledLeave(String playerId, long connectionGeneration) {
        Objects.requireNonNull(playerId, "playerId");
        latestConnectionGeneration.merge(playerId, connectionGeneration, Math::max);
        pendingLeaves.computeIfPresent(playerId, (ignored, pending) -> {
            if (pending.connectionGeneration() <= connectionGeneration) {
                pending.future().cancel(false);
                return null;
            }
            return pending;
        });
    }

    /**
     * 执行一次场景 Tick：按入队顺序最多处理 {@code maxCommandsPerTick} 个命令。
     *
     * <p>该方法包可见，便于同包测试使用确定性的单 Tick 验证；正式运行由
     * {@link #start()} 创建的 {@code scene-tick} 线程调用。命令异常会被隔离，不能让
     * 一个玩家的非法命令终止整个场景循环。</p>
     *
     * @return 本次实际处理的命令数量
     */
    int tickOnce() {
        long startNanos = System.nanoTime();
        tickSequence++;
        int processed = 0;
        try {
            SceneCommand command;
            while (processed < maxCommandsPerTick && (command = commandQueue.poll()) != null) {
                processed++;
                try {
                    command.execute(this);
                } catch (RuntimeException exception) {
                    log.error("Scene command failed: {}", command.name(), exception);
                }
            }
            processMonsterRespawns();
            return processed;
        } finally {
            metrics.tickCompleted(System.nanoTime() - startNanos, processed, commandQueue.size(),
                    playersById.size(), monstersById.size());
        }
    }

    private void tick() {
        tickOnce();
    }

    /**
     * 在场景线程中处理进入场景请求。
     *
     * <p>当前只接受默认场景；空场景编号也按默认场景处理。玩家重复进入不会重复
     * 创建实体，而是返回当前场景快照。</p>
     */
    SceneEntryResult enter(String playerId, String requestedSceneId) {
        String sceneId = requestedSceneId == null || requestedSceneId.isBlank()
                ? DEFAULT_SCENE_ID
                : requestedSceneId;
        if (!DEFAULT_SCENE_ID.equals(sceneId)) {
            return new SceneEntryResult(false, sceneId, List.of(), false, monsterSnapshots());
        }

        boolean added = !playersById.containsKey(playerId);
        playersById.putIfAbsent(playerId, new ScenePlayerSnapshot(playerId, 0, 0, 0));
        return new SceneEntryResult(
                true,
                DEFAULT_SCENE_ID,
                List.copyOf(playersById.values()),
                added,
                monsterSnapshots());
    }

    /**
     * 在场景线程中校验并执行一次移动。
     *
     * <p>输入序号必须严格递增，避免旧包或重复包回退玩家状态；一次命令只移动一个整数
     * 单位，保证当前垂直切片易于测试。越界时不修改玩家位置。</p>
     */
    SceneMoveResult move(String playerId, MoveDirection direction, int inputSequence) {
        ScenePlayerSnapshot current = playersById.get(playerId);
        if (current == null) {
            return moveRejected(playerId, inputSequence, MoveRejectionReason.NOT_IN_SCENE, null);
        }
        if (direction == null) {
            return moveRejected(playerId, inputSequence, MoveRejectionReason.INVALID_DIRECTION, current);
        }
        if (inputSequence <= current.lastInputSequence()) {
            return moveRejected(playerId, inputSequence, MoveRejectionReason.INVALID_INPUT_SEQUENCE, current);
        }

        int nextX = current.x() + direction.deltaX();
        int nextY = current.y() + direction.deltaY();
        if (nextX < 0 || nextX >= mapWidth || nextY < 0 || nextY >= mapHeight) {
            return moveRejected(playerId, inputSequence, MoveRejectionReason.OUT_OF_BOUNDS, current);
        }

        ScenePlayerSnapshot updated = new ScenePlayerSnapshot(playerId, nextX, nextY, inputSequence);
        playersById.put(playerId, updated);
        return new SceneMoveResult(
                true,
                MoveRejectionReason.NONE,
                DEFAULT_SCENE_ID,
                playerId,
                inputSequence,
                java.util.Optional.of(updated),
                List.copyOf(playersById.values()));
    }

    private SceneMoveResult moveRejected(
            String playerId,
            int inputSequence,
            MoveRejectionReason reason,
            ScenePlayerSnapshot current) {
        return new SceneMoveResult(
                false,
                reason,
                DEFAULT_SCENE_ID,
                playerId,
                inputSequence,
                java.util.Optional.ofNullable(current),
                List.copyOf(playersById.values()));
    }

    /**
     * 在场景线程中执行第一版普通攻击。
     *
     * <p>攻击目标由“玩家当前坐标 + 方向”确定，避免客户端提交任意目标坐标。当前地图
     * 只放置一个相邻怪物，攻击成功后立即结算伤害；怪物死亡后从场景实体表移除。</p>
     */
    SceneAttackResult attack(String playerId, int skillId, MoveDirection direction, int inputSequence) {
        ScenePlayerSnapshot attacker = playersById.get(playerId);
        if (attacker == null) {
            return attackRejected(playerId, skillId, inputSequence, AttackRejectionReason.NOT_IN_SCENE, null, "");
        }
        if (direction == null) {
            return attackRejected(playerId, skillId, inputSequence, AttackRejectionReason.INVALID_DIRECTION, attacker, "");
        }
        int previousInput = lastAttackInputByPlayer.getOrDefault(playerId, 0);
        if (inputSequence <= previousInput) {
            return attackRejected(playerId, skillId, inputSequence,
                    AttackRejectionReason.INVALID_INPUT_SEQUENCE, attacker, "");
        }
        AttackRules.SkillRule skill = AttackRules.find(skillId);
        if (skill == null) {
            return attackRejected(playerId, skillId, inputSequence, AttackRejectionReason.INVALID_SKILL, attacker, "");
        }
        long previousAttackTick = lastAttackTickByPlayer.getOrDefault(playerId, Long.MIN_VALUE);
        if (previousAttackTick != Long.MIN_VALUE
                && tickSequence - previousAttackTick < skill.cooldownTicks()) {
            return attackRejected(playerId, skillId, inputSequence,
                    AttackRejectionReason.SKILL_ON_COOLDOWN, attacker, "");
        }

        MonsterState target;
        if (skill.range() <= 1) {
            int targetX = attacker.x() + direction.deltaX();
            int targetY = attacker.y() + direction.deltaY();
            target = monstersById.values().stream()
                    .filter(monster -> monster.x() == targetX && monster.y() == targetY)
                    .findFirst()
                    .orElse(null);
        } else {
            // 中程范围技能：在射程内优先锁定距离最近的存活魔物，避免客户端上报目标。
            target = monstersById.values().stream()
                    .filter(monster -> monster.health() > 0)
                    .filter(monster -> Math.max(
                            Math.abs(monster.x() - attacker.x()),
                            Math.abs(monster.y() - attacker.y())) <= skill.range())
                    .min(java.util.Comparator.comparingInt(monster ->
                            Math.abs(monster.x() - attacker.x()) + Math.abs(monster.y() - attacker.y())))
                    .orElse(null);
        }
        if (target == null) {
            return attackRejected(playerId, skillId, inputSequence,
                    AttackRejectionReason.OUT_OF_RANGE, attacker, "monster-001");
        }
        if (target.health() <= 0) {
            return attackRejected(playerId, skillId, inputSequence,
                    AttackRejectionReason.TARGET_DEAD, attacker, target.monsterId());
        }

        lastAttackInputByPlayer.put(playerId, inputSequence);
        lastAttackTickByPlayer.put(playerId, tickSequence);
        target.applyDamage(skill.damage());
        boolean targetDead = target.health() == 0;
        MonsterSnapshot targetSnapshot = target.snapshot();
        if (targetDead) {
            monstersById.remove(target.monsterId());
            if (autoRespawnEnabled && spawnPointsById.containsKey(target.monsterId())) {
                pendingRespawnTickById.put(target.monsterId(), tickSequence + MONSTER_RESPAWN_DELAY_TICKS);
            }
        }
        return new SceneAttackResult(
                true,
                AttackRejectionReason.NONE,
                DEFAULT_SCENE_ID,
                playerId,
                skillId,
                inputSequence,
                target.monsterId(),
                skill.damage(),
                target.health(),
                targetDead,
                targetDead ? 100 : 0,
                targetDead ? 10 : 0,
                Optional.of(attacker),
                Optional.of(targetSnapshot),
                List.copyOf(playersById.values()));
    }

    private SceneAttackResult attackRejected(
            String playerId,
            int skillId,
            int inputSequence,
            AttackRejectionReason reason,
            ScenePlayerSnapshot attacker,
            String targetId) {
        return new SceneAttackResult(
                false,
                reason,
                DEFAULT_SCENE_ID,
                playerId,
                skillId,
                inputSequence,
                targetId,
                0,
                0,
                false,
                0,
                0,
                Optional.ofNullable(attacker),
                Optional.empty(),
                List.copyOf(playersById.values()));
    }

    private List<MonsterSnapshot> monsterSnapshots() {
        return monstersById.values().stream().map(MonsterState::snapshot).toList();
    }

    /**
     * 在场景线程中移除玩家实体。
     *
     * <p>重复离场是幂等的：顶号、读空闲关闭和 TCP 断开可能让多个清理路径同时到达，
     * 不能因为第二次清理找不到实体就破坏 Tick 线程。</p>
     */
    SceneLeaveResult leave(String playerId) {
        boolean removed = playersById.remove(playerId) != null;
        return new SceneLeaveResult(removed, DEFAULT_SCENE_ID, playerId, List.copyOf(playersById.values()));
    }

    /** 只允许仍处于当前连接代次的延迟离场命令删除实体。 */
    SceneLeaveResult leaveAfterGrace(String playerId, long connectionGeneration) {
        Long latest = latestConnectionGeneration.get(playerId);
        if (latest == null || latest != connectionGeneration) {
            return new SceneLeaveResult(false, DEFAULT_SCENE_ID, playerId, List.copyOf(playersById.values()));
        }
        pendingLeaves.remove(playerId);
        boolean removed = playersById.remove(playerId) != null;
        return new SceneLeaveResult(removed, DEFAULT_SCENE_ID, playerId, List.copyOf(playersById.values()));
    }

    /** 发布场景状态事件；监听器异常不能反向终止场景 Tick。 */
    void publish(SceneEvent event) {
        try {
            eventListener.onSceneEvent(event);
        } catch (RuntimeException exception) {
            log.error("Scene event listener failed: {}", event.getClass().getSimpleName(), exception);
        }
    }

    /** 测试或运行时组装需要替换事件适配器时使用；不改变场景状态线程边界。 */
    public void setEventListener(SceneEventListener eventListener) {
        this.eventListener = Objects.requireNonNull(eventListener, "eventListener");
    }

    /** 仅供领域测试观察当前实体数量，网络模块不能绕过命令队列调用它。 */
    int playerCount() {
        return playersById.size();
    }

    /** 仅供领域测试观察怪物实体是否已经被移除。 */
    int monsterCount() {
        return monstersById.size();
    }

    /** 停止 Tick 调度器；进程关闭时先停止场景，再关闭网络资源。 */
    @Override
    public void close() {
        if (closed.compareAndSet(false, true)) {
            pendingLeaves.values().forEach(pending -> pending.future().cancel(false));
            pendingLeaves.clear();
            tickExecutor.shutdownNow();
            commandQueue.clear();
        }
    }

    private void processMonsterRespawns() {
        if (!autoRespawnEnabled || pendingRespawnTickById.isEmpty()) {
            return;
        }
        boolean respawned = false;
        var iterator = pendingRespawnTickById.entrySet().iterator();
        while (iterator.hasNext()) {
            var entry = iterator.next();
            if (tickSequence >= entry.getValue()) {
                MonsterSpawnPoint point = spawnPointsById.get(entry.getKey());
                if (point != null) {
                    monstersById.put(point.monsterId(),
                            new MonsterState(point.monsterId(), point.x(), point.y(), point.maxHealth()));
                    respawned = true;
                }
                iterator.remove();
            }
        }
        if (respawned && !playersById.isEmpty()) {
            publish(new SceneSnapshotRefreshedEvent(
                    DEFAULT_SCENE_ID,
                    List.copyOf(playersById.values()),
                    monsterSnapshots()));
        }
    }

    private record PendingLeave(long connectionGeneration, ScheduledFuture<?> future) {
    }

    private record MonsterSpawnPoint(String monsterId, int x, int y, int maxHealth) {
    }
}
