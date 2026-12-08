import assert from 'node:assert/strict';
import test from 'node:test';
import { Hazards } from '../src/gameplay/Hazards.js';
import { createObjects } from '../src/gameplay/Interactions.js';
import { readRun } from '../src/gameplay/Save.js';
import { generateDungeon } from '../src/world/DungeonGenerator.js';
import { validateDungeon } from '../src/world/DungeonValidation.js';
import { generateLegacyDungeon } from '../src/world/LegacyDungeon.js';
import { Tiles } from '../src/world/Materials.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';

test('seeded layouts validate across 512 seeds and all depths', () => {
  const signatures = new Set();
  for (let index = 0; index < 512; index++) {
    const seed = Math.imul(index, 131093) >>> 0;
    for (let level = 1; level <= 3; level++) {
      const layout = generateDungeon(seed, level);
      assert.deepEqual(validateDungeon(layout, level), [], `seed ${seed}, depth ${level}`);
      assert(layout.attempt < 8, `unexpected fallback: seed ${seed}, depth ${level}`);
      assert.equal(layout.secrets.length, 2);
      assert(layout.lava.length > 10);
      assert.equal(layout.enemySpawns.filter(spawn => spawn.guardian).length, level === 3 ? 1 : 0);
      assert(layout.passages.filter(passage => !passage.hidden).length > layout.rooms.length - 2);
      assert(layout.content.some(item => item.armory));
      assert(layout.content.some(item => item.type === 'chest' && ['epic', 'legendary'].includes(item.rarity)));
      if (level === 1) signatures.add(layout.tiles.map(row => row.join('')).join(''));
    }
  }
  assert(signatures.size > 500);
  assert.deepEqual(generateDungeon(4242, 3), generateDungeon(4242, 3));
});

test('validation rejects a blocked key and hazards on the starting tile', () => {
  const layout = generateDungeon(4242);
  layout.tiles[Math.floor(layout.key.z)][Math.floor(layout.key.x)] = Tiles.wall;
  layout.hazards[0] = { ...layout.hazards[0], ...layout.start };
  const errors = validateDungeon(layout);
  assert(errors.includes('Unsafe spawn'));
  assert(errors.includes('Gate or key unreachable with locks closed'));
});

test('pressure plates warn, trigger, reset, and respect disarming', () => {
  const world = new VoxelWorld(generateDungeon(4242));
  const objects = createObjects(world, 1);
  const controller = new Hazards(world, objects);
  const plate = controller.plates.find(device => device.targets.some(id => controller.byId.get(id).kind === 'spikes'));
  const spike = controller.byId.get(plate.targets[0]);
  const events = [];
  const handlers = { audio: { effect: name => events.push(name) }, notify: () => {}, damage: amount => events.push(amount) };
  controller.update({ ...plate, height: 0 }, 0.05, handlers);
  assert.equal(spike.stage, 'warning');
  assert(events.includes('plate'));
  assert(events.includes('warning'));
  controller.update({ ...spike, height: 0.3 }, 0.68, handlers);
  assert.equal(spike.stage, 'active');
  assert(!events.includes(22));
  controller.update({ ...spike, height: 0 }, 0.05, handlers);
  assert(events.includes(22));
  controller.update({ ...world.start, height: 0 }, 4, handlers);
  assert.equal(plate.stage, 'idle');
  controller.update({ ...plate, height: 0 }, 0.05, handlers);
  assert.equal(spike.stage, 'warning');
  spike.control.used = true;
  controller.update({ ...spike, height: 0 }, 0.7, handlers);
  assert.equal(spike.stage, 'disabled');
  assert.equal(events.filter(event => event === 22).length, 1);
});

test('unversioned saves keep the legacy layout and object IDs', () => {
  const previous = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => JSON.stringify({
      seed: 4242, level: 1, keys: 0, coins: 8, health: 84, position: { x: 5.5, z: 5.5, yaw: 0, pitch: 0 }, used: [4],
    }) };
    const { status, run } = readRun();
    assert.equal(status, 'ready');
    assert.equal(run.generation, 1);
    const legacy = new VoxelWorld(generateLegacyDungeon(run.seed));
    assert.equal(legacy.tiles.length, 28);
    const objects = createObjects(legacy, run.level);
    assert.equal(objects[4].type, 'chest');
    assert.equal(legacy.tileAt(run.position.x, run.position.z), Tiles.floor);
  } finally {
    globalThis.localStorage = previous;
  }
});
