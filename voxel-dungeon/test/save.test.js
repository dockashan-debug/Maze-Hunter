import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Inventory } from '../src/gameplay/Inventory.js';
import { activate, findInteraction } from '../src/gameplay/Interactions.js';
import { GroundLoot } from '../src/gameplay/Loot.js';
import { createLevel, readRun, restoreRun, writeRun } from '../src/gameplay/Save.js';

const runKey = 'voxel-dungeon.run.v1';
const legacy = JSON.parse(readFileSync(new URL('./fixtures/legacy-run.json', import.meta.url), 'utf8'));
const current = JSON.parse(readFileSync(new URL('./fixtures/current-run.json', import.meta.url), 'utf8'));

function storageFor(t, initial = null) {
  const original = globalThis.localStorage;
  let raw = initial;
  globalThis.localStorage = {
    getItem(key) {
      assert.equal(key, runKey);
      return raw;
    },
    setItem(key, value) {
      assert.equal(key, runKey);
      raw = value;
    },
    removeItem(key) {
      assert.equal(key, runKey);
      raw = null;
    },
  };
  t.after(() => {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  });
  return globalThis.localStorage;
}

test('an unversioned save loads as legacy without changing the stored data', t => {
  const raw = JSON.stringify(legacy);
  const storage = storageFor(t, raw);
  const checkpoint = readRun();
  assert.equal(checkpoint.status, 'ready');
  assert.equal(checkpoint.run.generation, 1);
  assert.deepEqual(checkpoint.run.position, legacy.position);
  assert.equal(checkpoint.run.coins, legacy.coins);
  assert.equal(checkpoint.run.health, legacy.health);
  assert.equal(checkpoint.level.world.tiles.length, 28);
  assert.equal(storage.getItem(runKey), raw);
});

test('explicit generation 1 uses the same valid legacy map and IDs', t => {
  storageFor(t, JSON.stringify({ ...legacy, generation: 1 }));
  const checkpoint = readRun();
  assert.equal(checkpoint.status, 'ready');
  const { world, objects, enemies } = checkpoint.level;
  const { x, z } = objects[2];
  assert.equal(world.isSolid(x, z), false);
  assert.deepEqual(objects.filter(object => object.used).map(({ id, type, x, z }) => [id, type, x, z]), [
    [2, 'secret', 5.5, 3.5],
    [4, 'chest', 5.5, 1.5],
    [6, 'coin', 9.5, 14.5],
    [12, 'trap', 5.5, 14.5],
  ]);
  assert.equal(objects[3].type, 'key');
  assert.equal(objects[3].used, false);
  assert.deepEqual(enemies.active.filter(enemy => !enemy.health).map(({ id, x, z }) => [id, x, z]), [[1, 9.5, 24.5]]);
});

test('current save restores gate, secret, chests, traps and defeated guardian by positional IDs', t => {
  storageFor(t, JSON.stringify(current));
  const checkpoint = readRun();
  assert.equal(checkpoint.status, 'ready');
  assert.deepEqual(checkpoint.run, current);
  const { world, objects, enemies } = checkpoint.level;
  assert.equal(world.tiles.length, 60);
  assert.deepEqual(objects.filter(object => object.used).map(({ id, type, x, z }) => [id, type, x, z]), [
    [1, 'door', 8.5, 47.5],
    [2, 'key', 37.5, 38.5],
    [3, 'secret', 51.5, 47.5],
    [5, 'chest', 35.5, 19.5],
    [6, 'chest', 49.5, 53.5],
    [14, 'trap', 37.5, 53.5],
  ]);
  assert.equal(world.isSolid(objects[1].x, objects[1].z), false);
  assert.equal(world.isSolid(objects[3].x, objects[3].z), false);
  assert.equal(world.isSolid(objects[4].x, objects[4].z), true);
  assert.equal(findInteraction(objects, { ...objects[5], pitch: 0, yaw: 0, height: 0 }, world), undefined);
  assert.deepEqual(enemies.active.filter(enemy => !enemy.health).map(({ id, guardian, x, z }) => [id, guardian, x, z]), [
    [0, false, 21.5, 34.5],
    [5, true, 12.5, 54.5],
  ]);
  assert(enemies.active[1].health > 0);
});

test('inventory, equipment, hotbar and uncollected drops restore for the current format', t => {
  storageFor(t, JSON.stringify(current));
  const { run, level } = readRun();
  const inventory = new Inventory(run.coins, run.keys, run.bag);
  assert.deepEqual(inventory.active, { id: 'potion', quantity: 2 });
  assert.equal(inventory.weapon, 'knife');
  assert.equal(inventory.armor, 4);
  inventory.select(1);
  assert.equal(inventory.weapon, 'sword');
  const loot = new GroundLoot(level.objects, level.world, run.drops);
  assert.deepEqual(loot.snapshot(), current.drops);
  assert.equal(loot.nextId, 1004);
});

