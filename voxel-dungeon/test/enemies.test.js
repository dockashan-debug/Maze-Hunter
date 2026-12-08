import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config.js';
import { Enemies } from '../src/gameplay/Enemies.js';
import { fits } from '../src/player/Collision.js';
import { Tiles } from '../src/world/Materials.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';

const remote = { x: 50.5, z: 50.5 };
const noop = () => {};
const radius = 0.21;

function floorplan(rows, spawns, door = { x: 0.5, z: 0.5 }) {
  const world = new VoxelWorld({
    tiles: rows.map(row => Array.from(row, tile => tile === '#' ? Tiles.wall : Tiles.floor)),
    door, secrets: [], enemySpawns: spawns,
  });
  const enemies = new Enemies(world, 3);
  return { world, enemies, enemy: enemies.active[0] };
}

function advance({ world, enemies, enemy }, player, frames, read = noop) {
  for (let frame = 0; frame < frames; frame++) {
    enemies.update(player, world, 1 / 60, noop);
    assert(fits(world, enemy.x, enemy.z, radius), 'the enemy entered solid geometry');
    read(enemy);
  }
}

test('visible player is detected and chased down an open corridor', () => {
  const level = floorplan(['#######', '#.....#', '#######'], [{ x: 1.5, z: 1.5 }]);
  advance(level, { x: 4.5, z: 1.5 }, 30);
  assert.equal(level.enemy.alert, true);
  assert(Math.abs(level.enemy.x - 2.375) < 1e-8);
  assert.equal(level.enemy.z, 1.5);
  assert(level.enemy.moving);
  assert.deepEqual(level.enemy.home, { x: 1.5, z: 1.5 });
});

test('a sentinel follows visible movement around a corner before returning to its patrol', () => {
  const level = floorplan(['#######', '#.#...#', '#.#.###', '#.....#', '#######'],
    [{ x: 1.5, z: 1.5 }]);
  const { enemy } = level;
  advance(level, { x: 1.5, z: 3.5 }, 60);
  advance(level, { x: 3.5, z: 3.5 }, 105);
  advance(level, { x: 3.5, z: 1.5 }, 75);
  assert.equal(enemy.alert, true);
  assert(enemy.x > 3.2 && enemy.z < 2.5);
  assert(enemy.returning);
  let returned = false;
  advance(level, remote, 650, current => {
    if (Math.hypot(current.x - current.home.x, current.z - current.home.z) < 0.06 && !current.returning) returned = true;
  });
  assert.equal(enemy.alert, false);
  assert(returned);
});

test('losing sight clears detection immediately and tracks only the last visible point briefly', () => {
  const level = floorplan(['########', '#...#..#', '#......#', '########'], [{ x: 1.5, z: 1.5 }]);
  const { enemy } = level;
  const visible = { x: 3.5, z: 1.5 };
  advance(level, visible, 20);
  const x = enemy.x;
  advance(level, { x: 5.5, z: 1.5 }, 5);
  assert.equal(enemy.alert, false);
  assert.deepEqual(enemy.lastSeen, visible);
  assert(enemy.x > x);
  advance(level, remote, 30);
  assert.equal(enemy.seenFor, 0);
  assert(enemy.returning);
});

for (const guardian of [false, true]) {
  test(`${guardian ? 'guardian' : 'sentinel'} recovers the audit's stalled return around a wall`, () => {
    const level = floorplan(['#######', '#.#...#', '#.#.###', '#.....#', '#######'],
      [{ x: 1.5, z: 1.5, guardian }]);
    const { enemy } = level;
    Object.assign(enemy, { x: 3.5, z: 1.5, outbound: false, returning: true });
    let farthestZ = enemy.z, returned = false;
    const routes = new Set();
    advance(level, remote, 600, current => {
      farthestZ = Math.max(farthestZ, current.z);
      if (current.navigation.waypoints.length) routes.add(current.navigation.waypoints);
      if (Math.hypot(current.x - current.home.x, current.z - current.home.z) < 0.06 && !current.returning) returned = true;
    });
    assert(farthestZ > 3.2, 'return route did not go around the wall');
    assert(returned);
    assert.equal(routes.size, 1, 'a working route should be reused');
    assert.equal(enemy.health, guardian ? 65 : 40);
  });
}

test('a closed gate blocks sight and routes, and opening it releases a stranded return', () => {
  const gate = { x: 3.5, z: 1.5 };
  const level = floorplan(['########', '#......#', '########'], [{ x: 1.5, z: 1.5 }], gate);
  const { enemy, world } = level;
  const otherSide = { x: 4.5, z: 1.5 };
  advance(level, otherSide, 1);
  assert.equal(enemy.alert, false);
  Object.assign(enemy, { x: 5.5, z: 1.5, returning: true });
  const routes = new Set();
  const positions = [];
  advance(level, remote, 300, current => {
    routes.add(current.navigation.waypoints);
    positions.push(current.x);
  });
  assert(positions.every(x => x >= 4 + radius));
  assert(positions.slice(-60).every(x => x === positions.at(-1)), 'blocked movement should settle');
  assert(routes.size <= 8, 'an unreachable route must not be recalculated every frame');
  world.open(gate);
  let reachedHome = false;
  advance(level, remote, 300, current => { reachedHome ||= Math.abs(current.x - current.home.x) < 0.06; });
  assert(reachedHome);
});

test('enemy strikes respect the global gate, at most one per update, and individual recovery', () => {
  const { world, enemies, enemy } = floorplan(['#####', '#...#', '#####'],
    [{ x: 1.5, z: 1.5 }, { x: 2.1, z: 1.5, guardian: true }]);
  const player = { x: 1.8, z: 1.5 };
  const damage = [], strike = amount => damage.push(amount);
  enemies.update(player, world, 0, strike, false);
  assert.deepEqual(damage, []);
  enemies.update(player, world, 0, strike);
  assert.deepEqual(damage, [13]);
  assert.equal(enemy.attackCooldown, config.hurtRecovery);
  assert.equal(enemies.active[1].attackCooldown, 0);
  for (let frame = 0; frame < 100; frame++) enemies.update(player, world, 0.009, strike, false);
  assert.deepEqual(damage, [13]);
  enemies.update(player, world, 0.101, strike);
  assert.deepEqual(damage, [13, 13]);
  enemy.health = 0;
  enemies.update(player, world, 0, strike);
  assert.deepEqual(damage, [13, 13, 16]);
  enemies.update(player, world, 0, strike);
  assert.deepEqual(damage, [13, 13, 16]);
});
