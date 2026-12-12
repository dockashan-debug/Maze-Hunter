import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { config } from '../src/config.js';
import { Combat } from '../src/gameplay/Combat.js';
import { Enemies } from '../src/gameplay/Enemies.js';
import { fallingImpactProgress, Hazards, hazardTip } from '../src/gameplay/Hazards.js';
import { items } from '../src/gameplay/Items.js';
import { HUD } from '../src/ui/HUD.js';
import { animateEnemy, animateWeapon, defeatDuration } from '../src/world/Animation.js';
import { EnvironmentView } from '../src/world/EnvironmentView.js';
import { Tiles } from '../src/world/Materials.js';
import { ambientLimit, burstLimit, VisualEffects } from '../src/world/VisualEffects.js';

const player = { x: 2.5, z: 2.5, yaw: 0, pitch: -0.26, height: 0, bob: 0 };
const floor = {
  canSee: () => true, elevationAt: () => 0, tileAt: () => Tiles.floor,
  enemySpawns: [{ x: 2.5, z: 1 }],
};
const quiet = { damage() {}, notify() {}, audio: { effect() {} } };

function weaponPose(combat, reduced = false, at = player, time = 0) {
  const mount = new THREE.Object3D();
  animateWeapon(mount, at, combat, 1.57, time, reduced);
  return mount;
}

function enemyModel() {
  const model = new THREE.Group();
  model.userData = {
    head: new THREE.Group(),
    arms: [new THREE.Group(), new THREE.Group()],
    legs: [new THREE.Group(), new THREE.Group()],
  };
  return model;
}

test('the input frame applies damage and shows the contact pose for every weapon', () => {
  for (const weapon of ['fists', 'knife', 'sword', 'greatsword']) {
    const combat = new Combat();
    combat.equip(weapon);
    combat.update(0.16);
    const idle = weaponPose(combat);
    const enemy = { x: 2.5, z: 1.35, health: 100 };
    assert.equal(combat.attack(player, floor, [enemy]).hit, enemy);
    assert.equal(enemy.health, 100 - items[weapon].damage);
    assert(weaponPose(combat).position.distanceTo(idle.position) > 0.15);
    assert.equal(combat.attack(player, floor, [enemy]), null);
    combat.update(items[weapon].cooldown);
    assert(weaponPose(combat).position.equals(idle.position));
  }
});

test('attack recovery and equipment timing agree across frame rates', () => {
  const atRate = stepCount => {
    const combat = new Combat();
    combat.equip('greatsword');
    const lower = weaponPose(combat).position.y;
    for (let i = 0; i < stepCount; i++) combat.update(0.16 / stepCount);
    combat.update(0.000001); // Clear the floating point remainder in the existing equip timer.
    assert(weaponPose(combat).position.y > lower);
    combat.attack(player, floor, []);
    for (let i = 0; i < stepCount; i++) combat.update(0.38 / stepCount);
    return weaponPose(combat).rotation.z;
  };
  assert(Math.abs(atRate(12) - atRate(48)) < 1e-10);
});

test('enemy stride and hit reaction are cosmetic and follow live state', () => {
  const enemy = new Enemies(floor, 1).active[0];
  const model = enemyModel();
  enemy.moving = enemy.alert = true;
  animateEnemy(model, enemy, 0, 0.1, false);
  assert.notEqual(model.userData.legs[0].rotation.x, 0);
  const oldPosition = { x: enemy.x, z: enemy.z };
  new Combat().attack(player, floor, [enemy]);
  animateEnemy(model, enemy, 0, 0.1, false);
  assert.equal(enemy.hitTime, 0.26);
  assert(model.rotation.x < 0);
  assert.deepEqual({ x: enemy.x, z: enemy.z }, oldPosition);
});

test('a live defeat has a brief collapse and a restored defeated enemy stays hidden', () => {
  const enemy = { ...new Enemies(floor, 1).active[0], health: 0, defeatedAt: 1 };
  const model = enemyModel();
  animateEnemy(model, enemy, 0, 1 + defeatDuration / 2, false);
  assert.equal(model.visible, true);
  assert(model.rotation.x < -0.3);
  assert(model.scale.y < 1);
  animateEnemy(model, enemy, 0, 1 + defeatDuration + 0.01, false);
  assert.equal(model.visible, false);
  animateEnemy(model, { ...enemy, defeatedAt: undefined }, 0, 0, false);
  assert.equal(model.visible, false);
});

test('guardian preparation and strike use the actual melee and recovery state', () => {
  const close = { ...player, x: 2.5, z: 1.6 };
  const enemies = new Enemies({ ...floor, enemySpawns: [{ ...floor.enemySpawns[0], guardian: true }] }, 3);
  const [guardian] = enemies.active;
  const model = enemyModel();
  const hits = [];
  enemies.update(close, floor, 0, amount => hits.push(amount), false);
  animateEnemy(model, guardian, 0, 0, false);
  const ready = model.userData.arms[0].rotation.x;
  assert(ready < 0);
  assert.equal(model.scale.x, 1.2);
  assert.deepEqual(hits, []);
  enemies.update(close, floor, 0, amount => hits.push(amount));
  animateEnemy(model, guardian, 0, 0, false);
  assert.deepEqual(hits, [16]);
  assert.equal(guardian.attackCooldown, config.hurtRecovery);
  assert(model.userData.arms[0].rotation.x < ready);
  assert.notEqual(model.position.z, guardian.z);
});

