package com.legendary.game.player;

import java.util.Optional;
import java.util.concurrent.CompletionStage;

/**
 * 角色长期数据存储端口。
 *
 * <p>接口使用异步结果，是为了让登录线程或场景 Tick 不直接等待 JDBC。实现可以是
 * MySQL，也可以是测试用内存存储；调用方必须明确处理加载失败，而不是把“没有查到”
 * 和“数据库不可用”混成同一种结果。</p>
 */
public interface PlayerProfileStore extends AutoCloseable {
    CompletionStage<LoadResult> loadOrCreate(String accountName, String accountId, String playerId);

    CompletionStage<Void> save(PlayerProfile profile);

    @Override
    default void close() {
    }

    record LoadResult(Status status, PlayerProfile profile, Throwable failure) {
        public LoadResult {
            if (status == Status.FAILED && failure == null) {
                throw new IllegalArgumentException("failed load must contain failure");
            }
            if (status != Status.FAILED && profile == null) {
                throw new IllegalArgumentException("successful load must contain profile");
            }
        }

        public static LoadResult loaded(PlayerProfile profile) {
            return new LoadResult(Status.LOADED, profile, null);
        }

        public static LoadResult created(PlayerProfile profile) {
            return new LoadResult(Status.CREATED, profile, null);
        }

        public static LoadResult failed(Throwable failure) {
            return new LoadResult(Status.FAILED, null, failure);
        }

        public Optional<PlayerProfile> profileOptional() {
            return Optional.ofNullable(profile);
        }
    }

    enum Status {
        LOADED,
        CREATED,
        FAILED
    }
}
