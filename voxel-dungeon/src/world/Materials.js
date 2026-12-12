import * as THREE from 'three';

export const Tiles = Object.freeze({ wall: 0, floor: 1, door: 2, secret: 3, lava: 4 });

export function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function pixels(size, sample) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const data = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, alpha = 255] = sample(x, y);
      data.data.set([r, g, b, alpha], (y * size + x) * 4);
    }
  }
  ctx.putImageData(data, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  return texture;
}

function grain(x, y, seed = 0) {
  const hash = Math.imul(x + seed, 2654435761) ^ Math.imul(y + 41, 1597334677);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}

const slate = shade => [shade * 0.95, shade, shade * 1.055];

function masonry(x, y, moss) {
  const row = Math.floor(y / 16);
  const joint = (x + (row % 2) * 16) % 64;
  const u = joint % 32, v = y % 16;
  const block = grain(Math.floor(joint / 32), row, 44);
  const noise = (grain(x, y, 18) - 0.5) * 13;
  if (!u || !v || (u === 1 && v === 1)) return slate(45 + noise);
  const top = v === 1 ? 21 : v === 2 || u === 1 ? 9 : 0;
  const foot = v === 15 || u === 31 ? -16 : v === 14 ? -7 : 0;
  const flake = (grain(x >> 2, y >> 1, 17) - 0.5) * 15;
  const crackX = block > 0.77 ? 31 - u : u;
  const crack = block > 0.63 && crackX > 7 && crackX < 22 &&
    v === 2 + Math.floor(block * 5) + (crackX >> 2) + (crackX > 15 ? 2 : 0);
  const shade = 106 + block * 25 + noise + flake + top + foot - (crack ? 36 : 0);
  const patch = Math.sin((x + y * 0.6) * Math.PI / 16) + Math.cos(y * Math.PI / 24 - 1.5) +
    0.3 * Math.sin(x * 0.46 - y * 0.25);
  if (moss && patch + grain(x >> 1, y >> 1, 52) * 0.44 > 1.17) {
    return [shade * 0.57, shade * 0.70, shade * 0.49];
  }
  return slate(shade);
}

function paving(x, y, carved) {
  const u = x % 32, v = y % 32;
  const noise = (grain(x, y, 83) - 0.5) * 12;
  if (!u || !v || (u < 3 && v < 3)) return slate(48 + noise);
  const bevel = u === 1 || v === 1 ? 16 : u > 29 || v > 29 ? -16 : 0;
  const slab = grain(x >> 5, y >> 5, 41);
  const broad = (grain(x >> 3, y >> 3, 12) - 0.5) * 14;
  const worn = slab > 0.55 && u > 9 && u < 24 && v === 7 + (u >> 2);
  const shade = 105 + slab * 18 + broad + noise + bevel - (worn ? 24 : 0);
  if (carved) {
    const diamond = Math.abs(u - 16) + Math.abs(v - 16);
    if (diamond === 10 || (diamond < 6 && (u === 16 || v === 16))) return [shade * 0.76, shade * 0.82, shade * 0.83];
    if (diamond === 11) return [shade * 1.04, shade * 1.08, shade * 1.07];
  }
  return slate(shade);
}

export function stoneTexture(kind) {
  return pixels(64, (x, y) => kind === 'slab' || kind === 'carved'
    ? paving(x, y, kind === 'carved') : masonry(x, y, kind === 'moss'));
}

export function woodTexture() {
  return pixels(32, (x, y) => {
    const grainLine = Math.sin((x + Math.sin(y / 7) * 1.15) * 2.1);
    const shade = 218 + grainLine * 14 + (grain(x, y) - 0.5) * 23 - (x < 2 || x > 30 ? 34 : 0);
    return [shade * 1.06, shade, shade * 0.91];
  });
}

export function metalTexture() {
  return pixels(32, (x, y) => {
    const bevel = x === 1 || y === 1 ? 39 : x > 29 || y > 29 ? -32 : 0;
    const shade = 207 + bevel + (grain(x, y, 9) - 0.5) * 25;
    return slate(shade);
  });
}

export function portalTexture() {
  return pixels(64, (x, y) => {
    const u = Math.abs(x - 31.5), v = Math.abs(y - 31.5);
    const edge = Math.max(u, v);
    const rune = (Math.abs(u + v * 0.7 - 23) < 0.7 && ((x + y) % 9 < 6)) ||
      (edge > 26 && edge < 28 && (x % 8 > 1 && y % 8 > 1));
    const band = Math.sin(x * 0.19 + y * 0.27 + Math.sin(y * 0.13)) * 0.5 + 0.5;
    if (rune) return [170, 238, 215, 230];
    return [35 + band * 31, 111 + band * 51, 121 + band * 44, 158 + band * 56 + edge];
  });
}
