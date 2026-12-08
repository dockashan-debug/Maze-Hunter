import assert from 'node:assert/strict';
import test from 'node:test';
import { Game } from '../src/core/Game.js';
import { RuntimeFailure } from '../src/core/RuntimeFailure.js';
import { Enemies } from '../src/gameplay/Enemies.js';
import { createObjects } from '../src/gameplay/Interactions.js';
import { createLevel, readRun } from '../src/gameplay/Save.js';
import { generateDungeon } from '../src/world/DungeonGenerator.js';
import { validateDungeon } from '../src/world/DungeonValidation.js';
import { Tiles } from '../src/world/Materials.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';
import { Delver } from './support/progression.js';

const noop = () => {};
const checkpointKey = 'voxel-dungeon.run.v1';

function storageFor(t) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const entries = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
}

function makeGame() {
  const checkpoint = readRun();
  const game = Object.assign(Object.create(Game.prototype), {
    savedRun: checkpoint.run ?? null, checkpointStatus: checkpoint.status,
    graphicsStatus: 'ready', settings: { sensitivity: 1 },
    state: 'menu', checkpointBelongsToRun: false, runActive: false,
    app: { classList: { toggle: noop } },
    input: {
      active: false, mouseX: 0, mouseY: 0, keys: new Set(),
      async lock() { this.active = true; },
      release() { this.active = false; this.keys.clear(); },
      clear() { this.keys.clear(); },
      axis(negative, positive) { return Number(this.keys.has(positive)) - Number(this.keys.has(negative)); },
    },
    audio: { unlock: noop, effect: noop, torch: noop },
    renderer: { available: true, load: () => ({}), commit: noop },
    map: { load: noop, hide: noop },
    hud: { root: {}, hit: noop, update: noop, clearHits: noop },
    menu: { show: noop, error: {} },
    inventoryView: { show: noop, updateHotbar: noop },
    notify: message => { game.lastNotice = message; },
    openChest: chest => game.loot.open(game.seed, chest, game.player),
    damage: amount => {
      if (game.hurtTimer > 0) return;
      game.hurtTimer = 1;
      game.player.health = Math.max(0, game.player.health - Math.max(1, amount - game.inventory.armor));
    },
  });
  game.descend = game.descend.bind(game);
  return game;
}

const objectIds = objects => objects.filter(object => object.type !== 'loot')
  .map(({ id, type, x, z, hazardId }) => [id, type, x, z, hazardId]);
const enemyIds = enemies => enemies.active.map(({ id, guardian, home }) => [id, guardian, home.x, home.z]);

async function startFloor(seed, level, generated) {
  const game = makeGame();
  game.loadLevel({ seed, level }, generated);
  game.runActive = true;
  await game.start('resume');
  assert.equal(game.state, 'playing');
  return game;
}

async function continueRun() {
  const game = makeGame();
  assert.equal(game.checkpointStatus, 'ready');
  await game.start('continue');
  assert.equal(game.state, 'playing');
  return game;
}

function invalidateKey(dungeon) {
  dungeon.tiles[Math.floor(dungeon.key.z)][Math.floor(dungeon.key.x)] = Tiles.wall;
  return dungeon;
}

const seeds = [0, 1, 7, 4242, 5505906, 29364832, 123456789, 0xffffffff];
for (const seed of seeds) {
  test(`seed ${seed} completes playable progression at depths 1, 2 and 3`, async t => {
    storageFor(t);
    for (const level of [1, 2, 3]) {
      const game = await startFloor(seed, level);
      if (seed === 5505906 && level === 3) assert(game.world.attempt >= 2);
      const pilot = new Delver(game);
      pilot.completeFloor({ checkLockedInteraction: seed === 4242 && level === 1, tour: seed === 4242 });
    }
  });
}

test('a continuous run carries its earned inventory and health through both portal descents', async t => {
  storageFor(t);
  const game = await startFloor(4242, 1);
  const pilot = new Delver(game);
  for (const level of [1, 2]) {
    const seed = game.seed;
    const route = pilot.explore();
    pilot.unlock(route);
    const carried = game.inventory.snapshot();
    const health = game.player.health;
    game.interact();
    assert.equal(game.level, level + 1);
    assert.equal(game.seed, (seed + Math.imul(level, 0x9e3779b9)) >>> 0);
    assert.deepEqual(game.inventory.snapshot(), carried);
    assert.equal(game.player.health, health);
  }
  pilot.completeFloor();
  assert.equal(game.state, 'victory');
  assert.equal(readRun().status, 'missing');
});

test('a final-depth candidate with no reachable guardian cannot enter play', () => {
  const withoutGuardian = generateDungeon(4242, 3);
  withoutGuardian.enemySpawns = withoutGuardian.enemySpawns.filter(spawn => !spawn.guardian);
  assert(validateDungeon(withoutGuardian, 3).includes('Final depth lacks a reachable vault guardian'));
  const unreachableGuardian = generateDungeon(4242, 3);
  const hidden = unreachableGuardian.rooms.find(room => room.type === 'hidden vault');
  const guardian = unreachableGuardian.enemySpawns.find(spawn => spawn.guardian);
  Object.assign(guardian, { x: hidden.x + 0.5, z: hidden.z + 0.5 });
  assert(validateDungeon(unreachableGuardian, 3).includes('Final depth lacks a reachable vault guardian'));
  assert.throws(() => generateDungeon(4242, 3, () => withoutGuardian), /Could not validate dungeon/);
});

