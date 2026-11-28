/**
 * Unified input: virtual joystick + camera drag + action buttons on touch,
 * WASD/mouse/keys on desktop. Produces a per-frame InputState.
 */
export interface InputState {
  moveX: number;   // -1..1 (strafe)
  moveY: number;   // -1..1 (forward = +1)
  run: boolean;
  jumpQueued: boolean;
  crouch: boolean;
  interactQueued: boolean;
  cameraDX: number; // accumulated drag deltas, consumed each frame
  cameraDY: number;
  toggleCamera: boolean;
  pauseQueued: boolean;
}

export interface ControlCallbacks {
  onJump: () => void;
  onInteract: () => void;
  onToggleCamera: () => void;
  onPause: () => void;
  onSit: () => void;
  onCrouchToggle: () => void;
}

export class Controls {
  state: InputState = {
    moveX: 0, moveY: 0, run: false, jumpQueued: false, crouch: false,
    interactQueued: false, cameraDX: 0, cameraDY: 0,
    toggleCamera: false, pauseQueued: false,
  };

  private keys = new Set<string>();
  private joyPointer: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private joyVec = { x: 0, y: 0 };
  private camPointer: number | null = null;
  private camLast = { x: 0, y: 0 };
  private crouchOn = false;
  private sensitivity = 1;

  constructor(
    private callbacks: ControlCallbacks,
    private opts: { joystickScale: number; buttonScale: number }
  ) {
    this.bindJoystick();
    this.bindCameraZone();
    this.bindButtons();
    this.bindKeyboard();
    this.applyScales();
  }

  setSensitivity(s: number): void {
    this.sensitivity = s;
  }

  setScales(joystick: number, buttons: number): void {
    this.opts.joystickScale = joystick;
    this.opts.buttonScale = buttons;
    this.applyScales();
  }

  private applyScales(): void {
    const root = document.documentElement;
    root.style.setProperty('--joy-size', `${130 * this.opts.joystickScale}px`);
    root.style.setProperty('--btn-scale', String(this.opts.buttonScale));
  }

  /* ------------------------------------------------------ joystick -------- */

  private bindJoystick(): void {
    const zone = document.getElementById('joystick-zone')!;
    const base = document.getElementById('joystick-base')!;
    const stick = document.getElementById('joystick-stick')!;

    const setBase = (x: number, y: number) => {
      base.style.left = `${x}px`;
      base.style.bottom = `${window.innerHeight - y}px`;
    };

    zone.addEventListener('pointerdown', (e) => {
      if (this.joyPointer !== null) return;
      this.joyPointer = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.joyOrigin = { x: e.clientX, y: e.clientY };
      this.joyVec = { x: 0, y: 0 };
      setBase(e.clientX, e.clientY);
      base.classList.add('active');
      stick.style.transform = 'translate(-50%, -50%)';
      e.preventDefault();
    });

    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointer) return;
      const dx = e.clientX - this.joyOrigin.x;
      const dy = e.clientY - this.joyOrigin.y;
      const max = 55 * this.opts.joystickScale;
      const len = Math.hypot(dx, dy);
      const clamped = len > max ? max / len : 1;
      const sx = dx * clamped;
      const sy = dy * clamped;
      stick.style.transform = `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px))`;
      this.joyVec = { x: sx / max, y: -sy / max };
    });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointer) return;
      this.joyPointer = null;
      this.joyVec = { x: 0, y: 0 };
      base.classList.remove('active');
      stick.style.transform = 'translate(-50%, -50%)';
      // return base to default spot
      base.style.left = '';
      base.style.bottom = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  /* ----------------------------------------------------- camera zone ------ */

  private bindCameraZone(): void {
    const zone = document.getElementById('camera-zone')!;
    zone.addEventListener('pointerdown', (e) => {
      if (this.camPointer !== null) return;
      this.camPointer = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.camLast = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.camPointer) return;
      this.state.cameraDX += e.clientX - this.camLast.x;
      this.state.cameraDY += e.clientY - this.camLast.y;
      this.camLast = { x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.camPointer) this.camPointer = null;
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    // desktop: drag anywhere on the canvas with mouse
    const canvas = document.getElementById('game-canvas')!;
    let mouseDown = false;
    let last = { x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && this.camPointer === null) {
        mouseDown = true;
        last = { x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!mouseDown) return;
      this.state.cameraDX += e.clientX - last.x;
      this.state.cameraDY += e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => { mouseDown = false; });
    canvas.addEventListener('wheel', (e) => {
      // scroll = camera distance (third person)
      this.camDistanceDelta(e.deltaY > 0 ? 0.35 : -0.35);
      e.preventDefault();
    }, { passive: false });
  }

  onCamDistanceDelta: ((d: number) => void) | null = null;
  private camDistanceDelta(d: number): void {
    this.onCamDistanceDelta?.(d);
  }

  /* -------------------------------------------------------- buttons ------- */

  private bindButtons(): void {
    const press = (id: string, fn: () => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('pressed');
        fn();
      });
      el.addEventListener('pointerup', () => el.classList.remove('pressed'));
      el.addEventListener('pointercancel', () => el.classList.remove('pressed'));
      el.addEventListener('pointerleave', () => el.classList.remove('pressed'));
    };
    press('btn-jump', () => this.callbacks.onJump());
    press('btn-interact', () => this.callbacks.onInteract());
    press('btn-sit', () => this.callbacks.onSit());
    press('btn-crouch', () => this.callbacks.onCrouchToggle());
    press('btn-camera', () => this.callbacks.onToggleCamera());
    press('btn-pause', () => this.callbacks.onPause());
  }

  setCrouch(v: boolean): void {
    this.crouchOn = v;
    this.state.crouch = v;
    document.getElementById('btn-crouch')?.classList.toggle('pressed', v);
  }

  toggleCrouch(): void {
    this.setCrouch(!this.crouchOn);
  }

  /* ------------------------------------------------------ keyboard -------- */

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      switch (e.code) {
        case 'Space': this.callbacks.onJump(); e.preventDefault(); break;
        case 'KeyF': this.callbacks.onInteract(); break;
        case 'KeyV': this.callbacks.onToggleCamera(); break;
        case 'KeyC': this.toggleCrouch(); break;
        case 'Escape': this.callbacks.onPause(); break;
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /* -------------------------------------------------------- frame --------- */

  /** Call once per frame AFTER game logic reads the state; clears impulses. */
  consume(): InputState {
    // keyboard overrides joystick when used
    let mx = this.joyVec.x;
    let my = this.joyVec.y;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx = 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my = -1;
    if (mx !== 0 && my !== 0) {
      const l = Math.hypot(mx, my);
      if (l > 1) { mx /= l; my /= l; }
    }

    const st = this.state;
    st.moveX = mx;
    st.moveY = my;
    st.run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Math.hypot(mx, my) > 0.96;
    st.crouch = this.crouchOn;

    const snapshot: InputState = { ...st, cameraDX: st.cameraDX, cameraDY: st.cameraDY };
    // clear impulses for next frame
    st.jumpQueued = false;
    st.interactQueued = false;
    st.toggleCamera = false;
    st.pauseQueued = false;
    st.cameraDX = 0;
    st.cameraDY = 0;
    return snapshot;
  }
}
