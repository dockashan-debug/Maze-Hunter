export const burstLimit = 32;
export const ambientLimit = 32;

const bursts = {
  strike: { count: 7, life: 0.32, spread: 1.15, size: 0.042, color: '#f6b86c' },
  guardian: { count: 12, life: 0.54, spread: 1.35, size: 0.054, color: '#ffbc69' },
  chest: { count: 9, life: 0.55, spread: 0.62, size: 0.044, color: '#edbd73' },
  gate: { count: 8, life: 0.47, spread: 0.72, size: 0.035, color: '#bc987a' },
  pickup: { count: 5, life: 0.3, spread: 0.52, size: 0.033, color: '#eed28d' },
  portal: { count: 14, life: 0.68, spread: 0.95, size: 0.046, color: '#8ee0d1' },
};

export const attackCueDuration = 0.16;
export const damageCueDuration = 0.34;
export const rewardCueDuration = 0.6;

// This clock advances only with gameplay. Every floor owns a fixed set of burst slots.
export class VisualEffects {
  time = 0;
  attackAt = -Infinity;
  damageAt = -Infinity;
  rewardAt = -Infinity;
  slots = Array.from({ length: burstLimit }, () => ({ until: 0 }));
  cursor = 0;

  update(dt) {
    this.time += dt;
  }

  attack(hit) {
    this.attackAt = this.time;
    this.attackHit = hit;
  }

  damage() {
    this.damageAt = this.time;
  }

  reward(kind) {
    this.rewardAt = this.time;
    this.rewardKind = kind;
  }

  burst(kind, x, y, z, reducedMotion) {
    if (reducedMotion) return;
    const { count, life, spread, size, color } = bursts[kind];
    for (let i = 0; i < count; i++) {
      const index = this.cursor++ % burstLimit;
      const slot = this.slots[index];
      const angle = (i + index * 0.31) * 2.39996;
      const speed = spread * (0.4 + (i % 5) * 0.16);
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = Math.cos(angle) * speed;
      slot.vz = Math.sin(angle) * speed;
      slot.vy = speed * (0.4 + (i % 3) * 0.45);
      slot.start = this.time;
      slot.until = this.time + life * (0.71 + (i % 4) * 0.095);
      slot.size = size;
      slot.color = color;
    }
  }

  drawParticles(emit) {
    for (const slot of this.slots) {
      if (slot.until <= this.time) continue;
      const age = this.time - slot.start;
      const fade = (slot.until - this.time) / (slot.until - slot.start);
      emit(slot.x + slot.vx * age, slot.y + slot.vy * age - 0.75 * age ** 2,
        slot.z + slot.vz * age, slot.size * fade, slot.color);
    }
  }
}
