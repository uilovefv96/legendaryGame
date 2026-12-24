package com.legendary.game.network;

import io.netty.buffer.ByteBuf;
import io.netty.channel.ChannelHandlerContext;
import io.netty.handler.codec.MessageToMessageCodec;
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame;
import java.util.List;

/**
 * WebSocket 二进制帧与原始 {@link ByteBuf} 之间的桥接编解码器。
 *
 * <p>设计目的：WebSocket 本身自带消息帧边界，不需要 {@code LengthFieldBasedFrameDecoder}
 * 做拆包粘包；但后半段的 {@code GameMessageDecoder}、{@code GameMessageEncoder} 和
 * {@code GameMessageDispatcher} 期望处理的都是“14 字节 FrameHeader + Protobuf body”的
 * 原始 {@link ByteBuf}。因此本类把入站 {@link BinaryWebSocketFrame} 解包为 {@link ByteBuf}，
 * 把出站 {@link ByteBuf} 重新包装为 {@link BinaryWebSocketFrame}，让 TCP 与 WebSocket
 * 共享同一套协议解析、Session 管理与场景命令主链路。</p>
 *
 * <p>引用计数注意：{@code MessageToMessageCodec} 在 {@code decode}/{@code encode} 返回后会释放
 * 入参对象，因此必须对传递出去的底层 {@link ByteBuf} 调用 {@code retain()}，否则下游处理器会
 * 遇到 {@code IllegalReferenceCountException}。</p>
 */
final class WebSocketBinaryFrameCodec extends MessageToMessageCodec<BinaryWebSocketFrame, ByteBuf> {
    @Override
    protected void encode(ChannelHandlerContext context, ByteBuf message, List<Object> output) {
        output.add(new BinaryWebSocketFrame(message.retain()));
    }

    @Override
    protected void decode(ChannelHandlerContext context, BinaryWebSocketFrame frame, List<Object> output) {
        output.add(frame.content().retain());
    }
}
