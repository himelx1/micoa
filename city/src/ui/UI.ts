/**
 * UI — the DOM shell around the 3D view: HUD, build toolbar, overlays, side
 * panel, tile inspector, toasts, modals and the settings sheet.
 *
 * The UI owns the selected tool and reads the simulation; it never mutates
 * tiles itself (that goes through Input → City.applyTool).
 */
import { City } from '../sim/City';
import { CityRenderer, describeTile } from '../render/Renderer';
import { AudioEngine } from '../audio/Audio';
import { Settings } from '../core/SaveSystem';
import {
  TOOLS,
  TOOL_BY_ID,
  ToolId,
  Overlay,
  STRUCTURES,
  STRUCTURE_BY_ID,
  MILESTONES,
  ToolDef,
} from '../sim/defs';
import { icon } from './icons';

export interface UIDeps {
  city: City;
  renderer: CityRenderer;
  audio: AudioEngine;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  save: () => void;
  newCity: () => void;
  hasSave: () => boolean;
  loadSave: () => void;
  install: () => void;
  canInstall: () => boolean;
  saveInfo: () => string;
}

type PanelTab = 'city' | 'budget' | 'services' | 'guide';

const OVERLAYS: { id: Overlay; label: string }[] = [
  { id: 'none', label: 'City' },
  { id: 'zones', label: 'Zones' },
  { id: 'power', label: 'Power' },
  { id: 'water', label: 'Water' },
  { id: 'services', label: 'Services' },
  { id: 'land', label: 'Land value' },
  { id: 'pollution', label: 'Pollution' },
];

