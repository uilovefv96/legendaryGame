package com.legendary.game.world;

/** Boss 出招等 Tick 驱动的变化，只推送给本局玩家。 */
public record DungeonUpdatedSceneEvent(String playerId, DungeonSnapshot snapshot) implements SceneEvent {
    @Override
    public String sceneId() {
        return "abandoned-outpost";
    }
}
