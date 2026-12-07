export class HUD {
  root = document.querySelector('#hud');
  health = document.querySelector('#health');
  healthValue = document.querySelector('#health-value');
  level = document.querySelector('#level');
  coins = document.querySelector('#coins');
  keys = document.querySelector('#keys');
  prompt = document.querySelector('#prompt');
  message = document.querySelector('#message');

  update({ health, level, levels, coins = 0, keys = 0, prompt = '', message = '' }) {
    this.health.value = health;
    this.setText(this.healthValue, health);
    this.setText(this.level, `Depth ${level} / ${levels}`);
    this.setText(this.coins, coins);
    this.setText(this.keys, keys);
    this.prompt.hidden = !prompt;
    this.setText(this.prompt.lastElementChild, prompt);
    this.setText(this.message, message);
  }

  setText(element, value) {
    if (element.textContent !== String(value)) element.textContent = value;
  }
}
