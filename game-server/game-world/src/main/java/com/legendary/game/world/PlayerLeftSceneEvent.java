package com.legendary.game.world;

import java.util.Objects;
import java.util.List;

/** 玩家实体从场景移除后发布的事件。 */
public record PlayerLeftSceneEvent(
        String sceneId,
        String playerId,
        List<ScenePlayerSnapshot> players) implements SceneEvent {

    public PlayerLeftSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(playerId, "playerId");
        players = List.copyOf(players);
    }
}
