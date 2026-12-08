import { config } from '../config.js';
import { Tiles } from './Materials.js';

export const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const cellKey = (x, z) => Math.floor(z) * 100 + Math.floor(x);
const cell = ({ x, z }) => cellKey(x, z);

export function validateDungeon(dungeon, level) {
  const { tiles, start, key, door, exit, secrets, rooms, passages, hazards, content, enemySpawns, lava } = dungeon;
  const errors = [];
  const at = ({ x, z }) => tiles[Math.floor(z)]?.[Math.floor(x)];
  const hazardCells = new Set(hazards.map(cell));
  const blockedSecrets = secrets.map(cell);
  const safe = point => at(point) === Tiles.floor && !hazardCells.has(cell(point));
  const doorCell = cell(door);

  function flood(blocked, canEnter = safe) {
    const reached = new Set();
    const queue = [start];
    const exclusions = new Set(blocked);
    for (const point of queue) {
      const index = cell(point);
      if (reached.has(index) || exclusions.has(index) || !canEnter(point)) continue;
      reached.add(index);
      for (const [dx, dz] of neighbors) queue.push({ x: point.x + dx, z: point.z + dz });
    }
    return reached;
  }

  function beside(point, range) {
    return neighbors.some(([dx, dz]) => range.has(cell({ x: point.x + dx, z: point.z + dz })));
  }

  const beforeGate = flood([doorCell, ...blockedSecrets]);
  const withoutLocks = flood([]);
  if (!safe(start) || [...hazards, ...lava].some(point => Math.hypot(point.x - start.x, point.z - start.z) < 4)) errors.push('Unsafe spawn');
  if (!key || !beforeGate.has(cell(key)) || !beside(door, beforeGate)) errors.push('Gate or key unreachable with locks closed');
  const unlocked = flood(blockedSecrets);
  if (!unlocked.has(cell(exit))) errors.push('Exit has no safe route after unlocking the gate');
  if (level === config.levels && !enemySpawns.some(spawn => spawn.guardian && unlocked.has(cell(spawn)))) {
    errors.push('Final depth lacks a reachable vault guardian');
  }
  if (flood([doorCell], point => [Tiles.floor, Tiles.lava].includes(at(point))).has(cell(exit))) errors.push('Exit bypasses the gate');
  for (const room of rooms) {
    if (!withoutLocks.has(cell(room))) errors.push(`No safe path to room ${room.id}`);
    if (!['arena', 'hidden vault'].includes(room.type) && !beforeGate.has(cell(room))) errors.push(`Room ${room.id} requires a secret or exit key`);
  }
  for (const [i, first] of rooms.entries()) {
    if (rooms.slice(i + 1).some(second => first.minX <= second.maxX && first.maxX >= second.minX &&
      first.minZ <= second.maxZ && first.maxZ >= second.minZ)) errors.push(`Room ${first.id} overlaps another room`);
  }
  const deadEnd = rooms.find(room => room.optional);
  if (!deadEnd || passages.filter(path => !path.hidden && [path.a, path.b].includes(deadEnd.id)).length !== 1) {
    errors.push('Missing optional dead end');
  }
  for (const path of passages) {
    if (path.cells.some((point, index) => !safe(point) ||
      index > 0 && Math.abs(point.x - path.cells[index - 1].x) + Math.abs(point.z - path.cells[index - 1].z) !== 1)) {
      errors.push(`Unsafe or broken corridor ${path.a}–${path.b}`);
    }
  }
  for (const point of [...content.filter(item => item.type !== 'trap'), ...enemySpawns]) {
    if (!withoutLocks.has(cell(point))) errors.push('Unreachable loot or spawn');
  }
  if (!['spikes', 'plate', 'falling'].every(kind => hazards.some(hazard => hazard.kind === kind))) {
    errors.push('Missing hazard template');
  }
  for (const hazard of hazards) {
    if (at(hazard) !== Tiles.floor || !beside(hazard, withoutLocks)) errors.push(`Hazard ${hazard.id} is misplaced`);
    if (hazard.kind === 'plate' && hazard.targets.some(id => !hazards[id]?.triggered)) errors.push('Pressure plate has no valid target');
  }
  for (const secret of secrets) {
    if (!beside(secret, beforeGate)) errors.push('Secret door lacks a safe approach');
  }
  return errors;
}
