/**
 * Versioned local save data (localStorage).
 * Guards against corrupted / incompatible data: unknown versions are ignored,
 * malformed JSON falls back to a fresh save.
 */
export interface SaveData {
  version: number;
  updatedAt: number;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
  };
  cameraMode: 'first' | 'third';
  playtime: number; // seconds
  discovered: string[]; // location ids
}

export const SAVE_VERSION = 1;
const KEY = 'mecoa.save.v1';

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (!data || typeof data !== 'object' || data.version !== SAVE_VERSION) return null;
    if (typeof data.player?.x !== 'number' || !Number.isFinite(data.player.x)) return null;
    if (typeof data.player?.y !== 'number' || !Number.isFinite(data.player.y)) return null;
    if (typeof data.player?.z !== 'number' || !Number.isFinite(data.player.z)) return null;
    return data;
  } catch {
    return null;
  }
}

export function writeSave(data: SaveData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
