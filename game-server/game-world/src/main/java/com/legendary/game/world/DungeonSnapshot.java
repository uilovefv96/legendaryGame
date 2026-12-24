package com.legendary.game.world;

import java.util.List;

/** 副本的不可变全量快照。网络线程可安全编码，不会看到只更新了一半的本局状态。 */
public record DungeonSnapshot(long runId, Phase phase, int x, int y, int health, long elapsedTicks,
                              List<MonsterSnapshot> monsters, Warning warning, boolean bossVulnerable) {
    public DungeonSnapshot {
        monsters = List.copyOf(monsters);
    }

    public enum Phase {
        COURTYARD, BRIDGE, BOSS, CLEARED, FAILED
    }

    /** 预警范围固定在蓄力时的格子；半径按方形格子距离计算。 */
    public record Warning(int x, int y, int radius) {
    }
}
