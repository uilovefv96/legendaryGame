package com.legendary.game.bot;

import com.legendary.game.network.protocol.GameMessage;
import com.legendary.game.network.protocol.GameMessageDecoder;
import com.legendary.game.network.protocol.GameMessageEncoder;
import com.legendary.game.network.protocol.MessageType;
import com.legendary.protocol.EnterSceneRequest;
import com.legendary.protocol.EnterSceneResponse;
import com.legendary.protocol.ErrorCode;
import com.legendary.protocol.HeartbeatRequest;
import com.legendary.protocol.HeartbeatResponse;
import com.legendary.protocol.LoginRequest;
import com.legendary.protocol.LoginResponse;
import com.legendary.protocol.Direction;
import com.legendary.protocol.MoveRequest;
import com.legendary.protocol.MoveResponse;
import com.legendary.protocol.SceneSnapshot;
import io.netty.bootstrap.Bootstrap;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.channel.nio.NioEventLoopGroup;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioSocketChannel;
import io.netty.handler.codec.LengthFieldBasedFrameDecoder;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 批量 Bot 联调入口。
 *
 * <p>默认只做登录、心跳、进入场景和一次移动，避免多个 Bot 争抢第一版的单个怪物。开启
 * {@code -Dgame.bot.reconnect=true} 后，每个 Bot 会主动断线一次，再用同一账号重连并验证
 * 稳定 {@code playerId}。这能验证连接生命周期，而不是把“连接数”误当成业务成功。</p>
 */
public final class BotLoadApplication {
    private static final Logger log = LoggerFactory.getLogger(BotLoadApplication.class);

    private BotLoadApplication() {
    }

    public static void main(String[] args) throws Exception {
        String host = System.getProperty("game.bot.host", "127.0.0.1");
        int port = Integer.getInteger("game.bot.port", 9000);
        int count = Integer.getInteger("game.bot.count", 10);
        boolean reconnect = Boolean.parseBoolean(System.getProperty("game.bot.reconnect", "false"));
        long timeoutSeconds = Long.getLong("game.bot.timeout.seconds", 30L);
        String accountPrefix = System.getProperty("game.bot.account.prefix", "load-bot-");

        if (count <= 0) {
            throw new IllegalArgumentException("game.bot.count must be positive");
        }

        NioEventLoopGroup workerGroup = new NioEventLoopGroup(Math.min(Math.max(2, count), 8));
        try {
            BotLoadRunner runner = new BotLoadRunner(host, port, count, reconnect, accountPrefix, workerGroup);
            BotLoadMetrics.BotLoadReport report = runner.run(Duration.ofSeconds(timeoutSeconds));
            log.info(report.summary());
            if (report.failures() > 0 || report.completedBots() != count) {
                throw new IllegalStateException("batch Bot acceptance failed: " + report.summary());
            }
        } finally {
            workerGroup.shutdownGracefully().sync();
        }
    }

    private static final class BotLoadRunner {
        private final String host;
        private final int port;
        private final int count;
        private final boolean reconnect;
        private final String accountPrefix;
        private final NioEventLoopGroup workerGroup;
        private final BotLoadMetrics metrics = new BotLoadMetrics();
        private final AtomicInteger remaining;
        private final CompletableFuture<BotLoadMetrics.BotLoadReport> finished = new CompletableFuture<>();
        private final AtomicLong requestSequence = new AtomicLong(1);
        private final Bootstrap bootstrap;

        private BotLoadRunner(
                String host,
                int port,
                int count,
                boolean reconnect,
                String accountPrefix,
                NioEventLoopGroup workerGroup) {
            this.host = host;
            this.port = port;
            this.count = count;
            this.reconnect = reconnect;
            this.accountPrefix = accountPrefix;
            this.workerGroup = workerGroup;
            this.remaining = new AtomicInteger(count);
            this.bootstrap = new Bootstrap()
                    .group(workerGroup)
                    .channel(NioSocketChannel.class);
        }

