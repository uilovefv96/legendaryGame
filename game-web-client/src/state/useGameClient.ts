import { useCallback, useEffect, useRef, useState } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { SKILLS_CONFIG, TOWN_MAP_CONFIG } from '../data/gameData';
import { GameSocketClient, type DecodedGameMessage } from '../network/GameSocketClient';
import { MessageType } from '../protocol/frameCodec';
import {
  Direction,
  ErrorCode,
  formatErrorCode,
  type AttackResponseMsg,
  type DirectionCode,
  type EnterSceneResponseMsg,
  type EntityRemovedEventMsg,
  type LoginResponseMsg,
  type MonsterDamagedEventMsg,
  type MonsterRemovedEventMsg,
  type MoveResponseMsg,
  type PlayerPositionSnapshotMsg,
  type RewardEventMsg,
  type SceneSnapshotMsg,
} from '../protocol/protoMessages';
import {
  createEmptyEffects,
  nowTimeLabel,
  pushFeelSignal,
  spawnFloatingText,
  spawnHitSparks,
} from './effectsHelper';
import {
  getRealmInfo,
  type CombatLogEntry,
  type ConnectionPhase,
  type MonsterEntity,
  type PlayerEntity,
  type VisualEffectsState,
} from './gameTypes';
import { findPathDirections } from './pathfinding';

const HEARTBEAT_INTERVAL_MS = 10_000;
const BASIC_ATTACK_CD_MS = SKILLS_CONFIG.basicAttack.cooldownMs;
const SWORDS_RAIN_CD_MS = SKILLS_CONFIG.swordsRain.cooldownMs;
const DASH_CD_MS = SKILLS_CONFIG.dash.cooldownMs;
const FLIGHT_CD_MS = SKILLS_CONFIG.swordFlight.cooldownMs;
const FLIGHT_DURATION_MS = SKILLS_CONFIG.swordFlight.durationMs;
const DEFAULT_SCENE_ID = TOWN_MAP_CONFIG.sceneId;

