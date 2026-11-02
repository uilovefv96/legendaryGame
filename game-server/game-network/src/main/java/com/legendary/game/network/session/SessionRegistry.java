package com.legendary.game.network.session;

import com.legendary.game.player.PlayerProfile;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.protocol.LoginRequest;
import io.netty.channel.Channel;
import io.netty.util.AttributeKey;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 保存当前进程内在线 Session 的注册表。
 *
 * <p>Netty 的多个 Worker EventLoop 线程可能同时处理不同连接的登录和断线事件，因此这里使用
 * {@link ConcurrentHashMap}，不能使用普通 {@link java.util.HashMap}。否则高并发登录时可能出现
 * 数据结构损坏、丢失在线会话或断线清理不完整。</p>
 *
 * <p>第一版采用进程内内存表，适合单服学习阶段。后续如果要做多进程网关或跨服，需要把在线状态、
 * 路由信息和顶号策略重新设计，不能简单把这个类直接扩展成分布式 Session。</p>
 */
public final class SessionRegistry {
    /**
     * Netty Channel 上的属性键，用来把“这条 TCP 连接”与登录后的 Session 绑定起来。
     *
     * <p>业务处理器收到后续消息时，可以直接从 Channel 读取当前 Session，避免每条消息都从
     * request body 中相信客户端传来的 playerId。客户端提交的身份字段都不可信，服务端必须以
     * 连接上绑定的 Session 为准。</p>
     */
    private static final AttributeKey<ClientSession> SESSION_KEY = AttributeKey.valueOf("legendary.session");

    private final AtomicLong idSequence = new AtomicLong(1000);
    private final AtomicLong connectionGenerationSequence = new AtomicLong();
    private final ConcurrentMap<String, ClientSession> sessionById = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, ClientSession> sessionByAccountName = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, ClientSession> playerById = new ConcurrentHashMap<>();
    /** 进程内稳定身份表；断线重连不能因为换了 TCP Channel 就创建新玩家。 */
    private final ConcurrentMap<String, PlayerIdentity> identityByAccountName = new ConcurrentHashMap<>();
    /** 防止同一条连接在角色档案还未加载完成时重复提交登录请求。 */
    private final ConcurrentMap<Channel, String> pendingLoginByChannel = new ConcurrentHashMap<>();

    /**
     * 为当前 Channel 创建并绑定登录 Session。
     *
     * <p>当前阶段只校验账号名非空。真实项目中这里不会直接信任客户端，而是要校验 token、账号状态、
     * 封禁状态和版本兼容性。我们先保留最小规则，是为了把网络链路跑通，同时明确后续可以替换的入口。</p>
     */
    public Optional<ClientSession> login(Channel channel, LoginRequest request) {
        String accountName = normalizeAccountName(request.getAccountName());
        if (accountName.isEmpty()) {
            return Optional.empty();
        }

        ClientSession existing = channel.attr(SESSION_KEY).get();
        if (existing != null) {
            return existing.accountName().equals(accountName) ? Optional.of(existing) : Optional.empty();
        }

        PlayerIdentity identity = identityByAccountName.computeIfAbsent(
                accountName,
                ignored -> {
                    long sequence = idSequence.incrementAndGet();
                    return new PlayerIdentity("account-" + sequence, "player-" + sequence);
                });
        return Optional.of(registerSession(channel, accountName, identity.accountId(), identity.playerId()));
    }

