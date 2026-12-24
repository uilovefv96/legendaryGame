package com.legendary.game.world;

import java.util.List;

/**
 * 场景快照刷新事件（如怪物定时刷新后，向场内在线玩家同步最新实体列表）。
 */
public record SceneSnapshotRefreshedEvent(
        String sceneId,
        List<ScenePlayerSnapshot> players,
        List<MonsterSnapshot> monsters) implements SceneEvent {
}
