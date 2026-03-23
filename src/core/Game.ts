import { AudioManager } from '../audio/AudioManager';

type Point = { x: number; y: number };
type Direction = Point;
type WallMode = 'death' | 'wrap';
type GameState = 'ready' | 'running' | 'paused' | 'dead';
type StepResult = { ateFood: boolean; died: boolean; usedPortal: boolean };

const GRID_SIZE = 20;
const BASE_STEP_MS = 170;
const MIN_STEP_MS = 70;
const MAX_STEP_MS = 260;
const LOCAL_STORAGE_KEY = 'neon-snake-best-score';

const DIRS: Record<string, Direction> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly scoreEl: HTMLElement;
  private readonly bestEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly wallsEl: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlayText: HTMLElement;
  private readonly audio = new AudioManager();

  private state: GameState = 'ready';
  private wallMode: WallMode = 'death';
  private score = 0;
  private best = 0;
  private stepMs = BASE_STEP_MS;
  private accumulator = 0;
  private lastFrameTime = 0;

  private snake: Point[] = [];
  private previousSnake: Point[] = [];
  private direction: Direction = { x: 1, y: 0 };
  private queuedDirection: Direction = { x: 1, y: 0 };
  private food: Point = { x: 0, y: 0 };
  private portalA: Point = { x: 0, y: 0 };
  private portalB: Point = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.scoreEl = this.byId('score');
    this.bestEl = this.byId('best');
    this.speedEl = this.byId('speed');
    this.wallsEl = this.byId('walls');
    this.overlay = this.byId('overlay');
    this.overlayTitle = this.byId('overlayTitle');
    this.overlayText = this.byId('overlayText');
    this.best = this.loadBest();
    this.resetRound();
    this.bindEvents();
    this.refreshHud();
    this.draw(1);
  }

  start(): void { requestAnimationFrame(this.frame); }

  private byId(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing element #${id}`);
    return el;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (event) => {
      const { key } = event;
      if (key in DIRS) {
        event.preventDefault();
        this.audio.resume();
        if (this.state === 'ready' || this.state === 'dead') {
          this.restart();
          this.state = 'running';
          this.hideOverlay();
        }
        if (this.state === 'running') this.queueDirection(DIRS[key]);
        return;
      }
      if (key === ' ') {
        event.preventDefault();
        this.audio.resume();
        if (this.state === 'running') {
          this.state = 'paused'; this.audio.play('pause'); this.showOverlay('Paused', 'Tap space to continue the slither.');
        } else if (this.state === 'paused') {
          this.state = 'running'; this.audio.play('pause'); this.hideOverlay();
        }
        return;
      }
      if (key.toLowerCase() === 'w') { this.wallMode = this.wallMode === 'death' ? 'wrap' : 'death'; this.refreshHud(); return; }
      if (key.toLowerCase() === 'a') { this.stepMs = Math.max(MIN_STEP_MS, this.stepMs - 12); this.refreshHud(); return; }
      if (key.toLowerCase() === 'z') { this.stepMs = Math.min(MAX_STEP_MS, this.stepMs + 12); this.refreshHud(); return; }
      if (key.toLowerCase() === 'r') this.restart();
    });
  }

  private queueDirection(next: Direction): void {
    if (next.x === -this.direction.x && next.y === -this.direction.y) return;
    this.queuedDirection = next;
  }

  private readonly frame = (time: number): void => {
    if (!this.lastFrameTime) this.lastFrameTime = time;
    let delta = time - this.lastFrameTime;
    this.lastFrameTime = time;
    if (delta > 120) delta = 120;

    if (this.state === 'running') {
      this.accumulator += delta;
      while (this.accumulator >= this.stepMs) {
        this.accumulator -= this.stepMs;
        const result = this.step();
        if (result.usedPortal) this.audio.play('portal');
        if (result.ateFood) this.audio.play('eat');
        if (result.died) {
          this.audio.play('die');
          this.state = 'dead';
          this.showOverlay('Game over', 'Arrow key to restart. R also works if you enjoy redundancy.');
          this.accumulator = 0;
          break;
        }
      }
    }

    const alpha = this.state === 'running' ? this.accumulator / this.stepMs : 1;
    this.draw(alpha);
    requestAnimationFrame(this.frame);
  };

  private restart(): void {
    this.score = 0;
    this.stepMs = BASE_STEP_MS;
    this.state = 'running';
    this.accumulator = 0;
    this.resetRound();
    this.refreshHud();
    this.hideOverlay();
  }

  private resetRound(): void {
    this.snake = [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.direction = { x: 1, y: 0 };
    this.queuedDirection = { x: 1, y: 0 };
    this.portalA = { x: 4, y: 4 };
    this.portalB = { x: 15, y: 15 };
    this.spawnFood();
  }

  private step(): StepResult {
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.direction = this.queuedDirection;
    let newHead: Point = { x: this.snake[0].x + this.direction.x, y: this.snake[0].y + this.direction.y };
    let usedPortal = false;
    if (samePoint(newHead, this.portalA)) { newHead = { ...this.portalB }; usedPortal = true; }
    else if (samePoint(newHead, this.portalB)) { newHead = { ...this.portalA }; usedPortal = true; }

    if (this.wallMode === 'wrap') {
      newHead.x = (newHead.x + GRID_SIZE) % GRID_SIZE;
      newHead.y = (newHead.y + GRID_SIZE) % GRID_SIZE;
    } else if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
      this.updateBest();
      return { ateFood: false, died: true, usedPortal };
    }

    const growing = samePoint(newHead, this.food);
    const bodyToCheck = growing ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((segment) => samePoint(segment, newHead))) {
      this.updateBest();
      return { ateFood: false, died: true, usedPortal };
    }

    this.snake.unshift(newHead);
    if (growing) {
      this.score += 10;
      this.spawnFood();
      this.updateBest();
    } else {
      this.snake.pop();
    }

    this.refreshHud();
    return { ateFood: growing, died: false, usedPortal };
  }

  private spawnFood(): void {
    const blocked = new Set([...this.snake, this.portalA, this.portalB].map((point) => `${point.x},${point.y}`));
    let spot: Point;
    do {
      spot = { x: Math.floor(Math.random() * GRID_SIZE), y: Math.floor(Math.random() * GRID_SIZE) };
    } while (blocked.has(`${spot.x},${spot.y}`));
    this.food = spot;
  }

  private refreshHud(): void {
    this.scoreEl.textContent = String(this.score);
    this.bestEl.textContent = String(this.best);
    this.speedEl.textContent = `${(BASE_STEP_MS / this.stepMs).toFixed(1)}x`;
    this.wallsEl.textContent = this.wallMode === 'death' ? 'Deadly' : 'Portal wrap';
  }

  private loadBest(): number {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) ? value : 0;
  }

  private updateBest(): void {
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem(LOCAL_STORAGE_KEY, String(this.best));
      this.refreshHud();
    }
  }

  private showOverlay(title: string, text: string): void {
    this.overlay.hidden = false;
    this.overlayTitle.textContent = title;
    this.overlayText.textContent = text;
  }

  private hideOverlay(): void { this.overlay.hidden = true; }

  private draw(alpha: number): void {
    const ctx = this.ctx;
    const { width, height } = this.canvas;
    const cell = width / GRID_SIZE;
    ctx.clearRect(0, 0, width, height);
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#0a1230'); bg.addColorStop(1, '#050914');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);

    ctx.save(); ctx.strokeStyle = 'rgba(77, 247, 255, 0.08)'; ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_SIZE; i++) {
      const p = i * cell;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(width, p); ctx.stroke();
    }
    ctx.restore();

    this.drawPortal(this.portalA, cell, '#ffd84d');
    this.drawPortal(this.portalB, cell, '#ffd84d');
    this.drawFood(cell);
    this.drawSnake(cell, alpha);
    if (this.state === 'paused') { ctx.fillStyle = 'rgba(4, 8, 20, 0.28)'; ctx.fillRect(0, 0, width, height); }
  }

  private drawPortal(point: Point, cell: number, color: string): void {
    const ctx = this.ctx;
    const x = point.x * cell + cell / 2; const y = point.y * cell + cell / 2; const radius = cell * 0.26;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.strokeStyle = color; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, radius * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  private drawFood(cell: number): void {
    const ctx = this.ctx;
    const cx = this.food.x * cell + cell / 2; const cy = this.food.y * cell + cell / 2; const r = cell * 0.2;
    ctx.save(); ctx.fillStyle = '#ff4fd8'; ctx.shadowBlur = 28; ctx.shadowColor = '#ff4fd8';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawSnake(cell: number, alpha: number): void {
    const ctx = this.ctx;
    const palette = ['#4df7ff', '#70f2ff', '#94efff', '#b8f9ff'];
    for (let i = this.snake.length - 1; i >= 0; i--) {
      const current = this.snake[i]; const previous = this.previousSnake[i] ?? current;
      const x = lerp(previous.x, current.x, alpha) * cell; const y = lerp(previous.y, current.y, alpha) * cell;
      const padding = i === 0 ? cell * 0.1 : cell * 0.14; const size = cell - padding * 2; const radius = i === 0 ? 14 : 10;
      const color = i === 0 ? '#c8ff58' : palette[i % palette.length];
      ctx.save(); ctx.shadowBlur = i === 0 ? 28 : 18; ctx.shadowColor = color; ctx.fillStyle = color;
      this.roundRect(ctx, x + padding, y + padding, size, size, radius); ctx.fill();
      if (i === 0) {
        const eyeR = cell * 0.055; const headCenterX = x + cell / 2; const headCenterY = y + cell / 2;
        const dx = this.direction.x; const dy = this.direction.y; const sideX = dy; const sideY = -dx;
        ctx.fillStyle = '#09111e'; ctx.beginPath();
        ctx.arc(headCenterX + (dx - sideX * 0.45) * cell * 0.16, headCenterY + (dy - sideY * 0.45) * cell * 0.16, eyeR, 0, Math.PI * 2);
        ctx.arc(headCenterX + (dx + sideX * 0.45) * cell * 0.16, headCenterY + (dy + sideY * 0.45) * cell * 0.16, eyeR, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.arcTo(x + w, y, x + w, y + h, radius); ctx.arcTo(x + w, y + h, x, y + h, radius); ctx.arcTo(x, y + h, x, y, radius); ctx.arcTo(x, y, x + w, y, radius); ctx.closePath();
  }
}