    /**
     * 异步加载角色档案后再注册 Session。
     *
     * <p>数据库查询由 {@link PlayerProfileStore} 自己的持久化线程执行；查询完成后，
     * 通过 Channel 的 EventLoop 回到网络线程完成 Session、顶号和 Channel 属性修改。
     * 这样数据库慢时不会阻塞 Netty EventLoop，也不会让持久化线程直接修改网络连接状态。</p>
     */
    public CompletionStage<LoginResult> loginAsync(
            Channel channel,
            LoginRequest request,
            PlayerProfileStore profileStore) {
        if (profileStore == null) {
            throw new IllegalArgumentException("profileStore must not be null");
        }
        String accountName = normalizeAccountName(request.getAccountName());
        if (accountName.isEmpty()) {
            return CompletableFuture.completedFuture(LoginResult.invalidRequest());
        }

        ClientSession existing = channel.attr(SESSION_KEY).get();
        if (existing != null) {
            return CompletableFuture.completedFuture(existing.accountName().equals(accountName)
                    ? LoginResult.success(existing)
                    : LoginResult.invalidRequest());
        }
        String pendingAccount = pendingLoginByChannel.putIfAbsent(channel, accountName);
        if (pendingAccount != null) {
            return CompletableFuture.completedFuture(
                    pendingAccount.equals(accountName)
                            ? LoginResult.inProgress()
                            : LoginResult.invalidRequest());
        }

        PlayerIdentity candidate = identityByAccountName.computeIfAbsent(
                accountName,
                ignored -> {
                    // MySQL 开启后，服务重启会重新创建 SessionRegistry；如果继续使用从 1001
                    // 开始的进程内序号，新进程可能把一个新账号误撞到旧账号的唯一 account_id。
                    // UUID 只负责生成“首次创建候选身份”，已有账号仍以数据库返回的稳定身份为准。
                    String identity = UUID.randomUUID().toString();
                    return new PlayerIdentity("account-" + identity, "player-" + identity);
                });

        CompletionStage<PlayerProfileStore.LoadResult> loadStage;
        try {
            loadStage = profileStore.loadOrCreate(
                    accountName, candidate.accountId(), candidate.playerId());
        } catch (RuntimeException exception) {
            pendingLoginByChannel.remove(channel, accountName);
            return CompletableFuture.completedFuture(LoginResult.failed(exception));
        }
        if (loadStage == null) {
            pendingLoginByChannel.remove(channel, accountName);
            return CompletableFuture.completedFuture(LoginResult.failed(
                    new IllegalStateException("player profile store returned null stage")));
        }

        CompletableFuture<LoginResult> result = new CompletableFuture<>();
        loadStage.whenComplete((loadResult, failure) -> {
            try {
                channel.eventLoop().execute(() -> finishAsyncLogin(
                        channel, accountName, candidate, loadResult, failure, result));
            } catch (RejectedExecutionException rejectedExecution) {
                // Channel 已经关闭且 EventLoop 拒绝新任务时，仍然要释放 pending 标记，
                // 否则同一个 Channel 对象在测试或资源回收期间会永久处于“登录中”。
                pendingLoginByChannel.remove(channel, accountName);
                result.complete(LoginResult.channelClosed());
            }
        });
        return result;
    }

    private void finishAsyncLogin(
            Channel channel,
            String accountName,
            PlayerIdentity candidate,
            PlayerProfileStore.LoadResult loadResult,
            Throwable failure,
            CompletableFuture<LoginResult> result) {
        pendingLoginByChannel.remove(channel, accountName);
        if (!channel.isActive()) {
            removeCandidateIdentity(accountName, candidate);
            result.complete(LoginResult.channelClosed());
            return;
        }
        if (failure != null) {
            removeCandidateIdentity(accountName, candidate);
            result.complete(LoginResult.failed(failure));
            return;
        }
        if (loadResult == null
                || loadResult.status() == null
                || loadResult.status() == PlayerProfileStore.Status.FAILED
                || loadResult.profile() == null) {
            Throwable loadFailure = loadResult == null
                    ? new IllegalStateException("player profile load returned null")
                    : loadResult.failure() != null
                            ? loadResult.failure()
                            : new IllegalStateException("player profile load result is incomplete");
            removeCandidateIdentity(accountName, candidate);
            result.complete(LoginResult.failed(loadFailure));
            return;
        }

        try {
            PlayerProfile profile = loadResult.profile();
            identityByAccountName.put(
                    accountName, new PlayerIdentity(profile.accountId(), profile.playerId()));
            result.complete(LoginResult.success(registerSession(
                    channel, accountName, profile.accountId(), profile.playerId())));
        } catch (RuntimeException exception) {
            removeCandidateIdentity(accountName, candidate);
            result.complete(LoginResult.failed(exception));
        }
    }

    /**
     * 删除失败的首次创建候选，允许下一次登录重新生成身份。
     *
     * <p>必须带上本次候选值做条件删除，不能无条件按账号名删除；否则并发登录已经加载出
     * 数据库稳定身份后，较晚到达的失败回调可能把正确身份删掉。</p>
     */
    private void removeCandidateIdentity(String accountName, PlayerIdentity candidate) {
        identityByAccountName.remove(accountName, candidate);
    }