test('eight rejected candidates lead to a deterministic, completable fallback on every depth', async t => {
  storageFor(t);
  const seed = 20261208;
  for (const level of [1, 2, 3]) {
    const attempts = [];
    const fallback = generateDungeon(seed, level, (candidate, depth) => {
      attempts.push(candidate);
      const layout = generateDungeon(candidate, depth);
      return candidate === 4242 ? layout : invalidateKey(layout);
    });
    assert.equal(fallback.attempt, 8);
    assert.equal(attempts.length, 9);
    assert.equal(new Set(attempts).size, 9);
    assert.equal(attempts.at(-1), 4242);
    assert.deepEqual(fallback, { ...generateDungeon(4242, level), seed, attempt: 8 });

    const world = new VoxelWorld(fallback);
    const generated = { world, objects: createObjects(world, level), enemies: new Enemies(world, level) };
    const canonical = createLevel(4242, level);
    assert.deepEqual(objectIds(generated.objects), objectIds(canonical.objects));
    assert.deepEqual(enemyIds(generated.enemies), enemyIds(canonical.enemies));
    const game = await startFloor(seed, level, generated);
    new Delver(game).completeFloor();
  }
});

test('an invalid fallback stops a portal transition without replacing the live floor or checkpoint', async t => {
  storageFor(t);
  const game = await startFloor(4242, 1);
  const pilot = new Delver(game);
  const proof = pilot.explore();
  pilot.unlock(proof);
  const knife = game.inventory.slots.findIndex(stack => stack?.id === 'knife');
  assert(game.changeInventory(game.inventory.toggleEquip(knife)));
  const { world, player, inventory, loot, objects, enemies, savedRun } = game;
  const checkpoint = localStorage.getItem(checkpointKey);
  const gear = inventory.snapshot();
  const health = player.health;
  const commit = t.mock.method(game.renderer, 'commit');
  const warning = t.mock.method(console, 'warn', noop);
  const invalid = t.mock.method(game, 'prepareLevel', ({ seed, level }) => {
    try {
      generateDungeon(seed, level, (candidate, depth) => invalidateKey(generateDungeon(candidate, depth)));
    } catch (error) {
      throw new RuntimeFailure('generation', error);
    }
    assert.fail('invalid normal candidates and fallback were accepted');
  });

  game.interact();
  assert.equal(game.state, 'playing');
  assert.equal(game.level, 1);
  assert.match(game.lastNotice, /could not be generated/);
  assert.match(warning.mock.calls[0].arguments[0].cause.message, /Could not validate dungeon/);
  assert.equal(commit.mock.callCount(), 0);
  for (const [name, previous] of Object.entries({ world, player, inventory, loot, objects, enemies, savedRun })) {
    assert.equal(game[name], previous, name);
  }
  assert.equal(player.health, health);
  assert.deepEqual(inventory.snapshot(), gear);
  assert.equal(localStorage.getItem(checkpointKey), checkpoint);

  invalid.mock.restore();
  game.interact();
  assert.equal(commit.mock.callCount(), 1);
  assert.equal(game.level, 2);
  assert.equal(game.player.health, health);
  assert.deepEqual(game.inventory.snapshot(), gear);
  assert.equal(readRun().run.level, 2);
});

test('Continue preserves live-earned chest, key, gate and guardian progress through the final portal', async t => {
  storageFor(t);
  const game = await startFloor(4242, 3);
  const first = new Delver(game).explore();
  game.save();
  const { key, gate, chest, portal } = first;
  const ids = objectIds(game.objects);
  const spawns = enemyIds(game.enemies);
  assert.equal(readRun().run.keys, 1);

  const resumed = await continueRun();
  assert.deepEqual(objectIds(resumed.objects), ids);
  assert.deepEqual(enemyIds(resumed.enemies), spawns);
  assert.equal(resumed.objects[key.id].used, true);
  assert.equal(resumed.objects[chest.id].used, true);
  assert.equal(resumed.inventory.keys, 1);
  assert.equal(resumed.world.isSolid(gate.x, gate.z), true);
  const pilot = new Delver(resumed);
  pilot.approach(resumed.objects[gate.id]);
  pilot.unlock({ gate: resumed.objects[gate.id], portal: resumed.objects[portal.id] });
  const guardian = pilot.defeatGuardian(resumed.objects[portal.id]);
  resumed.save();
  const beforeVictory = readRun();
  assert.equal(beforeVictory.status, 'ready');
  assert.equal(beforeVictory.run.keys, 0);
  assert([key.id, chest.id, gate.id].every(id => beforeVictory.run.used.includes(id)));
  assert(beforeVictory.run.defeated.includes(guardian.id));

  const final = await continueRun();
  assert.deepEqual(objectIds(final.objects), ids);
  assert.deepEqual(enemyIds(final.enemies), spawns);
  assert.equal(final.enemies.active[guardian.id].health, 0);
  assert.equal(final.world.isSolid(gate.x, gate.z), false);
  assert.deepEqual(final.inventory.snapshot().bag, beforeVictory.run.bag);
  assert.equal(final.player.health, beforeVictory.run.health);
  new Delver(final).approach(final.objects[portal.id]);
  final.interact();
  assert.equal(final.state, 'victory');
  assert.equal(readRun().status, 'missing');
});
