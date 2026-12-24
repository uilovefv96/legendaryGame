import { useState, type FormEvent } from 'react';
import type { ConnectionPhase } from '../state/gameTypes';

interface WuxiaLoginScreenProps {
  initialAccount: string;
  initialWsUrl: string;
  phase: ConnectionPhase;
  errorText: string;
  onSubmit: (account: string, wsUrl: string) => void;
  onEnterPreview: (account: string) => void;
}

export function WuxiaLoginScreen({
  initialAccount,
  initialWsUrl,
  phase,
  errorText,
  onSubmit,
  onEnterPreview,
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
          <p className="wx-sub-title">Legendary Online · 2.5D 国风写实多人联机 ARPG</p>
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

          <div className="wx-login-actions">
            <button className="wx-btn-primary" type="submit" disabled={busy}>
              {busy ? '正在步入青瓦雪镇...' : '仗剑入城（联机）'}
            </button>
            <button
              className="wx-btn-secondary"
              type="button"
              disabled={busy}
              onClick={() => onEnterPreview(account)}
            >
              踏雪预览（免开服务端直接体验）
            </button>
          </div>
        </form>

        <div className="wx-login-foot">
          <span>WASD / 点地漫游 · 1/2/3/4 剑诀与御剑穿云 · C/B 角色行囊 · M 舆图 · Q 雪晴</span>
        </div>
      </div>
    </div>
  );
}
