import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config.js';
import { Combat } from '../src/gameplay/Combat.js';
import { Enemies } from '../src/gameplay/Enemies.js';
import { activate, findInteraction } from '../src/gameplay/Interactions.js';
import { fits } from '../src/player/Collision.js';
import { Player } from '../src/player/Player.js';
import { cellKey } from '../src/world/DungeonValidation.js';
import { Tiles } from '../src/world/Materials.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';

const at = (x, z) => ({ x, z });
const floorplan = (rows, features) => new VoxelWorld({
  tiles: rows.map(row => Array.from(row, tile => ({ '#': Tiles.wall, '.': Tiles.floor, '~': Tiles.lava })[tile])),
  door: at(0.5, 0.5),
  secrets: [],
  ...features,
});
const corridor = (door = at(0.5, 0.5)) => floorplan(['######', '#....#', '######'], { door });
const corner = features => floorplan(['####', '#.##', '#..#', '####'], features);
const beforeCorner = at(1.4, 1.4);
const afterCorner = at(2.6, 2.58);
const near = (actual, expected) => assert(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);
const playerAt = (point, target = at(point.x, point.z - 1)) => new Player({
  ...point, yaw: Math.atan2(point.x - target.x, point.z - target.z), pitch: 0,
});
function walk(player, world, { forward = 0, side = 0, sprint = false, steps = 120 }) {
  const input = {
    keys: new Set(sprint ? ['ShiftLeft'] : []),
    axis: (_, positive) => positive === 'KeyW' ? forward : side,
  };
  for (let i = 0; i < steps; i++) {
    player.update(input, world, config.fixedStep);
    assert(fits(world, player.x, player.z, config.playerRadius), 'player circle overlaps a solid tile');
  }
}

test('sight follows a clear horizontal corridor in either direction', () => {
  const world = corridor();
  const a = at(1.5, 1.5), b = at(4.5, 1.5);
  assert(world.canSee(a, b));
  assert(world.canSee(b, a));
});

test('sight follows a clear vertical corridor in either direction', () => {
  const world = floorplan(['###', '#.#', '#.#', '#.#', '###']);
  const a = at(1.5, 1.5), b = at(1.5, 3.5);
  assert(world.canSee(a, b));
  assert(world.canSee(b, a));
});

test('sight follows a clear diagonal through walkable tiles', () => {
  const world = floorplan(['#####', '#...#', '#...#', '#...#', '#####']);
  assert(world.canSee(at(1.5, 1.5), at(3.5, 3.5)));
  assert(world.canSee(at(3.5, 1.5), at(1.5, 3.5)));
});

test('an intervening solid wall blocks sight even with the endpoint exception', () => {
  const world = floorplan(['######', '#.#.##', '######']);
  assert.equal(world.canSee(at(1.5, 1.5), at(3.5, 1.5)), false);
  assert.equal(world.canSee(at(1.5, 1.5), at(4.5, 1.5), true), false);
  assert.equal(world.canSee(at(3.5, 1.5), at(3.5, -0.1)), false);
});

test('a clipped wall corner and an exact diagonal corner both block sight', () => {
  const world = corner();
  const vertex = at(2.6, 2.6);
  assert.equal(world.canSee(beforeCorner, afterCorner), false);
  assert.equal(world.canSee(afterCorner, beforeCorner), false);
  assert.equal(world.canSee(beforeCorner, vertex), false);
  assert.equal(world.canSee(vertex, beforeCorner), false);
  const otherSide = floorplan(['####', '#..#', '##.#', '####']);
  assert.equal(otherSide.canSee(beforeCorner, vertex), false);
});

test('a ray from a tile boundary checks the tile it immediately enters', () => {
  const world = floorplan(['#####', '#.#.#', '#...#', '#####']);
  const boundary = at(3, 1.5);
  assert(world.canSee(boundary, at(3.5, 1.5)));
  assert.equal(world.canSee(boundary, at(2.99, 1.5)), false);
  assert.equal(world.canSee(at(3.001, 1.5), at(2.999, 1.5)), false);
  assert(world.canSee(at(3, 2), at(1.5, 2)));
  assert(world.canSee(at(1.5, 2), at(3, 2)));
});

