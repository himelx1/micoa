/**
 * Game — top-level orchestrator. Owns the loop and the systems, wires input
 * to the player, and moves between menu / loading / playing / paused states.
 */
import * as THREE from 'three';
import { GameRenderer } from '../engine/Renderer';
import { Atmosphere } from '../engine/Atmosphere';
import { AssetManager, windUniforms } from '../assets/AssetManager';
import { ASSET_MANIFEST } from '../assets/manifest';
import { HeightField } from '../world/HeightField';
import { Structures, type Interactable } from '../world/Structures';
import { WaterSystem } from '../world/Water';
import { ChunkManager } from '../world/ChunkManager';
import { PlayerController } from '../gameplay/PlayerController';
import { CharacterRig } from '../gameplay/CharacterRig';
import { CameraRig } from '../gameplay/CameraRig';
import { NPCManager } from '../gameplay/NPC';
import { WildlifeManager } from '../gameplay/Wildlife';
import { Controls } from '../input/Controls';
import { audio } from '../audio/AudioEngine';
import { settings } from './Settings';
import { loadSave, writeSave, type SaveData, SAVE_VERSION } from './SaveSystem';
import { bus } from './EventBus';
import { LAKES, POIS, RIVERS, WATERFALLS, SPAWN } from '../world/WorldData';
import { clamp } from './utils';

export type GameState = 'menu' | 'loading' | 'playing' | 'paused';

export class Game {
  state: GameState = 'menu';
  private renderer!: GameRenderer;
  private atmosphere!: Atmosphere;
  private assets = new AssetManager();
  private hf = new HeightField();
  private structures!: Structures;
  private water!: WaterSystem;
  private chunks!: ChunkManager;
  private player!: PlayerController;
  private rig!: CharacterRig;
  private playerRoot!: THREE.Object3D;
  private cameraRig!: CameraRig;
  private npcs!: NPCManager;
  private wildlife!: WildlifeManager;
  private controls!: Controls;

  private raf = 0;
  private lastTime = 0;
  private playtime = 0;
  private saveTimer = 0;
  private discovered = new Set<string>();
  private currentLocation = '';
  private promptTarget: Interactable | null = null;
  private charVisible = true;
  private retargetedClips: RetargetedClips | null = null;

  onProgress: ((done: number, total: number, label: string) => void) | null = null;
  onReady: (() => void) | null = null;
  onPrompt: ((text: string | null) => void) | null = null;
  onLocation: ((name: string) => void) | null = null;
  onToast: ((text: string) => void) | null = null;
  onStateChange: ((state: GameState) => void) | null = null;

  async init(canvas: HTMLCanvasElement): Promise<void> {
    this.renderer = new GameRenderer(canvas, settings.value);
    this.atmosphere = new Atmosphere(this.renderer.scene);

    // retargeted swim/climb clips (small JSON baked at build time)
    this.retargetedClips = await loadRetargeted();

    // load all models with progress
    await this.assets.loadManifest(ASSET_MANIFEST, (p) => {
      this.onProgress?.(p.done, p.total, p.label);
    });

    // world
    this.structures = new Structures(this.renderer.scene, this.hf, this.assets);
    this.structures.build();

    this.water = new WaterSystem(this.atmosphere.sunDir);
    this.water.build();
    this.renderer.scene.add(this.water.group);

    this.chunks = new ChunkManager(
      this.renderer.scene,
      this.hf,
      this.assets,
      this.structures.exclusions()
    );
    this.applyGraphicsSettings();

    // player
    this.playerRoot = this.assets.cloneCharacter('characters/Rogue');
    const playerGltf = this.assets.gltf('characters/Rogue');
    this.rig = new CharacterRig(this.playerRoot, playerGltf.animations ?? [], {
      retargeted: this.retargetedClips,
      extraClips: this.assets.has('animations/Rig_Medium_MovementAdvanced')
        ? this.assets.gltf('animations/Rig_Medium_MovementAdvanced').animations ?? []
        : [],
    });
    this.renderer.scene.add(this.playerRoot);

    this.player = new PlayerController(this.hf, this.structures, this.rig);
    this.cameraRig = new CameraRig(this.renderer.camera, this.hf, this.structures);
    this.cameraRig.sensitivity = settings.value.sensitivity;

    // spawn from save or default
    const save = loadSave();
    if (save) {
      this.player.spawn(save.player.x, save.player.z, save.player.yaw);
      this.player.position.y = Math.max(save.player.y, this.hf.heightAt(save.player.x, save.player.z));
      this.cameraRig.yaw = save.player.yaw;
      this.cameraRig.mode = save.cameraMode;
      for (const id of save.discovered ?? []) this.discovered.add(id);
      this.playtime = save.playtime ?? 0;
    } else {
      const y = this.hf.heightAt(SPAWN.x, SPAWN.z);
      this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
      void y;
      this.cameraRig.yaw = SPAWN.yaw;
    }

    // world life
    this.npcs = new NPCManager(this.renderer.scene, this.hf, this.structures, this.assets);
    this.npcs.spawnAll();
    this.wildlife = new WildlifeManager(this.renderer.scene, this.hf, this.assets);

    // input
    this.controls = new Controls(
      {
        onJump: () => this.player?.queueJump(),
        onInteract: () => this.tryInteract(),
        onToggleCamera: () => this.cameraRig?.toggleMode(),
        onPause: () => this.togglePause(),
        onSit: () => this.trySitToggle(),
        onCrouchToggle: () => this.controls?.toggleCrouch(),
      },
      { joystickScale: settings.value.joystickScale, buttonScale: settings.value.buttonScale }
    );
    this.controls.setSensitivity(settings.value.sensitivity);
    this.controls.onCamDistanceDelta = (d) => {
      settings.set('camDistance', clamp(settings.value.camDistance + d * 0.06, 0.2, 0.8));
      this.cameraRig.distance = 2.2 + settings.value.camDistance * 8;
    };
    this.cameraRig.distance = 2.2 + settings.value.camDistance * 8;
    this.cameraRig.smoothDistance = this.cameraRig.distance;

    // player → audio/rig hooks
    this.player.onJump = () => audio.jump();
    this.player.onLand = () => audio.land(6);
    this.player.onEnterWater = () => audio.splash();
    this.player.onFootstep = (speed) => {
      const biome = this.hf.biomeAt(this.player.position.x, this.player.position.z);
      const w = this.hf.waterAt(this.player.position.x, this.player.position.z);
      const surface = w ? 'sand' : biome === 'rock' || biome === 'alpine' ? 'stone' : 'grass';
      audio.footstep(surface, speed > 4);
    };

    // first frame of streaming
    this.chunks.update(this.player.position.x, this.player.position.z);

    this.onReady?.();
    this.startLoop();
  }

