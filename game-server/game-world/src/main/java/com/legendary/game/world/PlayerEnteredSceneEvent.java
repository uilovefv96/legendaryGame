package com.legendary.game.world;

import java.util.List;
import java.util.Objects;

/** 玩家首次进入场景后发布的事件。 */
public record PlayerEnteredSceneEvent(
        String sceneId,
        ScenePlayerSnapshot player,
        List<ScenePlayerSnapshot> players) implements SceneEvent {

    public PlayerEnteredSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(player, "player");
        players = List.copyOf(players);
    }
}
