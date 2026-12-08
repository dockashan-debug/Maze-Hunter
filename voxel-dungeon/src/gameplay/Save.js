import { config } from '../config.js';

const runKey = 'voxel-dungeon.run.v1';
const settingsKey = 'voxel-dungeon.settings.v1';

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readRun() {
  const run = read(runKey);
  if (!run || !Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff ||
    !Number.isInteger(run.level) || run.level < 1 || run.level > config.levels ||
    !Number.isInteger(run.coins) || run.coins < 0 || !Number.isInteger(run.keys) || run.keys < 0 || run.keys > 1 ||
    !Number.isInteger(run.health) || run.health <= 0 || run.health > config.maxHealth ||
    !run.position || !['x', 'z', 'yaw', 'pitch'].every(key => Number.isFinite(run.position[key])) ||
    Math.abs(run.position.pitch) >= Math.PI / 2 ||
    !Array.isArray(run.used) || !run.used.every(id => Number.isInteger(id) && id >= 0)) return null;
  return { ...run, generation: run.generation === 2 ? 2 : 1 };
}

export function writeRun(run) {
  return write(runKey, run);
}

export function readSettings() {
  const saved = read(settingsKey);
  const volume = saved?.volume;
  const sensitivity = saved?.sensitivity;
  return {
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.65,
    sensitivity: Number.isFinite(sensitivity) ? Math.min(2, Math.max(0.5, sensitivity)) : 1,
  };
}

export function writeSettings(settings) {
  return write(settingsKey, settings);
}
