import { Snake } from './Snake';
import { AudioManager } from '../audio/AudioManager';

export class Game {
    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    private scoreElement: HTMLSpanElement;
    private snake: Snake;
    private audio: AudioManager;
    private score: number = 0;
    private isPaused: boolean = false;
    private loopSpeed: number = 150;
    private lastTime: number = 0;
    private wallMode: 'death' | 'through' = 'death';

    constructor(canvas: HTMLCanvasElement, scoreElement: HTMLSpanElement) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d')!;
        this.scoreElement = scoreElement;
        this.snake = new Snake(20, 20);
        this.audio = new AudioManager();
        this.initControls();
    }

    private initControls() {
        window.addEventListener('keydown', (e) => {
            if (e.key === ' ') {
                this.isPaused = !this.isPaused;
            } else if (e.key === 'w') {
                this.wallMode = this.wallMode === 'death' ? 'through' : 'death';
            } else if (e.key === 'a') {
                this.loopSpeed = Math.max(50, this.loopSpeed - 10);
            } else if (e.key === 'z') {
                this.loopSpeed = Math.min(300, this.loopSpeed + 10);
            }
            this.snake.handleInput(e.key);
        });
    }

    public start() {
        requestAnimationFrame(this.loop.bind(this));
    }

    private loop(time: number) {
        if (!this.isPaused && time - this.lastTime > this.loopSpeed) {
            this.update();
            this.draw();
            this.lastTime = time;
        }
        requestAnimationFrame(this.loop.bind(this));
    }

    private update() {
        if (this.snake.update(this.wallMode)) {
            // Collision logic
            if (this.snake.ateFood()) {
                this.score += 10;
                this.scoreElement.innerText = this.score.toString();
                this.audio.playDrum('kick');
            }
        } else {
            // Death
            this.audio.playDrum('snare');
            this.score = 0;
            this.snake = new Snake(20, 20);
        }
    }

    private draw() {
        this.ctx.fillStyle = 'black';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.snake.draw(this.ctx);
    }
}
