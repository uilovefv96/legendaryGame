package com.legendary.game.network;

import com.legendary.game.network.protocol.GameMessage;
import com.legendary.game.network.protocol.MessageType;
import com.legendary.game.network.session.ClientSession;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.world.PlayerEnteredSceneEvent;
import com.legendary.game.world.PlayerLeftSceneEvent;
import com.legendary.game.world.PlayerMovedSceneEvent;
import com.legendary.game.world.SceneEvent;
import com.legendary.game.world.ScenePlayerSnapshot;
import com.legendary.game.world.MonsterDamagedSceneEvent;
import com.legendary.game.world.MonsterRemovedSceneEvent;
import com.legendary.game.world.RewardGrantedSceneEvent;
import com.legendary.protocol.EntityRemovedEvent;
import com.legendary.protocol.MonsterDamagedEvent;
import com.legendary.protocol.MonsterRemovedEvent;
import com.legendary.protocol.PlayerPositionSnapshot;
import com.legendary.protocol.RewardEvent;
import java.util.Objects;

/**
 * 将场景领域事件转换成网络广播。
 *
 * <p>该类运行在 scene-tick 线程的回调中，只做内存索引和 Netty 出站提交。它不改变场景
 * 状态，也不执行阻塞 IO；真正的字节编码会回到每个 Channel 所属的 Netty EventLoop。</p>
 */
public final class SceneEventBroadcaster {
    private final SessionRegistry sessionRegistry;

    public SceneEventBroadcaster(SessionRegistry sessionRegistry) {
        this.sessionRegistry = Objects.requireNonNull(sessionRegistry, "sessionRegistry");
    }

    public void onSceneEvent(SceneEvent event) {
        switch (event) {
            case PlayerEnteredSceneEvent entered -> broadcastEntered(entered);
            case PlayerMovedSceneEvent moved -> broadcastMoved(moved);
            case PlayerLeftSceneEvent left -> broadcastLeft(left);
            case MonsterDamagedSceneEvent damaged -> broadcastMonsterDamaged(damaged);
            case MonsterRemovedSceneEvent removed -> broadcastMonsterRemoved(removed);
            case RewardGrantedSceneEvent reward -> broadcastReward(reward);
        }
    }

    private void broadcastEntered(PlayerEnteredSceneEvent event) {
        PlayerPositionSnapshot snapshot = toPositionSnapshot(event.player());
        for (ScenePlayerSnapshot recipient : event.players()) {
            if (!recipient.playerId().equals(event.player().playerId())) {
                sendToPlayer(recipient.playerId(), new GameMessage(MessageType.PLAYER_POSITION_SNAPSHOT, 0, snapshot));
            }
        }
    }

    private void broadcastMoved(PlayerMovedSceneEvent event) {
        PlayerPositionSnapshot snapshot = toPositionSnapshot(event.player());
        for (ScenePlayerSnapshot recipient : event.players()) {
            sendToPlayer(recipient.playerId(), new GameMessage(MessageType.PLAYER_POSITION_SNAPSHOT, 0, snapshot));
        }
    }

    private void broadcastLeft(PlayerLeftSceneEvent event) {
        EntityRemovedEvent removed = EntityRemovedEvent.newBuilder()
                .setSceneId(event.sceneId())
                .setPlayerId(event.playerId())
                .build();
        for (ScenePlayerSnapshot recipient : event.players()) {
            sendToPlayer(recipient.playerId(), new GameMessage(MessageType.ENTITY_REMOVED_EVENT, 0, removed));
        }
    }

    private void broadcastMonsterDamaged(MonsterDamagedSceneEvent event) {
        MonsterDamagedEvent damaged = MonsterDamagedEvent.newBuilder()
                .setSceneId(event.sceneId())
                .setAttackerId(event.attackerId())
                .setMonsterId(event.monster().monsterId())
                .setDamage(event.damage())
                .setHealth(event.monster().health())
                .build();
        for (ScenePlayerSnapshot recipient : event.players()) {
            sendToPlayer(recipient.playerId(), new GameMessage(MessageType.MONSTER_DAMAGED_EVENT, 0, damaged));
        }
    }

    private void broadcastMonsterRemoved(MonsterRemovedSceneEvent event) {
        MonsterRemovedEvent removed = MonsterRemovedEvent.newBuilder()
                .setSceneId(event.sceneId())
                .setMonsterId(event.monsterId())
                .build();
        for (ScenePlayerSnapshot recipient : event.players()) {
            sendToPlayer(recipient.playerId(), new GameMessage(MessageType.MONSTER_REMOVED_EVENT, 0, removed));
        }
    }

    private void broadcastReward(RewardGrantedSceneEvent event) {
        RewardEvent reward = RewardEvent.newBuilder()
                .setSceneId(event.sceneId())
                .setPlayerId(event.playerId())
                .setExperience(event.experience())
                .setGold(event.gold())
                .setRewardId(event.rewardId())
                .build();
        sendToPlayer(event.playerId(), new GameMessage(MessageType.REWARD_EVENT, 0, reward));
    }

    private void sendToPlayer(String playerId, GameMessage message) {
        ClientSession session = sessionRegistry.findByPlayerId(playerId).orElse(null);
        if (session != null && session.channel().isActive()) {
            session.channel().writeAndFlush(message);
        }
    }

    private PlayerPositionSnapshot toPositionSnapshot(ScenePlayerSnapshot player) {
        return PlayerPositionSnapshot.newBuilder()
                .setPlayerId(player.playerId())
                .setX(player.x())
                .setY(player.y())
                .setLastInputSequence(player.lastInputSequence())
                .build();
    }
}
