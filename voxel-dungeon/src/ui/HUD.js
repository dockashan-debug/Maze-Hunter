export class HUD {
  root = document.querySelector('#hud');
  health = document.querySelector('#health');
  healthValue = document.querySelector('#health-value');
  level = document.querySelector('#level');
  coins = document.querySelector('#coins');
  keys = document.querySelector('#keys');
  prompt = document.querySelector('#prompt');
  message = document.querySelector('#message');
  crosshair = document.querySelector('.crosshair');
  damageLayer = document.querySelector('#damage-numbers');
  hits = [];

  hit(enemy, damage, time) {
    const label = document.createElement('span');
    label.textContent = damage;
    label.className = 'damage-number';
    this.damageLayer.append(label);
    this.hits.push({ x: enemy.x, z: enemy.z, time, label });
    this.crosshair.classList.add('hit');
  }

  drawHits(time, project) {
    for (let index = this.hits.length - 1; index >= 0; index--) {
      const { x, z, time: start, label } = this.hits[index];
      const age = Math.max(0, time - start);
      if (age >= 0.75) {
        label.remove();
        this.hits.splice(index, 1);
        continue;
      }
      const point = project(x, 1.38 + age * 0.55, z);
      label.hidden = !point;
      if (!point) continue;
      label.style.left = `${(1 + point.x) * 50}%`;
      label.style.top = `${(1 - point.y) * 50}%`;
      label.style.opacity = Math.min(1, (0.75 - age) * 3);
    }
    this.crosshair.classList.toggle('hit', this.hits.some(hit => time - hit.time < 0.16));
  }

  clearHits() {
    this.hits.length = 0;
    this.damageLayer.replaceChildren();
    this.crosshair.classList.remove('hit');
  }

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
