/**
 * Civica boot: build the model, restore a save if there is one, wire renderer,
 * input, UI and audio together, then run the frame loop.
 */
import './ui/styles.css';
import { City } from './sim/City';
import { CityRenderer } from './render/Renderer';
import { Input } from './input/Input';
import { UI } from './ui/UI';
import { SaveSystem, Settings, loadSettings, saveSettings } from './core/SaveSystem';
import { AudioEngine } from './audio/Audio';
import { TOOL_BY_ID } from './sim/defs';

interface SavedGame {
  city: Record<string, unknown>;
  camera?: { x: number; z: number; zoom: number; yaw: number };
  savedAt?: number;
}

const SLOT = 'main';
const AUTOSAVE_MS = 45_000;

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const boot = document.getElementById('boot') as HTMLElement;

const saveSystem = new SaveSystem(1);
let settings: Settings = loadSettings();

const city = new City(Date.now());
const saved = saveSystem.read<SavedGame>(SLOT);
let restored = false;
if (saved?.city) {
  try {
    city.load(saved.city);
    restored = true;
  } catch (err) {
    console.warn('[Civica] save could not be loaded', err);
  }
}

const renderer = new CityRenderer(canvas, city, {
  shadows: settings.shadows && settings.quality !== 'low',
  showGrid: settings.showGrid,
  pixelRatio: window.devicePixelRatio || 1,
});
renderer.rig.restore(saved?.camera ?? null);
renderer.setOptions({
  shadows: settings.shadows && settings.quality !== 'low',
  pixelRatio: settings.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2),
});

if (restored) {
  const handler = () => {
    canvas.focus();
    boot.classList.add('is-hidden');
    window.setTimeout(() => boot.remove(), 500);
  };
  window.setTimeout(handler, 260);
} else {
  window.setTimeout(() => {
    boot.classList.add('is-hidden');
    window.setTimeout(() => boot.remove(), 500);
  }, 420);
}

const audio = new AudioEngine();
audio.setEnabled(settings.audio);

const saveGame = (quiet = false): void => {
  if (!saveSystem.available) {
    if (!quiet) ui?.toast('Storage is blocked in this browser', 'warn');
    return;
  }
  const payload: SavedGame = {
    city: city.serialize(),
    camera: renderer.rig.serialize(),
    savedAt: Date.now(),
  };
  const ok = saveSystem.write(SLOT, payload);
  if (!quiet && ok) ui?.toast('City saved', 'good');
};

