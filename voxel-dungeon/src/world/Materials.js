import * as THREE from 'three';

export const Tiles = Object.freeze({ wall: 0, floor: 1, door: 2, secret: 3, lava: 4 });

export function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function stoneTexture(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const random = seededRandom(kind === 'moss' ? 312 : 778);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const row = Math.floor(y / 8);
      const offset = (x + (row % 2) * 8) % 16;
      const mortar = y % 8 === 0 || offset === 0;
      const edge = y % 8 === 1 || offset === 1;
      const moss = kind === 'moss' && !mortar && (Math.sin(x / 3) * Math.cos(y / 5) + random() * 0.55 > 0.44);
      const shade = (mortar ? 50 : edge ? 119 : 92) + Math.floor(random() * 20);
      ctx.fillStyle = moss ? `rgb(${shade * 0.65},${shade * 0.78},${shade * 0.5})` :
        `rgb(${shade},${shade * 0.96},${shade * 0.92})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  return texture;
}
