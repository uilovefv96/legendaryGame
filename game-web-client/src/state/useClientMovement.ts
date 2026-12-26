import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { wuxiaAudio } from '../audio/wuxiaAudio';
import { TOWN_MAP_CONFIG } from '../data/gameData';
import type { GameSocketClient } from '../network/GameSocketClient';
import { MessageType } from '../protocol/frameCodec';
import { Direction, type DirectionCode, type PlayerPositionSnapshotMsg } from '../protocol/protoMessages';
import type { ClientRunMode, PlayerEntity, VisualEffectsState } from './gameTypes';
import { streetPath, walkStreet, type StreetPoint } from './streetNavigation';
import { findPathDirections, isTownWalkable } from './pathfinding';
import { clampPreviewPoint, isPreviewWalkable, stepPreviewMovement } from './previewSandbox';

interface MovementContext {
  runModeRef: RefObject<ClientRunMode>;
  zoneIdRef: RefObject<string>;
  socketRef: RefObject<GameSocketClient>;
  localPlayerIdRef: RefObject<string>;
  playersRef: RefObject<Record<string, PlayerEntity>>;
  facingRef: RefObject<DirectionCode>;
  moveSeqRef: RefObject<number>;
  effectsRef: RefObject<VisualEffectsState>;
  effectIdRef: RefObject<number>;
  setPlayers: Dispatch<SetStateAction<Record<string, PlayerEntity>>>;
  applyPlayerPosition: (snapshot: PlayerPositionSnapshotMsg) => void;
}

export function useClientMovement({
  runModeRef, zoneIdRef, socketRef, localPlayerIdRef, playersRef, facingRef, moveSeqRef,
  effectsRef, effectIdRef, setPlayers, applyPlayerPosition,
}: MovementContext) {
  const streetRoute = useRef<StreetPoint[]>([]);
  const pathQueueRef = useRef<DirectionCode[]>([]);
  const pathTimerRef = useRef<number | null>(null);
  const freeTargetRef = useRef<{ x: number; y: number } | null>(null);

  const clearWalkPath = useCallback(() => {
    streetRoute.current = [];
    pathQueueRef.current = [];
    freeTargetRef.current = null;
    if (pathTimerRef.current !== null) {
      window.clearTimeout(pathTimerRef.current);
      pathTimerRef.current = null;
    }
  }, []);

  const sendMoveStep = useCallback((direction: DirectionCode) => {
    facingRef.current = direction;
    moveSeqRef.current += 1;
    wuxiaAudio.playStep();

    if (runModeRef.current === 'preview') {
      const self = playersRef.current[localPlayerIdRef.current];
      if (!self) return;
      const dx = direction === Direction.RIGHT ? 1 : direction === Direction.LEFT ? -1 : 0;
      const dy = direction === Direction.UP ? 1 : direction === Direction.DOWN ? -1 : 0;
      const nx = self.x + dx;
      const ny = self.y + dy;
      const flying = performance.now() < effectsRef.current.flySwordUntil;
      const withinBounds =
        nx >= TOWN_MAP_CONFIG.bounds.minX &&
        nx <= TOWN_MAP_CONFIG.bounds.maxX &&
        ny >= TOWN_MAP_CONFIG.bounds.minY &&
        ny <= TOWN_MAP_CONFIG.bounds.maxY;
      // 御剑凌空时可掠过溪水上空
      if (flying ? withinBounds : isTownWalkable(nx, ny)) {
        applyPlayerPosition({
          playerId: self.playerId,
          x: nx,
          y: ny,
          lastInputSequence: moveSeqRef.current,
        });
      }
      return;
    }

    if (!socketRef.current.isOpen()) return;
    socketRef.current.send(MessageType.MOVE_REQUEST, {
      direction,
      inputSequence: moveSeqRef.current,
    });
  }, [applyPlayerPosition, effectsRef, facingRef, localPlayerIdRef, moveSeqRef, playersRef, runModeRef, socketRef]);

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
      pathTimerRef.current = window.setTimeout(pumpWalkQueue, flying ? 135 : 220);
    }
  }, [effectsRef, sendMoveStep]);

  /** 大世界预览模式连续 8 方向自由移动（支持键盘按住与点地平滑直线奔跑）。 */
  const stepFreeMovement = useCallback((dirX: number, dirY: number, dtSec: number) => {
    if (runModeRef.current !== 'preview') return;
    const self = playersRef.current[localPlayerIdRef.current];
    if (!self) return;

    const flying = performance.now() < effectsRef.current.flySwordUntil;

    if (zoneIdRef.current === 'linchuan') {
      const next = walkStreet(self, streetRoute.current, dirX, dirY, dtSec);
      if (next.x !== self.x || next.y !== self.y) {
        const players = { ...playersRef.current, [self.playerId]: { ...self, ...next } };
        playersRef.current = players;
        setPlayers(players);
      }
      return;
    }
    const result = stepPreviewMovement(self, dirX, dirY, dtSec, flying, freeTargetRef.current, zoneIdRef.current);
    freeTargetRef.current = result.target;
    if (result.player === self) return;
    facingRef.current = result.player.facing;
    wuxiaAudio.playStep();
    const nextPlayers = { ...playersRef.current, [self.playerId]: result.player };
    playersRef.current = nextPlayers;
    setPlayers(nextPlayers);
  }, [effectsRef, facingRef, localPlayerIdRef, playersRef, runModeRef, setPlayers, zoneIdRef]);

  const walkToGrid = useCallback(
    (targetX: number, targetY: number, showRipple = true) => {
      const self = playersRef.current[localPlayerIdRef.current];
      if (!self) return;
      if (runModeRef.current === 'online' && !socketRef.current.isOpen()) return;
      if (runModeRef.current === 'preview' && zoneIdRef.current === 'linchuan') {
        streetRoute.current = streetPath(self, { x: targetX, y: targetY });
        return;
      }
      if (showRipple) {
        effectsRef.current.clickRipples.push({
          id: effectIdRef.current++,
          wx: targetX,
          wy: targetY,
          startedAt: performance.now(),
          durationMs: 520,
        });
      }

      if (runModeRef.current === 'preview') {
        const clamped = clampPreviewPoint(targetX, targetY);
        const flying = performance.now() < effectsRef.current.flySwordUntil;
        if (!flying && !isPreviewWalkable(clamped.x, clamped.y, zoneIdRef.current)) {
          return;
        }
        freeTargetRef.current = clamped;
        return;
      }

      const steps = findPathDirections(self.x, self.y, targetX, targetY);
      if (steps.length === 0) return;
      clearWalkPath();
      pathQueueRef.current = steps;
      pumpWalkQueue();
    },
    [clearWalkPath, effectIdRef, effectsRef, localPlayerIdRef, playersRef, pumpWalkQueue, runModeRef, socketRef]
  );

  const queueDash = useCallback((direction: DirectionCode) => {
    clearWalkPath();
    pathQueueRef.current = [direction, direction];
    pumpWalkQueue();
  }, [clearWalkPath, pumpWalkQueue]);

  return { clearWalkPath, sendMove, stepFreeMovement, walkToGrid, queueDash };
}
