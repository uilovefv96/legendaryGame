package com.legendary.game.world;

import java.util.List;
import java.util.Objects;

/**
 * 进入场景命令的执行结果。
 *
 * <p>网络层只根据这个结果构造响应消息；场景模块不关心客户端连接和消息编码。</p>
 */
public record SceneEntryResult(
        boolean accepted,
        String sceneId,
        List<ScenePlayerSnapshot> players,
        boolean added,
        List<MonsterSnapshot> monsters) {

    public SceneEntryResult {
        Objects.requireNonNull(sceneId, "sceneId");
        players = List.copyOf(players);
        monsters = List.copyOf(monsters);
    }
}