test('charted tiles and salvaged scraps round-trip with the existing checkpoint generation', t => {
  storageFor(t, JSON.stringify(current));
  const { run, level } = readRun();
  const inventory = new Inventory(run.coins, run.keys, run.bag);
  assert.equal(inventory.salvage('chest'), 4);
  const updated = { ...run, ...inventory.snapshot(), explored: [83, 84, 85] };
  assert.equal(writeRun(updated, level), 'saved');
  const restored = readRun().run;
  assert.equal(restored.generation, current.generation);
  assert.deepEqual(restored.explored, [83, 84, 85]);
  assert.deepEqual(restored.used, current.used);
  assert(restored.bag.slots.some(stack => stack?.id === 'ironScrap' && stack.quantity === 4));
  assert.equal(restored.bag.gear.chest, null);
});

test('missing, corrupt, unsupported and inaccessible storage are distinct', t => {
  const storage = storageFor(t);
  assert.deepEqual(readRun(), { status: 'missing' });
  for (const raw of ['{bad json', 'null', '[]', '{}']) {
    storage.setItem(runKey, raw);
    assert.deepEqual(readRun(), { status: 'corrupt' });
  }
  for (const generation of [null, '2', 0, -1, 2.5, []]) {
    storage.setItem(runKey, JSON.stringify({ ...current, generation }));
    assert.deepEqual(readRun(), { status: 'corrupt' });
  }
  storage.setItem(runKey, JSON.stringify({ ...current, generation: 99 }));
  assert.deepEqual(readRun(), { status: 'unsupported' });
  assert.equal(JSON.parse(storage.getItem(runKey)).generation, 99);
  storage.getItem = () => { throw new Error('Storage disabled'); };
  assert.deepEqual(readRun(), { status: 'unavailable' });
});

test('invalid fields and object or enemy references reject the checkpoint', () => {
  for (const changes of [
    { health: 0 }, { keys: 2 }, { position: { x: 5, z: 5, yaw: 0 } }, { used: '1' },
    { used: [0, 1, 2] }, { used: [1, 2, 1000] }, { defeated: [99] },
    { bag: { ...current.bag, slots: [{ id: 'potion', quantity: 99 }] } },
    { drops: [{ ...current.drops[0], itemId: {} }] },
  ]) {
    assert.deepEqual(restoreRun({ ...current, ...changes }), { status: 'corrupt' });
  }
});

test('a lost collected key is recovered with the gate still closed in both generations', t => {
  const storage = storageFor(t);
  for (const [fixture, keyId] of [[legacy, 3], [current, 2]]) {
    const input = { ...fixture, used: [...fixture.used.filter(id => id !== 1 && id !== keyId), keyId] };
    const raw = JSON.stringify(input);
    storage.setItem(runKey, raw);
    const { status, run, level } = readRun();
    assert.equal(status, 'ready');
    assert.equal(run.keys, 1);
    assert.equal(run.coins, fixture.coins);
    assert.deepEqual(run.used, input.used);
    assert.deepEqual(run.bag, fixture.bag);
    assert.deepEqual(run.defeated, fixture.defeated);
    assert.equal(storage.getItem(runKey), raw);
    const { world, objects } = level;
    const door = objects[1];
    assert.equal(world.isSolid(door.x, door.z), true);
    const inventory = new Inventory(run.coins, run.keys, run.bag);
    assert.equal(activate(door, { world, inventory, audio: { effect() {} }, notify() {} }), true);
    assert.equal(world.isSolid(door.x, door.z), false);
    assert.equal(inventory.keys, 0);
  }
});

test('valid key states survive while contradictory key and gate combinations are rejected', () => {
  for (const [used, keys] of [[[], 0], [[2], 1], [[1, 2], 0]]) {
    const checkpoint = restoreRun({ ...current, used, keys });
    assert.equal(checkpoint.status, 'ready');
    assert.equal(checkpoint.run.keys, keys);
  }
  for (const [used, keys] of [[[], 1], [[1], 0], [[1, 2], 1]]) {
    assert.deepEqual(restoreRun({ ...current, used, keys }), { status: 'corrupt' });
  }
});

test('a position behind a closed gate falls back to the entrance without losing progress', () => {
  const checkpoint = restoreRun({ ...current, used: current.used.filter(id => id !== 1) });
  assert.equal(checkpoint.status, 'ready');
  assert.deepEqual(checkpoint.run.position, checkpoint.level.world.start);
  assert.equal(checkpoint.run.coins, current.coins);
  assert.deepEqual(checkpoint.run.bag, current.bag);
});

test('an invalid write cannot replace the last valid checkpoint', t => {
  const storage = storageFor(t);
  const level = createLevel(current.seed, current.level, current.generation);
  assert.equal(writeRun(current, level), 'saved');
  const previous = storage.getItem(runKey);
  assert.equal(writeRun({ ...current, generation: 99 }, level), 'invalid');
  assert.equal(writeRun({ ...current, used: [2], keys: 0 }, level), 'invalid');
  assert.equal(writeRun({ ...current, defeated: ['5'] }, level), 'invalid');
  assert.equal(writeRun({ ...current, position: { ...current.position, x: 1e30 } }, level), 'invalid');
  assert.equal(storage.getItem(runKey), previous);
  assert.equal(writeRun(null), 'saved');
  assert.equal(storage.getItem(runKey), null);
});
