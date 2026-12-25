import { useCallback, useRef, useState, type RefObject } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { getItemTemplate, RARITY_META, type EquipSlotKey } from '../data/gameData';
import { nowTimeLabel, spawnFloatingText } from './effectsHelper';
import { getRealmInfo, type CombatLogEntry, type GroundLootItem, type InventoryState, type PlayerEntity, type VisualEffectsState } from './gameTypes';
import {
  createInitialInventory,
  enhanceEquippedSlot,
  equipBagItem,
  rollPreviewDrop,
  unequipSlot,
} from './previewInventory';
import {
  acceptQuest as acceptQuestState,
  advanceQuestsOnKill,
  claimQuestReward,
  createInitialQuestStates,
  type QuestStateMap,
} from './questSystem';

export function useClientProgression(
  localPlayerIdRef: RefObject<string>,
  playersRef: RefObject<Record<string, PlayerEntity>>,
  effectsRef: RefObject<VisualEffectsState>,
  effectIdRef: RefObject<number>
) {
  const [groundLoot, setGroundLoot] = useState<GroundLootItem[]>([]);
  const [inventory, setInventory] = useState<InventoryState>(() => createInitialInventory());
  const [quests, setQuests] = useState<QuestStateMap>(() => createInitialQuestStates());
  const [totalExp, setTotalExp] = useState<number>(0);
  const [totalGold, setTotalGold] = useState<number>(220);
  const [logs, setLogs] = useState<CombatLogEntry[]>([]);
  const [muted, setMuted] = useState<boolean>(() => wuxiaAudio.isMuted());
  const logIdRef = useRef<number>(1);
  const lootIdRef = useRef<number>(1);
  const prevRealmIndexRef = useRef<number>(0);
  const goldRef = useRef<number>(220);
  goldRef.current = totalGold;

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
          const lvTag = target.enhanceLevel ? ` +${target.enhanceLevel}` : '';
          pushLog('system', `已佩带【${target.name}${lvTag}】`);
        }
        return equipBagItem(prev, bagIndex);
      });
    },
    [pushLog]
  );

  const unequipItem = useCallback((slot: EquipSlotKey) => {
    setInventory((prev) => unequipSlot(prev, slot));
  }, []);

  const enhanceSlot = useCallback(
    (slot: EquipSlotKey): { ok: boolean; succeeded: boolean; message: string } => {
      let resultMessage = '';
      let resultOk = false;
      let resultSucceeded = false;

      setInventory((prev) => {
        const res = enhanceEquippedSlot(prev, slot, goldRef.current);
        if (!res.ok) {
          resultMessage =
            res.reason === 'max'
              ? '该法宝已臻 +10 化境，无法继续强化'
              : res.reason === 'gold'
                ? `银两不足（需 ${res.cost} 两）`
                : '请先选中已穿戴的装备槽位';
          pushLog('error', resultMessage);
          return prev;
        }
        resultOk = true;
        resultSucceeded = res.succeeded;
        goldRef.current = res.nextGold;
        setTotalGold(res.nextGold);
        const item = res.nextInventory.equipped[slot];
        if (res.succeeded && item) {
          wuxiaAudio.playLevelUp();
          resultMessage = `★ 锻造成功！【${item.name}】精进至 +${res.nextLevel}`;
          pushLog('reward', resultMessage);
        } else {
          wuxiaAudio.playHit(false);
          resultMessage = `锻造未成，消耗 ${res.cost} 银两（装备保持原阶未损）`;
          pushLog('system', resultMessage);
        }
        return res.nextInventory;
      });

      return { ok: resultOk, succeeded: resultSucceeded, message: resultMessage };
    },
    [pushLog]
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
      setTotalGold((v) => {
        const next = v + gold;
        goldRef.current = next;
        return next;
      });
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
    [effectIdRef, effectsRef, localPlayerIdRef, playersRef, pushLog]
  );

  const acceptQuest = useCallback(
    (questId: string) => {
      setQuests((prev) => {
        const next = acceptQuestState(prev, questId);
        if (next !== prev) {
          wuxiaAudio.playLevelUp();
          pushLog('system', '已接取江湖悬赏，可在右侧悬赏栏追踪进度');
        }
        return next;
      });
    },
    [pushLog]
  );

  const onMonsterKilled = useCallback(
    (monsterId: string, zoneId: string) => {
      setQuests((prev) => {
        const { nextStates, newlyCompleted } = advanceQuestsOnKill(prev, monsterId, zoneId);
        if (newlyCompleted.length > 0) {
          const self = playersRef.current[localPlayerIdRef.current];
          for (const q of newlyCompleted) {
            pushLog('reward', `★ 悬赏【${q.title}】已达成！可返回交付或在悬赏栏直接领赏`);
            if (self) {
              spawnFloatingText(
                effectsRef.current,
                effectIdRef.current++,
                self.x,
                self.y + 1.1,
                `悬赏达成 · ${q.title}`,
                '#ffd166',
                1.2,
                1600
              );
            }
          }
        }
        return nextStates;
      });
    },
    [effectIdRef, effectsRef, localPlayerIdRef, playersRef, pushLog]
  );

  const claimQuest = useCallback(
    (questId: string) => {
      setQuests((prev) => {
        const { nextStates, claimed } = claimQuestReward(prev, questId);
        if (!claimed) return prev;
        grantExpAndGold(claimed.rewardExp, claimed.rewardGold);
        if (claimed.rewardItemId) {
          const tpl = getItemTemplate(claimed.rewardItemId);
          if (tpl) {
            setInventory((inv) => {
              if (inv.bag.length >= 24) {
                pushLog('error', `行囊已满，未收入悬赏装备【${tpl.name}】`);
                return inv;
              }
              pushLog('reward', `悬赏赐宝：【${RARITY_META[tpl.rarity].label}·${tpl.name}】已入行囊`);
              return { ...inv, bag: [...inv.bag, { ...tpl }] };
            });
          }
        }
        pushLog('reward', `已交付悬赏【${claimed.title}】，江湖声望日隆`);
        return nextStates;
      });
    },
    [grantExpAndGold, pushLog]
  );

  return {
    groundLoot, setGroundLoot, inventory, quests, totalExp, totalGold, logs, muted,
    pushLog, toggleMute, pickupLoot, equipFromBag, unequipItem, enhanceSlot,
    acceptQuest, onMonsterKilled, claimQuest, spawnPreviewLoot, grantExpAndGold,
  };
}
