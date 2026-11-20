using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Google.Protobuf;
using Legendary.Client.Network;
using Legendary.Client.Scene;
using Legendary.Protocol;
using UnityEngine;

namespace Legendary.Client.App
{
    /// <summary>
    /// Unity 客户端最小启动器。
    ///
    /// <para>网络线程收到消息后只把消息投递到 Unity 主线程；本类在 Update 中消费消息，
    /// 再更新 SceneStateStore。后续 UI、实体工厂和动画系统从 Store 读取状态。</para>
    /// </summary>
    public sealed class GameClientBootstrap : MonoBehaviour
    {
        [SerializeField] private string host = "127.0.0.1";
        [SerializeField] private int port = 9000;
        [SerializeField] private string accountName = "unity-001";
        [SerializeField] private float heartbeatIntervalSeconds = 10f;
        [SerializeField] private bool enableKeyboardInput = true;

        private readonly SceneStateStore sceneState = new SceneStateStore();
        private TcpGameClient client;
        private CancellationTokenSource cancellation;
        private uint requestSequence;
        private uint moveInputSequence;
        private uint attackInputSequence;
        private float nextHeartbeatAt;
        private bool loginSucceeded;
        private bool sceneEnterRequested;
        private bool sceneReady;
        private bool autoConnect;
        private string accountInput;
        private string portInput;
        private string connectionStatus = "等待登录";
        private string lastRewardText = "";
        private string lastErrorText = "";
        private LocalPlayerView localPlayerView;
        private readonly Dictionary<string, RemotePlayerView> remotePlayerViews =
            new Dictionary<string, RemotePlayerView>();
        private readonly Dictionary<string, MonsterView> monsterViews =
            new Dictionary<string, MonsterView>();

        public SceneStateStore SceneState { get { return sceneState; } }

        public bool LoginSucceeded { get { return loginSucceeded; } }

        public bool SceneReady { get { return sceneReady; } }

        public bool IsConnected { get { return client != null && client.IsConnected; } }

        public string ConnectionStatus { get { return connectionStatus; } }

        public string LastRewardText { get { return lastRewardText; } }

        public void ConfigureForTest(string testHost, int testPort, string testAccount, bool connectOnStart = true)
        {
            host = testHost;
            port = testPort;
            accountName = testAccount;
            autoConnect = connectOnStart;
        }

        private void Start()
        {
            if (heartbeatIntervalSeconds <= 0f)
            {
                Debug.LogError("Heartbeat interval must be positive");
                return;
            }

            accountInput = accountName;
            portInput = port.ToString();
            if (autoConnect) Reconnect();
        }

        public bool TryLogin(string requestedAccount, string requestedPort)
        {
            if (client != null) return false;
            if (string.IsNullOrWhiteSpace(requestedAccount))
            {
                lastErrorText = "请输入试玩账号";
                return false;
            }
            if (!int.TryParse(requestedPort, out int selectedPort) || selectedPort < 1 || selectedPort > 65535)
            {
                lastErrorText = "端口必须是 1 到 65535 的整数";
                return false;
            }

            // 重连使用上一次实际提交的账号，不使用尚未提交的输入框内容。
            accountName = requestedAccount.Trim();
            accountInput = accountName;
            port = selectedPort;
            portInput = port.ToString();
            Reconnect();
            return true;
        }

        public void Reconnect()
        {
            if (client != null) return;
            cancellation = new CancellationTokenSource();
            lastErrorText = "";
            var connection = new TcpGameClient();
            client = connection;
            // 排队后才检查归属：旧连接的回调可能在新连接创建后才被主线程消费。
            connection.MessageReceived += message => PostFor(connection, () => HandleMessageOnMainThread(message));
            connection.ConnectionFailed += exception => PostFor(connection, () => OnConnectionFailed(exception));
            connection.Disconnected += () => PostFor(connection, Disconnect);
            _ = ConnectAndLoginAsync(connection, cancellation.Token);
        }

        private async Task ConnectAndLoginAsync(TcpGameClient connection, CancellationToken token)
        {
            try
            {
                connectionStatus = "连接中";
                await connection.ConnectAsync(host, port, token);
                if (client != connection) return;
                connectionStatus = "已连接，登录中";
                await SendAsync(GameMessageType.LoginRequest, new LoginRequest
                {
                    AccountName = accountName,
                    ClientVersion = "0.1.0"
                });
            }
            catch (Exception exception)
            {
                if (client == connection) OnConnectionFailed(exception);
            }
        }

