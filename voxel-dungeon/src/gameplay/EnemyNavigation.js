import { fits, moveWithCollision } from '../player/Collision.js';
import { cellKey, neighbors } from '../world/DungeonValidation.js';

const radius = 0.21;
const stallDelay = 0.18;
const retryDelay = 0.75;
const waypointGap = 0.035;

function routeAround(world, start, target) {
  const end = cellKey(target.x, target.z);
  const first = { x: Math.floor(start.x) + 0.5, z: Math.floor(start.z) + 0.5, previous: null };
  const queue = [first];
  const visited = new Set([cellKey(first.x, first.z)]);
  for (const point of queue) {
    if (cellKey(point.x, point.z) === end) {
      const path = [];
      for (let step = point; step; step = step.previous) path.push({ x: step.x, z: step.z });
      return path.reverse();
    }
    for (const [dx, dz] of neighbors) {
      const x = point.x + dx, z = point.z + dz;
      const cell = cellKey(x, z);
      if (visited.has(cell)) continue;
      visited.add(cell);
      if (fits(world, x, z, radius)) queue.push({ x, z, previous: point });
    }
  }
  return [];
}

export function steerEnemy(enemy, world, target, speed, dt) {
  const route = enemy.navigation;
  const goal = cellKey(target.x, target.z);
  if (route.goal !== goal) {
    route.goal = goal;
    route.waypoints = [];
    route.stalled = 0;
  }

  while (route.waypoints.length && Math.hypot(route.waypoints[0].x - enemy.x, route.waypoints[0].z - enemy.z) < waypointGap) {
    route.waypoints.shift();
  }
  const waypoint = route.waypoints[0] ?? target;
  const x = enemy.x, z = enemy.z;
  const dx = waypoint.x - x, dz = waypoint.z - z;
  const distance = Math.hypot(dx, dz);
  if (!distance || dt <= 0) return;
  const step = Math.min(distance, speed * dt);
  moveWithCollision(enemy, world, dx * step / distance, dz * step / distance, radius);

  const movedX = enemy.x - x, movedZ = enemy.z - z;
  enemy.moving = Boolean(movedX || movedZ);
  if (enemy.moving) enemy.yaw = Math.atan2(movedX, movedZ);

  const progress = distance - Math.hypot(waypoint.x - enemy.x, waypoint.z - enemy.z);
  route.stalled = progress < step * 0.15 ? route.stalled + dt : 0;
  if (route.stalled >= stallDelay && route.retry === 0) {
    // Follow tile centers and retain the route until arrival, a new target,
    // or a further blockage. Unreachable goals retry at a bounded rate.
    route.waypoints = routeAround(world, enemy, target);
    route.retry = retryDelay;
    route.stalled = 0;
  }
}
