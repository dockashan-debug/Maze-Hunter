import { Game } from './core/Game.js';

let game;
try {
  game = new Game(document.querySelector('#dungeon'));
} catch (error) {
  document.querySelector('#start').disabled = true;
  document.querySelector('#menu-error').textContent = 'The dungeon needs a browser with WebGL 2.';
  console.error(error);
}
