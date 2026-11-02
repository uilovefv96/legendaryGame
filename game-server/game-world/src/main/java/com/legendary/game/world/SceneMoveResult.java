package com.legendary.game.world;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * 移动命令的领域结果。
 *
 * <p>拒绝结果也携带当前场景快照，方便网络层在需要时返回服务端已知位置。场景模块不
 * 直接返回协议错误码，避免移动规则被某一种网络协议绑死。</p>
 */
public record SceneMoveResult(
        boolean accepted,
        MoveRejectionReason rejectionReason,
        String sceneId,
        String playerId,
        int inputSequence,
        Optional<ScenePlayerSnapshot> player,
        List<ScenePlayerSnapshot> players) {

    public SceneMoveResult {
        Objects.requireNonNull(rejectionReason, "rejectionReason");
        Objects.requireNonNull(sceneId, "sceneId");
        Objects.requireNonNull(playerId, "playerId");
        Objects.requireNonNull(player, "player");
        players = List.copyOf(players);
        if (accepted && rejectionReason != MoveRejectionReason.NONE) {
            throw new IllegalArgumentException("accepted move must have NONE rejection reason");
        }
        if (!accepted && rejectionReason == MoveRejectionReason.NONE) {
            throw new IllegalArgumentException("rejected move must have a rejection reason");
        }
    }
}