        private void Update()
        {
            // 即使场景中没有额外放置 MainThreadDispatcher，也由启动器消费网络回调。
            MainThreadDispatcher.ProcessPending();

            if (loginSucceeded && client != null && client.IsConnected)
            {
                SendHeartbeatWhenDue();
            }

            if (sceneReady && enableKeyboardInput)
            {
                ReadKeyboardInput();
            }

            RenderLocalPlayer();
            RenderRemotePlayers();
            RenderMonsters();
        }

        private void OnGUI()
        {
            GUI.Label(new Rect(16, 16, 420, 24), "连接状态：" + connectionStatus);
            if (!string.IsNullOrEmpty(lastErrorText)) GUI.Label(new Rect(16, 42, 760, 24), "错误：" + lastErrorText);
            if (!string.IsNullOrEmpty(lastRewardText)) GUI.Label(new Rect(16, 68, 520, 24), lastRewardText);
            if (client == null)
            {
                GUI.Label(new Rect(16, 98, 54, 28), "账号");
                accountInput = GUI.TextField(new Rect(72, 98, 154, 28), accountInput ?? "");
                GUI.Label(new Rect(234, 98, 50, 28), "端口");
                portInput = GUI.TextField(new Rect(286, 98, 66, 28), portInput ?? "", 5);
                string action = connectionStatus == "等待登录" || accountInput.Trim() != accountName
                    || portInput != port.ToString()
                    ? "登录" : "重新连接";
                if (GUI.Button(new Rect(360, 98, 100, 28), action)) TryLogin(accountInput, portInput);
            }
            else if (GUI.Button(new Rect(16, 98, 100, 28), "断开连接"))
            {
                Disconnect();
            }
        }

        private void OnDestroy()
        {
            Disconnect();
        }

        public void Disconnect()
        {
            TcpGameClient previous = client;
            client = null;
            previous?.Dispose();
            cancellation?.Cancel();
            cancellation?.Dispose();
            cancellation = null;
            loginSucceeded = false;
            sceneEnterRequested = false;
            sceneReady = false;
            connectionStatus = "已断开";
            lastRewardText = "";
            sceneState.Clear();
            if (localPlayerView != null) Destroy(localPlayerView.gameObject);
            localPlayerView = null;
            foreach (RemotePlayerView view in remotePlayerViews.Values)
            {
                if (view != null) Destroy(view.gameObject);
            }
            remotePlayerViews.Clear();
            foreach (MonsterView view in monsterViews.Values)
            {
                if (view != null) Destroy(view.gameObject);
            }
            monsterViews.Clear();
        }

        private void RenderLocalPlayer()
        {
            if (!sceneReady || string.IsNullOrEmpty(sceneState.LocalPlayerId)
                || !sceneState.Players.TryGetValue(sceneState.LocalPlayerId, out PlayerPositionSnapshot snapshot))
            {
                return;
            }

            if (localPlayerView == null)
            {
                GameObject playerObject = new GameObject("LocalPlayer");
                localPlayerView = playerObject.AddComponent<LocalPlayerView>();
            }
            localPlayerView.Apply(snapshot);
        }

        private void RenderRemotePlayers()
        {
            if (!sceneReady) return;

            HashSet<string> activeIds = new HashSet<string>();
            foreach (KeyValuePair<string, PlayerPositionSnapshot> entry in sceneState.Players)
            {
                if (entry.Key == sceneState.LocalPlayerId) continue;
                activeIds.Add(entry.Key);
                if (!remotePlayerViews.TryGetValue(entry.Key, out RemotePlayerView view) || view == null)
                {
                    GameObject playerObject = new GameObject("RemotePlayer-" + entry.Key);
                    view = playerObject.AddComponent<RemotePlayerView>();
                    remotePlayerViews[entry.Key] = view;
                }
                view.Apply(entry.Value);
            }

            List<string> removedIds = new List<string>();
            foreach (KeyValuePair<string, RemotePlayerView> entry in remotePlayerViews)
            {
                if (!activeIds.Contains(entry.Key))
                {
                    if (entry.Value != null) Destroy(entry.Value.gameObject);
                    removedIds.Add(entry.Key);
                }
            }
            foreach (string removedId in removedIds) remotePlayerViews.Remove(removedId);
        }

