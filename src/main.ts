import { Game } from './core/Game';
import { getInviteFromUrl, loadSavedGroup, resolveInvite, saveGroup } from './leaderboard/client';

async function boot(): Promise<void> {
  const canvas = document.getElementById('gameCanvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Canvas element not found');
  }

  const inviteFromUrl = getInviteFromUrl();
  let group = loadSavedGroup();
  if (inviteFromUrl) {
    try {
      group = await resolveInvite(inviteFromUrl);
      saveGroup(group);
      history.replaceState({}, '', new URL(window.location.href).pathname + `?invite=${encodeURIComponent(inviteFromUrl)}`);
    } catch (error) {
      console.error(error);
    }
  }

  const game = new Game(canvas, group);
  game.start();
  (window as Window & { neonSnakeGame?: Game }).neonSnakeGame = game;

  let startX = 0;
  let startY = 0;
  canvas.addEventListener('touchstart', (event) => {
    const touch = event.touches[0];
    if (!touch) return;
    startX = touch.clientX;
    startY = touch.clientY;
  }, { passive: true });

  canvas.addEventListener('touchend', (event) => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
    const key = Math.abs(dx) > Math.abs(dy)
      ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft')
      : (dy > 0 ? 'ArrowDown' : 'ArrowUp');
    window.dispatchEvent(new KeyboardEvent('keydown', { key }));
  }, { passive: true });
}

void boot();

const createGroupBtn = document.getElementById('createGroupBtn');
if (createGroupBtn) {
  createGroupBtn.addEventListener('click', () => {
    void (window as Window & { neonSnakeGame?: Game }).neonSnakeGame?.createChallengeGroup();
  });
}
