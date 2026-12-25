/**
 * Procedural building geometry. Every mesh in Civica is generated here with
 * primitives — no external models, no texture downloads — and baked into a
 * single vertex-coloured geometry per building type, level and variant so a
 * whole city draws in a few hundred calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = THREE.BufferGeometry;

const C = {
  cream: 0xefe6d2,
  sand: 0xd9c7a3,
  clay: 0xb7573f,
  clayDark: 0x8f4535,
  brick: 0xa8614a,
  wood: 0x8a5a3b,
  concrete: 0xc9cdd4,
  concreteDark: 0x9aa1ab,
  white: 0xeef2f7,
  steel: 0x9aa4b2,
  steelDark: 0x6d7784,
  glass: 0x82b6d4,
  glassDark: 0x4f7f9e,
  glassGreen: 0x8fc9b1,
  asphalt: 0x40464f,
  asphaltLight: 0x545c68,
  roofDark: 0x4a4f5a,
  green: 0x5f9455,
  greenDark: 0x476f41,
  red: 0xc1443a,
  blue: 0x3c6fa8,
  amber: 0xe0a23c,
  orange: 0xd97b34,
  purple: 0x7b6aa8,
  water: 0x4e86a8,
  metal: 0x8792a1,
  rubber: 0x2c3138,
};

function prep(source: Part, color: number): Part {
  const geo = source.index ? source.toNonIndexed() : source;
  geo.deleteAttribute('uv');
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Axis-aligned box whose base sits at `y`. */
function box(
  parts: Part[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y + h / 2, z);
  parts.push(prep(geo, color));
}

/** Gabled roof: a triangular prism running along Z. */
function gable(
  parts: Part[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
): void {
  const hw = w / 2;
  const hd = d / 2;
  const verts = new Float32Array([
    // front triangle
    -hw, 0, hd, hw, 0, hd, 0, h, hd,
    // back triangle
    hw, 0, -hd, -hw, 0, -hd, 0, h, -hd,
    // left slope
    -hw, 0, -hd, -hw, 0, hd, 0, h, hd,
    -hw, 0, -hd, 0, h, hd, 0, h, -hd,
    // right slope
    hw, 0, hd, hw, 0, -hd, 0, h, -hd,
    hw, 0, hd, 0, h, -hd, 0, h, hd,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  geo.translate(x, y, z);
  parts.push(prep(geo, color));
}

function cylinder(
  parts: Part[],
  rTop: number,
  rBottom: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  color: number,
): void {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, seg);
  geo.translate(x, y + h / 2, z);
  parts.push(prep(geo, color));
}

function cone(parts: Part[], r: number, h: number, seg: number, x: number, y: number, z: number, color: number): void {
  const geo = new THREE.ConeGeometry(r, h, seg);
  geo.translate(x, y + h / 2, z);
  parts.push(prep(geo, color));
}

/** Grid of window panes on a wall facing ±Z or ±X. */
function windows(
  parts: Part[],
  opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    cols: number;
    rows: number;
    axis?: 'z' | 'x';
    depth?: number;
    color?: number;
    inset?: number;
  },
): void {
  const { x, y, z, width, height, cols, rows } = opts;
  const axis = opts.axis ?? 'z';
  const color = opts.color ?? C.glass;
  const depth = opts.depth ?? 0.028;
  const padX = width * 0.14;
  const padY = height * 0.16;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;
  const gw = usableW / cols;
  const gh = usableH / rows;
  const paneW = Math.min(gw * 0.62, 0.14);
  const paneH = Math.min(gh * 0.6, 0.16);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ox = -usableW / 2 + gw * (c + 0.5);
      const oy = -usableH / 2 + gh * (r + 0.5);
      if (axis === 'z') box(parts, paneW, paneH, depth, x + ox, y + oy, z, color);
      else box(parts, depth, paneH, paneW, x, y + oy, z + ox, color);
    }
  }
}

function tree(parts: Part[], x: number, y: number, z: number, scale: number, tone = C.green): void {
  cylinder(parts, 0.045 * scale, 0.06 * scale, 0.28 * scale, 5, x, y, z, C.wood);
  cone(parts, 0.22 * scale, 0.5 * scale, 6, x, y + 0.24 * scale, z, tone);
  cone(parts, 0.16 * scale, 0.36 * scale, 6, x, y + 0.5 * scale, z, C.greenDark);
}