        private void RenderMonsters()
        {
            if (!sceneReady) return;
            HashSet<string> activeIds = new HashSet<string>();
            foreach (KeyValuePair<string, MonsterSnapshot> entry in sceneState.Monsters)
            {
                activeIds.Add(entry.Key);
                if (!monsterViews.TryGetValue(entry.Key, out MonsterView view) || view == null)
                {
                    GameObject monsterObject = new GameObject("Monster-" + entry.Key);
                    view = monsterObject.AddComponent<MonsterView>();
                    monsterViews[entry.Key] = view;
                }
                view.Apply(entry.Value);
            }

            List<string> removedIds = new List<string>();
            foreach (KeyValuePair<string, MonsterView> entry in monsterViews)
            {
                if (!activeIds.Contains(entry.Key))
                {
                    if (entry.Value != null) Destroy(entry.Value.gameObject);
                    removedIds.Add(entry.Key);
                }
            }
            foreach (string removedId in removedIds) monsterViews.Remove(removedId);
        }

        private void PostFor(TcpGameClient connection, Action action)
        {
            MainThreadDispatcher.Post(() =>
            {
                if (client == connection) action();
            });
        }

        private async void HandleMessageOnMainThread(GameClientMessage message)
        {
            switch (message.Type)
            {
                case GameMessageType.LoginResponse:
                    LoginResponse login = (LoginResponse)message.Body;
                    if (login.ErrorCode != ErrorCode.Ok)
                    {
                        Debug.LogError("Login failed: " + login.ErrorCode);
                        Disconnect();
                        connectionStatus = "登录失败：" + login.ErrorCode;
                        return;
                    }
                    loginSucceeded = true;
                    connectionStatus = "登录成功";
                    sceneState.SetLocalPlayerId(login.PlayerId);
                    nextHeartbeatAt = Time.unscaledTime;
                    break;
                case GameMessageType.HeartbeatResponse:
                    if (!sceneEnterRequested)
                    {
                        sceneEnterRequested = true;
                        await SendControlMessageAsync(GameMessageType.EnterSceneRequest, new EnterSceneRequest
                        {
                            SceneId = "default-scene"
                        });
                    }
                    break;
                case GameMessageType.EnterSceneResponse:
                    EnterSceneResponse enter = (EnterSceneResponse)message.Body;
                    if (enter.ErrorCode != ErrorCode.Ok)
                    {
                        sceneEnterRequested = false;
                        Debug.LogError("Enter scene failed: " + enter.ErrorCode);
                    }
                    break;
                case GameMessageType.SceneSnapshot:
                    sceneState.ApplySnapshot((SceneSnapshot)message.Body);
                    sceneReady = false;
                    if (loginSucceeded && sceneState.LocalPlayerId != null
                        && sceneState.Players.TryGetValue(sceneState.LocalPlayerId, out PlayerPositionSnapshot self))
                    {
                        // 宽限期内场景保留上次接受的移动序号，重连后要从它之后继续发。
                        moveInputSequence = Math.Max(moveInputSequence, self.LastInputSequence);
                        sceneReady = true;
                    }
                    Debug.Log("Scene snapshot received: " + sceneState.SceneId);
                    break;
                case GameMessageType.PlayerPositionSnapshot:
                    sceneState.ApplyPlayerPosition((PlayerPositionSnapshot)message.Body);
                    break;
                case GameMessageType.MoveResponse:
                    ApplyMoveResponse((MoveResponse)message.Body);
                    break;
                case GameMessageType.EntityRemovedEvent:
                    sceneState.RemovePlayer(((EntityRemovedEvent)message.Body).PlayerId);
                    break;
                case GameMessageType.MonsterDamagedEvent:
                    sceneState.ApplyMonsterDamage((MonsterDamagedEvent)message.Body);
                    break;
                case GameMessageType.MonsterRemovedEvent:
                    sceneState.RemoveMonster(((MonsterRemovedEvent)message.Body).MonsterId);
                    break;
                case GameMessageType.AttackResponse:
                    LogAttackResponse((AttackResponse)message.Body);
                    break;
                case GameMessageType.RewardEvent:
                    RewardEvent reward = (RewardEvent)message.Body;
                    lastRewardText = "奖励：经验 +" + reward.Experience + "，金币 +" + reward.Gold;
                    Debug.Log("Reward received: experience=" + reward.Experience + ", gold=" + reward.Gold);
                    break;
            }
        }

