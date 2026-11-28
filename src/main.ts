/**
 * Mecoa entry point: boots the game in the background, wires the UI,
 * and registers the service worker for offline play.
 */
import './ui/styles.css';
import * as THREE from 'three';
import { Game } from './core/Game';
import { UI } from './ui/UI';

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const game = new Game();
  const ui = new UI(game);
  ui.boot();

  // portrait hint (CSS shows it on portrait phones)
  if (window.matchMedia('(orientation: portrait) and (max-width: 900px)').matches) {
    const hint = document.createElement('div');
    hint.id = 'orientation-hint';
    hint.innerHTML = '<div>⟳</div><div>Mecoa is played in landscape mode.<br/>Please rotate your device.</div>';
    document.body.appendChild(hint);
  }

  // kick off asset loading + world build immediately (progress feeds the loading screen)
  const readyPromise = game
    .init(canvas)
    .then(() => {
      ui.markReady();
      if (game.failedAssets.length) {
        console.warn('[mecoa] some assets failed to load:', game.failedAssets);
      }
    })
    .catch((err) => {
      console.error('[mecoa] init failed', err);
      ui.setOfflineStatus('Failed to start — reload to retry', false);
    });

  void readyPromise;

  // offline support
  registerServiceWorker(ui);

  // expose for debugging / automated checks
  (window as unknown as { mecoa: unknown }).mecoa = {
    game,
    ui,
    THREE,
    raycastScreen(u: number, v: number) {
      const cam = (game as unknown as { renderer: { camera: THREE.PerspectiveCamera; scene: THREE.Scene } }).renderer.camera;
      const rc = new THREE.Raycaster();
      rc.setFromCamera(new THREE.Vector2(u * 2 - 1, -(v * 2 - 1)), cam);
      const hits = rc.intersectObjects((game as unknown as { renderer: { scene: THREE.Scene } }).renderer.scene.children, true);
      return hits.slice(0, 6).map((h) => {
        const chain: string[] = [];
        let o: THREE.Object3D | null = h.object;
        while (o) { chain.push(o.name || o.type); o = o.parent; }
        return { dist: +h.distance.toFixed(1), chain, point: h.point.toArray().map((n) => +n.toFixed(1)) };
      });
    },
  };
}

function registerServiceWorker(ui: UI): void {
  if (!('serviceWorker' in navigator)) {
    ui.setOfflineStatus('Offline play not supported by this browser', false);
    return;
  }
  if (!import.meta.env.PROD) {
    ui.setOfflineStatus('Dev mode — offline cache disabled', false);
    return;
  }
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      const update = () => {
        const installing = reg.installing;
        if (installing) {
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed') {
              if (navigator.serviceWorker.controller) {
                ui.setOfflineStatus('Update ready — reload to apply', true);
              } else {
                ui.setOfflineStatus('Ready to play offline ✓', true);
              }
            } else if (installing.state === 'redundant') {
              ui.setOfflineStatus('Offline cache incomplete — connect to retry', false);
            }
          });
        } else if (reg.active) {
          ui.setOfflineStatus('Ready to play offline ✓', true);
        }
      };
      update();
      reg.addEventListener('updatefound', update);
      // verify existing cache periodically is unnecessary — runtime serves from cache
    } catch (e) {
      console.warn('[mecoa] service worker registration failed', e);
      ui.setOfflineStatus('Online play only (cache unavailable)', false);
    }
  });
}

void boot();
