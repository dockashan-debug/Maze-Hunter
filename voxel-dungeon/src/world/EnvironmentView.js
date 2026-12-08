import * as THREE from 'three';
import { seededRandom } from './Materials.js';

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
    this.relief = new THREE.MeshLambertMaterial({ color: '#918075' });
    this.plateMaterial = new THREE.MeshLambertMaterial({ color: '#6e5747' });
    this.spikeMaterial = new THREE.MeshLambertMaterial({ color: '#8b898f' });
    this.warning = new THREE.MeshBasicMaterial({ color: '#f9a443' });
    this.ember = new THREE.MeshBasicMaterial({ color: '#ff924c' });
    this.floorTint = new Map(Object.entries({
      carved: new THREE.MeshLambertMaterial({ map: renderer.stone.map, color: '#acaac0' }),
      bridge: new THREE.MeshLambertMaterial({ map: renderer.stone.map, color: '#aaa1a0' }),
      vault: new THREE.MeshLambertMaterial({ map: renderer.stone.map, color: '#d0a46a' }),
      weathered: new THREE.MeshLambertMaterial({ map: renderer.moss.map, color: '#b2afaa' }),
    }));
    this.particleTransform = new THREE.Object3D();
  }

  load(world, devices) {
    const { renderer } = this;
    this.world = world;
    this.devices = devices.map(device => {
      const group = new THREE.Group();
      group.position.set(device.x, world.elevationAt(device.x, device.z), device.z);
      renderer.scene.add(group);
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
          renderer.block(effect, material, x, 0.258, z, 0.062, 0.085, 0.062);
        }
      }
      return { device, base, effect, signal };
    });

    const lavaBlocks = (world.lava ?? []).map(({ x, z }) => [x, -0.18, z, 1, 0.10, 1, 1]);
    renderer.batch(lavaBlocks, this.lava, false);
    renderer.batch((world.props ?? []).map(({ x, y, z, w, h, d }) => [x, y, z, w, h, d, 1]), this.relief);
    this.lavaLight = new THREE.PointLight('#ff5c23', 0, 7, 1.5);
    renderer.scene.add(this.lavaLight);

    const sources = world.torches.map(point => ({ ...point, y: 1.74, lava: false }));
    (world.lava ?? []).filter((_, index) => index % 5 === 0)
      .forEach(point => sources.push({ ...point, y: -0.1, lava: true }));
    this.sources = sources;
    this.particles = new THREE.InstancedMesh(renderer.geometry, this.ember, 32);
    this.particles.frustumCulled = false;
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particles.count = 0;
    renderer.scene.add(this.particles);
  }

  draw(player, time) {
    this.lava.map.offset.set(time * 0.085 % 1, time * 0.042 % 1);
    this.lava.emissiveIntensity = 1.05 + Math.sin(time * 3.2) * 0.22;
    let nearestLava;
    let lavaDist = 7;
    for (const point of this.world.lava ?? []) {
      const distance = Math.hypot(point.x - player.x, point.z - player.z);
      if (distance < lavaDist) {
        nearestLava = point;
        lavaDist = distance;
      }
    }
    this.lavaLight.intensity = nearestLava ? 3.6 + Math.sin(time * 4.2) * 0.7 : 0;
    if (nearestLava) this.lavaLight.position.set(nearestLava.x, 0.5, nearestLava.z);

    const transform = this.particleTransform;
    let count = 0;
    const emit = (x, y, z, size) => {
      if (count >= 32) return;
      transform.position.set(x, y, z);
      transform.scale.setScalar(size);
      transform.updateMatrix();
      this.particles.setMatrixAt(count++, transform.matrix);
    };

    for (const { device, base, effect, signal } of this.devices) {
      const { kind, stage, progress } = device;
      signal.visible = stage === 'warning' && Math.sin(progress * 19) > -0.25;
      base.visible = stage !== 'disabled';
      effect.visible = stage === 'active';
      if (kind === 'plate') {
        effect.visible = true;
        effect.position.y = stage === 'active' ? -0.025 : 0;
      } else if (kind === 'falling') {
        effect.visible = stage === 'warning' || stage === 'active';
        effect.position.y = stage === 'warning' ? 2.32 : 2.32 - 2 * Math.min(1, (progress / 0.48) ** 2);
        if (effect.visible && Math.hypot(device.x - player.x, device.z - player.z) < 8) {
          for (let i = 0; i < 5; i++) {
            const t = (time * 1.7 + i * 0.21) % 1;
            emit(device.x + Math.sin(i * 2.7) * 0.27, effect.position.y - t * 0.7,
              device.z + Math.cos(i * 2.7) * 0.27, 0.027 * (1.1 - t));
          }
        }
      } else if (effect.visible) {
        const ramp = Math.min(1, progress * 8, (1 - progress) * 9);
        effect.scale.y = ramp * (kind === 'vent' ? 2.8 + Math.sin(time * 20) * 0.35 : 1);
      }
    }

    for (const [index, point] of this.sources.entries()) {
      if (count >= 32) break;
      if (Math.hypot(point.x - player.x, point.z - player.z) > 9) continue;
      const t = (time * (point.lava ? 0.52 : 0.85) + index * 0.71) % 1;
      emit(point.x + Math.sin(t * 4 + index) * 0.2, point.y + t * 0.65,
        point.z + Math.cos(t * 5 + index) * 0.15, 0.032 * (1 - t));
    }
    this.particles.count = count;
    this.particles.instanceMatrix.needsUpdate = true;
  }
}
