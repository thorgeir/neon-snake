import { AudioManager } from '../audio/AudioManager';
import { BASE_STEP_MS, DIRS, GRID_SIZE, LOCAL_STORAGE_KEY, MAX_STEP_MS, MIN_STEP_MS } from '../config/game';
import type { Direction, GameState, Point, PowerUp, Projectile, StepResult, TimedEffect, WallMode, WeaponState } from '../types/game';
import { samePoint } from '../utils/math';
import { applyPowerUp, currentStepMs, effectiveWallMode } from './effects';
import { GameRenderer } from './renderer';
import { initialPortals, initialSnake, randomFreeCell, randomPowerType, type SpawnSnapshot } from './spawn';
import { fireWeapon as resolveWeaponFire } from './weapons';

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameRenderer;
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
    this.renderer = new GameRenderer(ctx);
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
    this.snake = initialSnake();
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.direction = { x: 1, y: 0 };
    this.queuedDirection = { x: 1, y: 0 };
    ({ portalA: this.portalA, portalB: this.portalB } = initialPortals());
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
      const next = applyPowerUp(this.powerUp.type, this.effectClock);
      this.activeEffect = next.activeEffect ?? this.activeEffect;
      this.weapon = next.weapon ?? this.weapon;
      this.powerUp = null;
    }

    this.refreshHud();
    return { ateFood: growing, died: false, usedPortal, atePower, bounced };
  }

  private currentStepMs(): number {
    return currentStepMs(this.baseStepMs, this.activeEffect);
  }

  private effectiveWallMode(): WallMode {
    return effectiveWallMode(this.wallMode, this.activeEffect);
  }

  private tickEffects(): void {
    if (this.activeEffect && this.effectClock >= this.activeEffect.expiresAt) this.activeEffect = null;
  }

  private snapshot(): SpawnSnapshot {
    return {
      snake: this.snake,
      asteroids: this.asteroids,
      food: this.food,
      portalA: this.portalA,
      portalB: this.portalB,
      powerUp: this.powerUp,
    };
  }

  private spawnFood(): void { this.food = randomFreeCell(this.snapshot()); }
  private spawnAsteroid(): void { this.asteroids.push(randomFreeCell(this.snapshot())); }
  private spawnPowerUp(): void { this.powerUp = { position: randomFreeCell(this.snapshot()), type: randomPowerType() }; }
  private relocatePortals(): void { this.portalA = randomFreeCell(this.snapshot()); this.portalB = randomFreeCell(this.snapshot()); }

  private fireWeapon(): void {
    const result = resolveWeaponFire(this.weapon, this.snake[0], this.direction, this.asteroids);
    if (!result) return;
    this.weapon = result.weapon;
    this.asteroids = result.asteroids;
    this.projectiles.push(result.projectile);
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
    this.powerEl.textContent = this.activeEffect ? this.activeEffect.type.toUpperCase() : this.weapon ? `${this.weapon.type.toUpperCase()} ${this.weapon.ammo}` : 'None';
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
    this.renderer.draw({
      width: this.canvas.width,
      height: this.canvas.height,
      gridSize: GRID_SIZE,
      alpha,
      state: this.state,
      snake: this.snake,
      previousSnake: this.previousSnake,
      direction: this.direction,
      food: this.food,
      portalA: this.portalA,
      portalB: this.portalB,
      asteroids: this.asteroids,
      powerUp: this.powerUp,
      projectiles: this.projectiles,
      weapon: this.weapon,
      activeEffect: this.activeEffect,
    });
  }
}
