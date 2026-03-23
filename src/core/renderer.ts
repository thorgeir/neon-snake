import type { Direction, Particle, Point, PowerType, RenderState, ScorePopup } from '../types/game';
import { lerp } from '../utils/math';

const angleForDirection = (direction: Direction): number => Math.atan2(direction.y, direction.x);
const lerpAngle = (a: number, b: number, t: number): number => {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
};

const POWER_ICON: Record<PowerType, string> = {
  wrap: '↻',
  slowmo: '⏱',
  magnet: '🧲',
  laser: 'L',
  pistol: 'P',
  shotgun: 'S',
  auto: 'A',
};

export class GameRenderer {
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  draw(state: RenderState): void {
    const { ctx } = this;
    const { width, height, gridSize, alpha } = state;
    const cell = width / gridSize;
    ctx.clearRect(0, 0, width, height);
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, state.activeEffect?.type === 'slowmo' ? '#1b123a' : state.activeEffect?.type === 'magnet' ? '#10263a' : '#0a1230');
    bg.addColorStop(1, '#050914');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    if (state.eatFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${state.eatFlash * 0.18})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(77, 247, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= gridSize; i++) {
      const p = i * cell;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(width, p); ctx.stroke();
    }
    ctx.restore();

    for (const rock of state.asteroids) this.drawMine(rock, cell, state.timeMs);
    this.drawPortal(state.portalA, cell, '#ffd84d');
    this.drawPortal(state.portalB, cell, '#ffd84d');
    this.drawFood(state.food, cell, state.activeEffect?.type === 'magnet');
    if (state.powerUp) this.drawPowerUp(cell, state.powerUp.position, state.powerUp.type);
    this.drawParticles(cell, state.particles);
    this.drawScorePopups(cell, state.scorePopups);
    this.drawSnake(cell, alpha, state);
    this.drawProjectiles(cell, state.projectiles);
    if (state.state === 'paused') {
      ctx.fillStyle = 'rgba(4, 8, 20, 0.28)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawMine(point: Point, cell: number, timeMs: number): void {
    const { ctx } = this;
    const pulse = 0.9 + (Math.sin(timeMs / 180 + point.x + point.y) + 1) * 0.14;
    const cx = point.x * cell + cell / 2;
    const cy = point.y * cell + cell / 2;
    const r = cell * 0.18 * pulse;
    ctx.save();
    ctx.strokeStyle = '#ff9f40';
    ctx.fillStyle = '#ff5f2e';
    ctx.shadowBlur = 24;
    ctx.shadowColor = '#ff6f3c';
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r * 0.7, cy + Math.sin(angle) * r * 0.7);
      ctx.lineTo(cx + Math.cos(angle) * r * 1.95, cy + Math.sin(angle) * r * 1.95);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.arc(cx - r * 0.18, cy - r * 0.18, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPowerUp(cell: number, position: Point, type: PowerType): void {
    const color = type === 'wrap' ? '#4df7ff' : type === 'slowmo' ? '#9b6bff' : type === 'magnet' ? '#7df0ff' : type === 'laser' ? '#ff4fd8' : type === 'pistol' ? '#4df7ff' : type === 'shotgun' ? '#ffd84d' : '#9b6bff';
    const { ctx } = this;
    const x = position.x * cell + cell / 2; const y = position.y * cell + cell / 2;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, cell * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1120'; ctx.font = `${cell * 0.3}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(POWER_ICON[type], x, y + 1); ctx.restore();
  }

  private drawPortal(point: Point, cell: number, color: string): void {
    const { ctx } = this;
    const x = point.x * cell + cell / 2; const y = point.y * cell + cell / 2; const radius = cell * 0.26;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.strokeStyle = color; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, radius * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  private drawFood(food: Point, cell: number, magnetized: boolean): void {
    const { ctx } = this;
    const cx = food.x * cell + cell / 2; const cy = food.y * cell + cell / 2; const r = cell * 0.2;
    ctx.save(); ctx.fillStyle = magnetized ? '#7df0ff' : '#ff4fd8'; ctx.shadowBlur = magnetized ? 36 : 28; ctx.shadowColor = magnetized ? '#7df0ff' : '#ff4fd8';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawParticles(cell: number, particles: Particle[]): void {
    const { ctx } = this;
    for (const p of particles) {
      const life = Math.max(0, p.ttl / p.maxTtl);
      ctx.save();
      ctx.globalAlpha = life;
      ctx.strokeStyle = p.color;
      ctx.fillStyle = p.color;
      ctx.shadowBlur = 18;
      ctx.shadowColor = p.color;
      if (p.kind === 'ring') {
        ctx.lineWidth = Math.max(2, p.size * 0.18 * life);
        ctx.beginPath();
        ctx.arc(p.x * cell, p.y * cell, p.size * (1.5 - life), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x * cell, p.y * cell, Math.max(1.5, p.size * life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawScorePopups(cell: number, popups: ScorePopup[]): void {
    const { ctx } = this;
    for (const popup of popups) {
      const life = Math.max(0, popup.ttl / popup.maxTtl);
      ctx.save();
      ctx.globalAlpha = life;
      ctx.translate(popup.x * cell, popup.y * cell);
      const scale = popup.scale + (1 - life) * 0.35;
      ctx.scale(scale, scale);
      ctx.fillStyle = popup.color;
      ctx.shadowBlur = 24;
      ctx.shadowColor = popup.color;
      ctx.font = `900 ${Math.max(18, cell * 0.42)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${popup.value}`, 0, 0);
      ctx.restore();
    }
  }

  private drawSnake(cell: number, alpha: number, state: RenderState): void {
    const { ctx } = this;
    const { snake, previousSnake, direction, previousDirection, weapon, timeMs, headPunch } = state;
    const palette = ['#4df7ff', '#70f2ff', '#94efff', '#b8f9ff'];
    const headAngle = lerpAngle(angleForDirection(previousDirection), angleForDirection(direction), alpha);
    const wiggle = Math.sin(timeMs / 120) * 0.08;

    for (let i = snake.length - 1; i >= 0; i--) {
      const current = snake[i]; const previous = previousSnake[i] ?? current;
      const x = lerp(previous.x, current.x, alpha) * cell; const y = lerp(previous.y, current.y, alpha) * cell;
      const padding = i === 0 ? cell * 0.1 : cell * 0.14; const size = cell - padding * 2; const radius = i === 0 ? 14 : 10;
      const color = i === 0 ? (weapon ? '#ff4fd8' : '#c8ff58') : palette[i % palette.length];

      if (i === 0) {
        const squashX = 1 + headPunch * 0.35;
        const squashY = 1 - headPunch * 0.18;
        ctx.save();
        ctx.translate(x + cell / 2, y + cell / 2);
        ctx.rotate(headAngle + wiggle);
        ctx.scale(squashX, squashY);
        ctx.shadowBlur = 34; ctx.shadowColor = color; ctx.fillStyle = color;
        this.roundRect(-size / 2, -size / 2, size, size, radius); ctx.fill();
        const eyeR = cell * 0.055;
        ctx.fillStyle = '#09111e'; ctx.beginPath();
        ctx.arc(cell * 0.11, -cell * 0.08, eyeR, 0, Math.PI * 2);
        ctx.arc(cell * 0.11, cell * 0.08, eyeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save(); ctx.shadowBlur = 18; ctx.shadowColor = color; ctx.fillStyle = color;
        this.roundRect(x + padding, y + padding, size, size, radius); ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawProjectiles(cell: number, projectiles: RenderState['projectiles']): void {
    const { ctx } = this;
    for (const beam of projectiles) {
      ctx.save();
      ctx.strokeStyle = beam.color;
      ctx.fillStyle = beam.color;
      ctx.shadowBlur = 18;
      ctx.shadowColor = beam.color;
      const t = 1 - beam.ttl / beam.maxTtl;
      const sx = (beam.from.x + 0.5) * cell;
      const sy = (beam.from.y + 0.5) * cell;
      const ex = (beam.to.x + 0.5) * cell;
      const ey = (beam.to.y + 0.5) * cell;
      const px = sx + (ex - sx) * t;
      const py = sy + (ey - sy) * t;
      if (beam.kind === 'beam') {
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      } else if (beam.kind === 'bullet') {
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px - (ex - sx) * 0.04, py - (ey - sy) * 0.04, 3, 0, Math.PI * 2);
        ctx.globalAlpha *= 0.55;
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.arcTo(x + w, y, x + w, y + h, radius); ctx.arcTo(x + w, y + h, x, y + h, radius); ctx.arcTo(x, y + h, x, y, radius); ctx.arcTo(x, y, x + w, y, radius); ctx.closePath();
  }
}
