import { config } from '../../src/config.js';
import { findInteraction } from '../../src/gameplay/Interactions.js';
import { items } from '../../src/gameplay/Items.js';
import { fits } from '../../src/player/Collision.js';
import { Tiles } from '../../src/world/Materials.js';

const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const center = ({ x, z }) => ({ x: Math.floor(x) + 0.5, z: Math.floor(z) + 0.5 });
const cell = ({ x, z }) => `${Math.floor(x)},${Math.floor(z)}`;

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function aim(world, player, target, targetHeight) {
  const eye = config.eyeHeight + player.height + player.ground + (player.bob || 0);
  return {
    yaw: Math.atan2(player.x - target.x, player.z - target.z),
    pitch: Math.atan2(targetHeight + world.elevationAt(target.x, target.z) - eye, distance(player, target)),
  };
}

export class Delver {
  constructor(game) {
    this.game = game;
    this.time = performance.now() / 1000;
  }

  // Search only suggests waypoints. Every waypoint must be reached by the
  // running player controller, with collision, enemies, hazards and loot live.
  route(goal, avoid = []) {
    const { world, player } = this.game;
    const excluded = new Set([...(world.hazards ?? []), ...avoid].map(cell));
    const start = center(player);
    const queue = [{ point: start, previous: null }];
    const seen = new Set([cell(start)]);
    for (const node of queue) {
      if (goal(node.point)) {
        const path = [];
        for (let step = node; step; step = step.previous) path.push(step.point);
        return path.reverse();
      }

      for (const [dx, dz] of directions) {
        const point = { x: node.point.x + dx, z: node.point.z + dz };
        const key = cell(point);
        if (seen.has(key) || excluded.has(key) || world.tileAt(point.x, point.z) === Tiles.lava ||
          !fits(world, point.x, point.z, config.playerRadius) ||
          !fits(world, point.x - dx / 2, point.z - dz / 2, config.playerRadius)) continue;
        seen.add(key);
        queue.push({ point, previous: node });
      }
    }
    return null;
  }

  interactionRoute(target, avoid) {
    const { world, player, objects } = this.game;
    const targetHeight = ['door', 'secret', 'portal'].includes(target.type) ? 1.2 : 0.55;
    const reach = target.type === 'door' ? 1 : config.interactionRange;
    return this.route(point => {
      if (distance(point, target) > reach) return false;
      const pose = { ...player, ...point, height: 0, ground: world.elevationAt(point.x, point.z), bob: 0 };
      Object.assign(pose, aim(world, pose, target, targetHeight));
      return findInteraction(objects, pose, world) === target;
    }, avoid);
  }

  lookAt(target, height) {
    const player = this.game.player;
    Object.assign(player, aim(this.game.world, player, target, height));
    player.settleLook();
  }

  nearbyEnemy(includeGuardian) {
    const { combat, enemies, player, world } = this.game;
    const range = items[combat.weapon].range;
    return enemies.active
      .filter(enemy => enemy.health && (includeGuardian || !enemy.guardian) &&
        distance(player, enemy) < range + 0.35 && world.canSee(player, enemy))
      .sort((a, b) => distance(player, a) - distance(player, b))[0];
  }

  step(key, includeGuardian = false) {
    const game = this.game;
    requireThat(game.state === 'playing', `depth ${game.level}: run ended before reaching the portal (${game.state})`);
    for (const code of movement) game.input.keys.delete(code);
    if (key) game.input.keys.add(key);

    const injured = game.player.health <= 70;
    const potion = injured ? game.inventory.slots.findIndex(stack => stack?.id === 'potion') : -1;
    if (potion >= 0) game.useItem(potion);

    if (!game.combat.cooldown && !game.combat.equipTime) {
      const enemy = this.nearbyEnemy(includeGuardian);
      if (enemy) {
        this.lookAt(enemy, enemy.guardian ? 1.29 : 1.08);
        game.attack();
      }
    }
    const player = game.player;
    if (key) {
      player.yaw = player.targetYaw = 0;
      player.pitch = player.targetPitch = 0;
    }
    this.time += config.fixedStep;
    game.update(config.fixedStep, this.time);
    requireThat(fits(game.world, player.x, player.z, config.playerRadius), 'player overlapped a solid tile');
  }