function bench(parts: Part[], x: number, z: number, rot = 0): void {
  const g: Part[] = [];
  box(g, 0.22, 0.03, 0.07, 0, 0.11, 0, C.wood);
  box(g, 0.22, 0.03, 0.03, 0, 0.18, -0.03, C.wood);
  box(g, 0.02, 0.11, 0.02, -0.08, 0, 0, C.steelDark);
  box(g, 0.02, 0.11, 0.02, 0.08, 0, 0, C.steelDark);
  for (const part of g) {
    part.translate(x, 0, z);
    if (rot) part.rotateY(rot);
    parts.push(part);
  }
}

// ── residential ─────────────────────────────────────────────────────────────

function cottage(parts: Part[], v: number): void {
  const wallTone = [C.cream, C.sand, C.white][v % 3];
  box(parts, 0.5, 0.34, 0.46, 0, 0, 0.02, wallTone);
  gable(parts, 0.6, 0.26, 0.56, 0, 0.34, 0.02, C.clay);
  box(parts, 0.1, 0.18, 0.02, -0.06, 0.02, 0.25, C.wood);
  windows(parts, { x: 0.12, y: 0.12, z: 0.25, width: 0.22, height: 0.16, cols: 1, rows: 1, color: C.glassDark });
  box(parts, 0.06, 0.06, 0.06, 0.16, 0.6, 0.06, C.brick);
  box(parts, 0.34, 0.03, 0.14, 0.24, 0, 0.24, C.green);
  tree(parts, -0.24, 0, 0.2, 0.75);
}

function house(parts: Part[], v: number): void {
  const wallTone = [C.brick, C.cream, C.sand][v % 3];
  box(parts, 0.56, 0.62, 0.52, 0, 0, 0, wallTone);
  gable(parts, 0.64, 0.3, 0.6, 0, 0.62, 0, C.roofDark);
  windows(parts, { x: -0.13, y: 0.1, z: 0.265, width: 0.2, height: 0.4, cols: 1, rows: 2, color: C.glassDark });
  windows(parts, { x: 0.13, y: 0.1, z: 0.265, width: 0.2, height: 0.4, cols: 1, rows: 2, color: C.glassDark });
  box(parts, 0.1, 0.2, 0.02, 0, 0.02, 0.27, C.wood);
  box(parts, 0.07, 0.22, 0.07, 0.2, 0.9, -0.1, C.brick);
  box(parts, 0.2, 0.02, 0.3, 0.3, 0, 0.1, C.concreteDark);
  box(parts, 0.18, 0.02, 0.14, -0.3, 0, 0.22, C.green);
}

function apartments(parts: Part[], v: number): void {
  const tone = [C.concrete, C.sand, C.cream][v % 3];
  box(parts, 0.64, 1.28, 0.6, 0, 0, 0, tone);
  box(parts, 0.7, 0.06, 0.66, 0, 1.28, 0, C.concreteDark);
  box(parts, 0.08, 0.16, 0.08, 0.22, 1.34, 0.18, C.steelDark);
  windows(parts, { x: 0, y: 0.12, z: 0.305, width: 0.56, height: 1.0, cols: 3, rows: 3 });
  windows(parts, { x: 0.325, y: 0.12, z: 0, width: 0.52, height: 1.0, cols: 3, rows: 3, axis: 'x' });
  windows(parts, { x: 0, y: 0.12, z: -0.305, width: 0.56, height: 1.0, cols: 3, rows: 3 });
  box(parts, 0.12, 0.03, 0.16, -0.2, 0.78, 0.33, C.steelDark);
  box(parts, 0.12, 0.03, 0.16, 0.14, 0.5, 0.33, C.steelDark);
}