    private ClientSession registerSession(
            Channel channel,
            String accountName,
            String accountId,
            String playerId) {
        ClientSession session = new ClientSession(
                UUID.randomUUID().toString(),
                accountName,
                accountId,
                playerId,
                channel,
                System.currentTimeMillis(),
                connectionGenerationSequence.incrementAndGet());

        ClientSession replaced = sessionByAccountName.put(accountName, session);
        if (replaced != null) {
            // 先移除旧索引，但保留旧 Channel 上的 Session 属性，等待 channelInactive 提交
            // 离场命令；如果这里先清空属性，旧玩家实体会因失去 playerId 而残留在场景中。
            removeIndexes(replaced);
            replaced.channel().close();
        }

        channel.attr(SESSION_KEY).set(session);
        sessionById.put(session.sessionId(), session);
        playerById.put(session.playerId(), session);
        return session;
    }

    /**
     * 返回当前 Channel 已绑定的登录 Session；未登录连接返回空。
     */
    public Optional<ClientSession> currentSession(Channel channel) {
        return Optional.ofNullable(channel.attr(SESSION_KEY).get());
    }

    /**
     * 根据玩家 ID 查询在线 Session；后续场景广播和单人推送会用到这个索引。
     */
    public Optional<ClientSession> findByPlayerId(String playerId) {
        return Optional.ofNullable(playerById.get(playerId));
    }

    /**
     * 根据 Session ID 查询在线 Session；后续断线重连和调试接口会用到这个索引。
     */
    public Optional<ClientSession> findBySessionId(String sessionId) {
        return Optional.ofNullable(sessionById.get(sessionId));
    }

    /**
     * 根据登录账号查询在线 Session，用于重复登录和调试验证。
     */
    public Optional<ClientSession> findByAccountName(String accountName) {
        return Optional.ofNullable(sessionByAccountName.get(normalizeAccountName(accountName)));
    }

    /**
     * 刷新当前连接最近一次心跳时间；未登录连接返回空，由调用方执行拦截策略。
     */
    public Optional<ClientSession> markHeartbeat(Channel channel, long serverTimeMillis) {
        Optional<ClientSession> session = currentSession(channel);
        session.ifPresent(value -> value.markHeartbeat(serverTimeMillis));
        return session;
    }

    /**
     * 连接断开时清理在线索引。
     *
     * <p>如果不清理，服务端会误以为玩家仍在线，后续可能出现重复登录被拒、广播发往失效 Channel、
     * 内存持续增长等问题。</p>
     */
    public void remove(Channel channel) {
        pendingLoginByChannel.remove(channel);
        ClientSession session = channel.attr(SESSION_KEY).getAndSet(null);
        if (session == null) {
            return;
        }
        removeIndexes(session);
    }

    /**
     * 测试和监控可用的在线人数视图。
     */
    public int onlineCount() {
        return sessionById.size();
    }

    private String normalizeAccountName(String accountName) {
        return accountName == null ? "" : accountName.trim().toLowerCase();
    }

    private void removeIndexes(ClientSession session) {
        sessionById.remove(session.sessionId(), session);
        sessionByAccountName.remove(session.accountName(), session);
        playerById.remove(session.playerId(), session);
    }

    private record PlayerIdentity(String accountId, String playerId) {
    }

    /** 异步登录的结果，网络层据此决定返回错误、注册 Session 或静默结束。 */
    public record LoginResult(Status status, ClientSession session, Throwable failure) {
        public static LoginResult success(ClientSession session) {
            return new LoginResult(Status.SUCCESS, session, null);
        }

        public static LoginResult invalidRequest() {
            return new LoginResult(Status.INVALID_REQUEST, null, null);
        }

        public static LoginResult inProgress() {
            return new LoginResult(Status.IN_PROGRESS, null, null);
        }

        public static LoginResult failed(Throwable failure) {
            return new LoginResult(Status.LOAD_FAILED, null, failure);
        }

        public static LoginResult channelClosed() {
            return new LoginResult(Status.CHANNEL_CLOSED, null, null);
        }

        public enum Status {
            SUCCESS,
            INVALID_REQUEST,
            IN_PROGRESS,
            LOAD_FAILED,
            CHANNEL_CLOSED
        }
    }
}
