package com.legendary.game.bootstrap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.Test;

class ServerConfigTest {

    @Test
    void systemPropertyTakesPrecedenceOverEnvAndDefault() {
        Properties props = new Properties();
        props.setProperty("game.ws.port", "19001");
        ServerConfig config = new ServerConfig(props, Map.of("GAME_WS_PORT", "29001"));

        assertEquals(19001, config.getInt("game.ws.port", "GAME_WS_PORT", 9001));
    }

    @Test
    void environmentVariableOverridesDefaultWhenPropertyMissingOrBlank() {
        Properties props = new Properties();
        props.setProperty("game.server.port", "   ");
        ServerConfig config = new ServerConfig(
                props,
                Map.of(
                        "GAME_SERVER_PORT", "19000",
                        "GAME_REDIS_ENABLED", "true",
                        "GAME_REDIS_TTL_SECONDS", "60",
                        "GAME_MYSQL_URL", "jdbc:mysql://db:3306/legendary_game"));

        assertEquals(19000, config.getInt("game.server.port", "GAME_SERVER_PORT", 9000));
        assertTrue(config.getBoolean("game.redis.enabled", "GAME_REDIS_ENABLED", false));
        assertEquals(60L, config.getLong("game.redis.ttl.seconds", "GAME_REDIS_TTL_SECONDS", 45L));
        assertEquals(
                "jdbc:mysql://db:3306/legendary_game",
                config.getString("game.mysql.url", "GAME_MYSQL_URL", "jdbc:mysql://127.0.0.1:3306/legendary_game"));
    }

    @Test
    void fallsBackToDefaultAndRejectsInvalidNumber() {
        ServerConfig config = new ServerConfig(new Properties(), Map.of("GAME_METRICS_PORT", "not-a-port"));

        assertEquals(9000, config.getInt("game.server.port", "GAME_SERVER_PORT", 9000));
        assertFalse(config.getBoolean("game.mysql.enabled", "GAME_MYSQL_ENABLED", false));
        assertThrows(
                IllegalArgumentException.class,
                () -> config.getInt("game.metrics.port", "GAME_METRICS_PORT", 9091));
    }
}
