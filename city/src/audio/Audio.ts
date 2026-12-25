/**
 * Tiny WebAudio layer: short synthesised blips for placing and bulldozing, plus
 * an optional low-volume city pad. No audio files, so nothing extra to cache.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private padVoices: OscillatorNode[] = [];
  private padGain: GainNode | null = null;
  enabled = true;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(enabled ? 0.5 : 0, this.ctx.currentTime, 0.05);
    }
    if (!enabled) this.stopPad();
  }

  private blip(freq: number, duration: number, type: OscillatorType, gain: number, slideTo?: number): void {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click(): void {
    this.blip(520, 0.06, 'triangle', 0.05, 460);
  }

  place(): void {
    this.blip(320, 0.12, 'sine', 0.09, 520);
    this.blip(660, 0.1, 'triangle', 0.04, 780);
  }

  build(): void {
    this.blip(220, 0.22, 'sine', 0.07, 330);
  }

  bulldoze(): void {
    this.blip(180, 0.16, 'sawtooth', 0.05, 90);
  }

  error(): void {
    this.blip(160, 0.12, 'square', 0.035, 120);
  }

  good(): void {
    this.blip(560, 0.1, 'sine', 0.05, 840);
    this.blip(840, 0.14, 'triangle', 0.035, 1120);
  }

  /** Soft three-note pad; starts only after the first user gesture. */
  startPad(): void {
    if (!this.enabled || this.padVoices.length) return;
    this.unlock();
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.padGain = this.ctx.createGain();
    this.padGain.gain.setValueAtTime(0.0001, now);
    this.padGain.gain.exponentialRampToValueAtTime(0.028, now + 3);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    this.padGain.connect(filter).connect(this.master);
    for (const freq of [110, 164.81, 220, 329.63]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 8;
      osc.connect(this.padGain);
      osc.start(now);
      this.padVoices.push(osc);
    }
  }

  stopPad(): void {
    if (!this.ctx || !this.padGain) return;
    const now = this.ctx.currentTime;
    this.padGain.gain.setTargetAtTime(0.0001, now, 0.4);
    for (const osc of this.padVoices) {
      try {
        osc.stop(now + 1.2);
      } catch {
        /* already stopped */
      }
    }
    this.padVoices = [];
    this.padGain = null;
  }
}
