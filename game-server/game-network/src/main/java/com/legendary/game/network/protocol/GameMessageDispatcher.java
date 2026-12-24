package com.legendary.game.network.protocol;

import com.legendary.game.network.session.ClientSession;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.network.session.SessionPresenceRecorder;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.game.world.EnterSceneCommand;
import com.legendary.game.world.DungeonCommand;
import com.legendary.game.world.LeaveSceneCommand;
import com.legendary.game.world.MoveDirection;
import com.legendary.game.world.MoveSceneCommand;
import com.legendary.game.world.MoveRejectionReason;
import com.legendary.game.world.SceneMoveResult;
import com.legendary.game.world.AttackSceneCommand;
import com.legendary.game.world.SceneAttackResult;
import com.legendary.game.world.MonsterSnapshot;
import com.legendary.game.world.Scene;
import com.legendary.game.world.SceneEntryResult;
import com.legendary.game.world.ScenePlayerSnapshot;
import com.legendary.protocol.ErrorCode;
import com.legendary.protocol.HeartbeatResponse;
import com.legendary.protocol.LoginRequest;
import com.legendary.protocol.LoginResponse;
import com.legendary.protocol.EnterSceneRequest;
import com.legendary.protocol.EnterSceneResponse;
import com.legendary.protocol.Direction;
import com.legendary.protocol.DungeonInput;
import com.legendary.protocol.MoveRequest;
import com.legendary.protocol.MoveResponse;
import com.legendary.protocol.PlayerPositionSnapshot;
import com.legendary.protocol.SceneSnapshot;
import com.legendary.protocol.AttackRequest;
import com.legendary.protocol.AttackResponse;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.handler.timeout.IdleState;
import io.netty.handler.timeout.IdleStateEvent;
import java.util.Objects;
import java.util.concurrent.CompletionStage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 网络层第一版消息分发器。
 *
 * <p>前面的 {@link GameMessageDecoder} 已经把 TCP 字节流解析成 {@link GameMessage}，这里才开始
 * 关注业务消息类型。它仍然运行在 Netty EventLoop 线程上，所以只能处理非常轻量的逻辑：登录注册、
 * 心跳响应、基础鉴权判断。耗时 IO、数据库查询、复杂战斗计算和场景状态修改都不应该直接放在这里。</p>
 *
 * <p>后续进入场景、移动和攻击会从这里转换成命令对象，投递给 Scene 的命令队列，由场景 Tick 线程
 * 顺序处理。这样可以避免多个 Netty 线程同时修改同一个地图里的玩家和怪物状态。</p>
 */
public final class GameMessageDispatcher extends SimpleChannelInboundHandler<GameMessage> {
    private static final Logger log = LoggerFactory.getLogger(GameMessageDispatcher.class);
    private static final long DEFAULT_RECONNECT_GRACE_MILLIS = 10_000;
    private final SessionRegistry sessionRegistry;
    private final Scene scene;
    private final long reconnectGraceMillis;
    private final SessionPresenceRecorder presenceRecorder;
    private final PlayerProfileStore profileStore;

    public GameMessageDispatcher(SessionRegistry sessionRegistry) {
        this(sessionRegistry, null);
    }

    public GameMessageDispatcher(SessionRegistry sessionRegistry, Scene scene) {
        this(sessionRegistry, scene, DEFAULT_RECONNECT_GRACE_MILLIS);
    }

    /** 测试可以缩短宽限期；生产默认保留 10 秒，给客户端重连和重新发送快照留出时间。 */
    public GameMessageDispatcher(SessionRegistry sessionRegistry, Scene scene, long reconnectGraceMillis) {
        this(sessionRegistry, scene, reconnectGraceMillis, SessionPresenceRecorder.noop());
    }

    /**
     * 创建带在线状态旁路记录器的分发器。
     *
     * <p>记录器只能观察登录、心跳和断线，不得改变实时请求的返回结果。这样 Redis 暂时
     * 不可用时，玩家仍然可以继续由进程内 Session 和 Scene 完成实时游戏。</p>
     */
    public GameMessageDispatcher(
            SessionRegistry sessionRegistry,
            Scene scene,
            long reconnectGraceMillis,
            SessionPresenceRecorder presenceRecorder) {
        this(sessionRegistry, scene, reconnectGraceMillis, presenceRecorder, null);
    }

