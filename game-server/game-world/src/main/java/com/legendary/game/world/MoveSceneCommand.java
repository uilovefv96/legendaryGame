package com.legendary.game.world;

import java.util.Objects;
import java.util.function.Consumer;

/**
 * 请求场景线程处理一次玩家移动输入的命令。
 *
 * <p>客户端只提供方向和递增输入序号；最终坐标由场景线程根据当前位置、地图边界和
 * 输入序号计算。客户端提交坐标、速度或伤害等字段不会改变这个命令的输入模型。</p>
 */
public final class MoveSceneCommand implements SceneCommand {
    private final String playerId;
    private final MoveDirection direction;
    private final int inputSequence;
    private final Consumer<SceneMoveResult> completion;

    public MoveSceneCommand(
            String playerId,
            MoveDirection direction,
            int inputSequence,
            Consumer<SceneMoveResult> completion) {
        this.playerId = requireText(playerId, "playerId");
        this.direction = direction;
        this.inputSequence = inputSequence;
        this.completion = Objects.requireNonNull(completion, "completion");
    }

    @Override
    public void execute(Scene scene) {
        SceneMoveResult result = scene.move(playerId, direction, inputSequence);
        completion.accept(result);
        if (result.accepted()) {
            scene.publish(new PlayerMovedSceneEvent(
                    result.sceneId(),
                    result.player().orElseThrow(),
                    result.players()));
        }
    }

    @Override
    public String name() {
        return "move-scene";
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
