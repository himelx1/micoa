/**
 * Third-person player controller: capsule movement over the height field,
 * collision against structure boxes (with auto step-up), jumping, swimming,
 * ladder climbing, sitting and context interactions.
 *
 * Movement is fully decoupled from the visual rig — it emits semantic state
 * changes that CharacterRig translates into animation.
 */
import * as THREE from 'three';
import type { HeightField } from '../world/HeightField';
import type { Collider, Structures, Interactable } from '../world/Structures';
import type { CharacterRig } from './CharacterRig';

export interface MoveInput {
  /** -1..1 joystick axes (camera-relative) */
  x: number;
  y: number;
  run: boolean;
  jump: boolean;      // edge-triggered by caller
  crouch: boolean;
}

const WALK_SPEED = 2.5;
const RUN_SPEED = 5.4;
const CROUCH_SPEED = 1.4;
const GRAVITY = -24;
const JUMP_V = 8.6;
const RADIUS = 0.34;
const HEIGHT = 1.72;
const EYE = 1.58;
const STEP_HEIGHT = 0.55;
const SWIM_GRAVITY = -4;

export type PlayerMode = 'ground' | 'air' | 'swim' | 'climb' | 'sit';

export class PlayerController {
  position = new THREE.Vector3();
  velocity = new THREE.Vector3();
  yaw = 0;                 // facing
  mode: PlayerMode = 'ground';
  grounded = true;

  crouching = false;
  private jumpQueued = false;
  private wasGrounded = true;
  private sitPoint: Interactable | null = null;
  private climbPoint: Interactable | null = null;
  private climbProgress = 0;
  private landTimer = 0;
  private inWater = false;

  // events consumed by Game each frame
  onLand: (() => void) | null = null;
  onJump: (() => void) | null = null;
  onEnterWater: (() => void) | null = null;
  onExitWater: (() => void) | null = null;
  onFootstep: ((speed: number) => void) | null = null;

  private footAccum = 0;
  private colliderPool: Collider[] = [];

  constructor(
    private hf: HeightField,
    private structures: Structures,
    private rig: CharacterRig
  ) {}

  get eyeHeight(): number {
    return this.crouching ? EYE * 0.62 : EYE;
  }

  get headY(): number {
    // while sitting the head is much lower — keep the camera target on it
    const h = this.mode === 'sit' ? this.eyeHeight * 0.6 : this.eyeHeight;
    return this.position.y + h;
  }

  spawn(x: number, z: number, yaw: number): void {
    this.position.set(x, this.hf.heightAt(x, z), z);
    this.yaw = yaw;
    this.velocity.set(0, 0, 0);
    this.mode = 'ground';
    this.grounded = true;
  }

  queueJump(): void {
    this.jumpQueued = true;
  }

  /* --------------------------------------------------------- main step ---- */

