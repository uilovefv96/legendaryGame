import { useState, type FormEvent } from 'react';
import type { ConnectionPhase } from '../state/gameTypes';

interface LoginScreenProps {
  initialAccount: string;
  initialWsUrl: string;
  phase: ConnectionPhase;
  errorText: string;
  onSubmit: (account: string, wsUrl: string) => void;
}

export function LoginScreen({
  initialAccount,
  initialWsUrl,
  phase,
  errorText,
  onSubmit,
}: LoginScreenProps) {
  const [account, setAccount] = useState(initialAccount);
  const [wsUrl, setWsUrl] = useState(initialWsUrl);
  const busy = phase === 'connecting' || phase === 'authenticating' || phase === 'entering';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    onSubmit(account, wsUrl);
  };

  return (
    <div className="login-backdrop">
      <div className="login-bg-image" />
      <div className="login-vignette" />

      <div className="login-card">
        <span className="corner corner-tl" />
        <span className="corner corner-tr" />
        <span className="corner corner-bl" />
        <span className="corner corner-br" />

        <div className="login-crest">
          <div className="login-crest-ring">
            <img src="/assets/hero-paladin.png" alt="圣殿骑士徽章" className="login-crest-avatar" />
          </div>
          <div className="login-eyebrow">DARK FANTASY ARPG · MULTIPLAYER SLICE</div>
          <h1 className="login-title">LEGENDARY ONLINE</h1>
          <p className="login-subtitle">暗黑遗迹 · 服务端权威实时联机客户端</p>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field-label">试玩账号</span>
            <input
              className="df-input"
              type="text"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder="例如：knight-001"
              maxLength={32}
              autoFocus
            />
          </label>

          <label className="field">
            <span className="field-label">WebSocket 网关地址</span>
            <input
              className="df-input df-input-mono"
              type="text"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
              placeholder="ws://127.0.0.1:9001/ws"
            />
          </label>

          {errorText ? <div className="login-error">{errorText}</div> : null}

          <button className="df-btn-primary" type="submit" disabled={busy}>
            {busy ? '正在穿越遗迹之门...' : '踏入暗黑遗迹'}
          </button>
        </form>

        <div className="login-hints">
          <span>WASD / 方向键移动</span>
          <span>·</span>
          <span>Space / J 烈焰重斩</span>
          <span>·</span>
          <span>支持多标签同屏联机</span>
        </div>
      </div>
    </div>
  );
}
