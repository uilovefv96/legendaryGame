import { SKILLS_CONFIG, TOWN_MAP_CONFIG } from '../data/gameData';
import type { DecodedGameMessage } from '../network/GameSocketClient';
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
import { pushFeelSignal, spawnFloatingText, spawnHitSparks } from './effectsHelper';
import type { CombatLogEntry, ConnectionPhase, MonsterEntity, PlayerEntity, VisualEffectsState } from './gameTypes';

type Players = Record<string, PlayerEntity>;
type Monsters = Record<string, MonsterEntity>;

// 同序号的回包仍可更新坐标；只有严格更旧的快照才丢弃。
export function mergePlayerPositionSnapshot(prev: Players, snap: PlayerPositionSnapshotMsg): Players {
  const existing = prev[snap.playerId];
  if (existing && snap.lastInputSequence < existing.lastInputSequence) return prev;
  let facing: DirectionCode = existing?.facing ?? Direction.RIGHT;
  if (existing) {
    if (snap.x > existing.x) facing = Direction.RIGHT;
    else if (snap.x < existing.x) facing = Direction.LEFT;
    else if (snap.y > existing.y) facing = Direction.UP;
    else if (snap.y < existing.y) facing = Direction.DOWN;
  }
  return {
    ...prev,
    [snap.playerId]: {
      playerId: snap.playerId,
      x: snap.x,
      y: snap.y,
      lastInputSequence: snap.lastInputSequence,
      facing,
    },
  };
}

interface ProtocolCallbacks {
  getLocalPlayerId: () => string;
  setLocalPlayerId: (playerId: string) => void;
  getPlayers: () => Players;
  replacePlayers: (players: Players) => void;
  updatePlayers: (update: (previous: Players) => Players) => void;
  getMonsters: () => Monsters;
  replaceMonsters: (monsters: Monsters) => void;
  updateMonsters: (update: (previous: Monsters) => Monsters) => void;
  advanceMoveSequence: (sequence: number) => void;
  setSceneId: (sceneId: string) => void;
  setPhase: (phase: ConnectionPhase) => void;
  setErrorText: (error: string) => void;
  startHeartbeat: () => void;
  onHeartbeatResponse: () => void;
  closeAfterLoginFailure: () => void;
  allowSceneEntryRetry: () => void;
  clearWalkPath: () => void;
  pushLog: (kind: CombatLogEntry['kind'], text: string) => void;
  getEffects: () => VisualEffectsState;
  nextEffectId: () => number;
  playHit: (heavy: boolean) => void;
  playKill: () => void;
  spawnPreviewLoot: (x: number, y: number) => void;
  grantExpAndGold: (exp: number, gold: number) => void;
  cancelAttackPresentation: () => void;
  settleAttackResponse: (response: AttackResponseMsg) =>
    | { status: 'accepted'; skillId: number }
    | { status: 'rejected'; skillId: number }
    | { status: 'unknown' };
}

