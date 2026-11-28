/**
 * WebGL renderer setup + quality management.
 */
import * as THREE from 'three';
import type { Settings } from '../core/Settings';

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  constructor(canvas: HTMLCanvasElement, settings: Settings) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x9fd0e2);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4200);
    this.camera.position.set(0, 30, 60);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Apply graphics settings (pixel ratio, shadows). */
  applySettings(settings: Settings): void {
    const dpr = window.devicePixelRatio || 1;
    const cap = settings.quality === 'low' ? 1.25 : settings.quality === 'medium' ? 1.6 : 2;
    this.renderer.setPixelRatio(Math.min(dpr, cap) * settings.resolutionScale);
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.resize();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
