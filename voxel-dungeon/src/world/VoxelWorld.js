import { cellKey } from './DungeonValidation.js';
import { Tiles } from './Materials.js';

export class VoxelWorld {
  constructor(dungeon) {
    Object.assign(this, dungeon);
    this.tiles[Math.floor(this.door.z)][Math.floor(this.door.x)] = Tiles.door;
    for (const secret of this.secrets ?? [this.secret]) {
      this.tiles[Math.floor(secret.z)][Math.floor(secret.x)] = Tiles.secret;
    }
  }

  tileAt(x, z) {
    return this.tiles[Math.floor(z)]?.[Math.floor(x)] ?? Tiles.wall;
  }

  isSolid(x, z) {
    const tile = this.tileAt(x, z);
    return tile !== Tiles.floor && tile !== Tiles.lava;
  }

  elevationAt(x, z) {
    return this.elevations?.get(cellKey(x, z)) ?? 0;
  }

  open({ x, z }) {
    this.tiles[Math.floor(z)][Math.floor(x)] = Tiles.floor;
  }

  canSee(from, to, allowEndpoint = false) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) return false;
    let x = Math.floor(from.x);
    let z = Math.floor(from.z);
    const endX = Math.floor(to.x);
    const endZ = Math.floor(to.z);
    const stepX = Math.sign(dx);
    const stepZ = Math.sign(dz);
    const faceX = stepX > 0 ? 1 : 0;
    const faceZ = stepZ > 0 ? 1 : 0;

    // Visit each tile in the order the segment crosses its grid boundaries.
    while (x !== endX || z !== endZ) {
      if (this.isSolid(x, z)) return false;
      const nextX = x === endX ? Infinity : (x + faceX - from.x) / dx;
      const nextZ = z === endZ ? Infinity : (z + faceZ - from.z) / dz;
      if (Math.abs(nextX - nextZ) <= 4 * Number.EPSILON) {
        // At a vertex, both side tiles can occlude the diagonal crossing.
        if (this.isSolid(x + stepX, z) || this.isSolid(x, z + stepZ)) return false;
        x += stepX;
        z += stepZ;
      } else if (nextX < nextZ) x += stepX;
      else z += stepZ;
    }
    return allowEndpoint || !this.isSolid(endX, endZ);
  }
}
