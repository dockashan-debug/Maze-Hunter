import * as THREE from 'three';
import { fallingImpactProgress, hazardTip } from '../gameplay/Hazards.js';
import { seededRandom, stoneTexture } from './Materials.js';
import { ambientLimit, burstLimit } from './VisualEffects.js';

function lavaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const random = seededRandom(73091);
  for (let z = 0; z < 32; z++) {
    for (let x = 0; x < 32; x++) {
      const vein = Math.sin(x * Math.PI / 8 + Math.sin(z * Math.PI / 8) * 0.8) +
        Math.cos((x - z) * Math.PI / 16) + random() * 0.46;
      ctx.fillStyle = vein > 1.15 ? '#ffc06b' : vein > 0.5 ? '#ed681e' :
        vein > -0.48 ? '#ba3516' : '#661917';
      ctx.fillRect(x, z, 1, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export class EnvironmentView {
  constructor(renderer) {
    this.renderer = renderer;
    const texture = lavaTexture();
    this.lava = new THREE.MeshLambertMaterial({
      map: texture, emissiveMap: texture, emissive: '#ff7a2a', emissiveIntensity: 1.17,
    });
    this.lava.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vec4 lavaPosition = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          lavaPosition = instanceMatrix * lavaPosition;
        #endif
        vec2 lavaUV = (modelMatrix * lavaPosition).xz * 0.43;
        vMapUv = (mapTransform * vec3(lavaUV, 1.0)).xy;
        vEmissiveMapUv = (emissiveMapTransform * vec3(lavaUV, 1.0)).xy;
      `);
    };
    this.relief = new THREE.MeshLambertMaterial({ color: '#b2a595', map: renderer.stone.map });
    this.carvedPattern = stoneTexture('carved');
    this.plateMaterial = new THREE.MeshLambertMaterial({ color: '#6e5747' });
    this.spikeMaterial = new THREE.MeshLambertMaterial({ color: '#8b898f' });
    this.warning = new THREE.MeshBasicMaterial({ color: '#f9a443' });
    this.danger = new THREE.MeshBasicMaterial({ color: '#e65839' });
    this.ember = new THREE.MeshBasicMaterial({ color: '#ff924c' });
    this.particleMaterial = new THREE.MeshBasicMaterial();
    this.particleColor = new THREE.Color();
    this.floorTint = new Map(Object.entries({
      carved: new THREE.MeshLambertMaterial({ map: this.carvedPattern, color: '#bac2bc' }),
      bridge: new THREE.MeshLambertMaterial({ map: renderer.floor.map, color: '#c2b39e' }),
      vault: new THREE.MeshLambertMaterial({ map: this.carvedPattern, color: '#ccb084' }),
      weathered: new THREE.MeshLambertMaterial({ map: renderer.floor.map, color: '#a8a49a' }),
    }));
    this.particleTransform = new THREE.Object3D();
  }

  dispose() {
    this.lava.map.dispose();
    this.carvedPattern.dispose();
    for (const material of [this.lava, this.relief, this.plateMaterial, this.spikeMaterial,
      this.warning, this.danger, this.ember, this.particleMaterial, ...this.floorTint.values()]) material.dispose();
  }

  build(scene, world, devices) {
    const { renderer } = this;
    const deviceModels = devices.map(device => {
      const group = new THREE.Group();
      group.position.set(device.x, world.elevationAt(device.x, device.z), device.z);
      scene.add(group);
      const base = renderer.block(group, this.plateMaterial, 0, 0.018, 0, 0.9, 0.037, 0.9);
      const effect = new THREE.Group();
      group.add(effect);
      const signal = renderer.block(group, this.warning, 0, 0.046, 0, 0.77, 0.016, 0.77);

      if (device.kind === 'plate') {
        renderer.block(effect, this.plateMaterial, 0, 0.039, 0, 0.74, 0.046, 0.74);
        for (const x of [-0.28, 0.28]) renderer.block(effect, this.spikeMaterial, x, 0.067, 0, 0.085, 0.016, 0.63);
      } else if (device.kind === 'falling') {
        base.scale.set(0.62, 0.09, 0.62);
        base.position.y = 2.57;
        renderer.block(effect, this.relief, 0, 0, 0, 0.65, 0.52, 0.58);
        renderer.block(effect, this.relief, -0.24, 0.06, 0.18, 0.29, 0.33, 0.25);
      } else {
        for (const [x, z] of [[0, 0], [-0.24, -0.24], [-0.24, 0.24], [0.24, -0.24], [0.24, 0.24]]) {
          renderer.block(group, renderer.iron, x, 0.05, z, 0.17, 0.035, 0.17);
          const material = device.kind === 'vent' ? this.ember : this.spikeMaterial;
          renderer.block(effect, material, x, 0.11, z, 0.112, 0.22, 0.112);
          renderer.block(effect, material, x, hazardTip.center, z, 0.062, hazardTip.height, 0.062);
        }
      }
      return { device, base, effect, signal };
    });

    const lavaBlocks = (world.lava ?? []).map(({ x, z }) => [x, -0.18, z, 1, 0.10, 1, 1]);
    renderer.batch(scene, null, lavaBlocks, this.lava);
    const stonework = [];
    for (const { x, y, z, w, h, d } of world.props ?? []) {
      stonework.push([x, y, z, w, h, d, 1]);
      // Crown existing wall reliefs with a shallow lintel using the same batch.
      if (y === 1 && Math.min(w, d) <= 0.12) {
        stonework.push([x, y + h * 0.46, z, w * 1.12, 0.07, d * 1.12, 1.2]);
      }
    }
    renderer.batch(scene, world.torches, stonework, this.relief);
    const lavaLight = new THREE.PointLight('#ff5c23', 0, 7, 1.5);
    scene.add(lavaLight);

    const sources = world.torches.map(point => ({ ...point, y: 1.74, lava: false }));
    (world.lava ?? []).filter((_, index) => index % 5 === 0)
      .forEach(point => sources.push({ ...point, y: -0.1, lava: true }));
    const particles = new THREE.InstancedMesh(renderer.geometry, this.particleMaterial, ambientLimit + burstLimit);
    particles.frustumCulled = false;
    particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    particles.setColorAt(ambientLimit + burstLimit - 1, this.particleColor);
    particles.instanceColor.setUsage(THREE.DynamicDrawUsage);
    particles.count = 0;
    scene.add(particles);
    const { x, z, rotation } = world.exit;
    const portal = { x, z, sin: Math.sin(rotation), cos: Math.cos(rotation) };
    return { deviceModels, sources, particles, lavaLight, portal, ambientCount: 0, eventCount: 0 };
  }

  draw({ world, environment }, player, time, hazardTime, portalReady, effects, reducedMotion) {
    const { deviceModels, sources, particles, lavaLight, portal } = environment;
    const flow = reducedMotion ? 0 : hazardTime;
    this.lava.map.offset.set(flow * 0.085 % 1, flow * 0.042 % 1);
    this.lava.emissiveIntensity = 1.05 + Math.sin(flow * 3.2) * 0.16;
    this.ember.color.set('#ff924c').multiplyScalar(1 + Math.sin(flow * 9.7) * 0.1);
    let nearestLava;
    let lavaDist = 7;
    for (const point of world.lava ?? []) {
      const distance = Math.hypot(point.x - player.x, point.z - player.z);
      if (distance < lavaDist) {
        nearestLava = point;
        lavaDist = distance;
      }
    }
    lavaLight.intensity = nearestLava ? 3.6 + Math.sin(flow * 4.2) * 0.56 : 0;
    if (nearestLava) lavaLight.position.set(nearestLava.x, 0.5, nearestLava.z);

    const transform = this.particleTransform;
    let count = 0;
    const emit = (x, y, z, size, color) => {
      transform.position.set(x, y, z);
      transform.scale.setScalar(size);
      transform.updateMatrix();
      particles.setMatrixAt(count, transform.matrix);
      particles.setColorAt(count++, this.particleColor.set(color));
    };

    for (const { device, base, effect, signal } of deviceModels) {
      const { kind, stage, progress, dangerous, effectScale, effectY } = device;
      signal.visible = stage === 'warning' || dangerous;
      signal.material = dangerous ? this.danger : this.warning;
      signal.scale.x = signal.scale.z = stage === 'warning' && !reducedMotion ? 0.72 + Math.sin(progress * 12) * 0.04 : 0.77;
      base.visible = stage !== 'disabled';
      if (kind === 'plate') {
        effect.visible = true;
        effect.position.y = stage === 'active' ? -0.025 : 0;
      } else if (kind === 'falling') {
        effect.visible = stage === 'warning' || stage === 'active';
        effect.position.y = effectY;
        if (!reducedMotion && effect.visible && Math.hypot(device.x - player.x, device.z - player.z) < 8) {
          this.stoneDust(device, effect.position.y, hazardTime, emit, ambientLimit - count);
        }
      } else {
        effect.visible = effectScale > 0;
        effect.scale.y = effectScale;
      }
    }

    if (!reducedMotion) {
      if (portalReady && Math.hypot(portal.x - player.x, portal.z - player.z) < 9) {
        for (let i = 0; i < 8 && count < ambientLimit; i++) {
          const age = (time * 0.68 + i * 0.17) % 1;
          const side = Math.sin(time * 2.1 + i * 2.4) * 0.37;
          emit(portal.x + side * portal.cos + 0.13 * portal.sin, 0.2 + age * 1.65,
            portal.z - side * portal.sin + 0.13 * portal.cos, 0.02 + Math.sin(age * Math.PI) * 0.023, '#8ee0d1');
        }
      }
      for (let index = 0; index < sources.length && count < ambientLimit; index++) {
        const point = sources[index];
        if ((point.x - player.x) ** 2 + (point.z - player.z) ** 2 > 81) continue;
        const t = ((point.lava ? hazardTime * 0.52 : time * 0.85) + index * 0.71) % 1;
        emit(point.x + Math.sin(t * 4 + index) * 0.2, point.y + t * (point.lava ? 0.46 : 0.65),
          point.z + Math.cos(t * 5 + index) * 0.15, 0.032 * (1 - t), point.lava ? '#ef7742' : '#ffb465');
      }
    }
    environment.ambientCount = count;
    if (!reducedMotion) effects?.drawParticles(emit);
    environment.eventCount = count - environment.ambientCount;
    const wasVisible = particles.count > 0;
    particles.count = count;
    particles.visible = count > 0;
    if (count > 0 || wasVisible) {
      particles.instanceMatrix.needsUpdate = true;
      particles.instanceColor.needsUpdate = true;
    }
  }

  stoneDust(device, y, time, emit, remaining) {
    const { x, z, progress, dangerous } = device;
    if (dangerous) {
      const t = (progress - fallingImpactProgress) / (1 - fallingImpactProgress);
      for (let i = 0; i < Math.min(10, remaining); i++) {
        const angle = i * 2.4;
        const radius = 0.22 + t * 0.57;
        emit(x + Math.sin(angle) * radius, 0.06 + Math.sin(t * Math.PI) * (0.16 + i * 0.012),
          z + Math.cos(angle) * radius, 0.064 * (1 - t), '#b7997f');
      }
      return;
    }
    for (let i = 0; i < Math.min(5, remaining); i++) {
      const t = (time * 1.7 + i * 0.21) % 1;
      emit(x + Math.sin(i * 2.7) * 0.27, y - t * 0.7,
        z + Math.cos(i * 2.7) * 0.27, 0.033 * (1.1 - t), '#bfa58a');
    }
  }
}
