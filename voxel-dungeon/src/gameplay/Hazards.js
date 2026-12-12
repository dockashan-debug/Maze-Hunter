import { Tiles } from '../world/Materials.js';
import { warningCueDuration } from './Audio.js';

export const hazardTip = Object.freeze({ center: 0.258, height: 0.085 });
const tipTop = hazardTip.center + hazardTip.height / 2;
const dangerHeight = 0.12;
export const fallingImpactProgress = 0.48;
const ceilingY = 2.32;

const profiles = {
  spikes: { warning: 0.65, active: 0.72, recovery: 1.55, reach: 0.52, height: 0.23, damage: 22,
    cue: 'Spikes are arming.', hit: 'Spikes struck you.' },
  falling: { warning: 1.05, active: 0.55, recovery: 2.4, reach: 0.72, height: Infinity, damage: 32,
    cue: 'The ceiling is cracking.', hit: 'A falling stone struck you.' },
  vent: { warning: 0.75, active: 1.05, recovery: 2.1, reach: 0.58, height: 0.9, damage: 16,
    cue: 'A fire vent is heating up.', hit: 'You were caught in a fire vent.' },
};

export class Hazards {
  constructor(world, objects) {
    this.world = world;
    this.time = 0;
    this.warningReady = 0;
    this.traps = objects.filter(object => object.type === 'trap');
    const byId = new Map(this.traps.map(trap => [trap.hazardId, trap]));
    this.devices = (world.hazards ?? []).map(device => ({
      ...device, control: byId.get(device.id), stage: 'idle', progress: 0, dangerous: false,
      effectScale: 0, effectY: ceilingY,
    }));
    this.plates = this.devices.filter(device => device.kind === 'plate');
    this.timed = this.devices.filter(device => device.kind !== 'plate');
    this.byId = new Map(this.devices.map(device => [device.id, device]));
  }

  warn(cue, showNotice, message, duration, { notify, audio }) {
    if (!cue.notified && showNotice) {
      notify(message, duration, 'warning');
      cue.notified = true;
    }
    if (!cue.heard && this.time >= this.warningReady && audio.effect('warning') !== false) {
      cue.heard = true;
      this.warningReady = this.time + warningCueDuration;
    }
  }

  updateLava(player, feedback) {
    const onLava = player.height < 0.1 && this.world.tileAt(player.x, player.z) === Tiles.lava;
    if (onLava) feedback.damage(28, 'Lava burned you.');

    const nearby = (this.world.lava ?? []).some(point =>
      Math.hypot(player.x - point.x, player.z - point.z) < (this.lavaCue ? 2.2 : 1.65) &&
      this.world.canSee(player, point));
    if (!nearby) this.lavaCue = null;
    else if (!onLava) this.warn(this.lavaCue ??= {}, true, 'Lava nearby.', 1.2, feedback);
  }

  update(player, dt, feedback) {
    const { damage, notify, audio } = feedback;
    this.time += dt;
    this.updateLava(player, feedback);
    for (const plate of this.plates) {
      const occupied = player.height < 0.08 && Math.hypot(player.x - plate.x, player.z - plate.z) < 0.47;
      if (occupied && !plate.occupied && this.time >= (plate.ready ?? 0)) {
        const targets = plate.targets.map(id => this.byId.get(id)).filter(device => !device.control?.used);
        if (targets.length) {
          for (const device of targets) device.started = this.time;
          plate.ready = this.time + Math.max(...targets.map(({ kind, delay = 0 }) => {
            const { warning, active, recovery } = profiles[kind];
            return delay + warning + active + recovery;
          }));
          notify('Pressure plate triggered.', undefined, 'warning');
          audio.effect('plate');
        }
      }
      plate.occupied = occupied;
      plate.stage = this.time < (plate.ready ?? 0) ? 'active' : 'idle';
    }

    for (const device of this.timed) {
      const wasDangerous = device.dangerous;
      device.progress = 0;
      device.dangerous = false;
      device.effectScale = 0;
      device.effectY = ceilingY;
      if (device.control?.used) {
        device.stage = 'disabled';
        continue;
      }
      const { kind, triggered, started, period, phase, delay = 0 } = device;
      const profile = profiles[kind];
      const clock = triggered ? this.time - (started ?? Infinity) - delay : this.time + phase * period;
      const elapsed = triggered ? clock : clock % period;
      const distance = Math.hypot(player.x - device.x, player.z - device.z);
      if (elapsed < 0) {
        device.stage = 'idle';
      } else if (elapsed < profile.warning) {
        device.stage = 'warning';
        device.progress = elapsed / profile.warning;
        const cycle = triggered ? started : Math.floor(clock / period);
        if (device.cue?.cycle !== cycle) device.cue = { cycle };
        const close = distance < 2.2;
        if (distance < 4 && (!device.cue.heard || (close && !device.cue.notified)) &&
          this.world.canSee(player, device)) {
          this.warn(device.cue, close, profile.cue, profile.warning - elapsed, feedback);
        }
      } else if (elapsed < profile.warning + profile.active) {
        device.stage = 'active';
        device.progress = (elapsed - profile.warning) / profile.active;
        let dangerTop = profile.height;
        if (kind === 'falling') {
          const fall = Math.min(1, device.progress / fallingImpactProgress);
          device.effectY = ceilingY - 2 * fall ** 2;
          device.dangerous = fall === 1;
          if (device.dangerous && !wasDangerous && distance < 5) audio.effect('fall');
        } else {
          const extension = Math.min(1, device.progress * 8, (1 - device.progress) * 9);
          device.effectScale = extension * (kind === 'vent' ? 2.8 + Math.sin(this.time * 20) * 0.35 : 1);
          const exposedTip = device.effectScale * tipTop;
          device.dangerous = exposedTip >= dangerHeight;
          dangerTop = Math.min(dangerTop, exposedTip);
        }
        if (device.dangerous && distance < profile.reach && player.height < dangerTop) {
          damage(profile.damage, profile.hit);
        }
      } else {
        device.stage = elapsed < profile.warning + profile.active + profile.recovery ? 'cooldown' : 'idle';
      }
    }

    // Existing checkpoints still use the original floor-triggered spikes.
    if (player.height < 0.14 && this.traps.some(trap => trap.hazardId === undefined && !trap.used &&
      Math.hypot(trap.x - player.x, trap.z - player.z) < 0.42)) {
      damage(22, 'You stepped on spikes.');
    }
  }
}
