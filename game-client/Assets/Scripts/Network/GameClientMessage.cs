using Google.Protobuf;

namespace Legendary.Client.Network
{
    /// <summary>
    /// 已经完成消息头和 Protobuf 解析的客户端消息。
    /// 网络线程只创建这个不可变对象，Unity 主线程再决定如何更新表现层。
    /// </summary>
    public sealed class GameClientMessage
    {
        public GameClientMessage(GameMessageType type, uint requestId, IMessage body)
        {
            Type = type;
            RequestId = requestId;
            Body = body;
        }

        public GameMessageType Type { get; }
        public uint RequestId { get; }
        public IMessage Body { get; }
    }
}
