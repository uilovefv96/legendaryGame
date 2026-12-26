import { StreetStage } from './renderer/three/StreetStage';
import { StreetHud } from './ui/StreetHud';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NpcConfig } from './data/gameData';
import { Direction, type DirectionCode } from './protocol/protoMessages';
import { WuxiaThreeStage, type WeatherMode } from './renderer/three/WuxiaThreeStage';
import { useGameClient } from './state/useGameClient';
import { WuxiaCharacterModal } from './ui/WuxiaCharacterModal';
import { WuxiaHud } from './ui/WuxiaHud';
import { WuxiaLoginScreen } from './ui/WuxiaLoginScreen';
import { WuxiaMinimap } from './ui/WuxiaMinimap';
import { WuxiaNpcDialog } from './ui/WuxiaNpcDialog';

const MOVE_REPEAT_MS = 220;

function keyToDirection(code: string): DirectionCode | null {
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      return Direction.UP;
    case 'KeyS':
    case 'ArrowDown':
      return Direction.DOWN;
    case 'KeyA':
    case 'ArrowLeft':
      return Direction.LEFT;
    case 'KeyD':
    case 'ArrowRight':
      return Direction.RIGHT;
    default:
      return null;
  }
}

export function App() {
  const game = useGameClient();
  const [weather, setWeather] = useState<WeatherMode>('snow');
  const [showMinimap, setShowMinimap] = useState(false);
  const [showCharacter, setShowCharacter] = useState(false);
  const [activeNpc, setActiveNpc] = useState<NpcConfig | null>(null);
  const lastMoveSentAtRef = useRef<number>(0);
  const heldKeysRef = useRef<Set<string>>(new Set());

  const inWorld = game.phase === 'in_scene' || game.phase === 'disconnected';
  const street = game.runMode === 'preview' && game.zoneId === 'linchuan';
  const toggleWeather = useCallback(
    () => setWeather((w) => (w === 'snow' ? 'clearing' : 'snow')),
    []
  );

  useEffect(() => {
    if (game.phase !== 'in_scene') {
      setShowCharacter(false);
      setActiveNpc(null);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (event.code === 'Escape') {
        setShowMinimap(false);
        setShowCharacter(false);
        setActiveNpc(null);
        return;
      }

      if ((event.code === 'KeyC' || event.code === 'KeyB') && !event.repeat) {
        event.preventDefault();
        setShowCharacter((v) => !v);
        return;
      }

      if (event.code === 'KeyM' && !event.repeat) {
        event.preventDefault();
        setShowMinimap((v) => !v);
        return;
      }

      if (showCharacter || activeNpc) {
        return;
      }

      if (street && keyToDirection(event.code) == null) return;
      if (event.code === 'Space' || event.code === 'KeyJ' || event.code === 'Digit1') {
        event.preventDefault();
        if (!event.repeat) game.sendAttack();
        return;
      }

      if (event.code === 'Digit2' && !event.repeat) {
        event.preventDefault();
        game.castSwordsRain();
        return;
      }

      if (event.code === 'Digit3' && !event.repeat) {
        event.preventDefault();
        game.castDash();
        return;
      }

      if (event.code === 'Digit4' && !event.repeat) {
        event.preventDefault();
        game.castSwordFlight();
        return;
      }

      if (event.code === 'KeyQ' && !event.repeat) {
        event.preventDefault();
        toggleWeather();
        return;
      }

      if (event.code === 'KeyR' && !event.repeat) {
        event.preventDefault();
        game.drinkPotion();
        return;
      }

      const dir = keyToDirection(event.code);
      if (dir !== null) {
        event.preventDefault();
        heldKeysRef.current.add(event.code);
        if (game.runMode === 'online') {
          const now = performance.now();
          if (!event.repeat || now - lastMoveSentAtRef.current >= MOVE_REPEAT_MS) {
            lastMoveSentAtRef.current = now;
            game.sendMove(dir);
          }
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      heldKeysRef.current.delete(event.code);
    };

    const onBlur = () => {
      heldKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    street,
    activeNpc,
    game.phase,
    game.runMode,
    game.sendAttack,
    game.sendMove,
    game.castSwordsRain,
    game.castDash,
    game.castSwordFlight,
    game.drinkPotion,
    showCharacter,
    toggleWeather,
  ]);

  // 预览模式下以 60fps 驱动连续 8 方向自由漫游与点击直线走位
  useEffect(() => {
    if (game.phase !== 'in_scene' || game.runMode !== 'preview') return;
    let raf = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (!showCharacter && !activeNpc) {
        const keys = heldKeysRef.current;
        const right = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
        const left = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
        const up = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
        const down = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
        game.stepFreeMovement(right - left, up - down, dt);
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [activeNpc, game.phase, game.runMode, game.stepFreeMovement, showCharacter]);

  return (
    <main className="app-root">
      {inWorld ? (
        <>
          {street ? <>
            <StreetStage player={game.players[game.localPlayerId]} walk={game.walkToGrid} />
            <StreetHud player={game.players[game.localPlayerId]} walk={game.walkToGrid}
              open={showMinimap} toggle={()=>setShowMinimap(v=>!v)} leave={game.disconnect}
              battle={()=>{setShowMinimap(false);game.switchZone('frost-road');}} />
          </> : <>
          <WuxiaThreeStage
            zoneId={game.zoneId}
            localPlayerId={game.localPlayerId}
            players={game.players}
            monsters={game.monsters}
            groundLoot={game.groundLoot}
            weather={weather}
            effectsRef={game.effectsRef}
            onWalkToGrid={game.walkToGrid}
            onQuickAttack={() => game.sendAttack()}
            onPickupLoot={game.pickupLoot}
            onSelectNpc={setActiveNpc}
          />
          <WuxiaHud
            runMode={game.runMode}
            zoneId={game.zoneId}
            zoneTransitionSeq={game.zoneTransitionSeq}
            phase={game.phase}
            accountName={game.accountName}
            wsUrl={game.wsUrl}
            localPlayerId={game.localPlayerId}
            sceneId={game.sceneId}
            pingMs={game.pingMs}
            errorText={game.errorText}
            players={game.players}
            monsters={game.monsters}
            inventory={game.inventory}
            quests={game.quests}
            currentHp={game.currentHp}
            maxHp={game.maxHp}
            potionReadyAt={game.potionReadyAt}
            potionCooldownMs={game.potionCooldownMs}
            totalExp={game.totalExp}
            totalGold={game.totalGold}
            logs={game.logs}
            attackReadyAt={game.attackReadyAt}
            attackCooldownMs={game.attackCooldownMs}
            swordsRainReadyAt={game.swordsRainReadyAt}
            swordsRainCooldownMs={game.swordsRainCooldownMs}
            dashReadyAt={game.dashReadyAt}
            dashCooldownMs={game.dashCooldownMs}
            flightReadyAt={game.flightReadyAt}
            flightCooldownMs={game.flightCooldownMs}
            weather={weather}
            muted={game.muted}
            showMinimap={showMinimap}
            onToggleWeather={toggleWeather}
            onToggleMute={game.toggleMute}
            onToggleMinimap={() => setShowMinimap((v) => !v)}
            onOpenCharacter={() => setShowCharacter(true)}
            onSwitchZone={game.switchZone}
            onAcceptQuest={game.acceptQuest}
            onClaimQuest={game.claimQuest}
            onDrinkPotion={game.drinkPotion}
            onAttack={() => game.sendAttack()}
            onCastSwordsRain={game.castSwordsRain}
            onCastDash={game.castDash}
            onCastSwordFlight={game.castSwordFlight}
            onDisconnect={game.disconnect}
            onReconnect={() => game.connect(game.accountName, game.wsUrl)}
          />
          {showMinimap ? (
            <WuxiaMinimap
              localPlayerId={game.localPlayerId}
              players={game.players}
              monsters={game.monsters}
              groundLoot={game.groundLoot}
              onWalkToGrid={(gx, gy) => game.walkToGrid(gx, gy, true)}
              onClose={() => setShowMinimap(false)}
            />
          ) : null}
          </>}
          {showCharacter ? (
            <WuxiaCharacterModal
              accountName={game.accountName}
              totalExp={game.totalExp}
              totalGold={game.totalGold}
              inventory={game.inventory}
              onEquipFromBag={game.equipFromBag}
              onUnequipSlot={game.unequipItem}
              onEnhanceSlot={game.enhanceSlot}
              onClose={() => setShowCharacter(false)}
            />
          ) : null}
          {activeNpc ? (
            <WuxiaNpcDialog
              npc={activeNpc}
              quests={game.quests}
              onAcceptQuest={game.acceptQuest}
              onClaimQuest={game.claimQuest}
              onClose={() => setActiveNpc(null)}
            />
          ) : null}
        </>
      ) : (
        <WuxiaLoginScreen
          initialAccount={game.accountName}
          initialWsUrl={game.wsUrl}
          phase={game.phase}
          errorText={game.errorText}
          onSubmit={game.connect}
          onEnterPreview={game.enterPreview}
        />
      )}
    </main>
  );
}
