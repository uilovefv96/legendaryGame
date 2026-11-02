package com.legendary.game.world;

import java.util.List;
import java.util.Objects;

/** 怪物血量降为零后发布的实体移除事件。 */
public record MonsterRemovedSceneEvent(
        String sceneId,
        String monsterId,
        List<ScenePlayerSnapshot> players) implements SceneEvent {

    public MonsterRemovedSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(monsterId, "monsterId");
        players = List.copyOf(players);
    }
}