const ui = new UI({
  city,
  renderer,
  audio,
  settings,
  onSettings: (patch) => {
    settings = { ...settings, ...patch };
    saveSettings(settings);
    audio.setEnabled(settings.audio);
    renderer.setOptions({
      shadows: settings.shadows && settings.quality !== 'low',
      showGrid: settings.showGrid,
      pixelRatio: settings.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    });
    if (settings.quality !== 'low' && settings.shadows) renderer.setOptions({ shadows: true });
    ui.toast('Settings updated', 'good');
  },
  save: () => saveGame(),
  newCity: () => {
    saveSystem.clear(SLOT);
    renderer.rig.centerOn(0, 0);
    renderer.rig.setYawIndex(0);
    renderer.rig.zoomBy(1);
    renderer.rebuildAll();
  },
  hasSave: () => saveSystem.has(SLOT),
  loadSave: () => {
    const data = saveSystem.read<SavedGame>(SLOT);
    if (!data?.city) {
      ui.toast('No save found', 'warn');
      return;
    }
    city.load(data.city);
    renderer.rig.restore(data.camera ?? null);
    renderer.rebuildAll();
    ui.refreshStats();
    ui.toast('City loaded', 'good');
  },
  install: () => {
    void promptInstall();
  },
  canInstall: () => Boolean(deferredPrompt),
  saveInfo: () => {
    const info = saveSystem.info(SLOT);
    if (!info) return 'Not saved yet';
    const date = new Date(info.savedAt);
    return `Saved ${date.toLocaleDateString()} ${date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  },
});

const input = new Input(canvas, renderer, city, {
  getTool: () => ui.getTool(),
  canApply: (tool, x, y) => city.reasonCannotApply(tool, x, y) === null,
  apply: (tool, x, y) => {
    const ok = city.applyTool(tool, x, y);
    if (ok) {
      if (tool === 'bulldoze') audio.bulldoze();
      else audio.place();
      ui.refreshStats();
      if (TOOL_BY_ID.get(tool)?.structure) audio.build();
    } else {
      audio.error();
      const reason = city.reasonCannotApply(tool, x, y);
      if (reason) ui.toast(reason, 'warn');
    }
  },
  select: (x, y) => ui.selectTile(x, y),
  setToolByShortcut: (key) => ui.setToolByShortcut(key),
  togglePause: () => city.setSpeed(city.speed > 0 ? 0 : 1),
  rotate: (step) => {
    renderer.rig.rotate(step);
    audio.click();
  },
  zoom: (factor) => renderer.rig.zoomBy(factor),
});

// Audio needs a user gesture before the context can start.
const wakeAudio = (): void => {
  audio.unlock();
  if (settings.audio) audio.startPad();
  window.removeEventListener('pointerdown', wakeAudio);
  window.removeEventListener('keydown', wakeAudio);
};
window.addEventListener('pointerdown', wakeAudio);
window.addEventListener('keydown', wakeAudio);

/** PWA install flow. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferredPrompt: BeforeInstallPromptEvent | null = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event as BeforeInstallPromptEvent;
});

async function promptInstall(): Promise<void> {
  if (deferredPrompt) {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    ui.toast(choice.outcome === 'accepted' ? 'Installing Civica…' : 'Install dismissed', 'info');
    return;
  }
  ui.toast('Use your browser menu → “Install app” or “Add to Home Screen”', 'info');
}

window.addEventListener('appinstalled', () => {
  ui.toast('Civica installed — it works offline now', 'good');
});

// Service worker: production builds only (dev HMR and SW caching don't mix).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('[Civica] service worker registration failed', err);
    });
  });
}

// Autosave + save on hide/unload.
let lastAutosave = performance.now();
window.setInterval(() => {
  if (!settings.autosave) return;
  if (performance.now() - lastAutosave < AUTOSAVE_MS) return;
  lastAutosave = performance.now();
  saveGame(true);
}, 5000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && settings.autosave) saveGame(true);
});
window.addEventListener('pagehide', () => {
  if (settings.autosave) saveGame(true);
});

// Keep the canvas crisp after a device rotate / window resize.
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 220));

// ── frame loop ────────────────────────────────────────────────────────────
let last = performance.now();
let frames = 0;
let fpsClock = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.12, (now - last) / 1000);
  last = now;

  city.update(dt);
  renderer.render(dt);
  ui.update();

  frames += 1;
  if (now - fpsClock > 2000) {
    const fps = (frames * 1000) / (now - fpsClock);
    document.documentElement.dataset.fps = fps.toFixed(0);
    frames = 0;
    fpsClock = now;
  }

  requestAnimationFrame(frame);
}

renderer.resize();
requestAnimationFrame(frame);

// Debug handle for headless QA and curious players (window.civica in devtools).
interface CivicaDebug {
  city: City;
  renderer: CityRenderer;
  ui: UI;
  save: () => void;
  settings: Settings;
  version: string;
}
(window as unknown as { civica: CivicaDebug }).civica = {
  city,
  renderer,
  ui,
  save: () => saveGame(),
  settings,
  version: '0.1.0',
};

if (restored) {
  window.setTimeout(() => ui.toast('Welcome back, mayor. Your city is safe.', 'good'), 900);
} else {
  window.setTimeout(() => ui.toast('Lay a road, then zone beside it', 'info'), 900);
}

// Expose a tiny smoke-test hook used by scripts/smoke-test.mjs.
(window as unknown as { civicaReady: boolean }).civicaReady = true;