  update(dt: number, input: MoveInput, camYaw: number): void {
    if (this.mode === 'sit') {
      this.updateSit(dt);
      return;
    }
    if (this.mode === 'climb') {
      this.updateClimb(dt, input);
      return;
    }

    const speedCap = this.crouching ? CROUCH_SPEED : input.run ? RUN_SPEED : WALK_SPEED;

    // camera-relative desired direction
    let dirX = 0, dirZ = 0;
    const mag = Math.hypot(input.x, input.y);
    if (mag > 0.08) {
      const nx = input.x / Math.max(1, mag);
      const ny = input.y / Math.max(1, mag);
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      // camera forward (where the camera looks) = (sin, cos); right = (cos, -sin)
      dirX = nx * cos + ny * sin;
      dirZ = -nx * sin + ny * cos;
    }

    // --- water state ---
    const water = this.hf.waterAt(this.position.x, this.position.z);
    const waterLevel = water ? water.level : -Infinity;
    const feet = this.position.y;
    const submerged = water !== null && feet < waterLevel - 0.15;
    if (submerged !== this.inWater) {
      this.inWater = submerged;
      if (submerged) this.onEnterWater?.();
      else this.onExitWater?.();
    }

    if (submerged) {
      this.updateSwim(dt, dirX, dirZ, mag, speedCap, waterLevel);
      return;
    }

    // --- horizontal movement ---
    const targetSpeed = mag > 0.08 ? speedCap * Math.min(1, mag) : 0;
    const accel = this.grounded ? 14 : 5;
    const desiredVX = dirX * targetSpeed;
    const desiredVZ = dirZ * targetSpeed;
    const k = 1 - Math.exp(-accel * dt);
    this.velocity.x += (desiredVX - this.velocity.x) * k;
    this.velocity.z += (desiredVZ - this.velocity.z) * k;

    // face movement direction
    if (targetSpeed > 0.4) {
      const targetYaw = Math.atan2(dirX, dirZ);
      this.yaw = dampAngle(this.yaw, targetYaw, 12, dt);
    }

    // --- gravity / jump ---
    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.grounded) {
        this.velocity.y = JUMP_V;
        this.grounded = false;
        this.mode = 'air';
        this.onJump?.();
        this.rig.jumpStart();
      }
    }

    if (!this.grounded) this.velocity.y += GRAVITY * dt;
    else if (this.velocity.y < 0) this.velocity.y = 0;

    // integrate + collide
    const startY = this.position.y;
    this.moveHorizontal(dt);
    this.position.y += this.velocity.y * dt;
    this.resolveVertical(startY);

    // --- ground check / snap ---
    const groundY = this.groundHeight(this.position.x, this.position.z, this.position.y + 0.4);
    const inBoxTop = this.standableTop(this.position.x, this.position.z, this.position.y + 0.05);
    const floorY = Math.max(groundY, inBoxTop);

    if (this.position.y <= floorY + 0.02) {
      if (!this.grounded) {
        const impact = -this.velocity.y;
        this.position.y = floorY;
        this.velocity.y = 0;
        this.grounded = true;
        this.mode = 'ground';
        if (impact > 2.5) this.onLand?.();
        this.rig.land();
        this.landTimer = 0.16;
      } else {
        this.position.y = floorY;
        this.velocity.y = 0;
      }
    } else if (this.position.y > floorY + 0.06) {
      if (this.grounded && this.velocity.y <= 0 && this.position.y - floorY < 0.35) {
        // walk down slopes
        this.position.y = floorY;
        this.velocity.y = 0;
      } else if (this.grounded) {
        this.grounded = false;
        this.mode = 'air';
        this.rig.airborne();
      }
    }

    if (this.grounded && this.landTimer > 0) this.landTimer -= dt;

    // --- bounds ---
    const B = 1000;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -B, B);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -B, B);

    // --- animation state ---
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && this.landTimer <= 0) {
      this.crouching = input.crouch;
      if (input.crouch) {
        this.rig.setCrouch(true);
      } else {
        this.rig.setCrouch(false);
        this.rig.setLocomotion(THREE.MathUtils.clamp(speed / RUN_SPEED, 0, 1), speed > 0.3);
      }
    }

    // footsteps
    if (this.grounded && speed > 0.5) {
      this.footAccum += speed * dt;
      const stride = input.run ? 2.6 : 1.9;
      if (this.footAccum >= stride) {
        this.footAccum = 0;
        this.onFootstep?.(speed);
      }
    } else {
      this.footAccum = 0.9;
    }

    this.mode = this.grounded ? 'ground' : 'air';
  }

  /* ------------------------------------------------------------ swim ------ */

  private updateSwim(
    dt: number, dirX: number, dirZ: number, mag: number, speedCap: number, waterLevel: number
  ): void {
    this.mode = 'swim';
    this.grounded = false;
    const swimSpeed = speedCap * 0.62;
    const k = 1 - Math.exp(-6 * dt);
    this.velocity.x += (dirX * swimSpeed * mag - this.velocity.x) * k;
    this.velocity.z += (dirZ * swimSpeed * mag - this.velocity.z) * k;

    // float to surface, sink when idle
    const targetY = waterLevel - 0.55;
    const dy = targetY - this.position.y;
    this.velocity.y += (dy * 4 - this.velocity.y) * (1 - Math.exp(-5 * dt));
    this.velocity.y += SWIM_GRAVITY * dt * 0.2;

    if (mag > 0.1) {
      const targetYaw = Math.atan2(dirX, dirZ);
      this.yaw = dampAngle(this.yaw, targetYaw, 8, dt);
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    // never pop out of the water when entering with high downward speed —
    // the surface spring can overshoot on low frame rates
    const capY = waterLevel - 0.3;
    if (this.position.y > capY) {
      this.position.y = capY;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    // don't swim through terrain
    const groundY = this.hf.heightAt(this.position.x, this.position.z);
    if (this.position.y < groundY + 0.4) {
      this.position.y = groundY + 0.4;
      this.velocity.y = Math.max(0, this.velocity.y);
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.rig.setSwim(speed > 0.8);

    // leaving water handled by caller next frame via submerged check
    void waterLevel;
  }

  /* ----------------------------------------------------------- climb ------ */

  startClimb(point: Interactable): void {
    this.mode = 'climb';
    this.climbPoint = point;
    this.climbProgress = 0;
    this.velocity.set(0, 0, 0);
    // snap onto ladder plane
    const back = 0.55;
    this.position.x = point.x + Math.sin(point.yaw) * back;
    this.position.z = point.z + Math.cos(point.yaw) * back;
    this.position.y = point.y;
    this.yaw = point.yaw;
    this.rig.setClimb('enter');
  }

  private updateClimb(dt: number, input: MoveInput): void {
    const point = this.climbPoint!;
    const climbUp = input.y > 0.3;
    const climbDown = input.y < -0.3;
    const speed = 1.9;

    if (climbUp) {
      this.position.y += speed * dt;
      this.climbProgress += speed * dt;
      this.rig.setClimb('up');
    } else if (climbDown) {
      this.position.y -= speed * dt;
      this.climbProgress -= speed * dt;
      this.rig.setClimb('down');
    } else {
      this.rig.setClimb('idle');
    }

    // exit at top
    const top = point.climbTo;
    if (top && this.position.y >= top.y - 0.15) {
      this.exitClimb(true);
      return;
    }
    // drop off the bottom
    const groundY = this.hf.heightAt(this.position.x, this.position.z);
    if (this.position.y <= groundY + 0.1 && climbDown) {
      this.exitClimb(false);
      return;
    }
    // jump off
    if (input.jump) {
      this.jumpQueued = false;
      this.exitClimb(false);
      this.velocity.y = 4;
      this.rig.jumpStart();
    }
  }

  private exitClimb(topOut: boolean): void {
    const point = this.climbPoint!;
    this.mode = 'ground';
    this.climbPoint = null;
    if (topOut && point.climbTo) {
      this.position.set(point.climbTo.x, point.climbTo.y, point.climbTo.z);
      this.velocity.set(0, 0, 0);
      this.grounded = true;
    } else {
      this.grounded = false;
      this.velocity.set(0, -1, 0);
    }
    this.rig.setClimb('exit');
  }

  /* ------------------------------------------------------------- sit ------ */

  startSit(point: Interactable): void {
    this.mode = 'sit';
    this.sitPoint = point;
    this.velocity.set(0, 0, 0);
    this.position.set(
      point.x - Math.sin(point.yaw) * 0.15,
      point.y + 0.05,
      point.z - Math.cos(point.yaw) * 0.15
    );
    this.yaw = point.yaw;
    this.rig.sit(true);
  }

  stopSit(): void {
    if (this.mode !== 'sit') return;
    this.mode = 'ground';
    this.sitPoint = null;
    this.position.y = this.hf.heightAt(this.position.x, this.position.z);
    this.rig.sit(false);
  }

  private updateSit(dt: number): void {
    this.rig.update(dt);
  }

  /* -------------------------------------------------------- collision ----- */

  private moveHorizontal(dt: number): void {
    const dx = this.velocity.x * dt;
    const dz = this.velocity.z * dt;
    if (dx === 0 && dz === 0) return;

    const nx = this.position.x + dx;
    const nz = this.position.z + dz;

    // combined move first — both axes must be free
    if (!this.collides(nx, nz)) {
      this.position.x = nx;
      this.position.z = nz;
      return;
    }

    // try step-up onto low obstacles (steps, curbs, door sills)
    const stepUp = this.findStepUp(nx, nz);
    if (stepUp !== null) {
      this.position.x = nx;
      this.position.z = nz;
      this.position.y = Math.max(this.position.y, stepUp);
      return;
    }

    // slide: move each axis independently where possible
    let moved = false;
    if (!this.collides(nx, this.position.z)) {
      this.position.x = nx;
      moved = true;
    }
    if (!this.collides(this.position.x, nz)) {
      this.position.z = nz;
      moved = true;
    }
    if (!moved) {
      this.velocity.x *= 0.2;
      this.velocity.z *= 0.2;
    }
  }

  private collides(x: number, z: number): boolean {
    const feet = this.position.y;
    const head = feet + HEIGHT;
    const boxes = this.structures.queryColliders(
      x - RADIUS, x + RADIUS, z - RADIUS, z + RADIUS,
      this.colliderPool
    );
    for (const b of boxes) {
      if (head <= b.minY + 0.05) continue;       // above the box
      if (feet >= b.maxY - STEP_HEIGHT) continue; // can step onto it
      if (x + RADIUS <= b.minX || x - RADIUS >= b.maxX) continue;
      if (z + RADIUS <= b.minZ || z - RADIUS >= b.maxZ) continue;
      return true;
    }
    return false;
  }

  private findStepUp(x: number, z: number): number | null {
    if (!this.grounded) return null;
    const feet = this.position.y;
    const boxes = this.structures.queryColliders(
      x - RADIUS, x + RADIUS, z - RADIUS, z + RADIUS,
      this.colliderPool
    );
    let best: number | null = null;
    for (const b of boxes) {
      const top = b.maxY;
      if (top - feet > STEP_HEIGHT || top <= feet + 0.05) continue;
      if (x + RADIUS <= b.minX || x - RADIUS >= b.maxX) continue;
      if (z + RADIUS <= b.minZ || z - RADIUS >= b.maxZ) continue;
      if (best === null || top > best) best = top;
    }
    if (best === null) return null;
    // ensure headroom
    if (this.collidesAt(x, z, best)) return null;
    return best;
  }

  private collidesAt(x: number, z: number, feetY: number): boolean {
    const head = feetY + HEIGHT;
    const boxes = this.structures.queryColliders(
      x - RADIUS, x + RADIUS, z - RADIUS, z + RADIUS,
      this.colliderPool
    );
    for (const b of boxes) {
      if (head <= b.minY + 0.05) continue;
      if (feetY >= b.maxY - 0.02) continue;
      if (x + RADIUS <= b.minX || x - RADIUS >= b.maxX) continue;
      if (z + RADIUS <= b.minZ || z - RADIUS >= b.maxZ) continue;
      return true;
    }
    return false;
  }

  private resolveVertical(startY: number): void {
    if (this.velocity.y > 0) {
      // head bump
      const head = this.position.y + HEIGHT;
      const boxes = this.structures.queryColliders(
        this.position.x - RADIUS, this.position.x + RADIUS,
        this.position.z - RADIUS, this.position.z + RADIUS,
        this.colliderPool
      );
      for (const b of boxes) {
        if (head > b.minY && startY + HEIGHT <= b.minY + 0.1) {
          this.position.y = b.minY - HEIGHT;
          this.velocity.y = 0;
          break;
        }
      }
    }
  }

  /** Highest floor (terrain or box top) under the player. */
  private groundHeight(x: number, z: number, probeY: number): number {
    let h = this.hf.heightAt(x, z);
    const boxes = this.structures.queryColliders(
      x - RADIUS, x + RADIUS, z - RADIUS, z + RADIUS,
      this.colliderPool
    );
    for (const b of boxes) {
      if (b.maxY > h && b.maxY <= probeY && b.minY < probeY) {
        // only if actually above this box (horizontal overlap guaranteed by query)
        h = b.maxY;
      }
    }
    return h;
  }

  private standableTop(x: number, z: number, atY: number): number {
    let top = -Infinity;
    const boxes = this.structures.queryColliders(
      x - RADIUS, x + RADIUS, z - RADIUS, z + RADIUS,
      this.colliderPool
    );
    for (const b of boxes) {
      if (atY >= b.maxY - 0.15 && b.maxY > top) top = b.maxY;
    }
    return top;
  }

  /* ------------------------------------------------------ interaction ----- */

  /** Find the nearest interactable in front of / around the player. */
  findInteractable(): Interactable | null {
    if (this.mode === 'sit' || this.mode === 'climb') return null;
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.structures.interactables) {
      const d = Math.hypot(it.x - this.position.x, it.z - this.position.z);
      if (d > it.radius) continue;
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }

  interact(it: Interactable): void {
    switch (it.kind) {
      case 'bench':
        this.startSit(it);
        break;
      case 'ladder':
        this.startClimb(it);
        break;
      case 'shrine':
      case 'campfire':
      case 'viewpoint':
        // handled by Game (toast + gesture)
        break;
    }
  }

  getSitPoint(): Interactable | null {
    return this.sitPoint;
  }
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}
