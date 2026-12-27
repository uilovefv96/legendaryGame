import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { SKILLS_CONFIG } from '../data/gameData';
import type { GameSocketClient } from '../network/GameSocketClient';
import { MessageType } from '../protocol/frameCodec';
import { Direction, type DirectionCode } from '../protocol/protoMessages';
import { pushFeelSignal, spawnFloatingText, spawnHitSparks } from './effectsHelper';
import type { ClientRunMode, CombatLogEntry, MonsterEntity, PlayerEntity, VisualEffectsState } from './gameTypes';
import { createZoneMonsters, findAttackTarget, resolvePreviewAttack } from './previewSandbox';
import { WorldCombatAuthority } from './worldCombatAuthority';

const BASIC_ATTACK_CD_MS = SKILLS_CONFIG.basicAttack.cooldownMs;
const SWORDS_RAIN_CD_MS = SKILLS_CONFIG.swordsRain.cooldownMs;
const DASH_CD_MS = SKILLS_CONFIG.dash.cooldownMs;
const FLIGHT_CD_MS = SKILLS_CONFIG.swordFlight.cooldownMs;
const FLIGHT_DURATION_MS = SKILLS_CONFIG.swordFlight.durationMs;

interface CombatContext {
  runModeRef: RefObject<ClientRunMode>;
  zoneIdRef: RefObject<string>;
  socketRef: RefObject<GameSocketClient>;
  localPlayerIdRef: RefObject<string>;
  playersRef: RefObject<Record<string, PlayerEntity>>;
  monstersRef: RefObject<Record<string, MonsterEntity>>;
  facingRef: RefObject<DirectionCode>;
  respawnTimerRef: RefObject<number | null>;
  effectsRef: RefObject<VisualEffectsState>;
  effectIdRef: RefObject<number>;
  setMonsters: Dispatch<SetStateAction<Record<string, MonsterEntity>>>;
  queueDash: (direction: DirectionCode) => void;
  grantExpAndGold: (exp: number, gold: number) => void;
  onMonsterKilled: (monsterId: string, zoneId: string) => void;
  pushLog: (kind: CombatLogEntry['kind'], text: string) => void;
  spawnPreviewLoot: (x: number, y: number) => void;
}

