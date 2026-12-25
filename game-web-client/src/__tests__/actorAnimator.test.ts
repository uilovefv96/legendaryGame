import { describe, expect, it } from 'vitest';
import { Direction } from '../protocol/protoMessages';
import { computeActorPose } from '../renderer/actorAnimator';

describe('actorAnimator', () => {
  it('applies forward lean and squash-stretch while moving', () => {
    const pose = computeActorPose({
      timeSec: 0.4,
      phaseOffset: 0,
      isMoving: true,
      isFlying: false,
      facingLeft: false,
      attackAgeMs: null,
      hitFlashRemainingMs: 0,
    });
    expect(pose.rotation).toBeGreaterThan(0);
    expect(pose.offsetY).toBeLessThanOrEqual(0);
    expect(pose.scaleXFactor).not.toBe(1);
  });

  it('produces windup then forward lunge across 3-phase attack arc', () => {
    const windup = computeActorPose({
      timeSec: 1.0,
      phaseOffset: 0,
      isMoving: false,
      isFlying: false,
      facingLeft: false,
      attackAgeMs: 25,
      attackDirection: Direction.RIGHT,
      hitFlashRemainingMs: 0,
    });
    const strike = computeActorPose({
      timeSec: 1.0,
      phaseOffset: 0,
      isMoving: false,
      isFlying: false,
      facingLeft: false,
      attackAgeMs: 95,
      attackDirection: Direction.RIGHT,
      hitFlashRemainingMs: 0,
    });
    expect(windup.offsetX).toBeLessThan(0);
    expect(strike.offsetX).toBeGreaterThan(5);
  });

  it('elevates actor high off ground when flying on sword', () => {
    const flight = computeActorPose({
      timeSec: 2.0,
      phaseOffset: 0,
      isMoving: true,
      isFlying: true,
      facingLeft: false,
      attackAgeMs: null,
      hitFlashRemainingMs: 0,
    });
    expect(flight.offsetY).toBeLessThan(-30);
    expect(flight.rotation).toBeGreaterThan(0.1);
  });
});
