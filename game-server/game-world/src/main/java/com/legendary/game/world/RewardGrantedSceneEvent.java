package com.legendary.game.world;

import java.util.Objects;

/** 怪物死亡后给攻击者发放的服务端奖励事件。 */
public record RewardGrantedSceneEvent(
        String rewardId,
        String sceneId,
        String playerId,
        int experience,
        int gold) implements SceneEvent {

    public RewardGrantedSceneEvent {
        requireText(rewardId, "rewardId");
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(playerId, "playerId");
        if (experience < 0 || gold < 0) {
            throw new IllegalArgumentException("reward values must not be negative");
        }
    }

    private static void requireText(String value, String fieldName) {
        Objects.requireNonNull(value, fieldName);
        if (value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
    }
}
