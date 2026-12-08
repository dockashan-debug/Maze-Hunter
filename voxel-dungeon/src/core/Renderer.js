import * as THREE from 'three';
import { RuntimeFailure } from './RuntimeFailure.js';
import { config } from '../config.js';
import { ViewWeapon } from '../world/WeaponModels.js';
import { EnvironmentView } from '../world/EnvironmentView.js';
import { cellKey } from '../world/DungeonValidation.js';
import { Models } from '../world/Models.js';
import { stoneTexture, Tiles } from '../world/Materials.js';

export class Renderer {
  constructor(canvas, { onContextLost, onContextRestored }) {
    this.canvas = canvas;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    } catch (error) {
      throw new RuntimeFailure('graphics-init', error);
    }
    // Three.js registered its own handlers first and rebuilds its GPU caches on restoration.
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.contextLost = true;
      onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      onContextRestored();
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.06, 40);
    this.camera.rotation.order = 'YXZ';
    this.geometry = new THREE.BoxGeometry();
    this.projected = new THREE.Vector3();
    this.stone = new THREE.MeshLambertMaterial({ map: stoneTexture('stone') });
    this.moss = new THREE.MeshLambertMaterial({ map: stoneTexture('moss') });
    this.flameMaterial = new THREE.MeshBasicMaterial({ color: '#ff8b34' });
    this.flameCore = new THREE.MeshBasicMaterial({ color: '#ffe3a0', toneMapped: false });
    this.flameEdge = new THREE.MeshBasicMaterial({ color: '#c85426', toneMapped: false });
    this.iron = new THREE.MeshLambertMaterial({ color: '#37323a' });
    this.portalMaterial = new THREE.MeshBasicMaterial({ color: '#56bfaa', transparent: true, opacity: 0.65 });
    this.models = new Models(this);
    this.viewWeapon = new ViewWeapon(this);
    this.environment = new EnvironmentView(this);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  get available() {
    return !this.contextLost && !this.renderer.getContext().isContextLost();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const scale = Math.min(0.8, 1120 / width, 760 / height);
    if (this.available) this.renderer.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  load(world, objects, enemies, level, devices, player) {
    if (!this.available) throw new RuntimeFailure('graphics-lost');
    const scene = new THREE.Scene();
    let view;
    try {
      view = this.buildLevel(scene, world, objects, enemies, level, devices);
      this.renderLevel(view, player, 0, null, 0);
      if (!this.available) throw new RuntimeFailure('graphics-lost');
    } catch (error) {
      this.disposeScene(scene);
      throw error;
    }
    return view;
  }

  commit(view) {
    const previous = this.view;
    this.view = view;
    if (previous) this.disposeScene(previous.scene);
  }

  disposeScene(scene) {
    scene.traverse(object => {
      if (object.isInstancedMesh) object.dispose();
    });
  }

  buildLevel(scene, world, objects, enemies, level, devices) {
    const fog = ['#100e13', '#101618', '#1c1217'][level - 1];
    scene.background = new THREE.Color(fog);
    scene.fog = new THREE.FogExp2(fog, 0.086 + level * 0.012);
    scene.add(new THREE.HemisphereLight('#b7badb', '#706052', 0.92));
    const directional = new THREE.DirectionalLight('#b6b9dc', 0.35);
    directional.position.set(-3, 7, 2);
    scene.add(directional);
    const { torches } = world;
    const chunks = new Map();
    function add(x, z, material, block) {
      const chunk = Math.floor(x / 12) + ':' + Math.floor(z / 12);
      if (!chunks.has(chunk)) chunks.set(chunk, new Map());
      const batches = chunks.get(chunk);
      if (!batches.has(material)) batches.set(material, []);
      batches.get(material).push(block);
    }

    world.tiles.forEach((row, z) => row.forEach((tile, x) => {
      const X = x + 0.5;
      const Z = z + 0.5;
      const index = cellKey(x, z);
      if (tile === Tiles.wall) {
        const visible = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .some(([dx, dz]) => world.tileAt(x + dx, z + dz) !== Tiles.wall);
        if (!visible) return;
        if (world.pillars?.has(index)) {
          const relief = this.environment.relief;
          add(x, z, relief, [X, 0.16, Z, 1, 0.32, 1, 0.8]);
          add(x, z, this.stone, [X, 1.24, Z, 0.91, 1.84, 0.91, 1.05]);
          add(x, z, relief, [X, 2.37, Z, 1, 0.46, 1, 0.72]);
          return;
        }
        for (let layer = 0; layer < 3; layer++) {
          const material = (x * 17 + z * 11 + layer * 7) % 13 < 3 ? this.moss : this.stone;
          add(x, z, material, [X, (layer + 0.5) * config.ceilingHeight / 3, Z,
            1, config.ceilingHeight / 3, 1, 1]);
        }
      } else {
        if (tile !== Tiles.lava) {
          const rise = world.elevationAt(X, Z);
          const style = this.environment.floorTint.get(world.floors?.get(index)) ?? this.stone;
          add(x, z, style, [X, (rise - 0.24) / 2, Z, 1, 0.24 + rise, 1,
            (x * 13 + z * 7) % 4 === 0 ? 0.87 : 0.78]);
        }
        add(x, z, this.stone, [X, config.ceilingHeight + 0.12, Z, 1, 0.24, 1, 0.68]);
      }
    }));
    for (const batches of chunks.values()) {
      for (const [material, blocks] of batches) this.batch(scene, torches, blocks, material);
    }
    const portal = new THREE.Group();
    portal.position.set(world.exit.x, 0, world.exit.z);
    portal.rotation.y = world.exit.rotation;
    this.block(portal, this.iron, -0.52, 0.96, 0, 0.18, 1.9, 0.28);
    this.block(portal, this.iron, 0.52, 0.96, 0, 0.18, 1.9, 0.28);
    this.block(portal, this.iron, 0, 1.94, 0, 1.2, 0.22, 0.28);
    this.block(portal, this.portalMaterial, 0, 0.93, 0, 0.84, 1.77, 0.03);
    scene.add(portal);

    this.batch(scene, torches, torches.map(({ x, z }) => [x, 1.43, z, 0.095, 0.37, 0.095, 1]), this.iron);
    this.batch(scene, torches, torches.map(({ x, z }) => [x, 1.61, z, 0.21, 0.08, 0.21, 1]), this.iron);
    this.batch(scene, torches, torches.map(({ x, z }) => [x, 1.72, z, 0.17, 0.19, 0.17, 1]), this.flameEdge);
    this.batch(scene, torches, torches.map(({ x, z }) => [x - 0.018, 1.8, z, 0.097, 0.23, 0.105, 1]), this.flameMaterial);
    this.batch(scene, torches, torches.map(({ x, z }) => [x + 0.014, 1.94, z, 0.053, 0.086, 0.047, 1]), this.flameCore);
    const torchLights = Array.from({length: 2}, () => {
      const light = new THREE.PointLight('#ff9a43', 3.6, 5.5, 1.7);
      scene.add(light);
      return light;
    });
    const models = this.models.build(scene, world, objects, enemies);
    const environment = this.environment.build(scene, world, devices);
    return { scene, world, objects, enemies, torchLights, models, environment };
  }

  block(parent, material, x, y, z, width, height, depth) {
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    parent.add(mesh);
    return mesh;
  }

  batch(scene, torches, blocks, material) {
    if (!blocks.length) return;
    const mesh = new THREE.InstancedMesh(this.geometry, material, blocks.length);
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    blocks.forEach(([x, y, z, width, height, depth, light], index) => {
      transform.position.set(x, y, z);
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      if (!torches) return;
      let warmth = 0;
      for (const torch of torches) {
        warmth = Math.max(warmth, (1 - Math.hypot(x - torch.x, z - torch.z) / 3.5) * 0.65);
      }
      mesh.setColorAt(index, color.setRGB(light * (1 + warmth), light * (1 + warmth * 0.3), light * (1 - warmth * 0.32)));
    });
    scene.add(mesh);
  }

  project(x, y, z) {
    const result = this.projected.set(x, y, z).project(this.camera);
    return result.z >= -1 && result.z <= 1 && Math.abs(result.x) < 1.1 && Math.abs(result.y) < 1.1
      ? result : null;
  }

  draw(player, time, combat = null, hazardTime = 0) {
    if (!this.available) throw new RuntimeFailure('graphics-lost');
    this.renderLevel(this.view, player, time, combat, hazardTime);
  }

  renderLevel(view, player, time, combat, hazardTime) {
    const { scene, world, torchLights } = view;
    this.camera.position.set(player.x, config.eyeHeight + player.height + (player.ground || 0) + (player.bob || 0), player.z);
    this.camera.rotation.set(player.pitch, player.yaw, 0);
    const near = world.torches.map(torch => ({ torch, distance: Math.hypot(torch.x - player.x, torch.z - player.z) }))
      .sort((a, b) => a.distance - b.distance);
    torchLights.forEach((light, index) => {
      const nearest = near[index];
      light.intensity = nearest ? 3.6 + Math.sin(time * 13 + nearest.torch.x) * 0.62 +
        Math.sin(time * 23 + nearest.torch.z) * 0.23 : 0;
      if (nearest) {
        light.position.set(nearest.torch.x, 1.8, nearest.torch.z);
        light.color.set(nearest.torch.color ?? '#ff9844');
      }
    });
    this.portalMaterial.opacity = 0.56 + Math.sin(time * 2.8) * 0.13;
    this.models.draw(view, time);
    this.environment.draw(view, player, time, hazardTime);
    this.renderer.render(scene, this.camera);
    if (combat) this.viewWeapon.draw(this.renderer, player, combat, this.camera.aspect);
  }
}
