/**
 * Isometric-style orthographic camera with 90° rotation steps, smooth panning,
 * wheel/pinch zoom and edge clamping to the map. Screen → world picking is done
 * by the input layer with a ray/plane intersection, so this stays UI-free.
 */
import * as THREE from 'three';

const PITCH = THREE.MathUtils.degToRad(42);
const DISTANCE = 90;
const BASE_VIEW = 26; // world units visible vertically at zoom 1
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 3.4;

export class CameraRig {
  readonly camera: THREE.OrthographicCamera;
  readonly target = new THREE.Vector3(0, 0, 0);

  private desiredTarget = new THREE.Vector3(0, 0, 0);
  private yaw = THREE.MathUtils.degToRad(45);
  private desiredYaw = THREE.MathUtils.degToRad(45);
  private zoom = 1;
  private desiredZoom = 1;
  private aspect = 1;
  private bounds: number;

  constructor(bounds = 28) {
    this.bounds = bounds;
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    this.update(0, true);
  }

  resize(width: number, height: number): void {
    this.aspect = Math.max(0.2, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
    this.applyProjection();
  }

  private applyProjection(): void {
    let halfH = BASE_VIEW / this.zoom / 2;
    let halfW = halfH * this.aspect;
    // Portrait phones: guarantee enough horizontal city, otherwise the view is
    // a narrow letterbox around the target.
    const minHalfW = 11;
    if (halfW < minHalfW) {
      halfW = minHalfW;
      halfH = halfW / this.aspect;
    }
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  rotate(step: -1 | 1): void {
    this.desiredYaw += (step * Math.PI) / 2;
  }

  setYawIndex(index: number): void {
    this.desiredYaw = THREE.MathUtils.degToRad(45 + index * 90);
  }

  get yawIndex(): number {
    const deg = THREE.MathUtils.radToDeg(this.yaw) - 45;
    return ((Math.round(deg / 90) % 4) + 4) % 4;
  }

  zoomBy(factor: number): void {
    this.desiredZoom = THREE.MathUtils.clamp(this.desiredZoom * factor, MIN_ZOOM, MAX_ZOOM);
  }

  get zoomLevel(): number {
    return this.desiredZoom;
  }

  /** Pan by a screen-space delta in pixels. */
  panScreen(dx: number, dy: number, viewportHeight: number): void {
    const worldPerPixel = BASE_VIEW / this.zoom / Math.max(1, viewportHeight);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(dx * worldPerPixel);
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(dy * worldPerPixel * 1.35);
    this.desiredTarget.add(right).add(forward);
    this.clampTarget();
  }

  panWorld(dx: number, dz: number): void {
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(dx);
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(dz);
    this.desiredTarget.add(right).add(forward);
    this.clampTarget();
  }

  centerOn(x: number, z: number): void {
    this.desiredTarget.set(x, 0, z);
    this.clampTarget();
  }

  private clampTarget(): void {
    const limit = this.bounds + 2;
    this.desiredTarget.x = THREE.MathUtils.clamp(this.desiredTarget.x, -limit, limit);
    this.desiredTarget.z = THREE.MathUtils.clamp(this.desiredTarget.z, -limit, limit);
  }

  update(dt: number, immediate = false): void {
    const k = immediate ? 1 : 1 - Math.pow(0.001, dt);
    this.target.lerp(this.desiredTarget, k);
    this.yaw += (this.desiredYaw - this.yaw) * (immediate ? 1 : 1 - Math.pow(0.0001, dt));
    this.zoom += (this.desiredZoom - this.zoom) * (immediate ? 1 : 1 - Math.pow(0.002, dt));

    this.applyProjection();

    const horizontal = Math.cos(PITCH) * DISTANCE;
    const height = Math.sin(PITCH) * DISTANCE;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * horizontal,
      this.target.y + height,
      this.target.z + Math.cos(this.yaw) * horizontal,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  serialize(): { x: number; z: number; zoom: number; yaw: number } {
    return { x: this.desiredTarget.x, z: this.desiredTarget.z, zoom: this.desiredZoom, yaw: this.yawIndex };
  }

  restore(state: { x?: number; z?: number; zoom?: number; yaw?: number } | null | undefined): void {
    if (!state) return;
    if (typeof state.x === 'number' && typeof state.z === 'number') this.desiredTarget.set(state.x, 0, state.z);
    if (typeof state.zoom === 'number') this.desiredZoom = THREE.MathUtils.clamp(state.zoom, MIN_ZOOM, MAX_ZOOM);
    if (typeof state.yaw === 'number') this.setYawIndex(state.yaw);
    this.clampTarget();
    this.update(0, true);
  }
}
