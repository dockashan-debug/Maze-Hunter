import assert from 'node:assert/strict';
import test from 'node:test';
import { Game } from '../src/core/Game.js';
import { Input } from '../src/core/Input.js';
import { RuntimeFailure, runtimeMessage } from '../src/core/RuntimeFailure.js';
import { DungeonAudio } from '../src/gameplay/Audio.js';

const noop = () => {};

function setGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

function makeGame(t) {
  const storage = new Map();
  setGlobal(t, 'localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  });
  const game = Object.assign(Object.create(Game.prototype), {
    graphicsStatus: 'ready', runActive: true, checkpointStatus: 'missing',
    app: { classList: { toggle: noop } },
    settings: { sensitivity: 1 },
    input: {
      active: false,
      async lock() { this.active = true; },
      release() { this.active = false; },
      clear: noop, axis: () => 0, keys: new Set(), mouseX: 0, mouseY: 0,
    },
    audio: { unlock: noop, torch: noop, effect: noop },
    renderer: { available: true, load: noop, commit: noop, draw: noop, resize: noop },
    map: { load: noop, hide: noop, draw: noop },
    inventoryView: { show: noop, updateHotbar: noop },
    hud: { root: {}, clearHits: noop, update: noop, drawHits: noop },
    menu: {
      show: (state, message, options) => { game.lastMenu = options; },
      error: {},
    },
    damage: amount => { game.player.health -= amount; },
    notify: message => { game.notice = message; },
  });
  game.loadLevel({ seed: 4242, level: 1 });
  game.show('paused');
  return game;
}

test('graphics loss freezes movement, hazard damage, enemy updates and timers until explicit resume', async t => {
  const game = makeGame(t);
  await game.start('resume');
  game.tick(1000);
  const lava = game.world.lava[0];
  Object.assign(game.player, { x: lava.x, z: lava.z });
  game.input.axis = () => 1;
  const enemyUpdate = t.mock.method(game.enemies, 'update');
  const draw = t.mock.method(game.renderer, 'draw');
  const hazardTime = game.hazards.time;
  const saveTimer = game.saveTimer;
  game.renderer.available = false;
  game.tick(1100);
  assert.equal(game.state, 'paused');
  assert.equal(game.lastMenu.graphicsBlocked, true);
  assert.match(game.lastMenu.feedback, /Graphics were interrupted/);
  assert.equal(game.input.active, false);
  await game.start('resume');
  game.tick(2000);
  assert.equal(game.state, 'paused');
  assert.equal(game.player.health, 100);
  assert.equal(game.player.x, lava.x);
  assert.equal(game.player.z, lava.z);
  assert.equal(game.hazards.time, hazardTime);
  assert.equal(game.saveTimer, saveTimer);
  assert.equal(enemyUpdate.mock.callCount(), 0);
  assert.equal(draw.mock.callCount(), 0);

  game.renderer.available = true;
  game.graphicsRestored();
  assert.equal(draw.mock.callCount(), 1);
  assert.equal(game.state, 'paused');
  assert.equal(game.lastMenu.graphicsBlocked, false);
  assert.match(game.lastMenu.feedback, /Select Resume/);
  game.tick(2100);
  assert.equal(game.player.health, 100);
  await game.start('resume');
  assert.equal(game.state, 'playing');
  game.input.axis = () => 0;
  game.tick(2200);
  assert.equal(game.player.health, 72);
  assert.equal(enemyUpdate.mock.callCount(), 1);
});

function prepareSpike(game) {
  const spike = game.hazards.timed.find(device => device.kind === 'spikes' && !device.triggered);
  spike.phase = 0;
  game.hazards.timed = [spike];
  Object.assign(game.player, { x: spike.x, z: spike.z });
  game.enemies.active = [];
  return spike;
}

test('inventory opened from pause leaves simulation stopped and restores the opener', async t => {
  const game = makeGame(t);
  const focus = t.mock.fn();
  game.menu.buttons = { 'pause-inventory': { focus } };
  const save = t.mock.method(game, 'save');
  const lock = t.mock.method(game.input, 'lock');
  const time = game.effects.time;

  game.openInventory();
  game.tick(1000);
  assert.equal(game.state, 'inventory');
  assert.equal(game.input.active, false);
  assert.equal(game.effects.time, time);
  await game.closeInventory();
  assert.equal(game.state, 'paused');
  assert.equal(lock.mock.callCount(), 0);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(focus.mock.callCount(), 1);

  game.openInventory();
  game.escape();
  assert.equal(game.state, 'paused');
  assert.equal(focus.mock.callCount(), 2);
});

test('pause and inventory freeze a warning and resume without replaying its cue', async t => {
  const game = makeGame(t);
  const spike = prepareSpike(game);
  const effect = t.mock.method(game.audio, 'effect');
  game.audio.stopHazardCues = t.mock.fn();
  const draw = t.mock.method(game.renderer, 'draw');
  await game.start('resume');
  game.tick(1000);
  game.tick(1050);
  const time = game.hazards.time;
  const visualTime = game.effects.time;
  game.effects.burst('strike', game.player.x, 1, game.player.z, false);
  const particles = [];
  game.effects.drawParticles((...values) => particles.push(values));
  const progress = spike.progress;
  assert.equal(spike.stage, 'warning');
  assert.equal(effect.mock.calls.filter(call => call.arguments[0] === 'warning').length, 1);

  game.pause();
  game.tick(30000);
  assert.equal(game.state, 'paused');
  assert.equal(game.hazards.time, time);
  assert.equal(game.effects.time, visualTime);
  assert.equal(draw.mock.calls.at(-1).arguments[3], time);
  assert.equal(draw.mock.calls.at(-1).arguments[4], game.effects);
  assert.equal(game.audio.stopHazardCues.mock.callCount(), 1);
  await game.start('resume');
  game.tick(40000);
  assert.equal(spike.progress, progress);
  assert.equal(game.player.health, 100);
  const afterResume = [];
  game.effects.drawParticles((...values) => afterResume.push(values));
  assert.deepEqual(afterResume, particles);

  game.openInventory();
  game.tick(50000);
  assert.equal(game.state, 'inventory');
  assert.equal(game.hazards.time, time);
  assert.equal(game.effects.time, visualTime);
  assert.equal(draw.mock.calls.at(-1).arguments[3], time);
  await game.closeInventory();
  game.tick(60000);
  assert.equal(game.effects.time, visualTime);
  assert.equal(spike.progress, progress);
  assert.equal(game.player.health, 100);
  assert.equal(effect.mock.calls.filter(call => call.arguments[0] === 'warning').length, 1);
});

test('graphics recovery honors an in-progress extension before resuming spike damage', async t => {
  const game = makeGame(t);
  const spike = prepareSpike(game);
  await game.start('resume');
  game.tick(1000);
  game.hazards.time = 0.67;
  game.tick(1000);
  assert.equal(spike.stage, 'active');
  assert.equal(spike.dangerous, false);
  const scale = spike.effectScale;
  const visualTime = game.effects.time;
  const draw = t.mock.method(game.renderer, 'draw');
  game.renderer.available = false;
  game.tick(2000);
  assert.equal(game.state, 'paused');
  assert.equal(game.hazards.time, 0.67);
  assert.equal(game.effects.time, visualTime);
  assert.equal(game.player.health, 100);

  game.renderer.available = true;
  game.graphicsRestored();
  assert.equal(draw.mock.calls.at(-1).arguments[3], 0.67);
  assert.equal(draw.mock.calls.at(-1).arguments[4], game.effects);
  game.tick(3000);
  assert.equal(spike.effectScale, scale);
  assert.equal(game.player.health, 100);
  await game.start('resume');
  game.tick(4000);
  assert.equal(spike.effectScale, scale);
  assert.equal(game.player.health, 100);
  game.tick(4050);
  assert.equal(spike.dangerous, true);
  assert.equal(game.player.health, 78);
});

test('an unsuccessful recovery draw keeps the game paused and a later Resume retries it', async t => {
  const game = makeGame(t);
  t.mock.method(console, 'warn', noop);
  await game.start('resume');
  game.graphicsLost();
  game.renderer.draw = () => { throw new Error('Fixture: graphics draw failed'); };
  game.graphicsRestored();
  assert.equal(game.state, 'paused');
  assert.equal(game.graphicsStatus, 'failed');
  assert.match(game.lastMenu.feedback, /could not be rendered/);
  await game.start('resume');
  assert.equal(game.state, 'paused');
  assert.equal(game.input.active, false);
  game.renderer.draw = noop;
  await game.start('resume');
  assert.equal(game.state, 'playing');
  assert.equal(game.graphicsStatus, 'ready');
});

test('the simulation pauses when the input lock is lost before the next frame', async t => {
  const game = makeGame(t);
  await game.start('resume');
  const update = t.mock.method(game, 'update');
  game.input.active = false;
  game.tick(1000);
  assert.equal(game.state, 'paused');
  assert.equal(update.mock.callCount(), 0);
});

test('a failed generation keeps the live level and checkpoint', async t => {
  const game = makeGame(t);
  await game.start('resume');
  game.save();
  const { world, player, inventory, savedRun } = game;
  assert.throws(() => game.loadLevel({ seed: Symbol('invalid seed for test'), level: 2 }),
    error => error.code === 'generation' && error.cause instanceof TypeError);
  assert.equal(game.world, world);
  assert.equal(game.player, player);
  assert.equal(game.inventory, inventory);
  assert.equal(game.savedRun, savedRun);
  assert.equal(JSON.parse(localStorage.getItem('voxel-dungeon.run.v1')).level, 1);
});

test('failed level initialization preserves equipment, health and save; descent can be retried', async t => {
  const game = makeGame(t);
  t.mock.method(console, 'warn', noop);
  await game.start('resume');
  game.player.health = 62;
  game.inventory.add('sword', 1);
  game.inventory.toggleEquip(0);
  game.inventory.add('coin', 24);
  game.save();
  const { world, player, inventory, savedRun } = game;
  game.renderer.load = () => { throw new Error('Fixture: level rendering failed'); };
  game.descend();
  assert.match(game.notice, /level could not be initialized/);
  assert.equal(game.world, world);
  assert.equal(game.player, player);
  assert.equal(game.inventory, inventory);
  assert.equal(game.savedRun, savedRun);
  game.renderer.load = noop;
  game.descend();
  assert.equal(game.level, 2);
  assert.equal(game.player.health, 62);
  assert.equal(game.inventory.weapon, 'sword');
  assert.equal(game.inventory.coins, 24);
  assert.equal(game.savedRun.level, 2);
});

test('pointer-lock denial reports mouse capture and preserves the paused run', async t => {
  const game = makeGame(t);
  t.mock.method(console, 'warn', noop);
  const player = game.player;
  game.input.lock = async () => { throw new RuntimeFailure('pointer-lock', new Error('private technical cause')); };
  await game.start('resume');
  assert.equal(game.state, 'paused');
  assert.equal(game.player, player);
  assert.match(game.menu.error.textContent, /could not capture the mouse/);
  assert.doesNotMatch(game.menu.error.textContent, /private technical cause|WebGL/);
  assert.match(runtimeMessage(new Error('private startup error')), /The game could not start/);
});

test('audio initialization failure is reported once and gameplay starts silently', async t => {
  const game = makeGame(t);
  let attempts = 0;
  setGlobal(t, 'window', {
    AudioContext: class { constructor() { attempts++; throw new Error('Audio disabled'); } },
  });
  const reports = [];
  game.audio = new DungeonAudio(error => reports.push(error));
  await game.start('resume');
  assert.equal(game.state, 'playing');
  game.audio.unlock();
  assert.equal(attempts, 1);
  assert.deepEqual(reports.map(error => error.code), ['audio-init']);
  assert.doesNotThrow(() => game.audio.effect('step'));
});

test('audio resume rejection stays separate and can recover on a later gesture', async () => {
  const reports = [];
  const audio = new DungeonAudio(error => reports.push(error?.code ?? null));
  let attempts = 0;
  audio.context = {
    state: 'suspended',
    async resume() {
      if (++attempts < 3) throw new Error('Audio temporarily suspended');
      this.state = 'running';
    },
  };
  await audio.unlock();
  await audio.unlock();
  await audio.unlock();
  assert.equal(audio.context.state, 'running');
  assert.deepEqual(reports, ['audio-resume', null]);
});

test('blur, hidden tabs and late lock events clear input without recapturing', async t => {
  const document = new EventTarget();
  const window = new EventTarget();
  const canvas = {};
  setGlobal(t, 'document', document);
  setGlobal(t, 'window', window);
  document.exitPointerLock = () => {
    document.pointerLockElement = null;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  let unlocks = 0;
  const input = new Input(canvas, { onUnlock: () => unlocks++ });
  canvas.requestPointerLock = () => {
    document.pointerLockElement = canvas;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  const key = (code, repeat = false) => document.dispatchEvent(
    Object.assign(new Event('keydown', { cancelable: true }), { code, repeat }));
  await input.lock();
  key('KeyW');
  key('Space');
  assert.equal(input.axis('KeyS', 'KeyW'), 1);
  assert.equal(input.jumpRequested, true);
  window.dispatchEvent(new Event('blur'));
  assert.equal(input.active, false);
  assert.equal(input.keys.size, 0);
  assert.equal(input.jumpRequested, false);
  assert(unlocks > 0);
  window.dispatchEvent(new Event('focus'));
  assert.equal(input.active, false);

  await input.lock();
  key('KeyW', true);
  assert.equal(input.keys.size, 0);
  key('KeyW');
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(input.active, false);
  assert.equal(input.keys.size, 0);

  canvas.requestPointerLock = () => {};
  const pending = input.lock();
  window.dispatchEvent(new Event('blur'));
  await assert.rejects(pending, { code: 'pointer-interrupted' });
  document.pointerLockElement = canvas;
  document.dispatchEvent(new Event('pointerlockchange'));
  assert.equal(input.locked, false);
});

test('browser rejection is normalized to a pointer-lock failure', async t => {
  setGlobal(t, 'document', new EventTarget());
  setGlobal(t, 'window', new EventTarget());
  const input = new Input({
    requestPointerLock: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
  }, {});
  await assert.rejects(input.lock(), { code: 'pointer-lock' });
});