    /**
     * 创建带角色档案存储的分发器。
     *
     * <p>传入 {@code profileStore} 后，登录不再同步创建临时身份，而是先异步加载或创建
     * MySQL 角色档案。保留无存储构造方法，是为了让网络模块的纯协议测试仍然可以使用内存
     * Session；正式启动由 bootstrap 显式注入数据库适配器。</p>
     */
    public GameMessageDispatcher(
            SessionRegistry sessionRegistry,
            Scene scene,
            long reconnectGraceMillis,
            SessionPresenceRecorder presenceRecorder,
            PlayerProfileStore profileStore) {
        this.sessionRegistry = Objects.requireNonNull(sessionRegistry, "sessionRegistry");
        this.scene = scene;
        if (reconnectGraceMillis < 0) {
            throw new IllegalArgumentException("reconnectGraceMillis must not be negative");
        }
        this.reconnectGraceMillis = reconnectGraceMillis;
        this.presenceRecorder = Objects.requireNonNull(presenceRecorder, "presenceRecorder");
        this.profileStore = profileStore;
    }

    @Override
    protected void channelRead0(ChannelHandlerContext context, GameMessage message) {
        switch (message.type()) {
            case LOGIN_REQUEST -> handleLogin(context, message);
            case HEARTBEAT_REQUEST -> handleHeartbeat(context, message);
            case ENTER_SCENE_REQUEST -> handleEnterScene(context, message);
            case MOVE_REQUEST -> handleMove(context, message);
            case ATTACK_REQUEST -> handleAttack(context, message);
            case DUNGEON_INPUT -> handleDungeonInput(context, message);
            default -> context.close();
        }
    }

    private void handleLogin(ChannelHandlerContext context, GameMessage message) {
        LoginRequest request = (LoginRequest) message.body();
        if (profileStore != null) {
            handleAsyncLogin(context, message, request);
            return;
        }
        LoginResponse response = sessionRegistry.login(context.channel(), request)
                .map(session -> {
                    if (scene != null) {
                        scene.cancelScheduledLeave(session.playerId(), session.connectionGeneration());
                    }
                    observePresence("online", presenceRecorder.recordOnline(session));
                    return successLoginResponse(session);
                })
                .orElseGet(() -> LoginResponse.newBuilder()
                        .setErrorCode(ErrorCode.INVALID_REQUEST)
                        .build());

        context.writeAndFlush(new GameMessage(MessageType.LOGIN_RESPONSE, message.requestId(), response));
    }

    private void handleAsyncLogin(
            ChannelHandlerContext context,
            GameMessage message,
            LoginRequest request) {
        sessionRegistry.loginAsync(context.channel(), request, profileStore)
                .whenComplete((loginResult, failure) -> {
                    if (failure != null) {
                        log.warn("Async login failed: {}", failure.toString());
                        writeLoginResponse(context, message.requestId(), ErrorCode.PLAYER_PROFILE_UNAVAILABLE, null);
                        return;
                    }
                    if (loginResult == null) {
                        writeLoginResponse(context, message.requestId(), ErrorCode.PLAYER_PROFILE_UNAVAILABLE, null);
                        return;
                    }
                    switch (loginResult.status()) {
                        case SUCCESS -> {
                            ClientSession session = loginResult.session();
                            if (scene != null) {
                                scene.cancelScheduledLeave(session.playerId(), session.connectionGeneration());
                            }
                            observePresence("online", presenceRecorder.recordOnline(session));
                            writeLoginResponse(context, message.requestId(), ErrorCode.OK, session);
                        }
                        case INVALID_REQUEST -> writeLoginResponse(
                                context, message.requestId(), ErrorCode.INVALID_REQUEST, null);
                        case IN_PROGRESS -> writeLoginResponse(
                                context, message.requestId(), ErrorCode.LOGIN_IN_PROGRESS, null);
                        case LOAD_FAILED -> {
                            log.warn("Player profile load failed: {}", failureText(loginResult.failure()));
                            writeLoginResponse(
                                    context,
                                    message.requestId(),
                                    ErrorCode.PLAYER_PROFILE_UNAVAILABLE,
                                    null);
                        }
                        case CHANNEL_CLOSED -> {
                            // 连接已经关闭，不能再向 Channel 写入登录响应。
                        }
                    }
                });
    }

