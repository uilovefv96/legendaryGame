import { useCallback, useEffect, useRef, useState } from 'react';
import type { NpcConfig } from './data/gameData';
import { Direction, type DirectionCode } from './protocol/protoMessages';
import { WuxiaPixiStage, type WeatherMode } from './renderer/WuxiaPixiStage';
import { useGameClient } from './state/useGameClient';
import { WuxiaCharacterModal } from './ui/WuxiaCharacterModal';
import { WuxiaHud } from './ui/WuxiaHud';
import { WuxiaLoginScreen } from './ui/WuxiaLoginScreen';
import { WuxiaMinimap } from './ui/WuxiaMinimap';
import { WuxiaNpcDialog } from './ui/WuxiaNpcDialog';

const MOVE_REPEAT_MS = 115;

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

  const inWorld = game.phase === 'in_scene' || game.phase === 'disconnected';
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

      const dir = keyToDirection(event.code);
      if (dir !== null) {
        event.preventDefault();
        const now = performance.now();
        if (!event.repeat || now - lastMoveSentAtRef.current >= MOVE_REPEAT_MS) {
          lastMoveSentAtRef.current = now;
          game.sendMove(dir);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeNpc,
    game.phase,
    game.sendAttack,
    game.sendMove,
    game.castSwordsRain,
    game.castDash,
    game.castSwordFlight,
    showCharacter,
    toggleWeather,
  ]);

  return (
    <main className="app-root">
      {inWorld ? (
        <>
          <WuxiaPixiStage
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
          {showCharacter ? (
            <WuxiaCharacterModal
              accountName={game.accountName}
              totalExp={game.totalExp}
              totalGold={game.totalGold}
              inventory={game.inventory}
              onEquipFromBag={game.equipFromBag}
              onUnequipSlot={game.unequipItem}
              onClose={() => setShowCharacter(false)}
            />
          ) : null}
          {activeNpc ? (
            <WuxiaNpcDialog npc={activeNpc} onClose={() => setActiveNpc(null)} />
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
