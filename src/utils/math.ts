import type { Point } from '../types/game';

export const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rand = (n: number): number => Math.floor(Math.random() * n);