        private void SendHeartbeatWhenDue()
        {
            if (Time.unscaledTime < nextHeartbeatAt)
            {
                return;
            }

            nextHeartbeatAt = Time.unscaledTime + heartbeatIntervalSeconds;
            _ = SendHeartbeatAsync();
        }

        private async Task SendHeartbeatAsync()
        {
            try
            {
                await SendAsync(GameMessageType.HeartbeatRequest, new HeartbeatRequest
                {
                    ClientTimeMillis = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }
            catch (Exception exception)
            {
                Debug.LogException(exception);
            }
        }

        private void ReadKeyboardInput()
        {
            if (Input.GetKeyDown(KeyCode.UpArrow) || Input.GetKeyDown(KeyCode.W))
            {
                SendMove(Direction.Up);
            }
            else if (Input.GetKeyDown(KeyCode.DownArrow) || Input.GetKeyDown(KeyCode.S))
            {
                SendMove(Direction.Down);
            }
            else if (Input.GetKeyDown(KeyCode.LeftArrow) || Input.GetKeyDown(KeyCode.A))
            {
                SendMove(Direction.Left);
            }
            else if (Input.GetKeyDown(KeyCode.RightArrow) || Input.GetKeyDown(KeyCode.D))
            {
                SendMove(Direction.Right);
            }

            if (Input.GetKeyDown(KeyCode.Space))
            {
                SendAttack(Direction.Right);
            }
        }

        /// <summary>
        /// 只发送移动方向和递增序号，不发送本地坐标。最终坐标由服务端返回并写入 Store。
        /// </summary>
        public void SendMove(Direction direction)
        {
            if (!CanSendSceneInput())
            {
                return;
            }

            moveInputSequence++;
            _ = SendSceneInputAsync(GameMessageType.MoveRequest, new MoveRequest
            {
                Direction = direction,
                InputSequence = moveInputSequence
            });
        }

        /// <summary>
        /// 只发送技能、方向和递增序号，不发送目标、伤害或奖励。
        /// </summary>
        public void SendAttack(Direction direction)
        {
            if (!CanSendSceneInput())
            {
                return;
            }

            attackInputSequence++;
            _ = SendSceneInputAsync(GameMessageType.AttackRequest, new AttackRequest
            {
                SkillId = 1,
                Direction = direction,
                InputSequence = attackInputSequence
            });
        }

        private bool CanSendSceneInput()
        {
            if (sceneReady && client != null && client.IsConnected)
            {
                return true;
            }

            Debug.LogWarning("Scene input ignored because the client is not ready");
            return false;
        }

        private async Task SendSceneInputAsync(GameMessageType type, IMessage body)
        {
            try
            {
                await SendAsync(type, body);
            }
            catch (Exception exception)
            {
                Debug.LogException(exception);
            }
        }

        private void ApplyMoveResponse(MoveResponse response)
        {
            if (response.ErrorCode != ErrorCode.Ok)
            {
                Debug.LogWarning("Move rejected: " + response.ErrorCode);
                return;
            }
            if (string.IsNullOrEmpty(sceneState.LocalPlayerId))
            {
                Debug.LogWarning("Move response ignored because local player identity is missing");
                return;
            }

            sceneState.ApplyPlayerPosition(new PlayerPositionSnapshot
            {
                PlayerId = sceneState.LocalPlayerId,
                X = response.X,
                Y = response.Y,
                LastInputSequence = response.InputSequence
            });
        }

        private void LogAttackResponse(AttackResponse response)
        {
            if (response.ErrorCode != ErrorCode.Ok)
            {
                Debug.LogWarning("Attack rejected: " + response.ErrorCode);
                return;
            }

            Debug.Log("Attack accepted: target=" + response.TargetId
                + ", damage=" + response.Damage
                + ", targetHealth=" + response.TargetHealth);
        }

        private void OnConnectionFailed(Exception exception)
        {
            Disconnect();
            connectionStatus = "连接失败";
            lastErrorText = exception.Message;
            Debug.LogWarning("Game connection closed: " + exception);
        }

        private async Task SendControlMessageAsync(GameMessageType type, IMessage body)
        {
            try
            {
                await SendAsync(type, body);
            }
            catch (Exception exception)
            {
                Debug.LogException(exception);
            }
        }

        private Task SendAsync(GameMessageType type, IMessage body)
        {
            requestSequence++;
            return client.SendAsync(type, requestSequence, body);
        }
    }
}