function residentialTower(parts: Part[], v: number): void {
  const tone = [C.white, C.steel, C.sand][v % 3];
  box(parts, 0.6, 2.3, 0.54, 0, 0, 0, tone);
  box(parts, 0.66, 0.08, 0.6, 0, 2.3, 0, C.steelDark);
  box(parts, 0.42, 0.22, 0.4, 0, 2.38, 0, C.concrete);
  box(parts, 0.05, 0.3, 0.05, 0, 2.6, 0, C.metal);
  windows(parts, { x: 0, y: 0.15, z: 0.275, width: 0.5, height: 1.9, cols: 3, rows: 6, color: C.glassGreen });
  windows(parts, { x: 0.305, y: 0.15, z: 0, width: 0.46, height: 1.9, cols: 3, rows: 6, axis: 'x', color: C.glassGreen });
  windows(parts, { x: -0.305, y: 0.15, z: 0, width: 0.46, height: 1.9, cols: 3, rows: 6, axis: 'x', color: C.glassGreen });
  box(parts, 0.2, 0.04, 0.1, -0.18, 3.0, 0.18, C.steelDark);
}

// ── commercial ─────────────────────────────────────────────────────────────

function cornerShop(parts: Part[]): void {
  box(parts, 0.58, 0.4, 0.56, 0, 0, 0, C.cream);
  box(parts, 0.64, 0.05, 0.62, 0, 0.4, 0, C.clay);
  box(parts, 0.52, 0.03, 0.06, 0, 0.3, 0.3, [C.red, C.amber, C.blue][0]);
  for (let i = 0; i < 4; i++) {
    box(parts, 0.07, 0.03, 0.14, -0.18 + i * 0.12, 0.34, 0.28, i % 2 === 0 ? C.red : C.white);
  }
  windows(parts, { x: -0.14, y: 0.06, z: 0.285, width: 0.16, height: 0.2, cols: 1, rows: 1, color: C.glassDark });
  box(parts, 0.14, 0.22, 0.02, 0.14, 0.02, 0.29, C.glassDark);
  box(parts, 0.16, 0.06, 0.06, 0.26, 0.16, -0.18, C.wood);
}

function store(parts: Part[]): void {
  box(parts, 0.66, 0.72, 0.62, 0, 0, 0, C.sand);
  box(parts, 0.72, 0.07, 0.68, 0, 0.72, 0, C.roofDark);
  box(parts, 0.44, 0.24, 0.03, 0, 0.36, 0.315, C.glassDark);
  box(parts, 0.3, 0.06, 0.02, 0, 0.62, 0.325, C.amber);
  windows(parts, { x: 0.335, y: 0.18, z: 0, width: 0.42, height: 0.32, cols: 2, rows: 1, axis: 'x', color: C.glassDark });
  box(parts, 0.1, 0.1, 0.1, -0.22, 0.79, 0.2, C.steelDark);
  box(parts, 0.1, 0.1, 0.1, -0.22, 0.79, 0.02, C.steelDark);
}

function offices(parts: Part[]): void {
  box(parts, 0.66, 1.6, 0.66, 0, 0, 0, C.steel);
  box(parts, 0.72, 0.07, 0.72, 0, 1.6, 0, C.steelDark);
  for (let i = 0; i < 5; i++) {
    box(parts, 0.7, 0.06, 0.7, 0, 0.24 + i * 0.28, 0, C.glassDark);
  }
  windows(parts, { x: 0, y: 0.1, z: 0.335, width: 0.44, height: 1.4, cols: 3, rows: 5, color: C.glass });
  windows(parts, { x: 0.335, y: 0.1, z: 0, width: 0.44, height: 1.4, cols: 3, rows: 5, axis: 'x', color: C.glass });
  box(parts, 0.2, 0.04, 0.2, 0, 1.9, 0, C.metal);
}

function commercialTower(parts: Part[]): void {
  box(parts, 0.68, 2.5, 0.66, 0, 0, 0, C.glassDark);
  for (let i = 0; i < 9; i++) box(parts, 0.7, 0.035, 0.68, 0, 0.16 + i * 0.26, 0, C.steel);
  box(parts, 0.5, 0.3, 0.48, 0, 2.5, 0, C.steelDark);
  box(parts, 0.1, 0.5, 0.1, 0, 2.8, 0, C.metal);
  box(parts, 0.02, 0.16, 0.02, 0, 3.28, 0, C.red);
  windows(parts, { x: 0, y: 0.1, z: 0.34, width: 0.5, height: 2.2, cols: 4, rows: 8, color: C.glass });
  windows(parts, { x: 0.345, y: 0.1, z: 0, width: 0.5, height: 2.2, cols: 4, rows: 8, axis: 'x', color: C.glass });
}

