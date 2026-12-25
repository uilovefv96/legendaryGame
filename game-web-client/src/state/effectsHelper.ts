import type { FeelTier } from '../renderer/feel';
import type { VisualEffectsState } from './gameTypes';

export function nowTimeLabel(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function createEmptyEffects(): VisualEffectsState {
  return {
    slashes: [],
    projectiles: [],
    clickRipples: [],
    afterimages: [],
    floatingTexts: [],
    sparks: [],
    telegraphs: [],
    hitFlashByMonster: {},
    attackLungeByPlayer: {},
    feelSignals: [],
    flySwordUntil: 0,
    levelUpUntil: 0,
  };
}

export function pushFeelSignal(effects: VisualEffectsState, tier: FeelTier): void {
  if (effects.feelSignals.length >= 16) {
    effects.feelSignals.shift();
  }
  effects.feelSignals.push(tier);
}

export function spawnHitSparks(
  effects: VisualEffectsState,
  x: number,
  y: number,
  count: number,
  color: string
): void {
  const now = performance.now();
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const speed = 1.6 + Math.random() * 2.8;
    effects.sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 2.2 + Math.random() * 2.4,
      color,
      startedAt: now,
      durationMs: 280 + Math.random() * 220,
    });
  }
}

export function spawnFloatingText(
  effects: VisualEffectsState,
  nextId: number,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1,
  durationMs = 950
): void {
  effects.floatingTexts.push({
    id: nextId,
    x,
    y,
    text,
    color,
    scale,
    startedAt: performance.now(),
    durationMs,
  });
}