const fmtMoney = (value: number): string => {
  const v = Math.round(value);
  const sign = v < 0 ? '−' : '';
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}§${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}§${(abs / 1000).toFixed(1)}k`;
  return `${sign}§${abs.toLocaleString('en-US')}`;
};

const fmtInt = (value: number): string => Math.round(value).toLocaleString('en-US');

export class UI {
  tool: ToolId = 'inspect';
  overlay: Overlay = 'none';

  private panelTab: PanelTab | null = null;
  private selected: { x: number; y: number } | null = null;
  private lastStatsPaint = 0;
  private lastHudPaint = 0;
  private toastCount = 0;
  private modalOpen = false;
  private deps: UIDeps;

  private hud!: HTMLElement;
  private toolbar!: HTMLElement;
  private overlayBar!: HTMLElement;
  private panel!: HTMLElement;
  private panelBody!: HTMLElement;
  private inspector!: HTMLElement;
  private toasts!: HTMLElement;
  private modalRoot!: HTMLElement;
  private installBtn: HTMLButtonElement | null = null;

  constructor(deps: UIDeps) {
    this.deps = deps;
    this.build();
    const { city } = deps;

    city.events.on('toast', (payload) => {
      const toast = payload as { text: string; kind: string };
      this.toast(toast.text, toast.kind);
    });
    city.events.on('month', () => {
      this.refreshStats();
      this.refreshPanel();
      this.refreshInspector();
    });
    city.events.on('speed', () => this.refreshHud(true));
    city.events.on('changed', () => {
      this.refreshInspector();
      this.refreshToolbar();
    });

    this.refreshHud(true);
    this.refreshStats();
    this.refreshToolbar();
    this.setOverlay('none');
  }

  // ── shell construction ──────────────────────────────────────────────────

  private build(): void {
    const app = document.getElementById('app') ?? document.body;

    this.hud = document.createElement('header');
    this.hud.className = 'hud';
    this.hud.innerHTML = `
      <div class="hud__left">
        <div class="brand">
          <span class="brand__mark">${icon('layers')}</span>
          <span class="brand__text">Civica</span>
        </div>
        <button class="city-name" data-act="rename" title="Rename city">
          <span id="city-name">New Civica</span>
          <span class="city-name__pen">✎</span>
        </button>
      </div>
      <div class="hud__stats">
        <div class="stat" data-tip="Treasury">
          <span class="stat__ico">${icon('money')}</span>
          <span class="stat__val" id="stat-money">§24,000</span>
          <span class="stat__delta" id="stat-net">+0</span>
        </div>
        <div class="stat" data-tip="Population">
          <span class="stat__ico">${icon('people')}</span>
          <span class="stat__val" id="stat-pop">0</span>
        </div>
        <div class="stat" data-tip="Happiness">
          <span class="stat__ico">${icon('mood')}</span>
          <span class="stat__val" id="stat-mood">70%</span>
        </div>
        <div class="stat stat--date" data-tip="Date">
          <span class="stat__ico">${icon('calendar')}</span>
          <span class="stat__val" id="stat-date">January · Year 1</span>
        </div>
      </div>
      <div class="hud__right">
        <div class="speeds" role="group" aria-label="Simulation speed">
          <button class="speed is-active" data-speed="0" title="Pause (space)">${icon('pause')}</button>
          <button class="speed" data-speed="1" title="Normal speed">1×</button>
          <button class="speed" data-speed="2" title="Fast">2×</button>
          <button class="speed" data-speed="4" title="Fastest">4×</button>
        </div>
        <button class="btn btn--ghost" data-act="panel" data-tab="city">${icon('chart')}<span class="btn__label">City</span></button>
        <button class="btn btn--ghost" data-act="panel" data-tab="budget">${icon('money')}<span class="btn__label">Budget</span></button>
        <button class="btn btn--ghost btn--icon" data-act="menu" aria-label="Menu">${icon('menu')}</button>
      </div>
      <div class="monthbar"><i id="monthbar"></i></div>
    `;
    app.appendChild(this.hud);

    this.overlayBar = document.createElement('div');
    this.overlayBar.className = 'overlaybar';
    this.overlayBar.innerHTML = OVERLAYS.map(
      (o) => `<button class="chip${o.id === 'none' ? ' is-active' : ''}" data-overlay="${o.id}">${o.label}</button>`,
    ).join('');
    app.appendChild(this.overlayBar);

    this.toolbar = document.createElement('nav');
    this.toolbar.className = 'toolbar';
    this.toolbar.setAttribute('aria-label', 'Build tools');
    this.toolbar.innerHTML = TOOLS.map((tool) => this.toolButton(tool)).join('');
    app.appendChild(this.toolbar);

    this.panel = document.createElement('aside');
    this.panel.className = 'panel';
    this.panel.innerHTML = `
      <div class="panel__head">
        <div class="panel__tabs">
          <button data-tab="city">City</button>
          <button data-tab="budget">Budget</button>
          <button data-tab="services">Services</button>
          <button data-tab="guide">Guide</button>
        </div>
        <button class="panel__close" data-act="panel-close" aria-label="Close panel">${icon('close')}</button>
      </div>
      <div class="panel__body" id="panel-body"></div>
    `;
    app.appendChild(this.panel);
    this.panelBody = this.panel.querySelector('#panel-body') as HTMLElement;

    this.inspector = document.createElement('div');
    this.inspector.className = 'inspector is-hidden';
    app.appendChild(this.inspector);

    this.toasts = document.createElement('div');
    this.toasts.className = 'toasts';
    app.appendChild(this.toasts);

    this.modalRoot = document.createElement('div');
    this.modalRoot.className = 'modal-root is-hidden';
    app.appendChild(this.modalRoot);

    this.bindGlobalClicks();
  }

  private toolButton(tool: ToolDef): string {
    const cost = tool.cost > 0 ? `<span class="tool__cost">§${tool.cost}</span>` : `<span class="tool__cost">free</span>`;
    return `
      <button class="tool${tool.id === 'inspect' ? ' is-active' : ''}" data-tool="${tool.id}" title="${tool.name} — ${tool.hint}">
        <span class="tool__icon">${icon(tool.icon)}</span>
        <span class="tool__label">${tool.name}</span>
        ${cost}
      </button>`;
  }

  private bindGlobalClicks(): void {
    document.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-tool], [data-speed], [data-overlay], [data-act], [data-tab], [data-setting], [data-modal-act]');
      if (!target) return;

      if (target.dataset.tool) {
        this.setTool(target.dataset.tool as ToolId);
        return;
      }
      if (target.dataset.speed) {
        this.deps.audio.unlock();
        this.deps.city.setSpeed(Number(target.dataset.speed));
        this.deps.audio.click();
        return;
      }
      if (target.dataset.overlay) {
        this.setOverlay(target.dataset.overlay as Overlay);
        return;
      }
      if (target.dataset.tab && target.dataset.act === 'panel') {
        this.openPanel(target.dataset.tab as PanelTab);
        this.deps.audio.click();
        return;
      }
      if (target.dataset.tab && !target.dataset.act) {
        this.openPanel(target.dataset.tab as PanelTab);
        return;
      }
      if (target.dataset.setting) {
        const key = target.dataset.setting as keyof Settings;
        const value = target.dataset.value;
        const next: Partial<Settings> = {};
        if (value === 'true' || value === 'false') (next as Record<string, boolean>)[key] = value === 'true';
        else (next as Record<string, string>)[key] = value as string;
        this.deps.onSettings(next);
        this.renderSettingsState();
        return;
      }
      if (target.dataset.modalAct) {
        this.handleModalAction(target.dataset.modalAct);
        return;
      }
      if (target.dataset.act) {
        this.handleAction(target.dataset.act, target);
      }
    });

    // Tax sliders update live without re-rendering the panel mid-drag.
    this.panel.addEventListener('input', (event) => {
      const input = event.target as HTMLInputElement;
      if (input.dataset.tax) {
        const kind = input.dataset.tax as 'r' | 'c' | 'i';
        this.deps.city.setTax(kind, Number(input.value));
        const label = this.panel.querySelector<HTMLElement>(`[data-tax-label="${kind}"]`);
        if (label) label.textContent = `${input.value}%`;
        this.refreshHud(true);
      }
    });

    this.modalRoot.addEventListener('click', (event) => {
      if (event.target === this.modalRoot) this.closeModal();
    });
  }

  private handleAction(action: string, el: HTMLElement): void {
    const { city, audio } = this.deps;
    switch (action) {
      case 'panel': {
        const tab = (el.dataset.tab ?? 'city') as PanelTab;
        this.openPanel(tab);
        audio.click();
        break;
      }
      case 'panel-close':
        this.closePanel();
        break;
      case 'menu':
        this.openMenu();
        audio.click();
        break;
      case 'rename':
        this.openRename();
        break;
      case 'speed-pause':
        city.setSpeed(0);
        break;
      case 'inspect-bulldoze': {
        if (!this.selected) break;
        const ok = city.applyTool('bulldoze', this.selected.x, this.selected.y);
        if (ok) audio.bulldoze();
        else audio.error();
        this.refreshInspector();
        break;
      }
      case 'inspect-close':
        this.selected = null;
        this.refreshInspector();
        break;
      case 'install':
        this.deps.install();
        break;
      default:
        break;
    }
  }

  private handleModalAction(action: string): void {
    const { city, audio } = this.deps;
    switch (action) {
      case 'close':
        this.closeModal();
        break;
      case 'save':
        this.deps.save();
        this.toast('City saved', 'good');
        this.closeModal();
        break;
      case 'load':
        this.deps.loadSave();
        this.closeModal();
        break;
      case 'new-city':
        this.openNewCity();
        break;
      case 'new-city-confirm': {
        const input = this.modalRoot.querySelector<HTMLInputElement>('#new-city-name');
        city.reset();
        if (input?.value.trim()) city.rename(input.value);
        this.selected = null;
        this.deps.newCity();
        this.closeModal();
        this.refreshHud(true);
        this.refreshStats();
        this.toast('New city founded — lay a road first', 'info');
        audio.place();
        break;
      }
      case 'settings':
        this.openSettings();
        break;
      case 'help':
        this.openHelp();
        break;
      case 'install':
        this.deps.install();
        break;
      case 'reset-save':
        this.deps.newCity();
        this.closeModal();
        break;
      case 'borrow': {
        const ok = city.borrow(10000);
        this.toast(ok ? 'Bond issued: +§10,000' : 'Bond limit reached', ok ? 'good' : 'warn');
        this.refreshStats();
        this.refreshPanel();
        break;
      }
      case 'repay': {
        const ok = city.repay(10000);
        this.toast(ok ? 'Bond repaid' : 'Not enough money to repay', ok ? 'good' : 'warn');
        this.refreshStats();
        this.refreshPanel();
        break;
      }
      case 'rename-confirm': {
        const input = this.modalRoot.querySelector<HTMLInputElement>('#rename-input');
        city.rename(input?.value ?? city.name);
        this.refreshHud(true);
        this.closeModal();
        break;
      }
      default:
        break;
    }
  }

  // ── tool + overlay state ────────────────────────────────────────────────

  setTool(tool: ToolId): void {
    this.tool = tool;
    this.refreshToolbar();
    this.deps.audio.click();
    // Picking a tool dismisses the panel so it can't cover the map on phones.
    if (this.panelTab) this.closePanel();
  }

  getTool(): ToolId {
    return this.tool;
  }

  setToolByShortcut(key: string): boolean {
    if (key === 'escape') {
      this.setTool('inspect');
      this.closePanel();
      return true;
    }
    const map: Record<string, ToolId> = {
      '1': 'inspect',
      '2': 'road',
      '3': 'zone-r',
      '4': 'zone-c',
      '5': 'zone-i',
      '6': 'bulldoze',
      r: 'road',
      h: 'zone-r',
      c: 'zone-c',
      i: 'zone-i',
      s: 'school',
      p: 'park',
      x: 'bulldoze',
    };
    const tool = map[key];
    if (!tool) return false;
    if (tool !== 'inspect' && this.isLocked(tool)) {
      this.toast('That building is still locked', 'warn');
      return true;
    }
    this.setTool(tool);
    return true;
  }

  setOverlay(overlay: Overlay): void {
    this.overlay = overlay;
    this.deps.renderer.setOverlay(overlay);
    this.overlayBar.querySelectorAll<HTMLElement>('.chip').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.overlay === overlay);
    });
    this.deps.audio.click();
  }

  private isLocked(tool: ToolId): boolean {
    const def = TOOL_BY_ID.get(tool);
    if (!def?.structure) return false;
    const structure = STRUCTURE_BY_ID.get(def.structure);
    if (!structure) return false;
    return this.deps.city.totals.population < structure.unlockPop;
  }

  private refreshToolbar(): void {
    this.toolbar.querySelectorAll<HTMLElement>('[data-tool]').forEach((button) => {
      const tool = button.dataset.tool as ToolId;
      button.classList.toggle('is-active', tool === this.tool);
      button.classList.toggle('is-locked', this.isLocked(tool));
      const def = TOOL_BY_ID.get(tool);
      if (def?.structure) {
        const structure = STRUCTURE_BY_ID.get(def.structure);
        if (structure && structure.unlockPop > 0) {
          const cost = button.querySelector('.tool__cost');
          if (cost) {
            cost.textContent = this.isLocked(tool) ? `${structure.unlockPop} pop` : `§${structure.cost}`;
          }
        }
      }
    });
  }

  // ── HUD & stats ─────────────────────────────────────────────────────────

  private refreshHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPaint < 180) return;
    this.lastHudPaint = now;
    const { city } = this.deps;
    const money = this.hud.querySelector('#stat-money');
    const net = this.hud.querySelector('#stat-net');
    const pop = this.hud.querySelector('#stat-pop');
    const mood = this.hud.querySelector('#stat-mood');
    const date = this.hud.querySelector('#stat-date');
    const name = this.hud.querySelector('#city-name');
    const bar = this.hud.querySelector('#monthbar') as HTMLElement;

    if (money) money.textContent = fmtMoney(city.money);
    if (net) {
      const n = city.totals.net;
      net.textContent = `${n >= 0 ? '+' : '−'}§${fmtInt(Math.abs(n))}`;
      net.classList.toggle('is-bad', n < 0);
    }
    if (pop) pop.textContent = fmtInt(city.totals.population);
    if (mood) {
      mood.textContent = `${Math.round(city.happiness)}%`;
      mood.className = `stat__val mood-${city.happiness > 66 ? 'good' : city.happiness > 38 ? 'ok' : 'bad'}`;
    }
    if (date) date.textContent = city.dateLabel;
    if (name) name.textContent = city.name;
    if (bar) bar.style.width = `${Math.round(city.progress * 100)}%`;
    this.hud.querySelectorAll<HTMLElement>('.speed').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.speed) === city.speed);
    });
  }

  refreshStats(): void {
    this.refreshHud(true);
    this.refreshToolbar();
  }

  // ── panels ──────────────────────────────────────────────────────────────

  openPanel(tab: PanelTab): void {
    this.panelTab = tab;
    this.panel.classList.add('is-open');
    this.panel.querySelectorAll<HTMLElement>('[data-tab]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.tab === tab);
    });
    this.refreshPanel();
  }

  closePanel(): void {
    this.panelTab = null;
    this.panel.classList.remove('is-open');
  }

  private refreshPanel(): void {
    if (!this.panelTab) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.type === 'range') return;
    this.panelBody.innerHTML = this.panelHtml(this.panelTab);
  }

  private panelHtml(tab: PanelTab): string {
    const { city } = this.deps;
    const t = city.totals;

    if (tab === 'city') {
      const next = MILESTONES.find((m) => m.pop > t.population);
      const progress = next
        ? Math.min(100, Math.round((t.population / next.pop) * 100))
        : 100;
      return `
        <section class="card">
          <h3>${city.name}</h3>
          <div class="statgrid">
            <div><span>Population</span><b>${fmtInt(t.population)}</b></div>
            <div><span>Households</span><b>${fmtInt(t.households)}</b></div>
            <div><span>Jobs</span><b>${fmtInt(t.jobs)}</b></div>
            <div><span>Unemployment</span><b>${Math.round(t.unemployment * 100)}%</b></div>
            <div><span>Buildings</span><b>${fmtInt(t.buildings)}</b></div>
            <div><span>Road tiles</span><b>${fmtInt(t.roads)}</b></div>
          </div>
        </section>
        <section class="card">
          <h4>Demand</h4>
          ${this.demandBar('Residential', city.demand.r, 'r')}
          ${this.demandBar('Commercial', city.demand.c, 'c')}
          ${this.demandBar('Industrial', city.demand.i, 'i')}
        </section>
        <section class="card">
          <h4>Happiness</h4>
          <div class="meter"><i style="width:${Math.round(city.happiness)}%;background:${city.happiness > 66 ? 'var(--good)' : city.happiness > 38 ? 'var(--amber)' : 'var(--bad)'}"></i></div>
          <p class="muted">${city.happiness > 74 ? 'Residents are proud of this city.' : city.happiness > 45 ? 'Residents are content, but want better services.' : 'Residents are unhappy — check power, water and schools.'}</p>
        </section>
        <section class="card">
          <h4>Next milestone</h4>
          <p>${next ? `${next.label} at ${fmtInt(next.pop)} residents` : 'All milestones reached.'}</p>
          <div class="meter"><i style="width:${progress}%"></i></div>
        </section>
      `;
    }

    if (tab === 'budget') {
      const hoursSvg = this.sparkline();
      return `
        <section class="card">
          <h4>Monthly balance</h4>
          <div class="ledger">
            <div><span>Tax revenue</span><b class="good">+${fmtMoney(t.revenue)}</b></div>
            <div><span>Upkeep &amp; interest</span><b class="bad">−${fmtMoney(t.expenses)}</b></div>
            <div class="ledger__total"><span>Net</span><b class="${t.net >= 0 ? 'good' : 'bad'}">${t.net >= 0 ? '+' : '−'}${fmtMoney(Math.abs(t.net))}</b></div>
          </div>
          <p class="muted">Civic buildings cost ${fmtMoney(city.civicUpkeep)}/month.</p>
        </section>
        <section class="card">
          <h4>Tax rate</h4>
          ${this.taxSlider('Residential', 'r', city.taxes.r)}
          ${this.taxSlider('Commercial', 'c', city.taxes.c)}
          ${this.taxSlider('Industrial', 'i', city.taxes.i)}
          <p class="muted">High rates raise revenue but push happiness and growth down.</p>
        </section>
        <section class="card">
          <h4>Bonds</h4>
          <div class="ledger">
            <div><span>Outstanding</span><b>${fmtMoney(city.loan)}</b></div>
            <div><span>Interest / month</span><b>−${fmtMoney(city.loan * 0.008)}</b></div>
          </div>
          <div class="btnrow">
            <button class="btn" data-modal-act="borrow">Borrow §10k</button>
            <button class="btn btn--ghost" data-modal-act="repay">Repay §10k</button>
          </div>
        </section>
        <section class="card">
          <h4>Population history</h4>
          ${hoursSvg}
        </section>
      `;
    }

    if (tab === 'services') {
      const powerPct = t.powerDemand > 0 ? Math.min(100, (t.powerSupply / t.powerDemand) * 100) : 100;
      const waterPct = t.waterDemand > 0 ? Math.min(100, (t.waterSupply / t.waterDemand) * 100) : 100;
      const counts = city.serviceCounts();
      return `
        <section class="card">
          <h4>Utilities</h4>
          ${this.utilBar('Power', t.powerSupply, t.powerDemand, powerPct)}
          ${this.utilBar('Water', t.waterSupply, t.waterDemand, waterPct)}
          <p class="muted">${t.powered} of ${t.buildings} buildings powered · ${t.watered} watered.</p>
        </section>
        <section class="card">
          <h4>Services</h4>
          <div class="service-list">
            ${STRUCTURES.filter((s) => s.category !== 'utility')
              .map(
                (s) => `
              <div class="service-row">
                <span class="service-row__icon">${icon(TOOL_BY_ID.get(s.id as ToolId)?.icon ?? 'cursor')}</span>
                <span class="service-row__name">${s.name}</span>
                <span class="service-row__count">${counts[s.id] ?? 0}</span>
              </div>`,
              )
              .join('')}
          </div>
        </section>
        <section class="card">
          <h4>Coverage tips</h4>
          <ul class="tips">
            <li>Schools and parks raise land value, which raises building height.</li>
            <li>Industry pollutes: keep it away from homes or happiness drops.</li>
            <li>Every zoned tile needs a road on one side to grow.</li>
          </ul>
        </section>
      `;
    }

    return `
      <section class="card">
        <h4>How to play</h4>
        <ol class="tips">
          <li><b>Roads first.</b> Drag the road tool to draw a street.</li>
          <li><b>Zone beside it.</b> Paint residential, commercial and industrial tiles next to roads.</li>
          <li><b>Keep the lights on.</b> Power plants and water towers have capacity — watch the Services tab.</li>
          <li><b>Add services.</b> Schools, clinics, police and parks raise land value and happiness.</li>
          <li><b>Balance the budget.</b> Taxes pay for upkeep; bonds cover a bad month.</li>
        </ol>
      </section>
      <section class="card">
        <h4>Controls</h4>
        <div class="keys">
          <div><kbd>1</kbd>–<kbd>6</kbd><span>Tools</span></div>
          <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>Pan</span></div>
          <div><kbd>Q</kbd><kbd>E</kbd><span>Rotate view</span></div>
          <div><kbd>Space</kbd><span>Pause / resume</span></div>
          <div><kbd>Esc</kbd><span>Back to inspect</span></div>
          <div><kbd>+</kbd><kbd>−</kbd><span>Zoom</span></div>
        </div>
        <p class="muted">Right-drag or two fingers pans. Wheel or pinch zooms.</p>
      </section>
      <section class="card">
        <h4>This build</h4>
        <p class="muted">Civica 0.1.0 · offline PWA · original procedural art (no external assets).</p>
      </section>
    `;
  }

  private demandBar(label: string, value: number, kind: string): string {
    const pct = Math.max(2, Math.round(((value + 0.2) / 1.2) * 100));
    return `
      <div class="demand demand--${kind}">
        <span>${label}</span>
        <div class="meter"><i style="width:${pct}%"></i></div>
        <b>${Math.round(value * 100)}</b>
      </div>`;
  }

  private taxSlider(label: string, kind: 'r' | 'c' | 'i', value: number): string {
    return `
      <label class="slider">
        <span>${label}</span>
        <input type="range" min="0" max="20" step="1" value="${value}" data-tax="${kind}" />
        <b data-tax-label="${kind}">${value}%</b>
      </label>`;
  }

  private utilBar(label: string, supply: number, demand: number, pct: number): string {
    const tone = pct >= 99 ? 'var(--good)' : pct > 65 ? 'var(--amber)' : 'var(--bad)';
    return `
      <div class="util">
        <span>${label}</span>
        <div class="meter"><i style="width:${Math.min(100, pct)}%;background:${tone}"></i></div>
        <b>${fmtInt(supply)} / ${fmtInt(demand)}</b>
      </div>`;
  }

  private sparkline(): string {
    const history = this.deps.city.history.slice(-48);
    if (history.length < 2) return `<p class="muted">Not enough history yet — run the sim for a few months.</p>`;
    const max = Math.max(...history.map((h) => h.population), 10);
    const w = 260;
    const h = 70;
    const points = history
      .map((p, i) => {
        const x = (i / (history.length - 1)) * w;
        const y = h - (p.population / max) * (h - 8) - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return `
      <svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Population history">
        <polyline points="${points}" fill="none" stroke="var(--accent)" stroke-width="2" />
        <polyline points="0,${h} ${points} ${w},${h}" fill="var(--accent-soft)" stroke="none" />
      </svg>`;
  }

  // ── tile inspector ──────────────────────────────────────────────────────

  selectTile(x: number, y: number): void {
    this.selected = x < 0 || y < 0 ? null : { x, y };
    this.refreshInspector();
  }

  private refreshInspector(): void {
    if (!this.selected) {
      this.inspector.classList.add('is-hidden');
      return;
    }
    const tile = this.deps.city.get(this.selected.x, this.selected.y);
    if (!tile) {
      this.inspector.classList.add('is-hidden');
      return;
    }
    const info = describeTile(tile);
    const canClear = tile.road || tile.zone !== 0 || tile.building;
    this.inspector.innerHTML = `
      <div class="inspector__head">
        <div>
          <span class="inspector__coords">Tile ${this.selected.x}, ${this.selected.y}</span>
          <h4>${info.title}</h4>
        </div>
        <button class="icon-btn" data-act="inspect-close" aria-label="Close">${icon('close')}</button>
      </div>
      <ul>${info.lines.map((line) => `<li>${line}</li>`).join('')}</ul>
      ${canClear ? `<button class="btn btn--danger btn--sm" data-act="inspect-bulldoze">Bulldoze · §8</button>` : ''}
    `;
    this.inspector.classList.remove('is-hidden');
  }

  // ── toasts ──────────────────────────────────────────────────────────────

  private recentToasts = new Map<string, number>();

  toast(text: string, kind = 'info'): void {
    // Collapse repeats: a failing utility can otherwise spam one message.
    const now = performance.now();
    for (const [key, stamp] of this.recentToasts) {
      if (now - stamp > 6000) this.recentToasts.delete(key);
    }
    if (this.recentToasts.has(text)) return;
    this.recentToasts.set(text, now);

    const node = document.createElement('div');
    node.className = `toast toast--${kind}`;
    node.textContent = text;
    this.toasts.appendChild(node);
    this.toastCount += 1;
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => {
      node.classList.add('is-out');
      window.setTimeout(() => node.remove(), 320);
    }, 3400);
  }

  // ── modals ──────────────────────────────────────────────────────────────

  private openModal(html: string): void {
    this.modalRoot.innerHTML = `<div class="modal">${html}</div>`;
    this.modalRoot.classList.remove('is-hidden');
    this.modalOpen = true;
    this.deps.audio.click();
  }

  closeModal(): void {
    this.modalRoot.classList.add('is-hidden');
    this.modalRoot.innerHTML = '';
    this.modalOpen = false;
  }

  private openMenu(): void {
    const { city } = this.deps;
    this.openModal(`
      <div class="modal__head">
        <h3>Menu</h3>
        <button class="icon-btn" data-modal-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">
        <div class="menu-grid">
          <button class="menu-item" data-modal-act="save">${icon('layers')}<span>Save city</span><small>${this.deps.saveInfo()}</small></button>
          <button class="menu-item" data-modal-act="load">${icon('chart')}<span>Load save</span><small>${this.deps.hasSave() ? 'A save exists' : 'Nothing saved yet'}</small></button>
          <button class="menu-item" data-modal-act="new-city">${icon('plus')}<span>New city</span><small>Start a fresh map</small></button>
          <button class="menu-item" data-modal-act="settings">${icon('grid')}<span>Settings</span><small>Graphics, audio, grid</small></button>
          <button class="menu-item" data-modal-act="help">${icon('cursor')}<span>How to play</span><small>Controls &amp; tips</small></button>
          <button class="menu-item" data-modal-act="install">${icon('bolt')}<span>Install app</span><small>${this.deps.canInstall() ? 'Available now' : 'Use the browser menu'}</small></button>
        </div>
        <p class="muted small">Civica 0.1.0 · ${city.name} · ${city.dateLabel} · pop ${fmtInt(city.totals.population)}</p>
      </div>
    `);
  }

  private openSettings(): void {
    this.openModal(`
      <div class="modal__head">
        <h3>Settings</h3>
        <button class="icon-btn" data-modal-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body" id="settings-body">${this.settingsHtml()}</div>
    `);
  }

  private settingsHtml(): string {
    const s = this.deps.settings;
    const toggle = (key: keyof Settings, label: string, hint: string) => `
      <div class="setting">
        <div><b>${label}</b><small>${hint}</small></div>
        <div class="segmented">
          <button class="${s[key] === true ? 'is-active' : ''}" data-setting="${key}" data-value="true">On</button>
          <button class="${s[key] === false ? 'is-active' : ''}" data-setting="${key}" data-value="false">Off</button>
        </div>
      </div>`;
    return `
      <div class="setting">
        <div><b>Quality</b><small>Shadows and resolution</small></div>
        <div class="segmented">
          ${(['low', 'medium', 'high'] as const)
            .map(
              (q) =>
                `<button class="${s.quality === q ? 'is-active' : ''}" data-setting="quality" data-value="${q}">${q}</button>`,
            )
            .join('')}
        </div>
      </div>
      ${toggle('shadows', 'Shadows', 'Softer look, more GPU work')}
      ${toggle('showGrid', 'Tile grid', 'Show the build grid')}
      ${toggle('audio', 'Sound', 'Clicks, builds and the city pad')}
      ${toggle('autosave', 'Autosave', 'Save automatically every 45 seconds')}
      <p class="muted small">Preferences are stored on this device.</p>
    `;
  }

  private renderSettingsState(): void {
    const body = this.modalRoot.querySelector('#settings-body');
    if (body) body.innerHTML = this.settingsHtml();
  }

  private openHelp(): void {
    this.openModal(`
      <div class="modal__head">
        <h3>How to play</h3>
        <button class="icon-btn" data-modal-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">
        <ol class="tips">
          <li><b>Draw roads.</b> Zones only grow on tiles that touch a road.</li>
          <li><b>Zone districts.</b> Paint residential, then commercial and industrial for jobs.</li>
          <li><b>Supply utilities.</b> Every building needs power and water.</li>
          <li><b>Add services.</b> Education, health, safety and parks raise land value.</li>
          <li><b>Watch the budget.</b> Keep taxes moderate, use bonds carefully.</li>
        </ol>
        <p class="muted">Tip: use the overlay chips to see power, water, services and land value at a glance.</p>
      </div>
    `);
  }

  private openNewCity(): void {
    this.openModal(`
      <div class="modal__head">
        <h3>Found a new city</h3>
        <button class="icon-btn" data-modal-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">
        <p>This clears the current map and starts over. Save first if you want to keep it.</p>
        <label class="field">
          <span>City name</span>
          <input id="new-city-name" type="text" maxlength="28" value="New Civica" />
        </label>
        <div class="btnrow">
          <button class="btn btn--danger" data-modal-act="new-city-confirm">Start over</button>
          <button class="btn btn--ghost" data-modal-act="close">Cancel</button>
        </div>
      </div>
    `);
    const input = this.modalRoot.querySelector<HTMLInputElement>('#new-city-name');
    input?.focus();
    input?.select();
  }

  private openRename(): void {
    const { city } = this.deps;
    this.openModal(`
      <div class="modal__head">
        <h3>Rename city</h3>
        <button class="icon-btn" data-modal-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">
        <label class="field">
          <span>City name</span>
          <input id="rename-input" type="text" maxlength="28" value="${city.name.replace(/"/g, '&quot;')}" />
        </label>
        <div class="btnrow">
          <button class="btn" data-modal-act="rename-confirm">Rename</button>
          <button class="btn btn--ghost" data-modal-act="close">Cancel</button>
        </div>
      </div>
    `);
    const input = this.modalRoot.querySelector<HTMLInputElement>('#rename-input');
    input?.focus();
    input?.select();
    const confirm = this.modalRoot.querySelector('[data-modal-act="rename-confirm"]');
    confirm?.addEventListener('click', () => {
      city.rename(input?.value ?? city.name);
      this.refreshHud(true);
      this.closeModal();
    });
  }

  // ── frame hook ──────────────────────────────────────────────────────────

  update(): void {
    const now = performance.now();
    if (now - this.lastStatsPaint > 220) {
      this.lastStatsPaint = now;
      this.refreshHud();
      const bar = this.hud.querySelector<HTMLElement>('#monthbar');
      if (bar) bar.style.width = `${Math.round(this.deps.city.progress * 100)}%`;
    }
  }

  get modalVisible(): boolean {
    return this.modalOpen;
  }

  notifyBorrow(): void {
    const ok = this.deps.city.borrow(10000);
    this.toast(ok ? 'Bond issued: +§10,000' : 'Bond limit reached', ok ? 'good' : 'warn');
    this.refreshStats();
    this.refreshPanel();
  }

  notifyRepay(): void {
    const ok = this.deps.city.repay(10000);
    this.toast(ok ? 'Bond repaid' : 'Not enough money to repay', ok ? 'good' : 'warn');
    this.refreshStats();
    this.refreshPanel();
  }
}
