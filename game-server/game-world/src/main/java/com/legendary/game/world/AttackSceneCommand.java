package com.legendary.game.world;

import java.util.Objects;
import java.util.UUID;
import java.util.function.Consumer;

/**
 * 请求场景线程执行一次普通攻击。
 *
 * <p>攻击目标、距离、冷却、伤害和奖励均由场景线程判定。客户端只能提交技能、方向和
 * 输入序号，不能提交目标血量、伤害或奖励。</p>
 */
public final class AttackSceneCommand implements SceneCommand {
    private final String playerId;
    private final int skillId;
    private final MoveDirection direction;
    private final int inputSequence;
    private final Consumer<SceneAttackResult> completion;

    public AttackSceneCommand(
            String playerId,
            int skillId,
            MoveDirection direction,
            int inputSequence,
            Consumer<SceneAttackResult> completion) {
        this.playerId = requireText(playerId, "playerId");
        this.skillId = skillId;
        this.direction = direction;
        this.inputSequence = inputSequence;
        this.completion = Objects.requireNonNull(completion, "completion");
    }

    @Override
    public void execute(Scene scene) {
        SceneAttackResult result = scene.attack(playerId, skillId, direction, inputSequence);
        completion.accept(result);
        if (result.accepted()) {
            result.target().ifPresent(target -> scene.publish(new MonsterDamagedSceneEvent(
                    result.sceneId(), result.attackerId(), target, result.damage(), result.players())));
            if (result.targetDead()) {
                scene.publish(new MonsterRemovedSceneEvent(
                        result.sceneId(), result.targetId(), result.players()));
                scene.publish(new RewardGrantedSceneEvent(
                        UUID.randomUUID().toString(),
                        result.sceneId(),
                        result.attackerId(),
                        result.experience(),
                        result.gold()));
            }
        }
    }

    @Override
    public String name() {
        return "attack-scene";
    }

    private static String requireText(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
