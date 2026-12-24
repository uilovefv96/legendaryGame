package com.legendary.game.network;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.protobuf.MessageLite;
import com.legendary.game.network.protocol.FrameHeader;
import com.legendary.game.network.protocol.MessageType;
import com.legendary.game.network.session.SessionPresenceRecorder;
import com.legendary.game.network.session.SessionRegistry;
import com.legendary.game.world.Scene;
import com.legendary.protocol.AttackRequest;
import com.legendary.protocol.AttackResponse;
import com.legendary.protocol.Direction;
import com.legendary.protocol.EnterSceneRequest;
import com.legendary.protocol.EnterSceneResponse;
import com.legendary.protocol.ErrorCode;
import com.legendary.protocol.HeartbeatRequest;
import com.legendary.protocol.HeartbeatResponse;
import com.legendary.protocol.LoginRequest;
import com.legendary.protocol.LoginResponse;
import com.legendary.protocol.MoveRequest;
import com.legendary.protocol.MoveResponse;
import com.legendary.protocol.SceneSnapshot;
import java.io.ByteArrayOutputStream;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/**
 * 验证 WebSocket 旁路接入完整复用 14 字节消息头、Protobuf 编解码与 Scene 命令队列。
 */
final class WebSocketGameServerTest {
    @Test
    void webSocketClientCanLoginEnterSceneMoveAndAttack() throws Exception {
        int tcpPort = findFreePort();
        int wsPort = findFreePort();
        SessionRegistry sessionRegistry = new SessionRegistry();
        Scene scene = new Scene(1000, 100);
        scene.setEventListener(new SceneEventBroadcaster(sessionRegistry)::onSceneEvent);
        scene.start();

        try (GameServer server = new GameServer(
                tcpPort, wsPort, sessionRegistry, scene, SessionPresenceRecorder.noop(), null)) {
            server.start();

            BlockingQueue<DecodedFrame> inbox = new LinkedBlockingQueue<>();
            HttpClient httpClient = HttpClient.newHttpClient();
            WebSocket ws = httpClient.newWebSocketBuilder()
                    .buildAsync(URI.create("ws://127.0.0.1:" + wsPort + "/ws"), new FrameCollectingListener(inbox))
                    .get(5, TimeUnit.SECONDS);

            try {
                // 1. 登录
                sendFrame(ws, MessageType.LOGIN_REQUEST, 1, LoginRequest.newBuilder()
                        .setAccountName("ws-hero-001")
                        .setClientVersion("0.2.0-web")
                        .build());
                DecodedFrame loginFrame = awaitType(inbox, MessageType.LOGIN_RESPONSE);
                LoginResponse login = (LoginResponse) loginFrame.body();
                assertEquals(ErrorCode.OK, login.getErrorCode());
                assertNotNull(login.getPlayerId());

                // 2. 心跳
                sendFrame(ws, MessageType.HEARTBEAT_REQUEST, 2, HeartbeatRequest.newBuilder()
                        .setClientTimeMillis(System.currentTimeMillis())
                        .build());
                DecodedFrame hbFrame = awaitType(inbox, MessageType.HEARTBEAT_RESPONSE);
                assertTrue(((HeartbeatResponse) hbFrame.body()).getServerTimeMillis() > 0);

                // 3. 进入场景并接收快照
                sendFrame(ws, MessageType.ENTER_SCENE_REQUEST, 3, EnterSceneRequest.newBuilder()
                        .setSceneId(Scene.DEFAULT_SCENE_ID)
                        .build());
                DecodedFrame enterFrame = awaitType(inbox, MessageType.ENTER_SCENE_RESPONSE);
                assertEquals(ErrorCode.OK, ((EnterSceneResponse) enterFrame.body()).getErrorCode());

                DecodedFrame snapshotFrame = awaitType(inbox, MessageType.SCENE_SNAPSHOT);
                SceneSnapshot snapshot = (SceneSnapshot) snapshotFrame.body();
                assertEquals(1, snapshot.getPlayersCount());
                assertEquals(1, snapshot.getMonstersCount());

                // 4. 在出生点 (0,0) 攻击右侧 (1,0) 怪物
                sendFrame(ws, MessageType.ATTACK_REQUEST, 4, AttackRequest.newBuilder()
                        .setSkillId(1)
                        .setDirection(Direction.RIGHT)
                        .setInputSequence(1)
                        .build());
                DecodedFrame attackFrame = awaitType(inbox, MessageType.ATTACK_RESPONSE);
                AttackResponse attack = (AttackResponse) attackFrame.body();
                assertEquals(ErrorCode.OK, attack.getErrorCode());
                assertTrue(attack.getDamage() > 0);

                // 5. 向上移动一格
                sendFrame(ws, MessageType.MOVE_REQUEST, 5, MoveRequest.newBuilder()
                        .setDirection(Direction.UP)
                        .setInputSequence(1)
                        .build());
                DecodedFrame moveFrame = awaitType(inbox, MessageType.MOVE_RESPONSE);
                MoveResponse move = (MoveResponse) moveFrame.body();
                assertEquals(ErrorCode.OK, move.getErrorCode());
                assertEquals(0, move.getX());
                assertEquals(1, move.getY());
            } finally {
                ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(3, TimeUnit.SECONDS);
            }
        } finally {
            scene.close();
        }
    }