    private void writeLoginResponse(
            ChannelHandlerContext context,
            long requestId,
            ErrorCode errorCode,
            ClientSession session) {
        if (!context.channel().isActive()) {
            return;
        }
        LoginResponse.Builder response = LoginResponse.newBuilder().setErrorCode(errorCode);
        if (session != null) {
            response.setAccountId(session.accountId())
                    .setPlayerId(session.playerId())
                    .setSessionId(session.sessionId());
        }
        context.writeAndFlush(new GameMessage(MessageType.LOGIN_RESPONSE, requestId, response.build()));
    }

    private String failureText(Throwable failure) {
        return failure == null ? "unknown" : failure.toString();
    }

    private LoginResponse successLoginResponse(ClientSession session) {
        return LoginResponse.newBuilder()
                .setErrorCode(ErrorCode.OK)
                .setAccountId(session.accountId())
                .setPlayerId(session.playerId())
                .setSessionId(session.sessionId())
                .build();
    }

    private void handleHeartbeat(ChannelHandlerContext context, GameMessage message) {
        long serverTimeMillis = System.currentTimeMillis();
        var session = sessionRegistry.markHeartbeat(context.channel(), serverTimeMillis);
        if (session.isEmpty()) {
            context.close();
            return;
        }
        observePresence("heartbeat", presenceRecorder.recordHeartbeat(session.orElseThrow(), serverTimeMillis));

        HeartbeatResponse response = HeartbeatResponse.newBuilder()
                .setServerTimeMillis(serverTimeMillis)
                .build();
        context.writeAndFlush(new GameMessage(MessageType.HEARTBEAT_RESPONSE, message.requestId(), response));
    }

    private void handleEnterScene(ChannelHandlerContext context, GameMessage message) {
        if (scene == null) {
            // 只有未组装完整运行时的测试分发器才会进入这里；正式启动必须注入 Scene。
            context.close();
            return;
        }

        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        if (session == null) {
            EnterSceneResponse response = EnterSceneResponse.newBuilder()
                    .setErrorCode(ErrorCode.NOT_AUTHENTICATED)
                    .build();
            context.writeAndFlush(new GameMessage(
                    MessageType.ENTER_SCENE_RESPONSE,
                    message.requestId(),
                    response));
            return;
        }

        EnterSceneRequest request = (EnterSceneRequest) message.body();
        EnterSceneCommand command = new EnterSceneCommand(
                session.playerId(),
                request.getSceneId(),
                result -> writeEnterSceneResult(context, message.requestId(), result));
        if (!scene.submit(command)) {
            EnterSceneResponse response = EnterSceneResponse.newBuilder()
                    .setErrorCode(ErrorCode.SERVER_BUSY)
                    .build();
            context.writeAndFlush(new GameMessage(
                    MessageType.ENTER_SCENE_RESPONSE,
                    message.requestId(),
                    response));
        }
    }

    /**
     * 把客户端移动意图转换为领域命令。
     *
     * <p>网络线程只做身份校验、枚举映射和队列提交；坐标、输入序号和地图边界由场景
     * Tick 线程判定。这样客户端无法通过伪造最终坐标绕过服务端权威规则。</p>
     */
    private void handleMove(ChannelHandlerContext context, GameMessage message) {
        if (scene == null) {
            context.close();
            return;
        }

        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        if (session == null) {
            writeMoveResponse(context, message.requestId(), new SceneMoveResult(
                    false,
                    MoveRejectionReason.NOT_IN_SCENE,
                    Scene.DEFAULT_SCENE_ID,
                    "",
                    0,
                    java.util.Optional.empty(),
                    java.util.List.of()));
            return;
        }

        MoveRequest request = (MoveRequest) message.body();
        MoveDirection direction = toMoveDirection(request.getDirection());
        MoveSceneCommand command = new MoveSceneCommand(
                session.playerId(),
                direction,
                request.getInputSequence(),
                result -> writeMoveResponse(context, message.requestId(), result));
        if (!scene.submit(command)) {
            writeMoveResponse(context, message.requestId(), new SceneMoveResult(
                    false,
                    MoveRejectionReason.INVALID_INPUT_SEQUENCE,
                    Scene.DEFAULT_SCENE_ID,
                    session.playerId(),
                    request.getInputSequence(),
                    java.util.Optional.empty(),
                    java.util.List.of()));
        }
    }

    private MoveDirection toMoveDirection(Direction direction) {
        return switch (direction) {
            case UP -> MoveDirection.UP;
            case DOWN -> MoveDirection.DOWN;
            case LEFT -> MoveDirection.LEFT;
            case RIGHT -> MoveDirection.RIGHT;
            case DIRECTION_UNSPECIFIED -> null;
            case UNRECOGNIZED -> null;
        };
    }