  walk(path, description) {
    requireThat(path, `seed ${this.game.seed} depth ${this.game.level}: no route to ${description}`);
    const player = this.game.player;
    for (const point of path) {
      let steps = 0;
      while (distance(player, point) > 0.03) {
        requireThat(steps++ < 60, `player could not reach ${cell(point)} en route to ${description}`);
        const dx = point.x - player.x, dz = point.z - player.z;
        this.step(Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dz > 0 ? 'KeyS' : 'KeyW'));
      }
    }
    for (const code of movement) this.game.input.keys.delete(code);
  }

  approach(target, avoid) {
    const targetHeight = ['door', 'secret', 'portal'].includes(target.type) ? 1.2 : 0.55;
    this.walk(this.interactionRoute(target, avoid), target.type);
    this.lookAt(target, targetHeight);
    requireThat(findInteraction(this.game.objects, this.game.player, this.game.world) === target,
      `could not target ${target.type} ${target.id} from its approach`);
  }

  takeDrops(drops) {
    for (const drop of drops) {
      if (drop.used) continue;
      const { world } = this.game;
      this.walk(this.route(point => distance(point, drop) < 0.78 && world.canSee(point, drop)), `loot ${drop.id}`);
      for (let i = 0; i < 60 && !drop.used; i++) this.step();
      requireThat(drop.used, `seed ${this.game.seed} depth ${this.game.level}: failed to pick up ${drop.itemId}`);
    }
  }

  selectWeapon() {
    const { inventory } = this.game;
    const slot = inventory.slots.slice(0, 9).reduce((best, stack, slot, slots) =>
      (items[stack?.id]?.damage ?? 0) > (items[slots[best]?.id]?.damage ?? 0) ? slot : best, inventory.selected);
    this.game.selectSlot(slot);
  }

  explore({ checkLockedInteraction = false, tour = false } = {}) {
    const { game } = this;
    const { world, objects, player } = game;
    const [portal, gate] = ['portal', 'door'].map(type => objects.find(object => object.type === type));
    const key = objects.find(object => object.type === 'key');
    const chest = objects.find(object => object.type === 'chest' && object.armory);
    requireThat(portal && gate && key && chest, 'missing a required progression object');
    requireThat(distance(player, world.start) === 0 && fits(world, player.x, player.z, config.playerRadius),
      'the player did not start at a valid entrance');
    requireThat(!this.interactionRoute(portal) && world.isSolid(gate.x, gate.z), 'the closed gate can be bypassed');

    if (checkLockedInteraction) {
      this.approach(gate, [key]);
      game.interact();
      requireThat(!gate.used && !game.inventory.keys, 'the gate accepted an empty keyring');
    }

    this.approach(key, [key]);
    requireThat(!key.used && game.inventory.keys === 0, 'key was picked up before the interaction');
    game.interact();
    requireThat(key.used && game.inventory.keys === 1, 'the key interaction did not award the iron key');

    if (tour) {
      for (const kind of ['ancient hall', 'lava chamber']) {
        const room = world.rooms.find(room => room.type === kind);
        this.walk(this.route(point => cell(point) === cell(room)), kind);
      }
    }

    this.approach(chest);
    const existing = new Set(objects.map(object => object.id));
    game.interact();
    const drops = objects.filter(object => object.type === 'loot' && !existing.has(object.id));
    requireThat(chest.used && drops.some(drop => drop.itemId === 'knife'), 'the armory did not release its loot');
    this.takeDrops(drops);
    this.selectWeapon();
    requireThat(game.inventory.slots.some(stack => stack?.id === 'knife'), 'armory knife was not collected');

    this.approach(gate);
    // Verify a real walking attempt is stopped before unlocking.
    const dx = gate.x - player.x, dz = gate.z - player.z;
    const towardGate = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dz > 0 ? 'KeyS' : 'KeyW');
    const distanceToGate = distance(player, gate);
    for (let i = 0; i < Math.ceil((distanceToGate + 0.2) / (config.walkSpeed * config.fixedStep)); i++) this.step(towardGate);
    requireThat(cell(player) !== cell(gate), 'player walked into the closed gate');
    this.approach(gate);

    return { key, chest, gate, portal };
  }

  unlock({ gate, portal }) {
    const { game } = this;
    game.interact();
    requireThat(gate.used && !game.inventory.keys && !game.world.isSolid(gate.x, gate.z), 'key did not open the gate');
    this.walk(this.route(point => cell(point) === cell(gate)), 'opened gate');
    this.approach(portal);
  }

  defeatGuardian(portal) {
    const { game } = this;
    const guardian = game.enemies.active.find(enemy => enemy.guardian);
    requireThat(guardian?.health > 0, 'depth three is missing a live guardian');
    game.interact();
    requireThat(game.state === 'playing' && game.level === 3, 'the final portal opened while the guardian lived');
    this.walk(this.route(point => distance(point, guardian) < 2 &&
      game.world.canSee(point, guardian)), 'vault guardian');
    for (let i = 0; i < 360 && guardian.health; i++) this.step(undefined, true);
    requireThat(guardian.health === 0, 'vault guardian was not defeated with collected weapons');
    this.approach(portal);
    return guardian;
  }

  completeFloor(options) {
    const level = this.game.level;
    const proof = this.explore(options);
    this.unlock(proof);
    if (level === config.levels) this.defeatGuardian(proof.portal);
    this.game.interact();
    requireThat(level === config.levels ? this.game.state === 'victory' : this.game.level === level + 1,
      'the portal did not advance the run');
    return proof;
  }
}
