import { config } from '../config.js';
import { attackCueDuration, damageCueDuration, rewardCueDuration } from '../world/VisualEffects.js';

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

  hit(enemy, damage, time, y) {
    const label = document.createElement('span');
    label.textContent = damage;
    label.className = 'damage-number';
    this.damageLayer.append(label);
    this.hits.push({ x: enemy.x, y, z: enemy.z, time, label });
  }

  drawHits(time, project, reducedMotion) {
    for (let index = this.hits.length - 1; index >= 0; index--) {
      const { x, y, z, time: start, label } = this.hits[index];
      const age = Math.max(0, time - start);
      if (age >= 0.75) {
        label.remove();
        this.hits.splice(index, 1);
        continue;
      }
      const point = project(x, y + (reducedMotion ? 0 : age * 0.45), z);
      label.hidden = !point;
      if (!point) continue;
      label.style.left = `${(1 + point.x) * 50}%`;
      label.style.top = `${(1 - point.y) * 50}%`;
      label.style.opacity = reducedMotion ? 1 : Math.min(1, (0.75 - age) * 3);
    }
  }

  drawFeedback(effects, health, reducedMotion) {
    const attack = effects.time - effects.attackAt < attackCueDuration;
    const damage = Math.max(0, 1 - (effects.time - effects.damageAt) / damageCueDuration);
    const reward = Math.max(0, 1 - (effects.time - effects.rewardAt) / rewardCueDuration);
    const cue = reward > 0 ? effects.rewardKind : '';
    const crosshair = attack ? effects.attackHit ? 'hit' : 'swing' : '';
    const tint = damage > 0 ? 'hurt' : cue === 'portal' ? 'portal' : '';
    const strength = reducedMotion ? 0 : Math.round((damage > 0 ? damage ** 2 : cue === 'portal' ? reward * 0.55 : 0) * 100) / 100;
    if (this.crosshair.dataset.attack !== crosshair) this.crosshair.dataset.attack = crosshair;
    if (this.root.dataset.reward !== cue) this.root.dataset.reward = cue;
    if (this.root.dataset.tint !== tint) this.root.dataset.tint = tint;
    this.root.toggleAttribute('data-hurt', damage > 0);
    this.root.toggleAttribute('data-low-health', health <= config.maxHealth * 0.25);
    if (this.strength !== strength) {
      this.strength = strength;
      this.root.style.setProperty('--feedback-opacity', strength);
    }
  }

  clearHits() {
    this.hits.length = 0;
    this.damageLayer.replaceChildren();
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