export function useGameClient() {
  const params = new URLSearchParams(window.location.search);
  const defaultAccount = import.meta.env.VITE_DEFAULT_ACCOUNT || 'qingfeng-01';
  const defaultWsUrl = import.meta.env.VITE_WS_URL || 'ws://127.0.0.1:9001/ws';
  const [phase, setPhase] = useState<ConnectionPhase>('idle');
  const [accountName, setAccountName] = useState(() => params.get('account') || defaultAccount);
  const [wsUrl, setWsUrl] = useState(() => params.get('ws') || defaultWsUrl);
  const [localPlayerId, setLocalPlayerId] = useState<string>('');
  const [sceneId, setSceneId] = useState<string>('');
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string>('');
  const [players, setPlayers] = useState<Record<string, PlayerEntity>>({});
  const [monsters, setMonsters] = useState<Record<string, MonsterEntity>>({});
  const [totalExp, setTotalExp] = useState<number>(0);
  const [totalGold, setTotalGold] = useState<number>(0);
  const [logs, setLogs] = useState<CombatLogEntry[]>([]);
  const [muted, setMuted] = useState<boolean>(() => wuxiaAudio.isMuted());
  const [attackReadyAt, setAttackReadyAt] = useState<number>(0);
  const [swordsRainReadyAt, setSwordsRainReadyAt] = useState<number>(0);
  const [dashReadyAt, setDashReadyAt] = useState<number>(0);
  const [flightReadyAt, setFlightReadyAt] = useState<number>(0);

  const socketRef = useRef<GameSocketClient>(new GameSocketClient());
  const localPlayerIdRef = useRef<string>('');
  const playersRef = useRef<Record<string, PlayerEntity>>({});
  const monstersRef = useRef<Record<string, MonsterEntity>>({});
  const facingRef = useRef<DirectionCode>(Direction.RIGHT);
  const moveSeqRef = useRef<number>(0);
  const attackSeqRef = useRef<number>(0);
  const sceneEnteredRef = useRef<boolean>(false);
  const heartbeatTimerRef = useRef<number | null>(null);
  const lastHeartbeatSentAtRef = useRef<number>(0);
  const pathQueueRef = useRef<DirectionCode[]>([]);
  const pathTimerRef = useRef<number | null>(null);
  const logIdRef = useRef<number>(1);
  const effectIdRef = useRef<number>(1);
  const prevRealmIndexRef = useRef<number>(0);
  const effectsRef = useRef<VisualEffectsState>(createEmptyEffects());

  const pushLog = useCallback((kind: CombatLogEntry['kind'], text: string) => {
    const entry: CombatLogEntry = {
      id: logIdRef.current++,
      time: nowTimeLabel(),
      kind,
      text,
    };
    setLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(wuxiaAudio.toggleMute());
  }, []);

  const stopHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const clearWalkPath = useCallback(() => {
    pathQueueRef.current = [];
    if (pathTimerRef.current !== null) {
      window.clearTimeout(pathTimerRef.current);
      pathTimerRef.current = null;
    }
  }, []);

  const sendHeartbeat = useCallback(() => {
    if (!socketRef.current.isOpen()) return;
    lastHeartbeatSentAtRef.current = performance.now();
    socketRef.current.send(MessageType.HEARTBEAT_REQUEST, {
      clientTimeMillis: Date.now(),
    });
  }, []);

  const applyPlayerPosition = useCallback((snap: PlayerPositionSnapshotMsg) => {
    setPlayers((prev) => {
      const existing = prev[snap.playerId];
      // 按服务端 inputSequence 拒绝旧快照，防止响应与广播乱序回退坐标
      if (existing && snap.lastInputSequence < existing.lastInputSequence) {
        return prev;
      }
      let facing: DirectionCode = existing?.facing ?? Direction.RIGHT;
      if (existing) {
        if (snap.x > existing.x) facing = Direction.RIGHT;
        else if (snap.x < existing.x) facing = Direction.LEFT;
        else if (snap.y > existing.y) facing = Direction.UP;
        else if (snap.y < existing.y) facing = Direction.DOWN;
      }
      const next = {
        ...prev,
        [snap.playerId]: {
          playerId: snap.playerId,
          x: snap.x,
          y: snap.y,
          lastInputSequence: snap.lastInputSequence,
          facing,
        },
      };
      playersRef.current = next;
      return next;
    });
  }, []);

  const handleMessage = useCallback(
    (msg: DecodedGameMessage) => {
      switch (msg.type) {
        case MessageType.LOGIN_RESPONSE: {
          const res = msg.body as LoginResponseMsg;
          if (res.errorCode !== ErrorCode.OK) {
            const err = `登录失败：${formatErrorCode(res.errorCode)}`;
            setErrorText(err);
            pushLog('error', err);
            stopHeartbeat();
            socketRef.current.close();
            setPhase('disconnected');
            return;
          }
          localPlayerIdRef.current = res.playerId;
          setLocalPlayerId(res.playerId);
          setPhase('entering');
          pushLog('system', `认证通过，角色编号 ${res.playerId}`);
          sendHeartbeat();
          stopHeartbeat();
          heartbeatTimerRef.current = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
          break;
        }

        case MessageType.HEARTBEAT_RESPONSE: {
          if (lastHeartbeatSentAtRef.current > 0) {
            setPingMs(Math.max(1, Math.round(performance.now() - lastHeartbeatSentAtRef.current)));
          }
          if (!sceneEnteredRef.current) {
            sceneEnteredRef.current = true;
            socketRef.current.send(MessageType.ENTER_SCENE_REQUEST, { sceneId: DEFAULT_SCENE_ID });
          }
          break;
        }

        case MessageType.ENTER_SCENE_RESPONSE: {
          const res = msg.body as EnterSceneResponseMsg;
          if (res.errorCode !== ErrorCode.OK) {
            sceneEnteredRef.current = false;
            const err = `进入场景失败：${formatErrorCode(res.errorCode)}`;
            setErrorText(err);
            pushLog('error', err);
          }
          break;
        }

        case MessageType.SCENE_SNAPSHOT: {
          const snap = msg.body as SceneSnapshotMsg;
          const wasInScene = Object.keys(playersRef.current).length > 0;
          setSceneId(snap.sceneId);
          const nextPlayers: Record<string, PlayerEntity> = {};
          for (const p of snap.players) {
            const old = playersRef.current[p.playerId];
            nextPlayers[p.playerId] = {
              playerId: p.playerId,
              x: p.x,
              y: p.y,
              lastInputSequence: Math.max(p.lastInputSequence, old?.lastInputSequence ?? 0),
              facing: old?.facing ?? Direction.RIGHT,
            };
          }
          playersRef.current = nextPlayers;
          setPlayers(nextPlayers);

          const self = nextPlayers[localPlayerIdRef.current];
          if (self) {
            moveSeqRef.current = Math.max(moveSeqRef.current, self.lastInputSequence);
          }

          const nextMonsters: Record<string, MonsterEntity> = {};
          for (const m of snap.monsters) {
            const prevMax = monstersRef.current[m.monsterId]?.maxHealth ?? m.health;
            nextMonsters[m.monsterId] = {
              monsterId: m.monsterId,
              x: m.x,
              y: m.y,
              health: m.health,
              maxHealth: Math.max(prevMax, m.health),
            };
          }
          monstersRef.current = nextMonsters;
          setMonsters(nextMonsters);
          setPhase('in_scene');
          setErrorText('');

          pushLog(
            'system',
            wasInScene
              ? `古镇恶客已重新现身，场上存活 ${snap.monsters.length} 名`
              : `已步入【${TOWN_MAP_CONFIG.name} · ${snap.sceneId}】，同城侠客 ${snap.players.length} 人、江湖恶客 ${snap.monsters.length} 名`
          );
          break;
        }

        case MessageType.PLAYER_POSITION_SNAPSHOT:
          applyPlayerPosition(msg.body as PlayerPositionSnapshotMsg);
          break;

        case MessageType.MOVE_RESPONSE: {
          const res = msg.body as MoveResponseMsg;
          if (res.errorCode !== ErrorCode.OK) {
            clearWalkPath();
            return;
          }
          if (localPlayerIdRef.current) {
            applyPlayerPosition({
              playerId: localPlayerIdRef.current,
              x: res.x,
              y: res.y,
              lastInputSequence: res.inputSequence,
            });
          }
          break;
        }

        case MessageType.ENTITY_REMOVED_EVENT: {
          const ev = msg.body as EntityRemovedEventMsg;
          setPlayers((prev) => {
            if (!prev[ev.playerId]) return prev;
            const next = { ...prev };
            delete next[ev.playerId];
            playersRef.current = next;
            return next;
          });
          pushLog('system', `侠客 ${ev.playerId} 离开了${TOWN_MAP_CONFIG.name}`);
          break;
        }

        case MessageType.ATTACK_RESPONSE: {
          const res = msg.body as AttackResponseMsg;
          if (res.errorCode !== ErrorCode.OK) {
            const tip = formatErrorCode(res.errorCode);
            pushLog('error', `出招未中：${tip}`);
            const self = playersRef.current[localPlayerIdRef.current];
            if (self) {
              spawnFloatingText(effectsRef.current, effectIdRef.current++, self.x, self.y + 0.55, tip, '#d4a373', 0.82, 750);
            }
            return;
          }
          const skillName =
            res.skillId === SKILLS_CONFIG.swordsRain.skillId
              ? SKILLS_CONFIG.swordsRain.name
              : SKILLS_CONFIG.basicAttack.name;
          pushLog('combat', `${skillName}命中 ${res.targetId}，造成 ${res.damage} 点剑伤（剩余气血 ${res.targetHealth}）`);
          break;
        }

        case MessageType.MONSTER_DAMAGED_EVENT: {
          const ev = msg.body as MonsterDamagedEventMsg;
          const target = monstersRef.current[ev.monsterId];
          if (target) {
            const heavy = ev.damage >= 15;
            effectsRef.current.hitFlashByMonster[ev.monsterId] = performance.now() + 180;
            spawnFloatingText(
              effectsRef.current,
              effectIdRef.current++,
              target.x,
              target.y + 0.45,
              heavy ? `暴击 -${ev.damage}` : `-${ev.damage}`,
              heavy ? '#ffd166' : '#ff6b4a',
              heavy ? 1.32 : 1.15,
              920
            );
            spawnHitSparks(effectsRef.current, target.x, target.y, heavy ? 22 : 14, '#8ef5d4');
            pushFeelSignal(effectsRef.current, heavy ? 'large' : 'medium');
            wuxiaAudio.playHit(heavy);
          }
          setMonsters((prev) => {
            const current = prev[ev.monsterId];
            if (!current) return prev;
            const next = { ...prev, [ev.monsterId]: { ...current, health: ev.health } };
            monstersRef.current = next;
            return next;
          });
          break;
        }

        case MessageType.MONSTER_REMOVED_EVENT: {
          const ev = msg.body as MonsterRemovedEventMsg;
          const target = monstersRef.current[ev.monsterId];
          if (target) {
            spawnHitSparks(effectsRef.current, target.x, target.y, 28, '#8ef5d4');
            spawnFloatingText(effectsRef.current, effectIdRef.current++, target.x, target.y + 0.7, '破敌！', '#ffe082', 1.3, 1300);
            pushFeelSignal(effectsRef.current, 'kill');
            wuxiaAudio.playKill();
          }
          setMonsters((prev) => {
            if (!prev[ev.monsterId]) return prev;
            const next = { ...prev };
            delete next[ev.monsterId];
            monstersRef.current = next;
            return next;
          });
          pushLog('combat', `恶客 ${ev.monsterId} 已被击退（6 秒后将有新恶客现身）`);
          break;
        }

        case MessageType.REWARD_EVENT: {
          const ev = msg.body as RewardEventMsg;
          setTotalExp((prev) => {
            const nextExp = prev + ev.experience;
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
          setTotalGold((v) => v + ev.gold);
          const self = playersRef.current[localPlayerIdRef.current];
          if (self) {
            spawnFloatingText(
              effectsRef.current,
              effectIdRef.current++,
              self.x,
              self.y + 0.85,
              `+${ev.experience} 历练  +${ev.gold} 银两`,
              '#ffd670',
              1.08,
              1500
            );
          }
          pushLog('reward', `江湖赏格：历练 +${ev.experience}，银两 +${ev.gold}`);
          break;
        }
      }
    },
    [applyPlayerPosition, clearWalkPath, pushLog, sendHeartbeat, stopHeartbeat]
  );

  const connect = useCallback(
    (requestedAccount: string, requestedUrl: string) => {
      const cleanAccount = requestedAccount.trim();
      const cleanUrl = requestedUrl.trim();
      if (!cleanAccount) {
        setErrorText('请输入江湖名号');
        return;
      }
      if (!cleanUrl.startsWith('ws://') && !cleanUrl.startsWith('wss://')) {
        setErrorText('WebSocket 地址必须以 ws:// 或 wss:// 开头');
        return;
      }

      clearWalkPath();
      setAccountName(cleanAccount);
      setWsUrl(cleanUrl);
      setErrorText('');
      setPhase('connecting');
      setPingMs(null);
      sceneEnteredRef.current = false;
      localPlayerIdRef.current = '';
      setLocalPlayerId('');
      setPlayers({});
      playersRef.current = {};
      setMonsters({});
      monstersRef.current = {};
      effectsRef.current = createEmptyEffects();

      pushLog('system', `正在连接 ${cleanUrl} ...`);
      socketRef.current.connect(cleanUrl, {
        onOpen: () => {
          setPhase('authenticating');
          socketRef.current.send(MessageType.LOGIN_REQUEST, {
            accountName: cleanAccount,
            clientVersion: '0.2.0-web',
          });
        },
        onMessage: handleMessage,
        onError: (message) => {
          setErrorText(message);
          pushLog('error', message);
        },
        onClose: (reason) => {
          stopHeartbeat();
          clearWalkPath();
          setPhase('disconnected');
          setErrorText((prev) => prev || reason);
          pushLog('error', `连接中断：${reason}`);
        },
      });
    },
    [clearWalkPath, handleMessage, pushLog, stopHeartbeat]
  );

  const disconnect = useCallback(() => {
    stopHeartbeat();
    clearWalkPath();
    socketRef.current.close();
    sceneEnteredRef.current = false;
    setPhase('idle');
    setErrorText('');
    setPingMs(null);
    setPlayers({});
    playersRef.current = {};
    setMonsters({});
    monstersRef.current = {};
    pushLog('system', '已主动退隐江湖');
  }, [clearWalkPath, pushLog, stopHeartbeat]);

  const sendMoveStep = useCallback((direction: DirectionCode) => {
    if (!socketRef.current.isOpen()) return;
    facingRef.current = direction;
    moveSeqRef.current += 1;
    wuxiaAudio.playStep();
    socketRef.current.send(MessageType.MOVE_REQUEST, {
      direction,
      inputSequence: moveSeqRef.current,
    });
  }, []);

  const sendMove = useCallback(
    (direction: DirectionCode) => {
      clearWalkPath();
      sendMoveStep(direction);
    },
    [clearWalkPath, sendMoveStep]
  );

  const pumpWalkQueue = useCallback(() => {
    pathTimerRef.current = null;
    if (pathQueueRef.current.length === 0) return;
    const nextDir = pathQueueRef.current.shift()!;
    sendMoveStep(nextDir);
    if (pathQueueRef.current.length > 0) {
      const flying = performance.now() < effectsRef.current.flySwordUntil;
      pathTimerRef.current = window.setTimeout(pumpWalkQueue, flying ? 78 : 122);
    }
  }, [sendMoveStep]);

  const walkToGrid = useCallback(
    (targetX: number, targetY: number, showRipple = true) => {
      const self = playersRef.current[localPlayerIdRef.current];
      if (!self || !socketRef.current.isOpen()) return;
      if (showRipple) {
        effectsRef.current.clickRipples.push({
          id: effectIdRef.current++,
          wx: targetX,
          wy: targetY,
          startedAt: performance.now(),
          durationMs: 520,
        });
      }
      const steps = findPathDirections(self.x, self.y, targetX, targetY);
      if (steps.length === 0) return;
      clearWalkPath();
      pathQueueRef.current = steps;
      pumpWalkQueue();
    },
    [clearWalkPath, pumpWalkQueue]
  );

  const sendAttack = useCallback(
    (explicitDirection?: DirectionCode) => {
      if (!socketRef.current.isOpen()) return;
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
      attackSeqRef.current += 1;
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

      socketRef.current.send(MessageType.ATTACK_REQUEST, {
        skillId: SKILLS_CONFIG.basicAttack.skillId,
        direction,
        inputSequence: attackSeqRef.current,
      });
    },
    [attackReadyAt]
  );

  /** 技能 2：万剑归宗（服务端权威伤害与范围裁决） */
  const castSwordsRain = useCallback(() => {
    if (!socketRef.current.isOpen()) return;
    const now = performance.now();
    if (now < swordsRainReadyAt) return;
    const self = playersRef.current[localPlayerIdRef.current];
    if (!self) return;

    setSwordsRainReadyAt(now + SWORDS_RAIN_CD_MS);
    attackSeqRef.current += 1;
    wuxiaAudio.playSwordsRain();
    pushFeelSignal(effectsRef.current, 'small');
    effectsRef.current.attackLungeByPlayer[self.playerId] = {
      startedAt: now,
      direction: facingRef.current,
    };

    const range = SKILLS_CONFIG.swordsRain.rangeTiles;
    const nearest = Object.values(monstersRef.current)
      .filter((m) => Math.max(Math.abs(m.x - self.x), Math.abs(m.y - self.y)) <= range)
      .sort(
        (a, b) =>
          Math.abs(a.x - self.x) + Math.abs(a.y - self.y) - (Math.abs(b.x - self.x) + Math.abs(b.y - self.y))
      )[0];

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

    socketRef.current.send(MessageType.ATTACK_REQUEST, {
      skillId: SKILLS_CONFIG.swordsRain.skillId,
      direction: facingRef.current,
      inputSequence: attackSeqRef.current,
    });
  }, [swordsRainReadyAt]);

  /** 技能 3：踏雪无痕（复用服务端权威两步移动 + 表现层青影残像） */
  const castDash = useCallback(() => {
    if (!socketRef.current.isOpen()) return;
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
    clearWalkPath();
    pathQueueRef.current = [dir, dir];
    pumpWalkQueue();
    pushLog('combat', `施展【${SKILLS_CONFIG.dash.name}】，身化残影疾掠两步`);
  }, [clearWalkPath, dashReadyAt, pumpWalkQueue, pushLog]);

  /** 技能 4：御剑凌空（纯表现层浮空姿态与寻路步频视觉加速） */
  const castSwordFlight = useCallback(() => {
    const now = performance.now();
    if (now < flightReadyAt) return;
    setFlightReadyAt(now + FLIGHT_CD_MS);
    effectsRef.current.flySwordUntil = now + FLIGHT_DURATION_MS;
    wuxiaAudio.playFlight();
    const self = playersRef.current[localPlayerIdRef.current];
    if (self) {
      spawnFloatingText(effectsRef.current, effectIdRef.current++, self.x, self.y + 0.9, '御剑凌空！', '#7fffe0', 1.12, 1100);
    }
    pushLog('system', `催动【${SKILLS_CONFIG.swordFlight.name}】，踩剑疾行 5 秒`);
  }, [flightReadyAt, pushLog]);

  useEffect(() => {
    return () => {
      stopHeartbeat();
      clearWalkPath();
      socketRef.current.close();
    };
  }, [clearWalkPath, stopHeartbeat]);

  return {
    phase,
    accountName,
    wsUrl,
    localPlayerId,
    sceneId,
    pingMs,
    errorText,
    players,
    monsters,
    totalExp,
    totalGold,
    logs,
    muted,
    attackReadyAt,
    attackCooldownMs: BASIC_ATTACK_CD_MS,
    swordsRainReadyAt,
    swordsRainCooldownMs: SWORDS_RAIN_CD_MS,
    dashReadyAt,
    dashCooldownMs: DASH_CD_MS,
    flightReadyAt,
    flightCooldownMs: FLIGHT_CD_MS,
    effectsRef,
    connect,
    disconnect,
    toggleMute,
    sendMove,
    walkToGrid,
    sendAttack,
    castSwordsRain,
    castDash,
    castSwordFlight,
  };
}
