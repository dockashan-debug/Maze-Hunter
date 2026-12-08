import { Tiles } from './Materials.js';

import { cellKey } from './DungeonValidation.js';
const center = (x, z) => ({ x: x + 0.5, z: z + 0.5 });

function roomCells(room, margin = 0) {
  const result = [];
  for (let z = room.minZ + margin; z <= room.maxZ - margin; z++) {
    for (let x = room.minX + margin; x <= room.maxX - margin; x++) result.push({ x, z });
  }
  return result;
}

export function decorateRooms(rooms, tiles, passages, random, level) {
  const floors = new Map();
  const pillars = new Set();
  const elevations = new Map();
  const props = [];
  const torches = [];
  const lava = [];
  const corridorCells = new Set(passages.flatMap(path => path.cells.map(({ x, z }) => cellKey(x, z))));

  for (const room of rooms) {
    for (const { x, z } of roomCells(room)) tiles[z][x] = Tiles.floor;
    const notchable = ['collapsed ruins', 'passage', 'supply room'].includes(room.type);
    if (notchable) {
      tiles[room.minZ][room.minX] = Tiles.wall;
      tiles[room.maxZ][room.maxX] = Tiles.wall;
    }

    for (const { x, z } of roomCells(room, 1)) {
      const index = cellKey(x, z);
      const dx = Math.abs(x - room.x);
      const dz = Math.abs(z - room.z);
      if (room.type === 'lava chamber') {
        if (dx && dz) {
          tiles[z][x] = Tiles.lava;
          lava.push(center(x, z));
        } else floors.set(index, 'bridge');
      } else if (room.type === 'ancient hall') {
        const steps = x - room.minX;
        if (dz <= 2 && steps <= 3) elevations.set(index, (4 - steps) * 0.12);
        if (dx <= 1) floors.set(index, 'carved');
      } else if (room.type === 'arena' || room.type.includes('vault')) {
        if (!dx || !dz) floors.set(index, room.type === 'arena' ? 'carved' : 'vault');
      } else if (room.type === 'spike chamber' || room.type === 'collapsed ruins') {
        if (dx && dz) floors.set(index, 'weathered');
      }
    }

    if (['pillar chamber', 'ancient hall', 'ambush', 'collapsed ruins'].includes(room.type)) {
      const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
      for (const [dx, dz] of corners) {
        const offset = room.size === 'large' ? 3 : 1;
        const x = room.x + dx * offset;
        const z = room.z + dz * offset;
        const index = cellKey(x, z);
        if (x <= room.minX || x >= room.maxX || z <= room.minZ || z >= room.maxZ ||
            corridorCells.has(index) || (room.type === 'collapsed ruins' && random() < 0.45)) continue;
        pillars.add(index);
        tiles[z][x] = Tiles.wall;
      }
    }

    // Wall-mounted sconces and reliefs leave the floor and entryways clear.
    const sides = [[room.minX, room.z, -1, 0], [room.maxX, room.z, 1, 0],
      [room.x, room.minZ, 0, -1], [room.x, room.maxZ, 0, 1]];
    for (const [x, z, dx, dz] of sides) {
      if (tiles[z + dz][x + dx] !== Tiles.wall) continue;
      const at = { x: x + 0.5 + dx * 0.34, z: z + 0.5 + dz * 0.34 };
      torches.push({ ...at, color: room.type.includes('vault') ? '#ffd492' : '#ff9844' });
      if (['ancient hall', 'treasure vault', 'arena'].includes(room.type)) {
        props.push({ ...at, y: 1, w: dx ? 0.12 : 0.7, h: 0.42, d: dz ? 0.12 : 0.7 });
      }
    }
    if (room.type === 'collapsed ruins') {
      for (const [x, z] of [[room.minX, room.maxZ], [room.maxX, room.minZ]]) {
        // Keep the ruin debris at the base of the walls, clear of the room's axes.
        props.push({ x: x + 0.28, z: z + 0.24, y: 0.1, w: 0.44, h: 0.2, d: 0.39 });
        props.push({ x: x + 0.35, z: z + 0.28, y: 0.26, w: 0.22, h: 0.12, d: 0.22 });
      }
    }
    if (room.type === 'entrance' && !torches.length) {
      torches.push({ x: room.minX + 0.24, z: room.minZ + 0.24, color: '#ff9844' });
    }
  }

  for (const path of passages) {
    const between = path.cells.filter(({ x, z }) => !rooms.some(room =>
      x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ));
    for (let index = 2; index < between.length - 1; index += 6) {
      const { x, z } = between[index];
      const previous = between[index - 1];
      const dx = x !== previous.x ? 0 : 1;
      const dz = x !== previous.x ? 1 : 0;
      if (tiles[z + dz][x + dx] !== Tiles.wall) continue;
      torches.push({ x: x + 0.5 + dx * 0.31, z: z + 0.5 + dz * 0.31, color: '#ff9844' });
    }
  }

  if (level >= 2) {
    const side = passages.filter(path => !path.hidden && path.a !== 0 && path.b !== 0).find(path =>
      path.cells.some(({ x, z }) => !rooms.some(room =>
        x >= room.minX - 1 && x <= room.maxX + 1 && z >= room.minZ - 1 && z <= room.maxZ + 1)));
    const point = side?.cells.find(({ x, z }) => !rooms.some(room =>
      x >= room.minX - 1 && x <= room.maxX + 1 && z >= room.minZ - 1 && z <= room.maxZ + 1) &&
      tiles[z + 1][x] === Tiles.wall && tiles[z + 2][x] === Tiles.wall &&
      tiles[z + 1][x - 1] === Tiles.wall && tiles[z + 1][x + 1] === Tiles.wall);
    if (point) {
      tiles[point.z + 1][point.x] = Tiles.lava;
      lava.push(center(point.x, point.z + 1));
      floors.set(cellKey(point.x, point.z), 'bridge');
    }
  }

  return { props, torches, lava, floors, pillars, elevations };
}

