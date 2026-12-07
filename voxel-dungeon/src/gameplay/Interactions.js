import { config } from '../config.js';

const prompts = {
  coin: 'Take coin', key: 'Take key', chest: 'Open chest', health: 'Drink tonic',
  door: 'Unlock gate', secret: 'Push loose stone', trap: 'Disarm spikes', portal: 'Enter portal',
};

export function createObjects(world, level) {
  const { placements } = world;
  const entries = [
    ['portal', world.exit], ['door', world.door], ['secret', world.secret], ['key', world.key],
    ['chest', world.secretTreasure], ['chest', placements[0]],
    ...placements.slice(1, 5).map(point => ['coin', point]),
    ...placements.slice(5, 7).map(point => ['health', point]),
    ...placements.slice(7, 8 + level).map(point => ['trap', point]),
  ];
  return entries.map(([type, point], id) => ({ id, type, ...point, used: false }));
}

export function findInteraction(objects, player, world) {
  let best;
  let bestScore = Infinity;
  const cosPitch = Math.cos(player.pitch);
  const viewX = -Math.sin(player.yaw) * cosPitch;
  const viewZ = -Math.cos(player.yaw) * cosPitch;
  const viewY = Math.sin(player.pitch);
  for (const object of objects) {
    if (object.used) continue;
    const dx = object.x - player.x;
    const dz = object.z - player.z;
    const distance = Math.hypot(dx, dz);
    const dy = (object.type === 'door' || object.type === 'secret' || object.type === 'portal' ? 1.2 : 0.55) -
      (config.eyeHeight + player.height);
    const aim = (dx * viewX + dz * viewZ + dy * viewY) / Math.hypot(distance, dy);
    if (distance > config.interactionRange || (distance > 0.5 && aim < 0.33)) continue;
    if (!world.canSee(player, object, true)) continue;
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
  return object.type === 'door' && !inventory.keys ? 'Locked gate' : prompts[object.type];
}

export function activate(object, { world, player, inventory, audio, descend, notify }) {
  switch (object.type) {
    case 'portal':
      if (world.isSolid(world.door.x, world.door.z)) {
        notify('The gate is still locked.');
        return false;
      }
      descend();
      return false;
    case 'door':
      if (!inventory.useKey()) {
        notify('Find the iron key.');
        return false;
      }
      world.open(object);
      audio.effect('door');
      notify('Gate unlocked');
      break;
    case 'secret':
      world.open(object);
      audio.effect('door');
      notify('Secret chamber discovered');
      break;
    case 'coin':
      inventory.coins += 1;
      audio.effect('coin');
      notify('+1 coin');
      break;
    case 'key':
      inventory.keys += 1;
      audio.effect('coin');
      notify('Iron key found');
      break;
    case 'chest':
      inventory.coins += object.z === world.secretTreasure.z && object.x === world.secretTreasure.x ? 8 : 4;
      audio.effect('chest');
      notify('Treasure collected');
      break;
    case 'health':
      if (player.health === config.maxHealth) {
        notify('Health is already full.');
        return false;
      }
      player.health = Math.min(config.maxHealth, player.health + 30);
      audio.effect('coin');
      notify('Health restored');
      break;
    case 'trap':
      audio.effect('door');
      notify('Trap disarmed');
      break;
  }

  object.used = true;
  return true;
}