    private void handleDungeonInput(ChannelHandlerContext context, GameMessage message) {
        if (scene == null) {
            context.close();
            return;
        }
        long requestId = message.requestId();
        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        if (session == null) {
            context.writeAndFlush(DungeonMessages.state(requestId, ErrorCode.NOT_AUTHENTICATED, null));
            return;
        }
        DungeonInput input = (DungeonInput) message.body();
        DungeonCommand.Action action = switch (input.getAction()) {
            case DUNGEON_ACTION_START -> DungeonCommand.Action.START;
            case DUNGEON_ACTION_MOVE -> DungeonCommand.Action.MOVE;
            case DUNGEON_ACTION_ATTACK -> DungeonCommand.Action.ATTACK;
            default -> null;
        };
        MoveDirection direction = toMoveDirection(input.getDirection());
        if (action == null || (action != DungeonCommand.Action.START && direction == null)) {
            context.writeAndFlush(DungeonMessages.state(requestId, ErrorCode.INVALID_REQUEST, null));
            return;
        }
        if (!scene.submit(new DungeonCommand(session.playerId(), session.connectionGeneration(), input.getRunId(),
                action, direction, result -> {
                    if (context.channel().isActive()) {
                        context.writeAndFlush(DungeonMessages.state(requestId,
                                result == null ? ErrorCode.INVALID_REQUEST : ErrorCode.OK, result));
                    }
                }))) {
            context.writeAndFlush(DungeonMessages.state(requestId, ErrorCode.SERVER_BUSY, null));
        }
    }

    private void handleAttack(ChannelHandlerContext context, GameMessage message) {
        if (scene == null) {
            context.close();
            return;
        }
        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        if (session == null) {
            writeAttackResponse(context, message.requestId(), null, ErrorCode.NOT_AUTHENTICATED);
            return;
        }
        AttackRequest request = (AttackRequest) message.body();
        MoveDirection direction = toMoveDirection(request.getDirection());
        AttackSceneCommand command = new AttackSceneCommand(
                session.playerId(),
                request.getSkillId(),
                direction,
                request.getInputSequence(),
                result -> writeAttackResponse(context, message.requestId(), result, toErrorCode(result)));
        if (!scene.submit(command)) {
            writeAttackResponse(context, message.requestId(), null, ErrorCode.SERVER_BUSY);
        }
    }

    private void writeAttackResponse(
            ChannelHandlerContext context,
            long requestId,
            SceneAttackResult result,
            ErrorCode errorCode) {
        if (!context.channel().isActive()) {
            return;
        }
        AttackResponse.Builder response = AttackResponse.newBuilder()
                .setErrorCode(errorCode);
        if (result != null) {
            response.setSkillId(result.skillId())
                    .setInputSequence(result.inputSequence())
                    .setTargetId(result.targetId())
                    .setDamage(result.damage())
                    .setTargetHealth(result.targetHealth())
                    .setTargetDead(result.targetDead())
                    .setExperience(result.experience())
                    .setGold(result.gold());
        }
        context.writeAndFlush(new GameMessage(MessageType.ATTACK_RESPONSE, requestId, response.build()));
    }

    private void writeMoveResponse(ChannelHandlerContext context, long requestId, SceneMoveResult result) {
        if (!context.channel().isActive()) {
            return;
        }
        MoveResponse.Builder response = MoveResponse.newBuilder()
                .setErrorCode(toErrorCode(result))
                .setInputSequence(result.inputSequence());
        result.player().ifPresent(player -> response
                .setX(player.x())
                .setY(player.y()));
        context.writeAndFlush(new GameMessage(MessageType.MOVE_RESPONSE, requestId, response.build()));
    }

    private ErrorCode toErrorCode(SceneMoveResult result) {
        if (result.accepted()) {
            return ErrorCode.OK;
        }
        return switch (result.rejectionReason()) {
            case NOT_IN_SCENE -> ErrorCode.NOT_IN_SCENE;
            case INVALID_INPUT_SEQUENCE -> ErrorCode.INVALID_INPUT_SEQUENCE;
            case OUT_OF_BOUNDS -> ErrorCode.OUT_OF_BOUNDS;
            case INVALID_DIRECTION -> ErrorCode.INVALID_DIRECTION;
            case NONE -> ErrorCode.INVALID_REQUEST;
        };
    }

