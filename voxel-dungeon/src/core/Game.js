import { config } from '../config.js';
import { Combat } from '../gameplay/Combat.js';
import { DungeonAudio } from '../gameplay/Audio.js';
import { Enemies } from '../gameplay/Enemies.js';
import { activate, createObjects, findInteraction, interactionPrompt } from '../gameplay/Interactions.js';
import { Hazards } from '../gameplay/Hazards.js';
import { Inventory } from '../gameplay/Inventory.js';
import { items } from '../gameplay/Items.js';
import { dropPoint, GroundLoot } from '../gameplay/Loot.js';
import { readRun, readSettings, writeRun, writeSettings } from '../gameplay/Save.js';
import { fits } from '../player/Collision.js';
import { Player } from '../player/Player.js';
import { DungeonMap } from '../ui/DungeonMap.js';
import { HUD } from '../ui/HUD.js';
import { InventoryView } from '../ui/InventoryView.js';
import { Menu } from '../ui/Menu.js';
import { generateLegacyDungeon } from '../world/LegacyDungeon.js';
import { generateDungeon } from '../world/DungeonGenerator.js';
import { VoxelWorld } from '../world/VoxelWorld.js';
import { Input } from './Input.js';
import { Renderer } from './Renderer.js';

export class Game {
  constructor(canvas) {
    this.app = canvas.parentElement;
    const options = new URLSearchParams(window.location.search);
    const requestedSeed = options.get('seed');
    const seed = Number(requestedSeed);
    this.requestedSeed = /^\d+$/.test(requestedSeed ?? '') && seed <= 0xffffffff ? seed : null;
    this.map = new DungeonMap(options.get('debug') === '1');
    this.renderer = new Renderer(canvas);
    this.audio = new DungeonAudio();
    this.settings = readSettings();
    this.savedRun = readRun();
    this.audio.setVolume(this.settings.volume);
    this.input = new Input(canvas, {
      onEscape: () => this.escape(),
      onUnlock: () => this.pause(),
      onInteract: () => this.interact(),
      onAttack: () => this.attack(),
      onInventory: () => this.openInventory(),
      onInventoryClose: () => this.closeInventory(),
      onSelect: index => this.selectSlot(index),
      onScroll: direction => this.selectSlot(this.inventory.selected + direction),
      onUse: () => this.useItem(this.inventory.selected),
      onMap: () => this.map.toggle(),
    });
    this.hud = new HUD();
    this.inventoryView = new InventoryView({
      close: () => this.closeInventory(),
      move: (from, to, split) => this.changeInventory(this.inventory.move(from, to, split)),
      equip: slot => this.changeInventory(this.inventory.toggleEquip(slot)),
      use: slot => this.useItem(slot),
      drop: (slot, half) => this.dropItem(slot, half),
    });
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
    this.loadLevel({ seed: this.requestedSeed ?? 4242, level: 1 });
    this.show('menu');
    window.addEventListener('pagehide', () => {
      if (this.state === 'playing' || this.state === 'inventory') this.save();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    requestAnimationFrame(this.frame);
  }

  newSeed() {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }

  loadLevel({ seed, level, coins = 0, keys = 0, bag, health = config.maxHealth, position, used = [], drops, defeated, generation = 2 }) {
    this.seed = seed;
    this.level = level;
    this.generation = generation;
    this.inventory = new Inventory(coins, keys, bag);
    this.world = new VoxelWorld(generation === 1 ? generateLegacyDungeon(seed) : generateDungeon(seed, level));
    this.objects = createObjects(this.world, level);
    for (const object of this.objects) {
      if (object.type === 'portal' || !used.includes(object.id)) continue;
      object.used = true;
      if (object.type === 'door' || object.type === 'secret') this.world.open(object);
    }
    this.player = new Player(position && fits(this.world, position.x, position.z, config.playerRadius)
      ? position : this.world.start);
    this.player.health = health;
    this.player.ground = this.world.elevationAt(this.player.x, this.player.z);
    this.enemies = new Enemies(this.world, level);
    this.combat = new Combat();
    this.combat.equip(this.inventory.weapon);
    if (Array.isArray(defeated)) {
      for (const enemy of this.enemies.active) if (defeated.includes(enemy.id)) enemy.health = 0;
    }
    this.loot = new GroundLoot(this.objects, this.world, drops);
    this.hazards = new Hazards(this.world, this.objects);
    this.map.load(this.world, seed, level);
    this.hud.clearHits();
    this.inventoryView.updateHotbar(this.inventory);
    this.saveTimer = 0;
    this.accumulator = 0;
    this.hurtTimer = position ? 1 : 0;
    this.notices = [];
    this.renderer.load(this.world, this.objects, this.enemies.active, level, this.hazards.devices);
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
      if (mode === 'new') this.loadLevel({ seed: this.requestedSeed ?? this.newSeed(), level: 1 });
      if (mode === 'continue') this.loadLevel(this.savedRun);
      this.input.clear();
      this.show('playing');
      if (mode !== 'resume') this.save();
    } catch (error) {
      if (this.input.locked) document.exitPointerLock();
      const message = 'Could not capture the mouse. Click to retry.';
      if (this.state === 'inventory') this.inventoryView.setStatus(message);
      else this.menu.error.textContent = message;
      console.warn(error);
    } finally {
      this.starting = false;
    }
  }

  show(state, message) {
    this.state = state;
    this.hud.root.hidden = state !== 'playing';
    this.inventoryView.show(state === 'inventory', this.inventory);
    if (state !== 'playing') {
      this.hud.clearHits();
      this.map.hide();
    }
    this.menu.show(state, message, Boolean(this.savedRun));
    if (state === 'paused' && this.saveFailed) this.menu.error.textContent = 'This browser could not save your run for a reload.';
    if (state !== 'playing') {
      this.input.clear();
      this.player.settleLook();
      if (this.input.locked) document.exitPointerLock();
      this.audio.torch(Infinity, 0);
    }
  }

  escape() {
    if (this.state === 'inventory') {
      this.show('paused');
    } else if (!this.menu.panel.hidden) {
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
    this.savedRun = { seed: this.seed, level: this.level, generation: this.generation, ...this.inventory.snapshot(), health,
      position: { x, z, yaw, pitch },
      used: this.objects.filter(item => item.used && item.type !== 'loot').map(item => item.id),
      drops: this.loot.snapshot(), defeated: this.enemies.active.filter(enemy => !enemy.health).map(enemy => enemy.id),
    };
    this.saveTimer = 8;
    this.saveFailed = !writeRun(this.savedRun);
  }

  finish(state, message) {
    this.savedRun = null;
    writeRun(null);
    this.show(state, message);
  }

  notify = (text, duration = 2.6) => {
    const expiresAt = performance.now() / 1000 + duration;
    this.notices = [...this.notices.filter(notice => notice.text !== text), { text, expiresAt }].slice(-4);
  };

  damage = (amount, message) => {
    if (this.hurtTimer > 0) return;
    this.hurtTimer = 1;
    this.player.health = Math.max(0, this.player.health - Math.max(1, amount - this.inventory.armor));
    this.audio.effect('hurt');
    this.notify(message);
    if (this.player.health) this.save();
  };

  descend = () => {
    if (this.enemies.active.some(enemy => enemy.guardian && enemy.health)) {
      this.notify('Defeat the vault guardian to open the portal.');
      return;
    }
    const { coins, bag } = this.inventory.snapshot();
    if (this.level === config.levels) {
      this.finish('victory', `You escaped with ${coins} ${coins === 1 ? 'coin' : 'coins'}.`);
      return;
    }
    const seed = (this.seed + Math.imul(this.level, 0x9e3779b9)) >>> 0;
    this.loadLevel({ seed, level: this.level + 1, coins, bag, health: this.player.health });
    this.notify(`Depth ${this.level}`);
    this.save();
  };

  openInventory() {
    if (this.state !== 'playing') return;
    this.save();
    this.audio.effect('select');
    this.show('inventory');
  }

  closeInventory() {
    if (this.state === 'inventory') this.start('resume');
  }

  selectSlot(index) {
    if (this.state !== 'playing') return;
    const prior = this.inventory.selected;
    this.inventory.select(index);
    this.changeInventory(prior !== this.inventory.selected);
  }

  changeInventory(changed) {
    if (!changed) return false;
    this.combat.equip(this.inventory.weapon);
    this.inventoryView.updateHotbar(this.inventory);
    this.audio.effect('select');
    this.save();
    return true;
  }

  useItem(slot) {
    if (this.state !== 'playing' && this.state !== 'inventory') return false;
    const stack = this.inventory.get(slot);
    const amount = items[stack?.id]?.heal;
    if (!amount) return false;
    if (this.player.health === config.maxHealth) {
      this.notify('Health is already full.');
      return false;
    }
    this.inventory.remove(slot, 1);
    this.player.health = Math.min(config.maxHealth, this.player.health + amount);
    this.audio.effect('pickup');
    this.notify('Health restored');
    return this.changeInventory(true);
  }

  dropItem(slot, half) {
    if (this.state !== 'inventory') return false;
    const stack = this.inventory.get(slot);
    if (!stack) return false;
    const point = dropPoint(this.world, this.player, this.player.yaw + Math.PI, 0.65);
    const dropped = this.inventory.remove(slot, half ? Math.ceil(stack.quantity / 2) : stack.quantity);
    this.loot.spawn(point, dropped, { blocked: true });
    this.notify(`Dropped ${items[dropped.id].name}`);
    return this.changeInventory(true);
  }

  openChest = chest => {
    chest.openedAt = performance.now() / 1000;
    const found = this.loot.open(this.seed, chest, this.player);
    this.audio.effect('chest');
    this.notify(`Chest loot: ${found}`, 4);
  };

  interact() {
    if (this.state !== 'playing') return;
    const target = findInteraction(this.objects, this.player, this.world);
    if (!target) this.openInventory();
    else if (activate(target, this)) this.save();
  }

  attack() {
    if (this.state !== 'playing' || !this.input.locked) return;
    const result = this.combat.attack(this.player, this.world, this.enemies.active, this.inventory.bonus);
    if (!result) return;
    this.audio.effect(result.sound);
    if (!result.hit) {
      const wall = findInteraction(this.objects.filter(object => object.breakable), this.player, this.world);
      if (!wall || Math.hypot(wall.x - this.player.x, wall.z - this.player.z) > items[this.combat.weapon].range) return;
      wall.cracks = (wall.cracks ?? 0) + result.damage;
      this.audio.effect('strike');
      if (wall.cracks >= 15) {
        if (activate(wall, this)) this.save();
      } else this.notify('The cracked stone shifts.');
      return;
    }
    this.audio.effect('strike');
    this.hud.hit(result.hit, result.damage, performance.now() / 1000);
    if (!result.hit.health) {
      this.notify(result.hit.guardian ? 'Vault guardian defeated' : 'Sentinel defeated');
      this.save();
    }
  }

  update(dt, time) {
    this.combat.update(dt);
    this.player.look(this.input, 0.002 * this.settings.sensitivity, dt);
    this.accumulator += dt;
    while (this.accumulator >= config.fixedStep) {
      this.player.update(this.input, this.world, config.fixedStep);
      this.accumulator -= config.fixedStep;
    }
    if (this.loot.update(this.player, this.inventory, time, this.notify, this.audio)) {
      this.combat.equip(this.inventory.weapon);
      this.inventoryView.updateHotbar(this.inventory);
      this.save();
    }
    if (this.player.stepDistance >= 0.76) {
      this.player.stepDistance -= 0.76;
      this.audio.effect('step');
    }

    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.notices = this.notices.filter(notice => notice.expiresAt > time);
    this.enemies.update(this.player, this.world, dt, this.damage);
    this.hazards.update(this.player, dt, this);
    this.app.classList.toggle('hurt', this.hurtTimer > 0.76);
    const torchDistance = Math.min(...this.world.torches.map(torch => Math.hypot(torch.x - this.player.x, torch.z - this.player.z)));
    this.audio.torch(torchDistance, time);
    this.hud.update({
      health: this.player.health, level: this.level, levels: config.levels, ...this.inventory,
      prompt: interactionPrompt(findInteraction(this.objects, this.player, this.world), this.inventory),
      message: this.notices.map(notice => notice.text).join('\n'),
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
    if (this.state === 'playing') {
      this.update(delta, time);
      this.map.draw(this.player, this.objects, time);
    }
    if (this.state === 'playing' || time - (this.lastDraw ?? 0) >= 1 / 30) {
      this.renderer.draw(this.state === 'menu' ? this.menuCamera : this.player, time, this.state === 'playing' ? this.combat : null);
      if (this.state === 'playing') this.hud.drawHits(time, (x, y, z) => this.renderer.project(x, y, z));
      this.lastDraw = time;
    }
    requestAnimationFrame(this.frame);
  };
}
