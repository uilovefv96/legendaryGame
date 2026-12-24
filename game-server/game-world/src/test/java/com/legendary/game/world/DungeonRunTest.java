package com.legendary.game.world;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class DungeonRunTest {
    @Test
    void clearingCourtyardOpensBridgeAndRetryCreatesFreshRun() {
        try (Scene scene = new Scene()) {
            scene.cancelScheduledLeave("a", 1);
            scene.submit(new EnterSceneCommand("a", Scene.DEFAULT_SCENE_ID, ignored -> { }));
            scene.tickOnce();
            DungeonSnapshot first = input(scene, "a", 0, DungeonCommand.Action.START, null);
            assertEquals(DungeonSnapshot.Phase.COURTYARD, first.phase());
            input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            assertEquals(2, input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT).x());
            hit(scene, first.runId(), 2);
            DungeonSnapshot cleared = input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            assertEquals(DungeonSnapshot.Phase.BRIDGE, cleared.phase());
            assertEquals(3, cleared.x());

            for (int i = 0; i < 6; i++) {
                input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            }
            assertEquals(50, hit(scene, first.runId(), 1).monsters().getFirst().health(),
                    "首领出招前不能靠连按普攻跳过机制");
            for (int i = 0; i < 110; i++) scene.tickOnce();
            DungeonSnapshot won = hit(scene, first.runId(), 5);
            assertEquals(DungeonSnapshot.Phase.CLEARED, won.phase());
            assertTrue(won.monsters().isEmpty());
            DungeonSnapshot next = input(scene, "a", first.runId(), DungeonCommand.Action.START, null);
            assertNotEquals(first.runId(), next.runId());
            assertNotEquals(first.monsters().getFirst().monsterId(), next.monsters().getFirst().monsterId());
            assertEquals(30, next.health());
            assertEquals(0, next.x());
            assertNull(input(scene, "a", first.runId(), DungeonCommand.Action.MOVE, MoveDirection.RIGHT));
        }
    }

    @Test
    void bossWarningStaysAtItsOriginalCellsAndRepeatedHitsFailTheRun() {
        var updates = new AtomicReference<DungeonSnapshot>();
        try (Scene scene = new Scene(100, 100, event -> {
            if (event instanceof DungeonUpdatedSceneEvent update) updates.set(update.snapshot());
        })) {
            scene.cancelScheduledLeave("a", 1);
            scene.submit(new EnterSceneCommand("a", Scene.DEFAULT_SCENE_ID, ignored -> { }));
            scene.tickOnce();
            long id = input(scene, "a", 0, DungeonCommand.Action.START, null).runId();
            for (int i = 0; i < 2; i++) input(scene, "a", id, DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            hit(scene, id, 2);
            for (int i = 0; i < 4; i++) input(scene, "a", id, DungeonCommand.Action.MOVE, MoveDirection.RIGHT);
            assertNull(input(scene, "a", id, DungeonCommand.Action.START, null), "活动局不能重开");
            assertEquals(6, input(scene, "a", 0, DungeonCommand.Action.START, null).x(), "重复初次请求不换局");
            advance(scene, 80);
            assertEquals(6, updates.get().warning().x());
            input(scene, "a", id, DungeonCommand.Action.MOVE, MoveDirection.UP);
            input(scene, "a", id, DungeonCommand.Action.MOVE, MoveDirection.UP);
            advance(scene, 24);
            assertEquals(30, updates.get().health());
            assertNull(updates.get().warning());
            advance(scene, 3 * 104);
            assertEquals(0, updates.get().health());
            assertEquals(DungeonSnapshot.Phase.FAILED, updates.get().phase());
            assertEquals(30, input(scene, "a", id, DungeonCommand.Action.START, null).health());
        }
    }

    private static void advance(Scene scene, int ticks) {
        for (int i = 0; i < ticks; i++) scene.tickOnce();
    }

    private static DungeonSnapshot hit(Scene scene, long runId, int count) {
        DungeonSnapshot result = null;
        for (int i = 0; i < count; i++) {
            scene.tickOnce();
            result = input(scene, "a", runId, DungeonCommand.Action.ATTACK, MoveDirection.RIGHT);
        }
        return result;
    }

    private static DungeonSnapshot input(Scene scene, String playerId, long runId,
            DungeonCommand.Action action, MoveDirection direction) {
        AtomicReference<DungeonSnapshot> result = new AtomicReference<>();
        assertTrue(scene.submit(new DungeonCommand(playerId, 1, runId, action, direction, result::set)));
        scene.tickOnce();
        return result.get();
    }
}
