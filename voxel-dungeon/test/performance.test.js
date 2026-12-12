import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FrameLoop } from '../src/core/FrameLoop.js';
import { Game } from '../src/core/Game.js';
import { Input } from '../src/core/Input.js';
import { Renderer } from '../src/core/Renderer.js';
import { DungeonAudio } from '../src/gameplay/Audio.js';
import { nearbyTorches } from '../src/world/TorchLighting.js';

const noop = () => {};

function replaceGlobal(t, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
}

test('lighting reuses stationary results and preserves nearest-first order on ties', () => {
  const first = { x: -1, z: 0 }, second = { x: 1, z: 0 }, far = { x: 0, z: 3 };
  const world = { torches: [first, second, far] };
  const sample = nearbyTorches(world, 0, 0);
  assert.deepEqual(sample.lights, [first, second]);
  assert.equal(sample.distance, 1);
  assert.equal(nearbyTorches(world, 0, 0), sample);
  assert.deepEqual(nearbyTorches(world, 0.25, 0).lights, [second, first]);
  assert.deepEqual(nearbyTorches(world, 0, 2.75).lights, [far, first]);
});

test('switching floors or replacing the torch layout refreshes stationary lighting', () => {
  const world = { torches: [{ x: 0, z: 2 }] };
  const previous = nearbyTorches(world, 0, 0);
  const newWorld = { torches: [{ x: 0, z: 7 }] };
  const next = nearbyTorches(newWorld, 0, 0);
  assert.equal(next.distance, 7);
  assert.notEqual(next, previous);
  newWorld.torches = [{ x: 1, z: 0 }];
  assert.equal(nearbyTorches(newWorld, 0, 0).distance, 1);
  newWorld.torches.length = 0;
  assert.equal(nearbyTorches(newWorld, 0, 0).distance, Infinity);
});

test('ambience avoids redundant gain targets and mutes immediately on repeated pauses', () => {
  const audio = new DungeonAudio(assert.fail);
  const targets = [];
  audio.ambience = { gain: { setTargetAtTime: gain => targets.push(gain) } };
  audio.context = { state: 'running' };
  audio.torch(Infinity, 0);
  audio.torch(7, 0);
  assert.deepEqual(targets, []);
  audio.torch(2, 1);
  audio.torch(2, 1);
  audio.torch(2, 1 + 1 / 60);
  audio.torch(2, 1 + 1 / 30);
  assert.equal(targets.length, 2);
  assert(targets.every(gain => gain > 0));
  audio.context.state = 'suspended';
  audio.torch(Infinity, 0);
  audio.torch(Infinity, 0);
  audio.torch(3, 1.04);
  assert.deepEqual(targets.slice(2), [0]);
  audio.context.state = 'running';
  audio.torch(3, 1.04);
  assert.equal(targets.length, 4);
});

test('disposing audio stops the loop and closes its context once while pending resume settles', async () => {
  const audio = new DungeonAudio(assert.fail);
  const events = [];
  let complete;
  audio.resumeFailed = true;
  audio.context = {
    state: 'suspended',
    resume: () => new Promise(resolve => { complete = resolve; }),
    async close() { events.push('close'); this.state = 'closed'; },
  };
  audio.ambientSource = { stop: () => events.push('stop'), disconnect: () => events.push('disconnect loop') };
  audio.master = { disconnect: () => events.push('disconnect master') };
  const resume = audio.unlock();
  await audio.dispose();
  complete();
  await resume;
  await audio.dispose();
  audio.unlock();
  assert.equal(audio.ready, false);
  assert.deepEqual(events, ['stop', 'disconnect loop', 'disconnect master', 'close']);
});

test('one frame request is pending at a time and teardown allows a clean restart', t => {
  const pending = new Map();
  let id = 0, ticks = 0;
  replaceGlobal(t, 'requestAnimationFrame', callback => { pending.set(++id, callback); return id; });
  replaceGlobal(t, 'cancelAnimationFrame', key => pending.delete(key));
  const deliverFrame = () => {
    const [key, callback] = pending.entries().next().value;
    pending.delete(key);
    callback(1000);
  };

  const first = new FrameLoop(() => { ticks++; return true; });
  first.request();
  first.request();
  assert.equal(pending.size, 1);
  deliverFrame();
  assert.equal(ticks, 1);
  assert.equal(pending.size, 1);
  first.dispose();
  first.request();
  assert.equal(pending.size, 0);

  const second = new FrameLoop(() => { ticks++; return false; });
  second.request();
  deliverFrame();
  assert.equal(ticks, 2);
  assert.equal(pending.size, 0);
});

test('static backgrounds draw once, react to invalidation and leave simulation paused', () => {
  let draws = 0, updates = 0;
  const game = Object.assign(Object.create(Game.prototype), {
    graphicsStatus: 'ready', renderer: { available: true, draw: () => draws++ },
    player: {}, menuCamera: {}, hazards: { time: 0 }, menu: { panel: { hidden: true } },
    update: () => updates++,
  });
  for (const state of ['paused', 'inventory', 'defeated', 'victory']) {
    game.state = state;
    game.invalidateFrame();
    const previous = draws;
    game.tick(1000);
    game.tick(1100);
    assert.equal(draws, previous + 1);
  }
  game.state = 'menu';
  game.tick(1200);
  game.tick(1300);
  assert.equal(draws, 6);
  game.menu.panel.hidden = false;
  game.invalidateFrame();
  game.tick(1400);
  game.tick(1500);
  assert.equal(draws, 7);
  assert.equal(updates, 0);
});

test('aborting the session removes input listeners before the next initialization', t => {
  const document = new EventTarget();
  const window = new EventTarget();
  replaceGlobal(t, 'document', document);
  replaceGlobal(t, 'window', window);
  const escape = () => document.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Escape' }));
  let previous = 0, next = 0;
  const controller = new AbortController();
  new Input({}, { onEscape: () => previous++ }, controller.signal);
  escape();
  controller.abort();
  const replacement = new AbortController();
  new Input({}, { onEscape: () => next++ }, replacement.signal);
  escape();
  replacement.abort();
  assert.equal(previous, 1);
  assert.equal(next, 1);
});

test('changing floors disposes old instance buffers and keeps shared geometry live until teardown', () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const first = new THREE.InstancedMesh(geometry, material, 1);
  const next = new THREE.InstancedMesh(geometry, material, 1);
  const scene = new THREE.Scene().add(first);
  const successor = new THREE.Scene().add(next);
  const events = [];
  for (const [name, resource] of Object.entries({ first, next, geometry, material })) {
    resource.addEventListener('dispose', () => events.push(name));
  }
  const controller = new AbortController();
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    view: { scene }, geometry, flameCore: material, events: controller,
    resizeObserver: { disconnect: () => events.push('observer') },
    renderer: { dispose: () => events.push('renderer') },
  });
  renderer.commit({ scene: successor });
  assert.deepEqual(events, ['first']);
  assert.equal(renderer.view.scene, successor);
  renderer.dispose();
  renderer.dispose();
  assert(controller.signal.aborted);
  assert.deepEqual(events, ['first', 'observer', 'next', 'geometry', 'material', 'renderer']);
  assert.equal(renderer.available, false);
});
