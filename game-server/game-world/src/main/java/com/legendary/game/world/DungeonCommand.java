package com.legendary.game.world;

import java.util.Objects;
import java.util.function.Consumer;

/** 网络层只传会话身份和操作意图，所有副本写入都由 Scene 的 Tick 执行。 */
public record DungeonCommand(String playerId, long connectionGeneration, long runId, Action action,
                             MoveDirection direction, Consumer<DungeonSnapshot> completion) implements SceneCommand {
    public DungeonCommand {
        Objects.requireNonNull(playerId);
        Objects.requireNonNull(action);
        Objects.requireNonNull(completion);
    }

    public enum Action {
        START, MOVE, ATTACK
    }

    @Override
    public void execute(Scene scene) {
        completion.accept(scene.dungeonInput(this));
    }

    @Override
    public String name() {
        return "dungeon-input";
    }
}