// ── industrial ─────────────────────────────────────────────────────────────

function workshop(parts: Part[]): void {
  box(parts, 0.72, 0.42, 0.72, 0, 0, 0, C.steel);
  box(parts, 0.78, 0.05, 0.78, 0, 0.42, 0, C.steelDark);
  box(parts, 0.24, 0.26, 0.03, 0, 0.04, 0.375, C.steelDark);
  box(parts, 0.12, 0.7, 0.12, 0.24, 0.42, -0.24, C.brick);
  box(parts, 0.14, 0.04, 0.14, 0.24, 1.12, -0.24, C.steelDark);
  box(parts, 0.16, 0.1, 0.16, -0.26, 0.47, 0.2, C.orange);
  for (let i = 0; i < 3; i++) box(parts, 0.04, 0.42, 0.9, -0.3 + i * 0.06, 0, 0, C.concreteDark);
}

function factory(parts: Part[]): void {
  box(parts, 0.8, 0.5, 0.8, 0, 0, 0, C.concreteDark);
  // saw-tooth roof
  for (let i = 0; i < 3; i++) {
    const g: Part[] = [];
    const verts = new Float32Array([
      -0.38, 0, 0.14, 0.38, 0, 0.14, 0.38, 0.16, -0.14,
      -0.38, 0, 0.14, 0.38, 0.16, -0.14, -0.38, 0.16, -0.14,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    geo.translate(0, 0.5, -0.22 + i * 0.24);
    g.push(prep(geo, C.steelDark));
    parts.push(...g);
  }
  box(parts, 0.3, 0.12, 0.3, -0.2, 0.62, -0.2, C.steel);
  box(parts, 0.12, 0.9, 0.12, 0.26, 0.5, 0.24, C.brick);
  box(parts, 0.14, 0.05, 0.14, 0.26, 1.4, 0.24, C.rubber);
  box(parts, 0.12, 0.7, 0.12, 0.26, 0.5, -0.02, C.brick);
  box(parts, 0.1, 0.24, 0.28, -0.3, 0, 0.34, C.steelDark);
}

function industrialPlant(parts: Part[]): void {
  box(parts, 0.84, 0.6, 0.84, 0, 0, 0, C.steel);
  box(parts, 0.9, 0.06, 0.9, 0, 0.6, 0, C.concreteDark);
  for (let i = 0; i < 2; i++) {
    cylinder(parts, 0.18, 0.2, 0.5, 8, -0.22 + i * 0.44, 0.66, -0.1, C.concrete);
    cylinder(parts, 0.2, 0.2, 0.04, 8, -0.22 + i * 0.44, 1.14, -0.1, C.steelDark);
  }
  box(parts, 0.18, 1.3, 0.18, 0.28, 0.66, 0.28, C.brick);
  box(parts, 0.22, 0.06, 0.22, 0.28, 1.96, 0.28, C.rubber);
  box(parts, 0.5, 0.08, 0.08, 0, 0.36, 0.42, C.orange);
  box(parts, 0.1, 0.2, 0.6, -0.35, 0.66, 0, C.steelDark);
}

function refinery(parts: Part[]): void {
  box(parts, 0.88, 0.5, 0.88, 0, 0, 0, C.concreteDark);
  cylinder(parts, 0.24, 0.26, 0.9, 10, -0.2, 0.5, -0.2, C.concrete);
  cylinder(parts, 0.18, 0.2, 0.7, 10, 0.22, 0.5, 0.16, C.steel);
  box(parts, 0.08, 0.86, 0.08, 0.3, 0.5, -0.28, C.brick);
  for (let i = 0; i < 4; i++) box(parts, 0.06, 0.3, 0.06, -0.34, 0.5, -0.1 + i * 0.16, C.steelDark);
  for (let i = 0; i < 4; i++) box(parts, 0.06, 0.06, 0.5, -0.34, 0.8, -0.1 + i * 0.16, C.steelDark);
  box(parts, 0.5, 0.05, 0.1, 0.05, 0.5, 0.44, C.orange);
  cylinder(parts, 0.02, 0.02, 1.5, 6, 0.28, 1.36, -0.28, C.rubber);
}

// ── civic services ─────────────────────────────────────────────────────────

function school(parts: Part[]): void {
  box(parts, 0.82, 0.4, 0.62, 0, 0, 0, C.sand);
  box(parts, 0.86, 0.05, 0.66, 0, 0.4, 0, C.clay);
  box(parts, 0.2, 0.56, 0.2, 0.28, 0.4, -0.18, C.brick);
  box(parts, 0.24, 0.05, 0.24, 0.28, 0.96, -0.18, C.roofDark);
  box(parts, 0.14, 0.1, 0.02, 0.28, 0.82, -0.06, C.white);
  windows(parts, { x: -0.16, y: 0.08, z: 0.315, width: 0.42, height: 0.24, cols: 3, rows: 1, color: C.glassDark });
  box(parts, 0.12, 0.2, 0.02, -0.02, 0.02, 0.32, C.wood);
  box(parts, 0.02, 0.3, 0.02, -0.34, 0.4, 0.3, C.steelDark);
  box(parts, 0.14, 0.1, 0.01, -0.34, 0.62, 0.3, C.green);
  box(parts, 0.7, 0.02, 0.18, 0, 0, 0.4, C.concreteDark);
}

function hospital(parts: Part[]): void {
  box(parts, 0.86, 0.86, 0.78, 0, 0, 0, C.white);
  box(parts, 0.92, 0.06, 0.84, 0, 0.86, 0, C.concreteDark);
  box(parts, 0.3, 0.22, 0.02, 0, 0.62, 0.4, C.red);
  box(parts, 0.08, 0.16, 0.02, 0, 0.65, 0.42, C.white);
  windows(parts, { x: -0.2, y: 0.1, z: 0.395, width: 0.36, height: 0.6, cols: 2, rows: 3, color: C.glassDark });
  windows(parts, { x: 0.2, y: 0.1, z: 0.395, width: 0.36, height: 0.6, cols: 2, rows: 3, color: C.glassDark });
  windows(parts, { x: 0.435, y: 0.1, z: 0, width: 0.6, height: 0.6, cols: 3, rows: 3, axis: 'x', color: C.glassDark });
  box(parts, 0.5, 0.2, 0.3, 0.1, 0.92, 0.1, C.concrete);
  cylinder(parts, 0.1, 0.12, 0.4, 8, -0.3, 0.92, -0.2, C.steel);
  box(parts, 0.9, 0.02, 0.16, 0, 0, 0.5, C.concreteDark);
}

function clinic(parts: Part[]): void {
  box(parts, 0.62, 0.5, 0.6, 0, 0, 0, C.white);
  box(parts, 0.68, 0.05, 0.66, 0, 0.5, 0, C.steelDark);
  box(parts, 0.2, 0.06, 0.02, 0, 0.4, 0.305, C.red);
  box(parts, 0.06, 0.16, 0.02, 0, 0.35, 0.305, C.red);
  windows(parts, { x: -0.18, y: 0.08, z: 0.305, width: 0.3, height: 0.22, cols: 2, rows: 1, color: C.glassDark });
  box(parts, 0.12, 0.2, 0.02, 0.2, 0.02, 0.305, C.glassDark);
  box(parts, 0.22, 0.04, 0.16, -0.18, 0.55, 0.14, C.steel);
  tree(parts, 0.28, 0, -0.28, 0.6);
}

function police(parts: Part[]): void {
  box(parts, 0.7, 0.54, 0.64, 0, 0, 0, C.concrete);
  box(parts, 0.76, 0.05, 0.7, 0, 0.54, 0, C.blue);
  box(parts, 0.1, 0.3, 0.1, -0.24, 0.59, -0.2, C.steelDark);
  box(parts, 0.16, 0.16, 0.16, -0.24, 0.89, -0.2, C.blue);
  box(parts, 0.12, 0.22, 0.02, 0.18, 0.02, 0.325, C.blue);
  windows(parts, { x: -0.12, y: 0.08, z: 0.325, width: 0.26, height: 0.24, cols: 2, rows: 1, color: C.glassDark });
  box(parts, 0.5, 0.02, 0.14, 0, 0, 0.4, C.concreteDark);
  box(parts, 0.1, 0.02, 0.1, 0.26, 0, 0.28, C.blue);
}

function fireStation(parts: Part[]): void {
  box(parts, 0.74, 0.56, 0.66, 0, 0, 0, C.brick);
  box(parts, 0.8, 0.05, 0.72, 0, 0.56, 0, C.red);
  box(parts, 0.3, 0.32, 0.03, -0.1, 0.02, 0.34, C.steelDark);
  box(parts, 0.34, 0.34, 0.02, -0.1, 0.16, 0.35, C.red);
  windows(parts, { x: 0.2, y: 0.16, z: 0.335, width: 0.22, height: 0.22, cols: 2, rows: 1, color: C.glassDark });
  box(parts, 0.08, 0.5, 0.08, 0.26, 0.61, -0.24, C.steelDark);
  box(parts, 0.14, 0.03, 0.14, 0.26, 1.11, -0.24, C.red);
  box(parts, 0.24, 0.1, 0.16, -0.22, 0.02, 0.34, C.concreteDark);
}

function park(parts: Part[]): void {
  box(parts, 0.88, 0.02, 0.88, 0, 0, 0, C.green);
  box(parts, 0.18, 0.02, 0.86, 0, 0.01, 0, C.sand);
  box(parts, 0.86, 0.02, 0.18, 0, 0.01, 0, C.sand);
  tree(parts, -0.28, 0.01, -0.28, 1.15);
  tree(parts, 0.28, 0.01, -0.26, 1.0);
  tree(parts, -0.26, 0.01, 0.28, 0.95);
  tree(parts, 0.3, 0.01, 0.3, 1.1);
  bench(parts, 0.12, -0.06, Math.PI / 2);
  bench(parts, -0.12, 0.1, -Math.PI / 2);
  box(parts, 0.16, 0.03, 0.16, 0, 0.01, 0, C.steelDark);
  cylinder(parts, 0.06, 0.07, 0.06, 8, 0, 0.03, 0, C.water);
}

function plaza(parts: Part[]): void {
  box(parts, 0.86, 0.03, 0.86, 0, 0, 0, C.concrete);
  box(parts, 0.6, 0.02, 0.6, 0, 0.03, 0, C.sand);
  cylinder(parts, 0.16, 0.18, 0.05, 12, 0, 0.03, 0, C.concreteDark);
  cylinder(parts, 0.13, 0.13, 0.04, 12, 0, 0.08, 0, C.water);
  cylinder(parts, 0.02, 0.03, 0.16, 8, 0, 0.12, 0, C.steel);
  for (const [x, z] of [
    [-0.32, -0.32],
    [0.32, -0.32],
    [-0.32, 0.32],
    [0.32, 0.32],
  ]) {
    tree(parts, x, 0.03, z, 0.7);
  }
  bench(parts, 0, -0.36, 0);
  bench(parts, 0, 0.36, Math.PI);
}

// ── public builders ────────────────────────────────────────────────────────

const grownCache = new Map<string, THREE.BufferGeometry>();
const structureCache = new Map<string, THREE.BufferGeometry>();

function finish(parts: Part[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

export function grownGeometry(id: string, variant: number): THREE.BufferGeometry {
  const key = `${id}:${variant}`;
  const hit = grownCache.get(key);
  if (hit) return hit;
  const parts: Part[] = [];
  const v = Math.abs(variant) % 3;
  switch (id) {
    case 'R1':
      cottage(parts, v);
      break;
    case 'R2':
      house(parts, v);
      break;
    case 'R3':
      apartments(parts, v);
      break;
    case 'R4':
      residentialTower(parts, v);
      break;
    case 'C1':
      cornerShop(parts);
      break;
    case 'C2':
      store(parts);
      break;
    case 'C3':
      offices(parts);
      break;
    case 'C4':
      commercialTower(parts);
      break;
    case 'I1':
      workshop(parts);
      break;
    case 'I2':
      factory(parts);
      break;
    case 'I3':
      industrialPlant(parts);
      break;
    case 'I4':
      refinery(parts);
      break;
    default:
      cottage(parts, 0);
  }
  const geo = finish(parts);
  grownCache.set(key, geo);
  return geo;
}

export function structureGeometry(id: string, variant: number): THREE.BufferGeometry {
  const key = `${id}:${variant}`;
  const hit = structureCache.get(key);
  if (hit) return hit;
  const parts: Part[] = [];
  switch (id) {
    case 'school':
      school(parts);
      break;
    case 'hospital':
      hospital(parts);
      break;
    case 'clinic':
      clinic(parts);
      break;
    case 'police':
      police(parts);
      break;
    case 'fire':
      fireStation(parts);
      break;
    case 'park':
      park(parts);
      break;
    case 'plaza':
      plaza(parts);
      break;
    case 'power':
      powerPlant(parts);
      break;
    case 'water':
      waterTower(parts);
      break;
    default:
      plaza(parts);
  }
  const geo = finish(parts);
  structureCache.set(key, geo);
  return geo;
}

function powerPlant(parts: Part[]): void {
  box(parts, 0.9, 0.5, 0.9, 0, 0, 0, C.concreteDark);
  box(parts, 0.4, 0.34, 0.4, -0.18, 0.5, -0.18, C.steel);
  cylinder(parts, 0.16, 0.24, 0.62, 10, 0.18, 0.5, 0.16, C.concrete);
  cylinder(parts, 0.18, 0.18, 0.05, 10, 0.18, 1.12, 0.16, C.steelDark);
  cylinder(parts, 0.11, 0.14, 0.9, 8, 0.3, 0.5, -0.3, C.brick);
  box(parts, 0.06, 0.06, 0.4, 0, 0.72, 0.28, C.steelDark);
  box(parts, 0.06, 0.06, 0.4, 0.06, 0.72, 0.28, C.steelDark);
  box(parts, 0.5, 0.03, 0.5, 0, 0.5, 0.05, C.steelDark);
  for (let i = 0; i < 3; i++) box(parts, 0.9, 0.02, 0.06, 0, 0.02 + i * 0.12, 0.46, C.amber);
}

function waterTower(parts: Part[]): void {
  cylinder(parts, 0.26, 0.26, 0.42, 10, 0, 0.7, 0, C.steel);
  cylinder(parts, 0.27, 0.22, 0.08, 10, 0, 0.62, 0, C.steelDark);
  cylinder(parts, 0.28, 0.16, 0.12, 10, 0, 1.12, 0, C.steelDark);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    box(parts, 0.05, 0.7, 0.05, Math.cos(angle) * 0.18, 0, Math.sin(angle) * 0.18, C.steelDark);
  }
  box(parts, 0.5, 0.03, 0.5, 0, 0.0, 0, C.concrete);
  box(parts, 0.42, 0.02, 0.08, 0, 0.02, 0, C.concreteDark);
  cylinder(parts, 0.04, 0.04, 0.28, 6, 0.16, 0, 0.16, C.steelDark);
}

/** Decorative tree used by the instanced scenery pass. */
export function treeGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  tree(parts, 0, 0, 0, 1);
  return finish(parts);
}

/** Low-poly hill used to frame the playable grid. */
export function hillGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  const geo = new THREE.ConeGeometry(1, 1, 7, 1);
  geo.computeVertexNormals();
  parts.push(prep(geo, C.greenDark));
  return finish(parts);
}

/** Ground tile layers are vertex-coloured planes; built by the renderer. */
export function tileLayerGeometry(size: number, half: number): THREE.BufferGeometry {
  const verts: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const x0 = x - half;
      const x1 = x0 + 1;
      const z0 = y - half;
      const z1 = z0 + 1;
      const base = (y * size + x) * 4;
      verts.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      for (let i = 0; i < 4; i++) colors.push(1, 1, 1, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(verts.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(indices);
  return geo;
}
