package com.legendary.game.network.protocol;

import com.legendary.game.world.DungeonSnapshot;
import com.legendary.protocol.DungeonPhase;
import com.legendary.protocol.DungeonState;
import com.legendary.protocol.DungeonWarning;
import com.legendary.protocol.ErrorCode;
import com.legendary.protocol.MonsterSnapshot;

/** 请求响应和 Tick 推送复用同一种全量快照，避免客户端维护两套合并规则。 */
public final class DungeonMessages {
    private DungeonMessages() { }

    public static GameMessage state(long requestId, ErrorCode code, DungeonSnapshot snapshot) {
        DungeonState.Builder body = DungeonState.newBuilder().setErrorCode(code);
        if (snapshot != null) {
            body.setRunId(snapshot.runId()).setX(snapshot.x()).setY(snapshot.y()).setHealth(snapshot.health())
                    .setElapsedTicks(snapshot.elapsedTicks()).setBossVulnerable(snapshot.bossVulnerable())
                    .setPhase(switch (snapshot.phase()) {
                        case COURTYARD -> DungeonPhase.DUNGEON_PHASE_COURTYARD;
                        case BRIDGE -> DungeonPhase.DUNGEON_PHASE_BRIDGE;
                        case BOSS -> DungeonPhase.DUNGEON_PHASE_BOSS;
                        case CLEARED -> DungeonPhase.DUNGEON_PHASE_CLEARED;
                        case FAILED -> DungeonPhase.DUNGEON_PHASE_FAILED;
                    });
            for (var monster : snapshot.monsters()) {
                body.addMonsters(MonsterSnapshot.newBuilder().setMonsterId(monster.monsterId())
                        .setX(monster.x()).setY(monster.y()).setHealth(monster.health()));
            }
            if (snapshot.warning() != null) {
                var warning = snapshot.warning();
                body.setWarning(DungeonWarning.newBuilder().setX(warning.x()).setY(warning.y())
                        .setRadius(warning.radius()));
            }
        }
        return new GameMessage(MessageType.DUNGEON_STATE, requestId, body.build());
    }
}
