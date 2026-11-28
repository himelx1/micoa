#!/usr/bin/env node
/**
 * Mecoa asset fetcher — downloads the third-party CC0/CC-BY models used by the game
 * from their GitHub mirrors into public/assets/.
 *
 * Usage:
 *   GH_TOKEN=$(gh auth token) node scripts/fetch-assets.mjs
 *   (or set GITHUB_TOKEN; unauthenticated runs are rate-limited and may fail)
 *
 * Every source is listed with its license in docs/THIRD_PARTY_ASSETS.md.
 * Idempotent: existing files are skipped unless --force is passed.
 */
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'public', 'assets');
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const FORCE = process.argv.includes('--fail-missing') || process.argv.includes('--force');

/** @type {{repo:string, ref?:string, path:string, dest:string}[]} */
const FILES = [
  // --- KayKit Adventurers Character Pack (CC0, Kay Lousberg) — player + NPCs ---
  ...['Rogue', 'Rogue_Hooded', 'Knight', 'Mage', 'Barbarian'].map((n) => ({
    repo: 'KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0',
    path: `addons/kaykit_character_pack_adventures/Characters/gltf/${n}.glb`,
    dest: `characters/${n}.glb`,
  })),
  // --- KayKit Character Animations (CC0) — extra locomotion clips on Rig_Medium ---
  {
    repo: 'NoLimitNexus/game-models',
    path: 'library/animations/Rig_Medium_MovementAdvanced.glb',
    dest: 'animations/Rig_Medium_MovementAdvanced.glb',
  },

  // --- Quaternius Ultimate Animated Animal Pack (CC0) ---
  ...['Deer', 'Fox', 'Stag', 'Wolf'].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/animals_pack/${n}.glb`,
    dest: `animals/${n}.glb`,
  })),
  // --- Quaternius Wild Animals (CC0) ---
  ...['rabbit', 'boar'].map((n) => ({
    repo: 'StateDev08/War-of-the-Kindom-Mobile',
    path: `client/assets/models/quaternius/animals/${n}.glb`,
    dest: `animals/${n}.glb`,
  })),
  // --- Quaternius Animated Fish Pack (CC0) ---
  ...['Fish1', 'Fish2', 'Fish3'].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/fish_pack/${n}.glb`,
    dest: `animals/${n}.glb`,
  })),
  // --- Poly models via verdance mirror (CC-BY 3.0 — attribution required, see credits UI) ---
  ...['squirrel', 'bluebird', 'swallow', 'bee'].map((n) => ({
    repo: 'Mariusfaitducode/verdance',
    path: `assets/animals/${n}.glb`,
    dest: `animals/${n}.glb`,
  })),

  // --- Quaternius Ultimate Nature Pack (CC0) ---
  ...[
    'CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5',
    'CommonTree_Autumn_2', 'CommonTree_Autumn_4', 'CommonTree_Dead_1',
    'BirchTree_1', 'BirchTree_2', 'BirchTree_3', 'BirchTree_4', 'BirchTree_5',
    'BirchTree_Autumn_3', 'BirchTree_Dead_2',
    'PineTree_1', 'PineTree_2', 'PineTree_3', 'PineTree_4', 'PineTree_5',
    'Willow_1', 'Willow_2', 'Willow_3',
    'Bush_1', 'Bush_2', 'BushBerries_1', 'BushBerries_2',
    'Rock_1', 'Rock_2', 'Rock_3', 'Rock_4', 'Rock_5', 'Rock_6', 'Rock_7',
    'Rock_Moss_1', 'Rock_Moss_2', 'Rock_Moss_3', 'Rock_Moss_4', 'Rock_Moss_5', 'Rock_Moss_6', 'Rock_Moss_7',
    'TreeStump', 'TreeStump_Moss', 'WoodLog', 'WoodLog_Moss',
    'Grass', 'Grass_2', 'Grass_Short', 'Flowers',
    'Plant_1', 'Plant_2', 'Plant_3', 'Plant_4', 'Plant_5',
    'Lilypad', 'Wheat',
  ].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/nature_pack/${n}.glb`,
    dest: `nature/${n}.glb`,
  })),

  // --- Quaternius Medieval Village Pack (CC0) ---
  ...[
    'House_1', 'House_2', 'House_3', 'House_4', 'Inn', 'Bell_Tower', 'Blacksmith',
    'Mill', 'Stable', 'Gazebo', 'Well', 'MarketStand_1', 'MarketStand_2',
    'Cart', 'Barrel', 'Crate', 'Fence', 'Bench_1', 'Bench_2', 'Bonfire_Lit',
    'Hay', 'Stairs', 'Path_Square', 'Path_Straight', 'Door_Straight', 'Door_Round',
    'Window_1', 'Window_2', 'Window_3', 'Window_4',
    'Rock_1', 'Rock_2', 'Rock_3', 'Bell', 'Cauldron', 'Smoke',
    'Package_1', 'Package_2', 'Bag', 'Bags', 'Bag_Open',
  ].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/medieval_village_pack/${n}.glb`,
    dest: `village/${n}.glb`,
  })),

  // --- Quaternius Ultimate Textured Buildings Pack (CC0) ---
  ...['House1', 'House2', 'Building1_Large', 'Building1_Small', 'Building2_Large', 'Building3_Big', 'Building4'].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/buildings_pack_2/${n}.glb`,
    dest: `buildings/${n}.glb`,
  })),

  // --- Quaternius Modular Medieval Buildings Pack (CC0) — towers, walls, gate, bridge ---
  ...[
    'Bridge', 'PointyTower', 'LargeTower', 'Watchtower', 'WatchTowerWRoof',
    'WallEntrance', 'TallWallEntrance', 'Tunnel', 'WallBricks', 'TallWallBricks',
    'SmallTower', 'WindowGothic',
  ].map((n) => ({
    repo: 'trebeljahr/quaternius-showcase',
    path: `public/glb/modular_medieval_buildings_pack/${n}.glb`,
    dest: `buildings/${n}.glb`,
  })),
];

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function fetchFile({ repo, path, dest }) {
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = {
    Accept: 'application/vnd.github.raw',
    'User-Agent': 'mecoa-asset-fetcher',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${repo}/${path}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error(`suspiciously small file: ${dest}`);
  const out = join(OUT, dest);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, buf);
  return buf.length;
}

let ok = 0, skipped = 0, failed = 0;
for (const f of FILES) {
  const out = join(OUT, f.dest);
  if (!FORCE && (await exists(out))) { skipped++; continue; }
  try {
    const size = await fetchFile(f);
    ok++;
    console.log(`✓ ${f.dest} (${(size / 1024).toFixed(0)} KB)`);
  } catch (e) {
    failed++;
    console.error(`✗ ${f.dest}: ${e.message}`);
  }
}
console.log(`\ndone: ${ok} downloaded, ${skipped} skipped, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
