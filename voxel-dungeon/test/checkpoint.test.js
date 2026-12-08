import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Game } from '../src/core/Game.js';
import { Inventory } from '../src/gameplay/Inventory.js';
import { readRun, writeRun } from '../src/gameplay/Save.js';

const key = 'voxel-dungeon.run.v1';
const current = JSON.parse(readFileSync(new URL('./fixtures/current-run.json', import.meta.url), 'utf8'));
const legacy = JSON.parse(readFileSync(new URL('./fixtures/legacy-run.json', import.meta.url), 'utf8'));
const noop = () => {};

function storageFor(t, raw = JSON.stringify(current)) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    writes: 0,
    removals: 0,
    getItem: () => raw,
    setItem(name, value) {
      assert.equal(name, key);
      this.writes++;
      if (this.writeError) throw this.writeError;
      raw = value;
    },
    removeItem(name) {
      assert.equal(name, key);
      this.removals++;
      if (this.removeError) throw this.removeError;
      raw = null;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  return storage;
}

function makeGame() {
  const checkpoint = readRun();
  const game = Object.assign(Object.create(Game.prototype), {
    savedRun: checkpoint.run ?? null,
    checkpointStatus: checkpoint.status,
    checkpointBelongsToRun: false,
    checkpointFeedback: '',
    runActive: false,
    newSeed: () => 716,
    input: {
      locked: false, get active() { return this.locked; }, async lock() { this.locked = true; }, clear: noop,
      release() { this.locked = false; },
    },
    audio: { unlock: noop, torch: noop },
    map: { load: noop, hide: noop },
    hud: { root: {}, clearHits: noop },
    inventoryView: { show: noop, updateHotbar: noop },
    renderer: { available: true, load: noop, draw: noop, commit: noop },
    menu: {
      show: (state, message, options) => { game.lastMenu = { state, message, ...options }; },
      buttons: {
        start: { focus: () => { game.focused = 'start'; } },
        restart: { focus: () => { game.focused = 'restart'; } },
      },
      error: {},
    },
  });
  game.loadLevel({ seed: 4242, level: 1 });
  game.show('menu');
  return game;
}

test('New Game asks before replacing a valid checkpoint and Cancel leaves its bytes untouched', t => {
  const storage = storageFor(t);
  const original = storage.getItem(key);
  const game = makeGame();
  game.requestNewRun('start');
  assert.equal(game.state, 'confirm-replacement');
  assert.equal(storage.writes, 0);
  game.requestNewRun('start');
  game.cancelReplacement();
  assert.equal(game.state, 'menu');
  assert.equal(game.focused, 'start');
  assert.equal(game.lastMenu.status, 'ready');
  assert.equal(game.savedRun.coins, current.coins);
  assert.equal(storage.getItem(key), original);
  assert.equal(storage.removals, 0);
});

test('Confirm starts one fresh run and writes it only after it is ready', async t => {
  const storage = storageFor(t);
  const original = storage.getItem(key);
  const game = makeGame();
  let releaseLock;
  const lock = new Promise(resolve => { releaseLock = resolve; });
  let requests = 0;
  game.input.lock = async () => {
    requests++;
    await lock;
    game.input.locked = true;
  };
  game.renderer.load = () => assert.equal(storage.getItem(key), original);
  game.requestNewRun('start');
  game.confirmReplacement({ detail: 2 });
  assert.equal(requests, 0);
  const started = game.confirmReplacement({ detail: 1 });
  game.confirmReplacement({ detail: 1 });
  assert.equal(requests, 1);
  assert.equal(storage.writes, 0);
  assert.equal(storage.getItem(key), original);
  releaseLock();
  await started;
  assert.equal(game.state, 'playing');
  const { run } = readRun();
  assert.equal(run.seed, 716);
  assert.equal(run.level, 1);
  assert.equal(run.coins, 0);
  assert.deepEqual(run.used, []);
  assert(run.bag.slots.every(slot => slot === null));
  assert.equal(storage.writes, 1);
  assert.equal(storage.removals, 0);
});

