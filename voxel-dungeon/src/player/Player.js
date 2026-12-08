import { config } from '../config.js';
import { moveWithCollision } from './Collision.js';

export class Player {
  constructor(start) {
    Object.assign(this, start);
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.health = config.maxHealth;
    this.height = 0;
    this.ground = 0;
    this.verticalSpeed = 0;
    this.walkPhase = 0;
    this.stepDistance = 0;
  }

  look(input, sensitivity, dt) {
    const limit = Math.PI / 2 - 0.08;
    this.targetYaw -= input.mouseX * sensitivity;
    this.targetPitch = Math.max(-limit, Math.min(limit, this.targetPitch - input.mouseY * sensitivity));
    input.mouseX = 0;
    input.mouseY = 0;
    const blend = 1 - Math.exp(-32 * dt);
    this.yaw += (this.targetYaw - this.yaw) * blend;
    this.pitch += (this.targetPitch - this.pitch) * blend;
  }

  settleLook() {
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
  }

  update(input, world, dt) {
    const forward = input.axis('KeyS', 'KeyW');
    const side = input.axis('KeyA', 'KeyD');
    const sprinting = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    const speed = sprinting ? config.sprintSpeed : config.walkSpeed;
    const scale = speed * dt / Math.max(1, Math.hypot(forward, side));
    const x = this.x;
    const z = this.z;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);

    moveWithCollision(this, world, (side * cos - forward * sin) * scale,
      (-side * sin - forward * cos) * scale, config.playerRadius);
    const surface = world.elevationAt(this.x, this.z);
    this.ground += (surface - this.ground) * (1 - Math.exp(-23 * dt));
    if (input.jumpRequested) {
      if (this.height === 0) this.verticalSpeed = 3.8;
      input.jumpRequested = false;
    }
    this.verticalSpeed -= 13 * dt;
    this.height = Math.max(0, this.height + this.verticalSpeed * dt);
    if (this.height === 0) this.verticalSpeed = 0;

    const moved = Math.hypot(this.x - x, this.z - z);
    if (this.height === 0) {
      this.walkPhase += moved * 11;
      this.stepDistance += moved;
    }
    this.bob = moved > 0 && this.height === 0 ? Math.sin(this.walkPhase) * 0.012 : 0;
  }
}
