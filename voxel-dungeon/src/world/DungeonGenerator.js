import { seededRandom, Tiles } from './Materials.js';
import { decorateRooms, placeContents } from './RoomTemplates.js';
import { validateDungeon } from './DungeonValidation.js';

export { neighbors } from './DungeonValidation.js';

const columns = 4;
const cellSize = 15;
const mapSize = columns * cellSize;
const generationAttempts = 8;

function center({ x, z }) {
  return { x: x + 0.5, z: z + 0.5 };
}

function range(min, max, random) {
  return min + Math.floor(random() * (max - min + 1));
}

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = range(0, i, random);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function cellEdges() {
  return Array.from({ length: columns ** 2 }, (_, id) => {
    const pairs = [];
    if (id % columns < columns - 1) pairs.push([id, id + 1]);
    if (id < columns * (columns - 1)) pairs.push([id, id + columns]);
    return pairs;
  }).flat();
}

function other(edge, id) {
  if (edge[0] === id) return edge[1];
  if (edge[1] === id) return edge[0];
  return undefined;
}

function distances(edges) {
  const distance = new Map([[0, 0]]);
  const pending = [0];
  for (const id of pending) {
    for (const edge of edges) {
      const next = other(edge, id);
      if (next === undefined || distance.has(next)) continue;
      distance.set(next, distance.get(id) + 1);
      pending.push(next);
    }
  }
  return distance;
}

function roomGraph(random) {
  const secret = [3, 12, 15][range(0, 2, random)];
  const all = shuffle(cellEdges(), random);
  const regular = all.filter(edge => !edge.includes(secret));
  const tree = [];
  const visited = new Set([0]);
  function visit(id) {
    for (const edge of shuffle(regular.filter(edge => edge.includes(id)), random)) {
      const next = other(edge, id);
      if (visited.has(next)) continue;
      tree.push(edge);
      visited.add(next);
      visit(next);
    }
  }
  visit(0);
  const depth = distances(tree);
  const leaves = [...visited].filter(id => id !== 0 && tree.filter(edge => edge.includes(id)).length === 1)
    .sort((a, b) => depth.get(b) - depth.get(a));
  // Keep the gate and the hidden vault on independent paths.
  const end = leaves.find(id => !all.some(edge => edge.includes(id) && edge.includes(secret)));
  const extras = regular.filter(edge => !tree.includes(edge) && !edge.includes(end));
  const optionalLeaf = leaves.find(id => id !== end && extras.filter(edge => !edge.includes(id)).length >= 3);
  const loops = extras.filter(edge => !edge.includes(optionalLeaf)).slice(0, range(3, 5, random));
  const hidden = all.filter(edge => edge.includes(secret));
  return { edges: [...tree, ...loops], hidden, secret, end, optionalLeaf };
}

function planRooms(graph, random) {
  const depth = distances(graph.edges);
  const reserved = [0, graph.end, graph.secret, graph.optionalLeaf];
  const order = shuffle([...depth.keys()].filter(id => !reserved.includes(id)), random);
  const degree = id => graph.edges.filter(edge => edge.includes(id)).length;
  const junction = order.find(id => degree(id) >= 3);
  const lava = order.find(id => id !== junction && degree(id) >= 2);
  const available = order.filter(id => id !== junction && id !== lava);
  const assigned = new Map([[0, 'entrance'], [graph.end, 'arena'], [graph.secret, 'hidden vault'],
    [graph.optionalLeaf, 'supply room'], [lava, 'lava chamber']]);
  if (junction !== undefined) assigned.set(junction, 'junction');
  const templates = ['ancient hall', 'spike chamber', 'treasure vault',
    'ambush', 'collapsed ruins', 'pillar chamber', 'passage'];
  templates.forEach((type, i) => assigned.set(available[i], type));

  return Array.from({ length: columns ** 2 }, (_, id) => {
    const column = id % columns;
    const row = Math.floor(id / columns);
    const type = assigned.get(id) ?? 'chamber';
    const chance = random();
    const size = ['arena', 'lava chamber', 'ancient hall'].includes(type) ? 'large' :
      ['hidden vault', 'entrance', 'spike chamber', 'pillar chamber', 'collapsed ruins', 'junction'].includes(type) ? 'medium' :
        ['passage', 'supply room'].includes(type) ? 'small' :
          chance < 0.47 ? 'small' : chance < 0.91 ? 'medium' : 'large';
    const [min, max] = { small: [1, 2], medium: [2, 3], large: [4, 5] }[size];
    const x = column * cellSize + 7 + range(-1, 1, random);
    const z = row * cellSize + 7 + range(-1, 1, random);
    const rx = type === 'passage' ? 1 : range(min, max, random);
    const rz = type === 'passage' ? 3 : range(min, max, random);
    return {
      id, type, size, x, z, minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz,
      depth: depth.get(id) ?? 0, optional: id === graph.optionalLeaf,
    };
  });
}

