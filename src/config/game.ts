import type { Direction, PowerType } from '../types/game';

export const GRID_SIZE = 20;
export const BASE_STEP_MS = 170;
export const MIN_STEP_MS = 70;
export const MAX_STEP_MS = 260;
export const LOCAL_STORAGE_KEY = 'neon-snake-best-score';
export const POWERUP_TYPES: PowerType[] = ['wrap', 'slowmo', 'magnet', 'laser', 'pistol', 'shotgun', 'auto'];
export const DIRS: Record<string, Direction> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
