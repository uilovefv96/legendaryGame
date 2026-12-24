package com.legendary.game.network;

import com.legendary.game.network.protocol.GameMessage;
import com.legendary.game.network.protocol.MessageType;
import com.legendary.game.network.session.ClientSession;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.player.PlayerReward;
import com.legendary.game.player.PlayerRewardStore;
import com.legendary.game.world.PlayerEnteredSceneEvent;
import com.legendary.game.world.PlayerLeftSceneEvent;
import com.legendary.game.world.PlayerMovedSceneEvent;
import com.legendary.game.world.SceneEvent;
import com.legendary.game.world.ScenePlayerSnapshot;
import com.legendary.game.world.MonsterDamagedSceneEvent;
import com.legendary.game.world.MonsterRemovedSceneEvent;
import com.legendary.game.world.RewardGrantedSceneEvent;
import com.legendary.game.world.SceneSnapshotRefreshedEvent;
import com.legendary.protocol.EntityRemovedEvent;
import com.legendary.protocol.MonsterDamagedEvent;
import com.legendary.protocol.MonsterRemovedEvent;
import com.legendary.protocol.MonsterSnapshot;
import com.legendary.protocol.PlayerPositionSnapshot;
import com.legendary.protocol.RewardEvent;
import com.legendary.protocol.SceneSnapshot;
import java.util.Objects;
import java.util.concurrent.CompletionStage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 将场景领域事件转换成网络广播。
 *
 * <p>该类运行在 scene-tick 线程的回调中，只做内存索引和 Netty 出站提交。它不改变场景
 * 状态，也不执行阻塞 IO；真正的字节编码会回到每个 Channel 所属的 Netty EventLoop。</p>
 */
public final class SceneEventBroadcaster {
    private static final Logger log = LoggerFactory.getLogger(SceneEventBroadcaster.class);
    private final SessionRegistry sessionRegistry;
    private final PlayerRewardStore rewardStore;

    public SceneEventBroadcaster(SessionRegistry sessionRegistry) {
        this(sessionRegistry, null);
    }

    /**
     * 创建带奖励持久化端口的事件广播器。
     *
     * <p>奖励事件仍然由 Scene Tick 线程发布，但数据库提交通过 {@link PlayerRewardStore}
     * 自己的异步线程执行。只有数据库事务成功或确认是同一 rewardId 的重复提交后，才向客户端
     * 发送奖励消息；这样客户端收到的奖励就有长期数据作为依据。</p>
     */
    public SceneEventBroadcaster(
            SessionRegistry sessionRegistry,
            PlayerRewardStore rewardStore) {
        this.sessionRegistry = Objects.requireNonNull(sessionRegistry, "sessionRegistry");
        this.rewardStore = rewardStore;
    }

    public void onSceneEvent(SceneEvent event) {
        switch (event) {
            case PlayerEnteredSceneEvent entered -> broadcastEntered(entered);
            case PlayerMovedSceneEvent moved -> broadcastMoved(moved);
            case PlayerLeftSceneEvent left -> broadcastLeft(left);
            case MonsterDamagedSceneEvent damaged -> broadcastMonsterDamaged(damaged);
            case MonsterRemovedSceneEvent removed -> broadcastMonsterRemoved(removed);
            case RewardGrantedSceneEvent reward -> broadcastReward(reward);
            case SceneSnapshotRefreshedEvent refreshed -> broadcastSceneSnapshot(refreshed);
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
        if (rewardStore == null) {
            // 未启用 MySQL 时仍保留内存垂直切片的可运行性，但此时奖励不会跨进程重启恢复。
            sendReward(event);
            return;
        }

        PlayerReward reward = new PlayerReward(
                event.rewardId(),
                event.sceneId(),
                event.playerId(),
                event.experience(),
                event.gold());
        CompletionStage<PlayerRewardStore.ApplyResult> applyStage;
        try {
            applyStage = rewardStore.apply(reward);
        } catch (RuntimeException exception) {
            log.error("Reward persistence submission failed: {}", event.rewardId(), exception);
            return;
        }
        if (applyStage == null) {
            log.error("Reward persistence returned null stage: {}", event.rewardId());
            return;
        }
        applyStage.whenComplete((result, failure) -> {
            if (failure != null) {
                log.error("Reward persistence failed: {}", event.rewardId(), failure);
                return;
            }
            if (result == null) {
                log.error("Reward persistence returned null result: {}", event.rewardId());
                return;
            }
            if (result.status() == PlayerRewardStore.Status.APPLIED
                    || result.status() == PlayerRewardStore.Status.DUPLICATE) {
                // DUPLICATE 也要广播：可能是上一次数据库提交成功、但客户端还没收到消息。
                sendReward(event);
                return;
            }
            log.error("Reward persistence rejected reward: {}", event.rewardId(), result.failure());
        });
    }

    private void sendReward(RewardGrantedSceneEvent event) {
        RewardEvent reward = RewardEvent.newBuilder()
                .setSceneId(event.sceneId())
                .setPlayerId(event.playerId())
                .setExperience(event.experience())
                .setGold(event.gold())
                .setRewardId(event.rewardId())
                .build();
        sendToPlayer(event.playerId(), new GameMessage(MessageType.REWARD_EVENT, 0, reward));
    }

    private void broadcastSceneSnapshot(SceneSnapshotRefreshedEvent event) {
        SceneSnapshot.Builder builder = SceneSnapshot.newBuilder().setSceneId(event.sceneId());
        for (ScenePlayerSnapshot player : event.players()) {
            builder.addPlayers(toPositionSnapshot(player));
        }
        for (com.legendary.game.world.MonsterSnapshot monster : event.monsters()) {
            builder.addMonsters(MonsterSnapshot.newBuilder()
                    .setMonsterId(monster.monsterId())
                    .setX(monster.x())
                    .setY(monster.y())
                    .setHealth(monster.health())
                    .build());
        }
        SceneSnapshot snapshot = builder.build();
        for (ScenePlayerSnapshot recipient : event.players()) {
            sendToPlayer(recipient.playerId(), new GameMessage(MessageType.SCENE_SNAPSHOT, 0, snapshot));
        }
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
