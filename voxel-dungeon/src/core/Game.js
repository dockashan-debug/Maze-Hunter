import { config } from '../config.js';
import { DungeonAudio } from '../gameplay/Audio.js';
import { Enemies } from '../gameplay/Enemies.js';
import { activate, createObjects, findInteraction, interactionPrompt } from '../gameplay/Interactions.js';
import { Inventory } from '../gameplay/Inventory.js';
import { readRun, readSettings, writeRun, writeSettings } from '../gameplay/Save.js';
import { fits } from '../player/Collision.js';
import { Player } from '../player/Player.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { generateDungeon } from '../world/DungeonGenerator.js';
import { VoxelWorld } from '../world/VoxelWorld.js';
import { Input } from './Input.js';
import { Renderer } from './Renderer.js';

export class Game {
  constructor(canvas) {
    this.app = canvas.parentElement;
    this.renderer = new Renderer(canvas);
    this.audio = new DungeonAudio();
    this.settings = readSettings();
    this.savedRun = readRun();
    this.audio.setVolume(this.settings.volume);
    this.input = new Input(canvas, {
      onEscape: () => this.escape(), onUnlock: () => this.pause(), onInteract: () => this.interact(),
    });
    this.hud = new HUD();
    this.menu = new Menu({
      start: () => this.start('new'), continue: () => this.start('continue'),
      resume: () => this.start('resume'), restart: () => this.start('new'),
      settings: () => this.menu.openSettings(this.state),
      home: () => this.show('menu'),
    }, this.settings, (id, value) => {
      this.settings[id] = value;
      this.audio.setVolume(this.settings.volume);
      if (!writeSettings(this.settings)) this.menu.error.textContent = 'Settings could not be saved in this browser.';
    });
    this.loadLevel({ seed: 4242, level: 1 });
    this.show('menu');
    window.addEventListener('pagehide', () => {
      if (this.state === 'playing') this.save();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    requestAnimationFrame(this.frame);
  }

  newSeed() {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }

  loadLevel({ seed, level, coins = 0, keys = 0, health = config.maxHealth, position, used = [] }) {
    this.seed = seed;
    this.level = level;
    this.inventory = new Inventory(coins, keys);
    this.world = new VoxelWorld(generateDungeon(seed));
    this.objects = createObjects(this.world, level);
    for (const object of this.objects) {
      if (object.type === 'portal' || !used.includes(object.id)) continue;
      object.used = true;
      if (object.type === 'door' || object.type === 'secret') this.world.open(object);
    }
    this.player = new Player(position && fits(this.world, position.x, position.z, config.playerRadius)
      ? position : this.world.start);
    this.player.health = health;
    this.enemies = new Enemies(this.world, level);
    this.saveTimer = 0;
    this.accumulator = 0;
    this.hurtTimer = position ? 1 : 0;
    this.message = '';
    this.messageTimer = 0;
    this.renderer.load(this.world, this.objects, this.enemies.active, level);
    const firstTorch = this.world.torches[0];
    this.menuCamera = {
      x: this.world.start.x + 0.6, z: this.world.start.z + 0.59, height: -0.09, pitch: 0.035,
    };
    this.menuCamera.yaw = Math.atan2(this.menuCamera.x - firstTorch.x, this.menuCamera.z - firstTorch.z) + 0.34;
    this.renderer.draw(this.player, 0);
  }

  async start(mode) {
    if (this.starting) return;
    this.starting = true;
    try {
      const capture = this.input.lock();
      this.audio.unlock();
      await capture;
      if (mode === 'new') this.loadLevel({ seed: this.newSeed(), level: 1 });
      if (mode === 'continue') this.loadLevel(this.savedRun);
      this.input.clear();
      this.show('playing');
      if (mode !== 'resume') this.save();
    } catch (error) {
      if (this.input.locked) document.exitPointerLock();
      this.menu.error.textContent = 'Could not enter the dungeon. Click again to retry.';
      console.warn(error);
    } finally {
      this.starting = false;
    }
  }

  show(state, message) {
    this.state = state;
    this.hud.root.hidden = state !== 'playing';
    this.menu.show(state, message, Boolean(this.savedRun));
    if (state === 'paused' && this.saveFailed) this.menu.error.textContent = 'This browser could not save your run for a reload.';
    if (state !== 'playing') {
      if (this.input.locked) document.exitPointerLock();
      this.audio.torch(Infinity, 0);
    }
  }

  escape() {
    if (!this.menu.panel.hidden) {
      document.querySelector('#settings-back').click();
    } else this.pause();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.save();
    this.show('paused');
  }

  save() {
    if (!this.player.health) return;
    const { x, z, yaw, pitch, health } = this.player;
    this.savedRun = { seed: this.seed, level: this.level, ...this.inventory, health,
      position: { x, z, yaw, pitch }, used: this.objects.filter(item => item.used).map(item => item.id) };
    this.saveTimer = 8;
    this.saveFailed = !writeRun(this.savedRun);
  }

  finish(state, message) {
    this.savedRun = null;
    writeRun(null);
    this.show(state, message);
  }

  notify = message => {
    this.message = message;
    this.messageTimer = 2.6;
  };

  damage = (amount, message) => {
    if (this.hurtTimer > 0) return;
    this.hurtTimer = 1;
    this.player.health = Math.max(0, this.player.health - amount);
    this.audio.effect('hurt');
    this.notify(message);
  };

  descend = () => {
    const { coins } = this.inventory;
    if (this.level === config.levels) {
      this.finish('victory', `You escaped with ${coins} ${coins === 1 ? 'coin' : 'coins'}.`);
      return;
    }
    this.loadLevel({ seed: this.newSeed(), level: this.level + 1, coins, health: this.player.health });
    this.notify(`Depth ${this.level}`);
    this.save();
  };

  interact() {
    if (this.state !== 'playing') return;
    const target = findInteraction(this.objects, this.player, this.world);
    if (target && activate(target, this)) this.save();
  }

  update(dt, time) {
    this.player.look(this.input, 0.002 * this.settings.sensitivity, dt);
    this.accumulator += dt;
    while (this.accumulator >= config.fixedStep) {
      this.player.update(this.input, this.world, config.fixedStep);
      this.accumulator -= config.fixedStep;
    }
    if (this.player.stepDistance >= 0.76) {
      this.player.stepDistance -= 0.76;
      this.audio.effect('step');
    }

    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.messageTimer = Math.max(0, this.messageTimer - dt);
    this.enemies.update(this.player, this.world, dt, this.damage);
    if (this.player.height < 0.14 && this.objects.some(object => object.type === 'trap' && !object.used &&
      Math.hypot(object.x - this.player.x, object.z - this.player.z) < 0.42)) {
      this.damage(22, 'You stepped on spikes.');
    }
    this.app.classList.toggle('hurt', this.hurtTimer > 0.76);
    const torchDistance = Math.min(...this.world.torches.map(torch => Math.hypot(torch.x - this.player.x, torch.z - this.player.z)));
    this.audio.torch(torchDistance, time);
    this.hud.update({
      health: this.player.health, level: this.level, levels: config.levels, ...this.inventory,
      prompt: interactionPrompt(findInteraction(this.objects, this.player, this.world), this.inventory),
      message: this.messageTimer ? this.message : '',
    });
    if (!this.player.health) {
      this.finish('defeated', 'The dungeon claimed another explorer.');
      return;
    }
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) this.save();
  }

  frame = timestamp => {
    const time = timestamp / 1000;
    const delta = Math.min(time - (this.lastTime ?? time), 0.075);
    this.lastTime = time;
    if (this.state === 'playing') this.update(delta, time);
    if (this.state === 'playing' || time - (this.lastDraw ?? 0) >= 1 / 30) {
      this.renderer.draw(this.state === 'menu' ? this.menuCamera : this.player, time);
      this.lastDraw = time;
    }
    requestAnimationFrame(this.frame);
  };
}
