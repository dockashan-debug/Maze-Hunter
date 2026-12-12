import { config } from '../config.js';
import { isPickup } from './Loot.js';

const prompts = {
  key: 'Take key', chest: 'Open chest',
  door: 'Unlock gate', secret: 'Push loose stone', trap: 'Disarm spikes', portal: 'Enter portal',
};

export function createObjects(world, level) {
  if (world.content) {
    return [
      { type: 'portal', ...world.exit }, { type: 'door', ...world.door },
      { type: 'key', ...world.key }, ...world.secrets.map(secret => ({ type: 'secret', ...secret })),
      ...world.content,
    ].map((object, id) => ({ ...object, id, used: false }));
  }
  const { placements } = world;
  const entries = [
    ['portal', world.exit], ['door', world.door], ['secret', world.secret], ['key', world.key],
    ['chest', world.secretTreasure], ['chest', placements[0]],
    ...placements.slice(1, 5).map(point => ['coin', point]),
    ...placements.slice(5, 7).map(point => ['health', point]),
    ...placements.slice(7, 8 + level).map(point => ['trap', point]),
  ];
  entries.push(['chest', placements[16]], ['chest', placements[17]]);
  const rarities = [level === 3 ? 'legendary' : 'epic', 'common', 'rare', level === 1 ? 'common' : 'epic'];
  return entries.map(([type, point], id) => ({
    id, type, ...point, used: false, ...(type === 'chest' ? { rarity: rarities.shift() } : {}),
  }));
}

export function findInteraction(objects, player, world) {
  let best;
  let bestScore = Infinity;
  const cosPitch = Math.cos(player.pitch);
  const viewX = -Math.sin(player.yaw) * cosPitch;
  const viewZ = -Math.cos(player.yaw) * cosPitch;
  const viewY = Math.sin(player.pitch);
  for (const object of objects) {
    if (object.used || isPickup(object)) continue;
    const dx = object.x - player.x;
    const dz = object.z - player.z;
    const distance = Math.hypot(dx, dz);
    const wallTarget = object.type === 'door' || object.type === 'secret';
    const dy = (wallTarget || object.type === 'portal' ? 1.2 : 0.55) -
      (config.eyeHeight + player.height + (player.ground ?? 0)) + world.elevationAt(object.x, object.z);
    const aim = (dx * viewX + dz * viewZ + dy * viewY) / Math.hypot(distance, dy);
    if (distance > config.interactionRange || (distance > 0.5 && aim < 0.33)) continue;
    if (!world.canSee(player, object, wallTarget)) continue;
    const score = distance - aim * 0.5;
    if (score < bestScore) {
      best = object;
      bestScore = score;
    }
  }
  return best;
}

export function interactionPrompt(object, inventory) {
  if (!object) return '';
  if (object.type === 'chest') return `Open ${object.rarity} chest`;
  return object.type === 'door' && !inventory.keys ? 'Locked gate' : prompts[object.type];
}

export function activate(object, { world, inventory, audio, descend, notify, openChest }) {
  switch (object.type) {
    case 'portal':
      if (world.isSolid(world.door.x, world.door.z)) {
        notify('The gate is still locked.', undefined, 'warning');
        return false;
      }
      descend();
      return false;
    case 'door':
      if (!inventory.useKey()) {
        notify('Find the iron key.', undefined, 'warning');
        return false;
      }
      world.open(object);
      audio.effect('door');
      notify('Gate unlocked', undefined, 'success');
      break;
    case 'secret':
      world.open(object);
      audio.effect('door');
      notify('Concealed passage opened', undefined, 'success');
      break;
    case 'key':
      inventory.keys = 1;
      object.pickedAt = performance.now() / 1000;
      audio.effect('coin');
      notify('Iron key found', undefined, 'success');
      break;
    case 'chest':
      openChest(object);
      break;
    case 'trap':
      audio.effect('door');
      notify('Trap disarmed', undefined, 'success');
      break;
  }

  object.used = true;
  return true;
}
