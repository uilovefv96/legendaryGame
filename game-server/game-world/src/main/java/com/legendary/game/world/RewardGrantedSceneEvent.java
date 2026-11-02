package com.legendary.game.world;

import java.util.Objects;

/** 怪物死亡后给攻击者发放的服务端奖励事件。 */
public record RewardGrantedSceneEvent(
        String sceneId,
        String playerId,
        int experience,
        int gold) implements SceneEvent {

    public RewardGrantedSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(playerId, "playerId");
    }
}
