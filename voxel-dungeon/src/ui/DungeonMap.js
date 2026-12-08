import { Tiles } from '../world/Materials.js';

export class DungeonMap {
  constructor(enabled) {
    this.enabled = enabled;
    this.root = document.querySelector('#dungeon-map');
    this.canvas = this.root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.base = document.createElement('canvas');
    this.base.width = this.canvas.width;
    this.base.height = this.canvas.height;
  }

  load(world, seed, level) {
    this.world = world;
    this.root.querySelector('strong').textContent = `Seed ${seed} · Depth ${level}`;
    this.scale = this.canvas.width / world.tiles.length;
    this.changed = true;
  }

  toggle() {
    if (this.enabled) this.root.hidden = !this.root.hidden;
  }

  hide() {
    this.root.hidden = true;
  }

  redraw(objects) {
    const ctx = this.base.getContext('2d');
    const scale = this.scale;
    const styles = ['#21191d', '#5c5256', '#b7834d', '#9477ac', '#d65a2e'];
    ctx.fillStyle = styles[0];
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    for (const [z, row] of this.world.tiles.entries()) {
      for (const [x, tile] of row.entries()) {
        if (tile === Tiles.wall) continue;
        ctx.fillStyle = styles[tile];
        ctx.fillRect(x * scale, z * scale, scale + 0.35, scale + 0.35);
      }
    }

    ctx.lineWidth = 1;
    for (const path of this.world.passages ?? []) {
      ctx.strokeStyle = path.hidden ? '#b98cd5' : '#968979';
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
    for (const room of this.world.rooms ?? []) {
      ctx.strokeStyle = room.type === 'hidden vault' ? '#b98cd5' : '#84716d';
      ctx.strokeRect(room.minX * scale, room.minZ * scale,
        (room.maxX - room.minX + 1) * scale, (room.maxZ - room.minZ + 1) * scale);
    }
    const mark = ({ x, z }, color, size = 5) => {
      ctx.fillStyle = color;
      ctx.fillRect(x * scale - size / 2, z * scale - size / 2, size, size);
    };
    mark(this.world.start, '#a1d1f1');
    mark(this.world.exit, '#70dfc3');
    for (const hazard of this.world.hazards ?? []) mark(hazard, '#ec895d', 4);
    for (const object of objects) {
      if (object.type === 'chest' && !object.used) mark(object, '#e8c680');
      if (object.type === 'key' && !object.used) mark(object, '#f4e8b1');
    }
  }

  draw(player, objects, time) {
    if (this.root.hidden || time - (this.lastDraw ?? -1) < 0.095) return;
    this.lastDraw = time;
    const state = objects.filter(object => object.type !== 'loot' && object.used).map(object => object.id).join(',');
    if (this.changed || state !== this.state) {
      this.redraw(objects);
      this.changed = false;
      this.state = state;
    }
    this.ctx.drawImage(this.base, 0, 0);
    this.ctx.save();
    this.ctx.translate(player.x * this.scale, player.z * this.scale);
    this.ctx.rotate(-player.yaw);
    this.ctx.fillStyle = '#fff4e1';
    this.ctx.beginPath();
    this.ctx.moveTo(0, -7);
    this.ctx.lineTo(4, 5);
    this.ctx.lineTo(-4, 5);
    this.ctx.fill();
    this.ctx.restore();
  }
}
