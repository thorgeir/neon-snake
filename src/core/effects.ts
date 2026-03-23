import { MAX_STEP_MS } from '../config/game';
import type { PowerType, TimedEffect, WallMode, WeaponState } from '../types/game';

export function currentStepMs(baseStepMs: number, activeEffect: TimedEffect): number {
  return activeEffect?.type === 'slowmo' ? Math.min(MAX_STEP_MS + 70, baseStepMs * 1.6) : baseStepMs;
}

export function effectiveWallMode(wallMode: WallMode, activeEffect: TimedEffect): WallMode {
  if (activeEffect?.type === 'wrap') return 'wrap';
  if (activeEffect?.type === 'bounce') return 'bounce';
  return wallMode;
}

export function applyPowerUp(type: PowerType, effectClock: number): { activeEffect: TimedEffect; weapon: WeaponState } {
  if (type === 'wrap' || type === 'bounce' || type === 'slowmo') {
    return { activeEffect: { type, expiresAt: effectClock + 8000 }, weapon: null };
  }
  const ammo = type === 'laser' ? 3 : type === 'pistol' ? 6 : type === 'shotgun' ? 3 : 14;
  return { activeEffect: null, weapon: { type, ammo } };
}
