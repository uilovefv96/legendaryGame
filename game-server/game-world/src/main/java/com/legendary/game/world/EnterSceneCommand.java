package com.legendary.game.world;

import java.util.Objects;
import java.util.function.Consumer;

/**
 * 请求一个玩家进入场景的命令。
 *
 * <p>命令只保存业务输入和完成回调，不在创建时修改场景状态。真正的状态变更发生在
 * {@link #execute(Scene)} 被场景 Tick 线程调用时。</p>
 */
public final class EnterSceneCommand implements SceneCommand {
    private final String playerId;
    private final String requestedSceneId;
    private final Consumer<SceneEntryResult> completion;

    public EnterSceneCommand(
            String playerId,
            String requestedSceneId,
            Consumer<SceneEntryResult> completion) {
        this.playerId = requireText(playerId, "playerId");
        this.requestedSceneId = requestedSceneId == null ? "" : requestedSceneId.trim();
        this.completion = Objects.requireNonNull(completion, "completion");
    }

    @Override
    public void execute(Scene scene) {
        SceneEntryResult result = scene.enter(playerId, requestedSceneId);
        completion.accept(result);
        if (result.accepted() && result.added()) {
            ScenePlayerSnapshot player = result.players().stream()
                    .filter(value -> value.playerId().equals(playerId))
                    .findFirst()
                    .orElseThrow();
            scene.publish(new PlayerEnteredSceneEvent(result.sceneId(), player, result.players()));
        }
    }

    @Override
    public String name() {
        return "enter-scene";
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
