package com.legendary.game.world;

import java.util.Objects;
import java.util.List;

/**
 * 离开场景命令的领域结果。
 *
 * <p>网络层只需要知道玩家是否确实存在于场景中；场景模块不直接关心连接关闭、
 * Session 清理或协议消息。</p>
 */
public record SceneLeaveResult(
        boolean removed,
        String sceneId,
        String playerId,
        List<ScenePlayerSnapshot> players) {

    public SceneLeaveResult {
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(playerId, "playerId");
        players = List.copyOf(players);
    }
}