test('the damage cue fades by simulation time and has a static reduced-motion cue', t => {
  const attributes = new Map();
  const style = new Map();
  const element = { dataset: {}, style: { setProperty: (name, value) => style.set(name, value) },
    toggleAttribute: (name, active) => attributes.set(name, active) };
  const crosshair = { dataset: {} };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    querySelector: selector => selector === '.crosshair' ? crosshair : element,
  } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'document', descriptor) : delete globalThis.document);
  const hud = new HUD();
  const effects = new VisualEffects();
  effects.damage();
  effects.attack(false);
  hud.drawFeedback(effects, 23, false);
  assert.equal(style.get('--feedback-opacity'), 1);
  assert.equal(attributes.get('data-hurt'), true);
  assert.equal(attributes.get('data-low-health'), true);
  assert.equal(crosshair.dataset.attack, 'swing');
  effects.attack(true);
  hud.drawFeedback(effects, 23, true);
  assert.equal(style.get('--feedback-opacity'), 0);
  assert.equal(attributes.get('data-hurt'), true);
  assert.equal(crosshair.dataset.attack, 'hit');
  effects.update(0.35);
  hud.drawFeedback(effects, 30, false);
  assert.equal(attributes.get('data-hurt'), false);
  assert.equal(attributes.get('data-low-health'), false);
  assert.equal(crosshair.dataset.attack, '');
});

test('bursts reuse a fixed set of slots, expire, and start empty on a replacement floor', () => {
  const effects = new VisualEffects();
  const allSlots = [...effects.slots];
  const count = fx => {
    let visible = 0;
    fx.drawParticles(() => visible++);
    return visible;
  };
  for (let i = 0; i < 400; i++) effects.burst('guardian', 0, 1, 0, false);
  assert.equal(count(effects), burstLimit);
  assert.equal(effects.slots.length, burstLimit);
  assert(effects.slots.every((slot, index) => slot === allSlots[index]));
  effects.update(0.65);
  assert.equal(count(effects), 0);
  effects.burst('chest', 0, 1, 0, true);
  assert.equal(count(effects), 0);
  assert.equal(count(new VisualEffects()), 0);
});

test('reduced motion removes idle bob, suppresses death motion and keeps contact readable', () => {
  const combat = new Combat();
  const idle = weaponPose(combat, true);
  assert(weaponPose(combat, true, { ...player, bob: 0.1 }, 20).position.equals(idle.position));
  combat.attack(player, floor, []);
  assert(weaponPose(combat, true).position.distanceTo(idle.position) > 0.05);
  const model = enemyModel();
  animateEnemy(model, { ...floor.enemySpawns[0], yaw: 0, id: 0, health: 0, defeatedAt: 0 }, 0, 0.1, true);
  assert.equal(model.visible, false);
});

test('hazard rendering uses the live spike height and emits bounded dust only at actual stone impact', () => {
  const hazards = new Hazards({ ...floor, hazards: [
    { id: 0, kind: 'spikes', x: 3.5, z: 2.5, phase: 0, period: 5 },
    { id: 1, kind: 'falling', x: 3.5, z: 2.5, phase: 0, period: 5 },
  ] }, []);
  const [spike, stone] = hazards.devices;
  const view = Object.create(EnvironmentView.prototype);
  Object.assign(view, {
    lava: { map: new THREE.Texture() }, ember: { color: new THREE.Color() },
    particleTransform: new THREE.Object3D(), particleColor: new THREE.Color(),
    warning: {}, danger: {},
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), ambientLimit + burstLimit);
  mesh.setColorAt(0, new THREE.Color());
  mesh.count = 0;
  const toModel = device => ({ device, base: {}, effect: new THREE.Object3D(), signal: new THREE.Object3D() });
  const [spikeModel, stoneModel] = hazards.devices.map(toModel);
  const room = { world: floor, environment: { deviceModels: [spikeModel, stoneModel], particles: mesh,
    sources: [], lavaLight: new THREE.PointLight(), portal: {} } };
  hazards.update(player, 0.65, quiet);
  view.draw(room, player, hazards.time, hazards.time, false, null, false);
  assert.equal(spikeModel.effect.visible, false);
  assert.equal(spike.dangerous, false);
  hazards.update(player, 0.09, quiet);
  view.draw(room, player, hazards.time, hazards.time, false, null, false);
  assert.equal(spikeModel.effect.scale.y, spike.effectScale);
  assert(spikeModel.effect.scale.y * (hazardTip.center + hazardTip.height / 2) >= 0.12);
  assert.equal(stone.dangerous, false);
  assert.equal(mesh.count, 5);
  hazards.update(player, 1.05 + 0.55 * fallingImpactProgress - hazards.time + 0.01, quiet);
  view.draw(room, player, hazards.time, hazards.time, false, null, false);
  assert.equal(stone.dangerous, true);
  assert.equal(stoneModel.effect.position.y, stone.effectY);
  assert.equal(mesh.count, 10);
  view.draw(room, player, hazards.time, hazards.time, false, null, true);
  assert.equal(mesh.count, 0);
  assert.equal(stoneModel.signal.material, view.danger);
  mesh.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
  view.lava.map.dispose();
});