        private BotLoadMetrics.BotLoadReport run(Duration timeout) throws Exception {
            for (int index = 0; index < count; index++) {
                connect(new BotState(accountPrefix + index));
            }
            // 使用带超时的 get，而不是 CompletableFuture.orTimeout；后者会创建延迟调度线程，
            // 即使批量任务提前完成，Maven exec 退出时也可能等待该线程结束。
            return finished.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
        }

        private void connect(BotState state) {
            metrics.connectionAttempted();
            bootstrap.clone()
                    .handler(new BotInitializer(state))
                    .connect(host, port)
                    .addListener(future -> {
                        if (!future.isSuccess()) {
                            fail(state, future.cause());
                        }
                    });
        }

        private void reconnectLater(BotState state) {
            // 不依赖已经关闭的 Channel 调度重连，避免把连接生命周期和旧连接的上下文绑定在一起。
            // EventLoopGroup 仍然负责所有 Bot 的网络事件，直到整个批量任务结束才关闭。
            workerGroup.next().schedule(() -> {
                state.awaitingReconnect = false;
                connect(state);
            }, 100, TimeUnit.MILLISECONDS);
        }

        private void complete(BotState state) {
            if (!state.completed.compareAndSet(false, true)) {
                return;
            }
            metrics.botCompleted();
            if (remaining.decrementAndGet() == 0) {
                finished.complete(metrics.snapshot());
            }
        }

        private void fail(BotState state, Throwable cause) {
            if (!state.completed.compareAndSet(false, true)) {
                return;
            }
            metrics.failed();
            log.warn("Bot {} failed: {}", state.accountName, cause == null ? "unknown" : cause.getMessage());
            if (remaining.decrementAndGet() == 0) {
                finished.complete(metrics.snapshot());
            }
        }

        private final class BotInitializer extends ChannelInitializer<SocketChannel> {
            private final BotState state;

            private BotInitializer(BotState state) {
                this.state = state;
            }

            @Override
            protected void initChannel(SocketChannel channel) {
                ChannelPipeline pipeline = channel.pipeline();
                pipeline.addLast(new LengthFieldBasedFrameDecoder(1024 * 1024, 10, 4, 0, 0));
                pipeline.addLast(new GameMessageDecoder());
                pipeline.addLast(new GameMessageEncoder());
                pipeline.addLast(new BotHandler(state));
            }
        }

        private final class BotHandler extends SimpleChannelInboundHandler<GameMessage> {
            private final BotState state;

            private BotHandler(BotState state) {
                this.state = state;
            }

            @Override
            public void channelActive(ChannelHandlerContext context) {
                // 每次建立新连接都重新允许一次快照和移动响应，重连不能复用旧连接的阶段标记。
                state.moveRequested.set(false);
                state.moveResponseHandled.set(false);
                state.loginStartedNanos = System.nanoTime();
                context.writeAndFlush(new GameMessage(
                        MessageType.LOGIN_REQUEST,
                        requestSequence.getAndIncrement(),
                        LoginRequest.newBuilder()
                                .setAccountName(state.accountName)
                                .setClientVersion("0.1.0")
                                .build()));
            }

            @Override
            protected void channelRead0(ChannelHandlerContext context, GameMessage message) {
                switch (message.type()) {
                    case LOGIN_RESPONSE -> login(context, (LoginResponse) message.body());
                    case HEARTBEAT_RESPONSE -> heartbeat(context, (HeartbeatResponse) message.body());
                    case ENTER_SCENE_RESPONSE -> enterScene(context, (EnterSceneResponse) message.body());
                    case SCENE_SNAPSHOT -> snapshot(context, (SceneSnapshot) message.body());
                    case MOVE_RESPONSE -> moved(context, (MoveResponse) message.body());
                    default -> {
                        // 旁观者广播不影响这个批量 Bot 的主流程。
                    }
                }
            }

