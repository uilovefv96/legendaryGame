using System;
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

        private readonly SceneStateStore sceneState = new SceneStateStore();
        private TcpGameClient client;
        private CancellationTokenSource cancellation;
        private uint requestSequence;
        private string playerId;

        private async void Start()
        {
            client = new TcpGameClient();
            client.MessageReceived += OnNetworkMessage;
            client.ConnectionFailed += exception => Debug.LogException(exception);
            client.Disconnected += () => Debug.Log("Game server disconnected");
            cancellation = new CancellationTokenSource();
            try
            {
                await client.ConnectAsync(host, port, cancellation.Token);
                await SendAsync(GameMessageType.LoginRequest, new LoginRequest
                {
                    AccountName = accountName,
                    ClientVersion = "0.1.0"
                });
            }
            catch (Exception exception)
            {
                Debug.LogException(exception);
            }
        }

        private void OnDestroy()
        {
            cancellation?.Cancel();
            client?.Dispose();
        }

        private void OnNetworkMessage(GameClientMessage message)
        {
            MainThreadDispatcher.Post(() => HandleMessageOnMainThread(message));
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
                        return;
                    }
                    playerId = login.PlayerId;
                    await SendAsync(GameMessageType.HeartbeatRequest, new HeartbeatRequest
                    {
                        ClientTimeMillis = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                    });
                    break;
                case GameMessageType.HeartbeatResponse:
                    await SendAsync(GameMessageType.EnterSceneRequest, new EnterSceneRequest
                    {
                        SceneId = "default-scene"
                    });
                    break;
                case GameMessageType.SceneSnapshot:
                    sceneState.ApplySnapshot((SceneSnapshot)message.Body);
                    Debug.Log("Scene snapshot received: " + sceneState.SceneId);
                    break;
                case GameMessageType.PlayerPositionSnapshot:
                    sceneState.ApplyPlayerPosition((PlayerPositionSnapshot)message.Body);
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
            }
        }

        private Task SendAsync(GameMessageType type, IMessage body)
        {
            requestSequence++;
            return client.SendAsync(type, requestSequence, body);
        }
    }
}
