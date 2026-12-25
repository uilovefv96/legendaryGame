import { useState } from 'react';
import {
  EQUIP_SLOTS,
  RARITY_META,
  type EquipSlotKey,
  type ItemTemplate,
} from '../data/gameData';
import { getRealmInfo, type InventoryState } from '../state/gameTypes';
import { computeHeroStats } from '../state/previewInventory';

interface WuxiaCharacterModalProps {
  accountName: string;
  totalExp: number;
  totalGold: number;
  inventory: InventoryState;
  onEquipFromBag: (bagIndex: number) => void;
  onUnequipSlot: (slot: EquipSlotKey) => void;
  onClose: () => void;
}

/**
 * 水墨暗金角色与行囊弹窗（快捷键 C / B 开关）。
 * 展示角色立绘、境界属性、8 槽装备栏与 24 格品质行囊；M3 接入服务端后零改动切换数据源。
 */
export function WuxiaCharacterModal({
  accountName,
  totalExp,
  totalGold,
  inventory,
  onEquipFromBag,
  onUnequipSlot,
  onClose,
}: WuxiaCharacterModalProps) {
  const [hovered, setHovered] = useState<ItemTemplate | null>(null);
  const realm = getRealmInfo(totalExp);
  const stats = computeHeroStats(realm.index, inventory.equipped);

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
          {/* 左侧：立绘 + 8 槽装备 + 属性 */}
          <section className="wx-char-left">
            <div className="wx-equip-stage">
              <div className="wx-equip-col">
                {EQUIP_SLOTS.slice(0, 4).map((slot) => {
                  const item = inventory.equipped[slot.key];
                  const rarity = item ? RARITY_META[item.rarity] : null;
                  return (
                    <button
                      key={slot.key}
                      type="button"
                      className="wx-equip-slot"
                      style={rarity ? { borderColor: rarity.color } : undefined}
                      onMouseEnter={() => item && setHovered(item)}
                      onClick={() => item && onUnequipSlot(slot.key)}
                      title={item ? `${item.name}（点击卸下）` : `${slot.label}（空）`}
                    >
                      <span className="wx-eq-glyph" style={rarity ? { color: rarity.color } : undefined}>
                        {item ? item.glyph : slot.label[0]}
                      </span>
                      <span className="wx-eq-label">{item ? item.name.slice(0, 4) : slot.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="wx-portrait-box">
                <img src="/assets/wuxia/characters/hero-swordsman.png" alt="剑客立绘" className="wx-portrait-img" />
                <div className="wx-portrait-stats">
                  <div><span>气血</span><b>{stats.maxHp}</b></div>
                  <div><span>真气</span><b>{stats.maxMp}</b></div>
                  <div><span>剑攻</span><b>{stats.attack}</b></div>
                  <div><span>会心</span><b>{stats.crit}%</b></div>
                </div>
              </div>

              <div className="wx-equip-col">
                {EQUIP_SLOTS.slice(4, 8).map((slot) => {
                  const item = inventory.equipped[slot.key];
                  const rarity = item ? RARITY_META[item.rarity] : null;
                  return (
                    <button
                      key={slot.key}
                      type="button"
                      className="wx-equip-slot"
                      style={rarity ? { borderColor: rarity.color } : undefined}
                      onMouseEnter={() => item && setHovered(item)}
                      onClick={() => item && onUnequipSlot(slot.key)}
                      title={item ? `${item.name}（点击卸下）` : `${slot.label}（空）`}
                    >
                      <span className="wx-eq-glyph" style={rarity ? { color: rarity.color } : undefined}>
                        {item ? item.glyph : slot.label[0]}
                      </span>
                      <span className="wx-eq-label">{item ? item.name.slice(0, 4) : slot.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="wx-item-inspect">
              {hovered ? (
                <>
                  <div className="wx-inspect-head">
                    <strong style={{ color: RARITY_META[hovered.rarity].color }}>
                      [{RARITY_META[hovered.rarity].label}] {hovered.name}
                    </strong>
                    <span>攻击 +{hovered.attack} · 气血 +{hovered.hp} · 会心 +{hovered.crit}%</span>
                  </div>
                  <p>{hovered.desc}</p>
                </>
              ) : (
                <p className="wx-inspect-hint">悬停装备查看详情，点击行囊物品穿戴、点击已装备槽位卸下。</p>
              )}
            </div>
          </section>

          {/* 右侧：24 格品质行囊 */}
          <section className="wx-char-right">
            <div className="wx-bag-head">
              <span>随身行囊 ({inventory.bag.length} / 24)</span>
              <span className="wx-bag-gold">银两 {totalGold} 两</span>
            </div>
            <div className="wx-bag-grid">
              {Array.from({ length: 24 }, (_, idx) => {
                const item = inventory.bag[idx];
                const rarity = item ? RARITY_META[item.rarity] : null;
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`wx-bag-cell ${item ? 'has-item' : ''}`}
                    style={rarity ? { borderColor: rarity.color } : undefined}
                    onMouseEnter={() => item && setHovered(item)}
                    onClick={() => item && onEquipFromBag(idx)}
                    title={item ? `${item.name}（点击穿戴）` : '空行囊格'}
                  >
                    {item ? (
                      <>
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
