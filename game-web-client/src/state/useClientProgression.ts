import { useCallback, useRef, useState, type RefObject } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { RARITY_META, type EquipSlotKey } from '../data/gameData';
import { nowTimeLabel, spawnFloatingText } from './effectsHelper';
import { getRealmInfo, type CombatLogEntry, type GroundLootItem, type InventoryState, type PlayerEntity, type VisualEffectsState } from './gameTypes';
import { createInitialInventory, equipBagItem, rollPreviewDrop, unequipSlot } from './previewInventory';

export function useClientProgression(
  localPlayerIdRef: RefObject<string>,
  playersRef: RefObject<Record<string, PlayerEntity>>,
  effectsRef: RefObject<VisualEffectsState>,
  effectIdRef: RefObject<number>
) {
  const [groundLoot, setGroundLoot] = useState<GroundLootItem[]>([]);
  const [inventory, setInventory] = useState<InventoryState>(() => createInitialInventory());
  const [totalExp, setTotalExp] = useState<number>(0);
  const [totalGold, setTotalGold] = useState<number>(120);
  const [logs, setLogs] = useState<CombatLogEntry[]>([]);
  const [muted, setMuted] = useState<boolean>(() => wuxiaAudio.isMuted());
  const logIdRef = useRef<number>(1);
  const lootIdRef = useRef<number>(1);
  const prevRealmIndexRef = useRef<number>(0);

  const pushLog = useCallback((kind: CombatLogEntry['kind'], text: string) => {
    const entry: CombatLogEntry = { id: logIdRef.current++, time: nowTimeLabel(), kind, text };
    setLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(wuxiaAudio.toggleMute());
  }, []);

  const spawnPreviewLoot = useCallback(
    (x: number, y: number) => {
      const item = rollPreviewDrop();
      const entry: GroundLootItem = {
        id: lootIdRef.current++,
        x,
        y,
        item,
        droppedAt: performance.now(),
      };
      setGroundLoot((prev) => [...prev.slice(-11), entry]);
      pushLog('reward', `地面现出【${RARITY_META[item.rarity].label}·${item.name}】光柱，点击可拾取`);
    },
    [pushLog]
  );

  const pickupLoot = useCallback(
    (lootId: number) => {
      setGroundLoot((prev) => {
        const found = prev.find((l) => l.id === lootId);
        if (!found) return prev;
        setInventory((inv) => {
          if (inv.bag.length >= 24) {
            pushLog('error', '行囊已满，请先整理装备');
            return inv;
          }
          pushLog('reward', `拾取【${RARITY_META[found.item.rarity].label}·${found.item.name}】收入行囊`);
          wuxiaAudio.playLevelUp();
          return { ...inv, bag: [...inv.bag, found.item] };
        });
        return prev.filter((l) => l.id !== lootId);
      });
    },
    [pushLog]
  );

  const equipFromBag = useCallback(
    (bagIndex: number) => {
      setInventory((prev) => {
        const target = prev.bag[bagIndex];
        if (target) {
          pushLog('system', `已佩带【${target.name}】（攻击 +${target.attack}，气血 +${target.hp}）`);
        }
        return equipBagItem(prev, bagIndex);
      });
    },
    [pushLog]
  );

  const unequipItem = useCallback(
    (slot: EquipSlotKey) => {
      setInventory((prev) => unequipSlot(prev, slot));
    },
    []
  );

  const grantExpAndGold = useCallback(
    (exp: number, gold: number) => {
      setTotalExp((prev) => {
        const nextExp = prev + exp;
        const nextRealm = getRealmInfo(nextExp);
        if (nextRealm.index > prevRealmIndexRef.current) {
          prevRealmIndexRef.current = nextRealm.index;
          effectsRef.current.levelUpUntil = performance.now() + 2300;
          wuxiaAudio.playLevelUp();
          const self = playersRef.current[localPlayerIdRef.current];
          if (self) {
            spawnFloatingText(
              effectsRef.current,
              effectIdRef.current++,
              self.x,
              self.y + 1.25,
              `境界突破 · ${nextRealm.name}！`,
              '#ffe985',
              1.3,
              2000
            );
          }
          pushLog('reward', `★ 境界突破！修为精进至【${nextRealm.name}】`);
        }
        return nextExp;
      });
      setTotalGold((v) => v + gold);
      const self = playersRef.current[localPlayerIdRef.current];
      if (self) {
        spawnFloatingText(
          effectsRef.current,
          effectIdRef.current++,
          self.x,
          self.y + 0.85,
          `+${exp} 历练  +${gold} 银两`,
          '#ffd670',
          1.08,
          1500
        );
      }
      pushLog('reward', `江湖赏格：历练 +${exp}，银两 +${gold}`);
    },
    [pushLog]
  );

  return {
    groundLoot, setGroundLoot, inventory, totalExp, totalGold, logs, muted,
    pushLog, toggleMute, pickupLoot, equipFromBag, unequipItem, spawnPreviewLoot, grantExpAndGold,
  };
}
