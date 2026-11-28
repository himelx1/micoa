#!/usr/bin/env node
/**
 * Numeric sanity check for the retargeted UAL clips: loads the real Rogue.glb skeleton,
 * plays each baked clip through three's AnimationMixer, and verifies joint positions
 * stay plausible (finite, unit quaternions, head above hips for upright clips, etc.).
 * Run: node scripts/verify-retarget.mjs
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function parseGlb(buf) {
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

/** Build a plain Object3D hierarchy straight from glTF JSON — no loader/browser APIs needed. */
function buildGraph(json) {
  const objs = new Map();
  json.nodes.forEach((n, i) => {
    const o = new THREE.Object3D();
    o.name = n.name || `node_${i}`;
    if (n.translation) o.position.fromArray(n.translation);
    if (n.quaternion) o.quaternion.fromArray(n.quaternion);
    if (n.scale) o.scale.fromArray(n.scale);
    objs.set(i, o);
  });
  json.nodes.forEach((n, i) => {
    const parent = objs.get(i);
    (n.children || []).forEach((c) => parent.add(objs.get(c)));
  });
  const roots = [...objs.values()].filter((o) => !o.parent);
  const scene = new THREE.Group();
  roots.forEach((r) => scene.add(r));
  return scene;
}

function quatLenOk(q) {
  return Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 0.01;
}

async function main() {
  const payload = JSON.parse(await readFile(join(root, 'public/assets/animations/ual_retargeted.json'), 'utf8'));
  const rogueJson = parseGlb(await readFile(join(root, 'public/assets/characters/Rogue.glb')));
  const scene = buildGraph(rogueJson);

  const bones = new Map();
  const restPose = [];
  scene.traverse((o) => {
    if (o.name) bones.set(o.name, o);
    restPose.push([o, o.quaternion.clone()]);
  });

  let failures = 0;
  const uprightClips = ['Climb_Idle_Loop', 'Climb_Up_Loop', 'Climb_Down_Loop', 'Climb_Left_Loop', 'Climb_Right_Loop'];

  for (const [name, clip] of Object.entries(payload.clips)) {
    // unit quaternion check
    let unitOk = true;
    for (const tr of Object.values(clip.tracks)) {
      for (let i = 0; i < tr.q.length; i += 4) {
        if (!quatLenOk(tr.q.slice(i, i + 4))) { unitOk = false; }
      }
    }

    const tracks = [];
    for (const [bone, tr] of Object.entries(clip.tracks)) {
      if (!bones.has(bone)) { console.error(`  ✗ ${name}: missing bone ${bone}`); failures++; continue; }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, tr.t, tr.q));
    }
    const animClip = new THREE.AnimationClip(name, clip.duration, tracks);
    const mixer = new THREE.AnimationMixer(scene);
    const action = mixer.clipAction(animClip);
    action.setLoop(THREE.LoopRepeat, Infinity).play();

    let finite = true;
    let minHeadHipY = Infinity;
    let maxRootSwing = 0;
    const samples = 8;
    for (let s = 0; s <= samples; s++) {
      const t = (clip.duration * s) / samples;
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      const head = bones.get('head');
      const hips = bones.get('hips');
      const root = bones.get('root');
      if (!head || !hips || !root) { failures++; finite = false; break; }
      const hp = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
      const pp = new THREE.Vector3().setFromMatrixPosition(hips.matrixWorld);
      for (const v of [hp, pp]) if (!Number.isFinite(v.x + v.y + v.z)) finite = false;
      if (uprightClips.includes(name)) minHeadHipY = Math.min(minHeadHipY, hp.y - pp.y);
      // root world orientation swing (how far the body tips from upright)
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      maxRootSwing = Math.max(maxRootSwing, up.y);
    }

    const problems = [];
    if (!unitOk) problems.push('non-unit quaternions');
    if (!finite) problems.push('non-finite transforms');
    if (uprightClips.includes(name) && minHeadHipY < 0.2) problems.push(`head not above hips (Δy=${minHeadHipY.toFixed(3)})`);
    if (problems.length) {
      failures++;
      console.error(`✗ ${name}: ${problems.join('; ')}`);
    } else {
      const extra = uprightClips.includes(name)
        ? `min head-hip Δy ${minHeadHipY.toFixed(2)}m`
        : `max root up.y ${maxRootSwing.toFixed(2)}`;
      console.log(`✓ ${name} (${clip.duration.toFixed(2)}s, ${tracks.length} tracks) — ${extra}`);
    }
    mixer.stopAllAction();
    // restore rest pose for the next clip
    for (const [o, q] of restPose) o.quaternion.copy(q);
  }

  if (failures) { console.error(`\n${failures} clip(s) failed verification`); process.exit(1); }
  console.log('\nall retargeted clips passed numeric verification');
}

main().catch((e) => { console.error(e); process.exit(1); });
