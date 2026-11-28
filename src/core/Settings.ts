/**
 * User settings: graphics, audio, camera, controls.
 * Persisted to localStorage; quality presets expand into concrete renderer values.
 */
export interface Settings {
  quality: 'low' | 'medium' | 'high';
  resolutionScale: number; // 0.5 – 1.0
  shadows: boolean;
  viewDistance: number;    // chunk radius (2–6)
  vegetationDensity: number; // 0.3 – 1.0
  volumeMaster: number;    // 0 – 1
  volumeMusic: number;
  volumeEnv: number;
  volumeChar: number;
  muted: boolean;
  sensitivity: number;     // 0.2 – 2.0
  camDistance: number;     // 0.2 – 0.8 (mapped to world meters)
  invertY: boolean;
  joystickScale: number;   // 0.7 – 1.3
  buttonScale: number;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'medium',
  resolutionScale: 1,
  shadows: true,
  viewDistance: 4,
  vegetationDensity: 0.8,
  volumeMaster: 0.9,
  volumeMusic: 0.7,
  volumeEnv: 0.8,
  volumeChar: 0.8,
  muted: false,
  sensitivity: 1,
  camDistance: 0.45,
  invertY: false,
  joystickScale: 1,
  buttonScale: 1,
};

const KEY = 'mecoa.settings.v1';

export class SettingsStore {
  value: Settings;

  constructor() {
    this.value = { ...DEFAULT_SETTINGS, ...this.load() };
  }

  private load(): Partial<Settings> | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Partial<Settings>;
    } catch {
      /* corrupted settings — fall back to defaults */
    }
    return null;
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* storage may be unavailable (private mode) — settings stay in memory */
    }
  }

  set<K extends keyof Settings>(key: K, val: Settings[K]): void {
    this.value[key] = val;
    this.save();
  }

  /** Apply a named quality preset (keeps user overrides for resolution etc.). */
  applyPreset(q: Settings['quality']): void {
    const preset: Record<Settings['quality'], Partial<Settings>> = {
      low: { quality: 'low', shadows: false, viewDistance: 3, vegetationDensity: 0.4, resolutionScale: 0.7 },
      medium: { quality: 'medium', shadows: true, viewDistance: 4, vegetationDensity: 0.8, resolutionScale: 1 },
      high: { quality: 'high', shadows: true, viewDistance: 5, vegetationDensity: 1, resolutionScale: 1 },
    };
    Object.assign(this.value, preset[q]);
    this.save();
  }
}

export const settings = new SettingsStore();
