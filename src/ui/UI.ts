/**
 * UI manager: screen transitions, menu / loading / HUD / settings / credits
 * wiring. All markup lives in index.html; this module only adds behaviour.
 */
import type { Game, GameState } from '../core/Game';
import { settings, type Settings } from '../core/Settings';
import { audio } from '../audio/AudioEngine';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id.startsWith('#') ? id.slice(1) : id) as T;

export class UI {
  private currentScreen = 'menu';
  private settingsReturn: 'menu' | 'pause' = 'menu';

  constructor(private game: Game) {}

  boot(): void {
    // ---- game callbacks ----
    this.game.onProgress = (done, total, label) => {
      const pct = Math.round((done / total) * 100);
      $('loading-bar').style.width = `${pct}%`;
      $('loading-label').textContent = `${pct}% — loading ${label}`;
    };
    this.game.onReady = () => {
      $('loading-bar').style.width = '100%';
      $('loading-label').textContent = 'Ready';
    };
    this.game.onPrompt = (text) => {
      const prompt = $('prompt');
      const btn = $('btn-interact');
      if (text) {
        $('prompt-text').textContent = text;
        prompt.classList.remove('hidden');
        btn.classList.remove('hidden');
        $('interact-label').textContent = text;
      } else {
        prompt.classList.add('hidden');
        btn.classList.add('hidden');
      }
    };
    this.game.onLocation = (name) => {
      const toast = $('location-toast');
      $('location-name').textContent = name;
      toast.classList.remove('hidden');
      // retrigger animation
      void toast.offsetWidth;
      toast.style.animation = 'none';
      void toast.offsetWidth;
      toast.style.animation = '';
      window.setTimeout(() => toast.classList.add('hidden'), 4300);
    };
    this.game.onToast = (text) => this.showToast(text);
    this.game.onStateChange = (state) => this.onState(state);

    // ---- menu ----
    $('btn-play').addEventListener('click', () => {
      audio.uiClick();
      this.startPlay();
    });
    $('btn-settings').addEventListener('click', () => {
      audio.uiClick();
      this.settingsReturn = 'menu';
      this.show('settings');
    });
    $('btn-credits').addEventListener('click', () => {
      audio.uiClick();
      this.show('credits');
    });

    // ---- pause ----
    $('btn-resume').addEventListener('click', () => {
      audio.uiClick();
      this.game.togglePause();
    });
    $('btn-pause-settings').addEventListener('click', () => {
      audio.uiClick();
      this.settingsReturn = 'pause';
      this.show('settings');
    });
    $('btn-save-quit').addEventListener('click', () => {
      audio.uiClick();
      this.game.quitToMenu();
    });

    // ---- settings back ----
    $('btn-settings-back').addEventListener('click', () => {
      audio.uiClick();
      this.show(this.settingsReturn);
    });
    $('btn-credits-back').addEventListener('click', () => {
      audio.uiClick();
      this.show('menu');
    });

    this.wireSettings();
    this.show('menu');
  }

