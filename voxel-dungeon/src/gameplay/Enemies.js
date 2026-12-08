import { moveWithCollision } from '../player/Collision.js';
import { neighbors } from '../world/DungeonGenerator.js';

export class Enemies {
  constructor(world, level) {
    this.active = world.placements.slice(12, 13 + level).map((point, index) => {
      const [dx, dz] = neighbors.find(([x, z]) => !world.isSolid(point.x + x, point.z + z));
      return { ...point, home: point, patrol: { x: point.x + dx, z: point.z + dz },
        id: index, health: 25 + level * 5, hitTime: 0, outbound: true, idle: index * 0.5, alert: false, yaw: 0 };
    });
  }

  update(player, world, dt, damage) {
    for (const enemy of this.active) {
      if (!enemy.health) continue;
      enemy.hitTime = Math.max(0, enemy.hitTime - dt);
      if (enemy.hitTime > 0.08) continue;
      const distance = Math.hypot(player.x - enemy.x, player.z - enemy.z);
      enemy.alert = distance < 4.1 && world.canSee(enemy, player);
      if (enemy.alert && distance < 0.7) {
        damage(13, 'A stone sentinel struck you.');
        continue;
      }

      if (!enemy.alert && enemy.idle > 0) {
        enemy.idle -= dt;
        continue;
      }
      const target = enemy.alert ? player : enemy.outbound ? enemy.patrol : enemy.home;
      const dx = target.x - enemy.x;
      const dz = target.z - enemy.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.06) {
        enemy.outbound = !enemy.outbound;
        enemy.idle = 0.85;
        continue;
      }
      const step = Math.min(length, dt * (enemy.alert ? 1.75 : 0.68)) / length;
      enemy.yaw = Math.atan2(dx, dz);
      moveWithCollision(enemy, world, dx * step, dz * step, 0.21);
    }
  }
}
