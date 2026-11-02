package com.legendary.game.world;

import java.util.Objects;
import java.util.List;

/** 玩家移动并通过服务端校验后发布的事件。 */
public record PlayerMovedSceneEvent(
        String sceneId,
        ScenePlayerSnapshot player,
        List<ScenePlayerSnapshot> players) implements SceneEvent {

    public PlayerMovedSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(player, "player");
        players = List.copyOf(players);
    }
}
