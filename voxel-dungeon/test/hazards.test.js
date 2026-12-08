import assert from 'node:assert/strict';
import test from 'node:test';
import { DungeonAudio, warningCueDuration } from '../src/gameplay/Audio.js';
import { Hazards } from '../src/gameplay/Hazards.js';
import { Tiles } from '../src/world/Materials.js';

const center = { x: 2.5, z: 2.5, height: 0 };

function fixture(kind, options = {}) {
  const { devices, ...worldOptions } = options;
  const world = {
    hazards: devices ?? (kind ? [{ id: 0, kind, ...center, phase: 0, period: 4.5 }] : []),
    tileAt: () => Tiles.floor,
    canSee: () => true,
    ...worldOptions,
  };
  const hazards = new Hazards(world, []);
  const sounds = [], damage = [], notices = [];
  const feedback = {
    damage: amount => damage.push(amount),
    notify: (text, duration) => notices.push({ text, duration }),
    audio: { effect: name => sounds.push(name) },
  };
  const at = (time, player = center) => hazards.update(player, time - hazards.time, feedback);
  return { hazards, feedback, device: hazards.devices[0], at, sounds, damage, notices };
}

test('spike warning stays retracted and gives one visual and audio cue', () => {
  const { at, device, sounds, damage, notices } = fixture('spikes');
  at(0.1);
  assert.equal(device.stage, 'warning');
  assert(device.progress > 0 && device.progress < 1);
  assert.equal(device.effectScale, 0);
  assert.equal(device.dangerous, false);
  at(0.6);
  assert.deepEqual(damage, []);
  assert.deepEqual(sounds, ['warning']);
  assert.deepEqual(notices, [{ text: 'Spikes are arming.', duration: 0.55 }]);
});

test('spike extension starts at zero height and damages only after the tips rise', () => {
  const { at, device, damage } = fixture('spikes');
  at(0.65);
  assert.equal(device.stage, 'active');
  assert.equal(device.progress, 0);
  assert.equal(device.effectScale, 0);
  assert.equal(device.dangerous, false);
  at(0.67);
  assert(device.effectScale > 0 && device.effectScale < 1);
  assert.equal(device.dangerous, false);
  assert.deepEqual(damage, []);
  at(0.69);
  assert.equal(device.dangerous, true);
  assert.deepEqual(damage, [22]);
});

test('spikes respect exposed height while rising and the original jump clearance at full height', () => {
  const { at, device, damage } = fixture('spikes');
  at(0.70, { ...center, height: 0.2 });
  assert.equal(device.dangerous, true);
  assert.deepEqual(damage, []);
  at(0.80, { ...center, height: 0.23 });
  assert.equal(device.effectScale, 1);
  assert.deepEqual(damage, []);
  at(0.85, { ...center, height: 0.2 });
  assert.deepEqual(damage, [22]);
});

test('spikes become safe while retracting and stay safe in cooldown and when disarmed', () => {
  const { at, device, damage, hazards } = fixture('spikes');
  at(1.33);
  assert.equal(device.dangerous, true);
  assert.deepEqual(damage, [22]);
  at(1.36);
  assert(device.effectScale > 0 && device.effectScale < 1);
  assert.equal(device.dangerous, false);
  at(1.38);
  assert.equal(device.stage, 'cooldown');
  assert.equal(device.effectScale, 0);
  at(3);
  assert.equal(device.stage, 'idle');
  hazards.timed[0].control = { used: true };
  at(5.3);
  assert.equal(device.stage, 'disabled');
  assert.equal(device.effectScale, 0);
  assert.deepEqual(damage, [22]);
});

test('falling stone warns overhead and lands with its impact cue and 32 damage', () => {
  const { at, device, sounds, damage } = fixture('falling');
  at(0.75);
  assert.equal(device.stage, 'warning');
  const ceiling = device.effectY;
  at(1.2);
  assert.equal(device.stage, 'active');
  assert(device.effectY < ceiling && device.effectY > 0.32);
  assert.deepEqual(sounds, ['warning']);
  assert.deepEqual(damage, []);
  at(1.32);
  assert(device.effectY < 0.33);
  assert.equal(device.dangerous, true);
  assert.deepEqual(sounds, ['warning', 'fall']);
  assert.deepEqual(damage, [32]);
  at(1.5, { ...center, x: center.x + 1 });
  at(1.61);
  assert.equal(device.stage, 'cooldown');
  assert.equal(device.dangerous, false);
  assert.deepEqual(sounds, ['warning', 'fall']);
  assert.deepEqual(damage, [32]);
});

