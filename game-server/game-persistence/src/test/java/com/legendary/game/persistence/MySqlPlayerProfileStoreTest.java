package com.legendary.game.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.legendary.game.player.PlayerProfile;
import com.legendary.game.player.PlayerProfileStore;
import java.util.concurrent.CompletableFuture;
import java.util.UUID;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

class MySqlPlayerProfileStoreTest {

    @Test
    void shouldCreateSaveAndReloadProfileWhenMysqlIsEnabled() {
        Assumptions.assumeTrue(
                Boolean.getBoolean("game.mysql.integration"),
                "set -Dgame.mysql.integration=true to run the MySQL integration test");

        String accountName = "mysql-test-" + UUID.randomUUID();
        MySqlPlayerProfileStore store = MySqlPlayerProfileStore.connect(
                System.getProperty("game.mysql.url", "jdbc:mysql://127.0.0.1:3306/legendary_game"),
                System.getProperty("game.mysql.username", "legendary"),
                System.getProperty("game.mysql.password", "legendary"),
                2);
        try {
            PlayerProfileStore.LoadResult created = store.loadOrCreate(
                    accountName, "account-" + accountName, "player-" + accountName)
                    .toCompletableFuture().join();
            assertEquals(PlayerProfileStore.Status.CREATED, created.status());

            PlayerProfile updated = created.profile().addReward(100, 10);
            store.save(updated).toCompletableFuture().join();

            PlayerProfileStore.LoadResult loaded = store.loadOrCreate(
                    accountName, "different-account", "different-player")
                    .toCompletableFuture().join();
            assertEquals(PlayerProfileStore.Status.LOADED, loaded.status());
            assertEquals(updated, loaded.profile());
            assertTrue(loaded.profileOptional().isPresent());

            PlayerProfileStore.LoadResult identityConflict = store.loadOrCreate(
                    "mysql-conflict-" + UUID.randomUUID(),
                    updated.accountId(),
                    "another-player-" + UUID.randomUUID())
                    .toCompletableFuture().join();
            assertEquals(PlayerProfileStore.Status.FAILED, identityConflict.status());
            assertTrue(identityConflict.failure() != null);

            String concurrentAccount = "mysql-concurrent-" + UUID.randomUUID();
            CompletableFuture<PlayerProfileStore.LoadResult> firstConcurrent = store.loadOrCreate(
                    concurrentAccount, "account-" + concurrentAccount, "player-" + concurrentAccount)
                    .toCompletableFuture();
            CompletableFuture<PlayerProfileStore.LoadResult> secondConcurrent = store.loadOrCreate(
                    concurrentAccount, "account-" + concurrentAccount, "player-" + concurrentAccount)
                    .toCompletableFuture();
            CompletableFuture.allOf(firstConcurrent, secondConcurrent).join();
            assertTrue(
                    firstConcurrent.join().status() == PlayerProfileStore.Status.CREATED
                            ^ secondConcurrent.join().status() == PlayerProfileStore.Status.CREATED);
            assertTrue(
                    firstConcurrent.join().status() == PlayerProfileStore.Status.LOADED
                            || secondConcurrent.join().status() == PlayerProfileStore.Status.LOADED);
        } finally {
            store.close();
        }
    }
}
