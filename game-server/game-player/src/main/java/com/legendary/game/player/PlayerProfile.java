package com.legendary.game.player;

import java.util.Objects;

/**
 * 角色长期数据的最小模型。
 *
 * <p>第一版只保存稳定身份、经验和金币。坐标仍属于 Scene 的运行时状态，不能因为
 * 连接登录就把数据库坐标直接写回场景；背包、装备和任务会在这个模型稳定后再拆分。</p>
 */
public record PlayerProfile(
        String accountName,
        String accountId,
        String playerId,
        int experience,
        int gold) {

    public PlayerProfile {
        accountName = requireText(accountName, "accountName");
        accountId = requireText(accountId, "accountId");
        playerId = requireText(playerId, "playerId");
        if (experience < 0 || gold < 0) {
            throw new IllegalArgumentException("experience and gold must not be negative");
        }
    }

    public PlayerProfile addReward(int experienceDelta, int goldDelta) {
        if (experienceDelta < 0 || goldDelta < 0) {
            throw new IllegalArgumentException("reward delta must not be negative");
        }
        return new PlayerProfile(
                accountName,
                accountId,
                playerId,
                Math.addExact(experience, experienceDelta),
                Math.addExact(gold, goldDelta));
    }

    private static String requireText(String value, String fieldName) {
        Objects.requireNonNull(value, fieldName);
        if (value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
