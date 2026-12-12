import { config } from '../config.js';
import { neighbors } from '../world/DungeonValidation.js';
import { Tiles } from '../world/Materials.js';
import { steerEnemy } from './EnemyNavigation.js';

const sightGrace = 0.4;

export class Enemies {
  constructor(world, level) {
    const spawns = world.enemySpawns ?? world.placements.slice(12, 13 + level);
    this.active = spawns.map((point, index) => {
      const [dx, dz] = neighbors.find(([x, z]) => world.tileAt(point.x + x, point.z + z) === Tiles.floor) ?? [0, 0];
      return { ...point, home: point, patrol: { x: point.x + dx, z: point.z + dz },
        id: index, health: point.guardian ? 65 : 25 + level * 5, hitTime: 0, outbound: true, idle: index * 0.5,
        alert: false, yaw: 0, moving: false, returning: false, seenFor: 0, lastSeen: { ...point }, attackCooldown: 0,
        navigation: { goal: null, waypoints: [], stalled: 0, retry: 0 } };
    });
  }

  update(player, world, dt, damage, canDamagePlayer = true) {
    for (const enemy of this.active) {
      if (!enemy.health) continue;
      enemy.moving = false;
      enemy.threatening = false;
      enemy.hitTime = Math.max(0, enemy.hitTime - dt);
      enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);
      enemy.navigation.retry = Math.max(0, enemy.navigation.retry - dt);
      const distance = Math.hypot(player.x - enemy.x, player.z - enemy.z);
      enemy.alert = distance < (enemy.guardian ? 6 : 4.1) && world.canSee(enemy, player);
      if (enemy.alert) {
        enemy.seenFor = sightGrace;
        enemy.lastSeen.x = player.x;
        enemy.lastSeen.z = player.z;
        enemy.returning = true;
      } else {
        enemy.seenFor = Math.max(0, enemy.seenFor - dt);
      }
      if (enemy.hitTime > 0.08) continue;

      if (enemy.alert && distance < 0.7) {
        enemy.threatening = true;
        enemy.yaw = Math.atan2(player.x - enemy.x, player.z - enemy.z);
        if (canDamagePlayer && !enemy.attackCooldown) {
          enemy.attackCooldown = config.hurtRecovery;
          canDamagePlayer = false;
          damage(enemy.guardian ? 16 : 13, enemy.guardian ? 'The vault guardian struck you.' : 'A stone sentinel struck you.');
        }
        continue;
      }

      const pursuing = enemy.seenFor > 0;
      if (!pursuing && !enemy.returning && enemy.idle > 0) {
        enemy.idle -= dt;
        continue;
      }
      const target = pursuing ? enemy.lastSeen : enemy.returning || !enemy.outbound ? enemy.home : enemy.patrol;
      if (Math.hypot(target.x - enemy.x, target.z - enemy.z) < 0.06) {
        if (!enemy.alert && pursuing) enemy.seenFor = 0;
        else if (!pursuing) {
          enemy.outbound = enemy.returning || !enemy.outbound;
          enemy.returning = false;
          enemy.idle = 0.85;
        }
        continue;
      }
      steerEnemy(enemy, world, target, pursuing ? 1.75 : 0.68, dt);
    }
  }
}
