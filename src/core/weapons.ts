import { GRID_SIZE } from '../config/game';
import type { Direction, Point, Projectile, WeaponState } from '../types/game';
import { samePoint } from '../utils/math';

export type FireResult = {
  weapon: WeaponState;
  asteroids: Point[];
  projectiles: Projectile[];
  hits: Point[];
};

export function fireWeapon(weapon: WeaponState, head: Point, direction: Direction, asteroids: Point[]): FireResult | null {
  if (!weapon) return null;

  const nextAsteroids = [...asteroids];
  const hits: Point[] = [];
  const projectiles: Projectile[] = [];

  if (weapon.type === 'shotgun') {
    const offsets = [-1, 0, 1];
    for (const lane of offsets) {
      for (let i = 1; i <= 3; i++) {
        const target = {
          x: head.x + direction.x * i + (direction.y !== 0 ? lane : 0),
          y: head.y + direction.y * i + (direction.x !== 0 ? lane : 0),
        };
        if (target.x < 0 || target.x >= GRID_SIZE || target.y < 0 || target.y >= GRID_SIZE) break;
        const rockIndex = nextAsteroids.findIndex((rock) => samePoint(rock, target));
        if (rockIndex >= 0) {
          hits.push(nextAsteroids[rockIndex]);
          nextAsteroids.splice(rockIndex, 1);
        }
      }
      projectiles.push({
        from: { ...head },
        to: { x: head.x + direction.x * 3 + (direction.y !== 0 ? lane : 0), y: head.y + direction.y * 3 + (direction.x !== 0 ? lane : 0) },
        ttl: 90,
        maxTtl: 90,
        color: '#ffd84d',
        kind: 'pellet',
      });
    }
  } else {
    const color = weapon.type === 'laser' ? '#ff4fd8' : weapon.type === 'auto' ? '#9b6bff' : '#4df7ff';
    const kind = weapon.type === 'laser' ? 'beam' : 'bullet';
    const maxDistance = weapon.type === 'pistol' ? 5 : weapon.type === 'auto' ? 6 : GRID_SIZE;
    for (let i = 1; i < GRID_SIZE; i++) {
      const target = { x: head.x + direction.x * i, y: head.y + direction.y * i };
      if (target.x < 0 || target.x >= GRID_SIZE || target.y < 0 || target.y >= GRID_SIZE) break;
      const rockIndex = nextAsteroids.findIndex((rock) => samePoint(rock, target));
      if (rockIndex >= 0) {
        hits.push(nextAsteroids[rockIndex]);
        nextAsteroids.splice(rockIndex, 1);
        if (weapon.type !== 'laser') break;
      }
    }
    const ttl = weapon.type === 'laser' ? 150 : weapon.type === 'auto' ? 90 : 120;
    projectiles.push({
      from: { ...head },
      to: { x: head.x + direction.x * maxDistance, y: head.y + direction.y * maxDistance },
      ttl,
      maxTtl: ttl,
      color,
      kind,
    });
  }

  const nextAmmo = weapon.ammo - 1;
  return {
    asteroids: nextAsteroids,
    projectiles,
    hits,
    weapon: nextAmmo > 0 ? { ...weapon, ammo: nextAmmo } : null,
  };
}
