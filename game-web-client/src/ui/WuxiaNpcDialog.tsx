import type { NpcConfig } from '../data/gameData';

interface WuxiaNpcDialogProps {
  npc: NpcConfig;
  onClose: () => void;
}

/** 点击城镇 NPC 后弹出的素雅武侠对话框。 */
export function WuxiaNpcDialog({ npc, onClose }: WuxiaNpcDialogProps) {
  return (
    <div className="wx-npc-dialog-wrap" onClick={onClose}>
      <div className="wx-npc-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="wx-npc-dialog-head">
          <div>
            <span className="wx-mini-seal">江湖</span>
            <strong>{npc.name}</strong>
            <span className="wx-npc-title">{npc.title}</span>
          </div>
          <button type="button" className="wx-mini-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="wx-npc-dialog-lines">
          {npc.lines.map((line, i) => (
            <p key={i}>“{line}”</p>
          ))}
        </div>
        <div className="wx-npc-dialog-foot">
          <button type="button" className="wx-top-btn" onClick={onClose}>
            告辞离去
          </button>
        </div>
      </div>
    </div>
  );
}
