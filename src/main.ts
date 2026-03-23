import { Game } from './core/Game';

const canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
const scoreElement = document.getElementById('score') as HTMLSpanElement;

const game = new Game(canvas, scoreElement);
game.start();
