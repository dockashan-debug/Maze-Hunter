import { Game } from './core/Game.js';
import { runtimeMessage } from './core/RuntimeFailure.js';

let game;
try {
  game = new Game(document.querySelector('#dungeon'));
} catch (error) {
  document.querySelector('#start').disabled = true;
  document.querySelector('#menu-error').textContent = runtimeMessage(error);
  console.error(error);
}

if (import.meta.hot) import.meta.hot.dispose(() => game?.dispose());
