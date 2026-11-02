package com.legendary.game.player;

import java.util.concurrent.CompletionStage;

/**
 * 奖励事实持久化端口。
 *
 * <p>调用方只提交已经由服务端权威逻辑结算出的 {@link PlayerReward}，不能通过这个端口
 * 直接修改任意角色余额。实现必须以 {@code rewardId} 做唯一幂等键，并保证“记录奖励事实”和
 * “增加角色经验、金币”处于同一个事务中。</p>
 */
public interface PlayerRewardStore extends AutoCloseable {
    CompletionStage<ApplyResult> apply(PlayerReward reward);

    @Override
    default void close() {
    }

    /** 一次奖励事实提交的结果。 */
    record ApplyResult(Status status, Throwable failure) {
        public ApplyResult {
            if (status == Status.FAILED && failure == null) {
                throw new IllegalArgumentException("failed reward application must contain failure");
            }
            if (status != Status.FAILED && failure != null) {
                throw new IllegalArgumentException("successful reward application must not contain failure");
            }
        }

        public static ApplyResult applied() {
            return new ApplyResult(Status.APPLIED, null);
        }

        public static ApplyResult duplicate() {
            return new ApplyResult(Status.DUPLICATE, null);
        }

        public static ApplyResult failed(Throwable failure) {
            return new ApplyResult(Status.FAILED, failure);
        }
    }

    enum Status {
        APPLIED,
        DUPLICATE,
        FAILED
    }
}
