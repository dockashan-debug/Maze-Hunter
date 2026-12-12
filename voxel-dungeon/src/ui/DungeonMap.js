import { Tiles } from '../world/Materials.js';

const fog = '#131419';
const stone = '#3a3437';
const tileColors = [stone, '#8d7d68', '#cb9d60', stone, '#ac5239'];

export class DungeonMap {
  constructor(debug) {
    this.debug = debug;
    this.canvas = document.querySelector('#dungeon-map canvas');
    this.ctx = this.canvas.getContext('2d');
    this.heading = document.querySelector('#map-depth');
    this.location = document.querySelector('#map-location');
  }

  load(world, seed, level) {
    this.world = world;
    this.heading.textContent = this.debug ? `Depth ${level} · Seed ${seed}` : `Depth ${level}`;
    this.scale = this.canvas.width / Math.max(world.tiles.length, world.tiles[0].length);
  }

  draw(player, objects, exploration) {
    const { ctx, world, canvas } = this;
    this.location.textContent = `Your location · Column ${Math.floor(player.x) + 1}, row ${Math.floor(player.z) + 1}`;
    if (!ctx) return;

    let scale = this.scale;
    let left = 0;
    let top = 0;
    if (!this.debug) {
      let west = Math.floor(player.x), east = west;
      let north = Math.floor(player.z), south = north;
      for (const index of exploration.cells) {
        const x = index % exploration.width;
        const z = Math.floor(index / exploration.width);
        west = Math.min(west, x);
        east = Math.max(east, x);
        north = Math.min(north, z);
        south = Math.max(south, z);
      }
      const span = Math.max(14, east - west + 5, south - north + 5);
      scale = canvas.width / span;
      left = (west + east + 1 - span) / 2;
      top = (north + south + 1 - span) / 2;
    }

    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(-left * scale, -top * scale);
    for (const [z, row] of world.tiles.entries()) {
      for (const [x, tile] of row.entries()) {
        if (!this.debug && !exploration.cells.has(x + z * exploration.width)) continue;
        ctx.fillStyle = tileColors[tile];
        ctx.fillRect(x * scale, z * scale, scale + 0.25, scale + 0.25);
      }
    }
    if (this.debug) this.drawDebug(objects);

    ctx.translate(player.x * scale, player.z * scale);
    ctx.rotate(-player.yaw);
    ctx.fillStyle = '#fff1cd';
    ctx.strokeStyle = '#15151a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  drawDebug(objects) {
    const { ctx, scale, world } = this;
    ctx.lineWidth = 1;
    for (const path of world.passages ?? []) {
      ctx.strokeStyle = path.hidden ? '#b98cd5' : '#c4b3a1';
      ctx.setLineDash(path.hidden ? [2, 2] : []);
      ctx.beginPath();
      path.cells.forEach(({ x, z }, index) => {
        const point = [(x + 0.5) * scale, (z + 0.5) * scale];
        if (index === 0) ctx.moveTo(...point);
        else ctx.lineTo(...point);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const room of world.rooms ?? []) {
      ctx.strokeStyle = room.type === 'hidden vault' ? '#b98cd5' : '#aba09b';
      ctx.strokeRect(room.minX * scale, room.minZ * scale,
        (room.maxX - room.minX + 1) * scale, (room.maxZ - room.minZ + 1) * scale);
    }
    const mark = ({ x, z }, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x * scale - 2.5, z * scale - 2.5, 5, 5);
    };
    mark(world.start, '#a1d1f1');
    mark(world.exit, '#70dfc3');
    for (const hazard of world.hazards ?? []) mark(hazard, '#ec895d');
    for (const { type, used, x, z } of objects) {
      if (!used && (type === 'chest' || type === 'key')) mark({ x, z }, '#f4e8b1');
    }
  }
}
