/**
 * Water rendering: lakes (animated ripple shader), rivers (flowing ribbons),
 * and waterfalls (scrolling sheets + mist). All meshes are static; motion is
 * shader-driven (cheap on mobile).
 */
import * as THREE from 'three';
import { LAKES, RIVERS, WATERFALLS } from './WorldData';
import { getTerrainNoiseTexture } from './TerrainMaterial';

const VERT = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vUvW;
  uniform float uTime;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // gentle surface undulation
    wp.y += sin(wp.x * 0.16 + uTime * 1.1) * 0.05
          + cos(wp.z * 0.13 - uTime * 0.9) * 0.05;
    vWorld = wp.xyz;
    vUvW = uv;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorld;
  varying vec2 vUvW;
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uSunDir;
  uniform vec3 uSkyColor;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform float uFlow;        // 0 = still, 1 = river (uv.y scrolls)
  uniform float uAlpha;

  void main() {
    vec2 baseUV = vWorld.xz * 0.055;
    float scroll = uTime * (0.05 + uFlow * 0.55);
    vec2 uv1 = baseUV + vec2(scroll * 0.6, scroll * 0.42);
    vec2 uv2 = baseUV * 1.7 - vec2(scroll * 0.4, scroll * 0.75) + vec2(0.37, 0.11);

    float n1 = texture2D(uNoise, uv1).r;
    float n2 = texture2D(uNoise, uv2).g;
    // slope from noise difference → fake normal
    float hgt = n1 * 0.65 + n2 * 0.35;
    float e = 0.02;
    float hx = texture2D(uNoise, uv1 + vec2(e, 0.0)).r - n1;
    float hz = texture2D(uNoise, uv2 + vec2(0.0, e)).g - n2;
    vec3 normal = normalize(vec3(-hx * 5.0, 1.0, -hz * 5.0));

    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 2.6);
    vec3 water = mix(uShallow, uDeep, clamp(hgt * 1.4, 0.0, 1.0));
    vec3 col = mix(water, uSkyColor, fresnel * 0.75);

    // sun sparkle
    vec3 halfDir = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(normal, halfDir), 0.0), 140.0) * 1.6;
    col += vec3(1.0, 0.96, 0.85) * spec;

    // subtle caustic-ish streaks
    float streak = smoothstep(0.62, 0.78, n2) * 0.16;
    col += streak * vec3(0.6, 0.85, 0.8);

    float alpha = uAlpha + fresnel * 0.12;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FALL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FALL_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vWorld;
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uTint;

  void main() {
    // downward scrolling sheets
    vec2 uvA = vec2(vUv.x * 2.0, vUv.y * 2.2 + uTime * 1.35);
    vec2 uvB = vec2(vUv.x * 3.4 + 0.5, vUv.y * 3.1 + uTime * 2.1);
    float nA = texture2D(uNoise, uvA).a;
    float nB = texture2D(uNoise, uvB).r;
    float water = nA * 0.6 + nB * 0.55;

    // foam grows toward the bottom
    float foam = smoothstep(0.45, 0.95, water + (1.0 - vUv.y) * 0.55);
    vec3 col = mix(uTint, vec3(0.97, 0.99, 1.0), foam);

    // fade at the sides
    float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    float topFade = smoothstep(1.0, 0.92, vUv.y);
    float alpha = (0.55 + foam * 0.45) * edge * topFade;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makeWaterMaterial(flow: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: getTerrainNoiseTexture() },
      uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
      uSkyColor: { value: new THREE.Color(0x9fd4e8) },
      uDeep: { value: new THREE.Color(0x0e4a58) },
      uShallow: { value: new THREE.Color(0x2f8f8a) },
      uFlow: { value: flow },
      uAlpha: { value: 0.86 },
    },
  });
}

export class WaterSystem {
  private materials: THREE.ShaderMaterial[] = [];
  private fallMaterials: THREE.ShaderMaterial[] = [];
  private mistSprites: THREE.Sprite[] = [];
  group = new THREE.Group();

  constructor(private sunDir: THREE.Vector3) {}

