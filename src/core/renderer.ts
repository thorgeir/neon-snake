import type { Point, PowerType, RenderState } from '../types/game';
import { lerp } from '../utils/math';

export class GameRenderer {
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  draw(state: RenderState): void {
    const { ctx } = this;
    const { width, height, gridSize, alpha } = state;
    const cell = width / gridSize;
    ctx.clearRect(0, 0, width, height);
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, state.activeEffect?.type === 'slowmo' ? '#1b123a' : '#0a1230');
    bg.addColorStop(1, '#050914');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = 'rgba(77, 247, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= gridSize; i++) {
      const p = i * cell;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(width, p); ctx.stroke();
    }
    ctx.restore();

    for (const rock of state.asteroids) this.drawAsteroid(rock, cell);
    this.drawPortal(state.portalA, cell, '#ffd84d');
    this.drawPortal(state.portalB, cell, '#ffd84d');
    this.drawFood(state.food, cell);
    if (state.powerUp) this.drawPowerUp(cell, state.powerUp.position, state.powerUp.type);
    this.drawSnake(cell, alpha, state.snake, state.previousSnake, state.direction, state.weapon, state.activeEffect?.type ?? null);
    this.drawProjectiles(cell, state.projectiles);
    if (state.state === 'paused') {
      ctx.fillStyle = 'rgba(4, 8, 20, 0.28)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawAsteroid(point: Point, cell: number): void {
    const { ctx } = this;
    const x = point.x * cell + cell * 0.16; const y = point.y * cell + cell * 0.16; const size = cell * 0.68;
    ctx.save(); ctx.fillStyle = '#ff9f40'; ctx.shadowBlur = 18; ctx.shadowColor = '#ff9f40';
    this.roundRect(x, y, size, size, 8); ctx.fill(); ctx.restore();
  }

  private drawPowerUp(cell: number, position: Point, type: PowerType): void {
    const color = type === 'wrap' ? '#4df7ff' : type === 'bounce' ? '#ffd84d' : type === 'slowmo' ? '#9b6bff' : '#ff4fd8';
    const { ctx } = this;
    const x = position.x * cell + cell / 2; const y = position.y * cell + cell / 2;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, cell * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1120'; ctx.font = `${cell * 0.28}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(type[0].toUpperCase(), x, y + 1); ctx.restore();
  }

  private drawPortal(point: Point, cell: number, color: string): void {
    const { ctx } = this;
    const x = point.x * cell + cell / 2; const y = point.y * cell + cell / 2; const radius = cell * 0.26;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.strokeStyle = color; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, radius * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  private drawFood(food: Point, cell: number): void {
    const { ctx } = this;
    const cx = food.x * cell + cell / 2; const cy = food.y * cell + cell / 2; const r = cell * 0.2;
    ctx.save(); ctx.fillStyle = '#ff4fd8'; ctx.shadowBlur = 28; ctx.shadowColor = '#ff4fd8';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawSnake(cell: number, alpha: number, snake: Point[], previousSnake: Point[], direction: Point, weapon: RenderState['weapon'], effectType: 'bounce' | 'wrap' | 'slowmo' | null): void {
    const { ctx } = this;
    const palette = ['#4df7ff', '#70f2ff', '#94efff', '#b8f9ff'];
    for (let i = snake.length - 1; i >= 0; i--) {
      const current = snake[i]; const previous = previousSnake[i] ?? current;
      const x = lerp(previous.x, current.x, alpha) * cell; const y = lerp(previous.y, current.y, alpha) * cell;
      const padding = i === 0 ? cell * 0.1 : cell * 0.14; const size = cell - padding * 2; const radius = i === 0 ? 14 : 10;
      const color = i === 0 ? (weapon ? '#ff4fd8' : effectType === 'bounce' ? '#ffd84d' : '#c8ff58') : palette[i % palette.length];
      ctx.save(); ctx.shadowBlur = i === 0 ? 28 : 18; ctx.shadowColor = color; ctx.fillStyle = color;
      this.roundRect(x + padding, y + padding, size, size, radius); ctx.fill();
      if (i === 0) {
        const eyeR = cell * 0.055; const headCenterX = x + cell / 2; const headCenterY = y + cell / 2;
        const dx = direction.x; const dy = direction.y; const sideX = dy; const sideY = -dx;
        ctx.fillStyle = '#09111e'; ctx.beginPath();
        ctx.arc(headCenterX + (dx - sideX * 0.45) * cell * 0.16, headCenterY + (dy - sideY * 0.45) * cell * 0.16, eyeR, 0, Math.PI * 2);
        ctx.arc(headCenterX + (dx + sideX * 0.45) * cell * 0.16, headCenterY + (dy + sideY * 0.45) * cell * 0.16, eyeR, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawProjectiles(cell: number, projectiles: RenderState['projectiles']): void {
    const { ctx } = this;
    for (const beam of projectiles) {
      ctx.save(); ctx.strokeStyle = beam.color; ctx.lineWidth = 5; ctx.shadowBlur = 18; ctx.shadowColor = beam.color;
      ctx.beginPath();
      ctx.moveTo((beam.from.x + 0.5) * cell, (beam.from.y + 0.5) * cell);
      ctx.lineTo((beam.to.x + 0.5) * cell, (beam.to.y + 0.5) * cell);
      ctx.stroke(); ctx.restore();
    }
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.arcTo(x + w, y, x + w, y + h, radius); ctx.arcTo(x + w, y + h, x, y + h, radius); ctx.arcTo(x, y + h, x, y, radius); ctx.arcTo(x, y, x + w, y, radius); ctx.closePath();
  }
}
