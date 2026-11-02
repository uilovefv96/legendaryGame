package com.legendary.game.world;

/**
 * 场景中一个玩家的只读位置快照。
 *
 * <p>快照是场景线程生成的结果，不允许网络线程直接修改其中的坐标。后续网络层会把
 * 这个领域对象转换为 Protocol Buffers 消息，避免 {@code game-world} 依赖 Netty 或
 * Protobuf 的传输细节。</p>
 */
public record ScenePlayerSnapshot(String playerId, int x, int y, int lastInputSequence) {

    /** 兼容进入场景时创建初始位置的简写构造器。 */
    public ScenePlayerSnapshot(String playerId, int x, int y) {
        this(playerId, x, y, 0);
    }
}
