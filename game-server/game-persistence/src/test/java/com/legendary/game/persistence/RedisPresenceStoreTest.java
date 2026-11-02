package com.legendary.game.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.legendary.game.network.session.ClientSession;
import io.netty.channel.embedded.EmbeddedChannel;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

class RedisPresenceStoreTest {

    @Test
    void shouldRecordHeartbeatAndIgnoreStaleOfflineCallbackWhenRedisIsEnabled() {
        Assumptions.assumeTrue(
                Boolean.getBoolean("game.redis.integration"),
                "set -Dgame.redis.integration=true to run the Redis integration test");

        String accountName = "redis-test-" + UUID.randomUUID();
        String keyPrefix = "legendary:test:presence:" + UUID.randomUUID();
        RedisPresenceStore store = RedisPresenceStore.connect(
                System.getProperty("game.redis.host", "127.0.0.1"),
                Integer.getInteger("game.redis.port", 6379),
                System.getProperty("game.redis.password", ""),
                keyPrefix,
                Duration.ofSeconds(10));
        EmbeddedChannel firstChannel = new EmbeddedChannel();
        EmbeddedChannel secondChannel = new EmbeddedChannel();
        ClientSession first = session(accountName, firstChannel, 1, 1001);
        ClientSession second = session(accountName, secondChannel, 2, 1002);
        try {
            store.recordOnline(first).toCompletableFuture().join();
            assertEquals("player-1001", store.find(accountName).toCompletableFuture().join().orElseThrow().playerId());

            store.recordHeartbeat(first, 123456789L).toCompletableFuture().join();
            assertEquals(123456789L,
                    store.find(accountName).toCompletableFuture().join().orElseThrow().lastHeartbeatMillis());

            store.recordOnline(second).toCompletableFuture().join();
            // 模拟旧连接的延迟在线回调，不能覆盖已经建立的新连接状态。
            store.recordOnline(first).toCompletableFuture().join();
            assertEquals("player-1002", store.find(accountName).toCompletableFuture().join().orElseThrow().playerId());
            store.recordOffline(first).toCompletableFuture().join();
            assertEquals("player-1002", store.find(accountName).toCompletableFuture().join().orElseThrow().playerId());

            store.recordOffline(second).toCompletableFuture().join();
            assertTrue(store.find(accountName).toCompletableFuture().join().isEmpty());
        } finally {
            store.close();
            firstChannel.finishAndReleaseAll();
            secondChannel.finishAndReleaseAll();
        }
    }

    private ClientSession session(
            String accountName,
            EmbeddedChannel channel,
            long generation,
            long id) {
        return new ClientSession(
                "session-" + generation,
                accountName,
                "account-" + id,
                "player-" + id,
                channel,
                1000L,
                generation);
    }
}
