import { useState } from 'react';
import type { HudEventBus } from './hudEventBus';
import type { HudDressingOption } from './hudTypes';

export interface HudQuickEntryBarProps {
  dressingOptions: ReadonlyArray<HudDressingOption>;
  activeDressingId?: string;
  onSelectDressing?: (recipeId: string) => void;
  onOpenWorkbench?: (target: 'character' | 'map') => void;
  eventBus?: HudEventBus;
  defaultOpen?: boolean;
}

/**
 * 右下角易容换装与开发工作台快捷入口（锚位：right 18px, bottom 56px, z-index 32）：
 * - 稳居系统菜单上方，提供 Male_01 / Female_01 一键预设切换；
 * - 所有开发态工作台/编辑器按钮严格受 `import.meta.env.DEV` 保护，生产 dist/ 零残留。
 */
export function HudQuickEntryBar({
  dressingOptions,
  activeDressingId,
  onSelectDressing,
  onOpenWorkbench,
  eventBus,
  defaultOpen = false,
}: HudQuickEntryBarProps) {
  const [open, setOpen] = useState(defaultOpen);

  const handleToggleDressing = () => {
    const next = !open;
    setOpen(next);
    eventBus?.emit('dressing:toggle', { open: next });
  };

  const handleSelectDressing = (recipeId: string) => {
    onSelectDressing?.(recipeId);
    eventBus?.emit('dressing:select', { recipeId });
  };

  return (
    <aside
      className="ha-quick-entry"
      data-testid="wh-quick-entry"
      aria-label="易容与快捷入口"
    >
      {open ? (
        <div
          className="ha-dressing-popover"
          data-testid="wh-dressing-popover"
          role="region"
          aria-label="易容换装预设"
        >
          <div className="ha-dressing-head">易容换装</div>
          {dressingOptions.map((opt) => {
            const active = opt.recipeId === activeDressingId;
            return (
              <button
                key={opt.recipeId}
                type="button"
                className={`ha-dressing-item ${active ? 'is-active' : ''}`}
                data-testid={`wh-dressing-opt-${opt.recipeId}`}
                aria-pressed={active}
                onClick={() => handleSelectDressing(opt.recipeId)}
              >
                <span>{opt.label}</span>
                <span className="ha-dressing-tag">
                  {opt.bodyPreset === 'female_01' ? '女侠' : '男侠'}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="ha-quick-row">
        {import.meta.env.DEV ? (
          <>
            <button
              type="button"
              className="ha-quick-btn ha-quick-btn--dev"
              data-testid="wh-quick-workbench-character"
              onClick={() => {
                onOpenWorkbench?.('character');
                eventBus?.emit('workbench:open', { target: 'character' });
              }}
            >
              角色工作台
            </button>
            <button
              type="button"
              className="ha-quick-btn ha-quick-btn--dev"
              data-testid="wh-quick-workbench-map"
              onClick={() => {
                onOpenWorkbench?.('map');
                eventBus?.emit('workbench:open', { target: 'map' });
              }}
            >
              地图编辑器
            </button>
          </>
        ) : null}

        <button
          type="button"
          className={`ha-quick-btn ${open ? 'is-open' : ''}`}
          data-testid="wh-quick-dressing-toggle"
          aria-expanded={open}
          onClick={handleToggleDressing}
        >
          易容换装
        </button>
      </div>
    </aside>
  );
}

export default HudQuickEntryBar;
