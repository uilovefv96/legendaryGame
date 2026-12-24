package com.legendary.game.network;

import com.legendary.game.network.protocol.GameMessageDecoder;
import com.legendary.game.network.protocol.GameMessageDispatcher;
import com.legendary.game.network.protocol.GameMessageEncoder;
import com.legendary.game.network.session.SessionPresenceRecorder;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.game.world.Scene;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.socket.SocketChannel;
import io.netty.handler.codec.http.HttpObjectAggregator;
import io.netty.handler.codec.http.HttpServerCodec;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.timeout.IdleStateHandler;
import java.util.concurrent.TimeUnit;

/**
 * 为 WebSocket 客户端连接初始化 {@link ChannelPipeline}。
 *
 * <p>与 {@link GameChannelInitializer} 的唯一区别在于传输边界层：前半段先完成 HTTP 升级握手
 * 并通过 {@link WebSocketBinaryFrameCodec} 转换二进制帧，后半段直接复用同一套
 * {@link GameMessageDecoder}、{@link GameMessageEncoder} 与 {@link GameMessageDispatcher}。
 * 这样业务层与场景线程无需感知客户端来自 TCP 还是浏览器 WebSocket。</p>
 */
final class WebSocketChannelInitializer extends ChannelInitializer<SocketChannel> {
    static final String WEBSOCKET_PATH = "/ws";
    private static final int MAX_HTTP_CONTENT_LENGTH = 65_536;
    private static final int MAX_FRAME_LENGTH = 1024 * 1024;
    private static final int READER_IDLE_SECONDS = 30;

    private final SessionRegistry sessionRegistry;
    private final Scene scene;
    private final SessionPresenceRecorder presenceRecorder;
    private final PlayerProfileStore profileStore;

    WebSocketChannelInitializer(
            SessionRegistry sessionRegistry,
            Scene scene,
            SessionPresenceRecorder presenceRecorder,
            PlayerProfileStore profileStore) {
        this.sessionRegistry = sessionRegistry;
        this.scene = scene;
        this.presenceRecorder = presenceRecorder;
        this.profileStore = profileStore;
    }

    @Override
    protected void initChannel(SocketChannel channel) {
        ChannelPipeline pipeline = channel.pipeline();
        // 1. 完成 HTTP 请求编解码与聚合，供 WebSocket 握手使用。
        pipeline.addLast(new HttpServerCodec());
        pipeline.addLast(new HttpObjectAggregator(MAX_HTTP_CONTENT_LENGTH));
        // 2. 处理 /ws 路径的 WebSocket 握手与控制帧（Ping/Pong/Close），并限制单帧最大体积。
        pipeline.addLast(new WebSocketServerProtocolHandler(WEBSOCKET_PATH, null, true, MAX_FRAME_LENGTH));
        // 3. 与 TCP 保持一致的读空闲超时与协议编解码/分发链。
        pipeline.addLast(new IdleStateHandler(READER_IDLE_SECONDS, 0, 0, TimeUnit.SECONDS));
        pipeline.addLast(new WebSocketBinaryFrameCodec());
        pipeline.addLast(new GameMessageDecoder());
        pipeline.addLast(new GameMessageEncoder());
        pipeline.addLast(new GameMessageDispatcher(
                sessionRegistry, scene, 10_000, presenceRecorder, profileStore));
    }
}
