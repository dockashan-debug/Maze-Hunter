import * as THREE from 'three';
import { RuntimeFailure } from './RuntimeFailure.js';
import { config } from '../config.js';
import { ViewWeapon } from '../world/WeaponModels.js';
import { EnvironmentView } from '../world/EnvironmentView.js';
import { cellKey, neighbors } from '../world/DungeonValidation.js';
import { depthLighting, roomTintsFor } from '../world/DungeonArt.js';
import { Models } from '../world/Models.js';
import { metalTexture, portalTexture, stoneTexture, Tiles, woodTexture } from '../world/Materials.js';
import { nearbyTorches } from '../world/TorchLighting.js';

const neutralTint = [1, 1, 1];
const wallCourseLight = [0.86, 1.05, 0.91];
const flameShapes = [
  [0, 1.732, 0.158, 0.142, 0.158],
  [-0.017, 1.83, 0.108, 0.173, 0.11],
  [0.006, 1.935, 0.058, 0.11, 0.055],
];

export class Renderer {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    } catch (error) {
      throw new RuntimeFailure('graphics-init', error);
    }
    try {
      this.initialize(callbacks);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  initialize({ onContextLost, onContextRestored, onResize }) {
    this.events = new AbortController();
    const options = { signal: this.events.signal };
    const canvas = this.canvas;
    this.motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motionPreference.addEventListener('change', () => onResize?.(), options);
    // Three.js registered its own handlers first and rebuilds its GPU caches on restoration.
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.contextLost = true;
      onContextLost();
    }, options);
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      onContextRestored();
    }, options);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.06, 40);
    this.camera.rotation.order = 'YXZ';
    this.geometry = new THREE.BoxGeometry();
    this.projected = new THREE.Vector3();
    this.flameTransform = new THREE.Object3D();
    this.stone = new THREE.MeshLambertMaterial({ map: stoneTexture('stone') });
    this.moss = new THREE.MeshLambertMaterial({ map: stoneTexture('moss') });
    this.floor = new THREE.MeshLambertMaterial({ map: stoneTexture('slab') });
    this.woodPattern = woodTexture();
    this.torchFill = new THREE.Color('#ffd1a0');
    this.flameMaterial = new THREE.MeshBasicMaterial({ color: '#ffac4b' });
    this.flameCore = new THREE.MeshBasicMaterial({ color: '#ffe9b9', toneMapped: false });
    this.flameEdge = new THREE.MeshBasicMaterial({ color: '#df652a', toneMapped: false });
    this.iron = new THREE.MeshLambertMaterial({ color: '#514c5a', map: metalTexture() });
    this.portalMaterial = new THREE.MeshBasicMaterial({ map: portalTexture(), transparent: true, depthWrite: false, opacity: 0.74 });
    this.models = new Models(this);
    this.viewWeapon = new ViewWeapon(this);
    this.environment = new EnvironmentView(this);
    this.resize();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.resize()) onResize?.();
    });
    this.resizeObserver.observe(canvas);
  }

  get available() {
    return !this.disposed && !this.contextLost && !this.renderer.getContext().isContextLost();
  }

  get reducedMotion() {
    return this.motionPreference.matches;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (this.disposed || !width || !height) return false;
    const scale = Math.min(0.8, 1120 / width, 760 / height);
    const bufferWidth = Math.max(1, Math.round(width * scale));
    const bufferHeight = Math.max(1, Math.round(height * scale));
    const aspect = width / height;
    const sizeChanged = this.canvas.width !== bufferWidth || this.canvas.height !== bufferHeight;
    if (!sizeChanged && this.camera.aspect === aspect) return false;
    if (sizeChanged && this.available) this.renderer.setSize(bufferWidth, bufferHeight, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    return true;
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

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.events?.abort();
    this.resizeObserver?.disconnect();
    if (this.view) this.disposeScene(this.view.scene);
    this.view = null;
    this.models?.dispose();
    this.environment?.dispose();
    this.viewWeapon?.dispose();
    this.geometry?.dispose();
    this.woodPattern?.dispose();
    for (const material of [this.stone, this.moss, this.floor, this.flameMaterial, this.flameCore,
      this.flameEdge, this.iron, this.portalMaterial]) {
      material?.map?.dispose();
      material?.dispose();
    }
    this.renderer.dispose();
  }

  buildLevel(scene, world, objects, enemies, level, devices) {
    const { fog, density, sky, bounce } = depthLighting[level - 1];
    scene.background = new THREE.Color(fog);
    scene.fog = new THREE.FogExp2(fog, density);
    scene.add(new THREE.HemisphereLight(sky, bounce, 1.06));
    const directional = new THREE.DirectionalLight('#b5c0db', 0.33);
    directional.position.set(-3, 7, 2);
    scene.add(directional);
    const { torches } = world;
    const chunks = new Map();
    const tints = roomTintsFor(world);
    function add(x, z, material, block) {
      const chunk = Math.floor(x / 12) + ':' + Math.floor(z / 12);
      if (!chunks.has(chunk)) chunks.set(chunk, new Map());
      const batches = chunks.get(chunk);
      if (!batches.has(material)) batches.set(material, []);
      batches.get(material).push([...block, tints.get(cellKey(x, z))]);
    }

    world.tiles.forEach((row, z) => row.forEach((tile, x) => {
      const X = x + 0.5;
      const Z = z + 0.5;
      const index = cellKey(x, z);
      const variation = 0.86 + ((x * 29 + z * 17 + x * z * 3) % 19) * 0.015;
      if (tile === Tiles.wall) {
        const visible = neighbors.some(([dx, dz]) => world.tileAt(x + dx, z + dz) !== Tiles.wall);
        if (!visible) return;
        if (world.pillars?.has(index)) {
          const relief = this.environment.relief;
          add(x, z, relief, [X, 0.16, Z, 1, 0.32, 1, 0.9]);
          add(x, z, this.stone, [X, 1.24, Z, 0.91, 1.84, 0.91, 1.05]);
          add(x, z, relief, [X, 2.37, Z, 1, 0.46, 1, 0.82]);
          return;
        }
        for (let layer = 0; layer < 3; layer++) {
          const material = (x * 17 + z * 11 + layer * 7) % 13 < 3 ? this.moss : this.stone;
          add(x, z, material, [X, (layer + 0.5) * config.ceilingHeight / 3, Z,
            1, config.ceilingHeight / 3, 1, variation * wallCourseLight[layer]]);
        }
      } else {
        if (tile !== Tiles.lava) {
          const rise = world.elevationAt(X, Z);
          const style = this.environment.floorTint.get(world.floors?.get(index)) ?? this.floor;
          const edge = neighbors.some(([dx, dz]) => world.tileAt(x + dx, z + dz) === Tiles.wall);
          add(x, z, style, [X, (rise - 0.24) / 2, Z, 1, 0.24 + rise, 1, variation * (edge ? 0.68 : 0.89)]);
        }
        add(x, z, this.floor, [X, config.ceilingHeight + 0.12, Z, 1, 0.24, 1, variation * 0.55]);
      }
    }));
    for (const room of world.rooms ?? []) {
      if (room.type !== 'ancient hall') continue;
      for (const z of [room.z - 2, room.z + 2]) {
        for (let x = room.minX; x <= room.maxX; x++) {
          if (world.tileAt(x, z) !== Tiles.floor) continue;
          add(x, z, this.floor, [x + 0.5, config.ceilingHeight - 0.06, z + 0.5, 0.98, 0.14, 0.31, 0.73]);
        }
      }
    }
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

    this.batch(scene, torches, torches.flatMap(({ x, z }) => [
      [x, 1.43, z, 0.115, 0.39, 0.115, 0.85],
      [x, 1.63, z, 0.26, 0.10, 0.26, 1.14],
      [x, 1.57, z, 0.175, 0.08, 0.175, 0.92],
    ]), this.iron);
    const flameMeshes = flameShapes.map(([offset, y, w, h, d], layer) => {
      const material = [this.flameEdge, this.flameMaterial, this.flameCore][layer];
      const mesh = this.batch(scene, torches, torches.map(({ x, z }) => [x + offset, y, z, w, h, d, 1]), material);
      mesh?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return mesh;
    });
    const flameIndices = new Map(torches.map((torch, index) => [torch, index]));
    const torchLights = Array.from({length: 2}, () => {
      const light = new THREE.PointLight('#ffb46f', 4.05, 6.5, 1.62);
      scene.add(light);
      return light;
    });
    const models = this.models.build(scene, world, objects, enemies);
    const environment = this.environment.build(scene, world, devices);
    return { scene, world, objects, enemies, torchLights, models, environment,
      flameMeshes, flameIndices, animatedFlames: [] };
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
    blocks.forEach(([x, y, z, width, height, depth, light, tint = neutralTint], index) => {
      transform.position.set(x, y, z);
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      if (!torches) return;
      let warmth = 0;
      for (const torch of torches) {
        warmth = Math.max(warmth, (1 - Math.hypot(x - torch.x, z - torch.z) / 3.5) * 0.65);
      }
      mesh.setColorAt(index, color.setRGB(light * tint[0] * (1 + warmth), light * tint[1] * (1 + warmth * 0.3), light * tint[2] * (1 - warmth * 0.32)));
    });
    scene.add(mesh);
    return mesh;
  }

  animateFlames(view, lights, time) {
    if (view.flameTime === time && view.animatedFlames === lights) return;
    for (const old of view.animatedFlames) {
      if (old && !lights.includes(old)) this.poseFlame(view, old, 0);
    }
    for (const torch of lights) {
      if (torch) this.poseFlame(view, torch, time);
    }
    view.animatedFlames = lights;
    view.flameTime = time;
  }

  poseFlame({ flameMeshes, flameIndices }, torch, time) {
    const index = flameIndices.get(torch);
    const sway = time ? Math.sin(time * 12 + torch.x * 1.5) : 0;
    const rise = time ? Math.sin(time * 17 + torch.z * 1.3) : 0;
    const transform = this.flameTransform;
    for (let layer = 0; layer < flameMeshes.length; layer++) {
      const mesh = flameMeshes[layer];
      const [offset, y, w, h, d] = flameShapes[layer];
      const tip = layer / 2;
      transform.position.set(torch.x + offset + sway * 0.024 * tip, y + rise * 0.035 * tip, torch.z);
      transform.scale.set(w * (1 - rise * 0.08), h * (1 + rise * 0.14), d);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  project(x, y, z) {
    const result = this.projected.set(x, y, z).project(this.camera);
    return result.z >= -1 && result.z <= 1 && Math.abs(result.x) < 1.1 && Math.abs(result.y) < 1.1
      ? result : null;
  }

  draw(player, time, combat = null, hazardTime = 0, effects) {
    if (!this.available) throw new RuntimeFailure('graphics-lost');
    this.renderLevel(this.view, player, time, combat, hazardTime, effects);
  }

  renderLevel(view, player, time, combat, hazardTime, effects) {
    const { scene, world, torchLights, enemies } = view;
    const reduced = this.reducedMotion;
    const animationTime = effects?.time ?? time;
    const bob = reduced ? 0 : (player.bob || 0);
    this.camera.position.set(player.x, config.eyeHeight + player.height + (player.ground || 0) + bob, player.z);
    this.camera.rotation.set(player.pitch, player.yaw, 0);
    const { lights } = nearbyTorches(world, player.x, player.z);
    torchLights.forEach((light, index) => {
      const nearest = lights[index];
      const flicker = nearest && !reduced ? Math.sin(animationTime * 13 + nearest.x) * 0.48 +
        Math.sin(animationTime * 23 + nearest.z) * 0.17 : 0;
      light.intensity = nearest ? 4.05 + flicker : 0;
      if (nearest && light.userData.fixture !== nearest) {
        light.userData.fixture = nearest;
        light.position.set(nearest.x, 1.82, nearest.z);
        light.color.set(nearest.color ?? '#ff9844').lerp(this.torchFill, 0.34);
      }
    });
    this.animateFlames(view, lights, reduced ? 0 : animationTime);
    const portalReady = !world.isSolid(world.door.x, world.door.z) && !enemies.some(enemy => enemy.guardian && enemy.health);
    this.portalMaterial.opacity = (portalReady ? 0.82 : 0.59) + (reduced ? 0 : Math.sin(animationTime * 2.8) * 0.055);
    this.models.draw(view, animationTime, reduced);
    this.environment.draw(view, player, animationTime, hazardTime, portalReady, effects, reduced);
    this.renderer.render(scene, this.camera);
    if (combat) this.viewWeapon.draw(this.renderer, player, combat, this.camera.aspect, animationTime, reduced);
  }
}
