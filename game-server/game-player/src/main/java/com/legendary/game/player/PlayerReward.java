package com.legendary.game.player;

import java.util.Objects;

/**
 * 一条已经由场景线程结算完成的奖励事实。
 *
 * <p>这个模型不包含“是否已经写入数据库”的状态。场景只负责生成不可变事实，持久化层
 * 再根据 {@link #rewardId()} 判断是否已经处理过。这样即使网络重试或补偿任务重复提交，
 * 也不会把同一份经验和金币重复加到角色档案中。</p>
 */
public record PlayerReward(
        String rewardId,
        String sceneId,
        String playerId,
        int experience,
        int gold) {

    public PlayerReward {
        requireText(rewardId, "rewardId");
        requireText(sceneId, "sceneId");
        requireText(playerId, "playerId");
        if (experience < 0 || gold < 0) {
            throw new IllegalArgumentException("reward values must not be negative");
        }
    }

    private static void requireText(String value, String fieldName) {
        Objects.requireNonNull(value, fieldName);
        if (value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
    }
}
