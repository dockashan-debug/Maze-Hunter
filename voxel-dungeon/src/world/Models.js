import * as THREE from 'three';

const colors = {
  wood: '#795139', woodDark: '#43291e', trim: '#aa7850', iron: '#39343a',
  gold: '#ffba49', glass: '#7fd9a5', red: '#943a40', dark: '#241e24',
  slate: '#746b7a', ember: '#ff8c53',
};

export class Models {
  constructor(renderer) {
    this.renderer = renderer;
    this.materials = Object.fromEntries(Object.entries(colors).map(([name, color]) => [
      name, name === 'ember' ? new THREE.MeshBasicMaterial({ color }) :
        new THREE.MeshLambertMaterial({ color, emissive: ['gold', 'glass'].includes(name) ? color : '#000000',
          emissiveIntensity: 0.24 }),
    ]));
    this.materials.moss = renderer.moss;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const shade = ctx.createRadialGradient(16, 16, 2, 16, 16, 16);
    shade.addColorStop(0, '#0009');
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

  build(items, enemies) {
    this.items = new Map();
    for (const item of items) {
      if (item.type === 'portal') continue;
      const group = this.group(item);
      this.items.set(item.id, group);
      group.rotation.y = item.rotation ?? 0;
      switch (item.type) {
        case 'secret':
          this.block(group, 'moss', 0, 1.3, 0, 1, 2.6, 1);
          break;
        case 'door':
          this.block(group, 'woodDark', 0, 1.15, 0, 1, 2.3, 0.15);
          for (let i = -2; i <= 2; i++) this.block(group, 'wood', i * 0.19, 1.13, 0, 0.175, 2.22, 0.19);
          for (const y of [0.52, 1.62]) this.block(group, 'iron', 0, y, 0, 1.02, 0.12, 0.25);
          this.block(group, 'gold', 0.26, 1.05, 0, 0.16, 0.16, 0.31);
          break;
        case 'chest':
          this.block(group, 'woodDark', 0, 0.19, 0, 0.7, 0.38, 0.49);
          group.userData.lid = this.block(group, 'wood', 0, 0.43, 0, 0.73, 0.15, 0.53);
          this.block(group, 'trim', 0, 0.09, 0, 0.72, 0.09, 0.51);
          this.block(group, 'gold', 0, 0.33, 0.26, 0.12, 0.14, 0.045);
          break;
        case 'key':
          this.block(group, 'gold', 0, 0.53, 0, 0.42, 0.072, 0.085);
          this.block(group, 'gold', -0.17, 0.59, 0, 0.085, 0.19, 0.085);
          this.block(group, 'gold', 0.15, 0.48, 0, 0.08, 0.13, 0.085);
          break;
        case 'coin':
          this.block(group, 'gold', 0, 0.34, 0, 0.18, 0.2, 0.08);
          this.block(group, 'trim', 0, 0.34, 0, 0.05, 0.12, 0.092);
          break;
        case 'health':
          this.block(group, 'glass', 0, 0.2, 0, 0.21, 0.23, 0.21);
          this.block(group, 'wood', 0, 0.35, 0, 0.11, 0.14, 0.11);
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

    this.contacts = items.filter(item => ['chest', 'health', 'coin', 'key'].includes(item.type));
    this.shadows = new THREE.InstancedMesh(this.shadowGeometry, this.shadowMaterial, this.contacts.length + enemies.length);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.renderer.scene.add(this.shadows);
    this.enemies = enemies.map(enemy => {
      const group = this.group(enemy);
      this.block(group, 'slate', 0, 0.67, 0, 0.44, 0.55, 0.31);
      this.block(group, 'iron', 0, 1.11, 0, 0.39, 0.36, 0.34);
      for (const side of [-1, 1]) {
        this.block(group, 'iron', side * 0.33, 0.67, 0, 0.19, 0.48, 0.25);
        this.block(group, 'slate', side * 0.135, 0.235, 0, 0.19, 0.43, 0.21);
        this.block(group, 'ember', side * 0.095, 1.14, 0.18, 0.07, 0.058, 0.04);
      }
      return group;
    });
  }

  group({ x, z }) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    this.renderer.scene.add(group);
    return group;
  }

  block(group, material, x, y, z, width, height, depth) {
    return this.renderer.block(group, this.materials[material], x, y, z, width, height, depth);
  }

  draw(items, enemies, time) {
    for (const item of items) {
      const model = this.items.get(item.id);
      if (!model) continue;
      model.visible = !item.used || item.type === 'chest';
      if (item.type === 'chest' && item.used) {
        model.userData.lid.rotation.x = -0.95;
        model.userData.lid.position.set(0, 0.52, -0.17);
      }
      if (!item.used && (item.type === 'key' || item.type === 'coin')) {
        model.rotation.y = time * 1.8;
        model.position.y = Math.sin(time * 3 + item.id) * 0.063;
      }
    }

    const transform = this.shadowTransform;
    this.contacts.concat(enemies).forEach((item, index) => {
      const size = item.used && item.type !== 'chest' ? 0 : item.type === 'chest' ? 1.0 : 0.68;
      transform.position.set(item.x, 0.012, item.z);
      transform.scale.set(size, 1, size);
      transform.updateMatrix();
      this.shadows.setMatrixAt(index, transform.matrix);
    });
    this.shadows.instanceMatrix.needsUpdate = true;

    enemies.forEach((enemy, index) => {
      const model = this.enemies[index];
      model.position.set(enemy.x, enemy.idle > 0 && !enemy.alert ? 0 : Math.abs(Math.sin(time * 10 + index)) * 0.045, enemy.z);
      model.rotation.y = enemy.yaw;
    });
  }
}
