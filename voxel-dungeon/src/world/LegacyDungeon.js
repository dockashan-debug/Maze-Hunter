import { seededRandom, Tiles } from './Materials.js';

const axes = [5, 9, 14, 19, 24];
const size = 28;
export const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function center(room) {
  return { x: room.x + 0.5, z: room.z + 0.5 };
}

export function generateLegacyDungeon(seed) {
  const random = seededRandom(seed);
  const tiles = Array.from({ length: size }, () => Array(size).fill(Tiles.wall));
  const rooms = axes.map(z => axes.map(x => ({ x, z, links: [], depth: 0 })));
  const roomNeighbors = (column, row) => neighbors
    .map(([dx, dz]) => ({ column: column + dx, row: row + dz }))
    .filter(next => rooms[next.row]?.[next.column]);
  const start = rooms[0][0];
  const visited = new Set([start]);

  function carve(from, to) {
    const dx = Math.sign(to.x - from.x);
    const dz = Math.sign(to.z - from.z);
    for (let x = from.x, z = from.z; x !== to.x || z !== to.z; x += dx, z += dz) {
      tiles[z][x] = Tiles.floor;
    }
    tiles[to.z][to.x] = Tiles.floor;
    from.links.push(to);
    to.links.push(from);
  }

  function visit(column, row) {
    const room = rooms[row][column];
    for (const next of shuffle(roomNeighbors(column, row), random)) {
      const candidate = rooms[next.row][next.column];
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      candidate.depth = room.depth + 1;
      carve(room, candidate);
      visit(next.column, next.row);
    }
  }
  visit(0, 0);
  const byDepth = [...visited].sort((a, b) => b.depth - a.depth);
  const end = byDepth.find(room => room.links.length === 1);

  // Add alternate routes while retaining dead ends and the sole approach to the exit.
  const shortcuts = rooms.flatMap((row, z) => row.flatMap((room, x) =>
    roomNeighbors(x, z)
      .filter(next => next.column > x || next.row > z)
      .map(next => [room, rooms[next.row][next.column]])
      .filter(([from, to]) => from !== end && to !== end && !from.links.includes(to))));
  for (const [from, to] of shuffle(shortcuts, random).slice(0, 3)) carve(from, to);

  const chambers = new Set([start, end, ...shuffle(byDepth.filter(room => room !== start && room !== end), random).slice(0, 10)]);
  for (const room of chambers) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) tiles[room.z + dz][room.x + dx] = Tiles.floor;
    }
  }

  for (let z = 1; z <= 2; z++) {
    for (let x = start.x - 1; x <= start.x + 1; x++) tiles[z][x] = Tiles.floor;
  }

  const entry = end.links[0];
  const exitDx = Math.sign(entry.x - end.x);
  const exitDz = Math.sign(entry.z - end.z);
  const portal = { x: end.x + 0.5 - 0.62 * exitDx, z: end.z + 0.5 - 0.62 * exitDz,
    rotation: exitDx ? Math.PI / 2 : 0 };
  const door = { x: end.x + 0.5 + 2 * exitDx, z: end.z + 0.5 + 2 * exitDz,
    rotation: exitDx ? Math.PI / 2 : 0 };
  const secret = { x: start.x + 0.5, z: 3.5, rotation: 0 };
  const keyRoom = byDepth.find(room => room !== end && room.depth >= 3 && chambers.has(room));
  const sideRooms = shuffle(byDepth.filter(room => ![start, end, keyRoom].includes(room)), random);
  const opening = start.links[0];
  const yaw = Math.atan2(start.x - opening.x, start.z - opening.z);
  const torches = [...chambers].flatMap(room => {
    const result = [];
    for (const [dx, dz] of neighbors) {
      const x = room.x + 2 * dx;
      const z = room.z + 2 * dz;
      if (tiles[z]?.[x] !== Tiles.wall || (z === 3 && x === start.x)) continue;
      result.push({ x: x + 0.5 - 0.65 * dx, z: z + 0.5 - 0.65 * dz,
        rotation: dx ? Math.PI / 2 : 0 });
    }
    return result.slice(0, room === start ? 3 : 2);
  });

  return {
    tiles, start: { ...center(start), yaw, pitch: -0.025 }, exit: portal, door, secret,
    key: center(keyRoom), secretTreasure: { x: start.x + 0.5, z: 1.5 },
    placements: sideRooms.map(center), torches,
  };
}
