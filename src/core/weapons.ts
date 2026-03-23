import { GRID_SIZE } from '../config/game';
import type { Direction, Point, Projectile, WeaponState } from '../types/game';
import { samePoint } from '../utils/math';

export type FireResult = {
  weapon: WeaponState;
  asteroids: Point[];
  projectile: Projectile;
  hits: Point[];
};

export function fireWeapon(weapon: WeaponState, head: Point, direction: Direction, asteroids: Point[]): FireResult | null {
  if (!weapon) return null;

  const nextAsteroids = [...asteroids];
  const hits: Point[] = [];
  const color = weapon.type === 'laser' ? '#ff4fd8' : weapon.type === 'shotgun' ? '#ffd84d' : weapon.type === 'auto' ? '#9b6bff' : '#4df7ff';
  const lanes = weapon.type === 'shotgun' ? [0, -1, 1] : [0];
  let removedCount = 0;

  for (const lane of lanes) {
    for (let i = 1; i < GRID_SIZE; i++) {
      const target = {
        x: head.x + direction.x * i + (direction.y !== 0 ? lane : 0),
        y: head.y + direction.y * i + (direction.x !== 0 ? lane : 0),
      };
      if (target.x < 0 || target.x >= GRID_SIZE || target.y < 0 || target.y >= GRID_SIZE) break;
      const rockIndex = nextAsteroids.findIndex((rock) => samePoint(rock, target));
      if (rockIndex >= 0) {
        hits.push(nextAsteroids[rockIndex]);
        nextAsteroids.splice(rockIndex, 1);
        removedCount += 1;
        if (weapon.type !== 'laser') break;
      }
    }
  }

  const maxDistance = weapon.type === 'pistol' ? 4 : weapon.type === 'auto' ? 6 : GRID_SIZE;
  const projectile: Projectile = {
    from: { ...head },
    to: { x: head.x + direction.x * maxDistance, y: head.y + direction.y * maxDistance },
    ttl: removedCount === 0 && weapon.type === 'laser' ? 180 : 120,
    color,
  };

  const nextAmmo = weapon.ammo - 1;
  return {
    asteroids: nextAsteroids,
    projectile,
    hits,
    weapon: nextAmmo > 0 ? { ...weapon, ammo: nextAmmo } : null,
  };
}