// 分发器只通过回调接入状态、连接和表现层，不持有 React 或 WebSocket 对象。
export function handleProtocolMessage(msg: DecodedGameMessage, callbacks: ProtocolCallbacks): void {
  const applyPlayerPosition = (snapshot: PlayerPositionSnapshotMsg) => {
    callbacks.updatePlayers((prev) => mergePlayerPositionSnapshot(prev, snapshot));
  };
  switch (msg.type) {
    case MessageType.LOGIN_RESPONSE: {
      const res = msg.body as LoginResponseMsg;
      if (res.errorCode !== ErrorCode.OK) {
        const err = `登录失败：${formatErrorCode(res.errorCode)}`;
        callbacks.setErrorText(err);
        callbacks.pushLog('error', err);
        callbacks.closeAfterLoginFailure();
        callbacks.setPhase('disconnected');
        return;
      }
      callbacks.setLocalPlayerId(res.playerId);
      callbacks.setPhase('entering');
      callbacks.pushLog('system', `认证通过，角色编号 ${res.playerId}`);
      callbacks.startHeartbeat();
      break;
    }
    case MessageType.HEARTBEAT_RESPONSE: {
      callbacks.onHeartbeatResponse();
      break;
    }
    case MessageType.ENTER_SCENE_RESPONSE: {
      const res = msg.body as EnterSceneResponseMsg;
      if (res.errorCode !== ErrorCode.OK) {
        callbacks.allowSceneEntryRetry();
        const err = `进入场景失败：${formatErrorCode(res.errorCode)}`;
        callbacks.setErrorText(err);
        callbacks.pushLog('error', err);
      }
      break;
    }
    case MessageType.SCENE_SNAPSHOT: {
      const snap = msg.body as SceneSnapshotMsg;
      const wasInScene = Object.keys(callbacks.getPlayers()).length > 0;
      callbacks.setSceneId(snap.sceneId);
      const nextPlayers: Record<string, PlayerEntity> = {};
      for (const p of snap.players) {
        const old = callbacks.getPlayers()[p.playerId];
        nextPlayers[p.playerId] = {
          playerId: p.playerId,
          x: p.x,
          y: p.y,
          lastInputSequence: Math.max(p.lastInputSequence, old?.lastInputSequence ?? 0),
          facing: old?.facing ?? Direction.RIGHT,
        };
      }
      callbacks.replacePlayers(nextPlayers);

      const self = nextPlayers[callbacks.getLocalPlayerId()];
      if (self) callbacks.advanceMoveSequence(self.lastInputSequence);

      const nextMonsters: Record<string, MonsterEntity> = {};
      for (const m of snap.monsters) {
        const prevMax = callbacks.getMonsters()[m.monsterId]?.maxHealth ?? m.health;
        nextMonsters[m.monsterId] = {
          monsterId: m.monsterId,
          x: m.x,
          y: m.y,
          health: m.health,
          maxHealth: Math.max(prevMax, m.health),
        };
      }
      callbacks.replaceMonsters(nextMonsters);
      callbacks.setPhase('in_scene');
      callbacks.setErrorText('');
      callbacks.pushLog(
        'system',
        wasInScene
          ? `古镇恶客已重新现身，场上存活 ${snap.monsters.length} 名`
          : `已步入【${TOWN_MAP_CONFIG.name} · ${snap.sceneId}】，同城侠客 ${snap.players.length} 人`
      );
      break;
    }
    case MessageType.PLAYER_POSITION_SNAPSHOT:
      applyPlayerPosition(msg.body as PlayerPositionSnapshotMsg);
      break;
    case MessageType.MOVE_RESPONSE: {
      const res = msg.body as MoveResponseMsg;
      if (res.errorCode !== ErrorCode.OK) {
        callbacks.clearWalkPath();
        return;
      }
      if (callbacks.getLocalPlayerId()) {
        applyPlayerPosition({
          playerId: callbacks.getLocalPlayerId(),
          x: res.x,
          y: res.y,
          lastInputSequence: res.inputSequence,
        });
      }
      break;
    }
    case MessageType.ENTITY_REMOVED_EVENT: {
      const ev = msg.body as EntityRemovedEventMsg;
      callbacks.updatePlayers((prev) => {
        if (!prev[ev.playerId]) return prev;
        const next = { ...prev };
        delete next[ev.playerId];
        return next;
      });
      callbacks.pushLog('system', `侠客 ${ev.playerId} 离开了${TOWN_MAP_CONFIG.name}`);
      break;
    }
    case MessageType.ATTACK_RESPONSE: {
      const res = msg.body as AttackResponseMsg;
      const settlement = callbacks.settleAttackResponse(res);
      // 旧连接或本地重置后到达的回包不能改变当前战斗状态。
      if (settlement.status === 'unknown') return;
      if (res.errorCode !== ErrorCode.OK) {
        callbacks.cancelAttackPresentation();
        const tip = formatErrorCode(res.errorCode);
        callbacks.pushLog('error', `出招未中：${tip}`);
        const self = callbacks.getPlayers()[callbacks.getLocalPlayerId()];
        if (self) {
          spawnFloatingText(callbacks.getEffects(), callbacks.nextEffectId(), self.x, self.y + 0.55, tip, '#d4a373', 0.82, 750);
        }
        return;
      }
      // 先用服务端回包校正生命值；MonsterDamagedEvent 随后负责统一的命中特效和
      // 移除事件。保留死亡实体到事件到达，避免回包与事件乱序时丢失击杀表现。
      callbacks.updateMonsters((prev) => {
        const target = prev[res.targetId];
        if (!target || res.targetDead) return prev;
        if (target.health === res.targetHealth) return prev;
        return { ...prev, [res.targetId]: { ...target, health: res.targetHealth } };
      });
      const skillName =
        res.skillId === SKILLS_CONFIG.swordsRain.skillId
          ? SKILLS_CONFIG.swordsRain.name
          : SKILLS_CONFIG.basicAttack.name;
      callbacks.pushLog('combat', `${skillName}命中 ${res.targetId}，造成 ${res.damage} 点剑伤（剩余气血 ${res.targetHealth}）`);
      break;
    }
    case MessageType.MONSTER_DAMAGED_EVENT: {
      const ev = msg.body as MonsterDamagedEventMsg;
      const target = callbacks.getMonsters()[ev.monsterId];
      if (target) {
        const heavy = ev.damage >= 15;
        callbacks.getEffects().hitFlashByMonster[ev.monsterId] = performance.now() + 180;
        spawnFloatingText(
          callbacks.getEffects(),
          callbacks.nextEffectId(),
          target.x,
          target.y + 0.45,
          heavy ? `暴击 -${ev.damage}` : `-${ev.damage}`,
          heavy ? '#ffd166' : '#ff6b4a',
          heavy ? 1.32 : 1.15,
          920
        );
        spawnHitSparks(callbacks.getEffects(), target.x, target.y, heavy ? 22 : 14, '#8ef5d4');
        pushFeelSignal(callbacks.getEffects(), heavy ? 'large' : 'medium');
        callbacks.playHit(heavy);
      }
      callbacks.updateMonsters((prev) => {
        const current = prev[ev.monsterId];
        if (!current) return prev;
        const next = { ...prev, [ev.monsterId]: { ...current, health: ev.health } };
        return next;
      });
      break;
    }
    case MessageType.MONSTER_REMOVED_EVENT: {
      const ev = msg.body as MonsterRemovedEventMsg;
      const target = callbacks.getMonsters()[ev.monsterId];
      if (target) {
        spawnHitSparks(callbacks.getEffects(), target.x, target.y, 28, '#8ef5d4');
        spawnFloatingText(callbacks.getEffects(), callbacks.nextEffectId(), target.x, target.y + 0.7, '破敌！', '#ffe082', 1.3, 1300);
        pushFeelSignal(callbacks.getEffects(), 'kill');
        callbacks.playKill();
        callbacks.spawnPreviewLoot(target.x, target.y);
      }
      callbacks.updateMonsters((prev) => {
        if (!prev[ev.monsterId]) return prev;
        const next = { ...prev };
        delete next[ev.monsterId];
        return next;
      });
      callbacks.pushLog('combat', `恶客 ${ev.monsterId} 已被击退（6 秒后将有新恶客现身）`);
      break;
    }
    case MessageType.REWARD_EVENT: {
      const ev = msg.body as RewardEventMsg;
      callbacks.grantExpAndGold(ev.experience, ev.gold);
      break;
    }
  }
}
