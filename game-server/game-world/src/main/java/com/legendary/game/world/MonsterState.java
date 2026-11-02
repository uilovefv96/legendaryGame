package com.legendary.game.world;

/**
 * 场景线程内部维护的怪物状态。
 *
 * <p>该类不暴露给网络层；只有 {@link Scene} 所在线程可以修改 health。网络广播使用
 * {@link #snapshot()} 取得不可变结果，避免出站编码过程中读取到半更新状态。</p>
 */
final class MonsterState {
    private final String monsterId;
    private final int x;
    private final int y;
    private int health;

    MonsterState(String monsterId, int x, int y, int health) {
        this.monsterId = monsterId;
        this.x = x;
        this.y = y;
        this.health = health;
    }

    String monsterId() {
        return monsterId;
    }

    int x() {
        return x;
    }

    int y() {
        return y;
    }

    int health() {
        return health;
    }

    void applyDamage(int damage) {
        health = Math.max(0, health - damage);
    }

    MonsterSnapshot snapshot() {
        return new MonsterSnapshot(monsterId, x, y, health);
    }
}