test('zero-length and non-finite rays have safe results', () => {
  const world = corridor();
  assert(world.canSee(at(1.5, 1.5), at(1.5, 1.5)));
  assert.equal(world.canSee(at(0.5, 1.5), at(0.5, 1.5)), false);
  assert(world.canSee(at(0.5, 1.5), at(0.5, 1.5), true));
  assert.equal(world.canSee(at(Infinity, 1.5), at(1.5, 1.5)), false);
  assert.equal(world.canSee(at(1.5, 1.5), at(1.5, NaN)), false);
});

test('allowing a solid endpoint exempts only that target tile', () => {
  const world = floorplan(['#####', '#..##', '#####']);
  assert.equal(world.canSee(at(1.5, 1.5), at(3.5, 1.5)), false);
  assert(world.canSee(at(1.5, 1.5), at(3.5, 1.5), true));
  assert.equal(world.canSee(at(3.5, 1.5), at(1.5, 1.5), true), false);
  assert.equal(world.canSee(at(1.5, 1.5), at(4.5, 1.5), true), false);
});

test('the gate blocks sight when closed and passes it once opened', () => {
  const gate = at(2.5, 1.5);
  const world = corridor(gate);
  const from = at(1.5, 1.5), to = at(3.5, 1.5);
  assert.equal(world.tileAt(gate.x, gate.z), Tiles.door);
  assert.equal(world.canSee(from, to), false);
  assert.equal(world.canSee(from, gate), false);
  assert(world.canSee(from, gate, true));
  world.open(gate);
  assert(world.canSee(from, to));
  assert(world.canSee(to, from));
});

test('walking into a wall stops at the player radius and reversing responds on the next step', () => {
  const world = corridor();
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { forward: 1 });
  assert(player.z >= 1 + config.playerRadius);
  assert(player.z < 1 + config.playerRadius + config.walkSpeed * config.fixedStep);
  const z = player.z;
  walk(player, world, { forward: -1, steps: 1 });
  near(player.z - z, config.walkSpeed * config.fixedStep);
});

test('diagonal motion slides along a wall and clears its far corner', () => {
  const world = floorplan(['######', '#.#..#', '#....#', '#....#', '######']);
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { forward: -1, side: 1, steps: 90 });
  assert(player.x > 2 && player.z > 2);
  near(player.z, 1.5 + 90 * config.walkSpeed * config.fixedStep / Math.SQRT2);
});

test('the player cannot squeeze diagonally between two touching solid corners', () => {
  const world = floorplan(['####', '#.##', '##.#', '####']);
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { forward: -1, side: 1, sprint: true });
  assert(player.x <= 2 - config.playerRadius && player.z <= 2 - config.playerRadius);
  const start = { x: player.x, z: player.z };
  for (let i = 0; i < 10; i++) {
    walk(player, world, { forward: 1, side: -1, steps: 1 });
    walk(player, world, { forward: -1, side: 1, steps: 1 });
  }
  near(player.x, start.x);
  near(player.z, start.z);
});

test('a centered player traverses a one-tile corridor at full walk speed', () => {
  const world = corridor();
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { side: 1, steps: 90 });
  near(player.x, 1.5 + config.walkSpeed * config.fixedStep * 90);
  near(player.z, 1.5);
});

test('a one-tile doorway between rooms stays passable', () => {
  const world = floorplan(['#######', '#..#..#', '#.....#', '#..#..#', '#######']);
  const player = playerAt(at(2.2, 2.5));
  walk(player, world, { side: 1, steps: 92 });
  assert(player.x > 4.5);
  near(player.z, 2.5);
});

test('walking cannot cross the closed gate and resumes through the unlocked opening', () => {
  const gate = at(2.5, 1.5);
  const world = corridor(gate);
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { side: 1, sprint: true });
  assert(player.x <= 2 - config.playerRadius);
  world.open(gate);
  walk(player, world, { side: 1, steps: 80 });
  assert(player.x > 3.5);
});

test('bridge floor remains traversable and transparent to sight', () => {
  const world = floorplan(['######', '#~~~~#', '#....#', '#~~~~#', '######'], {
    floors: new Map([[cellKey(2, 2), 'bridge'], [cellKey(3, 2), 'bridge']]),
  });
  const start = at(1.5, 2.5);
  const player = playerAt(start);
  walk(player, world, { side: 1, steps: 108 });
  assert(player.x > 4.4);
  assert(world.canSee(start, player));
  assert.equal(world.isSolid(2.5, 1.5), false);
});

