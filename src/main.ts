import './style.css';
import { GameAudio } from './audio';
import { Game } from './game/game';
import { UI } from './ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

function showBootError(error: unknown) {
  console.error(error);
  const el = document.getElementById('boot-error');
  if (el) {
    el.classList.remove('hidden');
    el.classList.add('flex');
  }
}

try {
  if (!canvas) throw new Error('Missing #game-canvas');
  const audio = new GameAudio();
  const ui = new UI();
  const game = new Game(canvas, ui, audio);
  if (import.meta.env.DEV) {
    (window as unknown as { __game: Game }).__game = game;
  }
} catch (error) {
  showBootError(error);
}
