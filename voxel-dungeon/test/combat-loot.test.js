import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config.js';
import { Game } from '../src/core/Game.js';
import { Combat } from '../src/gameplay/Combat.js';
import { Inventory, slotCount } from '../src/gameplay/Inventory.js';
import { items } from '../src/gameplay/Items.js';
import { chestLoot, GroundLoot } from '../src/gameplay/Loot.js';
import { createLevel } from '../src/gameplay/Save.js';
import { Player } from '../src/player/Player.js';
import { arenaEntry, encounterSeed, playGuardian } from './support/encounter.js';

const noop = () => {};
const position = { x: 6.5, z: 6.5 };
const floor = {
  canSee: () => true,
  isSolid: () => false,
  elevationAt: () => 0,
};
const strikeTarget = (distance, health = 30) => ({ x: position.x, z: position.z - distance, health });

test('reach and recovery allow one target and one hit per melee attack', () => {
  const player = new Player({ ...position, yaw: 0, pitch: -0.2 });
  const combat = new Combat();
  const near = strikeTarget(1.3), farther = strikeTarget(1.6), distant = strikeTarget(3);
  assert.equal(combat.attack(player, floor, [farther, near, near, distant]).hit, near);
  assert.equal(near.health, 25);
  assert.equal(farther.health, 30);
  assert.equal(combat.attack(player, floor, [near]), null);
  combat.update(items.fists.cooldown - 0.01);
  assert.equal(combat.attack(player, floor, [near]), null);
  combat.update(0.011);
  assert.equal(combat.attack(player, floor, [distant]).hit, undefined);
  assert.equal(distant.health, 30);
  combat.update(1);
  combat.equip('greatsword');
  assert.equal(combat.attack(player, floor, [distant]), null);
  combat.update(0.16);
  assert.equal(combat.attack(player, { ...floor, canSee: () => false }, [distant]).hit, undefined);
  combat.update(1);
  assert.equal(combat.attack(player, floor, [distant]).hit, distant);
  assert.equal(distant.health, 0);
});

test('lethal hits save and notify once, and enemy deaths leave the existing ground loot alone', () => {
  for (const guardian of [false, true]) {
    const player = new Player({ ...position, yaw: 0, pitch: 0 });
    const defeated = { ...strikeTarget(1.2, 5), guardian };
    const objects = [];
    const loot = new GroundLoot(objects, floor);
    loot.spawn(position, { id: 'coin', quantity: 1 });
    const before = loot.snapshot();
    const events = [];
    const game = {
      state: 'playing', input: { active: true }, renderer: { available: true },
      combat: new Combat(), inventory: new Inventory(), enemies: { active: [defeated] }, world: floor, player, objects, loot,
      audio: { effect: noop }, hud: { hit: () => events.push('hit') }, notify: message => events.push(message),
      save: () => events.push('save'),
    };
    for (let i = 0; i < 5; i++) {
      Game.prototype.attack.call(game);
      game.combat.update(1);
    }
    assert.equal(defeated.health, 0);
    assert.deepEqual(events, ['hit', guardian ? 'Vault guardian defeated' : 'Sentinel defeated', 'save']);
    assert.deepEqual(loot.snapshot(), before);
  }
});

test('generated chests still yield deterministic loot with the guaranteed knife', () => {
  const { world, objects } = createLevel(encounterSeed, 3);
  const armory = objects.find(object => object.armory);
  const vault = objects.find(object => object.rarity === 'legendary');
  const expected = [
    { id: 'coin', quantity: 7 }, { id: 'knife', quantity: 1 }, { id: 'knife', quantity: 1 }, { id: 'sword', quantity: 1 },
  ];
  assert.deepEqual(chestLoot(encounterSeed, armory), expected);
  assert(chestLoot(encounterSeed, vault).some(stack => stack.id === 'greatsword'));
  const loot = new GroundLoot([], world);
  loot.open(encounterSeed, armory, position);
  assert.deepEqual(loot.snapshot().map(({ itemId, quantity }) => ({ id: itemId, quantity })), expected);
});

