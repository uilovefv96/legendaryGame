package com.legendary.game.network.session;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;

/**
 * Session 在线状态的旁路记录接口。
 *
 * <p>网络模块只定义生命周期事件，不依赖 Redis 或其他具体存储。实现必须异步完成，
 * 因为登录、心跳和断线回调运行在 Netty EventLoop；持久化失败只能记录日志，不能阻塞
 * 或改变实时场景判定。</p>
 */
public interface SessionPresenceRecorder extends AutoCloseable {
    static SessionPresenceRecorder noop() {
        return NoopSessionPresenceRecorder.INSTANCE;
    }

    CompletionStage<Void> recordOnline(ClientSession session);

    CompletionStage<Void> recordHeartbeat(ClientSession session, long serverTimeMillis);

    CompletionStage<Void> recordOffline(ClientSession session);

    @Override
    default void close() {
    }

    final class NoopSessionPresenceRecorder implements SessionPresenceRecorder {
        private static final NoopSessionPresenceRecorder INSTANCE = new NoopSessionPresenceRecorder();
        private static final CompletionStage<Void> COMPLETED = CompletableFuture.completedFuture(null);

        private NoopSessionPresenceRecorder() {
        }

        @Override
        public CompletionStage<Void> recordOnline(ClientSession session) {
            return COMPLETED;
        }

        @Override
        public CompletionStage<Void> recordHeartbeat(ClientSession session, long serverTimeMillis) {
            return COMPLETED;
        }

        @Override
        public CompletionStage<Void> recordOffline(ClientSession session) {
            return COMPLETED;
        }
    }
}
