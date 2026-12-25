import { useState } from 'react';
import {
  EQUIP_SLOTS,
  RARITY_META,
  type EquipSlotKey,
  type ItemTemplate,
} from '../data/gameData';
import { getRealmInfo, type InventoryState } from '../state/gameTypes';
import {
  compareItemStats,
  computeHeroStats,
  getEffectiveItemStats,
  getEnhanceCost,
  getEnhanceSuccessRate,
  MAX_ENHANCE_LEVEL,
} from '../state/previewInventory';

interface WuxiaCharacterModalProps {
  accountName: string;
  totalExp: number;
  totalGold: number;
  inventory: InventoryState;
  onEquipFromBag: (bagIndex: number) => void;
  onUnequipSlot: (slot: EquipSlotKey) => void;
  onEnhanceSlot: (slot: EquipSlotKey) => { ok: boolean; succeeded: boolean; message: string };
  onClose: () => void;
}

function formatDiff(val: number, suffix = '') {
  if (val === 0) return null;
  const positive = val > 0;
  return (
    <span className={`wx-stat-diff ${positive ? 'is-up' : 'is-down'}`}>
      {positive ? `▲+${val}${suffix}` : `▼${val}${suffix}`}
    </span>
  );
}

/**
 * 水墨暗金角色与行囊弹窗（快捷键 C / B 开关）。
 * 支持 8 槽装备、24 格行囊、同部位属性词条差值对比与银两锻造强化（+1 ~ +10）。
 */
