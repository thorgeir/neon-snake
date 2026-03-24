import { AudioManager } from '../audio/AudioManager';
import type { GroupInfo } from '../leaderboard/client';
import type { LeaderboardScore } from '../leaderboard/client';
import { applyInviteToUrl, createGroup, fetchLeaderboard, loadSavedName, makeInviteUrl, saveGroup, saveName, startRun, submitScore } from '../leaderboard/client';
import { BASE_STEP_MS, DIRS, GRID_SIZE, LOCAL_STORAGE_KEY, MAX_STEP_MS, MIN_STEP_MS } from '../config/game';
import type { Direction, GameState, Mine, Particle, Point, PowerUp, Projectile, ScorePopup, StepResult, TimedEffect, WallMode, WeaponState } from '../types/game';
import { samePoint } from '../utils/math';
import { applyPowerUp, currentStepMs, effectiveWallMode } from './effects';
import { GameRenderer } from './renderer';
import { initialPortals, initialSnake, randomFreeCell, randomPowerType, type SpawnSnapshot } from './spawn';
import { fireWeapon as resolveWeaponFire } from './weapons';

const MINE_ARM_DELAY = 2400;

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
  private readonly groupStatusEl: HTMLElement;
  private readonly shareRowEl: HTMLElement;
  private readonly shareUrlEl: HTMLElement;
  private readonly leaderboardListEl: HTMLOListElement;
  private readonly audio = new AudioManager();
  private group: GroupInfo | null;
  private runToken: string | null = null;
  private runStartedAt = 0;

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
  private mines: Mine[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private scorePopups: ScorePopup[] = [];
  private eatFlash = 0;
  private headPunch = 0;
  private deathFlash = 0;
  private effectClock = 0;
  private nextMineSpawnAt = 0;
  private inputQueue: Direction[] = [];
  private snake: Point[] = [];
  private previousSnake: Point[] = [];
  private direction: Direction = { x: 1, y: 0 };
  private previousDirection: Direction = { x: 1, y: 0 };
  private queuedDirection: Direction = { x: 1, y: 0 };
  private food: Point = { x: 0, y: 0 };
  private portalA: Point = { x: 0, y: 0 };
  private portalB: Point = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement, group: GroupInfo | null = null) {
    this.canvas = canvas;
    this.group = group;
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
    this.groupStatusEl = this.byId('groupStatus');
    this.shareRowEl = this.byId('shareRow');
    this.shareUrlEl = this.byId('shareUrl');
    this.leaderboardListEl = this.byId('leaderboardList') as HTMLOListElement;
    this.best = this.loadBest();
    this.resetRound();
    this.bindEvents();
    this.refreshHud();
    this.hideOverlay();
    this.renderGroupPanel();
    this.draw(1);
    void this.restart();
  }

  start(): void { requestAnimationFrame(this.frame); }

  private byId(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing element #${id}`);
    return el;
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', () => {
      this.audio.resume();
      if (this.state === 'ready' || this.state === 'dead') {
        void this.restart();
        this.state = 'running';
        this.hideOverlay();
      }
    });

    window.addEventListener('keydown', (event) => {
      const keyMap: Record<string, string> = { a: 'ArrowLeft', s: 'ArrowDown', d: 'ArrowRight', w: 'ArrowUp', A: 'ArrowLeft', S: 'ArrowDown', D: 'ArrowRight', W: 'ArrowUp' };
      const key = keyMap[event.key] ?? event.key;
      if (key in DIRS) {
        event.preventDefault();
        this.audio.resume();
        if (this.state === 'ready' || this.state === 'dead') {
          void this.restart();
          this.state = 'running';
          this.hideOverlay();
        }
        if (this.state === 'running') {
          const dir = DIRS[key];
          const queued = this.inputQueue[0] ?? this.direction;
          if (dir.x === queued.x && dir.y === queued.y) {
            this.fireWeapon();
          } else {
            this.enqueueDirection(dir);
          }
        }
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
      if (key.toLowerCase() === 'r') { void this.restart(); return; }
      if (key.toLowerCase() === 'x' && this.state === 'running') this.fireWeapon();
    });
  }

  private enqueueDirection(next: Direction): void {
    const last = this.inputQueue[this.inputQueue.length - 1] ?? this.queuedDirection;
    if (next.x === -last.x && next.y === -last.y) return;
    if (next.x === last.x && next.y === last.y) return;
    if (this.inputQueue.length < 2) this.inputQueue.push(next);
  }

  private readonly frame = (time: number): void => {
    if (!this.lastFrameTime) this.lastFrameTime = time;
    let delta = time - this.lastFrameTime;
    this.lastFrameTime = time;
    if (delta > 120) delta = 120;
    this.effectClock += delta;
    this.tickEffects();
    this.tickProjectiles(delta);
    this.tickParticles(delta);
    this.tickScorePopups(delta);
    this.tickJuice(delta);
    if (this.state === 'running') this.tickMineSpawner();

    if (this.state === 'running') {
      this.accumulator += delta;
      const stepMs = this.currentStepMs();
      while (this.accumulator >= stepMs) {
        this.accumulator -= stepMs;
        const result = this.step();
        if (result.usedPortal) this.audio.play('portal');
        if (result.ateFood) this.audio.play('eat');
        if (result.atePower) this.audio.play('powerup');
        if (result.died) {
          this.audio.play('die');
          this.spawnDeathScene();
          this.state = 'dead';
          this.showOverlay('Game over', 'Arrow key to restart. R also works if you enjoy redundancy.');
          void this.maybeHandleLeaderboardSubmit();
          this.accumulator = 0;
          break;
        }
      }
    }

    const alpha = this.state === 'running' ? this.accumulator / this.currentStepMs() : 1;
    this.draw(alpha);
    requestAnimationFrame(this.frame);
  };

  private async restart(): Promise<void> {
    this.score = 0;
    this.baseStepMs = BASE_STEP_MS;
    this.state = 'running';
    this.accumulator = 0;
    this.projectiles = [];
    this.particles = [];
    this.scorePopups = [];
    this.eatFlash = 0;
    this.headPunch = 0;
    this.deathFlash = 0;
    this.activeEffect = null;
    this.weapon = null;
    this.inputQueue = [];
    this.resetRound();
    this.refreshHud();
    this.hideOverlay();
    this.runStartedAt = Date.now();
    this.runToken = null;
    if (this.group) {
      try {
        const run = await startRun(this.group.inviteToken);
        this.runToken = run.runToken;
      } catch (error) {
        console.error(error);
      }
    }
  }

  private resetRound(): void {
    this.snake = initialSnake();
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.direction = { x: 1, y: 0 };
    this.previousDirection = { x: 1, y: 0 };
    this.queuedDirection = { x: 1, y: 0 };
    ({ portalA: this.portalA, portalB: this.portalB } = initialPortals());
    this.mines = [];
    this.powerUp = null;
    this.spawnFood();
    this.spawnMine();
    this.spawnMine();
    this.nextMineSpawnAt = this.effectClock + 3200;
  }

  private step(): StepResult {
    this.previousSnake = this.snake.map((segment) => ({ ...segment }));
    this.previousDirection = this.direction;
    this.consumeNextDirection();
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
      } else {
        this.updateBest();
        return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
      }
    }

    const armedMine = this.mines.find((mine) => mine.armedAt <= this.effectClock && mine.x === newHead.x && mine.y === newHead.y);
    if (armedMine) {
      this.updateBest();
      return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
    }

    const magnetized = this.activeEffect?.type === 'magnet' && Math.abs(newHead.x - this.food.x) <= 1 && Math.abs(newHead.y - this.food.y) <= 1;
    const growing = samePoint(newHead, this.food) || magnetized;
    const atePower = !!this.powerUp && samePoint(newHead, this.powerUp.position);
    const bodyToCheck = growing ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((segment) => samePoint(segment, newHead))) {
      this.updateBest();
      return { ateFood: false, died: true, usedPortal, atePower: false, bounced };
    }

    this.snake.unshift(newHead);
    if (growing) {
      this.score += 10;
      const scorePoint = { ...this.food };
      this.spawnScorePopup(scorePoint, 10, '#ffffff');
      this.spawnEatParticles(scorePoint);
      this.spawnFood();
      if (Math.random() < 0.45 && !this.powerUp) this.spawnPowerUp();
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

  private consumeNextDirection(): void {
    const next = this.inputQueue.shift();
    if (!next) return;
    if (next.x === -this.direction.x && next.y === -this.direction.y) return;
    this.direction = next;
    this.queuedDirection = next;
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

  private tickMineSpawner(): void {
    if (this.effectClock < this.nextMineSpawnAt) return;
    this.spawnMine();
    const activeCount = this.mines.filter((mine) => mine.armedAt <= this.effectClock).length;
    const baseDelay = activeCount > 5 ? 3600 + (activeCount - 5) * 800 : 1800 + activeCount * 180;
    this.nextMineSpawnAt = this.effectClock + baseDelay + Math.random() * 1200;
  }

  private tickParticles(delta: number): void {
    const dt = delta / 1000;
    this.particles = this.particles
      .map((p) => ({ ...p, x: p.x + p.vx * dt, y: p.y + p.vy * dt, ttl: p.ttl - delta }))
      .filter((p) => p.ttl > 0);
  }

  private tickScorePopups(delta: number): void {
    const dt = delta / 1000;
    this.scorePopups = this.scorePopups
      .map((p) => ({ ...p, y: p.y - dt * 1.25, ttl: p.ttl - delta }))
      .filter((p) => p.ttl > 0);
  }

  private tickJuice(delta: number): void {
    this.eatFlash = Math.max(0, this.eatFlash - delta / 180);
    this.headPunch = Math.max(0, this.headPunch - delta / 140);
    this.deathFlash = Math.max(0, this.deathFlash - delta / 260);
  }

  private spawnScorePopup(at: Point, value: number, color: string): void {
    this.scorePopups.push({ x: at.x + 0.5, y: at.y + 0.35, value, color, ttl: 700, maxTtl: 700, scale: 1 });
  }

  private spawnExplosion(at: Point, color: string, count: number, speedBase: number): void {
    this.particles.push({ x: at.x + 0.5, y: at.y + 0.5, vx: 0, vy: 0, ttl: 340, maxTtl: 340, color, size: 28, kind: 'ring' });
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.45;
      const speed = speedBase * (0.55 + Math.random());
      this.particles.push({
        x: at.x + 0.5,
        y: at.y + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ttl: 420 + Math.random() * 220,
        maxTtl: 640,
        color,
        size: 5 + Math.random() * 6,
        kind: 'spark',
      });
    }
  }

  private spawnEatParticles(at: Point): void {
    const colors = ['#ff4fd8', '#ffffff', '#ffd84d', '#4df7ff'];
    this.eatFlash = 1;
    this.headPunch = 1;
    this.particles.push(
      { x: at.x + 0.5, y: at.y + 0.5, vx: 0, vy: 0, ttl: 380, maxTtl: 380, color: '#ffffff', size: 34, kind: 'ring' },
      { x: at.x + 0.5, y: at.y + 0.5, vx: 0, vy: 0, ttl: 520, maxTtl: 520, color: '#ff4fd8', size: 52, kind: 'ring' },
    );
    for (let i = 0; i < 26; i++) {
      const angle = (Math.PI * 2 * i) / 26 + Math.random() * 0.35;
      const speed = 3.5 + Math.random() * 5.5;
      this.particles.push({
        x: at.x + 0.5,
        y: at.y + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ttl: 520 + Math.random() * 260,
        maxTtl: 780,
        color: colors[i % colors.length],
        size: 7 + Math.random() * 8,
        kind: 'spark',
      });
    }
  }

  private spawnDeathScene(): void {
    this.deathFlash = 1;
    for (const seg of this.snake) this.spawnExplosion(seg, '#ff4fd8', 10, 6.5);
    this.scorePopups.push({ x: this.snake[0].x + 0.5, y: this.snake[0].y + 0.2, value: this.score, color: '#ff4fd8', ttl: 1100, maxTtl: 1100, scale: 1.4 });
  }

  private snapshot(): SpawnSnapshot {
    return {
      snake: this.snake,
      mines: this.mines,
      food: this.food,
      portalA: this.portalA,
      portalB: this.portalB,
      powerUp: this.powerUp,
    };
  }

  private isSafeMineSpawn(point: Point): boolean {
    for (let i = 1; i <= 3; i++) {
      if (point.x === this.snake[0].x + this.direction.x * i && point.y === this.snake[0].y + this.direction.y * i) return false;
    }
    return !this.snake.some((seg) => Math.abs(seg.x - point.x) + Math.abs(seg.y - point.y) <= 1);
  }

  private spawnFood(): void { this.food = randomFreeCell(this.snapshot()); }
  private spawnMine(): void {
    let tries = 0;
    let point = randomFreeCell(this.snapshot());
    while (tries < 30 && !this.isSafeMineSpawn(point)) {
      point = randomFreeCell(this.snapshot());
      tries += 1;
    }
    this.mines.push({ ...point, armedAt: this.effectClock + MINE_ARM_DELAY });
  }
  private spawnPowerUp(): void { this.powerUp = { position: randomFreeCell(this.snapshot()), type: randomPowerType() }; }
  private relocatePortals(): void { this.portalA = randomFreeCell(this.snapshot()); this.portalB = randomFreeCell(this.snapshot()); }

  private fireWeapon(): void {
    const result = resolveWeaponFire(this.weapon, this.snake[0], this.direction, this.mines.map(({ x, y }) => ({ x, y })));
    if (!result) return;
    const hitKeys = new Set(result.hits.map((hit) => `${hit.x},${hit.y}`));
    this.weapon = result.weapon;
    this.mines = this.mines.filter((mine) => !hitKeys.has(`${mine.x},${mine.y}`));
    this.projectiles.push(...result.projectiles);
    if (result.hits.length > 0) {
      this.score += result.hits.length * 5;
      for (const hit of result.hits) {
        this.spawnExplosion(hit, '#ff9f40', 18, 8.5);
        this.spawnScorePopup(hit, 5, '#ff9f40');
      }
      this.updateBest();
    }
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
    this.wallsEl.textContent = this.effectiveWallMode() === 'death' ? 'Deadly' : 'Wrap';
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

  private async maybeHandleLeaderboardSubmit(): Promise<void> {
    if (!this.group || !this.runToken) return;
    const playerName = window.prompt(`Submit score to ${this.group.name}? Enter your name:`, loadSavedName());
    if (!playerName) return;
    const trimmed = playerName.trim().slice(0, 24);
    if (!trimmed) return;
    saveName(trimmed);
    try {
      const result = await submitScore({
        inviteToken: this.group.inviteToken,
        runToken: this.runToken,
        playerName: trimmed,
        score: this.score,
        durationMs: Math.max(0, Date.now() - this.runStartedAt),
      });
      this.renderLeaderboard(result.scores);
      this.groupStatusEl.textContent = `Joined group: ${this.group.name}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Score submit failed.';
      this.groupStatusEl.textContent = message;
    }
  }

  async createChallengeGroup(): Promise<void> {
    const existing = this.group ? `Current group: ${this.group.name}\n\n` : '';
    const name = window.prompt(`${existing}Create a challenge group name:`, this.group?.name ?? 'Tox challenge');
    if (!name) return;
    const trimmed = name.trim().slice(0, 60);
    if (!trimmed) return;
    try {
      this.group = await createGroup(trimmed);
      saveGroup(this.group);
      applyInviteToUrl(this.group.inviteToken);
      const inviteUrl = makeInviteUrl(this.group.inviteToken);
      await navigator.clipboard.writeText(inviteUrl);
      await this.restart();
      const board = await fetchLeaderboard(this.group.inviteToken);
      this.groupStatusEl.textContent = `Joined group: ${board.group.name}`;
      this.renderLeaderboard(board.scores);
      this.renderGroupPanel();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create group.';
      this.groupStatusEl.textContent = message;
    }
  }

  private renderGroupPanel(): void {
    if (!this.group) {
      this.groupStatusEl.textContent = 'No group joined yet.';
      this.shareRowEl.style.display = 'none';
      this.shareUrlEl.textContent = '';
      this.leaderboardListEl.innerHTML = '';
      applyInviteToUrl(null);
      return;
    }
    const inviteUrl = makeInviteUrl(this.group.inviteToken);
    applyInviteToUrl(this.group.inviteToken);
    this.groupStatusEl.textContent = `Joined group: ${this.group.name}`;
    this.shareRowEl.style.display = 'block';
    this.shareUrlEl.textContent = inviteUrl;
  }

  private renderLeaderboard(scores: LeaderboardScore[]): void {
    this.leaderboardListEl.innerHTML = '';
    if (scores.length === 0) {
      const item = document.createElement('li');
      item.textContent = 'No scores yet. Be the first to embarrass your friends.';
      item.style.color = 'var(--muted)';
      this.leaderboardListEl.appendChild(item);
      return;
    }
    for (const entry of scores.slice(0, 10)) {
      const item = document.createElement('li');
      item.innerHTML = `<strong style="color:var(--cyan)">${entry.player_name}</strong> <span style="color:var(--muted)">—</span> ${entry.score}`;
      this.leaderboardListEl.appendChild(item);
    }
  }

  private draw(alpha: number): void {
    this.renderer.draw({
      width: this.canvas.width,
      height: this.canvas.height,
      gridSize: GRID_SIZE,
      alpha,
      state: this.state,
      timeMs: this.effectClock,
      eatFlash: Math.max(this.eatFlash, this.deathFlash),
      headPunch: this.headPunch,
      snake: this.snake,
      previousSnake: this.previousSnake,
      direction: this.direction,
      previousDirection: this.previousDirection,
      food: this.food,
      portalA: this.portalA,
      portalB: this.portalB,
      mines: this.mines,
      powerUp: this.powerUp,
      projectiles: this.projectiles,
      particles: this.particles,
      scorePopups: this.scorePopups,
      weapon: this.weapon,
      activeEffect: this.activeEffect,
    });
  }
}
