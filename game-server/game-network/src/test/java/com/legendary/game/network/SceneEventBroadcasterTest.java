package com.legendary.game.network;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.legendary.game.network.protocol.GameMessage;
import com.legendary.game.network.protocol.GameMessageDecoder;
import com.legendary.game.network.protocol.GameMessageEncoder;
import com.legendary.game.network.protocol.MessageType;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.player.PlayerReward;
import com.legendary.game.player.PlayerRewardStore;
import com.legendary.game.world.RewardGrantedSceneEvent;
import com.legendary.protocol.LoginRequest;
import com.legendary.protocol.RewardEvent;
import io.netty.buffer.ByteBuf;
import io.netty.channel.embedded.EmbeddedChannel;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

class SceneEventBroadcasterTest {

    @Test
    void rewardIsNotBroadcastBeforePersistenceCompletes() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = loggedInChannel(sessionRegistry);
        String playerId = sessionRegistry.currentSession(channel).orElseThrow().playerId();
        CompletableFuture<PlayerRewardStore.ApplyResult> applyFuture = new CompletableFuture<>();
        PlayerRewardStore rewardStore = pendingRewardStore(applyFuture);
        try {
            SceneEventBroadcaster broadcaster = new SceneEventBroadcaster(sessionRegistry, rewardStore);
            broadcaster.onSceneEvent(rewardEvent(playerId));

            assertNull(channel.readOutbound());
            assertTrue(applyFuture.complete(PlayerRewardStore.ApplyResult.applied()));

            RewardEvent reward = readReward(channel);
            assertEquals("reward-1", reward.getRewardId());
            assertEquals(100, reward.getExperience());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void failedPersistenceDoesNotTellClientThatRewardWasGranted() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = loggedInChannel(sessionRegistry);
        String playerId = sessionRegistry.currentSession(channel).orElseThrow().playerId();
        try {
            CompletableFuture<PlayerRewardStore.ApplyResult> failed = CompletableFuture.completedFuture(
                    PlayerRewardStore.ApplyResult.failed(new IllegalStateException("database unavailable")));
            SceneEventBroadcaster broadcaster = new SceneEventBroadcaster(
                    sessionRegistry, pendingRewardStore(failed));

            broadcaster.onSceneEvent(rewardEvent(playerId));

            assertNull(channel.readOutbound());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void duplicatePersistenceResultStillAllowsRetryBroadcast() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = loggedInChannel(sessionRegistry);
        String playerId = sessionRegistry.currentSession(channel).orElseThrow().playerId();
        try {
            CompletableFuture<PlayerRewardStore.ApplyResult> duplicate = CompletableFuture.completedFuture(
                    PlayerRewardStore.ApplyResult.duplicate());
            SceneEventBroadcaster broadcaster = new SceneEventBroadcaster(
                    sessionRegistry, pendingRewardStore(duplicate));

            broadcaster.onSceneEvent(rewardEvent(playerId));

            assertEquals("reward-1", readReward(channel).getRewardId());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    private EmbeddedChannel loggedInChannel(SessionRegistry sessionRegistry) {
        EmbeddedChannel channel = new EmbeddedChannel(new GameMessageEncoder());
        sessionRegistry.login(channel, LoginRequest.newBuilder().setAccountName("player-001").build());
        return channel;
    }

    private PlayerRewardStore pendingRewardStore(
            CompletableFuture<PlayerRewardStore.ApplyResult> applyFuture) {
        return new PlayerRewardStore() {
            @Override
            public java.util.concurrent.CompletionStage<ApplyResult> apply(PlayerReward reward) {
                return applyFuture;
            }
        };
    }

    private RewardGrantedSceneEvent rewardEvent(String playerId) {
        return new RewardGrantedSceneEvent("reward-1", "default-scene", playerId, 100, 10);
    }

    private RewardEvent readReward(EmbeddedChannel channel) {
        ByteBuf encoded = channel.readOutbound();
        assertTrue(encoded != null, "expected reward event");
        EmbeddedChannel decoder = new EmbeddedChannel(new GameMessageDecoder());
        try {
            assertTrue(decoder.writeInbound(encoded));
            GameMessage message = decoder.readInbound();
            assertEquals(MessageType.REWARD_EVENT, message.type());
            return (RewardEvent) message.body();
        } finally {
            decoder.finishAndReleaseAll();
        }
    }
}
