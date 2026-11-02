package com.legendary.game.world;

/** 服务端拒绝攻击输入的领域原因。 */
public enum AttackRejectionReason {
    NONE,
    NOT_IN_SCENE,
    INVALID_INPUT_SEQUENCE,
    INVALID_SKILL,
    INVALID_DIRECTION,
    SKILL_ON_COOLDOWN,
    OUT_OF_RANGE,
    TARGET_DEAD
}
