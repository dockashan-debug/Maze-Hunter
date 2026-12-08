import { Tiles } from '../world/Materials.js';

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
    this.traps = objects.filter(object => object.type === 'trap');
    const byId = new Map(this.traps.map(trap => [trap.hazardId, trap]));
    this.devices = (world.hazards ?? []).map(device => ({
      ...device, control: byId.get(device.id), stage: 'idle', progress: 0,
    }));
    this.plates = this.devices.filter(device => device.kind === 'plate');
    this.timed = this.devices.filter(device => device.kind !== 'plate');
    this.byId = new Map(this.devices.map(device => [device.id, device]));
  }

  update(player, dt, { damage, notify, audio }) {
    this.time += dt;
    if (player.height < 0.1 && this.world.tileAt(player.x, player.z) === Tiles.lava) {
      damage(28, 'Lava burned you.');
    }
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
          notify('Pressure plate triggered.');
          audio.effect('plate');
        }
      }
      plate.occupied = occupied;
      plate.stage = this.time < (plate.ready ?? 0) ? 'active' : 'idle';
    }

    for (const device of this.timed) {
      if (device.control?.used) {
        device.stage = 'disabled';
        continue;
      }
      const profile = profiles[device.kind];
      const elapsed = device.triggered
        ? this.time - (device.started ?? -Infinity) - (device.delay ?? 0)
        : (this.time + device.phase * device.period) % device.period;
      const distance = Math.hypot(player.x - device.x, player.z - device.z);
      const previous = device.stage;
      if (elapsed < 0) {
        device.stage = 'idle';
      } else if (elapsed < profile.warning) {
        device.stage = 'warning';
        device.progress = elapsed / profile.warning;
        if (previous !== 'warning' && distance < 4 && this.world.canSee(player, device)) {
          audio.effect('warning');
          if (distance < 2.2) notify(profile.cue);
        }
      } else if (elapsed < profile.warning + profile.active) {
        device.stage = 'active';
        device.progress = (elapsed - profile.warning) / profile.active;
        const fallen = device.kind !== 'falling' || device.progress >= 0.48;
        if (distance < profile.reach && player.height < profile.height && fallen) {
          damage(profile.damage, profile.hit);
        }
        if (previous !== 'active' && distance < 5 && device.kind === 'falling') audio.effect('fall');
      } else {
        device.stage = elapsed < profile.warning + profile.active + profile.recovery ? 'cooldown' : 'idle';
        device.progress = 0;
      }
    }

    // Existing checkpoints still use the original floor-triggered spikes.
    if (player.height < 0.14 && this.traps.some(trap => trap.hazardId === undefined && !trap.used &&
      Math.hypot(trap.x - player.x, trap.z - player.z) < 0.42)) {
      damage(22, 'You stepped on spikes.');
    }
  }
}
