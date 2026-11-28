/**
 * CharacterRig — animation state machine over a humanoid model.
 *
 * The controller only ever talks in semantic states (idle / move / jump /
 * sit / crouch / climb / swim), so the visual model can be swapped without
 * touching movement code.
 *
 * Clip sources:
 *  - embedded clips inside each KayKit character GLB
 *  - extra locomotion clips (Crouching, Sneaking…) from the KayKit animation pack
 *  - retargeted swim/climb clips from Quaternius's Universal Animation Library
 *    (baked to JSON by scripts/extract-ual-clips.mjs)
 */
import * as THREE from 'three';

export type RigState =
  | 'idle' | 'move' | 'air' | 'land'
  | 'sit' | 'crouch' | 'climb' | 'swim';

export interface RigOptions {
  /** retargeted clip JSON (ual_retargeted.json) */
  retargeted?: {
    clips: Record<string, { duration: number; tracks: Record<string, { t: number[]; q: number[] }> }>;
  } | null;
  /** extra GLTF animations (KayKit movement pack) */
  extraClips?: THREE.AnimationClip[];
  /** root-motion nodes whose translation should be stripped */
  rootMotionNodes?: string[];
}

interface Entry {
  clip: THREE.AnimationClip;
  action: THREE.AnimationAction;
}

const FADE = 0.18;

export class CharacterRig {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  private entries = new Map<string, Entry>();
  private current: Entry | null = null;
  private currentName = '';

  // locomotion group weights
  private locoActions: { idle?: THREE.AnimationAction; walk?: THREE.AnimationAction; run?: THREE.AnimationAction } = {};
  private locoWeightTarget = { idle: 1, walk: 0, run: 0 };
  private locoActive = false;

