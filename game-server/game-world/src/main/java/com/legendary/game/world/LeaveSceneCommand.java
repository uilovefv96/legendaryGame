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
    private final Long expectedGeneration;
    private final Consumer<SceneLeaveResult> completion;

    public LeaveSceneCommand(String playerId, Consumer<SceneLeaveResult> completion) {
        this(playerId, null, completion);
    }

    /**
     * 创建带断线代次校验的延迟离场命令。
     *
     * <p>如果旧连接断开后玩家已经用新连接登录，场景线程必须忽略旧连接留下的离场任务，
     * 否则会把刚恢复的玩家实体误删。</p>
     */
    public LeaveSceneCommand(
            String playerId,
            long expectedGeneration,
            Consumer<SceneLeaveResult> completion) {
        this(playerId, Long.valueOf(expectedGeneration), completion);
    }

    private LeaveSceneCommand(
            String playerId,
            Long expectedGeneration,
            Consumer<SceneLeaveResult> completion) {
        this.playerId = requireText(playerId, "playerId");
        this.expectedGeneration = expectedGeneration;
        this.completion = Objects.requireNonNull(completion, "completion");
    }

    @Override
    public void execute(Scene scene) {
        SceneLeaveResult result = expectedGeneration == null
                ? scene.leave(playerId)
                : scene.leaveAfterGrace(playerId, expectedGeneration);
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
