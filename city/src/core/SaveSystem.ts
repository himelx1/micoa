/** Persistence: one JSON blob per slot in localStorage, versioned so a future
 *  save format change can be rejected cleanly instead of corrupting a city. */

export interface SaveEnvelope<T> {
  version: number;
  savedAt: number;
  game: string;
  data: T;
}

const PREFIX = 'civica';

export class SaveSystem {
  constructor(private readonly version = 1) {}

  private key(slot: string): string {
    return `${PREFIX}:save:${slot}`;
  }

  write<T>(slot: string, data: T): boolean {
    const envelope: SaveEnvelope<T> = {
      version: this.version,
      savedAt: Date.now(),
      game: 'civica',
      data,
    };
    try {
      localStorage.setItem(this.key(slot), JSON.stringify(envelope));
      return true;
    } catch (err) {
      console.warn('[SaveSystem] write failed (storage full or blocked?)', err);
      return false;
    }
  }

  read<T>(slot: string): T | null {
    try {
      const raw = localStorage.getItem(this.key(slot));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SaveEnvelope<T>;
      if (parsed.game !== 'civica' || parsed.version !== this.version) return null;
      return parsed.data;
    } catch (err) {
      console.warn('[SaveSystem] read failed', err);
      return null;
    }
  }

  info(slot: string): { savedAt: number; version: number } | null {
    try {
      const raw = localStorage.getItem(this.key(slot));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SaveEnvelope<unknown>;
      return { savedAt: parsed.savedAt, version: parsed.version };
    } catch {
      return null;
    }
  }

  clear(slot: string): void {
    try {
      localStorage.removeItem(this.key(slot));
    } catch {
      /* ignore */
    }
  }

  has(slot: string): boolean {
    return this.info(slot) !== null;
  }

  get available(): boolean {
    try {
      const probe = `${PREFIX}:probe`;
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  }
}

/** Player preferences live outside the save game so they survive a new city. */
export interface Settings {
  quality: 'low' | 'medium' | 'high';
  shadows: boolean;
  audio: boolean;
  autosave: boolean;
  showGrid: boolean;
  invertPan: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'medium',
  shadows: true,
  audio: true,
  autosave: true,
  showGrid: true,
  invertPan: false,
};

const SETTINGS_KEY = `${PREFIX}:settings`;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
