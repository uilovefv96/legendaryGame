package com.legendary.game.observability;

import static org.junit.jupiter.api.Assertions.assertTrue;

import com.legendary.game.network.session.SessionRegistry;
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry;
import org.junit.jupiter.api.Test;

class GameMetricsTest {
    @Test
    void scrapeContainsSceneAndSessionMetrics() {
        PrometheusMeterRegistry registry = new PrometheusMeterRegistry(
                io.micrometer.prometheusmetrics.PrometheusConfig.DEFAULT);
        GameMetrics metrics = new GameMetrics(registry, new SessionRegistry());

        metrics.commandSubmitted(3);
        metrics.tickCompleted(1_000_000, 2, 1, 1, 1);
        metrics.commandRejected();

        String scrape = registry.scrape();
        assertTrue(scrape.contains("legendary_scene_commands_submitted_total 1.0"));
        assertTrue(scrape.contains("legendary_scene_commands_rejected_total 1.0"));
        assertTrue(scrape.contains("legendary_scene_queue_size 1.0"));
        assertTrue(scrape.contains("legendary_online_sessions 0.0"));
    }
}
