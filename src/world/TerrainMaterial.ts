/**
 * Terrain splat material: MeshStandardMaterial extended via onBeforeCompile.
 * Blends meadow / forest floor / rock / snow / shore sand / dirt path by
 * height, slope and a baked noise texture — no extra texture downloads.
 */
import * as THREE from 'three';

let sharedNoise: THREE.Texture | null = null;

/** Generates (once) a tiling RGBA noise texture: R detail, G macro, B forest, A wisps. */
export function getTerrainNoiseTexture(): THREE.Texture {
  if (sharedNoise) return sharedNoise;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(S, S);

  // value-noise helper over a small lattice
  const lat = 16;
  const grid: number[] = [];
  let seed = 1234567;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < lat * lat; i++) grid.push(rnd());
  const sample = (fx: number, fy: number, g: number) => {
    // bilinear over wrapped lattice, multiple frequencies by caller
    const x = fx * g, y = fy * g;
    const x0 = Math.floor(x) % g, y0 = Math.floor(y) % g;
    const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g;
    const tx = x - Math.floor(x), ty = y - Math.floor(y);
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const v00 = grid[(y0 * g + x0) % grid.length];
    const v10 = grid[(y0 * g + x1) % grid.length];
    const v01 = grid[(y1 * g + x0) % grid.length];
    const v11 = grid[(y1 * g + x1) % grid.length];
    return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
  };

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const r =
        sample(u, v, 8) * 0.55 + sample(u, v, 16) * 0.3 + sample(u, v, 32) * 0.15;
      const g = sample(u + 0.31, v + 0.17, 4) * 0.7 + sample(u, v, 8) * 0.3;
      const b = sample(u + 0.63, v + 0.41, 3);
      const a = sample(u + 0.11, v + 0.83, 24);
      const i = (y * S + x) * 4;
      img.data[i] = Math.min(255, r * 255);
      img.data[i + 1] = Math.min(255, g * 255);
      img.data[i + 2] = Math.min(255, b * 255);
      img.data[i + 3] = Math.min(255, a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  sharedNoise = tex;
  return tex;
}

export function createTerrainMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
  });
  const uniforms = {
    uNoise: { value: getTerrainNoiseTexture() },
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = uniforms.uNoise;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPath;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vPath;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vPath = aPath;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vWNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uNoise;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vPath;

        vec3 meeca_splat(vec3 base) {
          vec3 n = normalize(vWNormal);
          float slope = 1.0 - n.y;
          float h = vWPos.y;

          float detail  = texture2D(uNoise, vWPos.xz * 0.085).r;
          float macro   = texture2D(uNoise, vWPos.xz * 0.0075 + vec2(0.31, 0.77)).g;
          float forestN = texture2D(uNoise, vWPos.xz * 0.0045 + vec2(0.63, 0.19)).b;
          float wisp    = texture2D(uNoise, vWPos.xz * 0.05 + vec2(0.09, 0.52)).a;

          vec3 meadow = mix(vec3(0.263, 0.520, 0.250), vec3(0.380, 0.640, 0.300), detail);
          meadow = mix(meadow, vec3(0.560, 0.640, 0.270), wisp * 0.35);           // dry patches
          vec3 forest = mix(vec3(0.145, 0.360, 0.205), vec3(0.215, 0.455, 0.240), detail);
          vec3 rock   = mix(vec3(0.430, 0.400, 0.360), vec3(0.560, 0.530, 0.485), macro);
          vec3 snow   = mix(vec3(0.880, 0.920, 0.960), vec3(0.985, 0.995, 1.000), detail);
          vec3 sand   = mix(vec3(0.760, 0.690, 0.480), vec3(0.860, 0.800, 0.590), detail);
          vec3 dirt   = mix(vec3(0.470, 0.375, 0.245), vec3(0.575, 0.470, 0.315), detail);
          vec3 alpine = mix(vec3(0.360, 0.480, 0.300), vec3(0.470, 0.560, 0.340), detail);

          // base biome blend
          vec3 col = meadow;
          float forestMask = smoothstep(0.42, 0.68, forestN) * smoothstep(74.0, 40.0, h);
          col = mix(col, forest, forestMask);
          col = mix(col, alpine, smoothstep(62.0, 82.0, h) * (1.0 - forestMask));

          // rock on steep slopes
          float rockMask = smoothstep(0.30, 0.48, slope + (macro - 0.5) * 0.12);
          col = mix(col, rock, rockMask);

          // snow line (noise-wobbled)
          float snowMask = smoothstep(104.0, 132.0, h + (macro - 0.5) * 34.0);
          snowMask *= 1.0 - smoothstep(0.5, 0.72, slope);
          col = mix(col, snow, snowMask);

          // lowland shore sand
          float shoreMask = (1.0 - smoothstep(4.0, 8.5, h)) * (1.0 - smoothstep(0.18, 0.34, slope));
          col = mix(col, sand, shoreMask * (1.0 - snowMask));

          // dirt paths
          col = mix(col, dirt, smoothstep(0.25, 0.75, vPath));

          // gentle large-scale tint variation
          col *= mix(0.94, 1.06, macro);
          return col;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `diffuseColor.rgb *= meeca_splat(diffuseColor.rgb);`
      );
  };
  mat.customProgramCacheKey = () => 'mecoa-terrain';
  return mat;
}
