package com.legendary.game.network.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.legendary.game.network.session.ClientSession;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.network.SceneEventBroadcaster;
import com.legendary.game.player.PlayerProfile;
import com.legendary.game.player.PlayerProfileStore;
import com.legendary.game.world.Scene;
import com.legendary.protocol.ErrorCode;
import com.legendary.protocol.EnterSceneRequest;
import com.legendary.protocol.EnterSceneResponse;
import com.legendary.protocol.HeartbeatRequest;
import com.legendary.protocol.HeartbeatResponse;
import com.legendary.protocol.LoginRequest;
import com.legendary.protocol.LoginResponse;
import com.legendary.protocol.Direction;
import com.legendary.protocol.AttackRequest;
import com.legendary.protocol.AttackResponse;
import com.legendary.protocol.MonsterDamagedEvent;
import com.legendary.protocol.MoveRequest;
import com.legendary.protocol.MoveResponse;
import com.legendary.protocol.SceneSnapshot;
import io.netty.buffer.ByteBuf;
import io.netty.channel.embedded.EmbeddedChannel;
import io.netty.handler.timeout.IdleStateEvent;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

class GameMessageDispatcherTest {
    @Test
    void asyncLoginWaitsForProfileBeforeRegisteringSession() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        CompletableFuture<PlayerProfileStore.LoadResult> profileFuture = new CompletableFuture<>();
        PlayerProfileStore profileStore = pendingProfileStore(profileFuture);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, null, 10_000,
                        com.legendary.game.network.session.SessionPresenceRecorder.noop(), profileStore));
        try {
            channel.writeInbound(new GameMessage(
                    MessageType.LOGIN_REQUEST, 501, loginRequest("async-player")));

            assertEquals(0, sessionRegistry.onlineCount());
            assertNull(channel.readOutbound());

            profileFuture.complete(PlayerProfileStore.LoadResult.loaded(
                    new PlayerProfile("async-player", "account-db-1", "player-db-1", 120, 9)));
            GameMessage responseMessage = decodeOutboundEventually(channel);
            LoginResponse response = assertInstanceOf(LoginResponse.class, responseMessage.body());
            assertEquals(ErrorCode.OK, response.getErrorCode());
            assertEquals("account-db-1", response.getAccountId());
            assertEquals("player-db-1", response.getPlayerId());
            assertEquals(1, sessionRegistry.onlineCount());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void asyncLoginFailureDoesNotRegisterSession() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        CompletableFuture<PlayerProfileStore.LoadResult> profileFuture = new CompletableFuture<>();
        PlayerProfileStore profileStore = pendingProfileStore(profileFuture);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, null, 10_000,
                        com.legendary.game.network.session.SessionPresenceRecorder.noop(), profileStore));
        try {
            channel.writeInbound(new GameMessage(
                    MessageType.LOGIN_REQUEST, 502, loginRequest("failed-player")));
            profileFuture.complete(PlayerProfileStore.LoadResult.failed(
                    new IllegalStateException("database unavailable")));

            LoginResponse response = assertInstanceOf(
                    LoginResponse.class, decodeOutboundEventually(channel).body());
            assertEquals(ErrorCode.PLAYER_PROFILE_UNAVAILABLE, response.getErrorCode());
            assertEquals(0, sessionRegistry.onlineCount());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void asyncLoginAcceptsStoreIdentityAfterProcessRestartCandidateChanges() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        CompletableFuture<PlayerProfileStore.LoadResult> profileFuture = new CompletableFuture<>();
        PlayerProfileStore profileStore = pendingProfileStore(profileFuture);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, null, 10_000,
                        com.legendary.game.network.session.SessionPresenceRecorder.noop(), profileStore));
        try {
            channel.writeInbound(new GameMessage(
                    MessageType.LOGIN_REQUEST, 506, loginRequest("restart-safe-player")));
            profileFuture.complete(PlayerProfileStore.LoadResult.created(
                    new PlayerProfile("restart-safe-player", "account-from-store", "player-from-store", 0, 0)));

            LoginResponse response = assertInstanceOf(
                    LoginResponse.class, decodeOutboundEventually(channel).body());
            assertEquals(ErrorCode.OK, response.getErrorCode());
            assertEquals("account-from-store", response.getAccountId());
            assertEquals("player-from-store", response.getPlayerId());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void duplicateLoginWhileProfileIsLoadingReturnsInProgress() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        CompletableFuture<PlayerProfileStore.LoadResult> profileFuture = new CompletableFuture<>();
        PlayerProfileStore profileStore = pendingProfileStore(profileFuture);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, null, 10_000,
                        com.legendary.game.network.session.SessionPresenceRecorder.noop(), profileStore));
        try {
            channel.writeInbound(new GameMessage(
                    MessageType.LOGIN_REQUEST, 503, loginRequest("pending-player")));
            channel.writeInbound(new GameMessage(
                    MessageType.LOGIN_REQUEST, 504, loginRequest("pending-player")));

            LoginResponse inProgress = assertInstanceOf(LoginResponse.class, decodeOutbound(channel).body());
            assertEquals(ErrorCode.LOGIN_IN_PROGRESS, inProgress.getErrorCode());

            profileFuture.complete(PlayerProfileStore.LoadResult.created(
                    new PlayerProfile("pending-player", "account-db-2", "player-db-2", 0, 0)));
            LoginResponse success = assertInstanceOf(LoginResponse.class, decodeOutboundEventually(channel).body());
            assertEquals(ErrorCode.OK, success.getErrorCode());
        } finally {
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void closingChannelWhileProfileIsLoadingDoesNotRegisterSession() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        CompletableFuture<PlayerProfileStore.LoadResult> profileFuture = new CompletableFuture<>();
        PlayerProfileStore profileStore = pendingProfileStore(profileFuture);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, null, 10_000,
                        com.legendary.game.network.session.SessionPresenceRecorder.noop(), profileStore));
        channel.writeInbound(new GameMessage(
                MessageType.LOGIN_REQUEST, 505, loginRequest("closed-player")));
        channel.close();
        profileFuture.complete(PlayerProfileStore.LoadResult.created(
                new PlayerProfile("closed-player", "account-db-3", "player-db-3", 0, 0)));
        channel.runPendingTasks();
        assertEquals(0, sessionRegistry.onlineCount());
        channel.finishAndReleaseAll();
    }

    @Test
    void loginRegistersSessionAndWritesLoginResponse() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));

        LoginRequest request = LoginRequest.newBuilder()
                .setAccountName("player-001")
                .setClientVersion("0.1.0")
                .build();

        channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, request));

        GameMessage responseMessage = decodeOutbound(channel);
        assertEquals(MessageType.LOGIN_RESPONSE, responseMessage.type());
        assertEquals(101, responseMessage.requestId());

        LoginResponse response = assertInstanceOf(LoginResponse.class, responseMessage.body());
        assertEquals(ErrorCode.OK, response.getErrorCode());
        assertFalse(response.getSessionId().isBlank());
        assertFalse(response.getAccountId().isBlank());
        assertFalse(response.getPlayerId().isBlank());
        assertTrue(sessionRegistry.findByPlayerId(response.getPlayerId()).isPresent());
        assertTrue(sessionRegistry.findBySessionId(response.getSessionId()).isPresent());
        assertEquals(1, sessionRegistry.onlineCount());

        channel.finishAndReleaseAll();
        assertEquals(0, sessionRegistry.onlineCount());
    }

    @Test
    void heartbeatWritesServerTimeResponse() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));
        LoginRequest loginRequest = LoginRequest.newBuilder()
                .setAccountName("player-001")
                .setClientVersion("0.1.0")
                .build();
        channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest));
        decodeOutbound(channel);

        HeartbeatRequest request = HeartbeatRequest.newBuilder()
                .setClientTimeMillis(123456L)
                .build();

        channel.writeInbound(new GameMessage(MessageType.HEARTBEAT_REQUEST, 102, request));

        GameMessage responseMessage = decodeOutbound(channel);
        assertEquals(MessageType.HEARTBEAT_RESPONSE, responseMessage.type());
        assertEquals(102, responseMessage.requestId());

        HeartbeatResponse response = assertInstanceOf(HeartbeatResponse.class, responseMessage.body());
        assertTrue(response.getServerTimeMillis() > 0);
        ClientSession session = sessionRegistry.currentSession(channel).orElseThrow();
        assertEquals(response.getServerTimeMillis(), session.lastHeartbeatMillis());
        channel.finishAndReleaseAll();
    }

    @Test
    void heartbeatBeforeLoginClosesConnection() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));

        HeartbeatRequest request = HeartbeatRequest.newBuilder()
                .setClientTimeMillis(123456L)
                .build();

        channel.writeInbound(new GameMessage(MessageType.HEARTBEAT_REQUEST, 102, request));

        assertFalse(channel.isOpen());
        assertEquals(0, sessionRegistry.onlineCount());
        channel.finishAndReleaseAll();
    }

    @Test
    void duplicateAccountLoginReplacesOldSession() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel oldChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));
        EmbeddedChannel newChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));

        oldChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
        LoginResponse oldResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(oldChannel).body());

        newChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 201, loginRequest(" player-001 ")));

        LoginResponse newResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(newChannel).body());
        assertEquals(ErrorCode.OK, newResponse.getErrorCode());
        assertNotEquals(oldResponse.getSessionId(), newResponse.getSessionId());
        assertFalse(oldChannel.isOpen());
        assertTrue(newChannel.isOpen());
        assertEquals(1, sessionRegistry.onlineCount());
        assertTrue(sessionRegistry.findBySessionId(oldResponse.getSessionId()).isEmpty());
        assertTrue(sessionRegistry.findBySessionId(newResponse.getSessionId()).isPresent());
        assertEquals(newResponse.getSessionId(), sessionRegistry.findByAccountName("PLAYER-001").orElseThrow().sessionId());

        oldChannel.finishAndReleaseAll();
        newChannel.finishAndReleaseAll();
    }

    @Test
    void reconnectKeepsStablePlayerIdAndRestoresExistingSceneSnapshot() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(20, 10);
        EmbeddedChannel oldChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene, 200));
        EmbeddedChannel newChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene, 200));
        try {
            scene.start();
            oldChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            LoginResponse oldLogin = assertInstanceOf(LoginResponse.class, decodeOutbound(oldChannel).body());
            enterScene(oldChannel, 201);
            decodeOutboundEventually(oldChannel);
            decodeOutboundEventually(oldChannel);

            oldChannel.close();
            newChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 301, loginRequest(" player-001 ")));
            LoginResponse newLogin = assertInstanceOf(LoginResponse.class, decodeOutbound(newChannel).body());
            assertEquals(oldLogin.getPlayerId(), newLogin.getPlayerId());
            assertEquals(oldLogin.getAccountId(), newLogin.getAccountId());

            enterScene(newChannel, 302);
            decodeOutboundEventually(newChannel);
            GameMessage snapshotMessage = decodeOutboundEventually(newChannel);
            SceneSnapshot snapshot = assertInstanceOf(SceneSnapshot.class, snapshotMessage.body());
            assertEquals(oldLogin.getPlayerId(), snapshot.getPlayers(0).getPlayerId());
        } finally {
            scene.close();
            oldChannel.finishAndReleaseAll();
            newChannel.finishAndReleaseAll();
        }
    }

    @Test
    void idleEventClosesConnectionAndRemovesSession() {
        SessionRegistry sessionRegistry = new SessionRegistry();
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry));

        channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
        LoginResponse loginResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(channel).body());
        assertEquals(1, sessionRegistry.onlineCount());

        channel.pipeline().fireUserEventTriggered(IdleStateEvent.FIRST_READER_IDLE_STATE_EVENT);

        assertFalse(channel.isOpen());
        assertEquals(0, sessionRegistry.onlineCount());
        assertTrue(sessionRegistry.findBySessionId(loginResponse.getSessionId()).isEmpty());
        channel.finishAndReleaseAll();
    }

    @Test
    void enterSceneIsProcessedBySceneTickAndWritesSnapshot() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(10, 10);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        try {
            scene.start();
            channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            LoginResponse loginResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(channel).body());

            EnterSceneRequest request = EnterSceneRequest.newBuilder()
                    .setSceneId(Scene.DEFAULT_SCENE_ID)
                    .build();
            channel.writeInbound(new GameMessage(MessageType.ENTER_SCENE_REQUEST, 201, request));

            // 网络线程只提交命令；这里等待真实的 scene-tick 线程生成两个出站消息。
            GameMessage enterResponseMessage = decodeOutboundEventually(channel);
            assertEquals(MessageType.ENTER_SCENE_RESPONSE, enterResponseMessage.type());
            assertEquals(201, enterResponseMessage.requestId());
            EnterSceneResponse enterResponse =
                    assertInstanceOf(EnterSceneResponse.class, enterResponseMessage.body());
            assertEquals(ErrorCode.OK, enterResponse.getErrorCode());
            assertEquals(Scene.DEFAULT_SCENE_ID, enterResponse.getSceneId());

            GameMessage snapshotMessage = decodeOutboundEventually(channel);
            assertEquals(MessageType.SCENE_SNAPSHOT, snapshotMessage.type());
            assertEquals(0, snapshotMessage.requestId());
            SceneSnapshot snapshot = assertInstanceOf(SceneSnapshot.class, snapshotMessage.body());
            assertEquals(Scene.DEFAULT_SCENE_ID, snapshot.getSceneId());
            assertEquals(1, snapshot.getPlayersCount());
            assertEquals(loginResponse.getPlayerId(), snapshot.getPlayers(0).getPlayerId());
        } finally {
            scene.close();
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void closingLoggedInChannelSubmitsSceneLeaveCommand() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(10, 10);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        try {
            scene.start();
            channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            LoginResponse loginResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(channel).body());
            channel.writeInbound(new GameMessage(
                    MessageType.ENTER_SCENE_REQUEST,
                    201,
                    com.legendary.protocol.EnterSceneRequest.newBuilder()
                            .setSceneId(Scene.DEFAULT_SCENE_ID)
                            .build()));
            decodeOutboundEventually(channel);
            decodeOutboundEventually(channel);

            channel.close();
            assertTrue(sessionRegistry.findByPlayerId(loginResponse.getPlayerId()).isEmpty());
        } finally {
            scene.close();
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void moveRequestReturnsAuthoritativePositionAfterSceneTick() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(10, 10);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        try {
            scene.start();
            channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            LoginResponse loginResponse = assertInstanceOf(LoginResponse.class, decodeOutbound(channel).body());
            channel.writeInbound(new GameMessage(
                    MessageType.ENTER_SCENE_REQUEST,
                    201,
                    EnterSceneRequest.newBuilder().setSceneId(Scene.DEFAULT_SCENE_ID).build()));
            decodeOutboundEventually(channel);
            decodeOutboundEventually(channel);

            channel.writeInbound(new GameMessage(
                    MessageType.MOVE_REQUEST,
                    301,
                    MoveRequest.newBuilder()
                            .setDirection(Direction.RIGHT)
                            .setInputSequence(1)
                            .build()));
            GameMessage moveMessage = decodeOutboundEventually(channel);
            assertEquals(MessageType.MOVE_RESPONSE, moveMessage.type());
            MoveResponse response = assertInstanceOf(MoveResponse.class, moveMessage.body());
            assertEquals(ErrorCode.OK, response.getErrorCode());
            assertEquals(1, response.getInputSequence());
            assertEquals(1, response.getX());
            assertEquals(0, response.getY());
            assertTrue(sessionRegistry.findByPlayerId(loginResponse.getPlayerId()).isPresent());
        } finally {
            scene.close();
            channel.finishAndReleaseAll();
        }
    }

    @Test
    void twoPlayersReceiveAuthoritativeMovementBroadcast() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(20, 10);
        scene.setEventListener(new SceneEventBroadcaster(sessionRegistry)::onSceneEvent);
        EmbeddedChannel firstChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        EmbeddedChannel secondChannel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        try {
            scene.start();
            firstChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            LoginResponse firstLogin = assertInstanceOf(LoginResponse.class, decodeOutbound(firstChannel).body());
            secondChannel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 102, loginRequest("player-002")));
            LoginResponse secondLogin = assertInstanceOf(LoginResponse.class, decodeOutbound(secondChannel).body());

            enterScene(firstChannel, 201);
            decodeOutboundEventually(firstChannel);
            decodeOutboundEventually(firstChannel);
            enterScene(secondChannel, 202);
            decodeOutboundEventually(secondChannel);
            decodeOutboundEventually(secondChannel);
            GameMessage secondEntryBroadcast = decodeOutboundEventually(firstChannel);
            assertEquals(MessageType.PLAYER_POSITION_SNAPSHOT, secondEntryBroadcast.type());

            firstChannel.writeInbound(new GameMessage(
                    MessageType.MOVE_REQUEST,
                    301,
                    MoveRequest.newBuilder()
                            .setDirection(Direction.RIGHT)
                            .setInputSequence(1)
                            .build()));
            GameMessage firstMoveResponse = decodeOutboundEventually(firstChannel);
            assertEquals(MessageType.MOVE_RESPONSE, firstMoveResponse.type());
            GameMessage firstMoveBroadcast = decodeOutboundEventually(firstChannel);
            assertEquals(MessageType.PLAYER_POSITION_SNAPSHOT, firstMoveBroadcast.type());
            GameMessage secondMoveBroadcast = decodeOutboundEventually(secondChannel);
            assertEquals(MessageType.PLAYER_POSITION_SNAPSHOT, secondMoveBroadcast.type());
            assertEquals(firstLogin.getPlayerId(),
                    ((com.legendary.protocol.PlayerPositionSnapshot) secondMoveBroadcast.body()).getPlayerId());
            assertEquals(1, ((com.legendary.protocol.PlayerPositionSnapshot) secondMoveBroadcast.body()).getX());
            assertTrue(sessionRegistry.findByPlayerId(secondLogin.getPlayerId()).isPresent());
        } finally {
            scene.close();
            firstChannel.finishAndReleaseAll();
            secondChannel.finishAndReleaseAll();
        }
    }

    @Test
    void attackRequestReturnsDamageAndPublishesMonsterEvent() throws InterruptedException {
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(20, 10);
        scene.setEventListener(new SceneEventBroadcaster(sessionRegistry)::onSceneEvent);
        EmbeddedChannel channel = new EmbeddedChannel(
                new GameMessageEncoder(),
                new GameMessageDispatcher(sessionRegistry, scene));
        try {
            scene.start();
            channel.writeInbound(new GameMessage(MessageType.LOGIN_REQUEST, 101, loginRequest("player-001")));
            decodeOutbound(channel);
            enterScene(channel, 201);
            decodeOutboundEventually(channel);
            decodeOutboundEventually(channel);

            channel.writeInbound(new GameMessage(
                    MessageType.ATTACK_REQUEST,
                    301,
                    AttackRequest.newBuilder()
                            .setSkillId(1)
                            .setDirection(Direction.RIGHT)
                            .setInputSequence(1)
                            .build()));
            GameMessage responseMessage = decodeOutboundEventually(channel);
            AttackResponse response = assertInstanceOf(AttackResponse.class, responseMessage.body());
            assertEquals(ErrorCode.OK, response.getErrorCode());
            assertEquals(10, response.getDamage());
            assertEquals(10, response.getTargetHealth());

            GameMessage eventMessage = decodeOutboundEventually(channel);
            assertEquals(MessageType.MONSTER_DAMAGED_EVENT, eventMessage.type());
            MonsterDamagedEvent event = assertInstanceOf(MonsterDamagedEvent.class, eventMessage.body());
            assertEquals("monster-001", event.getMonsterId());
            assertEquals(10, event.getHealth());
        } finally {
            scene.close();
            channel.finishAndReleaseAll();
        }
    }

    private void enterScene(EmbeddedChannel channel, long requestId) {
        channel.writeInbound(new GameMessage(
                MessageType.ENTER_SCENE_REQUEST,
                requestId,
                EnterSceneRequest.newBuilder().setSceneId(Scene.DEFAULT_SCENE_ID).build()));
    }

    private LoginRequest loginRequest(String accountName) {
        return LoginRequest.newBuilder()
                .setAccountName(accountName)
                .setClientVersion("0.1.0")
                .build();
    }

    private PlayerProfileStore pendingProfileStore(
            CompletableFuture<PlayerProfileStore.LoadResult> profileFuture) {
        return new PlayerProfileStore() {
            @Override
            public java.util.concurrent.CompletionStage<LoadResult> loadOrCreate(
                    String accountName, String accountId, String playerId) {
                return profileFuture;
            }

            @Override
            public java.util.concurrent.CompletionStage<Void> save(PlayerProfile profile) {
                return CompletableFuture.completedFuture(null);
            }
        };
    }

    private GameMessage decodeOutbound(EmbeddedChannel sourceChannel) {
        ByteBuf encoded = sourceChannel.readOutbound();
        assertTrue(encoded != null, "expected an outbound message");
        EmbeddedChannel decoderChannel = new EmbeddedChannel(new GameMessageDecoder());
        assertTrue(decoderChannel.writeInbound(encoded));
        GameMessage message = decoderChannel.readInbound();
        decoderChannel.finishAndReleaseAll();
        return message;
    }

    private GameMessage decodeOutboundEventually(EmbeddedChannel sourceChannel) throws InterruptedException {
        for (int attempt = 0; attempt < 100; attempt++) {
            // EmbeddedChannel 不会像真实 Netty EventLoop 一样自动执行排队任务；
            // 异步登录回调明确切回 EventLoop，因此测试需要主动推进 pending tasks。
            sourceChannel.runPendingTasks();
            if (sourceChannel.outboundMessages().size() > 0) {
                return decodeOutbound(sourceChannel);
            }
            Thread.sleep(10);
        }
        return decodeOutbound(sourceChannel);
    }

}
