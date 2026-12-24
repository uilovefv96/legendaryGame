package com.legendary.game.world;

/**
 * 场景线程发布的状态变化事件。
 *
 * <p>事件只携带不可变领域快照，不依赖 Netty、Protobuf 或 Session。这样场景模块可以
 * 在单元测试中独立验证，网络层也可以把同一个事件转换成不同客户端协议。</p>
 */
public sealed interface SceneEvent
        permits PlayerEnteredSceneEvent, PlayerMovedSceneEvent, PlayerLeftSceneEvent,
        MonsterDamagedSceneEvent, MonsterRemovedSceneEvent, RewardGrantedSceneEvent,
        SceneSnapshotRefreshedEvent {

    String sceneId();
}
