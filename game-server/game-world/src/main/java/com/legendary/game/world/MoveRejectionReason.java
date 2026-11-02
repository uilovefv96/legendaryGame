package com.legendary.game.world;

/** 服务端拒绝移动输入的领域原因。 */
public enum MoveRejectionReason {
    NONE,
    NOT_IN_SCENE,
    INVALID_INPUT_SEQUENCE,
    OUT_OF_BOUNDS,
    INVALID_DIRECTION
}
