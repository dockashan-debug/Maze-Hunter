import { config } from '../config.js';
import { RuntimeFailure } from '../core/RuntimeFailure.js';
import { fits } from '../player/Collision.js';
import { generateDungeon } from '../world/DungeonGenerator.js';
import { cellKey, neighbors } from '../world/DungeonValidation.js';
import { generateLegacyDungeon } from '../world/LegacyDungeon.js';
import { VoxelWorld } from '../world/VoxelWorld.js';
import { Enemies } from './Enemies.js';
import { createObjects } from './Interactions.js';
import { hotbarSize, slotCount } from './Inventory.js';
import { equipmentSlots, items, validStack } from './Items.js';
import { validDrop } from './Loot.js';

const runKey = 'voxel-dungeon.run.v1';
const settingsKey = 'voxel-dungeon.settings.v1';
const legacyGeneration = 1;
export const currentGeneration = 2;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = value => Number.isSafeInteger(value) && value >= 0;
const isStack = value => isRecord(value) && typeof value.id === 'string' && validStack(value);

function write(key, value) {
  let storage;
  try {
    storage = globalThis.localStorage;
  } catch {
    return 'unavailable';
  }
  if (!storage) return 'unavailable';

  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    return 'saved';
  } catch (error) {
    if (error?.name === 'QuotaExceededError' || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED') return 'quota';
    if (error?.name === 'SecurityError') return 'unavailable';
    return 'failed';
  }
}

function validBag(bag) {
  return isRecord(bag) &&
    Array.isArray(bag.slots) && bag.slots.length <= slotCount &&
    bag.slots.every(stack => stack === null || isStack(stack) && stack.id !== 'coin') &&
    isRecord(bag.gear) && Object.entries(bag.gear).every(([slot, stack]) =>
      equipmentSlots.includes(slot) && (stack === null || isStack(stack) && items[stack.id].slot === slot)) &&
    Number.isInteger(bag.selected) && bag.selected >= 0 && bag.selected < hotbarSize;
}

function inspectRun(run) {
  if (!isRecord(run)) return 'corrupt';
  if (Object.hasOwn(run, 'generation')) {
    if (!Number.isSafeInteger(run.generation) || run.generation < 1) return 'corrupt';
    if (run.generation !== legacyGeneration && run.generation !== currentGeneration) return 'unsupported';
  }

  if (!Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff ||
    !Number.isInteger(run.level) || run.level < 1 || run.level > config.levels ||
    !isId(run.coins) || (run.keys !== 0 && run.keys !== 1) ||
    !Number.isInteger(run.health) || run.health <= 0 || run.health > config.maxHealth ||
    !isRecord(run.position) || !['x', 'z', 'yaw', 'pitch'].every(key => Number.isFinite(run.position[key])) ||
    Math.abs(run.position.pitch) >= Math.PI / 2 ||
    !Array.isArray(run.used) || !run.used.every(isId) ||
    (Object.hasOwn(run, 'defeated') && (!Array.isArray(run.defeated) || !run.defeated.every(isId))) ||
    (Object.hasOwn(run, 'bag') && !validBag(run.bag)) ||
    (Object.hasOwn(run, 'drops') && (!Array.isArray(run.drops) ||
      !run.drops.every(drop => isRecord(drop) && typeof drop.itemId === 'string' && validDrop(drop) &&
        (!Object.hasOwn(drop, 'blocked') || typeof drop.blocked === 'boolean')) ||
      new Set(run.drops.map(drop => drop.id)).size !== run.drops.length))) return 'corrupt';
  return 'ready';
}

export function createLevel(seed, level, generation = currentGeneration) {
  let dungeon;
  try {
    dungeon = generation === legacyGeneration ? generateLegacyDungeon(seed) : generateDungeon(seed, level);
  } catch (error) {
    throw new RuntimeFailure('generation', error);
  }
  try {
    const world = new VoxelWorld(dungeon);
    return { world, objects: createObjects(world, level), enemies: new Enemies(world, level) };
  } catch (error) {
    throw new RuntimeFailure('level-init', error);
  }
}

function checkpointKeys(run, { objects, enemies }) {
  if (run.used.some(id => !objects[id] || objects[id].type === 'portal' || objects[id].type === 'loot') ||
    run.defeated?.some(id => !enemies.active[id])) return null;

  const key = objects.find(object => object.type === 'key');
  const gate = objects.find(object => object.type === 'door');
  const keyCollected = run.used.includes(key.id);
  const gateOpen = run.used.includes(gate.id);
  if (gateOpen) return keyCollected && run.keys === 0 ? 0 : null;
  if (!keyCollected) return run.keys === 0 ? 0 : null;
  // The collected key can only have been spent on this gate. Replace it if the gate is still closed.
  return 1;
}

function positionFits(world, { x, z }) {
  return !world.isSolid(x, z) && fits(world, x, z, config.playerRadius);
}

function reachablePosition(world, { x, z }) {
  if (!positionFits(world, { x, z })) return false;
  const target = cellKey(x, z);
  const queue = [[Math.floor(world.start.x), Math.floor(world.start.z)]];
  const visited = new Set();
  for (const [column, row] of queue) {
    const cell = cellKey(column, row);
    if (cell === target) return true;
    if (visited.has(cell) || world.isSolid(column, row)) continue;
    visited.add(cell);
    for (const [dx, dz] of neighbors) queue.push([column + dx, row + dz]);
  }
  return false;
}

export function restoreRun(run) {
  const status = inspectRun(run);
  if (status !== 'ready') return { status };

  const generation = run.generation ?? legacyGeneration;
  let level;
  try {
    level = createLevel(run.seed, run.level, generation);
  } catch (error) {
    return { status: 'corrupt', error };
  }
  const keys = checkpointKeys(run, level);
  if (keys === null) return { status: 'corrupt' };

  const { world, objects, enemies } = level;
  for (const id of run.used) {
    const object = objects[id];
    object.used = true;
    if (object.type === 'door' || object.type === 'secret') world.open(object);
  }
  for (const id of run.defeated ?? []) enemies.active[id].health = 0;
  const position = reachablePosition(world, run.position) ? run.position : world.start;
  return { status: 'ready', run: { ...run, generation, keys, position }, level };
}

export function readRun() {
  let raw;
  try {
    raw = localStorage.getItem(runKey);
  } catch {
    return { status: 'unavailable' };
  }
  if (raw === null) return { status: 'missing' };

  let run;
  try {
    run = JSON.parse(raw);
  } catch {
    return { status: 'corrupt' };
  }
  return restoreRun(run);
}

export function writeRun(run, level) {
  if (run !== null && (inspectRun(run) !== 'ready' || !level ||
    !positionFits(level.world, run.position) || checkpointKeys(run, level) !== run.keys)) {
    return 'invalid';
  }
  return write(runKey, run);
}

export function readSettings() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(settingsKey));
  } catch {
    saved = null;
  }
  const volume = saved?.volume;
  const sensitivity = saved?.sensitivity;
  return {
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.65,
    sensitivity: Number.isFinite(sensitivity) ? Math.min(2, Math.max(0.5, sensitivity)) : 1,
  };
}

export function writeSettings(settings) {
  return write(settingsKey, settings) === 'saved';
}
