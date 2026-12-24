import { decodeFrame, encodeFrame, type MessageTypeCode } from '../protocol/frameCodec';
import { decodeProtoBody, encodeProtoBody } from '../protocol/protoMessages';

export interface DecodedGameMessage {
  type: MessageTypeCode;
  requestId: number;
  body: unknown;
}

export interface GameSocketHandlers {
  onOpen: () => void;
  onMessage: (message: DecodedGameMessage) => void;
  onClose: (reason: string) => void;
  onError: (message: string) => void;
}

/**
 * 浏览器端 WebSocket 二进制客户端。
 * 每条消息均按“14 字节 FrameHeader + Protobuf body”编码后通过 BinaryWebSocketFrame 发送。
 */
export class GameSocketClient {
  private socket: WebSocket | null = null;
  private requestSequence = 0;
  private closedManually = false;

  connect(url: string, handlers: GameSocketHandlers): void {
    this.close();
    this.closedManually = false;

    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws) return;
      handlers.onOpen();
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.socket !== ws) return;
      if (!(event.data instanceof ArrayBuffer)) {
        return;
      }
      try {
        const frame = decodeFrame(event.data);
        const body = decodeProtoBody(frame.type, frame.body);
        handlers.onMessage({ type: frame.type, requestId: frame.requestId, body });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        handlers.onError(`协议解码失败：${message}`);
      }
    };

    ws.onerror = () => {
      if (this.socket !== ws) return;
      handlers.onError('无法连接到游戏服务端，请检查服务是否已启动或端口是否正确');
    };

    ws.onclose = (event: CloseEvent) => {
      if (this.socket !== ws) return;
      this.socket = null;
      if (!this.closedManually) {
        const reason = event.reason || `连接已关闭 (code=${event.code})`;
        handlers.onClose(reason);
      }
    };
  }

  send(type: MessageTypeCode, payload: Record<string, unknown>): number {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return 0;
    }
    this.requestSequence += 1;
    const body = encodeProtoBody(type, payload);
    const frame = encodeFrame(type, this.requestSequence, body);
    this.socket.send(frame);
    return this.requestSequence;
  }

  isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  close(): void {
    this.closedManually = true;
    if (this.socket) {
      const target = this.socket;
      this.socket = null;
      if (target.readyState === WebSocket.OPEN || target.readyState === WebSocket.CONNECTING) {
        target.close(1000, 'client disconnect');
      }
    }
  }
}
