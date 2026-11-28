/**
 * Mecoa service worker — versioned offline cache.
 *
 * Strategy:
 *  - install: fetch asset-manifest.json (lists every app + public file),
 *    download ALL of them into a NEW cache (`mecoa-v<version>`).
 *    If every file verifies (response.ok), the new cache is complete and the
 *    old cache is deleted in activate. If anything fails, install aborts and
 *    the previous working cache remains untouched (never destroy first).
 *  - fetch: cache-first for same-origin GET, network fallback, then cache the
 *    response so the next visit works offline.
 */
const VERSION = 'v1';
const CACHE_PREFIX = 'mecoa-';
const CURRENT = `${CACHE_PREFIX}${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CURRENT);
      const res = await fetch('./asset-manifest.json');
      if (!res.ok) throw new Error('manifest fetch failed: ' + res.status);
      const manifest = await res.json();
      const files = Array.isArray(manifest.files) ? manifest.files : [];
      if (files.length < 10) throw new Error('manifest suspiciously small');

      // download everything; verify each
      let failed = 0;
      const queue = [...files];
      const workers = 8;
      await Promise.all(
        Array.from({ length: workers }, async () => {
          for (;;) {
            const path = queue.shift();
            if (!path) break;
            try {
              const r = await fetch(path, { cache: 'reload' });
              if (!r.ok) throw new Error(String(r.status));
              await cache.put(path, r);
            } catch (e) {
              failed++;
              console.warn('[sw] failed to cache', path, e);
            }
          }
        })
      );
      if (failed > 0) {
        // abort: remove the partial new cache so the old one stays authoritative
        await caches.delete(CURRENT);
        throw new Error(`${failed} files failed to cache`);
      }
      // success — mark this SW ready to take over
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CURRENT)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CURRENT);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) {
        // refresh in the background (stale-while-revalidate)
        event.waitUntil(
          fetch(req)
            .then((r) => {
              if (r.ok) return cache.put(req, r.clone());
            })
            .catch(() => {})
        );
        return cached;
      }
      try {
        const r = await fetch(req);
        if (r.ok) await cache.put(req, r.clone());
        return r;
      } catch (e) {
        // offline miss — try the app shell for navigations
        if (req.mode === 'navigate') {
          const shell = await cache.match('./index.html');
          if (shell) return shell;
        }
        throw e;
      }
    })()
  );
});