  build(): void {
    this.group.name = 'water';

    // --- lakes ---
    for (const lake of LAKES) {
      const mat = makeWaterMaterial(0);
      this.tint(mat);
      this.materials.push(mat);
      const geo = new THREE.CircleGeometry(lake.radius + 5, 56);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(lake.x, lake.level + 0.06, lake.z);
      mesh.renderOrder = 5;
      mesh.name = `lake_${lake.id}`;
      this.group.add(mesh);

      // shoreline foam ring
      const foamMat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: `
          precision highp float;
          varying vec3 vWorld; varying vec2 vUvW;
          uniform float uTime; uniform sampler2D uNoise;
          void main() {
            vec2 uv = vWorld.xz * 0.09;
            float n = texture2D(uNoise, uv + vec2(uTime * 0.03, -uTime * 0.02)).a;
            float ring = smoothstep(0.0, 0.35, vUvW.y) * smoothstep(1.0, 0.55, vUvW.y);
            float a = ring * smoothstep(0.4, 0.75, n) * 0.5;
            gl_FragColor = vec4(0.95, 0.98, 1.0, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uNoise: { value: getTerrainNoiseTexture() } },
      });
      this.materials.push(foamMat as unknown as THREE.ShaderMaterial);
      const foamGeo = new THREE.RingGeometry(lake.radius - 6, lake.radius + 5, 56, 1);
      const foam = new THREE.Mesh(foamGeo, foamMat);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(lake.x, lake.level + 0.1, lake.z);
      foam.renderOrder = 6;
      this.group.add(foam);
    }

    // --- rivers ---
    for (const river of RIVERS) {
      const mat = makeWaterMaterial(1);
      this.tint(mat);
      this.materials.push(mat);

      const pts = river.points;
      const SUB = 7;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let dist = 0;
      let row = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        const dirX = (b.x - a.x) / (segLen || 1);
        const dirZ = (b.z - a.z) / (segLen || 1);
        const nx = -dirZ, nz = dirX;
        for (let s = 0; s <= SUB; s++) {
          if (i > 0 && s === 0) continue; // skip duplicate joint row
          const t = s / SUB;
          const x = a.x + (b.x - a.x) * t;
          const z = a.z + (b.z - a.z) * t;
          const y = a.y + (b.y - a.y) * t + 0.08;
          const w = river.width * 0.5;
          positions.push(x + nx * w, y, z + nz * w);
          positions.push(x - nx * w, y, z - nz * w);
          const v = dist + segLen * t;
          uvs.push(0, v * 0.08, 1, v * 0.08);
          if (row > 0) {
            const base = row * 2;
            indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
          }
          row++;
        }
        dist += segLen;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 5;
      mesh.name = `river_${river.id}`;
      // rivers use uv.y as distance — adjust material scroll via uFlow only (already set)
      this.group.add(mesh);
    }

    // --- waterfalls ---
    const mistTex = this.makeMistTexture();
    for (const fall of WATERFALLS) {
      const height = fall.topY - fall.bottomY;
      const fmat = new THREE.ShaderMaterial({
        vertexShader: FALL_VERT,
        fragmentShader: FALL_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uNoise: { value: getTerrainNoiseTexture() },
          uTint: { value: new THREE.Color(0x6fc3cf) },
        },
      });
      this.fallMaterials.push(fmat);
      const geo = new THREE.PlaneGeometry(fall.width, height, 6, 12);
      const mesh = new THREE.Mesh(geo, fmat);
      mesh.position.set(fall.x, fall.bottomY + height / 2, fall.z);
      mesh.rotation.y = fall.yaw;
      mesh.renderOrder = 7;
      mesh.name = `fall_${fall.id}`;
      this.group.add(mesh);

      // second sheet, slightly offset, for depth
      const mesh2 = new THREE.Mesh(geo, fmat);
      mesh2.position.set(
        fall.x + Math.sin(fall.yaw) * 0.5,
        fall.bottomY + height / 2,
        fall.z + Math.cos(fall.yaw) * 0.5
      );
      mesh2.rotation.y = fall.yaw;
      mesh2.scale.set(0.8, 1, 1);
      mesh2.renderOrder = 7;
      this.group.add(mesh2);

      // foam pool at the base
      const poolMat = makeWaterMaterial(1);
      this.tint(poolMat);
      poolMat.uniforms.uAlpha.value = 0.9;
      this.materials.push(poolMat);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(fall.width * 1.15, 24), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(fall.x, fall.bottomY + 0.1, fall.z);
      pool.renderOrder = 6;
      this.group.add(pool);

      // mist sprites
      for (let i = 0; i < 6; i++) {
        const sm = new THREE.SpriteMaterial({
          map: mistTex,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          color: 0xeaf6fa,
        });
        const sprite = new THREE.Sprite(sm);
        sprite.position.set(
          fall.x + (Math.random() - 0.5) * fall.width,
          fall.bottomY + 0.8 + Math.random() * 1.6,
          fall.z + (Math.random() - 0.5) * fall.width * 0.6
        );
        const s = 2.4 + Math.random() * 2.6;
        sprite.scale.set(s, s * 0.7, 1);
        sprite.renderOrder = 8;
        sprite.userData.phase = Math.random() * Math.PI * 2;
        sprite.userData.baseY = sprite.position.y;
        this.mistSprites.push(sprite);
        this.group.add(sprite);
      }
    }
  }

  private tint(mat: THREE.ShaderMaterial): void {
    mat.uniforms.uSunDir.value.copy(this.sunDir).normalize();
  }

  private makeMistTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  update(time: number): void {
    for (const m of this.materials) {
      const u = m.uniforms['uTime'];
      if (u) u.value = time;
    }
    for (const m of this.fallMaterials) m.uniforms.uTime.value = time;
    for (const s of this.mistSprites) {
      const ph = (s.userData.phase as number) + time * 0.6;
      s.position.y = (s.userData.baseY as number) + Math.sin(ph) * 0.5;
      const pulse = 0.85 + Math.sin(ph * 1.7) * 0.15;
      s.scale.x = Math.abs(s.scale.x) * 1; // keep width
      s.material.opacity = 0.22 + 0.16 * pulse;
    }
  }
}