export function useClientCombat({
  runModeRef, zoneIdRef, socketRef, localPlayerIdRef, playersRef, monstersRef, facingRef,
  respawnTimerRef, effectsRef, effectIdRef, setMonsters, queueDash, grantExpAndGold, onMonsterKilled, pushLog, spawnPreviewLoot,
}: CombatContext) {
  const [attackReadyAt, setAttackReadyAt] = useState<number>(0);
  const [swordsRainReadyAt, setSwordsRainReadyAt] = useState<number>(0);
  const [dashReadyAt, setDashReadyAt] = useState<number>(0);
  const [flightReadyAt, setFlightReadyAt] = useState<number>(0);
  const authorityRef = useRef<WorldCombatAuthority>(new WorldCombatAuthority());

  const attackInPreview = useCallback(
    (rangeTiles: number, damage: number) => {
      const self = playersRef.current[localPlayerIdRef.current];
      if (!self) return;
      const hit = resolvePreviewAttack(self, monstersRef.current, rangeTiles, damage);

      if (!hit) {
        spawnFloatingText(effectsRef.current, effectIdRef.current++, self.x, self.y + 0.55, '范围内无敌手', '#d4a373', 0.85, 700);
        return;
      }

      const { target, heavy, nextHealth, killed } = hit;
      const targetEntryKey =
        Object.entries(monstersRef.current).find(([, m]) => m === target)?.[0] ?? target.monsterId;
      effectsRef.current.hitFlashByMonster[target.monsterId] = performance.now() + 180;
      spawnFloatingText(
        effectsRef.current,
        effectIdRef.current++,
        target.x,
        target.y + 0.45,
        heavy ? `暴击 -${damage}` : `-${damage}`,
        heavy ? '#ffd166' : '#ff6b4a',
        heavy ? 1.32 : 1.15,
        920
      );
      spawnHitSparks(effectsRef.current, target.x, target.y, heavy ? 22 : 14, '#8ef5d4');
      pushFeelSignal(effectsRef.current, killed ? 'kill' : heavy ? 'large' : 'medium');

      if (killed) {
        wuxiaAudio.playKill();
        const isBoss = target.monsterId === 'boss-xuanshuang';
        spawnFloatingText(
          effectsRef.current,
          effectIdRef.current++,
          target.x,
          target.y + 0.7,
          isBoss ? '斩首领 · 剑冢伏魔！' : '破敌！',
          '#ffe082',
          isBoss ? 1.45 : 1.3,
          1400
        );
        spawnPreviewLoot(target.x, target.y);
        grantExpAndGold(isBoss ? 240 : 100, isBoss ? 80 : 15);
        onMonsterKilled(target.monsterId, zoneIdRef.current);
        setMonsters((prev) => {
          const next = { ...prev };
          delete next[targetEntryKey];
          monstersRef.current = next;
          if (Object.keys(next).length === 0) {
            const activeZoneId = zoneIdRef.current;
            respawnTimerRef.current = window.setTimeout(() => {
              if (zoneIdRef.current !== activeZoneId) return;
              const { zone, monsters: respawned } = createZoneMonsters(activeZoneId);
              monstersRef.current = respawned;
              setMonsters(respawned);
              pushLog('system', `【${zone.name}】再度现出江湖恶客！`);
            }, 5000);
          }
          return next;
        });
      } else {
        wuxiaAudio.playHit(heavy);
        setMonsters((prev) => {
          const next = { ...prev, [targetEntryKey]: { ...target, health: nextHealth } };
          monstersRef.current = next;
          return next;
        });
      }
    },
    [effectIdRef, effectsRef, grantExpAndGold, localPlayerIdRef, monstersRef, onMonsterKilled, playersRef, pushLog, respawnTimerRef, setMonsters, spawnPreviewLoot, zoneIdRef]
  );

  const sendAttack = useCallback(
    (explicitDirection?: DirectionCode) => {
      if (runModeRef.current === 'online' && !socketRef.current.isOpen()) return;
      const now = performance.now();
      if (now < attackReadyAt) return;

      const self = playersRef.current[localPlayerIdRef.current];
      let direction: DirectionCode = explicitDirection ?? facingRef.current;
      if (!explicitDirection && self) {
        const adjacent = Object.values(monstersRef.current).find(
          (m) => Math.abs(m.x - self.x) + Math.abs(m.y - self.y) <= 1
        );
        if (adjacent) {
          if (adjacent.x > self.x) direction = Direction.RIGHT;
          else if (adjacent.x < self.x) direction = Direction.LEFT;
          else if (adjacent.y > self.y) direction = Direction.UP;
          else if (adjacent.y < self.y) direction = Direction.DOWN;
        }
      }

      facingRef.current = direction;
      setAttackReadyAt(now + BASIC_ATTACK_CD_MS);
      wuxiaAudio.playSlash();

      if (self) {
        effectsRef.current.attackLungeByPlayer[self.playerId] = { startedAt: now, direction };
        effectsRef.current.slashes.push({
          id: effectIdRef.current++,
          x: self.x,
          y: self.y,
          direction,
          startedAt: now,
          durationMs: 240,
          color: '#62f2c8',
        });
      }

      if (runModeRef.current === 'preview') {
        attackInPreview(1, 10);
        return;
      }

      socketRef.current.send(MessageType.ATTACK_REQUEST, {
        skillId: SKILLS_CONFIG.basicAttack.skillId,
        direction,
        inputSequence: authorityRef.current.issue(SKILLS_CONFIG.basicAttack.skillId),
      });
    },
    [attackInPreview, attackReadyAt, effectIdRef, effectsRef, facingRef, localPlayerIdRef, monstersRef, playersRef, runModeRef, socketRef]
  );

  const castSwordsRain = useCallback(() => {
    if (runModeRef.current === 'online' && !socketRef.current.isOpen()) return;
    const now = performance.now();
    if (now < swordsRainReadyAt) return;
    const self = playersRef.current[localPlayerIdRef.current];
    if (!self) return;

    setSwordsRainReadyAt(now + SWORDS_RAIN_CD_MS);
    wuxiaAudio.playSwordsRain();
    pushFeelSignal(effectsRef.current, 'small');
    effectsRef.current.attackLungeByPlayer[self.playerId] = { startedAt: now, direction: facingRef.current };

    const range = SKILLS_CONFIG.swordsRain.rangeTiles;
    const nearest = findAttackTarget(self, monstersRef.current, range);

    const tx = nearest ? nearest.x : self.x + (facingRef.current === Direction.LEFT ? -2 : 2);
    const ty = nearest ? nearest.y : self.y;
    for (let i = 0; i < 8; i++) {
      effectsRef.current.projectiles.push({
        id: effectIdRef.current++,
        startX: self.x + (Math.random() - 0.5) * 0.45,
        startY: self.y + (Math.random() - 0.5) * 0.45,
        targetX: tx + (Math.random() - 0.5) * 0.35,
        targetY: ty + (Math.random() - 0.5) * 0.35,
        arcOffset: (i - 3.5) * 14,
        startedAt: now + i * 26,
        durationMs: 320,
      });
    }

    if (runModeRef.current === 'preview') {
      attackInPreview(range, 18);
      return;
    }

    socketRef.current.send(MessageType.ATTACK_REQUEST, {
      skillId: SKILLS_CONFIG.swordsRain.skillId,
      direction: facingRef.current,
      inputSequence: authorityRef.current.issue(SKILLS_CONFIG.swordsRain.skillId),
    });
  }, [attackInPreview, effectIdRef, effectsRef, facingRef, localPlayerIdRef, monstersRef, playersRef, runModeRef, socketRef, swordsRainReadyAt]);

  const castDash = useCallback(() => {
    if (runModeRef.current === 'online' && !socketRef.current.isOpen()) return;
    const now = performance.now();
    if (now < dashReadyAt) return;
    const self = playersRef.current[localPlayerIdRef.current];
    if (!self) return;

    setDashReadyAt(now + DASH_CD_MS);
    wuxiaAudio.playDash();
    const dir = facingRef.current;
    const facingLeft = dir === Direction.LEFT || dir === Direction.UP;
    for (let i = 0; i < 3; i++) {
      effectsRef.current.afterimages.push({
        id: effectIdRef.current++,
        wx: self.x,
        wy: self.y,
        facingLeft,
        startedAt: now + i * 45,
        durationMs: 420,
      });
    }
    queueDash(dir);
    pushLog('combat', `施展【${SKILLS_CONFIG.dash.name}】，身化残影疾掠两步`);
  }, [dashReadyAt, effectIdRef, effectsRef, facingRef, localPlayerIdRef, playersRef, pushLog, queueDash, runModeRef, socketRef]);

  const castSwordFlight = useCallback(() => {
    const now = performance.now();
    if (now < flightReadyAt) return;
    setFlightReadyAt(now + FLIGHT_CD_MS);
    effectsRef.current.flySwordUntil = now + FLIGHT_DURATION_MS;
    wuxiaAudio.playFlight();
    const self = playersRef.current[localPlayerIdRef.current];
    if (self) {
      spawnFloatingText(effectsRef.current, effectIdRef.current++, self.x, self.y + 0.9, '御剑穿云！', '#7fffe0', 1.15, 1200);
    }
    pushLog('system', `催动【${SKILLS_CONFIG.swordFlight.name}】，穿云破雾疾行 5 秒`);
  }, [effectIdRef, effectsRef, flightReadyAt, localPlayerIdRef, playersRef, pushLog]);

  return {
    attackReadyAt, attackCooldownMs: BASIC_ATTACK_CD_MS,
    swordsRainReadyAt, swordsRainCooldownMs: SWORDS_RAIN_CD_MS,
    dashReadyAt, dashCooldownMs: DASH_CD_MS,
    flightReadyAt, flightCooldownMs: FLIGHT_CD_MS,
    sendAttack, castSwordsRain, castDash, castSwordFlight,
    settleAttackResponse: authorityRef.current.settle.bind(authorityRef.current),
    resetAttackAuthority: authorityRef.current.reset.bind(authorityRef.current),
    clearAttackAuthority: authorityRef.current.clearPending.bind(authorityRef.current),
  };
}
