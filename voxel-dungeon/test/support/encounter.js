import { config } from '../../src/config.js';
import { items } from '../../src/gameplay/Items.js';

export const encounterSeed = 7;
export const arenaEntry = { x: 22.7, z: 21.5, yaw: Math.PI / 2, pitch: 0 };

export function playGuardian(game, { retreat = false } = {}) {
  const { world, player, combat } = game;
  const guardian = game.enemies.active.find(enemy => enemy.guardian);
  const reach = items[combat.weapon].range;
  const health = player.health;
  const start = performance.now() / 1000;
  let strikes = 0, elapsed = 0;
  for (let frame = 0; frame < 1200 && guardian.health && player.health; frame++) {
    elapsed = frame * config.fixedStep;
    const x = guardian.x - player.x, z = guardian.z - player.z;
    const distance = Math.hypot(x, z);
    const eye = config.eyeHeight + player.height + player.ground + (player.bob || 0);
    player.yaw = player.targetYaw = Math.atan2(-x, -z);
    player.pitch = player.targetPitch = Math.atan2(1.29 + world.elevationAt(guardian.x, guardian.z) - eye, distance);
    if (!combat.cooldown && !combat.equipTime && distance < reach + 0.5) {
      const previousHealth = guardian.health;
      game.attack();
      if (guardian.health < previousHealth) strikes++;
    }
    if (!guardian.health) break;
    if (retreat && distance < 1.35) game.input.keys.add('KeyS');
    else game.input.keys.delete('KeyS');
    game.update(config.fixedStep, start + elapsed);
  }
  game.input.keys.delete('KeyS');
  return { strikes, elapsed, damageTaken: health - player.health, guardianHealth: guardian.health };
}
