import { useCallback, useEffect, useRef, useState } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { TOWN_MAP_CONFIG } from '../data/gameData';
import { GameSocketClient, type DecodedGameMessage } from '../network/GameSocketClient';
import { MessageType } from '../protocol/frameCodec';
import { Direction, type DirectionCode, type PlayerPositionSnapshotMsg } from '../protocol/protoMessages';
import { createEmptyEffects } from './effectsHelper';
import type { ClientRunMode, ConnectionPhase, MonsterEntity, PlayerEntity, VisualEffectsState } from './gameTypes';
import { createPreviewMonsters } from './previewInventory';
import { stepPreviewMonsters } from './previewSandbox';
import { handleProtocolMessage, mergePlayerPositionSnapshot } from './protocolHandler';
import { useClientCombat } from './useClientCombat';
import { useClientMovement } from './useClientMovement';
import { useClientProgression } from './useClientProgression';

const HEARTBEAT_INTERVAL_MS = 10_000;

export function useGameClient() {
  const params = new URLSearchParams(window.location.search);
  const defaultAccount = import.meta.env.VITE_DEFAULT_ACCOUNT || 'qingfeng-01';
  const defaultWsUrl = import.meta.env.VITE_WS_URL || 'ws://127.0.0.1:9001/ws';

  const [runMode, setRunMode] = useState<ClientRunMode>('online');
  const [phase, setPhase] = useState<ConnectionPhase>('idle');
  const [accountName, setAccountName] = useState(() => params.get('account') || defaultAccount);
  const [wsUrl, setWsUrl] = useState(() => params.get('ws') || defaultWsUrl);
  const [localPlayerId, setLocalPlayerId] = useState<string>('');
  const [sceneId, setSceneId] = useState<string>('');
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string>('');
  const [players, setPlayers] = useState<Record<string, PlayerEntity>>({});
  const [monsters, setMonsters] = useState<Record<string, MonsterEntity>>({});

  const runModeRef = useRef<ClientRunMode>('online');
  const socketRef = useRef<GameSocketClient>(new GameSocketClient());
  const localPlayerIdRef = useRef<string>('');
  const playersRef = useRef<Record<string, PlayerEntity>>({});
  const monstersRef = useRef<Record<string, MonsterEntity>>({});
  const facingRef = useRef<DirectionCode>(Direction.RIGHT);
  const moveSeqRef = useRef<number>(0);
  const sceneEnteredRef = useRef<boolean>(false);
  const heartbeatTimerRef = useRef<number | null>(null);
  const respawnTimerRef = useRef<number | null>(null);
  const lastHeartbeatSentAtRef = useRef<number>(0);
  const patrolTimerRef = useRef<number | null>(null);
  const effectIdRef = useRef<number>(1);
  const effectsRef = useRef<VisualEffectsState>(createEmptyEffects());

  const {
    groundLoot, setGroundLoot, inventory, totalExp, totalGold, logs, muted,
    pushLog, toggleMute, pickupLoot, equipFromBag, unequipItem, spawnPreviewLoot, grantExpAndGold,
  } = useClientProgression(localPlayerIdRef, playersRef, effectsRef, effectIdRef);

  const stopTimers = useCallback(() => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (respawnTimerRef.current !== null) {
      window.clearTimeout(respawnTimerRef.current);
      respawnTimerRef.current = null;
    }
    if (patrolTimerRef.current !== null) {
      window.clearInterval(patrolTimerRef.current);
      patrolTimerRef.current = null;
    }
  }, []);

  // 保留函数式更新时机：状态接受这次更新时才同步读取用的 ref。
  const updatePlayers = useCallback((update: (prev: typeof players) => typeof players) => {
    setPlayers((prev) => {
      const next = update(prev);
      if (next !== prev) playersRef.current = next;
      return next;
    });
  }, []);

  const applyPlayerPosition = useCallback((snap: PlayerPositionSnapshotMsg) => {
    updatePlayers((prev) => mergePlayerPositionSnapshot(prev, snap));
  }, [updatePlayers]);

  const { clearWalkPath, sendMove, stepFreeMovement, walkToGrid, queueDash } = useClientMovement({
    runModeRef, socketRef, localPlayerIdRef, playersRef, facingRef, moveSeqRef,
    effectsRef, effectIdRef, setPlayers, applyPlayerPosition,
  });
  const {
    attackReadyAt, attackCooldownMs, swordsRainReadyAt, swordsRainCooldownMs,
    dashReadyAt, dashCooldownMs, flightReadyAt, flightCooldownMs,
    sendAttack, castSwordsRain, castDash, castSwordFlight,
  } = useClientCombat({
    runModeRef, socketRef, localPlayerIdRef, playersRef, monstersRef, facingRef,
    respawnTimerRef, effectsRef, effectIdRef, setMonsters, queueDash, grantExpAndGold, pushLog, spawnPreviewLoot,
  });

  const sendHeartbeat = useCallback(() => {
    if (!socketRef.current.isOpen()) return;
    lastHeartbeatSentAtRef.current = performance.now();
    socketRef.current.send(MessageType.HEARTBEAT_REQUEST, { clientTimeMillis: Date.now() });
  }, []);

  const handleMessage = useCallback((msg: DecodedGameMessage) => {
    handleProtocolMessage(msg, {
      getLocalPlayerId: () => localPlayerIdRef.current,
      setLocalPlayerId: (id) => {
        localPlayerIdRef.current = id;
        setLocalPlayerId(id);
      },
      getPlayers: () => playersRef.current,
      replacePlayers: (next) => {
        playersRef.current = next;
        setPlayers(next);
      },
      updatePlayers,
      getMonsters: () => monstersRef.current,
      replaceMonsters: (next) => {
        monstersRef.current = next;
        setMonsters(next);
      },
      updateMonsters: (update) => setMonsters((prev) => {
        const next = update(prev);
        if (next !== prev) monstersRef.current = next;
        return next;
      }),
      advanceMoveSequence: (sequence) => {
        moveSeqRef.current = Math.max(moveSeqRef.current, sequence);
      },
      setSceneId,
      setPhase,
      setErrorText,
      startHeartbeat: () => {
        sendHeartbeat();
        stopTimers();
        heartbeatTimerRef.current = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
      },
      onHeartbeatResponse: () => {
        if (lastHeartbeatSentAtRef.current > 0) {
          setPingMs(Math.max(1, Math.round(performance.now() - lastHeartbeatSentAtRef.current)));
        }
        if (!sceneEnteredRef.current) {
          sceneEnteredRef.current = true;
          socketRef.current.send(MessageType.ENTER_SCENE_REQUEST, { sceneId: TOWN_MAP_CONFIG.sceneId });
        }
      },
      closeAfterLoginFailure: () => {
        stopTimers();
        socketRef.current.close();
      },
      allowSceneEntryRetry: () => { sceneEnteredRef.current = false; },
      clearWalkPath,
      pushLog,
      getEffects: () => effectsRef.current,
      nextEffectId: () => effectIdRef.current++,
      playHit: (heavy) => wuxiaAudio.playHit(heavy),
      playKill: () => wuxiaAudio.playKill(),
      spawnPreviewLoot,
      grantExpAndGold,
    });
  }, [clearWalkPath, grantExpAndGold, pushLog, sendHeartbeat, spawnPreviewLoot, stopTimers, updatePlayers]);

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

      runModeRef.current = 'online';
      setRunMode('online');
      clearWalkPath();
      stopTimers();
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
      setGroundLoot([]);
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
          stopTimers();
          clearWalkPath();
          setPhase('disconnected');
          setErrorText((prev) => prev || reason);
          pushLog('error', `连接中断：${reason}`);
        },
      });
    },
    [clearWalkPath, handleMessage, pushLog, stopTimers]
  );

  /** 离线踏雪预览模式：无需启动 Java 服务端，即可直观验收 2.5D 场景、穿云御剑、战斗与装备面板。 */
  const enterPreview = useCallback(
    (requestedAccount: string) => {
      const cleanAccount = requestedAccount.trim() || defaultAccount;
      stopTimers();
      clearWalkPath();
      socketRef.current.close();
      runModeRef.current = 'preview';
      setRunMode('preview');
      setAccountName(cleanAccount);
      setErrorText('');
      setPingMs(0);
      setSceneId('preview-snow-town');
      localPlayerIdRef.current = cleanAccount;
      setLocalPlayerId(cleanAccount);

      const initialPlayers: Record<string, PlayerEntity> = {
        [cleanAccount]: {
          playerId: cleanAccount,
          x: 0,
          y: 0,
          lastInputSequence: 0,
          facing: Direction.RIGHT,
        },
        '白衣剑客': {
          playerId: '白衣剑客',
          x: 1,
          y: 2,
          lastInputSequence: 0,
          facing: Direction.RIGHT,
        },
      };
      const initialMonsters = createPreviewMonsters();
      playersRef.current = initialPlayers;
      monstersRef.current = initialMonsters;
      setPlayers(initialPlayers);
      setMonsters(initialMonsters);
      setGroundLoot([]);
      effectsRef.current = createEmptyEffects();
      setPhase('in_scene');

      // 离线预览每 120ms 更新巡逻与警戒追击，联机怪物位置由服务端同步。
      patrolTimerRef.current = window.setInterval(() => {
        if (runModeRef.current !== 'preview') return;
        const self = playersRef.current[localPlayerIdRef.current];
        const t = performance.now() / 1000;
        setMonsters((prev) => {
          const next = stepPreviewMonsters(prev, self, t);
          if (next !== prev) monstersRef.current = next;
          return next;
        });
      }, 120);

      pushLog('system', `已进入【大世界自由漫游】：WASD 8 方向丝滑奔跑，按 4 御剑穿云，按 C/B 行囊，按 M 舆图`);
    },
    [clearWalkPath, defaultAccount, pushLog, stopTimers]
  );

  const disconnect = useCallback(() => {
    stopTimers();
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
    setGroundLoot([]);
    pushLog('system', '已主动退隐江湖');
  }, [clearWalkPath, pushLog, stopTimers]);

  useEffect(() => {
    return () => {
      stopTimers();
      clearWalkPath();
      socketRef.current.close();
    };
  }, [clearWalkPath, stopTimers]);

  return {
    runMode,
    phase,
    accountName,
    wsUrl,
    localPlayerId,
    sceneId,
    pingMs,
    errorText,
    players,
    monsters,
    groundLoot,
    inventory,
    totalExp,
    totalGold,
    logs,
    muted,
    attackReadyAt,
    attackCooldownMs,
    swordsRainReadyAt,
    swordsRainCooldownMs,
    dashReadyAt,
    dashCooldownMs,
    flightReadyAt,
    flightCooldownMs,
    effectsRef,
    connect,
    enterPreview,
    disconnect,
    toggleMute,
    pickupLoot,
    equipFromBag,
    unequipItem,
    sendMove,
    stepFreeMovement,
    walkToGrid,
    sendAttack,
    castSwordsRain,
    castDash,
    castSwordFlight,
  };
}
