package com.legendary.game.world;

/**
 * 场景运行指标的输出接口。
 *
 * <p>游戏逻辑只依赖这个很小的接口，不依赖 Micrometer、Prometheus 或 HTTP。这样监控
 * 系统不可用时，场景仍然可以继续处理移动和战斗；具体指标实现由启动层注入。</p>
 */
public interface SceneMetrics {
    SceneMetrics NOOP = new SceneMetrics() {
        @Override
        public void commandSubmitted(int queueSize) {
        }

        @Override
        public void commandRejected() {
        }

        @Override
        public void tickCompleted(long durationNanos, int processedCommands, int queueSize,
                                  int playerCount, int monsterCount) {
        }
    };

    /** 命令成功进入队列后调用。 */
    void commandSubmitted(int queueSize);

    /** 队列已满或场景已关闭，命令没有进入队列时调用。 */
    void commandRejected();

    /** 一次 Tick 完成后调用，参数是本次 Tick 的观测结果。 */
    void tickCompleted(long durationNanos, int processedCommands, int queueSize,
                       int playerCount, int monsterCount);
}