test('stairs change ground elevation while leaving movement and sight clear', () => {
  const world = floorplan(['#######', '#.....#', '#######'], {
    elevations: new Map([[cellKey(2, 1), 0.12], [cellKey(3, 1), 0.24], [cellKey(4, 1), 0.36]]),
  });
  const start = at(1.5, 1.5);
  const player = playerAt(start);
  walk(player, world, { side: 1, steps: 45 });
  assert(player.ground > 0.10 && player.ground < 0.12);
  walk(player, world, { side: 1, steps: 66 });
  assert(player.ground > 0.24 && player.ground < 0.36);
  assert(world.canSee(start, player));
  walk(player, world, { side: -1, steps: 111 });
  near(player.x, 1.5);
  assert(player.ground < 0.01);
});

test('the outside of a map stops movement even when an edge tile is floor', () => {
  const world = floorplan(['###', '...', '###']);
  const player = playerAt(at(1.5, 1.5));
  walk(player, world, { side: -1 });
  assert(player.x >= config.playerRadius);
  walk(player, world, { side: 1 });
  assert(player.x <= 3 - config.playerRadius);
  walk(player, world, { side: 1 });
  assert(player.x <= 3 - config.playerRadius);
  assert(player.x > 2.7);
});

test('cardinal and diagonal movement cover the same distances at walk and sprint speeds', () => {
  const world = floorplan(['######', '#....#', '#....#', '#....#', '#....#', '######']);
  const start = at(2.5, 2.5);
  for (const sprint of [false, true]) {
    const cardinal = playerAt(start);
    const diagonal = playerAt(start);
    walk(cardinal, world, { side: 1, sprint, steps: 30 });
    walk(diagonal, world, { forward: 1, side: 1, sprint, steps: 30 });
    const speed = sprint ? config.sprintSpeed : config.walkSpeed;
    near(cardinal.x - start.x, speed * 30 * config.fixedStep);
    near(Math.hypot(diagonal.x - start.x, diagonal.z - start.z), cardinal.x - start.x);
  }
});

test('enemy detection respects the corner of a wall within alert range', () => {
  const world = corner({ enemySpawns: [beforeCorner] });
  const enemies = new Enemies(world, 1);
  const player = playerAt(afterCorner);
  enemies.update(player, world, 0, assert.fail);
  assert.equal(enemies.active[0].alert, false);
  world.open(at(2, 1));
  enemies.update(player, world, 0, assert.fail);
  assert.equal(enemies.active[0].alert, true);
});

test('combat cannot hit through the corner and keeps weapon reach and damage in the clear', () => {
  const world = corner();
  const combat = new Combat();
  combat.equip('knife');
  combat.update(1);
  const player = playerAt(beforeCorner, afterCorner);
  const enemy = { ...afterCorner, health: 30 };
  assert.equal(combat.attack(player, world, [enemy]).hit, undefined);
  assert.equal(enemy.health, 30);
  world.open(at(2, 1));
  combat.update(1);
  assert.equal(combat.attack(player, world, [enemy]).hit, enemy);
  assert.equal(enemy.health, 18);

  const distant = { x: 4.5, z: 4.5, health: 30 };
  const hall = floorplan(['######', '#....#', '#....#', '#....#', '#....#', '######']);
  combat.update(1);
  assert.equal(combat.attack(playerAt(beforeCorner, distant), hall, [distant]).hit, undefined);
});

test('interactions target closed gates and secret walls, and cannot reach beyond them', () => {
  const gate = { ...at(2.5, 1.5), type: 'door' };
  const portal = { ...at(3.4, 1.5), type: 'portal' };
  const world = corridor(gate);
  const player = playerAt(at(1.8, 1.5), gate);
  assert.equal(findInteraction([gate, portal], player, world), gate);
  assert.equal(findInteraction([portal], player, world), undefined);
  assert.equal(findInteraction([{ ...gate, type: 'chest' }], player, world), undefined);
  assert(activate(gate, { world, inventory: { useKey: () => true }, audio: { effect() {} }, notify() {} }));
  assert.equal(findInteraction([gate, portal], player, world), portal);
  const farPortal = { ...at(4.5, 1.5), type: 'portal' };
  assert.equal(findInteraction([farPortal], player, world), undefined);

  const secret = { ...afterCorner, type: 'secret' };
  const hidden = corner({ secrets: [secret] });
  const searching = playerAt(beforeCorner, secret);
  assert.equal(findInteraction([secret], searching, hidden), undefined);
  hidden.open(at(2, 1));
  assert.equal(findInteraction([secret], searching, hidden), secret);
});
