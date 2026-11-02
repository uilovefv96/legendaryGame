package com.legendary.game.world;

import java.util.Objects;
import java.util.function.Consumer;

/**
 * 请求场景线程移除一个玩家实体的命令。
 *
 * <p>断线发生在 Netty EventLoop 线程，但不能在那里直接修改场景 Map。网络线程只捕获
 * 已登录的 {@code playerId} 并提交本命令，真正的移除由 scene-tick 线程顺序执行。</p>
 */
public final class LeaveSceneCommand implements SceneCommand {
    private final String playerId;
    private final Consumer<SceneLeaveResult> completion;

    public LeaveSceneCommand(String playerId, Consumer<SceneLeaveResult> completion) {
        this.playerId = requireText(playerId, "playerId");
        this.completion = Objects.requireNonNull(completion, "completion");
    }

    @Override
    public void execute(Scene scene) {
        SceneLeaveResult result = scene.leave(playerId);
        completion.accept(result);
        if (result.removed()) {
            scene.publish(new PlayerLeftSceneEvent(result.sceneId(), result.playerId(), result.players()));
        }
    }

    @Override
    public String name() {
        return "leave-scene";
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
