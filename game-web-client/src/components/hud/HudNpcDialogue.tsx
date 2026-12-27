import { useEffect } from 'react';
import type { HudEventBus } from './hudEventBus';
import type { HudNpcDialogueOption, HudNpcDialogueState } from './hudTypes';

export interface HudNpcDialogueProps {
  dialogue: HudNpcDialogueState | null;
  onClose?: () => void;
  onSelectOption?: (option: HudNpcDialogueOption) => void;
  eventBus?: HudEventBus;
}

/**
 * 低遮挡古风 NPC 对话框（锚位：left 50%, bottom 92px, translateX(-50%), z-index 36）：
 * 仅在激活 NPC 对话时渲染，支持 Esc 键关闭与纯事件总线解耦。
 */
export function HudNpcDialogue({
  dialogue,
  onClose,
  onSelectOption,
  eventBus,
}: HudNpcDialogueProps) {
  const handleClose = () => {
    onClose?.();
    eventBus?.emit('npc:dialogueClose', {});
  };

  useEffect(() => {
    if (!dialogue || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!dialogue) return null;

  const resolvedOptions: ReadonlyArray<HudNpcDialogueOption> =
    dialogue.options && dialogue.options.length > 0
      ? dialogue.options
      : [{ id: 'close', label: '告辞离去', kind: 'close' }];

  const handleOptionClick = (opt: HudNpcDialogueOption) => {
    onSelectOption?.(opt);
    eventBus?.emit('npc:dialogueOption', {
      npcId: dialogue.npcId,
      optionId: opt.id,
      questId: opt.questId,
    });
    if (opt.kind === 'close') {
      handleClose();
    }
  };

  return (
    <section
      className="ha-npc-dialogue"
      role="dialog"
      aria-modal="false"
      aria-label={`与${dialogue.name}交谈`}
      data-testid="wh-npc-dialogue"
      data-npc-id={dialogue.npcId}
    >
      <div className="ha-npc-dialogue-head">
        <div className="ha-npc-dialogue-identity">
          <span className="ha-npc-seal" aria-hidden="true">
            江湖
          </span>
          <span className="ha-npc-name" data-testid="wh-npc-dialogue-name">
            {dialogue.name}
          </span>
          {dialogue.title ? <span className="ha-npc-title">{dialogue.title}</span> : null}
        </div>
        <button
          type="button"
          className="ha-npc-close"
          data-testid="wh-npc-dialogue-close"
          aria-label="关闭对话"
          title="关闭对话 (Esc)"
          onClick={handleClose}
        >
          ✕
        </button>
      </div>

      <div className="ha-npc-lines" data-testid="wh-npc-dialogue-lines">
        {dialogue.lines.map((line, index) => (
          <p key={index} className="ha-npc-line">
            “{line}”
          </p>
        ))}
      </div>

      <div className="ha-npc-options" data-testid="wh-npc-dialogue-options">
        {resolvedOptions.map((opt) => {
          const isPrimary = opt.kind === 'quest-accept' || opt.kind === 'quest-claim';
          return (
            <button
              key={opt.id}
              type="button"
              className={`ha-npc-opt-btn ${isPrimary ? 'is-primary' : ''}`}
              data-testid={`wh-npc-opt-${opt.id}`}
              onClick={() => handleOptionClick(opt)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default HudNpcDialogue;
