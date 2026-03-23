import { GRID_SIZE, POWERUP_TYPES } from '../config/game';
import type { Point, PowerType, PowerUp } from '../types/game';
import { rand } from '../utils/math';

export type SpawnSnapshot = {
  snake: Point[];
  asteroids: Point[];
  food: Point;
  portalA: Point;
  portalB: Point;
  powerUp: PowerUp;
};

export function randomFreeCell(snapshot: SpawnSnapshot): Point {
  const blocked = new Set<string>([
    ...snapshot.snake.map((p) => `${p.x},${p.y}`),
    ...snapshot.asteroids.map((p) => `${p.x},${p.y}`),
    `${snapshot.food.x},${snapshot.food.y}`,
    `${snapshot.portalA.x},${snapshot.portalA.y}`,
    `${snapshot.portalB.x},${snapshot.portalB.y}`,
    ...(snapshot.powerUp ? [`${snapshot.powerUp.position.x},${snapshot.powerUp.position.y}`] : []),
  ]);

  let spot: Point;
  do {
    spot = { x: rand(GRID_SIZE), y: rand(GRID_SIZE) };
  } while (blocked.has(`${spot.x},${spot.y}`));
  return spot;
}

export function randomPowerType(): PowerType {
  return POWERUP_TYPES[rand(POWERUP_TYPES.length)];
}

export function initialSnake(): Point[] {
  return [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
}

export function initialPortals(): { portalA: Point; portalB: Point } {
  return { portalA: { x: 4, y: 4 }, portalB: { x: 15, y: 15 } };
}
