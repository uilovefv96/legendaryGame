package com.legendary.game.world;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
}
