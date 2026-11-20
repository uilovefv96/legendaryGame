using System;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using Google.Protobuf;

namespace Legendary.Client.Network
{
    /// <summary>
    /// Unity 客户端的 TCP 连接对象。
    ///
    /// <para>连接和接收循环不操作 Unity API；调用方收到 MessageReceived 后必须切回主线程。
    /// 写操作使用 SemaphoreSlim 保持帧顺序，避免多个异步发送同时写入 NetworkStream。</para>
    /// </summary>
    public sealed class TcpGameClient : IDisposable
    {
        private readonly SemaphoreSlim writeLock = new SemaphoreSlim(1, 1);
        private CancellationTokenSource cancellation;
        private TcpClient tcpClient;
        private NetworkStream stream;
        private volatile bool connected;
        private volatile bool expectedClose;

        public event Action<GameClientMessage> MessageReceived;
        public event Action<Exception> ConnectionFailed;
        public event Action Disconnected;

        public bool IsConnected
        {
            get { return connected; }
        }

        public async Task ConnectAsync(string host, int port, CancellationToken cancellationToken)
        {
            if (IsConnected)
            {
                throw new InvalidOperationException("client is already connected");
            }

            tcpClient = new TcpClient();
            expectedClose = false;
            await tcpClient.ConnectAsync(host, port).ConfigureAwait(false);
            stream = tcpClient.GetStream();
            connected = true;
            cancellation = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            _ = ReceiveLoopAsync(cancellation.Token);
        }

        public async Task SendAsync(GameMessageType type, uint requestId, IMessage body)
        {
            if (!IsConnected || stream == null)
            {
                throw new InvalidOperationException("client is not connected");
            }

            byte[] frame = ProtocolCodec.Encode(type, requestId, body);
            await writeLock.WaitAsync().ConfigureAwait(false);
            try
            {
                await stream.WriteAsync(frame, 0, frame.Length).ConfigureAwait(false);
            }
            finally
            {
                writeLock.Release();
            }
        }

        public void Dispose()
        {
            expectedClose = true;
            connected = false;
            cancellation?.Cancel();
            stream?.Dispose();
            tcpClient?.Close();
            writeLock.Dispose();
        }

        private async Task ReceiveLoopAsync(CancellationToken cancellationToken)
        {
            try
            {
                while (!cancellationToken.IsCancellationRequested)
                {
                    GameClientMessage message = await ProtocolCodec.ReadAsync(stream, cancellationToken)
                        .ConfigureAwait(false);
                    MessageReceived?.Invoke(message);
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                // 主动关闭连接不是业务错误。
            }
            catch (Exception exception)
            {
                if (!expectedClose)
                {
                    ConnectionFailed?.Invoke(exception);
                }
            }
            finally
            {
                connected = false;
                Disconnected?.Invoke();
            }
        }
    }
}