export function placeContents({ rooms, tiles, decoration, end, level, random }) {
  const taken = new Set();
  const content = [];
  const enemySpawns = [];
  const hazards = [];
  const byType = type => rooms.find(room => room.type === type);

  function choose(room, awayFromAxis = false) {
    const options = roomCells(room, 1).filter(({ x, z }) =>
      tiles[z][x] === Tiles.floor && !taken.has(cellKey(x, z)) &&
      (!awayFromAxis || (x !== room.x && z !== room.z)));
    const fallback = roomCells(room).filter(({ x, z }) =>
      tiles[z][x] === Tiles.floor && !taken.has(cellKey(x, z)) &&
      (!awayFromAxis || (x !== room.x && z !== room.z)));
    const possible = options.length ? options : fallback;
    if (!possible.length) return null;
    const { x, z } = possible[Math.floor(random() * possible.length)];
    taken.add(cellKey(x, z));
    return center(x, z);
  }

  function add(room, type, extra = {}) {
    const point = choose(room);
    if (point) content.push({ ...point, type, ...extra });
  }

  const keyRoom = byType('junction') ?? byType('pillar chamber');
  const key = choose(keyRoom);
  add(byType('treasure vault'), 'chest', { rarity: 'rare', armory: true });
  add(byType('hidden vault'), 'chest', { rarity: level === 3 ? 'legendary' : 'epic' });
  add(byType('supply room'), 'chest', { rarity: 'common' });
  add(byType('ancient hall'), 'chest', { rarity: level === 1 ? 'common' : 'rare' });
  add(byType('collapsed ruins'), 'coin');
  add(byType('hidden vault'), 'coin');
  add(byType('supply room'), 'health');
  add(byType('ancient hall'), 'health');
  add(byType('lava chamber'), 'coin');

  function hazard(room, kind, extra = {}) {
    const point = choose(room, true);
    if (!point) return null;
    const id = hazards.length;
    hazards.push({ ...point, id, kind, phase: random(), ...extra });
    if (kind === 'spikes') content.push({ ...point, type: 'trap', hazardId: id });
    return id;
  }

  function pressureGroup(room, targets) {
    const ids = targets.map((kind, index) => hazard(room, kind, { triggered: true, delay: index * 0.25 })).filter(id => id !== null);
    if (ids.length) hazard(room, 'plate', { targets: ids });
  }

  const spikes = byType('spike chamber');
  hazard(spikes, 'spikes', { period: 3.4 });
  pressureGroup(spikes, ['spikes', 'spikes']);
  const ruins = byType('collapsed ruins');
  pressureGroup(ruins, ['falling']);
  if (level >= 2) hazard(byType('ancient hall'), 'vent', { period: 4.5 });

  for (const [room, count] of [[byType('ambush'), 2], [byType('ancient hall'), level > 1 ? 2 : 1],
    [byType('pillar chamber'), 1], [end, 1]]) {
    for (let index = 0; index < count; index++) {
      const point = choose(room, true);
      if (!point) continue;
      const guardian = room === end && level === 3;
      enemySpawns.push({ ...point, guardian });
      if (guardian) decoration.props.push({ x: point.x, z: point.z, y: 0.03, w: 0.82, h: 0.06,
        d: 0.82 });
    }
  }
  return { enemySpawns, hazards, content, key };
}
