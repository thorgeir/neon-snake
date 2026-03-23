import { AudioManager } from '../audio/AudioManager';

type Point = { x: number; y: number };
type Direction = Point;
type WallMode = 'death' | 'wrap' | 'bounce';
type GameState = 'ready' | 'running' | 'paused' | 'dead';
type PowerType = 'wrap' | 'bounce' | 'slowmo' | 'laser' | 'pistol' | 'shotgun' | 'auto';
type StepResult = { ateFood: boolean; died: boolean; usedPortal: boolean; atePower: boolean; bounced: boolean };
type Projectile = { from: Point; to: Point; ttl: number; color: string };
type PowerUp = { position: Point; type: PowerType } | null;
type WeaponState = { type: Extract<PowerType, 'laser' | 'pistol' | 'shotgun' | 'auto'>; ammo: number } | null;
type TimedEffect = { type: Extract<PowerType, 'wrap' | 'bounce' | 'slowmo'>; expiresAt: number } | null;

const GRID_SIZE = 20;
const BASE_STEP_MS = 170;
const MIN_STEP_MS = 70;
const MAX_STEP_MS = 260;
const LOCAL_STORAGE_KEY = 'neon-snake-best-score';
const POWERUP_TYPES: PowerType[] = ['wrap', 'bounce', 'slowmo', 'laser', 'pistol', 'shotgun', 'auto'];
const DIRS: Record<string, Direction> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rand = (n: number): number => Math.floor(Math.random() * n);

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly scoreEl: HTMLElement;
  private readonly bestEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly wallsEl: HTMLElement;
  private readonly powerEl: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlayText: HTMLElement;
  private readonly audio = new AudioManager();

  private state: GameState = 'ready';
  private wallMode: WallMode = 'death';
  private score = 0;
  private best = 0;
  private baseStepMs = BASE_STEP_MS;
  private accumulator = 0;
  private lastFrameTime = 0;
  private powerUp: PowerUp = null;
  private activeEffect: TimedEffect = null;
  private weapon: WeaponState = null;
  private asteroids: Point[] = [];
  private projectiles: Projectile[] = [];
  private effectClock = 0;
  private pendingInstantTurn = false;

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
    this.powerEl = this.byId('power');
    this.overlay = this.byId('overlay');
    this.overlayTitle = this.byId('overlayTitle');
    this.overlayText = this.byId('overlayText');
    this.best = this.loadBest();
    this.resetRound();
    this.bindEvents();
    this.refreshHud();
    this.hideOverlay();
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
        if (this.state === 'running') this.applyDirectionNow(DIRS[key]);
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
      if (key.toLowerCase() === 'a') { this.baseStepMs = Math.max(MIN_STEP_MS, this.baseStepMs - 12); this.refreshHud(); return; }
      if (key.toLowerCase() === 'z') { this.baseStepMs = Math.min(MAX_STEP_MS, this.baseStepMs + 12); this.refreshHud(); return; }
      if (key.toLowerCase() === 'r') { this.restart(); return; }
      if (key.toLowerCase() === 'x' && this.state === 'running') this.fireWeapon();
    });
  }

  private applyDirectionNow(next: Direction): void {
    const current = this.pendingInstantTurn ? this.queuedDirection : this.direction;
    if (next.x === -current.x && next.y === -current.y) return;
    this.queuedDirection = next;
    if (!this.pendingInstantTurn && (next.x !== this.direction.x || next.y !== this.direction.y)) {
      this.pendingInstantTurn = true;
      this.accumulator = this.currentStepMs();
    }
  }

  private readonly frame = (time: number): void => {
    if (!this.lastFrameTime) this.lastFrameTime = time;
    let delta = time - this.lastFrameTime;
    this.lastFrameTime = time;
    if (delta > 120) delta = 120;

    this.effectClock += delta;
    this.tickEffects();
    this.tickProjectiles(delta);

    if (this.state === 'running') {
      this.accumulator += delta;
      const stepMs = this.currentStepMs();
      while (this.accumulator >= stepMs) {
        this.accumulator -= stepMs;
        const result = this.step();
        if (result.usedPortal) this.audio.play('portal');
        if (result.ateFood) this.audio.play('eat');
        if (result.atePower) this.audio.play('powerup');
        if (result.bounced) this.audio.play('bounce');
        if (result.died) {
          this.audio.play('die');
          this.state = 'dead';
          this.showOverlay('Game over', 'Arrow key to restart. R also works if you enjoy redundancy.');
          this.accumulator = 0;
          break;
        }
      }
    }

    const alpha = this.state === 'running' ? this.accumulator / this.currentStepMs() : 1;
    this.draw(alpha);
    requestAnimationFrame(this.frame);
  };

  private restart(): void {
    this.score = 0;
    this.baseStepMs = BASE_STEP_MS;
    this.state = 'running';
    this.accumulator = 0;
    this.projectiles = [];
    this.activeEffect = null;
    this.weapon = null;
    this.pendingInstantTurn = false;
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
    this.asteroids = [];
    this.powerUp = null;
    this.spawnFood();
    this.spawnAsteroid();
    this.spawnAsteroid();
  }

  private step(): StepResult {
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.direction = this.queuedDirection;
    this.pendingInstantTurn = false;
    let bounced = false;
    let newHead: Point = { x: this.snake[0].x + this.direction.x, y: this.snake[0].y + this.direction.y };
    let usedPortal = false;
    const wallMode = this.effectiveWallMode();

    if (samePoint(newHead, this.portalA)) {
      newHead = { ...this.portalB };
      usedPortal = true;
      this.relocatePortals();
    } else if (samePoint(newHead, this.portalB)) {
      newHead = { ...this.portalA };
      usedPortal = true;
      this.relocatePortals();
    }

    if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
      if (wallMode === 'wrap') {
        newHead.x = (newHead.x + GRID_SIZE) % GRID_SIZE;
        newHead.y = (newHead.y + GRID_SIZE) % GRID_SIZE;
      } else if (wallMode === 'bounce') {
        this.direction = { x: -this.direction.x, y: -this.direction.y };
        this.queuedDirection = this.direction;
        newHead = { x: this.snake[0].x + this.direction.x, y: this.snake[0].y + this.direction.y };
        bounced = true;
      } else {
        this.updateBest();
        return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
      }
    }

    const hitsAsteroid = this.asteroids.find((rock) => samePoint(rock, newHead));
    if (hitsAsteroid) {
      if (wallMode === 'bounce') {
        this.direction = { x: -this.direction.x, y: -this.direction.y };
        this.queuedDirection = this.direction;
        newHead = { ...this.snake[0] };
        bounced = true;
      } else {
        this.updateBest();
        return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
      }
    }

    const growing = samePoint(newHead, this.food);
    const atePower = !!this.powerUp && samePoint(newHead, this.powerUp.position);
    const bodyToCheck = growing ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((segment) => samePoint(segment, newHead))) {
      this.updateBest();
      return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
    }

    this.snake.unshift(newHead);
    if (growing) {
      this.score += 10;
      this.spawnFood();
      if (Math.random() < 0.45 && !this.powerUp) this.spawnPowerUp();
      if (this.score % 30 === 0 && this.asteroids.length < 6) this.spawnAsteroid();
      this.updateBest();
    } else {
      this.snake.pop();
    }

    if (atePower && this.powerUp) {
      this.applyPowerUp(this.powerUp.type);
      this.powerUp = null;
    }

    this.refreshHud();
    return { ateFood: growing, died: false, usedPortal, atePower, bounced };
  }

  private currentStepMs(): number {
    return this.activeEffect?.type === 'slowmo' ? Math.min(MAX_STEP_MS + 70, this.baseStepMs * 1.6) : this.baseStepMs;
  }

  private effectiveWallMode(): WallMode {
    if (this.activeEffect?.type === 'wrap') return 'wrap';
    if (this.activeEffect?.type === 'bounce') return 'bounce';
    return this.wallMode;
  }

  private tickEffects(): void {
    if (this.activeEffect && this.effectClock >= this.activeEffect.expiresAt) this.activeEffect = null;
  }

  private spawnFood(): void { this.food = this.randomFreeCell(); }
  private spawnAsteroid(): void { this.asteroids.push(this.randomFreeCell()); }
  private spawnPowerUp(): void { this.powerUp = { position: this.randomFreeCell(), type: POWERUP_TYPES[rand(POWERUP_TYPES.length)] }; }

  private relocatePortals(): void {
    this.portalA = this.randomFreeCell();
    this.portalB = this.randomFreeCell();
  }

  private randomFreeCell(): Point {
    const blocked = new Set<string>([
      ...this.snake.map((p) => `${p.x},${p.y}`),
      ...this.asteroids.map((p) => `${p.x},${p.y}`),
      `${this.food.x},${this.food.y}`,
      `${this.portalA.x},${this.portalA.y}`,
      `${this.portalB.x},${this.portalB.y}`,
      ...(this.powerUp ? [`${this.powerUp.position.x},${this.powerUp.position.y}`] : []),
    ]);
    let spot: Point;
    do { spot = { x: rand(GRID_SIZE), y: rand(GRID_SIZE) }; } while (blocked.has(`${spot.x},${spot.y}`));
    return spot;
  }

  private applyPowerUp(type: PowerType): void {
    if (type === 'wrap' || type === 'bounce' || type === 'slowmo') {
      this.activeEffect = { type, expiresAt: this.effectClock + 8000 };
      return;
    }
    const ammo = type === 'laser' ? 3 : type === 'pistol' ? 6 : type === 'shotgun' ? 3 : 14;
    this.weapon = { type, ammo };
  }

  private fireWeapon(): void {
    if (!this.weapon) return;
    const head = this.snake[0];
    const removed: Point[] = [];
    const color = this.weapon.type === 'laser' ? '#ff4fd8' : this.weapon.type === 'shotgun' ? '#ffd84d' : this.weapon.type === 'auto' ? '#9b6bff' : '#4df7ff';
    const lanes = this.weapon.type === 'shotgun'
      ? [0, -1, 1]
      : [0];

    for (const lane of lanes) {
      for (let i = 1; i < GRID_SIZE; i++) {
        const target = { x: head.x + this.direction.x * i + (this.direction.y !== 0 ? lane : 0), y: head.y + this.direction.y * i + (this.direction.x !== 0 ? lane : 0) };
        if (target.x < 0 || target.x >= GRID_SIZE || target.y < 0 || target.y >= GRID_SIZE) break;
        const rockIndex = this.asteroids.findIndex((rock) => samePoint(rock, target));
        if (rockIndex >= 0) {
          removed.push(this.asteroids[rockIndex]);
          this.asteroids.splice(rockIndex, 1);
          if (this.weapon.type !== 'laser') break;
        }
      }
    }

    const maxDistance = this.weapon.type === 'pistol' ? 4 : this.weapon.type === 'auto' ? 6 : GRID_SIZE;
    this.projectiles.push({ from: { ...head }, to: { x: head.x + this.direction.x * maxDistance, y: head.y + this.direction.y * maxDistance }, ttl: 120, color });
    this.weapon.ammo -= 1;
    if (this.weapon.ammo <= 0) this.weapon = null;
    if (removed.length === 0 && this.weapon?.type === 'laser') this.projectiles[0].ttl = 180;
    this.audio.play('shoot');
    this.refreshHud();
  }

  private tickProjectiles(delta: number): void {
    this.projectiles = this.projectiles.map((beam) => ({ ...beam, ttl: beam.ttl - delta })).filter((beam) => beam.ttl > 0);
  }

  private refreshHud(): void {
    this.scoreEl.textContent = String(this.score);
    this.bestEl.textContent = String(this.best);
    this.speedEl.textContent = `${(BASE_STEP_MS / this.currentStepMs()).toFixed(1)}x`;
    const mode = this.effectiveWallMode();
    this.wallsEl.textContent = mode === 'death' ? 'Deadly' : mode === 'wrap' ? 'Wrap' : 'Bounce';
    const effectLabel = this.activeEffect ? this.activeEffect.type.toUpperCase() : this.weapon ? `${this.weapon.type.toUpperCase()} ${this.weapon.ammo}` : 'None';
    this.powerEl.textContent = effectLabel;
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
    bg.addColorStop(0, this.activeEffect?.type === 'slowmo' ? '#1b123a' : '#0a1230');
    bg.addColorStop(1, '#050914');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);

    ctx.save(); ctx.strokeStyle = 'rgba(77, 247, 255, 0.08)'; ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_SIZE; i++) {
      const p = i * cell;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, height); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(width, p); ctx.stroke();
    }
    ctx.restore();

    for (const rock of this.asteroids) this.drawAsteroid(rock, cell);
    this.drawPortal(this.portalA, cell, '#ffd84d');
    this.drawPortal(this.portalB, cell, '#ffd84d');
    this.drawFood(cell);
    if (this.powerUp) this.drawPowerUp(cell, this.powerUp);
    this.drawSnake(cell, alpha);
    this.drawProjectiles(cell);
    if (this.state === 'paused') { ctx.fillStyle = 'rgba(4, 8, 20, 0.28)'; ctx.fillRect(0, 0, width, height); }
  }

  private drawAsteroid(point: Point, cell: number): void {
    const ctx = this.ctx;
    const x = point.x * cell + cell * 0.16; const y = point.y * cell + cell * 0.16; const size = cell * 0.68;
    ctx.save(); ctx.fillStyle = '#ff9f40'; ctx.shadowBlur = 18; ctx.shadowColor = '#ff9f40';
    this.roundRect(ctx, x, y, size, size, 8); ctx.fill(); ctx.restore();
  }

  private drawPowerUp(cell: number, powerUp: { position: Point; type: PowerType }): void {
    const color = powerUp.type === 'wrap' ? '#4df7ff' : powerUp.type === 'bounce' ? '#ffd84d' : powerUp.type === 'slowmo' ? '#9b6bff' : '#ff4fd8';
    const ctx = this.ctx;
    const x = powerUp.position.x * cell + cell / 2; const y = powerUp.position.y * cell + cell / 2;
    ctx.save(); ctx.shadowBlur = 24; ctx.shadowColor = color; ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, cell * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1120'; ctx.font = `${cell * 0.28}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(powerUp.type[0].toUpperCase(), x, y + 1); ctx.restore();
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
      const color = i === 0 ? (this.weapon ? '#ff4fd8' : this.activeEffect?.type === 'bounce' ? '#ffd84d' : '#c8ff58') : palette[i % palette.length];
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

  private drawProjectiles(cell: number): void {
    const ctx = this.ctx;
    for (const beam of this.projectiles) {
      ctx.save(); ctx.strokeStyle = beam.color; ctx.lineWidth = 5; ctx.shadowBlur = 18; ctx.shadowColor = beam.color;
      ctx.beginPath();
      ctx.moveTo((beam.from.x + 0.5) * cell, (beam.from.y + 0.5) * cell);
      ctx.lineTo((beam.to.x + 0.5) * cell, (beam.to.y + 0.5) * cell);
      ctx.stroke(); ctx.restore();
    }
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.arcTo(x + w, y, x + w, y + h, radius); ctx.arcTo(x + w, y + h, x, y + h, radius); ctx.arcTo(x, y + h, x, y, radius); ctx.arcTo(x, y, x + w, y, radius); ctx.closePath();
  }
}
