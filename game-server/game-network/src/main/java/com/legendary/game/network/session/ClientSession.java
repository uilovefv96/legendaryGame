package com.legendary.game.network.session;

import io.netty.channel.Channel;

import java.util.concurrent.atomic.AtomicLong;

/**
 * 表示一个已经通过登录校验的客户端连接。
 *
 * <p>这里的 Session 不是 HTTP Session，而是游戏长连接会话：一条 TCP 连接在登录成功后，
 * 会绑定一个 {@code sessionId}、{@code accountId} 和 {@code playerId}。后续进入场景、移动、
 * 攻击等请求都应该先从 Channel 上取到当前 Session，确认“这个连接是谁”，再把操作意图
 * 投递给场景线程。</p>
 *
 * <p>未启用 MySQL 时，账号和玩家 ID 由进程内注册表临时生成；启用 MySQL 后，稳定身份来自
 * 已加载的 {@code PlayerProfile}。无论身份来源是什么，未登录连接都不能直接操作场景，断线时
 * 都必须根据 Session 清理在线状态。</p>
 */
public final class ClientSession {
    private final String sessionId;
    private final String accountName;
    private final String accountId;
    private final String playerId;
    /** 同一玩家的连接代次，用于区分旧连接断开和新连接建立的先后关系。 */
    private final long connectionGeneration;
    private final Channel channel;
    private final AtomicLong lastHeartbeatMillis;

    public ClientSession(
            String sessionId,
            String accountName,
            String accountId,
            String playerId,
            Channel channel,
            long loginTimeMillis,
            long connectionGeneration) {
        this.sessionId = sessionId;
        this.accountName = accountName;
        this.accountId = accountId;
        this.playerId = playerId;
        this.channel = channel;
        this.connectionGeneration = connectionGeneration;
        this.lastHeartbeatMillis = new AtomicLong(loginTimeMillis);
    }

    public String sessionId() {
        return sessionId;
    }

    public String accountName() {
        return accountName;
    }

    public String accountId() {
        return accountId;
    }

    public String playerId() {
        return playerId;
    }

    public Channel channel() {
        return channel;
    }

    public long connectionGeneration() {
        return connectionGeneration;
    }

    public long lastHeartbeatMillis() {
        return lastHeartbeatMillis.get();
    }

    /**
     * 记录最近一次服务端确认的心跳时间。
     *
     * <p>心跳不是为了让客户端“自证在线”，而是让服务端有一个可观测的连接活跃时间。
     * 后续做监控、踢掉长时间无响应连接或断线重连时，都会依赖服务端自己记录的时间。</p>
     */
    public void markHeartbeat(long serverTimeMillis) {
        lastHeartbeatMillis.set(serverTimeMillis);
    }
}