            private void login(ChannelHandlerContext context, LoginResponse response) {
                if (response.getErrorCode() != ErrorCode.OK) {
                    fail(state, new IllegalStateException("login error: " + response.getErrorCode()));
                    context.close();
                    return;
                }
                metrics.loginSucceeded(System.nanoTime() - state.loginStartedNanos);
                if (state.playerId == null) {
                    state.playerId = response.getPlayerId();
                } else if (!state.playerId.equals(response.getPlayerId())) {
                    fail(state, new IllegalStateException("playerId changed after reconnect"));
                    context.close();
                    return;
                } else {
                    metrics.reconnectSucceeded();
                }
                context.writeAndFlush(new GameMessage(
                        MessageType.HEARTBEAT_REQUEST,
                        requestSequence.getAndIncrement(),
                        HeartbeatRequest.newBuilder().setClientTimeMillis(System.currentTimeMillis()).build()));
            }

            private void heartbeat(ChannelHandlerContext context, HeartbeatResponse ignored) {
                state.sceneStartedNanos = System.nanoTime();
                context.writeAndFlush(new GameMessage(
                        MessageType.ENTER_SCENE_REQUEST,
                        requestSequence.getAndIncrement(),
                        EnterSceneRequest.newBuilder().setSceneId("default-scene").build()));
            }

            private void enterScene(ChannelHandlerContext context, EnterSceneResponse response) {
                if (response.getErrorCode() != ErrorCode.OK) {
                    fail(state, new IllegalStateException("enter scene error: " + response.getErrorCode()));
                    context.close();
                }
            }

            private void snapshot(ChannelHandlerContext context, SceneSnapshot snapshot) {
                if (!state.moveRequested.compareAndSet(false, true)) {
                    return;
                }
                if (snapshot.getPlayersList().stream().noneMatch(player -> player.getPlayerId().equals(state.playerId))) {
                    fail(state, new IllegalStateException("snapshot does not contain bot player"));
                    context.close();
                    return;
                }
                metrics.sceneEntered(System.nanoTime() - state.sceneStartedNanos);
                state.moveStartedNanos = System.nanoTime();
                context.writeAndFlush(new GameMessage(
                        MessageType.MOVE_REQUEST,
                        requestSequence.getAndIncrement(),
                        MoveRequest.newBuilder()
                                .setDirection(Direction.RIGHT)
                                .setInputSequence(state.nextInputSequence())
                                .build()));
            }

            private void moved(ChannelHandlerContext context, MoveResponse response) {
                if (!state.moveResponseHandled.compareAndSet(false, true)) {
                    return;
                }
                if (response.getErrorCode() != ErrorCode.OK) {
                    fail(state, new IllegalStateException("move error: " + response.getErrorCode()));
                    context.close();
                    return;
                }
                metrics.moveCompleted(System.nanoTime() - state.moveStartedNanos);
                if (reconnect && state.reconnectCount == 0) {
                    state.reconnectCount++;
                    state.awaitingReconnect = true;
                    context.close();
                    reconnectLater(state);
                } else {
                    complete(state);
                    context.close();
                }
            }

            @Override
            public void channelInactive(ChannelHandlerContext context) {
                // 主动重连会先关闭旧连接，再由调度任务建立新连接；这次关闭不是 Bot 失败。
                if (!state.awaitingReconnect && !state.completed.get()) {
                    fail(state, new IllegalStateException("connection closed before Bot completed"));
                }
            }

            @Override
            public void exceptionCaught(ChannelHandlerContext context, Throwable cause) {
                if (!state.awaitingReconnect) {
                    fail(state, cause);
                }
                context.close();
            }
        }
    }

    private static final class BotState {
        private final String accountName;
        private final java.util.concurrent.atomic.AtomicBoolean completed = new java.util.concurrent.atomic.AtomicBoolean();
        private final java.util.concurrent.atomic.AtomicBoolean moveRequested = new java.util.concurrent.atomic.AtomicBoolean();
        private final java.util.concurrent.atomic.AtomicBoolean moveResponseHandled = new java.util.concurrent.atomic.AtomicBoolean();
        private volatile int reconnectCount;
        private volatile boolean awaitingReconnect;
        private volatile String playerId;
        private volatile long loginStartedNanos;
        private volatile long sceneStartedNanos;
        private volatile long moveStartedNanos;
        private int inputSequence;

        private BotState(String accountName) {
            this.accountName = accountName;
        }

        private synchronized int nextInputSequence() {
            return ++inputSequence;
        }
    }
}