    private static void sendFrame(WebSocket ws, MessageType type, long requestId, MessageLite body) throws Exception {
        byte[] payload = body.toByteArray();
        ByteBuffer buffer = ByteBuffer.allocate(FrameHeader.LENGTH + payload.length);
        buffer.putShort((short) FrameHeader.MAGIC);
        buffer.put((byte) FrameHeader.CURRENT_VERSION);
        buffer.put((byte) 0);
        buffer.putShort((short) type.code());
        buffer.putInt((int) requestId);
        buffer.putInt(payload.length);
        buffer.put(payload);
        buffer.flip();
        ws.sendBinary(buffer, true).get(3, TimeUnit.SECONDS);
    }

    private static DecodedFrame awaitType(BlockingQueue<DecodedFrame> inbox, MessageType expected)
            throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (System.nanoTime() < deadline) {
            DecodedFrame frame = inbox.poll(200, TimeUnit.MILLISECONDS);
            if (frame != null && frame.type() == expected) {
                return frame;
            }
        }
        throw new AssertionError("Timed out waiting for message type: " + expected);
    }

    private static int findFreePort() throws Exception {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }

    private record DecodedFrame(MessageType type, long requestId, MessageLite body) {
    }

    private static final class FrameCollectingListener implements WebSocket.Listener {
        private final BlockingQueue<DecodedFrame> inbox;
        private final ByteArrayOutputStream partial = new ByteArrayOutputStream();

        private FrameCollectingListener(BlockingQueue<DecodedFrame> inbox) {
            this.inbox = inbox;
        }

        @Override
        public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
            byte[] chunk = new byte[data.remaining()];
            data.get(chunk);
            partial.writeBytes(chunk);
            if (last) {
                byte[] full = partial.toByteArray();
                partial.reset();
                try {
                    ByteBuffer buf = ByteBuffer.wrap(full);
                    int magic = Short.toUnsignedInt(buf.getShort());
                    int version = Byte.toUnsignedInt(buf.get());
                    buf.get(); // flags
                    int typeCode = Short.toUnsignedInt(buf.getShort());
                    long requestId = Integer.toUnsignedLong(buf.getInt());
                    int bodyLen = buf.getInt();
                    byte[] bodyBytes = new byte[bodyLen];
                    buf.get(bodyBytes);
                    assertEquals(FrameHeader.MAGIC, magic);
                    assertEquals(FrameHeader.CURRENT_VERSION, version);
                    MessageType type = MessageType.fromCode(typeCode);
                    assertNotNull(type);
                    inbox.offer(new DecodedFrame(type, requestId, type.parse(bodyBytes)));
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }
            webSocket.request(1);
            return CompletableFuture.completedFuture(null);
        }
    }
}
