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
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.12);
    for (let i = 1; i <= steps; i++) {
      const x = from.x + dx * i / steps;
      const z = from.z + dz * i / steps;
      if (allowEndpoint && Math.floor(x) === Math.floor(to.x) && Math.floor(z) === Math.floor(to.z)) return true;
      if (this.isSolid(x, z)) return false;
    }
    return true;
  }
}
