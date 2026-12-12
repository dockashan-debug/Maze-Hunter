import assert from 'node:assert/strict';
import test from 'node:test';
import { Exploration } from '../src/world/Exploration.js';
import { Tiles } from '../src/world/Materials.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';

const w = Tiles.wall;
const f = Tiles.floor;
const door = { x: 2.5, z: 1.5 };
function corridor() {
  return new VoxelWorld({
    tiles: [[w, w, w, w, w, w, w], [w, f, f, f, f, f, w], [w, w, w, w, w, w, w]],
    door, secrets: [],
  });
}

test('map exploration exposes a locked gate but keeps the tiles behind it covered', () => {
  const world = corridor();
  const exploration = new Exploration(world);
  const player = { x: 1.5, z: 1.5 };
  exploration.reveal(player);
  assert(exploration.cells.has(8));
  assert(exploration.cells.has(9));
  assert(!exploration.cells.has(10));
  world.open(door);
  exploration.reveal(player, true);
  assert(exploration.cells.has(10));
  assert(!exploration.cells.has(11));
  exploration.reveal({ x: 3.5, z: 1.5 });
  assert(exploration.cells.has(12));
});

test('a floor map restores only valid tile indices and a new floor starts without them', () => {
  const world = corridor();
  const saved = [8, 10, -1, 21, 2.5, '3', 10];
  const restored = new Exploration(world, saved);
  assert.deepEqual(restored.snapshot(), [8, 10]);
  restored.snapshot().push(5);
  assert(!restored.cells.has(5));
  assert.equal(new Exploration(corridor()).cells.size, 0);
});