    private ErrorCode toErrorCode(SceneAttackResult result) {
        if (result.accepted()) {
            return ErrorCode.OK;
        }
        return switch (result.rejectionReason()) {
            case NOT_IN_SCENE -> ErrorCode.NOT_IN_SCENE;
            case INVALID_INPUT_SEQUENCE -> ErrorCode.INVALID_INPUT_SEQUENCE;
            case INVALID_SKILL -> ErrorCode.INVALID_SKILL;
            case INVALID_DIRECTION -> ErrorCode.INVALID_DIRECTION;
            case SKILL_ON_COOLDOWN -> ErrorCode.SKILL_ON_COOLDOWN;
            case OUT_OF_RANGE -> ErrorCode.OUT_OF_RANGE;
            case TARGET_DEAD -> ErrorCode.TARGET_DEAD;
            case NONE -> ErrorCode.INVALID_REQUEST;
        };
    }

    /**
     * 将场景线程生成的领域结果转换为协议消息。
     *
     * <p>Netty 的 Channel 写操作可以从场景线程发起，Netty 会把真正的出站任务切回
     * 对应 EventLoop；场景模块本身不因此依赖 Channel 或 Protobuf。</p>
     */
    private void writeEnterSceneResult(
            ChannelHandlerContext context,
            long requestId,
            SceneEntryResult result) {
        if (!context.channel().isActive()) {
            return;
        }

        EnterSceneResponse response = EnterSceneResponse.newBuilder()
                .setErrorCode(result.accepted() ? ErrorCode.OK : ErrorCode.INVALID_REQUEST)
                .setSceneId(result.sceneId())
                .build();
        context.writeAndFlush(new GameMessage(
                MessageType.ENTER_SCENE_RESPONSE,
                requestId,
                response));

        if (result.accepted()) {
            SceneSnapshot.Builder snapshot = SceneSnapshot.newBuilder()
                    .setSceneId(result.sceneId());
            for (ScenePlayerSnapshot player : result.players()) {
                snapshot.addPlayers(PlayerPositionSnapshot.newBuilder()
                        .setPlayerId(player.playerId())
                        .setX(player.x())
                        .setY(player.y())
                        .setLastInputSequence(player.lastInputSequence())
                        .build());
            }
            for (MonsterSnapshot monster : result.monsters()) {
                snapshot.addMonsters(com.legendary.protocol.MonsterSnapshot.newBuilder()
                        .setMonsterId(monster.monsterId())
                        .setX(monster.x())
                        .setY(monster.y())
                        .setHealth(monster.health())
                        .build());
            }
            // requestId=0 表示这是由场景状态变化触发的服务端主动快照。
            context.writeAndFlush(new GameMessage(
                    MessageType.SCENE_SNAPSHOT,
                    0,
                    snapshot.build()));
        }
    }

    @Override
    public void userEventTriggered(ChannelHandlerContext context, Object event) throws Exception {
        if (event instanceof IdleStateEvent idleEvent && idleEvent.state() == IdleState.READER_IDLE) {
            // 长时间没有读到客户端消息时主动关闭连接，防止断网客户端一直占用在线 Session。
            context.close();
            return;
        }
        super.userEventTriggered(context, event);
    }

    @Override
    public void channelInactive(ChannelHandlerContext context) throws Exception {
        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        leaveScene(context);
        sessionRegistry.remove(context.channel());
        if (session != null) {
            observePresence("offline", presenceRecorder.recordOffline(session));
        }
        super.channelInactive(context);
    }

    /** 外部状态记录失败不应反向终止 Netty EventLoop 或实时游戏链路。 */
    private void observePresence(String operation, CompletionStage<Void> stage) {
        stage.whenComplete((ignored, failure) -> {
            if (failure != null) {
                log.warn("Session presence {} failed: {}", operation, failure.toString());
            }
        });
    }

    /**
     * 连接清理的第一步只提交离场命令，第二步才删除 Session 索引。
     *
     * <p>先读取 playerId 是因为 SessionRegistry.remove 会清空 Channel 属性；如果顺序反过来，
     * 场景线程将失去要清理的身份。命令提交失败时不会重新创建实体，日志和后续补偿机制负责
     * 处理关闭期间的队列压力。</p>
     */
    private void leaveScene(ChannelHandlerContext context) {
        ClientSession session = sessionRegistry.currentSession(context.channel()).orElse(null);
        if (session == null || scene == null) {
            return;
        }
        scene.scheduleLeave(session.playerId(), session.connectionGeneration(), reconnectGraceMillis);
    }
}
