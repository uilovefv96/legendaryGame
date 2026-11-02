package com.legendary.game.world;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/** 普通攻击命令的领域结果。 */
public record SceneAttackResult(
        boolean accepted,
        AttackRejectionReason rejectionReason,
        String sceneId,
        String attackerId,
        int skillId,
        int inputSequence,
        String targetId,
        int damage,
        int targetHealth,
        boolean targetDead,
        int experience,
        int gold,
        Optional<ScenePlayerSnapshot> attacker,
        Optional<MonsterSnapshot> target,
        List<ScenePlayerSnapshot> players) {

    public SceneAttackResult {
        Objects.requireNonNull(rejectionReason, "rejectionReason");
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(attackerId, "attackerId");
        Objects.requireNonNull(targetId, "targetId");
        Objects.requireNonNull(attacker, "attacker");
        Objects.requireNonNull(target, "target");
        players = List.copyOf(players);
        if (accepted == (rejectionReason != AttackRejectionReason.NONE)) {
            throw new IllegalArgumentException("attack result accepted and rejection reason disagree");
        }
    }
}
