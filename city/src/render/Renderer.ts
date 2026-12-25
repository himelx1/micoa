/**
 * CityRenderer — owns the three.js scene for the city.
 *
 * Layers, bottom to top:
 *   meadow → zone tint → roads → data overlay (power/services/land…) →
 *   buildings → hover cursor → instanced scenery + hills
 *
 * Tile edits arrive as index lists from the simulation, so nothing here has to
 * scan the whole grid on every change (only overlays do, and only monthly).
 */
import * as THREE from 'three';
import { City, ChangeEvent, Tile } from '../sim/City';
import { GRID, HALF, Overlay, STRUCTURE_BY_ID, GROWN_BY_ID } from '../sim/defs';
import { grownGeometry, structureGeometry, tileLayerGeometry, treeGeometry, hillGeometry } from './geometry';
import { CameraRig } from './CameraRig';
import { mulberry32, tileHash } from '../core/Rng';

const ZONE_COLORS: Record<number, [number, number, number]> = {
  1: [0.36, 0.69, 0.51], // residential green
  2: [0.3, 0.55, 0.85], // commercial blue
  3: [0.85, 0.68, 0.28], // industrial amber
};

const ROAD_COLOR = new THREE.Color('#4b525d');

export interface RendererOptions {
  shadows: boolean;
  showGrid: boolean;
  pixelRatio: number;
}

export class CityRenderer {
  readonly scene = new THREE.Scene();
  readonly rig = new CameraRig(HALF);
  readonly renderer: THREE.WebGLRenderer;

