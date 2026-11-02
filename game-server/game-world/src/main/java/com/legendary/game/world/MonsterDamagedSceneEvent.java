package com.legendary.game.world;

import java.util.List;
import java.util.Objects;

/** 怪物受到服务端结算伤害后发布的事件。 */
public record MonsterDamagedSceneEvent(
        String sceneId,
        String attackerId,
        MonsterSnapshot monster,
        int damage,
        List<ScenePlayerSnapshot> players) implements SceneEvent {

    public MonsterDamagedSceneEvent {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(attackerId, "attackerId");
        Objects.requireNonNull(monster, "monster");
        players = List.copyOf(players);
    }
}
