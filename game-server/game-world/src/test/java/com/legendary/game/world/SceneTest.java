package com.legendary.game.world;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class SceneTest {
    @Test
    void commandRunsOnSceneTickThread() throws Exception {
        Scene scene = new Scene();
        CountDownLatch executed = new CountDownLatch(1);
        try {
            scene.start();
            assertTrue(scene.submit(SceneCommand.named("thread-check", () -> {
                assertTrue(Thread.currentThread().getName().startsWith("scene-tick"));
                executed.countDown();
            })));
            assertTrue(executed.await(1, TimeUnit.SECONDS));
        } finally {
            scene.close();
        }
    }

    @Test
    void tickProcessesAtMostConfiguredNumberOfCommands() {
        Scene scene = new Scene(10, 2);
        try {
            assertTrue(scene.submit(SceneCommand.named("command-1", () -> {
            })));
            assertTrue(scene.submit(SceneCommand.named("command-2", () -> {
            })));
            assertTrue(scene.submit(SceneCommand.named("command-3", () -> {
            })));

            assertEquals(2, scene.tickOnce());
            assertEquals(1, scene.tickOnce());
        } finally {
            scene.close();
        }
    }

    @Test
    void commandFailureDoesNotStopFollowingCommands() {
        Scene scene = new Scene(10, 10);
        int[] successfulCommands = {0};
        try {
            assertTrue(scene.submit(SceneCommand.named("failed-command", () -> {
                throw new IllegalStateException("expected test failure");
            })));
            assertTrue(scene.submit(SceneCommand.named("following-command", () -> successfulCommands[0]++)));

            assertEquals(2, scene.tickOnce());
            assertEquals(1, successfulCommands[0]);
        } finally {
            scene.close();
        }
    }

    @Test
    void enteringSamePlayerTwiceDoesNotCreateDuplicateSceneEntity() {
        Scene scene = new Scene(10, 10);
        SceneEntryResult[] results = new SceneEntryResult[2];
        try {
            assertTrue(scene.submit(new EnterSceneCommand(
                    "player-001",
                    "",
                    result -> results[0] = result)));
            assertTrue(scene.submit(new EnterSceneCommand(
                    "player-001",
                    Scene.DEFAULT_SCENE_ID,
                    result -> results[1] = result)));

            assertEquals(2, scene.tickOnce());
            assertTrue(results[0].accepted());
            assertTrue(results[1].accepted());
            assertEquals(1, results[1].players().size());
            assertEquals("player-001", results[1].players().get(0).playerId());
        } finally {
            scene.close();
        }
    }

    @Test
    void leavingPlayerRemovesSceneEntityAndIsIdempotent() {
        Scene scene = new Scene(10, 10);
        AtomicReference<SceneLeaveResult> firstResult = new AtomicReference<>();
        AtomicReference<SceneLeaveResult> secondResult = new AtomicReference<>();
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new LeaveSceneCommand("player-001", firstResult::set)));
            assertTrue(scene.submit(new LeaveSceneCommand("player-001", secondResult::set)));

            assertEquals(2, scene.tickOnce());
            assertTrue(firstResult.get().removed());
            assertFalse(secondResult.get().removed());
            assertEquals(0, scene.playerCount());
        } finally {
            scene.close();
        }
    }

    @Test
    void scenePublishesEnterAndLeaveEventsAfterStateChanges() {
        List<SceneEvent> events = new ArrayList<>();
        Scene scene = new Scene(10, 10, events::add);
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertTrue(scene.submit(new LeaveSceneCommand("player-001", ignored -> {
            })));

            assertEquals(2, scene.tickOnce());
            assertEquals(2, events.size());
            assertTrue(events.get(0) instanceof PlayerEnteredSceneEvent);
            assertTrue(events.get(1) instanceof PlayerLeftSceneEvent);
        } finally {
            scene.close();
        }
    }

    @Test
    void moveAcceptsIncreasingInputAndRejectsReplayAndOutOfBounds() {
        Scene scene = new Scene(10, 10, 2, 2, event -> {
        });
        SceneMoveResult[] results = new SceneMoveResult[3];
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());

            assertTrue(scene.submit(new MoveSceneCommand("player-001", MoveDirection.RIGHT, 1,
                    result -> results[0] = result)));
            assertTrue(scene.submit(new MoveSceneCommand("player-001", MoveDirection.RIGHT, 1,
                    result -> results[1] = result)));
            assertTrue(scene.submit(new MoveSceneCommand("player-001", MoveDirection.DOWN, 2,
                    result -> results[2] = result)));

            assertEquals(3, scene.tickOnce());
            assertTrue(results[0].accepted());
            assertEquals(1, results[0].player().orElseThrow().x());
            assertFalse(results[1].accepted());
            assertEquals(MoveRejectionReason.INVALID_INPUT_SEQUENCE, results[1].rejectionReason());
            assertFalse(results[2].accepted());
            assertEquals(MoveRejectionReason.OUT_OF_BOUNDS, results[2].rejectionReason());
        } finally {
            scene.close();
        }
    }

    @Test
    void attackDamagesAdjacentMonsterAndGrantsRewardOnDeath() {
        Scene scene = new Scene(20, 10, 3, 3, event -> {
        });
        SceneAttackResult[] result = new SceneAttackResult[1];
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 1, value -> result[0] = value)));
            assertEquals(1, scene.tickOnce());
            assertTrue(result[0].accepted());
            assertEquals(10, result[0].damage());
            assertEquals(10, result[0].targetHealth());

            // 普通攻击冷却为两个 Tick；先推进一个空 Tick，再发送第二次攻击。
            assertTrue(scene.submit(SceneCommand.named("cooldown-tick", () -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 2, value -> result[0] = value)));
            assertEquals(1, scene.tickOnce());
            assertTrue(result[0].targetDead());
            assertEquals(100, result[0].experience());
            assertEquals(10, result[0].gold());
            assertEquals(0, scene.monsterCount());
        } finally {
            scene.close();
        }
    }

    @Test
    void attackDeathPublishesRewardWithStableFactId() {
        List<SceneEvent> events = new ArrayList<>();
        Scene scene = new Scene(20, 10, 3, 3, events::add);
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 1, ignored -> {
                    })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(SceneCommand.named("cooldown-tick", () -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 2, ignored -> {
                    })));
            assertEquals(1, scene.tickOnce());

            RewardGrantedSceneEvent reward = events.stream()
                    .filter(RewardGrantedSceneEvent.class::isInstance)
                    .map(RewardGrantedSceneEvent.class::cast)
                    .findFirst()
                    .orElseThrow();
            assertFalse(reward.rewardId().isBlank());
            assertEquals("player-001", reward.playerId());
            assertEquals(100, reward.experience());
            assertEquals(10, reward.gold());
        } finally {
            scene.close();
        }
    }

    @Test
    void attackCooldownAndRangeAreEnforcedBySceneThread() {
        Scene scene = new Scene(20, 10, 3, 3, event -> {
        });
        SceneAttackResult[] results = new SceneAttackResult[2];
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 1, value -> results[0] = value)));
            assertTrue(scene.submit(new AttackSceneCommand(
                    "player-001", 1, MoveDirection.RIGHT, 2, value -> results[1] = value)));
            assertEquals(2, scene.tickOnce());
            assertTrue(results[0].accepted());
            assertEquals(AttackRejectionReason.SKILL_ON_COOLDOWN, results[1].rejectionReason());
        } finally {
            scene.close();
        }
    }

    @Test
    void reconnectCancelsDelayedLeaveBeforeItRemovesPlayer() throws Exception {
        Scene scene = new Scene(20, 10);
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());

            scene.scheduleLeave("player-001", 1, 80);
            scene.cancelScheduledLeave("player-001", 2);
            Thread.sleep(140);

            assertEquals(0, scene.tickOnce());
            assertEquals(1, scene.playerCount());
        } finally {
            scene.close();
        }
    }

    @Test
    void delayedLeaveRemovesPlayerAfterGracePeriod() throws Exception {
        Scene scene = new Scene(20, 10);
        try {
            assertTrue(scene.submit(new EnterSceneCommand("player-001", "", ignored -> {
            })));
            assertEquals(1, scene.tickOnce());

            scene.scheduleLeave("player-001", 1, 20);
            Thread.sleep(80);
            assertEquals(1, scene.tickOnce());
            assertEquals(0, scene.playerCount());
        } finally {
            scene.close();
        }
    }
}
