const samples = new WeakMap();

export function nearbyTorches(world, x, z) {
  const { torches } = world;
  const cached = samples.get(world);
  if (cached?.torches === torches && cached.count === torches.length && cached.x === x && cached.z === z) return cached;

  let first, second;
  let distance = Infinity, secondDistance = Infinity;
  for (const torch of torches) {
    const candidate = Math.hypot(torch.x - x, torch.z - z);
    // Keep the original iteration order when two lights are equidistant.
    if (candidate < distance) {
      second = first;
      secondDistance = distance;
      first = torch;
      distance = candidate;
    } else if (candidate < secondDistance) {
      second = torch;
      secondDistance = candidate;
    }
  }

  const sample = { torches, count: torches.length, x, z, lights: [first, second], distance };
  samples.set(world, sample);
  return sample;
}
