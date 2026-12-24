package com.legendary.game.world;

import com.legendary.game.battle.AttackRules;
import java.util.List;

import static com.legendary.game.world.DungeonSnapshot.Phase.*;

/** 一次单人挑战，只在 Scene 的 Tick 线程内可变；重试创建新对象，不逐个清空旧字段。 */
final class DungeonRun {
    static final int MAX_HEALTH = 30;
    private static final int BOSS_ENTRANCE_X = 6;
    private static final long BOSS_INTERVAL = 80;
    private static final long BOSS_WINDUP = 24;
    private static final int BOSS_DAMAGE = 10;
    private final long id;
    private final long startTick;
    private DungeonSnapshot.Phase phase = COURTYARD;
    private MonsterState monster;
    private int x;
    private int y;
    private int health = MAX_HEALTH;
    private long lastMoveTick = -1;
    private long nextAttackTick;
    private long nextWarningTick;
    private long impactTick;
    private long vulnerableUntil;
    private long endTick;
    private DungeonSnapshot.Warning warning;

    DungeonRun(long id, long startTick) {
        this.id = id;
        this.startTick = startTick;
        this.monster = new MonsterState("guard-" + id, 3, 0, 20);
    }

    long id() {
        return id;
    }

    boolean finished() {
        return phase == CLEARED || phase == FAILED;
    }

    void move(MoveDirection direction, long tick) {
        if (finished() || tick == lastMoveTick) return;

        int nextX = x + direction.deltaX();
        int nextY = y + direction.deltaY();
        // 桥外是水；清怪之前，只能在西岸活动。此处才是地图碰撞的权威来源。
        boolean courtyard = nextX >= -1 && nextX <= 2 && Math.abs(nextY) <= 2;
        boolean bridge = phase != COURTYARD && nextX >= 3 && nextX < BOSS_ENTRANCE_X && nextY == 0;
        boolean arena = phase != COURTYARD && nextX >= BOSS_ENTRANCE_X && nextX <= 11 && Math.abs(nextY) <= 2;
        if ((!courtyard && !bridge && !arena) || (monster != null && monster.x() == nextX && monster.y() == nextY)) {
            return;
        }
        x = nextX;
        y = nextY;
        lastMoveTick = tick;
        if (phase == BRIDGE && arena) {
            phase = BOSS;
            monster = new MonsterState("boss-" + id, 10, 0, 50);
            nextWarningTick = tick + BOSS_INTERVAL;
        }
    }

    void attack(MoveDirection direction, long tick) {
        if (finished() || monster == null || tick < nextAttackTick) return;
        if (phase == BOSS && tick >= vulnerableUntil) return;
        if (x + direction.deltaX() != monster.x() || y + direction.deltaY() != monster.y()) return;

        AttackRules.SkillRule attack = AttackRules.find(1);
        monster.applyDamage(attack.damage());
        nextAttackTick = tick + attack.cooldownTicks();
        if (monster.health() > 0) return;

        monster = null;
        if (phase == COURTYARD) {
            phase = BRIDGE;
        } else {
            finish(CLEARED, tick);
        }
    }

    /** 返回是否有新状态要推送；闲置 Tick 不发全量消息。 */
    boolean tick(long tick) {
        if (phase != BOSS) return false;
        if (warning == null && tick >= nextWarningTick) {
            warning = new DungeonSnapshot.Warning(x, y, 1);
            impactTick = tick + BOSS_WINDUP;
            return true;
        }
        if (warning == null || tick < impactTick) return tick == vulnerableUntil;

        // 先消费本 Tick 的移动，再按当前位置判定；预警不会跟着玩家移动。
        if (Math.abs(x - warning.x()) <= warning.radius() && Math.abs(y - warning.y()) <= warning.radius()) {
            health = Math.max(0, health - BOSS_DAMAGE);
        }
        warning = null;
        // 破绽在砸地结算后开启，给玩家留出回到近战距离的时间。
        vulnerableUntil = tick + 60;
        nextWarningTick = tick + BOSS_INTERVAL;
        if (health == 0) finish(FAILED, tick);
        return true;
    }

    DungeonSnapshot snapshot(long tick) {
        return new DungeonSnapshot(id, phase, x, y, health, (finished() ? endTick : tick) - startTick,
                monster == null ? List.of() : List.of(monster.snapshot()), warning,
                phase == BOSS && tick < vulnerableUntil);
    }

    private void finish(DungeonSnapshot.Phase result, long tick) {
        phase = result;
        endTick = tick;
        warning = null;
    }
}
