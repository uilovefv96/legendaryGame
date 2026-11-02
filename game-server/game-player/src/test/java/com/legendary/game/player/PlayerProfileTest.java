package com.legendary.game.player;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class PlayerProfileTest {

    @Test
    void shouldAddNonNegativeRewardWithoutChangingIdentity() {
        PlayerProfile profile = new PlayerProfile("hero", "account-1", "player-1", 10, 2);

        PlayerProfile updated = profile.addReward(100, 10);

        assertEquals("account-1", updated.accountId());
        assertEquals("player-1", updated.playerId());
        assertEquals(110, updated.experience());
        assertEquals(12, updated.gold());
    }

    @Test
    void shouldRejectNegativeReward() {
        PlayerProfile profile = new PlayerProfile("hero", "account-1", "player-1", 0, 0);

        assertThrows(IllegalArgumentException.class, () -> profile.addReward(-1, 0));
    }
}
