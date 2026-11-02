package com.legendary.game.world;

/**
 * 场景内部使用的移动方向。
 *
 * <p>领域模块不直接依赖 Protocol Buffers 的枚举，这样移动规则可以脱离网络协议进行
 * 单元测试；网络层只负责把协议枚举映射成这个领域值。</p>
 */
public enum MoveDirection {
    UP(0, 1),
    DOWN(0, -1),
    LEFT(-1, 0),
    RIGHT(1, 0);

    private final int deltaX;
    private final int deltaY;

    MoveDirection(int deltaX, int deltaY) {
        this.deltaX = deltaX;
        this.deltaY = deltaY;
    }

    public int deltaX() {
        return deltaX;
    }

    public int deltaY() {
        return deltaY;
    }
}
