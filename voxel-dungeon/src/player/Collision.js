export function fits(world, x, z, radius) {
  for (let row = Math.floor(z - radius); row <= Math.floor(z + radius); row++) {
    for (let column = Math.floor(x - radius); column <= Math.floor(x + radius); column++) {
      if (!world.isSolid(column, row)) continue;
      const dx = x - Math.max(column, Math.min(x, column + 1));
      const dz = z - Math.max(row, Math.min(z, row + 1));
      if (dx * dx + dz * dz < radius * radius) return false;
    }
  }
  return true;
}

export function moveWithCollision(entity, world, dx, dz, radius) {
  if (fits(world, entity.x + dx, entity.z, radius)) entity.x += dx;
  if (fits(world, entity.x, entity.z + dz, radius)) entity.z += dz;
}