  private city: City;
  private buildings = new Map<number, THREE.Mesh>();
  private buildingGroup = new THREE.Group();
  private zoneLayer!: THREE.Mesh;
  private roadLayer!: THREE.Mesh;
  private dataLayer!: THREE.Mesh;
  private hoverMesh!: THREE.Mesh;
  private gridHelper!: THREE.LineSegments;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private overlay: Overlay = 'none';
  private hovered: { x: number; y: number; valid: boolean } | null = null;
  private animating: { mesh: THREE.Mesh; t: number }[] = [];
  private elapsed = 0;
  private optionState: RendererOptions;
  private resizeObserver?: ResizeObserver;
  private destroyed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    city: City,
    options: RendererOptions,
  ) {
    this.city = city;
    this.optionState = options;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: options.pixelRatio < 2,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(options.pixelRatio, 2));
    this.renderer.shadowMap.enabled = options.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.background = new THREE.Color('#171e2a');
    this.scene.fog = new THREE.Fog('#171e2a', 70, 150);

    this.hemi = new THREE.HemisphereLight('#cfe0ff', '#4c5a3d', 1.05);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#fff3dc', 1.35);
    this.sun.position.set(34, 52, 22);
    this.sun.castShadow = options.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -38;
    this.sun.shadow.camera.right = 38;
    this.sun.shadow.camera.top = 38;
    this.sun.shadow.camera.bottom = -38;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    this.sun.shadow.bias = -0.0007;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.buildLayers();
    this.buildScenery();
    this.buildCursor();
    this.rebuildAll();

    city.events.on<ChangeEvent>('changed', (evt) => {
      if (!evt) return;
      if (evt.indices.length === 0) this.rebuildAll();
      else this.syncTiles(evt.indices);
    });
    city.events.on('month', () => this.refreshDataLayer());

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas.parentElement ?? canvas);
    }
    window.addEventListener('resize', this.resize);
  }

  // ── construction ────────────────────────────────────────────────────────

  private buildLayers(): void {
    // Meadow underlay (one big plane, slightly darker than tiles).
    const meadow = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshLambertMaterial({ color: '#5d7a4b' }),
    );
    meadow.rotation.x = -Math.PI / 2;
    meadow.position.y = -0.06;
    meadow.receiveShadow = true;
    this.scene.add(meadow);

    // Meadow with organic shading: per-vertex colour noise so a large empty
    // map doesn't read as one flat slab of green.
    const groundGeo = new THREE.PlaneGeometry(GRID, GRID, GRID, GRID);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const grass = new THREE.Color('#6d8b57');
    for (let i = 0; i < pos.count; i++) {
      const v = 0.9 + (tileHash(Math.round(pos.getX(i) * 3), Math.round(pos.getZ(i) * 3), 11) % 1000) / 5200;
      colors[i * 3] = grass.r * v;
      colors[i * 3 + 1] = grass.g * v;
      colors[i * 3 + 2] = grass.b * v;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.zoneLayer = this.makeTileLayer(0.008, true);
    this.roadLayer = this.makeTileLayer(0.016, true);
    this.dataLayer = this.makeTileLayer(0.028, true);
    this.dataLayer.visible = false;

    this.buildingGroup.position.y = 0;
    this.scene.add(this.buildingGroup);

    this.gridHelper = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.085 }),
    );
    const pts: number[] = [];
    for (let i = 0; i <= GRID; i++) {
      const p = i - HALF;
      pts.push(p, 0.004, -HALF, p, 0.004, HALF);
      pts.push(-HALF, 0.004, p, HALF, 0.004, p);
    }
    this.gridHelper.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.gridHelper.visible = this.optionState.showGrid;
    this.scene.add(this.gridHelper);
  }

  private makeTileLayer(y: number, transparent: boolean): THREE.Mesh {
    const geo = tileLayerGeometry(GRID, HALF);
    // Every tile layer carries per-vertex alpha, so each one has to blend:
    // an opaque material would paint its colour across the whole grid.
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: transparent ? 0.95 : 1,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.renderOrder = y > 0.02 ? 4 : y > 0.01 ? 3 : 2;
    this.scene.add(mesh);
    return mesh;
  }

  private setTileColor(mesh: THREE.Mesh, index: number, color: THREE.Color | null, alpha: number): void {
    const attr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const base = index * 4;
    for (let i = 0; i < 4; i++) {
      const o = (base + i) * 4;
      if (color) {
        attr.array[o] = color.r;
        attr.array[o + 1] = color.g;
        attr.array[o + 2] = color.b;
        attr.array[o + 3] = alpha;
      } else {
        attr.array[o] = 0;
        attr.array[o + 1] = 0;
        attr.array[o + 2] = 0;
        attr.array[o + 3] = 0;
      }
    }
    attr.needsUpdate = true;
  }

  private buildScenery(): void {
    const rng = mulberry32(0xc0ffee11);
    const treeGeo = treeGeometry();
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const count = 260;
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, count);
    trees.castShadow = this.optionState.shadows;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard++ < count * 30) {
      const angle = rng() * Math.PI * 2;
      const radius = HALF + 3 + rng() * 46;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (Math.abs(x) < HALF + 2 && Math.abs(z) < HALF + 2) continue;
      const scale = 1.1 + rng() * 1.9;
      p.set(x, 0, z);
      s.set(scale, scale * (0.85 + rng() * 0.4), scale);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      m.compose(p, q, s);
      trees.setMatrixAt(placed++, m);
    }
    trees.count = placed;
    trees.instanceMatrix.needsUpdate = true;
    this.scene.add(trees);

    // Hills ring, with a little variation so the horizon isn't a perfect circle.
    const hills = new THREE.InstancedMesh(
      hillGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      64,
    );
    let hillCount = 0;
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2 + rng() * 0.06;
      const radius = 68 + rng() * 26;
      const scale = 9 + rng() * 16;
      p.set(Math.cos(angle) * radius, -0.4, Math.sin(angle) * radius);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI);
      s.set(scale * (0.9 + rng() * 0.6), scale * (0.5 + rng() * 0.5), scale);
      m.compose(p, q, s);
      hills.setMatrixAt(hillCount++, m);
    }
    hills.count = hillCount;
    hills.instanceMatrix.needsUpdate = true;
    this.scene.add(hills);

    // A lake in one corner outside the grid, purely for scene framing.
    const lake = new THREE.Mesh(
      new THREE.CircleGeometry(22, 40),
      new THREE.MeshLambertMaterial({ color: '#3f7391', transparent: true, opacity: 0.95 }),
    );
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(-HALF - 34, -0.03, HALF + 18);
    this.scene.add(lake);
  }

  private buildCursor(): void {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.hoverMesh = new THREE.Mesh(geo, mat);
    this.hoverMesh.position.y = 0.04;
    this.hoverMesh.visible = false;
    this.hoverMesh.renderOrder = 8;
    this.scene.add(this.hoverMesh);
  }

  // ── syncing with the simulation ─────────────────────────────────────────

  rebuildAll(): void {
    for (const mesh of this.buildings.values()) {
      this.buildingGroup.remove(mesh);
    }
    this.buildings.clear();
    for (let i = 0; i < this.city.tiles.length; i++) {
      this.syncTile(i);
      this.refreshZoneTile(i);
      this.refreshRoadTile(i);
    }
    this.refreshDataLayer();
  }

  syncTiles(indices: number[]): void {
    for (const i of indices) {
      this.syncTile(i);
      this.refreshZoneTile(i);
      this.refreshRoadTile(i);
      this.refreshDataTile(i);
    }
  }

  private syncTile(index: number): void {
    const tile = this.city.tiles[index];
    const existing = this.buildings.get(index);
    const desired = tile.building;

    if (!desired) {
      if (existing) {
        this.buildingGroup.remove(existing);
        this.buildings.delete(index);
      }
      return;
    }

    const existingKey = existing?.userData.key as string | undefined;
    const key = `${desired}:${tile.level}:${tile.variant}`;
    if (existing && existingKey === key) return;
    if (existing) {
      this.buildingGroup.remove(existing);
      this.buildings.delete(index);
    }

    const isStructure = STRUCTURE_BY_ID.has(desired);
    const geo = isStructure ? structureGeometry(desired, tile.variant) : grownGeometry(desired, tile.variant);
    const mesh = new THREE.Mesh(geo, this.sharedMaterial);
    mesh.position.set(index % GRID - HALF + 0.5, 0, ((index / GRID) | 0) - HALF + 0.5);
    mesh.castShadow = this.optionState.shadows;
    mesh.receiveShadow = false;
    mesh.userData.key = key;
    mesh.userData.index = index;
    mesh.scale.setScalar(0.92);
    this.buildingGroup.add(mesh);
    this.buildings.set(index, mesh);
    this.animating.push({ mesh, t: 0 });
  }

  private get sharedMaterial(): THREE.MeshLambertMaterial {
    if (!this.materialCache) {
      this.materialCache = new THREE.MeshLambertMaterial({ vertexColors: true });
    }
    return this.materialCache;
  }

  private materialCache?: THREE.MeshLambertMaterial;

  private refreshZoneTile(i: number): void {
    const tile = this.city.tiles[i];
    if (tile.zone === 0) {
      this.setTileColor(this.zoneLayer, i, null, 0);
      return;
    }
    const [r, g, b] = ZONE_COLORS[tile.zone];
    // Stable per-tile jitter so the tint isn't a flat slab.
    const noise = 0.94 + (tileHash(i % GRID, (i / GRID) | 0, 7) % 1000) / 8000;
    const c = new THREE.Color(r * noise, g * noise, b * noise);
    this.setTileColor(this.zoneLayer, i, c, tile.building ? 0.18 : 0.5);
  }

  private refreshRoadTile(i: number): void {
    const tile = this.city.tiles[i];
    if (tile.road) this.setTileColor(this.roadLayer, i, ROAD_COLOR, 1);
    else this.setTileColor(this.roadLayer, i, null, 0);
  }

  private refreshDataTile(i: number): void {
    if (!this.dataLayer.visible) return;
    const color = this.overlayColor(this.city.tiles[i], i);
    this.setTileColor(this.dataLayer, i, color, color ? 0.6 : 0);
  }

  setOverlay(overlay: Overlay): void {
    this.overlay = overlay;
    this.dataLayer.visible = overlay !== 'none' && overlay !== 'zones';
    this.zoneLayer.visible = overlay === 'zones' || overlay === 'none';
    this.refreshDataLayer();
  }

  private refreshDataLayer(): void {
    if (!this.dataLayer.visible) return;
    for (let i = 0; i < this.city.tiles.length; i++) this.refreshDataTile(i);
  }

  private overlayColor(tile: Tile, index: number): THREE.Color | null {
    const lerp = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
    const red = new THREE.Color('#d2503c');
    const amber = new THREE.Color('#d9a53c');
    const green = new THREE.Color('#4fae74');
    const blue = new THREE.Color('#3f7fc0');
    void index;

    switch (this.overlay) {
      case 'power':
        if (!tile.building) return null;
        return tile.powered ? green : red;
      case 'water':
        if (!tile.building) return null;
        return tile.watered ? blue : red;
      case 'services': {
        if (tile.road) return null;
        const service = (tile.school + tile.health + tile.police + tile.fire) / 4;
        if (service <= 0.02) return null;
        return lerp(red, green, service);
      }
      case 'land':
        if (tile.road) return null;
        return lerp(red, green, (tile.land - 15) / 70);
      case 'pollution':
        if (tile.pollution <= 0.02) return null;
        return lerp(amber, red, tile.pollution);
      case 'zones':
      case 'none':
      default:
        return null;
    }
  }

  setHover(tile: { x: number; y: number } | null, valid = true): void {
    if (!tile) {
      this.hovered = null;
      this.hoverMesh.visible = false;
      return;
    }
    this.hovered = { x: tile.x, y: tile.y, valid };
    this.hoverMesh.visible = true;
    this.hoverMesh.position.set(tile.x - HALF + 0.5, 0.05, tile.y - HALF + 0.5);
    const mat = this.hoverMesh.material as THREE.MeshBasicMaterial;
    mat.color.set(valid ? '#ffffff' : '#ff6b5a');
    mat.opacity = valid ? 0.3 : 0.45;
  }

  setOptions(options: Partial<RendererOptions & { showGrid: boolean }>): void {
    Object.assign(this.optionState, options);
    if (options.shadows !== undefined) {
      this.renderer.shadowMap.enabled = options.shadows;
      this.sun.castShadow = options.shadows;
      for (const mesh of this.buildings.values()) mesh.castShadow = options.shadows;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (options.showGrid !== undefined) this.gridHelper.visible = options.showGrid;
    if (options.pixelRatio !== undefined) this.renderer.setPixelRatio(Math.min(options.pixelRatio, 2));
  }

  resize = (): void => {
    const parent = this.canvas.parentElement;
    const width = parent?.clientWidth ?? window.innerWidth;
    const height = parent?.clientHeight ?? window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.rig.resize(width, height);
  };

  rayToTile(x: number, y: number): { x: number; y: number } | null {
    const ndc = new THREE.Vector2(
      (x / this.canvas.clientWidth) * 2 - 1,
      -(y / this.canvas.clientHeight) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.rig.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    const tx = Math.floor(hit.x + HALF);
    const ty = Math.floor(hit.z + HALF);
    if (tx < 0 || ty < 0 || tx >= GRID || ty >= GRID) return null;
    return { x: tx, y: ty };
  }

  /** World-space XZ of the current camera target, used by the landmark chip. */
  get focus(): { x: number; z: number } {
    return { x: this.rig.target.x, z: this.rig.target.z };
  }

  render(dt: number): void {
    if (this.destroyed) return;
    this.elapsed += dt;
    this.rig.update(dt);

    // Pop-in animation for new buildings.
    for (let i = this.animating.length - 1; i >= 0; i--) {
      const item = this.animating[i];
      item.t += dt;
      const k = Math.min(1, item.t / 0.28);
      const eased = 1 - Math.pow(1 - k, 3);
      item.mesh.scale.setScalar(0.6 + 0.32 * eased);
      item.mesh.position.y = (1 - eased) * 0.12;
      if (k >= 1) {
        item.mesh.scale.setScalar(0.92);
        item.mesh.position.y = 0;
        this.animating.splice(i, 1);
      }
    }

    // Cursor pulse keeps the hovered tile readable on busy ground.
    if (this.hovered) {
      const mat = this.hoverMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.24 + Math.sin(this.elapsed * 4) * 0.07 + (this.hovered.valid ? 0 : 0.1);
    }

    this.renderer.render(this.scene, this.rig.camera);
  }

  dispose(): void {
    this.destroyed = true;
    window.removeEventListener('resize', this.resize);
    this.resizeObserver?.disconnect();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.materialCache?.dispose();
    this.renderer.dispose();
  }
}

// Used by the UI for the hovered-tile readout.
export function describeTile(tile: Tile): { title: string; lines: string[] } {
  const lines: string[] = [];
  if (tile.building) {
    const grown = GROWN_BY_ID.get(tile.building);
    const structure = STRUCTURE_BY_ID.get(tile.building);
    if (grown) {
      lines.push(`${grown.zone === 1 ? 'Residents' : 'Jobs'}: ${grown.zone === 1 ? grown.pop : grown.jobs}`);
      lines.push(`Level ${grown.level} · tax base §${Math.round(grown.taxBase)}`);
    }
    if (structure) {
      lines.push(structure.blurb);
      lines.push(`Upkeep §${structure.upkeep}/mo · ${structure.jobs} jobs`);
      if (structure.power < 0) lines.push(`Produces ${-structure.power} power`);
      if (structure.water < 0) lines.push(`Produces ${-structure.water} water`);
    }
    lines.push(tile.powered ? '⚡ Powered' : '⚠ No power', tile.watered ? '💧 Watered' : '⚠ No water');
    return { title: grown?.name ?? structure?.name ?? 'Building', lines };
  }
  if (tile.road) return { title: 'Road', lines: ['Frontage for the tiles beside it.'] };
  if (tile.zone) {
    return {
      title: `${tile.zone === 1 ? 'Residential' : tile.zone === 2 ? 'Commercial' : 'Industrial'} zone`,
      lines: [
        tile.frontage ? 'Road frontage ✓' : 'Needs a road next door',
        `Land value ${Math.round(tile.land)}`,
        `Growth ${Math.round(tile.growth * 100)}%`,
      ],
    };
  }
  return { title: 'Open land', lines: ['Zone it or put a road through it.'] };
}
