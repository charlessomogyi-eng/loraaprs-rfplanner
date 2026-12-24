/* Service worker for the LoRa APRS RF Planner PWA (from the Meshtastic Site Planner).
 *
 * Strategy (no build-time precache manifest, so it stays dependency-free):
 *  - Navigations: network-first, falling back to the cached app shell so the
 *    app opens offline and online visitors always get the latest index.html.
 *  - Same-origin GET assets (the hashed JS/CSS/wasm/worker, icons): cache-first,
 *    populated on first fetch. Hashed names make stale assets impossible.
 *  - Cross-origin requests (basemap tiles, SRTM terrain) bypass the worker;
 *    terrain has its own Cache API (terrain-v1) and tiles need the network.
 *
 * After the first online load every app asset is cached, so the UI, the WASM
 * engine, and any already-fetched terrain work offline. Bump CACHE to evict.
 */

const CACHE = 'loraaprs-rfplanner-v3';
// How long to wait for the network before opening the saved copy instead.
const NAV_TIMEOUT_MS = 6000;
const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg', './favicon.ico'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return; // tiles/terrain -> network

  // The guide is its own page. Leave it to the network, so it is never saved
  // over the offline copy of the app.
  if (new URL(req.url).pathname.includes('/guide')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const saved = async () => (await caches.match('./')) || (await caches.match('./index.html'));
        const network = fetch(req).then((res) => {
          // Never save an error page as the offline copy.
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return res;
        });
        const late = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS));
        try {
          const res = await Promise.race([network, late]);
          if (res && res.status < 500) return res;
          return (await saved()) || (await network);
        } catch {
          return (await saved()) || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
