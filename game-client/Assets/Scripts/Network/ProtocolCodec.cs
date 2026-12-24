using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using Google.Protobuf;
using Legendary.Protocol;

namespace Legendary.Client.Network
{
    /// <summary>
    /// Unity 侧的 14 字节消息头和 Protobuf 编解码器。
    ///
    /// <para>TCP 是字节流，NetworkStream.ReadAsync 一次不保证返回完整消息。因此这里先
    /// 按固定长度读取 header，再按 bodyLength 读取 body；不能把一次 Read 当成一条消息。</para>
    /// </summary>
    public static class ProtocolCodec
    {
        public const int HeaderLength = 14;
        public const ushort Magic = 0x4C47;
        public const byte CurrentVersion = 1;
        public const int MaxFrameLength = 1024 * 1024;

        public static byte[] Encode(GameMessageType type, uint requestId, IMessage body)
        {
            if (body == null)
            {
                throw new ArgumentNullException(nameof(body));
            }

            byte[] bodyBytes = body.ToByteArray();
            if (bodyBytes.Length > MaxFrameLength - HeaderLength)
            {
                throw new InvalidDataException("protobuf body is too large");
            }

            byte[] frame = new byte[HeaderLength + bodyBytes.Length];
            WriteUInt16(frame, 0, Magic);
            frame[2] = CurrentVersion;
            frame[3] = 0;
            WriteUInt16(frame, 4, (ushort)type);
            WriteUInt32(frame, 6, requestId);
            WriteInt32(frame, 10, bodyBytes.Length);
            Buffer.BlockCopy(bodyBytes, 0, frame, HeaderLength, bodyBytes.Length);
            return frame;
        }

        /// <summary>
        /// 从 TCP 流中读取并解析一整帧。该方法运行在后台网络线程，不能触碰 Unity 对象。
        /// </summary>
        public static async Task<GameClientMessage> ReadAsync(NetworkStream stream, CancellationToken cancellationToken)
        {
            byte[] header = new byte[HeaderLength];
            await ReadExactlyAsync(stream, header, cancellationToken).ConfigureAwait(false);

            ushort magic = ReadUInt16(header, 0);
            byte version = header[2];
            ushort typeCode = ReadUInt16(header, 4);
            uint requestId = ReadUInt32(header, 6);
            int bodyLength = ReadInt32(header, 10);
            ValidateHeader(magic, version, typeCode, bodyLength);

            byte[] body = new byte[bodyLength];
            await ReadExactlyAsync(stream, body, cancellationToken).ConfigureAwait(false);
            GameMessageType type = (GameMessageType)typeCode;
            return new GameClientMessage(type, requestId, ParseBody(type, body));
        }

        private static IMessage ParseBody(GameMessageType type, byte[] body)
        {
            switch (type)
            {
                case GameMessageType.LoginRequest: return LoginRequest.Parser.ParseFrom(body);
                case GameMessageType.HeartbeatRequest: return HeartbeatRequest.Parser.ParseFrom(body);
                case GameMessageType.MoveRequest: return MoveRequest.Parser.ParseFrom(body);
                case GameMessageType.LoginResponse: return LoginResponse.Parser.ParseFrom(body);
                case GameMessageType.HeartbeatResponse: return HeartbeatResponse.Parser.ParseFrom(body);
                case GameMessageType.EnterSceneRequest: return EnterSceneRequest.Parser.ParseFrom(body);
                case GameMessageType.EnterSceneResponse: return EnterSceneResponse.Parser.ParseFrom(body);
                case GameMessageType.PlayerPositionSnapshot: return PlayerPositionSnapshot.Parser.ParseFrom(body);
                case GameMessageType.SceneSnapshot: return SceneSnapshot.Parser.ParseFrom(body);
                case GameMessageType.MoveResponse: return MoveResponse.Parser.ParseFrom(body);
                case GameMessageType.EntityRemovedEvent: return EntityRemovedEvent.Parser.ParseFrom(body);
                case GameMessageType.AttackRequest: return AttackRequest.Parser.ParseFrom(body);
                case GameMessageType.AttackResponse: return AttackResponse.Parser.ParseFrom(body);
                case GameMessageType.MonsterDamagedEvent: return MonsterDamagedEvent.Parser.ParseFrom(body);
                case GameMessageType.MonsterRemovedEvent: return MonsterRemovedEvent.Parser.ParseFrom(body);
                case GameMessageType.RewardEvent: return RewardEvent.Parser.ParseFrom(body);
                case GameMessageType.DungeonInput: return DungeonInput.Parser.ParseFrom(body);
                case GameMessageType.DungeonState: return DungeonState.Parser.ParseFrom(body);
                default: throw new InvalidDataException("unknown message type: " + type);
            }
        }

        private static async Task ReadExactlyAsync(NetworkStream stream, byte[] buffer, CancellationToken cancellationToken)
        {
            int offset = 0;
            while (offset < buffer.Length)
            {
                int read = await stream.ReadAsync(buffer, offset, buffer.Length - offset, cancellationToken)
                    .ConfigureAwait(false);
                if (read == 0)
                {
                    throw new EndOfStreamException("server closed the TCP connection");
                }
                offset += read;
            }
        }

        private static void ValidateHeader(ushort magic, byte version, ushort typeCode, int bodyLength)
        {
            if (magic != Magic) throw new InvalidDataException("invalid protocol magic");
            if (version != CurrentVersion) throw new InvalidDataException("unsupported protocol version");
            if (!Enum.IsDefined(typeof(GameMessageType), typeCode))
                throw new InvalidDataException("unknown message type: " + typeCode);
            if (bodyLength < 0 || bodyLength > MaxFrameLength - HeaderLength)
                throw new InvalidDataException("invalid body length: " + bodyLength);
        }

        private static void WriteUInt16(byte[] buffer, int offset, ushort value)
        {
            ushort networkValue = (ushort)IPAddress.HostToNetworkOrder((short)value);
            Buffer.BlockCopy(BitConverter.GetBytes(networkValue), 0, buffer, offset, 2);
        }

        private static void WriteUInt32(byte[] buffer, int offset, uint value)
        {
            byte[] bytes = BitConverter.GetBytes(IPAddress.HostToNetworkOrder((int)value));
            Buffer.BlockCopy(bytes, 0, buffer, offset, 4);
        }

        private static void WriteInt32(byte[] buffer, int offset, int value)
        {
            byte[] bytes = BitConverter.GetBytes(IPAddress.HostToNetworkOrder(value));
            Buffer.BlockCopy(bytes, 0, buffer, offset, 4);
        }

        private static ushort ReadUInt16(byte[] buffer, int offset)
        {
            short value = BitConverter.ToInt16(buffer, offset);
            return (ushort)IPAddress.NetworkToHostOrder(value);
        }

        private static uint ReadUInt32(byte[] buffer, int offset)
        {
            int value = BitConverter.ToInt32(buffer, offset);
            return (uint)IPAddress.NetworkToHostOrder(value);
        }

        private static int ReadInt32(byte[] buffer, int offset)
        {
            return IPAddress.NetworkToHostOrder(BitConverter.ToInt32(buffer, offset));
        }
    }
}
