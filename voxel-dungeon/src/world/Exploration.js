const revealRadius = 2;

export class Exploration {
  constructor(world, saved) {
    this.world = world;
    this.width = world.tiles[0].length;
    this.height = world.tiles.length;
    this.cells = new Set();
    if (Array.isArray(saved)) {
      for (const index of saved.slice(0, this.width * this.height)) {
        if (Number.isInteger(index) && index >= 0 && index < this.width * this.height) this.cells.add(index);
      }
    }
  }

  reveal(player, force = false) {
    const x = Math.floor(player.x);
    const z = Math.floor(player.z);
    const origin = x + z * this.width;
    if (!force && this.origin === origin) return;
    this.origin = origin;

    for (let row = Math.max(0, z - revealRadius); row <= Math.min(this.height - 1, z + revealRadius); row++) {
      for (let column = Math.max(0, x - revealRadius); column <= Math.min(this.width - 1, x + revealRadius); column++) {
        if ((column - x) ** 2 + (row - z) ** 2 > revealRadius ** 2) continue;
        const index = column + row * this.width;
        if (!this.cells.has(index) && this.world.canSee(player, { x: column + 0.5, z: row + 0.5 }, true)) {
          this.cells.add(index);
        }
      }
    }
  }

  snapshot() {
    return [...this.cells];
  }
}