  /* ------------------------------------------------------- state ---------- */

  setState(s: GameState): void {
    this.state = s;
    this.onStateChange?.(s);
  }

  enterPlaying(): void {
    audio.init();
    audio.setMusicEnabled(true);
    this.setState('playing');
  }

  togglePause(): void {
    if (this.state === 'playing') {
      this.saveNow();
      this.setState('paused');
    } else if (this.state === 'paused') {
      this.setState('playing');
    }
  }

  quitToMenu(): void {
    this.saveNow();
    this.setState('menu');
    audio.setMusicEnabled(true);
  }

  /* ------------------------------------------------------- saving --------- */

  saveNow(): void {
    const data: SaveData = {
      version: SAVE_VERSION,
      updatedAt: Date.now(),
      player: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        yaw: this.player.yaw,
      },
      cameraMode: this.cameraRig.mode === 'first' ? 'first' : 'third',
      playtime: this.playtime,
      discovered: [...this.discovered],
    };
    writeSave(data);
    bus.emit('save', data);
  }

  /* ----------------------------------------------------- interaction ------ */

  private tryInteract(): void {
    if (this.state !== 'playing') return;
    const it = this.promptTarget ?? this.player.findInteractable();
    if (!it) return;
    switch (it.kind) {
      case 'bench':
      case 'ladder':
        this.player.interact(it);
        break;
      case 'shrine':
        this.rig.gesture('Interact');
        this.onToast?.('You feel a quiet blessing wash over you.');
        break;
      case 'campfire':
        this.rig.gesture('Interact');
        this.onToast?.('The fire is warm and welcoming.');
        break;
      case 'viewpoint':
        this.rig.gesture('Cheering');
        this.onToast?.('The whole kingdom stretches out before you.');
        break;
    }
    audio.uiClick();
  }

  private trySitToggle(): void {
    if (this.state !== 'playing') return;
    if (this.player.mode === 'sit') {
      this.player.stopSit();
      return;
    }
    const it = this.player.findInteractable();
    if (it && it.kind === 'bench') this.player.interact(it);
    else if (it && it.kind === 'ladder') this.player.interact(it);
  }

  /* -------------------------------------------------------- loop ---------- */

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      let dt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      if (dt > 0.1) dt = 0.1;

      this.frame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private frame(dt: number): void {
    windUniforms.uTime.value += dt;

    if (this.state === 'playing') {
      this.playtime += dt;
      this.saveTimer += dt;
      if (this.saveTimer > 20) {
        this.saveTimer = 0;
        this.saveNow();
      }

      // input
      const input = this.controls.consume();
      this.cameraRig.rotate(input.cameraDX, input.cameraDY);

      this.player.update(
        dt,
        {
          x: input.moveX,
          y: input.moveY,
          run: input.run,
          jump: input.jumpQueued,
          crouch: input.crouch,
        },
        this.cameraRig.yaw
      );

      // rig follows player transform
      this.playerRoot.position.copy(this.player.position);
      this.playerRoot.rotation.y = this.player.yaw;
      this.rig.update(dt);

      // camera
      this.cameraRig.distance = 2.2 + settings.value.camDistance * 8;
      this.cameraRig.update(
        dt,
        this.player.position,
        this.player.headY,
        (v) => { this.charVisible = v; this.playerRoot.visible = v; }
      );

      // world streaming + life
      this.chunks.update(this.player.position.x, this.player.position.z);
      this.npcs.update(dt, this.player.position);
      this.wildlife.update(dt, this.player.position);
      this.water.update(windUniforms.uTime.value);
      this.atmosphere.update(dt, this.player.position, settings.value.quality);

      // interaction prompt
      const target = this.player.findInteractable();
      if (target !== this.promptTarget) {
        this.promptTarget = target;
        this.onPrompt?.(target ? target.label : null);
      }

      // location discovery
      this.checkLocation();

      // audio surroundings
      this.updateAudioSurroundings(dt);
    } else {
      // keep the world gently alive in menus (camera orbits slowly)
      this.water.update(windUniforms.uTime.value);
      if (this.state === 'menu') {
        this.cameraRig.yaw += dt * 0.04;
        this.cameraRig.update(dt, this.player.position, this.player.headY, () => undefined);
      }
      this.atmosphere.update(dt, this.player.position, settings.value.quality);
      if (this.state === 'paused') {
        // freeze: don't advance systems, just render
      }
    }

    audio.update(dt);
    this.renderer.render();
  }

  private checkLocation(): void {
    const p = this.player.position;
    for (const poi of POIS) {
      const d = Math.hypot(p.x - poi.x, p.z - poi.z);
      if (d < poi.flattenRadius * 1.15) {
        if (this.currentLocation !== poi.id) {
          this.currentLocation = poi.id;
          const first = !this.discovered.has(poi.id);
          this.discovered.add(poi.id);
          this.onLocation?.(poi.name);
          if (first && this.discovered.size > 1) {
            this.onToast?.(`Discovered: ${poi.name}`);
          }
        }
        return;
      }
    }
    this.currentLocation = '';
  }

  private updateAudioSurroundings(dt: number): void {
    const p = this.player.position;

    // water proximity
    let waterProx = 0;
    for (const lake of LAKES) {
      const edge = Math.hypot(p.x - lake.x, p.z - lake.z) - lake.radius;
      waterProx = Math.max(waterProx, 1 - clamp(edge / 55, 0, 1));
    }
    for (const river of RIVERS) {
      for (let i = 0; i < river.points.length - 1; i++) {
        const a = river.points[i], b = river.points[i + 1];
        const d = distToSeg(p.x, p.z, a.x, a.z, b.x, b.z) - river.width;
        waterProx = Math.max(waterProx, 1 - clamp(d / 40, 0, 1));
      }
    }
    let waterfallProx = 0;
    for (const f of WATERFALLS) {
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      waterfallProx = Math.max(waterfallProx, 1 - clamp(d / 55, 0, 1));
    }

    // village proximity
    let villageProx = 0;
    for (const poi of POIS) {
      if (poi.kind !== 'village' && poi.kind !== 'town' && poi.kind !== 'castle' && poi.kind !== 'temple') continue;
      const d = Math.hypot(p.x - poi.x, p.z - poi.z);
      villageProx = Math.max(villageProx, 1 - clamp(d / (poi.flattenRadius * 2), 0, 1));
    }

    const biome = this.hf.biomeAt(p.x, p.z);
    const cave = POIS.find((q) => q.id === 'cave')!;
    const inCave = Math.hypot(p.x - cave.x, p.z - cave.z) < 16;

    audio.setSurroundings({
      altitude: p.y,
      waterProx,
      waterfallProx,
      villageProx,
      inForest: biome === 'forest',
      inCave,
    });
    void dt;
  }

  /* ------------------------------------------------------ settings -------- */

  applyGraphicsSettings(): void {
    this.renderer.applySettings(settings.value);
    const view = settings.value.viewDistance;
    const veg = clamp(Math.round(view * 0.75), 1, view);
    if (this.chunks) this.chunks.setRadii(view, veg);
    if (this.chunks) this.chunks.density = settings.value.vegetationDensity;
  }

  applyAllSettings(): void {
    this.applyGraphicsSettings();
    if (this.cameraRig) {
      this.cameraRig.sensitivity = settings.value.sensitivity;
      this.cameraRig.invertY = settings.value.invertY;
    }
    if (this.controls) {
      this.controls.setSensitivity(settings.value.sensitivity);
      this.controls.setScales(settings.value.joystickScale, settings.value.buttonScale);
    }
    audio.setVolumes({
      master: settings.value.volumeMaster,
      music: settings.value.volumeMusic,
      env: settings.value.volumeEnv,
      char: settings.value.volumeChar,
      muted: settings.value.muted,
    });
  }

  /* -------------------------------------------------------- misc ---------- */

  isSaveAvailable(): boolean {
    return loadSave() !== null;
  }

  get failedAssets(): string[] {
    return this.assets.failedIds;
  }

  get playtimeSeconds(): number {
    return this.playtime;
  }
}

function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export interface RetargetedClips {
  clips: Record<string, { duration: number; tracks: Record<string, { t: number[]; q: number[] }> }>;
}

/** Fetch the baked retarget JSON (null if missing — swim/climb fall back). */
async function loadRetargeted(): Promise<RetargetedClips | null> {
  try {
    const res = await fetch('./assets/animations/ual_retargeted.json');
    if (!res.ok) return null;
    return (await res.json()) as RetargetedClips;
  } catch {
    return null;
  }
}
