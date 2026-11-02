package com.legendary.game.player;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class PlayerRewardTest {

    @Test
    void shouldKeepRewardFactImmutable() {
        PlayerReward reward = new PlayerReward("reward-1", "scene-1", "player-1", 100, 10);

        assertEquals("reward-1", reward.rewardId());
        assertEquals("player-1", reward.playerId());
        assertEquals(100, reward.experience());
        assertEquals(10, reward.gold());
    }

    @Test
    void shouldRejectNegativeRewardValue() {
        assertThrows(
                IllegalArgumentException.class,
                () -> new PlayerReward("reward-1", "scene-1", "player-1", -1, 0));
    }

    @Test
    void shouldRejectIncompleteApplyResult() {
        assertThrows(
                IllegalArgumentException.class,
                () -> new PlayerRewardStore.ApplyResult(PlayerRewardStore.Status.FAILED, null));
    }
}
