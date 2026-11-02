package com.legendary.game.bot;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class BotLoadMetricsTest {

    @Test
    void shouldCollectCountersAndLatencyPercentiles() {
        BotLoadMetrics metrics = new BotLoadMetrics();
        metrics.connectionAttempted();
        metrics.connectionAttempted();
        metrics.loginSucceeded(1_000_000);
        metrics.loginSucceeded(2_000_000);
        metrics.reconnectSucceeded();
        metrics.sceneEntered(3_000_000);
        metrics.moveCompleted(4_000_000);
        metrics.botCompleted();

        BotLoadMetrics.BotLoadReport report = metrics.snapshot();

        assertEquals(2, report.connectionAttempts());
        assertEquals(2, report.loginSuccesses());
        assertEquals(1, report.reconnectSuccesses());
        assertEquals(1, report.completedBots());
        assertEquals(0, report.failures());
        assertEquals(1.0, report.loginLatencyMillis().p50Millis());
        assertEquals(2.0, report.loginLatencyMillis().p95Millis());
        assertEquals(2.0, report.loginLatencyMillis().p99Millis());
        assertEquals(3.0, report.sceneLatencyMillis().p50Millis());
        assertEquals(4.0, report.moveLatencyMillis().p99Millis());
    }

    @Test
    void shouldReportNaNWhenNoLatencyWasRecorded() {
        BotLoadMetrics.BotLoadReport report = new BotLoadMetrics().snapshot();

        assertTrue(Double.isNaN(report.loginLatencyMillis().p50Millis()));
        assertTrue(Double.isNaN(report.sceneLatencyMillis().p95Millis()));
        assertTrue(Double.isNaN(report.moveLatencyMillis().p99Millis()));
    }
}