  state: RigState = 'idle';
  private oneShot: THREE.AnimationAction | null = null;

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[], opts: RigOptions = {}) {
    this.root = root;
    // Normalise model height to the physics capsule (1.72 m). KayKit
    // characters import at ~2.2–2.4 m, which misaligns the eye height and
    // makes everything else in the world look tiny.
    const box = new THREE.Box3().setFromObject(root);
    const h = box.max.y - box.min.y;
    if (h > 0.5 && h < 10) root.scale.setScalar(1.72 / h);
    this.mixer = new THREE.AnimationMixer(root);

    const all: THREE.AnimationClip[] = [];
    for (const c of clips) all.push(this.stripRootMotion(c, opts.rootMotionNodes ?? ['root', 'Rig']));
    for (const c of opts.extraClips ?? []) all.push(this.stripRootMotion(c, opts.rootMotionNodes ?? ['root', 'Rig']));
    if (opts.retargeted) {
      for (const [name, data] of Object.entries(opts.retargeted.clips)) {
        all.push(buildClipFromJson(name, data));
      }
    }

    for (const clip of all) {
      if (this.entries.has(clip.name)) continue;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      this.entries.set(clip.name, { clip, action });
    }

    // locomotion trio
    this.locoActions.idle = this.action('Idle') ?? this.action('Idle_A') ?? this.firstAction();
    this.locoActions.walk = this.action('Walking_A') ?? this.action('Walk_Loop');
    this.locoActions.run = this.action('Running_A') ?? this.action('Jog_Fwd_Loop');

    for (const a of [this.locoActions.idle, this.locoActions.walk, this.locoActions.run]) {
      if (!a) continue;
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.enabled = true;
      a.setEffectiveWeight(0);
      a.play();
    }
    this.locoActions.idle?.setEffectiveWeight(1);

    // start in idle
    this.current = this.entries.get('Idle') ?? [...this.entries.values()][0] ?? null;
    this.currentName = 'idle';
    if (this.current) {
      this.current.action.setEffectiveWeight(0);
      this.locoActions.idle?.setEffectiveWeight(1);
    }
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  action(name: string): THREE.AnimationAction | undefined {
    return this.entries.get(name)?.action;
  }

  private firstAction(): THREE.AnimationAction | undefined {
    const first = this.entries.values().next().value;
    return first?.action;
  }

  private stripRootMotion(clip: THREE.AnimationClip, roots: string[]): THREE.AnimationClip {
    const keep = clip.tracks.filter((t) => {
      if (!t.name.endsWith('.position')) return true;
      const node = t.name.slice(0, t.name.lastIndexOf('.'));
      return !roots.includes(node);
    });
    if (keep.length === clip.tracks.length) return clip;
    const c = clip.clone();
    c.tracks = keep;
    return c;
  }

  /** Crossfade to a named clip (exclusive state). */
  private play(name: string, fade = FADE): boolean {
    const entry = this.entries.get(name);
    if (!entry) return false;
    if (this.current === entry && entry.action.isRunning()) return true;

    // fade out locomotion group
    this.fadeLoco({ idle: 0, walk: 0, run: 0 }, fade);
    this.locoActive = false;

    const prev = this.current;
    entry.action.reset();
    entry.action.setEffectiveWeight(1);
    entry.action.enabled = true;
    entry.action.play();
    if (prev && prev !== entry) {
      prev.action.crossFadeTo(entry.action, fade, false);
    }
    this.current = entry;
    this.currentName = name;
    return true;
  }

  private fadeLoco(target: { idle: number; walk: number; run: number }, fade: number): void {
    const apply = (a: THREE.AnimationAction | undefined, w: number) => {
      if (!a) return;
      a.setEffectiveWeight(w);
    };
    apply(this.locoActions.idle, target.idle);
    apply(this.locoActions.walk, target.walk);
    apply(this.locoActions.run, target.run);
    void fade;
  }

  /** Enter locomotion blending (idle/walk/run driven by speed). */
  private enterLoco(): void {
    if (this.locoActive) return;
    const prev = this.current;
    this.current = null;
    if (prev) {
      prev.action.fadeOut(FADE);
    }
    for (const a of [this.locoActions.idle, this.locoActions.walk, this.locoActions.run]) {
      if (!a) continue;
      a.reset();
      a.play();
    }
    this.locoActive = true;
    this.currentName = 'idle';
  }

  /* ---------------------------------------------------- public states ----- */

  /**
   * Locomotion: speed01 in [0,1] (walk↔run), moving flag.
   */
  setLocomotion(speed01: number, moving: boolean): void {
    if (this.state !== 'idle' && this.state !== 'move') return;
    this.state = moving ? 'move' : 'idle';
    this.enterLoco();
    const runW = THREE.MathUtils.clamp((speed01 - 0.35) / 0.65, 0, 1);
    const walkW = moving ? 1 - runW * 0.85 : 0;
    this.locoWeightTarget = {
      idle: moving ? 0 : 1,
      walk: moving ? walkW : 1,
      run: moving ? runW : 0,
    };
  }

  jumpStart(): void {
    if (this.state === 'air') return;
    this.state = 'air';
    if (this.entries.has('Jump_Start')) this.play('Jump_Start', 0.08);
    else this.enterAir();
  }

  private enterAir(): void {
    this.state = 'air';
    const clip = this.entries.has('Jump_Idle') ? 'Jump_Idle' : 'Jump_Full_Short';
    this.play(clip, 0.12);
    const a = this.action(clip);
    a?.setLoop(THREE.LoopRepeat, Infinity);
  }

  airborne(): void {
    if (this.state !== 'air') this.enterAir();
    // keep the air loop running even after Jump_Start finished
    const airEntry = this.entries.get(this.entries.has('Jump_Idle') ? 'Jump_Idle' : 'Jump_Full_Short');
    if (airEntry && this.current !== airEntry) {
      airEntry.action.reset();
      airEntry.action.setEffectiveWeight(1);
      airEntry.action.play();
      if (this.current) this.current.action.crossFadeTo(airEntry.action, 0.1, false);
      this.current = airEntry;
    }
  }

  land(): void {
    this.state = 'idle';
    if (this.entries.has('Jump_Land')) {
      this.play('Jump_Land', 0.1);
      const a = this.action('Jump_Land');
      if (a) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.reset();
        a.play();
        // return to locomotion after the land clip
        const mixer = this.mixer;
        const back = () => {
          if (this.state === 'idle' || this.state === 'move') this.enterLoco();
          mixer.removeEventListener('finished', back);
        };
        mixer.addEventListener('finished', back);
      }
    } else {
      this.enterLoco();
    }
  }

  sit(down: boolean): void {
    if (down) {
      this.state = 'sit';
      const enter = this.entries.has('Sit_Floor_Down') ? 'Sit_Floor_Down' : 'Sit_Floor_Idle';
      this.play(enter, 0.22);
      if (enter === 'Sit_Floor_Down') {
        const a = this.action(enter)!;
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = false;
        const mixer = this.mixer;
        const toIdle = () => {
          this.play('Sit_Floor_Idle', 0.2);
          mixer.removeEventListener('finished', toIdle);
        };
        mixer.addEventListener('finished', toIdle);
      }
    } else {
      if (this.entries.has('Sit_Floor_StandUp')) {
        this.play('Sit_Floor_StandUp', 0.2);
        const a = this.action('Sit_Floor_StandUp')!;
        a.setLoop(THREE.LoopOnce, 1);
        const mixer = this.mixer;
        const back = () => {
          this.enterLoco();
          mixer.removeEventListener('finished', back);
        };
        mixer.addEventListener('finished', back);
      } else {
        this.enterLoco();
      }
      this.state = 'idle';
    }
  }

  setCrouch(on: boolean): void {
    if (on) {
      this.state = 'crouch';
      this.play(this.entries.has('Crouching') ? 'Crouching' : 'Crouch_Idle', 0.16);
    } else if (this.state === 'crouch') {
      this.state = 'idle';
      this.enterLoco();
    }
  }

  setClimb(kind: 'enter' | 'idle' | 'up' | 'down' | 'exit'): void {
    const map: Record<string, string> = {
      enter: 'Climb_Enter',
      idle: 'Climb_Idle_Loop',
      up: 'Climb_Up_Loop',
      down: 'Climb_Down_Loop',
      exit: 'Climb_Exit',
    };
    const clip = map[kind];
    if (!this.entries.has(clip)) return;
    this.state = kind === 'exit' ? 'idle' : 'climb';
    this.play(clip, kind === 'enter' || kind === 'exit' ? 0.14 : 0.2);
    if (kind === 'enter' || kind === 'exit') {
      const a = this.action(clip)!;
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = kind === 'enter';
      const mixer = this.mixer;
      const next = () => {
        mixer.removeEventListener('finished', next);
        if (kind === 'enter' && this.state === 'climb') this.play('Climb_Idle_Loop', 0.15);
        if (kind === 'exit') this.enterLoco();
      };
      mixer.addEventListener('finished', next);
    }
  }

  setSwim(moving: boolean): void {
    this.state = 'swim';
    this.play(moving && this.entries.has('Swim_Fwd_Loop') ? 'Swim_Fwd_Loop' : 'Swim_Idle_Loop', 0.3);
  }

  /** One-shot gesture (wave, cheer…) without leaving the state machine permanently. */
  gesture(name: string): void {
    const entry = this.entries.get(name);
    if (!entry) return;
    const action = entry.action;
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.setEffectiveWeight(1);
    action.fadeIn(0.15).play();
    const mixer = this.mixer;
    const restore = () => {
      mixer.removeEventListener('finished', restore);
      action.fadeOut(0.2);
      if (this.state === 'idle' || this.state === 'move') this.enterLoco();
      else if (this.current) {
        this.current.action.reset().setEffectiveWeight(1).play();
      }
    };
    mixer.addEventListener('finished', restore);
  }

  update(dt: number): void {
    // smooth locomotion weights
    if (this.locoActive) {
      const k = 1 - Math.exp(-dt * 10);
      const l = this.locoWeightTarget;
      const cur = {
        idle: this.locoActions.idle?.getEffectiveWeight() ?? 0,
        walk: this.locoActions.walk?.getEffectiveWeight() ?? 0,
        run: this.locoActions.run?.getEffectiveWeight() ?? 0,
      };
      const next = {
        idle: cur.idle + (l.idle - cur.idle) * k,
        walk: cur.walk + (l.walk - cur.walk) * k,
        run: cur.run + (l.run - cur.run) * k,
      };
      const sum = next.idle + next.walk + next.run || 1;
      this.fadeLoco({ idle: next.idle / sum, walk: next.walk / sum, run: next.run / sum }, 0);
    }
    this.mixer.update(dt);
  }

  /** Dispose mixer listeners when the character is removed. */
  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}

/** Build a three.js clip from the baked retarget JSON. */
export function buildClipFromJson(
  name: string,
  data: { duration: number; tracks: Record<string, { t: number[]; q: number[] }> }
): THREE.AnimationClip {
  const tracks: THREE.QuaternionKeyframeTrack[] = [];
  for (const [bone, tr] of Object.entries(data.tracks)) {
    if (tr.t.length === 0) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, tr.t, tr.q));
  }
  return new THREE.AnimationClip(name, data.duration, tracks);
}
