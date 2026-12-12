import * as THREE from 'three';
import { items } from '../gameplay/Items.js';

const palette = {
  grip: '#4a2b20', leather: '#63392c', skin: '#bd805e', guard: '#a87844',
  metal: '#8297a7', edge: '#c1ccd1', dark: '#56646c', rune: '#eca96a',
};

export function weaponMaterials(shaded) {
  const Material = shaded ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
  return Object.fromEntries(Object.entries(palette).map(([key, color]) => [key, new Material({ color })]));
}

export function buildWeapon(renderer, type, materials) {
  const group = new THREE.Group();
  const block = (material, ...dimensions) => renderer.block(group, materials[material], ...dimensions);
  if (type === 'fists') {
    block('leather', 0, -0.15, 0.045, 0.13, 0.32, 0.13);
    block('skin', 0, 0.025, 0, 0.14, 0.13, 0.16);
    block('skin', -0.065, -0.005, -0.04, 0.066, 0.076, 0.11);
    return group;
  }

  const knife = type === 'knife';
  const heavy = type === 'greatsword';
  const length = knife ? 0.29 : heavy ? 0.83 : 0.63;
  const width = knife ? 0.07 : heavy ? 0.14 : 0.105;
  block('grip', 0, -0.035, 0, 0.075, 0.21, 0.075);
  block('dark', 0, -0.14, 0, 0.113, 0.058, 0.11);
  for (const y of [-0.085, -0.015, 0.045]) block('leather', 0, y, 0, 0.084, 0.026, 0.084);
  block('guard', 0, 0.085, 0, knife ? 0.14 : heavy ? 0.29 : 0.24, 0.055, 0.092);
  block('metal', 0, 0.11 + length / 2, 0, width, length, 0.044);
  block('edge', -width * 0.41, 0.12 + length / 2, 0, width * 0.22, length, 0.051);
  block('edge', width * 0.39, 0.11 + length * 0.46, 0, width * 0.24, length * 0.92, 0.051);
  block('metal', -width * 0.12, 0.135 + length, 0, width * 0.67, 0.054, 0.04);
  if (heavy) block('rune', 0, 0.25, 0.023, 0.036, 0.13, 0.011);
  return group;
}

export class ViewWeapon {
  constructor(renderer) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.02, 6);
    this.mount = new THREE.Group();
    this.scene.add(this.mount);
    const materials = this.materials = weaponMaterials(false);
    this.weapons = new Map(Object.entries(items).filter(([, item]) => item.swing).map(([type]) => {
      const model = buildWeapon(renderer, type, materials);
      if (type !== 'fists') renderer.block(model, materials.skin, 0, -0.08, -0.012, 0.115, 0.123, 0.12);
      this.mount.add(model);
      return [type, model];
    }));
  }

  dispose() {
    for (const material of Object.values(this.materials)) material.dispose();
  }

  draw(renderer, player, combat, aspect) {
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const { weapon, swingTime, equipTime } = combat;
    const { cooldown, swing } = items[weapon];
    const t = swingTime ? 1 - swingTime / cooldown : 0;
    const arc = swingTime ? Math.sin(t * Math.PI) : 0;
    const tuck = equipTime / 0.16;
    const x = Math.min(0.46, aspect * 0.28);
    const bob = (player.bob || 0) * 2;
    this.mount.position.set(x, -0.34 + bob - tuck * 0.25, -0.78);
    this.mount.rotation.set(-0.25, 0.05, -0.22);
    if (swing === 'punch') {
      this.mount.position.x -= arc * 0.22;
      this.mount.position.z -= arc * 0.52;
      this.mount.rotation.x -= arc * 1.04;
    } else if (swing === 'stab') {
      this.mount.position.z -= arc * 0.7;
      this.mount.rotation.x -= arc * 1.35;
    } else {
      const heavy = swing === 'cleave';
      this.mount.rotation.z += arc * (heavy ? 2.1 : 1.48);
      this.mount.rotation.x -= arc * (heavy ? 0.88 : 0.52);
      this.mount.position.x -= arc * (heavy ? 0.47 : 0.32);
    }
    for (const [id, model] of this.weapons) model.visible = id === weapon;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    try {
      renderer.clearDepth();
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
}