function corridor(from, to, tiles) {
  const horizontal = Math.floor(from.x / cellSize) !== Math.floor(to.x / cellSize);
  const route = [];
  let { x, z } = from;
  function walk(tx, tz) {
    while (x !== tx || z !== tz) {
      tiles[z][x] = Tiles.floor;
      route.push({ x, z });
      x += Math.sign(tx - x);
      z += Math.sign(tz - z);
    }
  }
  if (horizontal) {
    const lane = Math.max(Math.floor(from.x / cellSize), Math.floor(to.x / cellSize)) * cellSize - 1;
    walk(lane, z);
    walk(lane, to.z);
  } else {
    const lane = Math.max(Math.floor(from.z / cellSize), Math.floor(to.z / cellSize)) * cellSize - 1;
    walk(x, lane);
    walk(to.x, lane);
  }
  walk(to.x, to.z);
  route.push({ x, z });
  return route;
}

function inRoom({ x, z }, room) {
  return x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ;
}

function entrance(course, room) {
  const first = course.findIndex(point => inRoom(point, room));
  const from = course[first - 1];
  return { ...center(from), rotation: from.x !== course[first].x ? Math.PI / 2 : 0 };
}

function build(seed, level) {
  const random = seededRandom(seed);
  const graph = roomGraph(random);
  if (graph.end === undefined || graph.optionalLeaf === undefined) return null;
  const rooms = planRooms(graph, random);
  const tiles = Array.from({ length: mapSize }, () => Array(mapSize).fill(Tiles.wall));
  const passages = [...graph.edges, ...graph.hidden].map(([a, b]) => ({
    a, b, hidden: a === graph.secret || b === graph.secret,
    cells: corridor(rooms[a], rooms[b], tiles),
  }));
  const end = rooms[graph.end];
  const exitPassage = passages.find(path => path.a === end.id || path.b === end.id);
  const reverse = path => [...path.cells].reverse();
  const approach = exitPassage.b === end.id ? exitPassage.cells : reverse(exitPassage);
  const door = entrance(approach, end);
  const secrets = passages.filter(path => path.hidden).map((path, index) => ({
    ...entrance(path.b === graph.secret ? path.cells : reverse(path), rooms[graph.secret]),
    breakable: index === 0,
  }));
  const decoration = decorateRooms(rooms, tiles, passages, random, level);
  const { enemySpawns, hazards, content, key } = placeContents({
    rooms, tiles, decoration, end, level, random,
  });
  const first = rooms[0];
  const firstPassage = passages.find(path => !path.hidden && (path.a === 0 || path.b === 0));
  const next = rooms[firstPassage.a === 0 ? firstPassage.b : firstPassage.a];
  const yaw = Math.abs(next.x - first.x) > Math.abs(next.z - first.z)
    ? Math.atan2(first.x - next.x, 0) : Math.atan2(0, first.z - next.z);
  const exit = { ...center(end), rotation: door.rotation };
  if (door.rotation) exit.x += Math.sign(exit.x - door.x) * 3;
  else exit.z += Math.sign(exit.z - door.z) * 3;
  return {
    seed, tiles, rooms, passages, door, secrets, content, enemySpawns, hazards, key, exit,
    start: { ...center(first), yaw, pitch: -0.025 }, ...decoration,
  };
}

export function generateDungeon(seed, level = 1, buildCandidate = build) {
  for (let attempt = 0; attempt < generationAttempts; attempt++) {
    const candidate = buildCandidate((seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, level);
    if (candidate && validateDungeon(candidate, level).length === 0) return { ...candidate, seed, attempt };
  }
  // A bounded, validated fallback keeps a run playable even when all candidates fail.
  const fallback = buildCandidate(4242, level);
  if (fallback && validateDungeon(fallback, level).length === 0) {
    return { ...fallback, seed, attempt: generationAttempts };
  }
  throw new Error(`Could not validate dungeon seed ${seed} at depth ${level}`);
}
