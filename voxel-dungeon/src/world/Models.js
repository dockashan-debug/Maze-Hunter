import * as THREE from 'three';
import { items, rarityColors } from '../gameplay/Items.js';
import { animateEnemy, defeatDuration } from './Animation.js';
import { buildWeapon, weaponMaterials } from './WeaponModels.js';

const colors = {
  wood: '#915e3e', woodDark: '#573627', trim: '#aa7850',
  gold: '#ffba49', glass: '#7fd9a5', red: '#943a40', dark: '#241e24',
  slate: '#8b889d', armor: '#84869a', fissure: '#3b4644', ember: '#ff9c59',
};

export class Models {
  constructor(renderer) {
    this.renderer = renderer;
    const textures = { wood: renderer.woodPattern, woodDark: renderer.woodPattern, armor: renderer.iron.map };
    this.materials = Object.fromEntries(Object.entries(colors).map(([name, color]) => [
      name, name === 'ember' ? new THREE.MeshBasicMaterial({ color }) :
        new THREE.MeshLambertMaterial({ color, map: textures[name] ?? null,
          emissive: ['gold', 'glass'].includes(name) ? color : name === 'armor' ? '#252634' : '#000000',
          emissiveIntensity: 0.24 }),
    ]));
    this.materials.moss = renderer.moss;
    this.materials.iron = renderer.iron;
    for (const [rarity, color] of Object.entries(rarityColors)) {
      this.materials[rarity] = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.12 });
    }
    this.weaponMaterials = weaponMaterials(true);
    this.hitMaterial = new THREE.MeshLambertMaterial({
      color: '#c48a71', emissive: '#a35433', emissiveIntensity: 0.3,
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const shade = ctx.createRadialGradient(16, 16, 2, 16, 16, 16);
    shade.addColorStop(0, '#0c0810ae');
    shade.addColorStop(0.48, '#0c08105f');
    shade.addColorStop(1, '#0000');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 32, 32);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1,
    });
    this.shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowTransform = new THREE.Object3D();
  }

  dispose() {
    for (const [name, material] of Object.entries(this.materials)) {
      if (name !== 'moss' && name !== 'iron') material.dispose();
    }
    for (const material of Object.values(this.weaponMaterials)) material.dispose();
    this.hitMaterial.dispose();
    this.shadowGeometry.dispose();
    this.shadowMaterial.map.dispose();
    this.shadowMaterial.dispose();
  }

  build(scene, world, items, enemies) {
    const itemModels = new Map();
    for (const item of items) {
      if (item.type === 'portal' || item.type === 'loot' || item.hazardId !== undefined) continue;
      const group = this.group(scene, world, item);
      itemModels.set(item.id, group);
      group.rotation.y = item.rotation ?? 0;
      switch (item.type) {
        case 'secret':
          this.block(group, 'moss', 0, 1.3, 0, 0.975, 2.59, 0.975);
          for (const side of [-1, 1]) {
            this.block(group, 'fissure', 0.22, 1.18, side * 0.493, 0.16, 0.038, 0.018);
            this.block(group, 'fissure', 0.26, 1.24, side * 0.493, 0.034, 0.15, 0.018);
          }
          break;
        case 'door':
          this.block(group, 'woodDark', 0, 1.15, 0, 1, 2.3, 0.15);
          for (let i = -2; i <= 2; i++) this.block(group, 'wood', i * 0.19, 1.13, 0, 0.175, 2.22, 0.19);
          for (const y of [0.52, 1.62]) this.block(group, 'iron', 0, y, 0, 1.02, 0.12, 0.25);
          this.block(group, 'gold', 0.26, 1.05, 0, 0.16, 0.16, 0.31);
          break;
        case 'chest': {
          const trim = item.rarity === 'common' ? 'trim' : item.rarity;
          this.block(group, 'woodDark', 0, 0.19, 0, 0.7, 0.38, 0.49);
          const hinge = new THREE.Group();
          hinge.position.set(0, 0.37, -0.26);
          group.add(hinge);
          group.userData.lid = hinge;
          this.block(hinge, 'wood', 0, 0.058, 0.26, 0.73, 0.15, 0.53);
          for (const x of [-0.25, 0.25]) {
            this.block(hinge, trim, x, 0.064, 0.26, 0.07, 0.17, 0.54);
            this.block(group, trim, x, 0.17, 0, 0.07, 0.35, 0.51);
          }
          this.block(group, trim, 0, 0.09, 0, 0.72, 0.09, 0.51);
          this.block(group, 'gold', 0, 0.33, 0.26, 0.12, 0.14, 0.045);
          break;
        }
        case 'key':
          this.block(group, 'gold', 0, 0.53, 0, 0.42, 0.072, 0.085);
          this.block(group, 'gold', -0.17, 0.59, 0, 0.085, 0.19, 0.085);
          this.block(group, 'gold', 0.15, 0.48, 0, 0.08, 0.13, 0.085);
          break;
        case 'coin':
        case 'health':
          this.pickup(group, item.type === 'coin' ? 'coin' : 'potion');
          break;
        case 'trap':
          this.block(group, 'dark', 0, 0.035, 0, 0.82, 0.07, 0.82);
          for (const [x, z] of [[-0.23, -0.23], [-0.23, 0.23], [0.23, -0.23], [0.23, 0.23]]) {
            this.block(group, 'iron', x, 0.145, z, 0.11, 0.23, 0.11);
            this.block(group, 'red', x, 0.27, z, 0.065, 0.09, 0.065);
          }
          break;
      }
    }

    const contacts = items.filter(item => ['chest', 'health', 'coin', 'key'].includes(item.type));
    const shadows = new THREE.InstancedMesh(this.shadowGeometry, this.shadowMaterial, contacts.length + enemies.length);
    shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shadows.frustumCulled = false;
    scene.add(shadows);
    const enemyModels = enemies.map(enemy => {
      const group = this.group(scene, world, enemy);
      this.block(group, 'slate', 0, 0.67, 0, 0.44, 0.55, 0.31);
      const head = new THREE.Group();
      head.position.y = 1.01;
      group.add(head);
      this.block(head, 'armor', 0, 0.10, 0, 0.39, 0.36, 0.34);
      const arms = [];
      const legs = [];
      for (const side of [-1, 1]) {
        const shoulder = new THREE.Group();
        shoulder.position.set(side * 0.33, 0.86, 0);
        const hip = new THREE.Group();
        hip.position.set(side * 0.135, 0.44, 0);
        arms.push(shoulder);
        legs.push(hip);
        group.add(shoulder, hip);
        this.block(shoulder, 'armor', 0, -0.19, 0, 0.19, 0.48, 0.25);
        this.block(hip, 'slate', 0, -0.205, 0, 0.19, 0.43, 0.21);
        this.block(head, 'ember', side * 0.095, 0.13, 0.18, 0.07, 0.058, 0.04);
      }
      if (enemy.guardian) {
        this.block(group, 'gold', 0, 0.87, 0.174, 0.18, 0.14, 0.04);
        this.block(head, 'armor', -0.19, 0.30, 0, 0.09, 0.2, 0.13);
        this.block(head, 'armor', 0.19, 0.30, 0, 0.09, 0.2, 0.13);
      }
      const shell = [];
      group.traverse(part => {
        if (part.isMesh && part.material !== this.materials.ember) shell.push([part, part.material]);
      });
      Object.assign(group.userData, { head, arms, legs, shell, hit: false });
      return group;
    });
    return { itemModels, enemyModels, shadowItems: contacts.concat(enemies), shadows, dynamic: new Set(), remaining: new Set() };
  }

  group(scene, world, { x, z }) {
    const group = new THREE.Group();
    group.position.set(x, world.elevationAt(x, z), z);
    scene.add(group);
    return group;
  }

  block(group, material, x, y, z, width, height, depth) {
    return this.renderer.block(group, this.materials[material], x, y, z, width, height, depth);
  }

  pickup(group, id) {
    const entry = items[id];
    if (entry.swing) {
      const weapon = buildWeapon(this.renderer, id, this.weaponMaterials);
      weapon.scale.setScalar(0.65);
      weapon.position.y = 0.31;
      weapon.rotation.z = -0.55;
      group.add(weapon);
    } else if (id === 'coin') {
      this.block(group, 'gold', 0, 0.25, 0, 0.2, 0.22, 0.09);
      this.block(group, 'trim', 0, 0.25, 0, 0.055, 0.13, 0.1);
    } else if (id === 'potion') {
      this.block(group, 'glass', 0, 0.19, 0, 0.21, 0.23, 0.21);
      this.block(group, 'wood', 0, 0.34, 0, 0.11, 0.14, 0.11);
    } else {
      this.block(group, entry.rarity, 0, 0.25, 0, 0.3, 0.25, 0.16);
      this.block(group, 'iron', 0, 0.25, 0.085, 0.15, 0.13, 0.04);
    }
  }

  draw(view, time, reducedMotion) {
    const { scene, world, objects, enemies, models } = view;
    const { itemModels, enemyModels, shadowItems, shadows, dynamic, remaining } = models;
    remaining.clear();
    for (const item of objects) {
      let model = itemModels.get(item.id);
      if (item.type === 'loot') {
        remaining.add(item.id);
        if (!model) {
          model = this.group(scene, world, item);
          this.pickup(model, item.itemId);
          itemModels.set(item.id, model);
          dynamic.add(item.id);
        }
      }
      if (!model) continue;
      const age = time - (item.visualPickedAt ?? item.pickedAt ?? -Infinity);
      const collecting = !reducedMotion && item.used && age >= 0 && age < 0.26;
      model.visible = !item.used || item.type === 'chest' || collecting;
      if (item.type === 'chest' && item.used) {
        const t = reducedMotion || item.openedAt === undefined ? 1 : Math.min(1, Math.max(0, (time - item.openedAt) / 0.38));
        model.userData.lid.rotation.x = -1.35 * (1 - (1 - t) ** 3);
      }
      if (item.type === 'key' || item.type === 'coin' || item.type === 'health' || item.type === 'loot') {
        const progress = collecting ? age / 0.26 : 0;
        const spawnAge = time - (item.visualSpawnedAt ?? item.spawnedAt ?? -Infinity);
        const rising = reducedMotion ? 0 : Math.max(0, Math.min(1, 1 - spawnAge / 0.38));
        const bob = reducedMotion ? 0 : Math.sin(time * 3 + item.id) * 0.053;
        model.rotation.y = reducedMotion ? 0 : time * 1.8;
        model.position.y = world.elevationAt(item.x, item.z) + bob + progress * 0.43 + Math.sin(rising * Math.PI) * 0.36;
        model.scale.setScalar(1 - progress * 0.92);
      }
    }
    for (const id of dynamic) {
      if (remaining.has(id)) continue;
      itemModels.get(id).removeFromParent();
      itemModels.delete(id);
      dynamic.delete(id);
    }

    const transform = this.shadowTransform;
    shadowItems.forEach((item, index) => {
      const defeated = item.health === 0 && (reducedMotion || time - (item.defeatedAt ?? -Infinity) >= defeatDuration);
      const size = defeated || item.used && item.type !== 'chest' ? 0 : item.type === 'chest' ? 1.0 : 0.68;
      transform.position.set(item.x, world.elevationAt(item.x, item.z) + 0.012, item.z);
      transform.scale.set(size, 1, size);
      transform.updateMatrix();
      shadows.setMatrixAt(index, transform.matrix);
    });
    shadows.instanceMatrix.needsUpdate = true;

    enemies.forEach((enemy, index) => {
      const model = enemyModels[index];
      animateEnemy(model, enemy, world.elevationAt(enemy.x, enemy.z), time, reducedMotion);
      const hit = model.visible && enemy.health > 0 && enemy.hitTime > 0.13;
      if (hit === model.userData.hit) return;
      model.userData.hit = hit;
      for (const [part, normal] of model.userData.shell) part.material = hit ? this.hitMaterial : normal;
    });
  }
}
