#!/usr/bin/env node
/**
 * Extracts swim & climb clips from Quaternius's Universal Animation Library (UAL1.glb, CC0)
 * and retargets them onto KayKit's Rig_Medium skeleton (the rig used by the Mecoa characters).
 *
 * Retarget method: for every mapped bone, q_out(t) = q_rest_target * inv(q_rest_source) * q_src(t)
 * i.e. the source animation's delta from its rest pose is replayed on the target's rest pose.
 * Position tracks are dropped (proportions differ); only rotations are baked.
 *
 * Output: public/assets/animations/ual_retargeted.json
 * Run:    node scripts/extract-ual-clips.mjs /path/to/UAL1.glb
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ualPath = process.argv[2] || '/tmp/assetprobe/UAL1.glb';
const roguePath = join(root, 'public', 'assets', 'characters', 'Rogue.glb');
const outPath = join(root, 'public', 'assets', 'animations', 'ual_retargeted.json');

/** UAL (UE-style) bone name -> KayKit Rig_Medium bone name */
const BONE_MAP = {
  pelvis: 'hips',
  spine_01: 'spine',
  spine_02: 'chest',
  Head: 'head',
  upperarm_l: 'upperarm.l',
  lowerarm_l: 'lowerarm.l',
  hand_l: 'hand.l',
  upperarm_r: 'upperarm.r',
  lowerarm_r: 'lowerarm.r',
  hand_r: 'hand.r',
  thigh_l: 'upperleg.l',
  calf_l: 'lowerleg.l',
  foot_l: 'foot.l',
  ball_l: 'toes.l',
  thigh_r: 'upperleg.r',
  calf_r: 'lowerleg.r',
  foot_r: 'foot.r',
  ball_r: 'toes.r',
  root: 'root',
};

const CLIPS = [
  'Swim_Idle_Loop',
  'Swim_Fwd_Loop',
  'Climb_Idle_Loop',
  'Climb_Up_Loop',
  'Climb_Down_Loop',
  'Climb_Left_Loop',
  'Climb_Right_Loop',
  'Climb_Enter',
  'Climb_Exit',
  'ClimbLedge',
];

function parseGlb(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
  return { json, bin };
}

function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const compType = acc.componentType;
  const comps = { 5126: 4, 5123: 1, 5125: 1, 5121: 1 }[compType];
  if (acc.type !== 'SCALAR' && acc.type !== 'VEC4') throw new Error('unexpected accessor type ' + acc.type);
  const n = acc.count * (acc.type === 'VEC4' ? 4 : 1);
  const out = new Float64Array(n);
  if (compType === 5126) {
    const src = new Float32Array(bin.buffer, bin.byteOffset + start, n);
    for (let i = 0; i < n; i++) out[i] = src[i];
  } else if (compType === 5123) {
    const src = new Uint16Array(bin.buffer, bin.byteOffset + start, n);
    for (let i = 0; i < n; i++) out[i] = src[i];
  } else throw new Error('unsupported componentType ' + compType);
  return { data: out, count: acc.count };
}

function nodeMap(json) {
  const m = new Map();
  json.nodes.forEach((n, i) => { if (n.name) m.set(n.name, i); });
  return m;
}

/** rest local quaternion of a node */
function restQuat(json, nodeIndex) {
  const n = json.nodes[nodeIndex];
  return n.quaternion || [0, 0, 0, 1];
}

function inv(q) { return [-q[0], -q[1], -q[2], q[3]]; }
function mul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

async function main() {
  const ual = parseGlb(await readFile(ualPath));
  const rogue = parseGlb(await readFile(roguePath));
  const ualNodes = nodeMap(ual.json);
  const rogueNodes = nodeMap(rogue.json);

  // verify every target bone exists on the character
  for (const t of Object.values(BONE_MAP)) {
    if (!rogueNodes.has(t)) throw new Error(`target rig is missing bone: ${t}`);
  }

  const clipsOut = {};
  let skippedTracks = 0;

  for (const clipName of CLIPS) {
    const clip = ual.json.animations.find((a) => a.name === clipName);
    if (!clip) { console.warn(`! clip not found: ${clipName}`); continue; }
    const tracks = {};
    for (const anim of clip.channels) {
      const sam = clip.samplers[anim.sampler];
      const path = anim.target.path;
      if (path !== 'rotation') continue;
      const srcIdx = anim.target.node;
      const srcName = ual.json.nodes[srcIdx]?.name;
      const dstName = srcName ? BONE_MAP[srcName] : undefined;
      if (!dstName) { skippedTracks++; continue; }
      if (!rogueNodes.has(dstName)) { skippedTracks++; continue; }

      const times = readAccessor(ual.json, ual.bin, sam.input);
      const rots = readAccessor(ual.json, ual.bin, sam.output);
      const srcRest = restQuat(ual.json, srcIdx);
      const dstRest = restQuat(rogue.json, rogueNodes.get(dstName));
      const fix = mul(dstRest, inv(srcRest));

      const q = [];
      const t = [];
      for (let i = 0; i < times.count; i++) {
        const s = [rots.data[i * 4], rots.data[i * 4 + 1], rots.data[i * 4 + 2], rots.data[i * 4 + 3]];
        const out = mul(fix, s);
        // normalize
        const len = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
        q.push(out[0] / len, out[1] / len, out[2] / len, out[3] / len);
        t.push(times.data[i]);
      }
      tracks[dstName] = { t: t.map((x) => +x.toFixed(4)), q: q.map((x) => +x.toFixed(5)) };
    }
    const duration = Math.max(0, ...Object.values(tracks).map((tr) => tr.t[tr.t.length - 1] || 0));
    clipsOut[clipName] = { duration: +duration.toFixed(4), tracks };
    console.log(`✓ ${clipName}: ${Object.keys(tracks).length} tracks, ${duration.toFixed(2)}s`);
  }

  const payload = {
    source: 'Quaternius Universal Animation Library 1 (CC0 1.0)',
    sourceFile: 'UAL1.glb',
    retarget: 'rest-pose delta onto KayKit Rig_Medium',
    boneMap: BONE_MAP,
    clips: clipsOut,
  };
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(payload));
  const size = (await readFile(outPath)).length;
  console.log(`\nwrote ${outPath} (${(size / 1024).toFixed(0)} KB), skipped ${skippedTracks} unmapped tracks`);
}

main().catch((e) => { console.error(e); process.exit(1); });
