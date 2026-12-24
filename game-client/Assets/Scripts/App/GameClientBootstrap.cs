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
        private GUIStyle panelStyle;
        private GUIStyle labelStyle;
        private GUIStyle inputStyle;
        private GUIStyle buttonStyle;
        private DungeonView dungeonView;
        private DungeonState dungeon;
        private uint dungeonControlRequest;
        private bool returningToVillage;
        private Direction facing = Direction.Right;
        private float nextStepAt;

        public DungeonState Dungeon => dungeon;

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

            if (dungeon != null) return;
            RenderLocalPlayer();
            RenderRemotePlayers();
            RenderMonsters();
        }

        private void OnGUI()
        {
            EnsureGuiStyles();
            if (dungeon != null)
            {
                DrawDungeonHud();
                return;
            }
            GUI.Box(new Rect(14, 14, 460, client == null ? 132 : 88), GUIContent.none, panelStyle);
            GUI.Label(new Rect(30, 24, 420, 24), "LEGENDARY ONLINE  /  黄昏村口", labelStyle);
            GUI.Label(new Rect(30, 48, 420, 24), "连接状态：" + connectionStatus, labelStyle);
            if (!string.IsNullOrEmpty(lastErrorText)) GUI.Label(new Rect(30, 72, 760, 24), "错误：" + lastErrorText, labelStyle);
            if (!string.IsNullOrEmpty(lastRewardText)) GUI.Label(new Rect(30, 96, 420, 24), lastRewardText, labelStyle);
            if (client == null)
            {
                GUI.Label(new Rect(30, 112, 42, 24), "账号", labelStyle);
                accountInput = GUI.TextField(new Rect(72, 110, 148, 28), accountInput ?? "", inputStyle);
                GUI.Label(new Rect(230, 112, 42, 24), "端口", labelStyle);
                portInput = GUI.TextField(new Rect(272, 110, 66, 28), portInput ?? "", 5, inputStyle);
                string action = connectionStatus == "等待登录" || accountInput.Trim() != accountName
                    || portInput != port.ToString()
                    ? "登录" : "重新连接";
                if (GUI.Button(new Rect(350, 110, 100, 28), action, buttonStyle)) TryLogin(accountInput, portInput);
            }
            else if (GUI.Button(new Rect(30, 72, 116, 28), "断开连接", buttonStyle))
            {
                Disconnect();
            }
            if (sceneReady && GUI.Button(new Rect(155, 72, 160, 28), "挑战废弃哨站", buttonStyle)) StartDungeon();
        }

        private void DrawDungeonHud()
        {
            GUI.Box(new Rect(14, 14, 296, 84), GUIContent.none, panelStyle);
            GUI.Label(new Rect(28, 20, 260, 24), "废弃哨站  /  " + (dungeon.Phase switch
            {
                DungeonPhase.Courtyard => "前庭",
                DungeonPhase.Bridge => "木桥已开放",
                DungeonPhase.Boss => dungeon.Warning != null ? "首领蓄力" : dungeon.BossVulnerable ? "首领破绽" : "首领防御",
                DungeonPhase.Cleared => "通关",
                _ => "挑战失败"
            }), labelStyle);
            GUI.Label(new Rect(28, 44, 260, 24), "生命  " + dungeon.Health + " / 30", labelStyle);
            dungeonView.Muted = !GUI.Toggle(new Rect(28, 69, 100, 22), !dungeonView.Muted, "配乐");
            if (!string.IsNullOrEmpty(lastErrorText)) GUI.Label(new Rect(28, 99, 360, 24), lastErrorText, labelStyle);
            if (GUI.Button(new Rect(185, 64, 110, 26), "返回村口", buttonStyle)) ReturnToVillage();
            if (!DungeonFinished) return;

            float left = (Screen.width - 268) * 0.5f;
            float top = (Screen.height - 116) * 0.5f;
            GUI.Box(new Rect(left, top, 268, 116), GUIContent.none, panelStyle);
            GUI.Label(new Rect(left + 20, top + 12, 230, 24),
                dungeon.Phase == DungeonPhase.Cleared ? "哨站已收复" : "倒在了哨站", labelStyle);
            GUI.Label(new Rect(left + 20, top + 37, 230, 23), $"本局用时  {dungeon.ElapsedTicks / 20f:F1} 秒", labelStyle);
            if (GUI.Button(new Rect(left + 20, top + 71, 228, 30), "再挑战", buttonStyle)) StartDungeon();
        }

        private bool DungeonFinished => dungeon?.Phase == DungeonPhase.Cleared || dungeon?.Phase == DungeonPhase.Failed;

        public void StartDungeon()
        {
            if (!sceneReady || dungeonControlRequest != 0 || returningToVillage || (dungeon != null && !DungeonFinished)) return;
            dungeonControlRequest = requestSequence + 1;
            _ = SendDungeonInputAsync(DungeonAction.Start, Direction.Unspecified, dungeon?.RunId ?? 0, dungeonControlRequest);
        }

        public void ReturnToVillage()
        {
            if (dungeon == null || dungeonControlRequest != 0 || returningToVillage) return;
            returningToVillage = true;
            _ = ReturnToVillageAsync();
        }

        private async Task ReturnToVillageAsync()
        {
            try
            {
                await SendAsync(GameMessageType.EnterSceneRequest, new EnterSceneRequest { SceneId = "default-scene" });
            }
            catch (Exception exception)
            {
                returningToVillage = false;
                Debug.LogException(exception);
            }
        }

        private async Task SendDungeonInputAsync(DungeonAction action, Direction direction, ulong runId, uint controlRequest = 0)
        {
            try
            {
                await SendAsync(GameMessageType.DungeonInput, new DungeonInput { Action = action, Direction = direction, RunId = runId });
            }
            catch (Exception exception)
            {
                if (dungeonControlRequest == controlRequest) dungeonControlRequest = 0;
                Debug.LogException(exception);
            }
        }

        private void EnsureGuiStyles()
        {
            if (panelStyle != null) return;
            panelStyle = new GUIStyle(GUI.skin.box);
            panelStyle.normal.background = SolidTexture(new Color(0.08f, 0.11f, 0.14f, 0.94f));
            panelStyle.border = new RectOffset(2, 2, 2, 2);
            labelStyle = new GUIStyle(GUI.skin.label) { normal = { textColor = new Color(1f, 0.82f, 0.55f) }, fontSize = 14 };
            inputStyle = new GUIStyle(GUI.skin.textField) { fontSize = 14 };
            buttonStyle = new GUIStyle(GUI.skin.button) { fontSize = 14, normal = { textColor = new Color(0.12f, 0.08f, 0.08f) } };
        }

        private static Texture2D SolidTexture(Color color)
        {
            Texture2D texture = new Texture2D(1, 1);
            texture.SetPixel(0, 0, color);
            texture.Apply();
            return texture;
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
            dungeonControlRequest = 0;
            returningToVillage = false;
            LeaveDungeonView();
            sceneState.Clear();
            ClearVillageViews();
        }

        private void ClearVillageViews()
        {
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

        private void LeaveDungeonView()
        {
            dungeon = null;
            if (dungeonView == null) return;
            dungeonView.Close();
            Destroy(dungeonView.gameObject);
            dungeonView = null;
            GetComponent<SceneArtBootstrap>()?.SetVisible(true);
        }

        private void ApplyDungeonState(GameClientMessage message)
        {
            var state = (DungeonState)message.Body;
            bool controlReply = dungeonControlRequest != 0 && message.RequestId == dungeonControlRequest;
            if (controlReply) dungeonControlRequest = 0;
            if (state.ErrorCode != ErrorCode.Ok)
            {
                if (controlReply) lastErrorText = "副本请求失败：" + state.ErrorCode;
                return;
            }
            // 不接收村口期间推迟到达的副本事件；只有开始请求可切换 runId。
            if (!controlReply && dungeon?.RunId != state.RunId) return;
            if (dungeonView == null)
            {
                ClearVillageViews();
                GetComponent<SceneArtBootstrap>()?.SetVisible(false);
                dungeonView = new GameObject("AbandonedOutpost").AddComponent<DungeonView>();
            }
            if (controlReply)
            {
                lastErrorText = "";
                facing = Direction.Right;
            }
            dungeon = state;
            dungeonView.Apply(state);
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
                        returningToVillage = false;
                        Debug.LogError("Enter scene failed: " + enter.ErrorCode);
                    }
                    break;
                case GameMessageType.SceneSnapshot:
                    if (dungeon != null && !returningToVillage) break;
                    LeaveDungeonView();
                    returningToVillage = false;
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
                case GameMessageType.DungeonState:
                    ApplyDungeonState(message);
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
            if (dungeon != null)
            {
                ReadDungeonInput();
                return;
            }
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

        private void ReadDungeonInput()
        {
            if (returningToVillage || DungeonFinished) return;
            Direction direction = Input.GetKey(KeyCode.UpArrow) || Input.GetKey(KeyCode.W) ? Direction.Up
                : Input.GetKey(KeyCode.DownArrow) || Input.GetKey(KeyCode.S) ? Direction.Down
                : Input.GetKey(KeyCode.LeftArrow) || Input.GetKey(KeyCode.A) ? Direction.Left
                : Input.GetKey(KeyCode.RightArrow) || Input.GetKey(KeyCode.D) ? Direction.Right : Direction.Unspecified;
            if (direction != Direction.Unspecified) facing = direction;
            if (Input.GetKeyDown(KeyCode.Space)) SendAttack(facing);
            else if (direction != Direction.Unspecified && Time.unscaledTime >= nextStepAt)
            {
                nextStepAt = Time.unscaledTime + 0.15f;
                SendMove(direction);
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

            if (dungeon != null)
            {
                if (!returningToVillage && !DungeonFinished) _ = SendDungeonInputAsync(DungeonAction.Move, direction, dungeon.RunId);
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

            if (dungeon != null)
            {
                if (!returningToVillage && !DungeonFinished)
                {
                    dungeonView.PlayAttack(direction);
                    _ = SendDungeonInputAsync(DungeonAction.Attack, direction, dungeon.RunId);
                }
                return;
            }
            localPlayerView?.PlayAttack(direction);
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