test('a vent warns, damages for 16 with visible flames, and clears when they retract', () => {
  const { at, device, sounds, damage } = fixture('vent');
  at(0.6);
  assert.equal(device.stage, 'warning');
  assert.deepEqual(sounds, ['warning']);
  at(0.75);
  assert.equal(device.effectScale, 0);
  assert.equal(device.dangerous, false);
  at(0.78, { ...center, height: 0.5 });
  assert(device.effectScale > 0);
  assert.deepEqual(damage, []);
  at(1.2, { ...center, height: 0.9 });
  assert(device.effectScale > 2);
  assert.equal(device.dangerous, true);
  assert.deepEqual(damage, []);
  at(1.3);
  assert.deepEqual(damage, [16]);
  at(1.795);
  assert.equal(device.dangerous, false);
  at(1.81);
  assert.equal(device.effectScale, 0);
  assert.deepEqual(damage, [16]);
});

test('lava warns on approach, burns on contact for 28, and allows jumping above it', () => {
  const { at, sounds, notices, damage } = fixture(undefined, {
    lava: [center, { x: 3.5, z: center.z }],
    tileAt: (x, z) => (z >= 2 && z < 3 && x >= 2 && x < 4 ? Tiles.lava : Tiles.floor),
  });
  at(0, { ...center, z: 0 });
  at(0.1, { ...center, z: 1.5 });
  assert.deepEqual(sounds, ['warning']);
  assert.deepEqual(notices.map(notice => notice.text), ['Lava nearby.']);
  assert.deepEqual(damage, []);
  at(0.5, { ...center, height: 0.1 });
  assert.deepEqual(damage, []);
  at(0.6);
  assert.deepEqual(damage, [28]);
  at(0.8, { ...center, x: 4.5 });
  assert.deepEqual(sounds, ['warning']);
  at(0.9, { ...center, z: 0 });
  at(1, { ...center, z: 1.5 });
  assert.deepEqual(sounds, ['warning', 'warning']);
});

test('entering midway through an existing warning plays once, even with a late line of sight', () => {
  let visible = false;
  const { at, sounds, notices } = fixture('spikes', { canSee: () => visible });
  at(0.1, { ...center, x: 8 });
  at(0.2);
  assert.deepEqual(sounds, []);
  visible = true;
  at(0.3, { ...center, x: 5.5 });
  assert.deepEqual(sounds, ['warning']);
  assert.deepEqual(notices, []);
  at(0.4);
  at(0.41);
  at(0.43, { ...center, x: 8 });
  at(0.5);
  assert.deepEqual(sounds, ['warning']);
  assert.deepEqual(notices.map(notice => notice.text), ['Spikes are arming.']);
  at(4.6);
  assert.deepEqual(sounds, ['warning', 'warning']);
});

test('simultaneous nearby warnings share the sound interval without hiding their notices', () => {
  const { at, sounds, notices } = fixture(undefined, { devices: [
    { ...center, id: 0, kind: 'spikes', phase: 0, period: 3.4 },
    { ...center, x: 3.5, id: 1, kind: 'vent', phase: 0, period: 4.5 },
  ] });
  at(0.1);
  at(0.2);
  assert.deepEqual(sounds, ['warning']);
  assert.equal(notices.length, 2);
  at(0.1 + warningCueDuration + 0.001);
  at(0.6);
  assert.deepEqual(sounds, ['warning', 'warning']);
});

test('a silent audio context leaves warning visuals and notices available', () => {
  const { at, feedback, device, notices, damage } = fixture('spikes');
  const audio = new DungeonAudio(assert.fail);
  feedback.audio = audio;
  at(0.5);
  assert.equal(device.stage, 'warning');
  assert.equal(notices.length, 1);
  assert.equal(audio.hazardSources.size, 0);
  at(0.8);
  assert.deepEqual(damage, [22]);
});

test('pausing cancels scheduled hazard notes and leaves unrelated sounds alone', () => {
  const noop = () => {};
  const audio = new DungeonAudio(assert.fail);
  const sources = [];
  const parameter = { setValueAtTime: noop, exponentialRampToValueAtTime: noop };
  audio.context = {
    state: 'running', currentTime: 2,
    createGain: () => ({ gain: parameter, connect: noop }),
    createOscillator() {
      const source = {
        frequency: parameter, connect: noop, start: noop,
        stops: [], stop(time) { this.stops.push(time); },
      };
      sources.push(source);
      return source;
    },
  };
  audio.effect('warning');
  audio.effect('select');
  assert.equal(audio.hazardSources.size, 2);
  audio.stopHazardCues();
  assert.equal(audio.hazardSources.size, 0);
  assert.deepEqual(sources.map(source => source.stops.length), [2, 2, 1]);
  assert.deepEqual(sources.slice(0, 2).map(source => source.stops.at(-1)), [undefined, undefined]);
});

test('legacy floor-triggered spikes still do 22 damage and respect disarming', () => {
  const legacy = { ...center, type: 'trap' };
  const hazards = new Hazards({ tileAt: () => Tiles.floor }, [legacy]);
  const hits = [];
  const feedback = { damage: amount => hits.push(amount), notify: assert.fail, audio: { effect: assert.fail } };
  hazards.update({ ...center, height: 0.14 }, 0.01, feedback);
  hazards.update(center, 0.01, feedback);
  legacy.used = true;
  hazards.update(center, 0.01, feedback);
  assert.deepEqual(hits, [22]);
});
