/**
 * Pointer + keyboard control.
 *
 *   mouse      left drag paints with the active tool, right drag pans,
 *              wheel zooms, click inspects when the inspect tool is active
 *   touch      one finger paints (or pans with the inspect tool),
 *              two fingers pan + pinch zoom
 *   keyboard   1–6 tools, WASD/arrows pan, Q/E rotate, space pause, +/− zoom,
 *              Esc back to inspect
 */
import { City } from '../sim/City';
import { CityRenderer } from '../render/Renderer';
import { ToolId } from '../sim/defs';

export interface InputCallbacks {
  getTool: () => ToolId;
  canApply: (tool: ToolId, x: number, y: number) => boolean;
  apply: (tool: ToolId, x: number, y: number) => void;
  select: (x: number, y: number) => void;
  setToolByShortcut: (key: string) => boolean;
  togglePause: () => void;
  rotate: (step: -1 | 1) => void;
  zoom: (factor: number) => void;
}

const DRAG_THRESHOLD = 7;

export class Input {
  private pointers = new Map<number, { x: number; y: number }>();
  private painting = false;
  private panning = false;
  private lastPaintTile: string | null = null;
  private downAt = { x: 0, y: 0, time: 0 };
  private lastPointer = { x: 0, y: 0 };
  private pinchDistance = 0;
  private pinchActive = false;
  private keys = new Set<string>();
  private keyPanRaf = 0;
  private lastKeyTime = 0;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: CityRenderer,
    private readonly city: City,
    private readonly callbacks: InputCallbacks,
  ) {
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private localPoint(event: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.canvas.setPointerCapture?.(event.pointerId);
    const point = this.localPoint(event);
    this.pointers.set(event.pointerId, point);
    this.lastPointer = point;
    this.downAt = { x: point.x, y: point.y, time: performance.now() };

    if (this.pointers.size >= 2) {
      this.painting = false;
      this.panning = true;
      this.pinchActive = true;
      this.pinchDistance = this.currentPinchDistance();
      return;
    }

    const wantsPan = event.button === 1 || event.button === 2 || event.shiftKey;
    const tool = this.callbacks.getTool();
    if (wantsPan || (event.pointerType === 'touch' && tool === 'inspect')) {
      this.panning = true;
      this.painting = false;
      return;
    }

    if (tool === 'inspect') {
      this.painting = false;
      return;
    }

    this.painting = true;
    this.lastPaintTile = null;
    this.paintAt(point.x, point.y);
  };

  private onPointerMove = (event: PointerEvent): void => {
    const point = this.localPoint(event);
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, point);

    const dx = point.x - this.lastPointer.x;
    const dy = point.y - this.lastPointer.y;
    this.lastPointer = point;

    if (this.pinchActive && this.pointers.size >= 2) {
      const distance = this.currentPinchDistance();
      if (this.pinchDistance > 0 && distance > 0) {
        this.renderer.rig.zoomBy(distance / this.pinchDistance);
      }
      this.pinchDistance = distance;
      if (dx || dy) this.renderer.rig.panScreen(-dx, dy, this.canvas.clientHeight || window.innerHeight);
      return;
    }

    if (this.panning) {
      this.renderer.rig.panScreen(-dx, dy, this.canvas.clientHeight || window.innerHeight);
      return;
    }

    const hover = this.renderer.rayToTile(point.x, point.y);
    if (this.painting && hover) this.paintAt(point.x, point.y);
    else this.updateHover(hover);

    if (event.pointerType === 'touch' && hover && this.callbacks.getTool() === 'inspect') {
      // no-op: touch inspect pans instead of hovering
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    const point = this.localPoint(event);
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinchActive = false;

    const moved = Math.hypot(point.x - this.downAt.x, point.y - this.downAt.y);
    const elapsed = performance.now() - this.downAt.time;

    if (!this.panning && !this.painting && moved < DRAG_THRESHOLD && elapsed < 600) {
      const tile = this.renderer.rayToTile(point.x, point.y);
      if (tile) this.callbacks.select(tile.x, tile.y);
      else this.callbacks.select(-1, -1);
    }

    this.painting = false;
    this.panning = false;
    this.lastPaintTile = null;
    if (this.pointers.size === 0) this.updateHover(this.renderer.rayToTile(point.x, point.y));
  };

  private onPointerLeave = (): void => {
    if (!this.painting && !this.panning) this.updateHover(null);
  };

  private currentPinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private paintAt(x: number, y: number): void {
    const tile = this.renderer.rayToTile(x, y);
    if (!tile) return;
    const key = `${tile.x},${tile.y}`;
    if (key === this.lastPaintTile) return;
    this.lastPaintTile = key;
    const tool = this.callbacks.getTool();
    if (!this.callbacks.canApply(tool, tile.x, tile.y)) {
      this.updateHover(tile);
      return;
    }
    this.callbacks.apply(tool, tile.x, tile.y);
    this.updateHover(tile);
  }

  private updateHover(tile: { x: number; y: number } | null): void {
    if (!tile) {
      this.renderer.setHover(null);
      return;
    }
    const tool = this.callbacks.getTool();
    const valid = tool === 'inspect' || this.callbacks.canApply(tool, tile.x, tile.y);
    this.renderer.setHover(tile, valid);
  }

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const factor = Math.pow(0.999, event.deltaY);
    this.renderer.rig.zoomBy(factor);
  };

  private onContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      this.callbacks.togglePause();
      return;
    }
    if (key === 'q') return this.callbacks.rotate(-1);
    if (key === 'e') return this.callbacks.rotate(1);
    if (key === 'escape') return void this.callbacks.setToolByShortcut('escape');
    if (key === '+' || key === '=') return this.callbacks.zoom(1.15);
    if (key === '-' || key === '_') return this.callbacks.zoom(1 / 1.15);
    if (this.callbacks.setToolByShortcut(key)) return;

    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      this.keys.add(key);
      this.startKeyPan();
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private onBlur = (): void => {
    this.keys.clear();
  };

  private startKeyPan(): void {
    if (this.keyPanRaf) return;
    const step = (time: number) => {
      const dt = Math.min(0.05, (time - this.lastKeyTime) / 1000 || 0.016);
      this.lastKeyTime = time;
      const speed = 16 * dt;
      let dx = 0;
      let dz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) dz -= speed;
      if (this.keys.has('s') || this.keys.has('arrowdown')) dz += speed;
      if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= speed;
      if (this.keys.has('d') || this.keys.has('arrowright')) dx += speed;
      if (dx || dz) {
        this.renderer.rig.panWorld(dx, dz);
        this.keyPanRaf = requestAnimationFrame(step);
      } else {
        cancelAnimationFrame(this.keyPanRaf);
        this.keyPanRaf = 0;
      }
    };
    this.lastKeyTime = performance.now();
    this.keyPanRaf = requestAnimationFrame(step);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.keyPanRaf);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
