import { config } from '../config.js';
import { items } from './Items.js';

export class Combat {
  weapon = 'fists';
  cooldown = 0;
  swingTime = 0;
  equipTime = 0;

  equip(weapon) {
    if (weapon === this.weapon) return;
    this.weapon = weapon;
    this.equipTime = 0.16;
    this.swingTime = 0;
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.swingTime = Math.max(0, this.swingTime - dt);
    this.equipTime = Math.max(0, this.equipTime - dt);
  }

  attack(player, world, enemies, bonus = 0) {
    if (this.cooldown || this.equipTime) return null;
    const weapon = items[this.weapon];
    this.cooldown = this.swingTime = weapon.cooldown;
    const cosPitch = Math.cos(player.pitch);
    const dx = -Math.sin(player.yaw) * cosPitch;
    const dz = -Math.cos(player.yaw) * cosPitch;
    const dy = Math.sin(player.pitch);
    const eye = config.eyeHeight + player.height + (player.ground ?? 0) + (player.bob || 0);
    let hit;
    let closest = weapon.range;

    for (const enemy of enemies) {
      if (!enemy.health || !world.canSee(player, enemy)) continue;
      const x = enemy.x - player.x;
      const z = enemy.z - player.z;
      const y = (enemy.guardian ? 1.29 : 1.08) + (world.elevationAt?.(enemy.x, enemy.z) ?? 0) - eye;
      const along = x * dx + y * dy + z * dz;
      if (along < 0) continue;
      const radius = enemy.guardian ? 0.68 : 0.56;
      const offset = x * x + y * y + z * z - along * along;
      if (offset > radius * radius) continue;
      const reach = Math.max(0, along - Math.sqrt(radius * radius - offset));
      if (reach >= closest) continue;
      hit = enemy;
      closest = reach;
    }

    const damage = weapon.damage + bonus;
    if (hit) {
      hit.health = Math.max(0, hit.health - damage);
      hit.hitTime = 0.26;
    }
    return { hit, damage, sound: weapon.swing };
  }
}
