package com.legendary.game.bot;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 批量 Bot 的本地统计器。
 *
 * <p>这里暂时不把每个 Bot 的详细标签直接写入 Prometheus，避免产生高基数指标。批量运行
 * 结束后输出一份汇总，Prometheus 负责观察服务端运行时，Bot 负责记录客户端视角的阶段耗时。</p>
 */
public final class BotLoadMetrics {
    private final AtomicInteger connectionAttempts = new AtomicInteger();
    private final AtomicInteger loginSuccesses = new AtomicInteger();
    private final AtomicInteger reconnectSuccesses = new AtomicInteger();
    private final AtomicInteger completedBots = new AtomicInteger();
    private final AtomicInteger failures = new AtomicInteger();
    private final ConcurrentLinkedQueue<Long> loginLatencyNanos = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<Long> sceneLatencyNanos = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<Long> moveLatencyNanos = new ConcurrentLinkedQueue<>();

    public void connectionAttempted() {
        connectionAttempts.incrementAndGet();
    }

    public void loginSucceeded(long latencyNanos) {
        loginSuccesses.incrementAndGet();
        loginLatencyNanos.add(latencyNanos);
    }

    public void reconnectSucceeded() {
        reconnectSuccesses.incrementAndGet();
    }

    public void sceneEntered(long latencyNanos) {
        sceneLatencyNanos.add(latencyNanos);
    }

    public void moveCompleted(long latencyNanos) {
        moveLatencyNanos.add(latencyNanos);
    }

    public void botCompleted() {
        completedBots.incrementAndGet();
    }

    public void failed() {
        failures.incrementAndGet();
    }

    public BotLoadReport snapshot() {
        return new BotLoadReport(
                connectionAttempts.get(),
                loginSuccesses.get(),
                reconnectSuccesses.get(),
                completedBots.get(),
                failures.get(),
                percentileMillis(loginLatencyNanos),
                percentileMillis(sceneLatencyNanos),
                percentileMillis(moveLatencyNanos));
    }

    private static LatencyPercentiles percentileMillis(ConcurrentLinkedQueue<Long> values) {
        List<Long> sorted = new ArrayList<>(values);
        Collections.sort(sorted);
        return new LatencyPercentiles(
                percentile(sorted, 0.50),
                percentile(sorted, 0.95),
                percentile(sorted, 0.99));
    }

    private static double percentile(List<Long> sortedNanos, double quantile) {
        if (sortedNanos.isEmpty()) {
            return Double.NaN;
        }
        int index = (int) Math.ceil(sortedNanos.size() * quantile) - 1;
        index = Math.max(0, Math.min(index, sortedNanos.size() - 1));
        return sortedNanos.get(index) / 1_000_000.0;
    }

    public record LatencyPercentiles(double p50Millis, double p95Millis, double p99Millis) {
    }

    public record BotLoadReport(
            int connectionAttempts,
            int loginSuccesses,
            int reconnectSuccesses,
            int completedBots,
            int failures,
            LatencyPercentiles loginLatencyMillis,
            LatencyPercentiles sceneLatencyMillis,
            LatencyPercentiles moveLatencyMillis) {

        public String summary() {
            return "Bot load report: attempts=" + connectionAttempts
                    + ", loginSuccesses=" + loginSuccesses
                    + ", reconnectSuccesses=" + reconnectSuccesses
                    + ", completedBots=" + completedBots
                    + ", failures=" + failures
                    + ", loginLatencyMillis=" + loginLatencyMillis
                    + ", sceneLatencyMillis=" + sceneLatencyMillis
                    + ", moveLatencyMillis=" + moveLatencyMillis;
        }
    }
}