test('Restart uses the same confirmation; Escape cancels with the paused run intact', async t => {
  const storage = storageFor(t);
  const game = makeGame();
  await game.start('continue');
  game.pause();
  const original = storage.getItem(key);
  const pausedPlayer = game.player;
  game.requestNewRun('restart');
  assert.equal(game.state, 'confirm-replacement');
  game.escape();
  assert.equal(game.state, 'paused');
  assert.equal(game.focused, 'restart');
  assert.equal(game.player, pausedPlayer);
  assert.equal(storage.getItem(key), original);

  game.requestNewRun('restart');
  await game.confirmReplacement();
  assert.equal(game.state, 'playing');
  assert.notEqual(game.player, pausedPlayer);
  assert.equal(readRun().run.level, 1);
});

test('a failed replacement load leaves the previous checkpoint recoverable', async t => {
  const storage = storageFor(t);
  const original = storage.getItem(key);
  const game = makeGame();
  t.mock.method(console, 'warn', noop);
  game.renderer.load = () => { throw new Error('Fixture: load failed'); };
  game.requestNewRun('start');
  await game.confirmReplacement();
  assert.equal(game.state, 'menu');
  assert.equal(game.runActive, false);
  assert.equal(game.lastMenu.status, 'ready');
  assert.match(game.menu.error.textContent, /new run could not be started/);
  assert.equal(storage.getItem(key), original);
  assert.equal(storage.writes, 0);
});

test('inventory snapshots copy the container and nested stack data', () => {
  const inventory = new Inventory(3, 1);
  inventory.set(0, { id: 'potion', quantity: 3, notes: { source: 'vault' } });
  const previous = inventory.snapshot();
  inventory.get(0).notes.source = 'hall';
  inventory.remove(0, 1);
  inventory.select(7);
  inventory.add('coin', 5);
  assert.deepEqual(previous.bag.slots[0], { id: 'potion', quantity: 3, notes: { source: 'vault' } });
  assert.equal(previous.bag.selected, 0);
  assert.equal(previous.coins, 3);
  assert.equal(previous.keys, 1);
  previous.bag.slots[0].quantity = 99;
  assert.equal(inventory.get(0).quantity, 2);
});

test('equipment snapshots survive equipping, swapping and unequipping', () => {
  const inventory = new Inventory();
  inventory.add('knife', 1);
  inventory.toggleEquip(0);
  inventory.get('weapon').origin = { depth: 1 };
  const previous = inventory.snapshot();
  const loaded = new Inventory(previous.coins, previous.keys, previous.bag);
  loaded.get('weapon').origin.depth = 3;
  inventory.get('weapon').origin.depth = 2;
  inventory.add('sword', 1);
  inventory.toggleEquip(0);
  inventory.toggleEquip('weapon');
  assert.deepEqual(previous.bag.gear.weapon, { id: 'knife', quantity: 1, origin: { depth: 1 } });
  assert.equal(inventory.get('weapon'), null);
});

for (const [label, error, expected] of [
  ['failed write', new Error('write failed'), /could not be saved/],
  ['quota exceeded', new DOMException('storage quota', 'QuotaExceededError'), /storage is full/],
  ['storage restricted', new DOMException('blocked', 'SecurityError'), /storage is unavailable/],
]) {
  test(`${label} keeps the durable checkpoint and allows retrying the new run`, async t => {
    const storage = storageFor(t);
    const original = storage.getItem(key);
    const game = makeGame();
    const saved = game.savedRun;
    storage.writeError = error;
    game.requestNewRun('start');
    await game.confirmReplacement();
    assert.equal(game.state, 'playing');
    assert.equal(game.runActive, true);
    assert.equal(game.checkpointBelongsToRun, false);
    assert.equal(game.savedRun, saved);
    assert.equal(storage.getItem(key), original);
    assert.match(game.checkpointFeedback, expected);
    game.pause();
    assert.match(game.lastMenu.feedback, expected);
    game.show('menu');
    assert.equal(game.lastMenu.resumeUnsaved, true);
    await game.start('resume');
    storage.writeError = null;
    game.save();
    assert.equal(game.checkpointFeedback, '');
    assert.equal(game.checkpointBelongsToRun, true);
    assert.equal(readRun().run.level, 1);
  });
}

