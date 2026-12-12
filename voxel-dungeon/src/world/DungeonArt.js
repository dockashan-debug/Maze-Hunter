import { cellKey } from './DungeonValidation.js';

export const depthLighting = [
  { fog: '#191b26', density: 0.084, sky: '#bec9e4', bounce: '#745c56' },
  { fog: '#172226', density: 0.093, sky: '#b0c9dc', bounce: '#695958' },
  { fog: '#211c2c', density: 0.101, sky: '#b9bddf', bounce: '#715961' },
];

const roomTints = {
  'ancient hall': [0.88, 1.04, 1.16],
  arena: [1.06, 0.94, 1.13],
  'collapsed ruins': [1.14, 1.02, 0.84],
  'hidden vault': [0.90, 1.08, 1.06],
  'lava chamber': [1.09, 0.92, 0.84],
  'pillar chamber': [0.94, 1.00, 1.11],
  'spike chamber': [0.95, 1.06, 0.94],
  'treasure vault': [1.12, 1.07, 0.93],
};

export function roomTintsFor(world) {
  const tints = new Map();
  for (const room of world.rooms ?? []) {
    const tint = roomTints[room.type];
    if (!tint) continue;
    // Include the bordering walls. This map only supplies render colors.
    for (let z = room.minZ - 1; z <= room.maxZ + 1; z++) {
      for (let x = room.minX - 1; x <= room.maxX + 1; x++) tints.set(cellKey(x, z), tint);
    }
  }
  return tints;
}
