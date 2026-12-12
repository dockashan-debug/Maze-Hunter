import { config } from '../config.js';
import { Combat } from '../gameplay/Combat.js';
import { DungeonAudio } from '../gameplay/Audio.js';
import { activate, findInteraction, interactionPrompt } from '../gameplay/Interactions.js';
import { Hazards } from '../gameplay/Hazards.js';
import { Inventory } from '../gameplay/Inventory.js';
import { items } from '../gameplay/Items.js';
import { dropPoint, GroundLoot } from '../gameplay/Loot.js';
import { createLevel, currentGeneration, readRun, readSettings, restoreRun, writeRun, writeSettings } from '../gameplay/Save.js';
import { Player } from '../player/Player.js';
import { DungeonMap } from '../ui/DungeonMap.js';
import { HUD } from '../ui/HUD.js';
import { InventoryView } from '../ui/InventoryView.js';
import { Menu } from '../ui/Menu.js';
import { Exploration } from '../world/Exploration.js';
import { VisualEffects } from '../world/VisualEffects.js';
import { FrameLoop } from './FrameLoop.js';
import { Input } from './Input.js';
import { Renderer } from './Renderer.js';
import { RuntimeFailure, runtimeMessage } from './RuntimeFailure.js';

const saveMessages = {
  quota: 'Checkpoint could not be saved because browser storage is full.',
  unavailable: 'Checkpoint could not be saved because browser storage is unavailable.',
  invalid: 'Invalid checkpoint data was not saved.',
  failed: 'Checkpoint could not be saved.',
};

