/**
 * Camera: smooth third-person orbit with collision, and first-person mode.
 * Camera rotation is independent of player facing.
 */
import * as THREE from 'three';
import type { HeightField } from '../world/HeightField';
import type { Structures } from '../world/Structures';

export type CameraMode = 'third' | 'first';

const PITCH_MIN = -1.15;
const PITCH_MAX = 1.25;

export class CameraRig {
  yaw = Math.PI;
  pitch = -0.18;
  mode: CameraMode = 'third';
  distance = 4.6;      // desired
  smoothDistance = 4.6;
  private fovTarget = 62;
  private headSmooth = new THREE.Vector3();
  private posSmooth = new THREE.Vector3();
  private initialized = false;
  private boxPool: import('../world/Structures').Collider[] = [];

  sensitivity = 1;
  invertY = false;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private hf: HeightField,
    private structures: Structures
  ) {}

  rotate(dx: number, dy: number): void {
    const s = 0.0032 * this.sensitivity;
    this.yaw -= dx * s;
    this.pitch += (this.invertY ? dy : -dy) * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch, PITCH_MIN, PITCH_MAX);
  }

  toggleMode(): void {
    this.mode = this.mode === 'third' ? 'first' : 'third';
  }

  update(dt: number, playerPos: THREE.Vector3, headY: number, charVisible: (v: boolean) => void): void {
    const head = new THREE.Vector3(playerPos.x, headY, playerPos.z);
    if (!this.initialized) {
      this.headSmooth.copy(head);
      this.posSmooth.copy(head);
      this.initialized = true;
    }
    const k = 1 - Math.exp(-dt * 18);
    this.headSmooth.lerp(head, k);

    if (this.mode === 'first') {
      this.camera.position.copy(this.headSmooth);
      // avoid clipping into terrain
      const ground = this.hf.heightAt(this.camera.position.x, this.camera.position.z) + 0.25;
      if (this.camera.position.y < ground) this.camera.position.y = ground;
      // camera looks along (sin, cos) of yaw → three's -z convention needs +π
      const e = new THREE.Euler(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(e);
      this.camera.fov += (72 - this.camera.fov) * (1 - Math.exp(-dt * 8));
      this.camera.updateProjectionMatrix();
      charVisible(false);
      return;
    }

    charVisible(true);
    this.camera.fov += (this.fovTarget - this.camera.fov) * (1 - Math.exp(-dt * 8));
    this.camera.updateProjectionMatrix();

    // orbit direction from yaw/pitch
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch) + 0.18,
      Math.cos(this.yaw) * Math.cos(this.pitch)
    ).normalize();

    // desired camera position = head - dir * distance (dir points behind player)
    const maxDist = this.smoothDistance;
    let dist = maxDist;

    // terrain collision: march along the ray
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * maxDist;
      const p = new THREE.Vector3().copy(this.headSmooth).addScaledVector(dir, -t);
      const ground = this.hf.heightAt(p.x, p.z) + 0.45;
      if (p.y < ground) {
        dist = Math.min(dist, Math.max(2.4, t - (maxDist / steps) * 0.5));
        break;
      }
    }

    // structure collision: sample boxes along the ray
    const back = new THREE.Vector3().copy(this.headSmooth);
    const fwd = dir.clone().negate(); // toward camera
    for (let i = 1; i <= 6; i++) {
      const t = (i / 6) * dist;
      const p = new THREE.Vector3().copy(this.headSmooth).addScaledVector(fwd, t);
      const boxes = this.structures.queryColliders(p.x - 0.2, p.x + 0.2, p.z - 0.2, p.z + 0.2, this.boxPool);
      let hit = false;
      for (const b of boxes) {
        if (p.y > b.minY && p.y < b.maxY) { hit = true; break; }
      }
      if (hit) {
        // keep at least ~2.4m so the camera never hugs the character's face;
        // slightly clipping a wall beats an unplayable view
        dist = Math.max(2.4, t - 0.35);
        break;
      }
      void back;
    }

    this.smoothDistance += (dist - this.smoothDistance) * (1 - Math.exp(-dt * 14));

    const desired = new THREE.Vector3().copy(this.headSmooth).addScaledVector(dir, -this.smoothDistance);
    // keep above terrain
    const g = this.hf.heightAt(desired.x, desired.z) + 0.35;
    if (desired.y < g) desired.y = g;

    const pk = 1 - Math.exp(-dt * 22);
    this.posSmooth.lerp(desired, pk);
    this.camera.position.copy(this.posSmooth);

    const look = new THREE.Vector3().copy(this.headSmooth);
    const m = new THREE.Matrix4().lookAt(this.camera.position, look, new THREE.Vector3(0, 1, 0));
    this.camera.quaternion.setFromRotationMatrix(m);
  }
}
