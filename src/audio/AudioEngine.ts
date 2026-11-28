/**
 * Audio: everything is synthesized with WebAudio — no audio files, fully
 * offline, tiny memory footprint.
 *
 * Buses: master → (music | environment | character).
 * Ambience layers: wind, birds, water, village murmur, cave drone — mixed
 * live from the player's surroundings. Music is a gentle generative pad.
 */
import { clamp } from '../core/utils';

export type Surface = 'grass' | 'stone' | 'wood' | 'sand';

interface Volumes {
  master: number;
  music: number;
  env: number;
  char: number;
  muted: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private envBus!: GainNode;
  private charBus!: GainNode;

  private volumes: Volumes = { master: 0.9, music: 0.7, env: 0.8, char: 0.8, muted: false };
  private started = false;

  // ambience
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private birdTimer = 0;
  private waterGain!: GainNode;
  private waterFilter!: BiquadFilterNode;
  private villageGain!: GainNode;
  private caveGain!: GainNode;
  private caveDelay!: DelayNode;

  // music
  private musicGain!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private musicTimer = 0;
  private chordIndex = 0;
  private musicOn = true;

  // surroundings (set by Game each frame)
  private altitude = 0;
  private waterProx = 0;
  private waterfallProx = 0;
  private villageProx = 0;
  private inForest = false;
  private inCave = false;
  private dayTime = 1;

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture. */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    } catch {
      return;
    }
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.envBus = ctx.createGain();
    this.charBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.envBus.connect(this.master);
    this.charBus.connect(this.master);

    // --- wind layer ---
    const noiseBuf = this.makeNoiseBuffer(4);
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.envBus);
    windSrc.start();

    // slow LFO on wind
    const windLFO = ctx.createOscillator();
    windLFO.frequency.value = 0.11;
    const windLFOGain = ctx.createGain();
    windLFOGain.gain.value = 0.035;
    windLFO.connect(windLFOGain).connect(this.windGain.gain);
    windLFO.start();

    // --- water layer ---
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = noiseBuf;
    waterSrc.loop = true;
    waterSrc.playbackRate.value = 1.4;
    this.waterFilter = ctx.createBiquadFilter();
    this.waterFilter.type = 'lowpass';
    this.waterFilter.frequency.value = 1100;
    this.waterGain = ctx.createGain();
    this.waterGain.gain.value = 0;
    waterSrc.connect(this.waterFilter).connect(this.waterGain).connect(this.envBus);
    waterSrc.start();

    // --- village murmur ---
    const vilSrc = ctx.createBufferSource();
    vilSrc.buffer = noiseBuf;
    vilSrc.loop = true;
    vilSrc.playbackRate.value = 0.7;
    const vilFilter = ctx.createBiquadFilter();
    vilFilter.type = 'bandpass';
    vilFilter.frequency.value = 520;
    vilFilter.Q.value = 1.4;
    this.villageGain = ctx.createGain();
    this.villageGain.gain.value = 0;
    vilSrc.connect(vilFilter).connect(this.villageGain).connect(this.envBus);
    vilSrc.start();

    // --- cave drone + echo send ---
    this.caveGain = ctx.createGain();
    this.caveGain.gain.value = 0;
    const drone = ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 58;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.05;
    drone.connect(droneGain).connect(this.caveGain);
    drone.start();
    this.caveDelay = ctx.createDelay(1);
    this.caveDelay.delayTime.value = 0.29;
    const fb = ctx.createGain();
    fb.gain.value = 0.45;
    this.caveDelay.connect(fb).connect(this.caveDelay);
    this.caveDelay.connect(this.envBus);
    this.caveGain.connect(this.envBus);
    this.caveGain.connect(this.caveDelay);

    // --- music ---
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.0;
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1400;
    this.musicGain.connect(this.musicFilter).connect(this.musicBus);
    this.musicTimer = 0;

    this.applyVolumes();
    this.started = true;
  }

  private noiseBuffers = new Map<number, AudioBuffer>();

  private makeNoiseBuffer(seconds: number): AudioBuffer {
    const key = Math.round(seconds * 1000);
    const cached = this.noiseBuffers.get(key);
    if (cached) return cached;
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02; // brown-ish
      data[i] = last * 3.2;
    }
    this.noiseBuffers.set(key, buf);
    return buf;
  }

  applyVolumes(v?: Partial<Volumes>): void {
    if (v) Object.assign(this.volumes, v);
    if (!this.ctx) return;
    const { master, music, env, char, muted } = this.volumes;
    const m = muted ? 0 : master;
    this.master.gain.value = m;
    this.musicBus.gain.value = music;
    this.envBus.gain.value = env;
    this.charBus.gain.value = char;
  }

  setVolumes(v: Partial<Volumes>): void {
    this.applyVolumes(v);
  }

  setMusicEnabled(on: boolean): void {
    this.musicOn = on;
  }

  /* --------------------------------------------------- surroundings ------- */

  setSurroundings(s: {
    altitude: number;
    waterProx: number;
    waterfallProx: number;
    villageProx: number;
    inForest: boolean;
    inCave: boolean;
    dayTime?: number;
  }): void {
    this.altitude = s.altitude;
    this.waterProx = clamp(s.waterProx, 0, 1);
    this.waterfallProx = clamp(s.waterfallProx, 0, 1);
    this.villageProx = clamp(s.villageProx, 0, 1);
    this.inForest = s.inForest;
    this.inCave = s.inCave;
    this.dayTime = s.dayTime ?? 1;
  }

  /* --------------------------------------------------------- update ------- */

  update(dt: number): void {
    if (!this.ctx || !this.started) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    // wind: stronger at altitude
    const windTarget = 0.03 + clamp((this.altitude - 25) / 120, 0, 1) * 0.14 + (this.inCave ? -0.02 : 0);
    this.windGain.gain.setTargetAtTime(Math.max(0.01, windTarget), t, 0.6);
    this.windFilter.frequency.setTargetAtTime(380 + this.altitude * 1.4, t, 0.6);

    // water: proximity (waterfall louder + brighter)
    const waterTarget = this.waterProx * 0.10 + this.waterfallProx * 0.22;
    this.waterGain.gain.setTargetAtTime(waterTarget, t, 0.35);
    this.waterFilter.frequency.setTargetAtTime(900 + this.waterfallProx * 3600, t, 0.4);

    // village murmur
    this.villageGain.gain.setTargetAtTime(this.villageProx * 0.075, t, 0.5);

    // cave
    this.caveGain.gain.setTargetAtTime(this.inCave ? 0.5 : 0, t, 0.8);

    // --- birds ---
    this.birdTimer -= dt;
    if (this.birdTimer <= 0 && this.inForest && !this.inCave) {
      this.birdTimer = 0.6 + Math.random() * 2.6;
      if (Math.random() < 0.65 * this.dayTime) this.chirp();
    }

    // occasional drips in caves
    if (this.inCave && Math.random() < dt * 0.5) this.drip();

    // --- music ---
    if (this.musicOn && this.volumes.music > 0) {
      this.musicTimer -= dt;
      const target = this.volumes.muted ? 0 : 0.16;
      this.musicGain.gain.setTargetAtTime(target, t, 1.2);
      if (this.musicTimer <= 0) {
        this.musicTimer = 5.5 + Math.random() * 2;
        this.playChord();
      }
    } else {
      this.musicGain.gain.setTargetAtTime(0, t, 0.8);
    }
  }

  /* ------------------------------------------------------------ sfx ------- */

  private chirp(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 4);
    const base = 2300 + Math.random() * 1400;
    for (let i = 0; i < notes; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const g = ctx.createGain();
      const start = t + i * (0.07 + Math.random() * 0.06);
      const dur = 0.07 + Math.random() * 0.07;
      const f0 = base * (0.9 + Math.random() * 0.25);
      osc.frequency.setValueAtTime(f0, start);
      osc.frequency.exponentialRampToValueAtTime(f0 * (0.7 + Math.random() * 0.5), start + dur);
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.045, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0004, start + dur);
      osc.connect(g).connect(this.envBus);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }
  }

  private drip(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(1400 + Math.random() * 800, t);
    osc.frequency.exponentialRampToValueAtTime(300, t + 0.18);
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0004, t + 0.3);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.24;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    osc.connect(g);
    g.connect(this.envBus);
    g.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(this.envBus);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  footstep(surface: Surface, running: boolean): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(0.12);
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const vol = running ? 0.16 : 0.1;
    switch (surface) {
      case 'grass':
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        break;
      case 'stone':
        filter.type = 'bandpass';
        filter.frequency.value = 1900;
        filter.Q.value = 1.1;
        break;
      case 'wood':
        filter.type = 'bandpass';
        filter.frequency.value = 700;
        filter.Q.value = 2.4;
        break;
      case 'sand':
        filter.type = 'lowpass';
        filter.frequency.value = 600;
        break;
    }
    src.playbackRate.value = 0.9 + Math.random() * 0.3;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    src.connect(filter).connect(g).connect(this.charBus);
    src.start(t);
    src.stop(t + 0.14);
  }

  jump(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(430, t + 0.12);
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g).connect(this.charBus);
    osc.start(t);
    osc.stop(t + 0.2);
    this.noiseBurst(0.1, 600, 0.06, 'lowpass');
  }

  land(impact: number): void {
    if (!this.ctx) return;
    const vol = clamp(impact / 12, 0.06, 0.3);
    this.noiseBurst(0.16, 320, vol, 'lowpass');
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.14);
    g.gain.setValueAtTime(vol * 0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g).connect(this.charBus);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  splash(): void {
    this.noiseBurst(0.4, 1400, 0.24, 'lowpass', 0.35);
  }

  uiClick(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private noiseBurst(dur: number, freq: number, vol: number, type: BiquadFilterType, rate = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoiseBuffer(dur + 0.05);
    src.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.charBus);
    src.start(t);
    src.stop(t + dur + 0.06);
  }

  /* ---------------------------------------------------------- music ------- */

  private playChord(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    // gentle pentatonic pad progression
    const chords = [
      [220.0, 277.18, 329.63],   // A minor-ish
      [196.0, 246.94, 293.66],   // G
      [174.61, 220.0, 261.63],   // F
      [164.81, 207.65, 261.63],  // E
    ];
    const chord = chords[this.chordIndex % chords.length];
    this.chordIndex++;
    const t = ctx.currentTime;
    for (const freq of chord) {
      for (const detune of [-4, 3]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.05, t + 2.2);
        g.gain.linearRampToValueAtTime(0.0, t + 7.5);
        osc.connect(g).connect(this.musicGain);
        osc.start(t);
        osc.stop(t + 8);
      }
    }
    // soft bell accent
    if (Math.random() < 0.8) {
      const bell = ctx.createOscillator();
      bell.type = 'sine';
      const scale = [440, 523.25, 587.33, 659.25, 783.99];
      bell.frequency.value = scale[Math.floor(Math.random() * scale.length)];
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0, t + 1.5);
      bg.gain.linearRampToValueAtTime(0.045, t + 1.7);
      bg.gain.exponentialRampToValueAtTime(0.0004, t + 5);
      bell.connect(bg).connect(this.musicGain);
      bell.start(t + 1.5);
      bell.stop(t + 5.5);
    }
  }
}

export const audio = new AudioEngine();
