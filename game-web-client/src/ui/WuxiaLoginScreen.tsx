import { useState, type FormEvent } from 'react';
import type { ConnectionPhase } from '../state/gameTypes';

interface WuxiaLoginScreenProps {
  initialAccount: string;
  initialWsUrl: string;
  phase: ConnectionPhase;
  errorText: string;
  onSubmit: (account: string, wsUrl: string) => void;
}

export function WuxiaLoginScreen({
  initialAccount,
  initialWsUrl,
  phase,
  errorText,
  onSubmit,
}: WuxiaLoginScreenProps) {
  const [account, setAccount] = useState(initialAccount);
  const [wsUrl, setWsUrl] = useState(initialWsUrl);
  const busy = phase === 'connecting' || phase === 'authenticating' || phase === 'entering';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    onSubmit(account, wsUrl);
  };

  return (
    <div className="wx-login-backdrop">
      <div className="wx-login-bg" />
      <div className="wx-login-veil" />

      <div className="wx-login-card">
        <div className="wx-title-block">
          <div className="wx-seal-row">
            <span className="wx-seal">封神</span>
            <span className="wx-poetic">一城青瓦 · 踏雪过桥</span>
          </div>
          <h1 className="wx-main-title">雪落青瓦 · 江湖行</h1>
          <p className="wx-sub-title">Legendary Online · 2.5D 国风实时联机垂直切片</p>
        </div>

        <form className="wx-login-form" onSubmit={handleSubmit}>
          <label className="wx-field">
            <span className="wx-field-label">江湖名号</span>
            <input
              className="wx-input"
              type="text"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder="例如：qingfeng-01"
              maxLength={32}
              autoFocus
            />
          </label>

          <label className="wx-field">
            <span className="wx-field-label">服务端 WebSocket 网关</span>
            <input
              className="wx-input wx-input-mono"
              type="text"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              placeholder={import.meta.env.VITE_WS_URL || 'ws://127.0.0.1:9001/ws'}
            />
          </label>

          {errorText ? <div className="wx-error">{errorText}</div> : null}

          <button className="wx-btn-primary" type="submit" disabled={busy}>
            {busy ? '正在步入青瓦雪镇...' : '仗剑入城'}
          </button>
        </form>

        <div className="wx-login-foot">
          <span>WASD / 方向键踏雪而行</span>
          <span>·</span>
          <span>Space / J 青锋剑诀</span>
          <span>·</span>
          <span>Q 切换雪落/初晴</span>
        </div>
      </div>
    </div>
  );
}