export class Game {
  constructor(canvas) {
    this.events = new AbortController();
    this.frames = new FrameLoop(timestamp => {
      this.tick(timestamp);
      return this.graphicsStatus === 'ready' && (this.state === 'playing' || this.hasAnimatedMenu());
    });
    try {
      this.initialize(canvas);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  initialize(canvas) {
    const { signal } = this.events;
    this.descend = this.descend.bind(this);
    const options = new URLSearchParams(window.location.search);
    const requestedSeed = options.get('seed');
    const seed = Number(requestedSeed);
    this.requestedSeed = /^\d+$/.test(requestedSeed ?? '') && seed <= 0xffffffff ? seed : null;
    this.map = new DungeonMap(options.get('debug') === '1');
    this.graphicsStatus = 'ready';
    this.renderer = new Renderer(canvas, {
      onContextLost: () => this.graphicsLost(),
      onContextRestored: () => this.graphicsRestored(),
      onResize: () => this.invalidateFrame(),
    });
    this.audio = new DungeonAudio(error => {
      if (error) console.warn(error);
      this.audioFeedback = error ? runtimeMessage(error) : '';
    });
    this.settings = readSettings();
    const checkpoint = readRun();
    this.savedRun = checkpoint.run ?? null;
    this.checkpointStatus = checkpoint.status;
    this.checkpointFeedback = '';
    this.checkpointBelongsToRun = false;
    this.runActive = false;
    if (checkpoint.error) {
      console.warn(checkpoint.error);
      this.runtimeFeedback = runtimeMessage(checkpoint.error);
    }
    this.audio.setVolume(this.settings.volume);
    this.input = new Input(canvas, {
      onEscape: () => this.escape(),
      onUnlock: () => this.pause(),
      onInteract: () => this.interact(),
      onAttack: () => this.attack(),
      onInventory: () => this.openInventory(),
      onSelect: index => this.selectSlot(index),
      onScroll: direction => this.selectSlot(this.inventory.selected + direction),
      onUse: () => this.useQuickItem(),
      onMap: () => this.openInventory('map'),
    }, signal);
    this.hud = new HUD();
    this.inventoryView = new InventoryView({
      close: () => this.closeInventory(),
      escape: () => this.escape(),
      move: (from, to, split) => this.changeInventory(this.inventory.move(from, to, split)),
      equip: slot => this.changeInventory(this.inventory.toggleEquip(slot)),
      use: slot => this.useItem(slot),
      quickUse: () => this.useQuickItem(),
      salvage: slot => this.salvageArmor(slot),
      drop: (slot, half) => this.dropItem(slot, half),
      drawMap: () => this.map.draw(this.player, this.objects, this.exploration),
    }, signal);
    this.menu = new Menu({
      start: () => this.requestNewRun('start'), continue: () => this.start('continue'),
      resume: () => this.start('resume'), restart: () => this.requestNewRun('restart'),
      'pause-inventory': () => this.openInventory(),
      'cancel-replacement': () => this.cancelReplacement(),
      'confirm-replacement': event => this.confirmReplacement(event),
      settings: () => this.menu.openSettings(this.state),
      home: () => this.show('menu'),
    }, this.settings, (id, value) => {
      this.settings[id] = value;
      this.audio.setVolume(this.settings.volume);
      if (!writeSettings(this.settings)) this.menu.error.textContent = 'Settings could not be saved in this browser.';
    }, { signal, onPanelChange: () => this.invalidateFrame(), motionPreference: this.renderer.motionPreference });
    this.loadLevel({ seed: this.requestedSeed ?? 4242, level: 1 });
    this.show('menu');
    window.addEventListener('pagehide', event => {
      try {
        if (this.state === 'playing' || this.state === 'inventory') this.save();
      } finally {
        if (!event.persisted) this.dispose();
      }
    }, { signal });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.frames.dispose();
    this.events.abort();
    this.input?.release();
    this.inventoryView?.dispose();
    this.hud?.clearNotices();
    this.renderer?.dispose();
    return this.audio?.dispose();
  }

  hasAnimatedMenu() {
    return this.state === 'menu' && this.menu.panel?.hidden !== false;
  }

  invalidateFrame() {
    this.redraw = true;
    this.frames?.request();
  }

  newSeed() {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }

  loadLevel(params, restoredLevel) {
    let next, view;
    try {
      next = this.prepareLevel(params, restoredLevel);
      view = this.renderer.load(next.world, next.objects, next.enemies.active, next.level, next.hazards.devices, next.player);
      this.map.load(next.world, next.seed, next.level);
      this.inventoryView.updateHotbar(next.inventory);
      this.hud.clearHits();
      if (!this.renderer.available) throw new RuntimeFailure('graphics-lost');
    } catch (error) {
      if (view) {
        this.renderer.disposeScene(view.scene);
        if (this.world) {
          try {
            this.map.load(this.world, this.seed, this.level);
            this.inventoryView.updateHotbar(this.inventory);
          } catch (rollbackError) {
            console.warn(rollbackError);
          }
        }
      }
      throw error instanceof RuntimeFailure ? error : new RuntimeFailure('level-init', error);
    }

    this.renderer.commit(view);
    Object.assign(this, next);
    this.invalidateFrame();
  }

  prepareLevel({ seed, level, coins = 0, keys = 0, bag, health = config.maxHealth, position, drops, explored,
    generation = currentGeneration }, { world, objects, enemies } = createLevel(seed, level, generation)) {
    const inventory = new Inventory(coins, keys, bag);
    const player = new Player(position ?? world.start);
    player.health = health;
    player.ground = world.elevationAt(player.x, player.z);
    const exploration = new Exploration(world, explored);
    exploration.reveal(player);
    const combat = new Combat();
    combat.equip(inventory.weapon);
    const loot = new GroundLoot(objects, world, drops, object => this.presentPickup(object));
    const hazards = new Hazards(world, objects);
    const guardian = enemies.active.find(enemy => enemy.guardian);
    const guardianMaxHealth = guardian?.health;
    const firstTorch = world.torches[0];
    const menuCamera = {
      x: world.start.x + 0.6, z: world.start.z + 0.59, height: -0.09, pitch: 0.035,
    };
    menuCamera.yaw = Math.atan2(menuCamera.x - firstTorch.x, menuCamera.z - firstTorch.z) + 0.34;
    return { seed, level, generation, inventory, world, objects, enemies, player, combat, loot, hazards, guardian, guardianMaxHealth, exploration,
      effects: new VisualEffects(), menuCamera, saveTimer: 0, accumulator: 0, hurtTimer: position ? 1 : 0, notices: [] };
  }

  requestNewRun(button) {
    const allowed = button === 'restart' ? ['paused', 'defeated'] : ['menu', 'victory'];
    if (this.starting || !allowed.includes(this.state)) return;
    if (!this.runActive && this.checkpointStatus === 'missing') return this.start('new');

    this.replacement = { state: this.state, message: this.screenMessage, button };
    let message = 'Starting over replaces your current run.';
    if (this.savedRun) message = 'Starting over replaces your saved checkpoint once the new run is saved.';
    else if (this.checkpointStatus === 'unavailable') {
      message = 'Browser storage could not be checked. Starting over may replace an existing checkpoint.';
    } else if (this.checkpointStatus !== 'missing') {
      message = 'Starting over replaces the unreadable checkpoint once the new run is saved.';
    }
    this.show('confirm-replacement', message);
  }

  cancelReplacement() {
    if (!this.replacement) return;
    const { state, message, button } = this.replacement;
    this.replacement = null;
    this.show(state, message);
    this.menu.buttons[button].focus();
  }

  confirmReplacement(event) {
    if (!this.replacement || event?.detail > 1) return;
    if (!this.renderer.available) {
      this.graphicsLost();
      return;
    }
    const previous = this.replacement;
    this.replacement = null;
    return this.start('new', previous);
  }

  async start(mode, previous = null) {
    if (this.disposed || this.starting || this.replacement || this.graphicsStatus === 'lost' || !this.renderer.available ||
      (mode === 'continue' && !this.savedRun) || (mode === 'resume' && !this.runActive)) return;

    this.starting = true;
    try {
      const capture = this.input.lock();
      this.audio.unlock();
      await capture;
      if (this.disposed) return;
      if (this.graphicsStatus === 'lost' || !this.renderer.available) throw new RuntimeFailure('graphics-lost');
      if (!this.input.active) throw new RuntimeFailure('pointer-interrupted');

      if (mode === 'new') this.loadLevel({ seed: this.requestedSeed ?? this.newSeed(), level: 1 });
      if (mode === 'continue') {
        const checkpoint = restoreRun(this.savedRun);
        if (checkpoint.error) throw checkpoint.error;
        if (checkpoint.status !== 'ready') {
          this.savedRun = null;
          this.checkpointStatus = checkpoint.status;
          this.show('menu');
          return;
        }
        this.loadLevel(checkpoint.run, checkpoint.level);
      }
      if (mode === 'resume' && this.graphicsStatus === 'failed') this.drawRecoveredFrame();
      this.graphicsStatus = 'ready';
      this.runtimeFeedback = '';
      this.lastTime = undefined;
      this.input.clear();
      this.show('playing');
      this.runActive = true;
      if (mode !== 'resume') {
        this.checkpointBelongsToRun = mode === 'continue';
        this.save();
      }
    } catch (error) {
      if (this.disposed) return;
      this.input.release();
      if (previous && this.state === 'confirm-replacement') this.show(previous.state, previous.message);
      if (!this.renderer.available || error.code === 'graphics-lost') {
        this.graphicsLost();
      } else {
        const prefix = mode === 'new' && error.code === 'level-init' ? 'The new run could not be started. ' : '';
        const message = prefix + runtimeMessage(error);
        if (this.state === 'inventory') this.inventoryView.setStatus(message);
        else this.menu.error.textContent = message;
      }
      console.warn(error);
    } finally {
      this.starting = false;
    }
  }

  graphicsLost() {
    if (this.graphicsStatus === 'lost') return;
    this.graphicsStatus = 'lost';
    if (!this.player) return;
    this.pauseAfterFailure(runtimeMessage(new RuntimeFailure('graphics-lost')));
  }

  drawRecoveredFrame() {
    try {
      this.renderer.resize();
      const menu = this.state === 'menu';
      this.renderer.draw(menu ? this.menuCamera : this.player, this.lastTime ?? 0, null, this.hazards.time,
        menu ? undefined : this.effects);
      if (!this.renderer.available) throw new RuntimeFailure('graphics-lost');
      this.redraw = false;
    } catch (error) {
      throw error instanceof RuntimeFailure ? error : new RuntimeFailure('graphics-render', error);
    }
  }

  graphicsRestored() {
    if (!this.player) return;
    try {
      this.drawRecoveredFrame();
      this.graphicsStatus = 'ready';
      this.runtimeFeedback = this.state === 'paused' ? 'Graphics restored. Select Resume to continue.' : 'Graphics restored.';
      this.show(this.state, this.screenMessage);
      if (this.hasAnimatedMenu()) this.frames?.request();
    } catch (error) {
      this.renderFailed(error);
    }
  }

  pauseAfterFailure(message) {
    this.runtimeFeedback = message;
    this.show(['playing', 'inventory'].includes(this.state) ? 'paused' : this.state, this.screenMessage);
  }

  renderFailed(error) {
    if (!this.renderer.available || error.code === 'graphics-lost') {
      this.graphicsLost();
      return;
    }
    console.warn(error);
    this.graphicsStatus = 'failed';
    this.pauseAfterFailure(runtimeMessage(new RuntimeFailure('graphics-render', error)));
  }

  show(state, message) {
    const changed = this.state !== state || this.menu.panel?.hidden === false;
    this.state = state;
    if (state !== 'inventory') this.inventoryFromPause = false;
    this.screenMessage = message;
    this.hud.root.hidden = state !== 'playing';
    this.audio.setMusic?.(state === 'playing');
    if (state !== 'playing') {
      this.input.release();
      this.player.settleLook();
      this.audio.stopHazardCues?.();
    }
    this.inventoryView.show(state === 'inventory', this.inventory, this.inventoryTab);
    this.menu.show(state, message, {
      status: this.checkpointStatus,
      feedback: [this.runtimeFeedback, this.checkpointFeedback, this.audioFeedback].filter(Boolean).join(' '),
      graphicsBlocked: this.graphicsStatus === 'lost',
      resumeUnsaved: this.runActive && Boolean(this.checkpointFeedback),
    });
    if (state === 'playing') this.renderer.canvas?.focus({ preventScroll: true });
    if (changed) this.invalidateFrame();
  }

  escape() {
    if (this.state === 'confirm-replacement') {
      this.cancelReplacement();
    } else if (this.state === 'inventory') {
      this.returnToPause();
    } else if (!this.menu.panel.hidden) {
      document.querySelector('#settings-back').click();
    } else this.pause();
  }

  pause() {
    if (this.state !== 'playing') return;
    if (!this.renderer.available) {
      this.graphicsLost();
      return;
    }
    this.save();
    this.show('paused');
  }

  save() {
    if (!this.player.health) return;
    const { x, z, yaw, pitch, health } = this.player;
    // Include sightlines from the exact saved position, even between tile crossings.
    this.exploration.reveal(this.player, true);
    const run = { seed: this.seed, level: this.level, generation: this.generation, ...this.inventory.snapshot(), health,
      position: { x, z, yaw, pitch },
      explored: this.exploration.snapshot(),
      used: this.objects.filter(item => item.used && item.type !== 'loot').map(item => item.id),
      drops: this.loot.snapshot(), defeated: this.enemies.active.filter(enemy => !enemy.health).map(enemy => enemy.id),
    };
    this.saveTimer = 8;
    const result = writeRun(run, { world: this.world, objects: this.objects, enemies: this.enemies });
    if (result === 'saved') {
      this.savedRun = run;
      this.checkpointStatus = 'ready';
      this.checkpointBelongsToRun = true;
      this.checkpointFeedback = '';
    } else {
      const previous = this.savedRun ? ' The last saved checkpoint is unchanged.' : '';
      this.checkpointFeedback = saveMessages[result] + previous;
    }
  }

  finish(state, message) {
    this.runActive = false;
    // An unsaved replacement cannot clear a checkpoint from a different run.
    if (this.checkpointBelongsToRun) {
      if (writeRun(null) === 'saved') {
        this.savedRun = null;
        this.checkpointStatus = 'missing';
        this.checkpointFeedback = '';
      } else {
        this.checkpointFeedback = 'The checkpoint could not be cleared. It is still available from Continue.';
      }
    }
    this.checkpointBelongsToRun = false;
    this.show(state, message);
  }

  notify = (text, duration = 2.6, kind = 'info') => {
    const expiresAt = performance.now() / 1000 + duration;
    this.notices = [...this.notices.filter(notice => notice.text !== text), { text, expiresAt, kind }].slice(-4);
  };

  damage = (amount, message) => {
    if (this.hurtTimer > 0) return;
    this.hurtTimer = config.hurtRecovery;
    this.player.health = Math.max(0, this.player.health - Math.max(1, amount - this.inventory.armor));
    this.effects.damage();
    this.audio.effect('hurt');
    this.notify(message, undefined, 'danger');
    if (this.player.health) this.save();
  };

  descend() {
    if (this.enemies.active.some(enemy => enemy.guardian && enemy.health)) {
      this.notify('Defeat the vault guardian to open the portal.', undefined, 'warning');
      return;
    }
    const { coins, bag } = this.inventory.snapshot();
    if (this.level === config.levels) {
      this.presentReward('portal', this.world.exit, 0.96);
      this.audio.effect('portal');
      this.finish('victory', `You escaped with ${coins} ${coins === 1 ? 'coin' : 'coins'}.`);
      return;
    }
    const seed = (this.seed + Math.imul(this.level, 0x9e3779b9)) >>> 0;
    try {
      this.loadLevel({ seed, level: this.level + 1, coins, bag, health: this.player.health });
    } catch (error) {
      if (!this.renderer.available || error.code === 'graphics-lost') this.graphicsLost();
      else this.notify(runtimeMessage(error), 4, 'error');
      console.warn(error);
      return;
    }
    const arrival = {
      x: this.player.x - Math.sin(this.player.yaw) * 1.1,
      z: this.player.z - Math.cos(this.player.yaw) * 1.1,
    };
    this.presentReward('portal', arrival, 1);
    this.audio.effect('portal');
    this.notify(`Depth ${this.level}`, undefined, 'portal');
    this.save();
  }

  openInventory(tab = 'inventory') {
    if (this.state === 'inventory') {
      if (this.inventoryView.tab === tab) return this.closeInventory();
      this.inventoryView.showTab(tab, true);
      return;
    }
    const fromPause = this.state === 'paused' && this.graphicsStatus !== 'lost' && this.menu.panel?.hidden !== false;
    if (!fromPause && this.state !== 'playing') return;
    if (!fromPause) this.save();
    this.inventoryFromPause = fromPause;
    this.inventoryTab = tab;
    this.audio.effect('select');
    this.show('inventory');
  }

  closeInventory() {
    if (this.state !== 'inventory') return;
    if (this.inventoryFromPause) this.returnToPause();
    else this.start('resume');
  }

  returnToPause() {
    const fromPause = this.inventoryFromPause;
    this.show('paused');
    if (fromPause) this.menu.buttons['pause-inventory'].focus();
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

  useQuickItem() {
    const slot = this.inventory.potionSlot();
    if (slot >= 0) return this.useItem(slot);
    this.notify('No health potions available.');
    return false;
  }

  salvageArmor(slot) {
    if (this.state !== 'inventory') return 0;
    const quantity = this.inventory.salvage(slot);
    if (quantity) this.changeInventory(true);
    return quantity;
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
    this.effects.reward('pickup');
    this.audio.effect('pickup');
    this.notify('Health restored', undefined, 'success');
    return this.changeInventory(true);
  }

  dropItem(slot, half) {
    if (this.state !== 'inventory') return false;
    const stack = this.inventory.get(slot);
    if (!stack) return false;
    const point = dropPoint(this.world, this.player, this.player.yaw + Math.PI, 0.65);
    const dropped = this.inventory.remove(slot, half ? Math.ceil(stack.quantity / 2) : stack.quantity);
    this.loot.spawn(point, dropped, { blocked: true, visualTime: this.effects.time });
    this.invalidateFrame();
    this.notify(`Dropped ${items[dropped.id].name}`);
    return this.changeInventory(true);
  }

  openChest = chest => {
    chest.openedAt = this.effects.time;
    const found = this.loot.open(this.seed, chest, this.player, this.effects.time);
    this.presentReward('chest', chest, 0.48);
    this.audio.effect('chest');
    this.notify(`Chest loot: ${found}`, 4, 'success');
  };

  presentReward(kind, point, height) {
    this.effects.reward(kind);
    this.effects.burst(kind, point.x, this.world.elevationAt(point.x, point.z) + height, point.z, this.renderer.reducedMotion);
  }

  presentPickup(object) {
    this.presentReward('pickup', object, object.type === 'key' ? 0.56 : 0.26);
  }

  interact() {
    if (this.state !== 'playing' || !this.input.active || !this.renderer.available) return;
    const target = findInteraction(this.objects, this.player, this.world);
    if (target && activate(target, this)) {
      if (target.type === 'door' || target.type === 'secret') {
        this.presentReward('gate', target, 0.92);
      }
      if (target.type === 'key') {
        target.visualPickedAt = this.effects.time;
        this.presentPickup(target);
      }
      this.save();
    }
  }

  attack() {
    if (this.state !== 'playing' || !this.input.active || !this.renderer.available) return;
    const result = this.combat.attack(this.player, this.world, this.enemies.active, this.inventory.bonus);
    if (!result) return;
    const effects = this.effects;
    effects?.attack(Boolean(result.hit));
    this.audio.effect(result.sound);
    if (!result.hit) {
      const wall = findInteraction(this.objects.filter(object => object.breakable), this.player, this.world);
      if (!wall || Math.hypot(wall.x - this.player.x, wall.z - this.player.z) > items[this.combat.weapon].range) return;
      wall.cracks = (wall.cracks ?? 0) + result.damage;
      this.audio.effect('strike');
      effects?.attack(true);
      effects?.burst('strike', wall.x, 1.18, wall.z, this.renderer.reducedMotion);
      if (wall.cracks >= 15) {
        if (activate(wall, this)) this.save();
      } else this.notify('The cracked stone shifts.');
      return;
    }
    this.audio.effect('strike');
    const { hit } = result;
    const time = effects?.time ?? performance.now() / 1000;
    const y = this.world.elevationAt(hit.x, hit.z) + (hit.guardian ? 1.21 : 1.06);
    effects?.burst(hit.guardian ? 'guardian' : 'strike', hit.x, y, hit.z, this.renderer.reducedMotion);
    this.hud.hit(hit, result.damage, time, y + 0.37);
    if (!result.hit.health) {
      hit.defeatedAt = time;
      this.notify(result.hit.guardian ? 'Vault guardian defeated' : 'Sentinel defeated', undefined, 'success');
      this.save();
    }
  }

  update(dt, time) {
    this.effects.update(dt);
    this.combat.update(dt);
    this.player.look(this.input, 0.002 * this.settings.sensitivity, dt);
    this.accumulator += dt;
    while (this.accumulator >= config.fixedStep) {
      this.player.update(this.input, this.world, config.fixedStep);
      this.accumulator -= config.fixedStep;
    }
    this.exploration.reveal(this.player);
    if (this.loot.update(this.player, this.inventory, time, this.notify, this.audio, this.effects.time)) {
      this.combat.equip(this.inventory.weapon);
      this.inventoryView.updateHotbar(this.inventory);
      this.save();
    }
    if (this.player.stepDistance >= 0.76) {
      this.player.stepDistance -= 0.76;
      this.audio.effect('step');
    }

    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.notices.some(notice => notice.expiresAt <= time)) {
      this.notices = this.notices.filter(notice => notice.expiresAt > time);
    }
    this.enemies.update(this.player, this.world, dt, this.damage, !this.hurtTimer);
    this.hazards.update(this.player, dt, this);
    const { guardian, guardianMaxHealth } = this;
    this.hud.update({
      health: this.player.health, level: this.level, levels: config.levels, coins: this.inventory.coins, keys: this.inventory.keys,
      prompt: interactionPrompt(findInteraction(this.objects, this.player, this.world), this.inventory),
      notices: this.notices,
      error: [this.checkpointFeedback, this.audioFeedback].filter(Boolean).join(' '),
      guardianHealth: guardian?.health > 0 && (guardian.alert || guardian.hitTime > 0) ? guardian.health : 0,
      guardianMaxHealth,
    });
    if (!this.player.health) {
      this.finish('defeated', 'The dungeon claimed another explorer.');
      return;
    }
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) this.save();
  }

  tick(timestamp) {
    if (this.disposed) return;
    const time = timestamp / 1000;
    const delta = Math.min(time - (this.lastTime ?? time), 0.075);
    this.lastTime = time;
    if (!this.renderer.available) {
      this.graphicsLost();
      return;
    }
    if (this.graphicsStatus !== 'ready') return;
    if (this.state === 'playing') {
      if (!this.input.active) {
        this.pause();
        return;
      }
      try {
        this.update(delta, time);
      } catch (error) {
        console.warn(error);
        this.pauseAfterFailure(runtimeMessage(new RuntimeFailure('simulation', error)));
        return;
      }
    }
    if (this.state === 'playing' || this.redraw || (this.hasAnimatedMenu() && time - (this.lastDraw ?? 0) >= 1 / 30)) {
      try {
        const menu = this.state === 'menu';
        this.renderer.draw(menu ? this.menuCamera : this.player, time,
          this.state === 'playing' ? this.combat : null, this.hazards.time, menu ? undefined : this.effects);
        if (this.state === 'playing') {
          this.hud.drawHits(this.effects.time, (x, y, z) => this.renderer.project(x, y, z), this.renderer.reducedMotion);
          this.hud.drawFeedback?.(this.effects, this.player.health, this.renderer.reducedMotion);
        }
        this.lastDraw = time;
        this.redraw = false;
      } catch (error) {
        this.renderFailed(error);
      }
    }
  }
}