  private async startPlay(): Promise<void> {
    if (this.game.state === 'loading' || this.game.state === 'playing') return;
    // ensure the world is ready (init runs in background at boot)
    if (!this.ready) {
      this.show('loading');
      $('loading-label').textContent = 'Preparing the world…';
      while (!this.ready) {
        await new Promise((r) => setTimeout(r, 120));
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    this.game.enterPlaying();
  }

  ready = false;

  markReady(): void {
    this.ready = true;
  }

  private onState(state: GameState): void {
    switch (state) {
      case 'menu':
        this.show('menu');
        break;
      case 'loading':
        this.show('loading');
        break;
      case 'playing':
        this.show('hud');
        break;
      case 'paused':
        this.show('pause');
        break;
    }
  }

  private show(name: string): void {
    this.currentScreen = name;
    const map: Record<string, string> = {
      menu: 'screen-menu',
      loading: 'screen-loading',
      hud: 'screen-hud',
      pause: 'screen-pause',
      settings: 'screen-settings',
      credits: 'screen-credits',
    };
    for (const id of Object.values(map)) document.getElementById(id)?.classList.remove('active');
    // hud stays visible under overlays
    if (name === 'pause' || name === 'settings' || name === 'credits') {
      document.getElementById('screen-hud')?.classList.add('active');
    }
    const el = document.getElementById(map[name]);
    el?.classList.add('active');
    void this.currentScreen;
  }

  private showToast(text: string): void {
    const toast = $('toast');
    toast.textContent = text;
    toast.classList.remove('hidden');
    window.clearTimeout(this._toastTimer);
    this._toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2600);
  }
  private _toastTimer = 0;

  /* ------------------------------------------------------- settings ------- */

  private wireSettings(): void {
    const s = settings;

    // tabs
    document.querySelectorAll<HTMLButtonElement>('.settings-tabs .tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.tab-page').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        document.querySelector(`.tab-page[data-page="${tab.dataset.tab}"]`)?.classList.add('active');
      });
    });

    const num = (id: string): number => Number(($(id) as HTMLInputElement).value);

    // graphics
    const quality = $('set-quality') as HTMLSelectElement;
    quality.value = s.value.quality;
    quality.addEventListener('change', () => {
      s.applyPreset(quality.value as Settings['quality']);
      this.syncSettingsUI();
      this.game.applyAllSettings();
      audio.uiClick();
    });

    const bindRange = (
      id: string,
      key: keyof Settings,
      apply: (v: number) => void,
      format: (v: number) => string,
      valId?: string
    ) => {
      const el = $(id) as HTMLInputElement;
      el.value = String((s.value[key] as number) * (key === 'resolutionScale' || key === 'vegetationDensity' ? 100 : 1));
      if (valId) $(valId).textContent = format(Number(el.value));
      el.addEventListener('input', () => {
        const raw = Number(el.value);
        const v = key === 'resolutionScale' || key === 'vegetationDensity' ? raw / 100 : raw;
        s.set(key, v as Settings[typeof key]);
        if (valId) $(valId).textContent = format(raw);
        apply(v);
      });
    };

    bindRange('set-resolution', 'resolutionScale', () => this.game.applyAllSettings(), (v) => `${v}%`, '#set-resolution-val');
    bindRange('set-viewdistance', 'viewDistance', () => this.game.applyAllSettings(), (v) => `${v} chunks`, '#set-viewdistance-val');
    bindRange('set-vegetation', 'vegetationDensity', () => this.game.applyAllSettings(), (v) => `${v}%`, '#set-vegetation-val');

    const shadows = $('set-shadows') as HTMLInputElement;
    shadows.checked = s.value.shadows;
    shadows.addEventListener('change', () => {
      s.set('shadows', shadows.checked);
      this.game.applyAllSettings();
    });

    // audio
    const vol = (id: string, key: keyof Settings) => {
      const el = $(id) as HTMLInputElement;
      el.value = String(Math.round((s.value[key] as number) * 100));
      el.addEventListener('input', () => {
        s.set(key, (Number(el.value) / 100) as Settings[typeof key]);
        audio.setVolumes({
          master: s.value.volumeMaster,
          music: s.value.volumeMusic,
          env: s.value.volumeEnv,
          char: s.value.volumeChar,
          muted: s.value.muted,
        });
      });
    };
    vol('set-vol-master', 'volumeMaster');
    vol('set-vol-music', 'volumeMusic');
    vol('set-vol-env', 'volumeEnv');
    vol('set-vol-char', 'volumeChar');
    const mute = $('set-mute') as HTMLInputElement;
    mute.checked = s.value.muted;
    mute.addEventListener('change', () => {
      s.set('muted', mute.checked);
      audio.setVolumes({ muted: mute.checked });
    });

    // camera
    const sens = $('set-sensitivity') as HTMLInputElement;
    sens.value = String(Math.round(s.value.sensitivity * 100));
    $('#set-sensitivity-val').textContent = `${sens.value}%`;
    sens.addEventListener('input', () => {
      s.set('sensitivity', Number(sens.value) / 100);
      $('#set-sensitivity-val').textContent = `${sens.value}%`;
      this.game.applyAllSettings();
    });

    const camd = $('set-camdistance') as HTMLInputElement;
    camd.value = String(Math.round(s.value.camDistance * 100));
    $('#set-camdistance-val').textContent = `${camd.value}%`;
    camd.addEventListener('input', () => {
      s.set('camDistance', Number(camd.value) / 100);
      $('#set-camdistance-val').textContent = `${camd.value}%`;
    });

    const invY = $('set-inverty') as HTMLInputElement;
    invY.checked = s.value.invertY;
    invY.addEventListener('change', () => {
      s.set('invertY', invY.checked);
      this.game.applyAllSettings();
    });

    // controls
    const joy = $('set-joystick') as HTMLInputElement;
    joy.value = String(Math.round(s.value.joystickScale * 100));
    $('#set-joystick-val').textContent = `${joy.value}%`;
    joy.addEventListener('input', () => {
      s.set('joystickScale', Number(joy.value) / 100);
      $('#set-joystick-val').textContent = `${joy.value}%`;
      this.game.applyAllSettings();
    });

    const btn = $('set-buttons') as HTMLInputElement;
    btn.value = String(Math.round(s.value.buttonScale * 100));
    $('#set-buttons-val').textContent = `${btn.value}%`;
    btn.addEventListener('input', () => {
      s.set('buttonScale', Number(btn.value) / 100);
      $('#set-buttons-val').textContent = `${btn.value}%`;
      this.game.applyAllSettings();
    });
  }

  private syncSettingsUI(): void {
    const s = settings.value;
    ($('set-quality') as HTMLSelectElement).value = s.quality;
    ($('set-shadows') as HTMLInputElement).checked = s.shadows;
    ($('set-resolution') as HTMLInputElement).value = String(Math.round(s.resolutionScale * 100));
    ($('set-viewdistance') as HTMLInputElement).value = String(s.viewDistance);
    ($('set-vegetation') as HTMLInputElement).value = String(Math.round(s.vegetationDensity * 100));
    $('#set-resolution-val').textContent = `${Math.round(s.resolutionScale * 100)}%`;
    $('#set-viewdistance-val').textContent = `${s.viewDistance} chunks`;
    $('#set-vegetation-val').textContent = `${Math.round(s.vegetationDensity * 100)}%`;
  }

  setOfflineStatus(text: string, ready: boolean): void {
    const el = $('offline-status');
    el.textContent = text;
    el.classList.toggle('ready', ready);
  }
}
