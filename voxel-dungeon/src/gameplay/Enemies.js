import { moveWithCollision } from '../player/Collision.js';
import { neighbors } from '../world/DungeonValidation.js';
import { Tiles } from '../world/Materials.js';

export class Enemies {
  constructor(world, level) {
    const spawns = world.enemySpawns ?? world.placements.slice(12, 13 + level);
    this.active = spawns.map((point, index) => {
      const [dx, dz] = neighbors.find(([x, z]) => world.tileAt(point.x + x, point.z + z) === Tiles.floor) ?? [0, 0];
      return { ...point, home: point, patrol: { x: point.x + dx, z: point.z + dz },
        id: index, health: point.guardian ? 65 : 25 + level * 5, hitTime: 0, outbound: true, idle: index * 0.5, alert: false, yaw: 0 };
    });
  }

  update(player, world, dt, damage) {
    for (const enemy of this.active) {
      if (!enemy.health) continue;
      enemy.hitTime = Math.max(0, enemy.hitTime - dt);
      if (enemy.hitTime > 0.08) continue;
      const distance = Math.hypot(player.x - enemy.x, player.z - enemy.z);
      enemy.alert = distance < (enemy.guardian ? 6 : 4.1) && world.canSee(enemy, player);
      if (enemy.alert && distance < 0.7) {
        damage(enemy.guardian ? 16 : 13, enemy.guardian ? 'The vault guardian struck you.' : 'A stone sentinel struck you.');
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