test('a full backpack preserves the rest of a partially collected stack across a checkpoint', () => {
  const inventory = new Inventory();
  for (let index = 0; index < slotCount; index++) inventory.set(index, { id: 'knife', quantity: 1 });
  inventory.set(0, { id: 'potion', quantity: 7 });
  const objects = [];
  const loot = new GroundLoot(objects, floor);
  loot.spawn(position, { id: 'potion', quantity: 4 });
  const notices = [];
  const pickup = controller => controller.update(position, inventory, performance.now() / 1000 + 1,
    notice => notices.push(notice), { effect: noop });
  assert.equal(pickup(loot), true);
  assert.equal(inventory.get(0).quantity, 8);
  assert.equal(pickup(loot), false);
  assert.equal(pickup(loot), false);
  assert.deepEqual(notices, ['Health Potion collected', 'Inventory full. Loot remains on the ground.']);
  const [drop] = loot.snapshot();
  assert.equal(drop.quantity, 3);
  const restored = new GroundLoot([], floor, [drop, drop]);
  inventory.remove(1, 1);
  assert.equal(pickup(restored), true);
  assert.equal(pickup(restored), false);
  assert.equal(inventory.get(0).quantity + inventory.get(1).quantity, 11);
  assert.deepEqual(restored.snapshot(), []);
});

test('dropped loot is collected only after walking away and returning', () => {
  const objects = [];
  const inventory = new Inventory();
  inventory.add('potion', 4);
  const stack = inventory.remove(0, 2);
  const loot = new GroundLoot(objects, floor);
  loot.spawn(position, stack, { blocked: true });
  const collect = player => loot.update(player, inventory, performance.now() / 1000 + 1, noop, { effect: noop });
  assert.equal(collect(position), false);
  assert.equal(inventory.get(0).quantity, 2);
  assert.equal(collect({ ...position, x: position.x + 1 }), false);
  assert.equal(collect(position), true);
  assert.equal(collect(position), false);
  assert.equal(inventory.get(0).quantity, 4);
});

function encounter(weapon, retreat) {
  const { world, enemies } = createLevel(encounterSeed, 3);
  const player = new Player(arenaEntry);
  const combat = new Combat();
  const inventory = new Inventory();
  if (weapon !== 'fists') inventory.add(weapon, 1);
  combat.equip(inventory.weapon);
  const game = {
    world, enemies, player, combat, inventory, hurt: 0,
    input: {
      keys: new Set(),
      axis(negative, positive) { return Number(this.keys.has(positive)) - Number(this.keys.has(negative)); },
    },
    attack() { return combat.attack(player, world, enemies.active, inventory.bonus); },
    update(dt) {
      combat.update(dt);
      player.update(this.input, world, dt);
      this.hurt = Math.max(0, this.hurt - dt);
      enemies.update(player, world, dt, damage => {
        player.health -= Math.max(1, damage - inventory.armor);
        this.hurt = config.hurtRecovery;
      }, !this.hurt);
    },
  };
  return playGuardian(game, { retreat });
}

for (const [weapon, hits] of [['fists', 13], ['knife', 6], ['greatsword', 2]]) {
  test(`seed ${encounterSeed} depth 3 guardian can be defeated with ${weapon}`, t => {
    const standing = encounter(weapon, false);
    const retreating = encounter(weapon, true);
    for (const result of [standing, retreating]) {
      assert.equal(result.guardianHealth, 0);
      assert.equal(result.strikes, hits);
      assert(result.damageTaken < config.maxHealth);
      assert(result.elapsed >= items[weapon].cooldown * (hits - 1));
    }
    assert(retreating.damageTaken <= standing.damageTaken);
    if (weapon === 'fists') assert(retreating.damageTaken < standing.damageTaken);
    t.diagnostic(JSON.stringify({ standing, retreating }));
  });
}
