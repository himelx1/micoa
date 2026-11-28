/**
 * Atmosphere: gradient sky dome with sun disc, drifting cloud sprites,
 * directional sunlight with player-following shadows, hemisphere ambient,
 * distance fog, and a ring of distant silhouette peaks beyond the world edge.
 */
import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 pos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = pos.xyww; // force to far plane
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;

  void main() {
    vec3 dir = normalize(vDir);
    float t = clamp(dir.y, -0.12, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(max(t, 0.0), 0.62));

    // warm band near horizon
    col = mix(vec3(1.0, 0.86, 0.68), col, smoothstep(-0.02, 0.22, t));

    // sun disc + halo
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunDot, 900.0) * 3.0;   // disc
    col += uSunColor * pow(sunDot, 42.0) * 0.5;    // inner halo
    col += vec3(1.0, 0.8, 0.6) * pow(sunDot, 6.0) * 0.12; // wide glow

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Atmosphere {
  group = new THREE.Group();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  sunDir = new THREE.Vector3(0.55, 0.72, 0.42).normalize();

  private skyMat: THREE.ShaderMaterial;
  private clouds: THREE.Sprite[] = [];
  private shadowTarget = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    // --- sky dome ---
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uSunDir: { value: this.sunDir.clone() },
        uZenith: { value: new THREE.Color(0x2f77c4) },
        uHorizon: { value: new THREE.Color(0xbfe3ef) },
        uSunColor: { value: new THREE.Color(0xfff3d6) },
      },
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), this.skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.group.add(sky);

    // --- sun light ---
    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.6);
    this.sun.position.copy(this.sunDir).multiplyScalar(140);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 320;
    const S = 70;
    this.sun.shadow.camera.left = -S;
    this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S;
    this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.sun.target = this.shadowTarget;
    this.group.add(this.sun, this.shadowTarget);

    // --- ambient ---
    this.hemi = new THREE.HemisphereLight(0xbfe6ff, 0x5e7a4a, 0.85);
    this.group.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xdfeaf2, 0.25);
    this.group.add(this.ambient);

    // --- clouds ---
    const cloudTex = this.makeCloudTexture();
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.55 + Math.random() * 0.3,
        depthWrite: false,
        fog: false,
        color: 0xffffff,
      });
      const s = new THREE.Sprite(mat);
      const angle = (i / 16) * Math.PI * 2 + Math.random();
      const dist = 700 + Math.random() * 1300;
      s.position.set(Math.cos(angle) * dist, 260 + Math.random() * 260, Math.sin(angle) * dist);
      const w = 340 + Math.random() * 420;
      s.scale.set(w, w * 0.36, 1);
      s.userData.speed = 1.5 + Math.random() * 2.5;
      s.renderOrder = -5;
      this.clouds.push(s);
      this.group.add(s);
    }

    // --- distant silhouette peaks (beyond world bounds) ---
    this.group.add(this.buildDistantPeaks());

    // --- fog ---
    scene.fog = new THREE.FogExp2(0xbcdcea, 0.00105);

    scene.add(this.group);
  }

  private buildDistantPeaks(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'distant_peaks';
    const matNear = new THREE.MeshStandardMaterial({ color: 0x7fa2b4, roughness: 1, metalness: 0, fog: true });
    const matFar = new THREE.MeshStandardMaterial({ color: 0x9dbccd, roughness: 1, metalness: 0, fog: true });
    let seed = 424242;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 34; i++) {
      const angle = (i / 34) * Math.PI * 2 + rnd() * 0.16;
      const dist = 1500 + rnd() * 900;
      const h = 320 + rnd() * 520;
      const r = 240 + rnd() * 320;
      const geo = new THREE.ConeGeometry(r, h, 5 + Math.floor(rnd() * 3), 1);
      // jag the cone a bit
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        if (y > -h * 0.4) {
          pos.setX(v, pos.getX(v) * (0.9 + rnd() * 0.25));
          pos.setZ(v, pos.getZ(v) * (0.9 + rnd() * 0.25));
        }
      }
      geo.computeVertexNormals();
      const peak = new THREE.Mesh(geo, dist > 1950 ? matFar : matNear);
      peak.position.set(Math.cos(angle) * dist, h / 2 - 40, Math.sin(angle) * dist);
      peak.rotation.y = rnd() * Math.PI;
      peak.frustumCulled = false;
      g.add(peak);
    }
    return g;
  }

  private makeCloudTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const blob = (x: number, y: number, r: number, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 128);
    };
    blob(70, 78, 52, 0.85);
    blob(120, 66, 62, 0.9);
    blob(175, 76, 55, 0.8);
    blob(100, 90, 48, 0.7);
    blob(150, 88, 50, 0.7);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Follow the player with the shadow frustum; animate clouds. */
  update(dt: number, playerPos: THREE.Vector3, quality: 'low' | 'medium' | 'high'): void {
    this.shadowTarget.position.copy(playerPos);
    this.shadowTarget.updateMatrixWorld();
    this.sun.position.copy(playerPos).addScaledVector(this.sunDir, 160);
    this.sun.updateMatrixWorld();

    const wantSize = quality === 'low' ? 0 : quality === 'medium' ? 1024 : 2048;
    if (wantSize > 0 && this.sun.shadow.mapSize.width !== wantSize) {
      this.sun.shadow.mapSize.set(wantSize, wantSize);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    this.sun.castShadow = wantSize > 0;

    for (const c of this.clouds) {
      c.position.x += (c.userData.speed as number) * dt;
      if (c.position.x > 2400) c.position.x = -2400;
    }
  }
}