export function WuxiaCharacterModal({
  accountName,
  totalExp,
  totalGold,
  inventory,
  onEquipFromBag,
  onUnequipSlot,
  onEnhanceSlot,
  onClose,
}: WuxiaCharacterModalProps) {
  const [selectedSlot, setSelectedSlot] = useState<EquipSlotKey | null>('weapon');
  const [hoveredBagIdx, setHoveredBagIdx] = useState<number | null>(null);
  const [enhanceNotice, setEnhanceNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const realm = getRealmInfo(totalExp);
  const stats = computeHeroStats(realm.index, inventory.equipped);

  const hoveredBagItem: ItemTemplate | null =
    hoveredBagIdx !== null ? inventory.bag[hoveredBagIdx] ?? null : null;
  const selectedEquipped: ItemTemplate | null =
    selectedSlot ? inventory.equipped[selectedSlot] ?? null : null;

  const inspectItem = hoveredBagItem ?? selectedEquipped;
  const isComparingBag = hoveredBagItem !== null;
  const compareTarget = isComparingBag ? inventory.equipped[hoveredBagItem.slot] : undefined;
  const diff = isComparingBag ? compareItemStats(hoveredBagItem, compareTarget) : null;

  const selectedLevel = selectedEquipped?.enhanceLevel ?? 0;
  const enhanceCost = getEnhanceCost(selectedLevel);
  const enhanceRate = Math.round(getEnhanceSuccessRate(selectedLevel) * 100);

  const handleEnhance = () => {
    if (!selectedSlot) return;
    const res = onEnhanceSlot(selectedSlot);
    setEnhanceNotice({ text: res.message, ok: res.succeeded });
  };

  const renderEquipSlot = (slot: { key: EquipSlotKey; label: string }) => {
    const item = inventory.equipped[slot.key];
    const rarity = item ? RARITY_META[item.rarity] : null;
    const isSelected = selectedSlot === slot.key;
    const lv = item?.enhanceLevel ?? 0;
    return (
      <button
        key={slot.key}
        type="button"
        className={`wx-equip-slot ${isSelected ? 'is-selected' : ''}`}
        style={rarity ? { borderColor: rarity.color } : undefined}
        onMouseEnter={() => {
          setHoveredBagIdx(null);
          if (item) setSelectedSlot(slot.key);
        }}
        onClick={() => {
          setHoveredBagIdx(null);
          setSelectedSlot(slot.key);
        }}
        onDoubleClick={() => item && onUnequipSlot(slot.key)}
        title={item ? `${item.name}${lv > 0 ? ` +${lv}` : ''}（单击选中强化 / 双击卸下）` : `${slot.label}（空）`}
      >
        {lv > 0 ? <span className="wx-eq-plus">+{lv}</span> : null}
        <span className="wx-eq-glyph" style={rarity ? { color: rarity.color } : undefined}>
          {item ? item.glyph : slot.label[0]}
        </span>
        <span className="wx-eq-label">{item ? item.name.slice(0, 4) : slot.label}</span>
      </button>
    );
  };

  return (
    <div className="wx-modal-backdrop" onClick={onClose}>
      <div className="wx-char-modal" onClick={(e) => e.stopPropagation()}>
        <header className="wx-char-head">
          <div className="wx-char-title-group">
            <span className="wx-mini-seal">侠客</span>
            <h2>{accountName}</h2>
            <span className="wx-realm-tag">{realm.name}</span>
          </div>
          <button type="button" className="wx-top-btn" onClick={onClose}>
            关闭 (Esc)
          </button>
        </header>

        <div className="wx-char-body">
          {/* 左侧：立绘 + 8 槽装备 + 属性 + 词条对比与锻造强化 */}
          <section className="wx-char-left">
            <div className="wx-equip-stage">
              <div className="wx-equip-col">{EQUIP_SLOTS.slice(0, 4).map(renderEquipSlot)}</div>

              <div className="wx-portrait-box">
                <img src="/assets/wuxia/characters/hero-swordsman.png" alt="剑客立绘" className="wx-portrait-img" />
                <div className="wx-portrait-stats">
                  <div><span>气血</span><b>{stats.maxHp}</b></div>
                  <div><span>真气</span><b>{stats.maxMp}</b></div>
                  <div><span>剑攻</span><b>{stats.attack}</b></div>
                  <div><span>会心</span><b>{stats.crit}%</b></div>
                </div>
              </div>

              <div className="wx-equip-col">{EQUIP_SLOTS.slice(4, 8).map(renderEquipSlot)}</div>
            </div>

            <div className="wx-item-inspect">
              {inspectItem ? (
                <>
                  {(() => {
                    const eff = getEffectiveItemStats(inspectItem);
                    const lv = inspectItem.enhanceLevel ?? 0;
                    return (
                      <>
                        <div className="wx-inspect-head">
                          <strong style={{ color: RARITY_META[inspectItem.rarity].color }}>
                            [{RARITY_META[inspectItem.rarity].label}] {inspectItem.name}
                            {lv > 0 ? ` +${lv}` : ''}
                          </strong>
                          <span className="wx-inspect-stats">
                            剑攻 +{eff.attack} {diff ? formatDiff(diff.attackDiff) : null}
                            {' · '}气血 +{eff.hp} {diff ? formatDiff(diff.hpDiff) : null}
                            {' · '}会心 +{eff.crit}% {diff ? formatDiff(diff.critDiff, '%') : null}
                          </span>
                        </div>
                        <p>{inspectItem.desc}</p>
                      </>
                    );
                  })()}
                </>
              ) : (
                <p className="wx-inspect-hint">悬停行囊装备可与同部位对比词条；选中已穿戴装备可进行银两强化。</p>
              )}

              {!isComparingBag && selectedEquipped && selectedSlot ? (
                <div className="wx-enhance-bar">
                  <div className="wx-enhance-meta">
                    {selectedLevel < MAX_ENHANCE_LEVEL ? (
                      <>
                        <span>
                          锻造：+{selectedLevel} → <b>+{selectedLevel + 1}</b>
                        </span>
                        <span>成功率 {enhanceRate}%</span>
                        <span className="wx-bag-gold">耗银 {enhanceCost} 两</span>
                      </>
                    ) : (
                      <span className="wx-bag-gold">★ 已臻 +10 化境圆满</span>
                    )}
                  </div>
                  <div className="wx-enhance-actions">
                    {selectedLevel < MAX_ENHANCE_LEVEL ? (
                      <button
                        type="button"
                        className="wx-btn-primary wx-btn-sm"
                        disabled={totalGold < enhanceCost}
                        onClick={handleEnhance}
                      >
                        银两强化
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="wx-top-btn"
                      onClick={() => onUnequipSlot(selectedSlot)}
                    >
                      卸下
                    </button>
                  </div>
                </div>
              ) : null}

              {enhanceNotice ? (
                <p className={`wx-enhance-notice ${enhanceNotice.ok ? 'is-ok' : 'is-warn'}`}>
                  {enhanceNotice.text}
                </p>
              ) : null}
            </div>
          </section>

          {/* 右侧：24 格品质行囊 */}
          <section className="wx-char-right">
            <div className="wx-bag-head">
              <span>随身行囊 ({inventory.bag.length} / 24)</span>
              <span className="wx-bag-gold">银两 {totalGold} 两</span>
            </div>
            <div className="wx-bag-grid" onMouseLeave={() => setHoveredBagIdx(null)}>
              {Array.from({ length: 24 }, (_, idx) => {
                const item = inventory.bag[idx];
                const rarity = item ? RARITY_META[item.rarity] : null;
                const lv = item?.enhanceLevel ?? 0;
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`wx-bag-cell ${item ? 'has-item' : ''}`}
                    style={rarity ? { borderColor: rarity.color } : undefined}
                    onMouseEnter={() => setHoveredBagIdx(item ? idx : null)}
                    onClick={() => {
                      if (item) {
                        onEquipFromBag(idx);
                        setSelectedSlot(item.slot);
                        setHoveredBagIdx(null);
                      }
                    }}
                    title={item ? `${item.name}${lv > 0 ? ` +${lv}` : ''}（点击穿戴并替换）` : '空行囊格'}
                  >
                    {item ? (
                      <>
                        {lv > 0 ? <span className="wx-eq-plus">+{lv}</span> : null}
                        <span className="wx-bag-glyph" style={{ color: rarity?.color }}>
                          {item.glyph}
                        </span>
                        <span className="wx-bag-name">{item.name.slice(0, 4)}</span>
                      </>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
