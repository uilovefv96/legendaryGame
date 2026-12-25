import { getItemTemplate, getQuestsByNpc, type NpcConfig } from '../data/gameData';
import type { QuestStateMap } from '../state/questSystem';

interface WuxiaNpcDialogProps {
  npc: NpcConfig;
  quests: QuestStateMap;
  onAcceptQuest: (questId: string) => void;
  onClaimQuest: (questId: string) => void;
  onClose: () => void;
}

/** 点击城镇 NPC 后弹出的素雅武侠对话框（含悬赏接取与交付闭环）。 */
export function WuxiaNpcDialog({
  npc,
  quests,
  onAcceptQuest,
  onClaimQuest,
  onClose,
}: WuxiaNpcDialogProps) {
  const npcQuests = getQuestsByNpc(npc.id);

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

        {npcQuests.length > 0 ? (
          <div className="wx-npc-quests">
            {npcQuests.map((q) => {
              const st = quests[q.id];
              const rewardItem = q.rewardItemId ? getItemTemplate(q.rewardItemId) : undefined;
              return (
                <div key={q.id} className="wx-npc-quest-card">
                  <div className="wx-npc-quest-top">
                    <strong>【悬赏】{q.title}</strong>
                    <span className={`wx-quest-badge is-${st?.status ?? 'available'}`}>
                      {st?.status === 'claimed'
                        ? '已交付'
                        : st?.status === 'completed'
                          ? '可领赏'
                          : st?.status === 'active'
                            ? `进行中 ${st.progress}/${q.requiredCount}`
                            : '可接取'}
                    </span>
                  </div>
                  <p className="wx-npc-quest-brief">{q.brief}</p>
                  <div className="wx-npc-quest-foot">
                    <span className="wx-npc-quest-reward">
                      赏格：历练 +{q.rewardExp} · 银两 +{q.rewardGold}
                      {rewardItem ? ` · [${rewardItem.name}]` : ''}
                    </span>
                    {st?.status === 'available' ? (
                      <button
                        type="button"
                        className="wx-btn-primary wx-btn-sm"
                        onClick={() => onAcceptQuest(q.id)}
                      >
                        接取悬赏
                      </button>
                    ) : st?.status === 'completed' ? (
                      <button
                        type="button"
                        className="wx-btn-primary wx-btn-sm"
                        onClick={() => onClaimQuest(q.id)}
                      >
                        交付领赏
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="wx-npc-dialog-foot">
          <button type="button" className="wx-top-btn" onClick={onClose}>
            告辞离去
          </button>
        </div>
      </div>
    </div>
  );
}
