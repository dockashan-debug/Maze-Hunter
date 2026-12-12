import { fits } from '../player/Collision.js';
import { seededRandom } from '../world/Materials.js';
import { items, validStack } from './Items.js';

const tables = {
  common: { gold: [3, 6], rolls: 1, weights: { knife: 55, potion: 30, boots: 10, sword: 5 } },
  rare: { gold: [6, 10], rolls: 2, weights: { knife: 15, sword: 36, potion: 30, helmet: 10, greaves: 7, greatsword: 2 } },
  epic: { gold: [10, 16], rolls: 2, weights: { sword: 34, greatsword: 16, chestplate: 18, charm: 13, potion: 14, greaves: 5 } },
  legendary: { gold: [16, 24], rolls: 3, weights: { greatsword: 42, chestplate: 21, charm: 19, sword: 12, potion: 6 } },
};

export function chestLoot(seed, chest) {
  const random = seededRandom((seed ^ Math.imul(chest.id + 1, 2654435761)) >>> 0);
  const { gold: [low, high], rolls, weights } = tables[chest.rarity];
  const result = new Map([['coin', low + Math.floor(random() * (high - low + 1))]]);
  if (chest.armory) result.set('knife', 1);
  const choices = Object.entries(weights);
  for (let i = 0; i < rolls; i++) {
    let cursor = random() * choices.reduce((sum, [, weight]) => sum + weight, 0);
    const [id] = choices.find(([, weight]) => (cursor -= weight) < 0);
    result.set(id, (result.get(id) ?? 0) + (id === 'potion' ? 2 : 1));
  }
  return [...result].flatMap(([id, quantity]) => {
    const piles = [];
    while (quantity) {
      const amount = Math.min(quantity, items[id].stack);
      piles.push({ id, quantity: amount });
      quantity -= amount;
    }
    return piles;
  });
}

export function isPickup(object) {
  return object.type === 'coin' || object.type === 'health' || object.type === 'loot';
}

export function dropPoint(world, origin, angle, distance) {
  const point = { x: origin.x + Math.sin(angle) * distance, z: origin.z + Math.cos(angle) * distance };
  return fits(world, point.x, point.z, 0.12) && world.canSee(origin, point) ? point : { x: origin.x, z: origin.z };
}

export function validDrop(object) {
  return object?.type === 'loot' && Number.isSafeInteger(object.id) && object.id >= 1000 && object.id < 1e9 &&
    Number.isFinite(object.x) && Number.isFinite(object.z) &&
    validStack({ id: object.itemId, quantity: object.quantity });
}

export class GroundLoot {
  constructor(objects, world, saved = [], onCollect) {
    this.objects = objects;
    this.world = world;
    this.onCollect = onCollect;
    const restored = new Set();
    this.nextId = 1000;
    for (const drop of Array.isArray(saved) ? saved : []) {
      if (!validDrop(drop) || restored.has(drop.id) || !fits(world, drop.x, drop.z, 0.1)) continue;
      restored.add(drop.id);
      objects.push({
        id: drop.id, type: 'loot', x: drop.x, z: drop.z, itemId: drop.itemId,
        quantity: drop.quantity, blocked: drop.blocked === true, used: false,
      });
      this.nextId = Math.max(this.nextId, drop.id + 1);
    }
  }

  spawn({ x, z }, stack, { blocked = false, delay = 0, visualTime } = {}) {
    const spawnedAt = performance.now() / 1000;
    this.objects.push({ id: this.nextId++, type: 'loot', x, z, itemId: stack.id,
      quantity: stack.quantity, used: false, blocked, spawnedAt, visualSpawnedAt: visualTime, availableAt: spawnedAt + delay });
  }

  open(seed, chest, player, visualTime) {
    const loot = chestLoot(seed, chest);
    const angle = Math.atan2(player.x - chest.x, player.z - chest.z);
    loot.forEach((stack, index) => {
      const offset = (index - (loot.length - 1) / 2) * 0.54;
      const point = dropPoint(this.world, chest, angle + offset, 0.7);
      this.spawn(point, stack, { delay: 0.36, visualTime });
    });
    return loot.map(stack => stack.id === 'coin' ? `${stack.quantity} coins` :
      `${items[stack.id].name}${stack.quantity > 1 ? ` ×${stack.quantity}` : ''}`).join(', ');
  }

  update(player, inventory, time, notify, audio, visualTime = time) {
    let changed = false;
    for (let index = this.objects.length - 1; index >= 0; index--) {
      const object = this.objects[index];
      if (!isPickup(object) && object.type !== 'key') continue;
      if (object.used) {
        if (object.type === 'loot' && visualTime - (object.visualPickedAt ?? object.pickedAt) > 0.28) this.objects.splice(index, 1);
        continue;
      }
      const distance = Math.hypot(player.x - object.x, player.z - object.z);
      if (distance > 0.82) {
        object.blocked = false;
        object.warned = false;
        continue;
      }
      if (object.blocked || time < (object.availableAt ?? 0) || !this.world.canSee(player, object)) continue;
      if (object.type === 'key') {
        inventory.keys = 1;
        object.used = true;
        object.pickedAt = time;
        object.visualPickedAt = visualTime;
        this.onCollect?.(object);
        audio.effect('coin');
        notify('Iron key found', undefined, 'success');
        changed = true;
        continue;
      }
      const id = object.itemId ?? (object.type === 'coin' ? 'coin' : 'potion');
      const quantity = object.quantity ?? 1;
      const count = inventory.add(id, quantity);
      if (!count) {
        if (!object.warned) notify('Inventory full. Loot remains on the ground.', undefined, 'warning');
        object.warned = true;
        continue;
      }

      object.quantity = quantity - count;
      object.used = object.quantity === 0;
      object.pickedAt = time;
      object.visualPickedAt = visualTime;
      this.onCollect?.(object);
      audio.effect(id === 'coin' ? 'coin' : 'pickup');
      notify(id === 'coin' ? `+${count} ${count === 1 ? 'coin' : 'coins'}` :
        `${items[id].name}${count > 1 ? ` ×${count}` : ''} collected`, undefined, 'success');
      changed = true;
    }
    return changed;
  }

  snapshot() {
    return this.objects.filter(object => object.type === 'loot' && !object.used)
      .map(({ id, type, x, z, itemId, quantity, blocked }) => ({ id, type, x, z, itemId, quantity, blocked }));
  }
}
