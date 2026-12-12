import { config } from '../config.js';
import { items } from '../gameplay/Items.js';

export const defeatDuration = 0.46;

export function animateWeapon(mount, player, combat, aspect, time, reducedMotion) {
  const { weapon, swingTime, equipTime } = combat;
  const { cooldown, swing } = items[weapon];
  const t = 1 - swingTime / cooldown;
  const tuck = reducedMotion ? 0 : (equipTime / 0.16) ** 2;
  const breath = reducedMotion ? 0 : Math.sin(time * 2.8) * 0.008;
  const bob = reducedMotion ? 0 : (player.bob || 0) * 1.35;
  const x = Math.min(0.46, aspect * 0.28);
  mount.position.set(x + bob * 0.65, -0.34 + breath + bob - tuck * 0.25, -0.78);
  mount.rotation.set(-0.25 + tuck * 0.15, 0.05, -0.22 - tuck * 0.23);

  if (!swingTime) return;
  // The gameplay strike resolves on input. The first pose shows contact, followed by
  // follow-through and a small pull-back to the ready position before the next swing.
  const followThrough = Math.min(1, (1 - t) / 0.78) ** 1.6;
  const arc = (0.77 + Math.min(1, t / 0.1) * 0.23) * followThrough * (reducedMotion ? 0.26 : 1);
  const windUp = reducedMotion ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.62) / 0.38))) * 0.11;
  mount.position.z += windUp;
  mount.rotation.x += windUp;
  if (swing === 'punch' || swing === 'stab') {
    mount.position.x -= arc * (swing === 'punch' ? 0.24 : 0.13);
    mount.position.z -= arc * (swing === 'punch' ? 0.49 : 0.56);
    mount.rotation.x -= arc * (swing === 'punch' ? 0.63 : 1.03);
  } else {
    const heavy = swing === 'cleave';
    mount.rotation.z += arc * (heavy ? 1.95 : 1.45);
    mount.rotation.x -= arc * (heavy ? 0.81 : 0.5);
    mount.position.x -= arc * (heavy ? 0.44 : 0.33);
  }
}

export function animateEnemy(model, enemy, ground, time, reducedMotion) {
  const deathAge = time - (enemy.defeatedAt ?? -Infinity);
  const dying = !enemy.health && !reducedMotion && deathAge < defeatDuration;
  model.visible = enemy.health > 0 || dying;
  if (!model.visible) return;

  const scale = enemy.guardian ? 1.2 : 1;
  const { arms, legs, head } = model.userData;
  const elapsed = 1 - (enemy.attackCooldown ?? 0) / config.hurtRecovery;
  const strike = elapsed < 0.23 ? (1 - elapsed / 0.23) ** 2 : 0;
  const ready = enemy.threatening && elapsed >= 0.23 ? 0.42 + Math.max(0, elapsed - 0.72) * 1.3 : 0;
  const recoil = Math.max(0, enemy.hitTime - 0.08) / 0.18;
  const stride = enemy.moving ? Math.sin(time * (enemy.alert ? 13 : 8) + enemy.id) : 0;
  const fall = dying ? Math.max(0, deathAge / defeatDuration) ** 1.5 : 0;
  const motion = reducedMotion ? 0 : 1;
  const lunge = strike * 0.1 * motion;
  const idle = !enemy.moving && !enemy.threatening ? Math.sin(time * 2.6 + enemy.id) * 0.035 : 0;
  model.position.set(enemy.x + Math.sin(enemy.yaw) * lunge,
    ground + (Math.abs(stride) * 0.034 - fall * 0.12) * motion,
    enemy.z + Math.cos(enemy.yaw) * lunge);
  model.rotation.set((recoil * -0.15 + strike * 0.18 - fall * 1.25) * motion, enemy.yaw, fall * 0.32);
  model.scale.set(scale * (1 + fall * 0.12), scale * (1 - fall * 0.54), scale);
  head.rotation.y = idle * motion;
  const reach = strike * (enemy.guardian ? 1.52 : 1.17);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    arms[i].rotation.x = (stride * side * 0.3 + idle - ready - reach + recoil * 0.3) * motion;
    legs[i].rotation.x = -stride * side * 0.33 * motion;
  }
}
