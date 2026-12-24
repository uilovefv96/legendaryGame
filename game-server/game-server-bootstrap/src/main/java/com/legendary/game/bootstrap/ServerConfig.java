package com.legendary.game.bootstrap;

import java.util.Map;
import java.util.Objects;
import java.util.Properties;

/**
 * 服务端运行时配置读取工具。
 *
 * <p>采用云原生标准三层优先级：{@code JVM -D 系统属性 > 操作系统环境变量 > 代码默认值}。
 * 本地调试可用 {@code -Dgame.ws.port=19001} 临时覆盖，容器或线上环境可直接注入
 * {@code GAME_WS_PORT=19001}，避免敏感密码和端口硬编码。</p>
 */
final class ServerConfig {
    private final Properties systemProperties;
    private final Map<String, String> environment;

    ServerConfig(Properties systemProperties, Map<String, String> environment) {
        this.systemProperties = Objects.requireNonNull(systemProperties, "systemProperties");
        this.environment = Objects.requireNonNull(environment, "environment");
    }

    static ServerConfig fromRuntime() {
        return new ServerConfig(System.getProperties(), System.getenv());
    }

    String getString(String propertyKey, String envKey, String defaultValue) {
        String raw = resolveRaw(propertyKey, envKey);
        return raw == null ? defaultValue : raw;
    }

    int getInt(String propertyKey, String envKey, int defaultValue) {
        String raw = resolveRaw(propertyKey, envKey);
        if (raw == null) {
            return defaultValue;
        }
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException(
                    "Invalid integer config for " + propertyKey + "/" + envKey + ": " + raw, exception);
        }
    }

    long getLong(String propertyKey, String envKey, long defaultValue) {
        String raw = resolveRaw(propertyKey, envKey);
        if (raw == null) {
            return defaultValue;
        }
        try {
            return Long.parseLong(raw);
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException(
                    "Invalid long config for " + propertyKey + "/" + envKey + ": " + raw, exception);
        }
    }

    boolean getBoolean(String propertyKey, String envKey, boolean defaultValue) {
        String raw = resolveRaw(propertyKey, envKey);
        if (raw == null) {
            return defaultValue;
        }
        return Boolean.parseBoolean(raw);
    }

    private String resolveRaw(String propertyKey, String envKey) {
        String propVal = systemProperties.getProperty(propertyKey);
        if (propVal != null && !propVal.isBlank()) {
            return propVal.trim();
        }
        String envVal = environment.get(envKey);
        if (envVal != null && !envVal.isBlank()) {
            return envVal.trim();
        }
        return null;
    }
}