test('an unsaved first run is resumable in the session without enabling Continue', async t => {
  const storage = storageFor(t, null);
  storage.writeError = new Error('write failed');
  const game = makeGame();
  await game.requestNewRun('start');
  assert.equal(game.state, 'playing');
  assert.equal(game.savedRun, null);
  assert.equal(storage.getItem(key), null);
  game.pause();
  game.show('menu');
  assert.equal(game.lastMenu.resumeUnsaved, true);
  assert.equal(game.lastMenu.status, 'missing');
});

test('checkpoint writes and removal report unavailable storage', t => {
  storageFor(t);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('denied', 'SecurityError'); },
  });
  assert.equal(readRun().status, 'unavailable');
  assert.equal(writeRun(null), 'unavailable');
});

for (const outcome of ['defeated', 'victory']) {
  test(`${outcome} clears the checkpoint for the completed run`, async t => {
    const storage = storageFor(t);
    const game = makeGame();
    await game.start('continue');
    game.finish(outcome, 'Finished');
    assert.equal(game.state, outcome);
    assert.equal(game.runActive, false);
    assert.equal(game.savedRun, null);
    assert.equal(game.checkpointFeedback, '');
    assert.equal(readRun().status, 'missing');
    assert.equal(storage.removals, 1);
  });

  test(`${outcome} of an unsaved replacement leaves the previous run alone`, async t => {
    const storage = storageFor(t);
    const original = storage.getItem(key);
    const game = makeGame();
    storage.writeError = new Error('write failed');
    game.requestNewRun('start');
    await game.confirmReplacement();
    game.finish(outcome, 'Finished');
    assert.equal(game.state, outcome);
    assert.equal(game.runActive, false);
    assert.equal(game.lastMenu.resumeUnsaved, false);
    assert.equal(game.lastMenu.status, 'ready');
    assert.equal(storage.getItem(key), original);
    assert.equal(storage.removals, 0);
  });
}

test('a failed checkpoint removal is reported and Continue can still load the checkpoint', async t => {
  const storage = storageFor(t);
  const game = makeGame();
  await game.start('continue');
  const original = storage.getItem(key);
  storage.removeError = new Error('remove failed');
  game.finish('defeated', 'Finished');
  assert.equal(storage.getItem(key), original);
  assert.equal(game.state, 'defeated');
  assert.match(game.lastMenu.feedback, /could not be cleared/);
  game.show('menu');
  assert.equal(game.lastMenu.status, 'ready');
  await game.start('continue');
  assert.equal(game.state, 'playing');
  assert.equal(game.level, current.level);
  assert.equal(game.checkpointFeedback, '');
});

test('corrupt data stays in storage unless the player confirms a replacement and its write succeeds', async t => {
  const raw = '{broken';
  const storage = storageFor(t, raw);
  const game = makeGame();
  assert.equal(game.lastMenu.status, 'corrupt');
  game.requestNewRun('start');
  assert.equal(game.state, 'confirm-replacement');
  game.cancelReplacement();
  assert.equal(storage.getItem(key), raw);
  assert.equal(storage.writes, 0);
  game.requestNewRun('start');
  await game.confirmReplacement();
  assert.equal(readRun().status, 'ready');
  assert.equal(storage.removals, 0);
});

test('invalid autosave keeps the last successful checkpoint in memory and in storage', async t => {
  const storage = storageFor(t);
  const game = makeGame();
  await game.start('continue');
  const saved = game.savedRun;
  const original = storage.getItem(key);
  game.inventory.keys = 2;
  game.save();
  assert.match(game.checkpointFeedback, /Invalid checkpoint data was not saved/);
  assert.deepEqual(game.savedRun, saved);
  assert.equal(game.savedRun.keys, 0);
  assert.equal(storage.getItem(key), original);
});

test('the legacy fixture remains playable and keeps its generation and positional IDs on save', async t => {
  storageFor(t, JSON.stringify(legacy));
  const game = makeGame();
  await game.start('continue');
  assert.equal(game.state, 'playing');
  assert.equal(game.world.tiles.length, 28);
  assert.equal(game.objects[4].used, true);
  assert.equal(readRun().run.generation, 1);
  assert.deepEqual(readRun().run.used, legacy.used);
});
