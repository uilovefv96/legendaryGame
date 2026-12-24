import { useCallback, useEffect, useRef, useState } from 'react';
import { Direction, type DirectionCode } from './protocol/protoMessages';
import { WuxiaPixiStage, type WeatherMode } from './renderer/WuxiaPixiStage';
import { useGameClient } from './state/useGameClient';
import { WuxiaHud } from './ui/WuxiaHud';
import { WuxiaLoginScreen } from './ui/WuxiaLoginScreen';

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
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(() => new Set());
  const [weather, setWeather] = useState<WeatherMode>('snow');
  const lastMoveSentAtRef = useRef<number>(0);

  const inWorld = game.phase === 'in_scene' || game.phase === 'disconnected';
  const toggleWeather = useCallback(
    () => setWeather((w) => (w === 'snow' ? 'clearing' : 'snow')),
    []
  );

  useEffect(() => {
    if (game.phase !== 'in_scene') {
      setPressedKeys(new Set());
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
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
        setPressedKeys((prev) => {
          if (prev.has(event.code)) return prev;
          const next = new Set(prev);
          next.add(event.code);
          return next;
        });
        const now = performance.now();
        if (!event.repeat || now - lastMoveSentAtRef.current >= MOVE_REPEAT_MS) {
          lastMoveSentAtRef.current = now;
          game.sendMove(dir);
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      setPressedKeys((prev) => {
        if (!prev.has(event.code)) return prev;
        const next = new Set(prev);
        next.delete(event.code);
        return next;
      });
    };

    const onBlur = () => setPressedKeys(new Set());

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    game.phase,
    game.sendAttack,
    game.sendMove,
    game.castSwordsRain,
    game.castDash,
    game.castSwordFlight,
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
            weather={weather}
            effectsRef={game.effectsRef}
            onWalkToGrid={game.walkToGrid}
            onQuickAttack={() => game.sendAttack()}
          />
          <WuxiaHud
            phase={game.phase}
            accountName={game.accountName}
            wsUrl={game.wsUrl}
            localPlayerId={game.localPlayerId}
            sceneId={game.sceneId}
            pingMs={game.pingMs}
            errorText={game.errorText}
            players={game.players}
            monsters={game.monsters}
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
            pressedKeys={pressedKeys}
            weather={weather}
            muted={game.muted}
            onToggleWeather={toggleWeather}
            onToggleMute={game.toggleMute}
            onAttack={() => game.sendAttack()}
            onCastSwordsRain={game.castSwordsRain}
            onCastDash={game.castDash}
            onCastSwordFlight={game.castSwordFlight}
            onDisconnect={game.disconnect}
            onReconnect={() => game.connect(game.accountName, game.wsUrl)}
          />
        </>
      ) : (
        <WuxiaLoginScreen
          initialAccount={game.accountName}
          initialWsUrl={game.wsUrl}
          phase={game.phase}
          errorText={game.errorText}
          onSubmit={game.connect}
        />
      )}
    </main>
  );
}
