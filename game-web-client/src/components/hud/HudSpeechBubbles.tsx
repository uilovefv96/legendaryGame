import type { HudBubbleViewItem } from './hudTypes';

export interface HudSpeechBubblesProps {
  bubbles: ReadonlyArray<HudBubbleViewItem>;
  viewportWidth?: number;
  viewportHeight?: number;
  maxVisible?: number;
}

/** 过滤屏幕外气泡并将位置钳位至安全可视区，避免贴边裁剪。 */
export function clampSpeechBubbles(
  bubbles: ReadonlyArray<HudBubbleViewItem>,
  viewportWidth = 1920,
  viewportHeight = 1080,
  maxVisible = 4
): HudBubbleViewItem[] {
  if (!Array.isArray(bubbles) || bubbles.length === 0 || maxVisible <= 0) return [];
  const vw = Math.max(320, Number.isFinite(viewportWidth) ? viewportWidth : 1920);
  const vh = Math.max(240, Number.isFinite(viewportHeight) ? viewportHeight : 1080);

  const visible: HudBubbleViewItem[] = [];
  for (const item of bubbles) {
    if (!Number.isFinite(item.screenX) || !Number.isFinite(item.screenY)) continue;
    if (!Number.isFinite(item.opacity) || item.opacity <= 0.02) continue;
    // 视野外（含宽容带）直接丢弃，防止屏幕角落堆积幽灵气泡
    if (item.screenX < -64 || item.screenX > vw + 64 || item.screenY < 20 || item.screenY > vh - 20) {
      continue;
    }
    const clampedX = Math.max(96, Math.min(vw - 96, item.screenX));
    const clampedY = Math.max(52, Math.min(vh - 96, item.screenY));
    visible.push({
      ...item,
      screenX: clampedX,
      screenY: clampedY,
      opacity: Math.max(0, Math.min(1, item.opacity)),
    });
    if (visible.length >= maxVisible) break;
  }
  return visible;
}

/**
 * 市井 NPC 头顶轻量化气泡浮层（z-index: 25，严格低于 HUD 控制层 30+）。
 */
export function HudSpeechBubbles({
  bubbles,
  viewportWidth,
  viewportHeight,
  maxVisible = 4,
}: HudSpeechBubblesProps) {
  const vw = viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1920);
  const vh = viewportHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 1080);
  const items = clampSpeechBubbles(bubbles, vw, vh, maxVisible);

  return (
    <div
      className="ha-speech-layer"
      data-testid="wh-speech-bubbles"
      aria-live="off"
    >
      {items.map((item) => (
        <div
          key={item.actorId}
          className="ha-speech-pill"
          data-testid={`wh-speech-bubble-${item.actorId}`}
          data-speech-kind={item.kind}
          style={{
            left: `${Math.round(item.screenX)}px`,
            top: `${Math.round(item.screenY)}px`,
            opacity: Number(item.opacity.toFixed(2)),
          }}
        >
          <span className="ha-speech-speaker">{item.speakerName}：</span>
          <span className="ha-speech-text">{item.text}</span>
          <i className="ha-speech-pointer" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

export default HudSpeechBubbles;
