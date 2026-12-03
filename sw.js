// Service worker — inspired by Jeremy Keith: https://adactio.com/journal/9775

const SW_VERSION = '__BUILD_VERSION__';

const CACHE_NAME = `static-${SW_VERSION}`;
const OFFLINE_FALLBACK_URL = '/offline/';

/**
 * Pre-cache essential pages during install.
 *
 * @returns {Promise<void>}
 */
async function updateStaticCache () {
  const cache = await caches.open(CACHE_NAME);

  // Non-blocking: cache in background
  cache.addAll([
    '/about/',
  ]).catch(() => { /* best effort: never fail install over it */ });

  // Blocking: wait for these before completing install
  await cache.addAll([
    '/avatar.jpg',
    OFFLINE_FALLBACK_URL,
    '/',
  ]);

  // The page that installs this worker fetched its CSS/JS before the worker
  // controlled it, so runtime caching never sees them: precache the hashed
  // bundles the homepage references, or the first offline page is unstyled.
  const home = await cache.match('/');
  if (home) {
    const html = await home.text();
    const assets = [...html.matchAll(/(?:href|src)="(\/[^"]+-[A-Z0-9]{8}\.(?:css|js))"/g)].map(match => match[1]);
    await cache.addAll([...new Set(assets)]);
  }
}

/**
 * Content-hashed bundles (`/global-SG5QK7VL.css`) and the fonts they reference
 * (`/newsreader-latin-400-normal-IALEXUIR.woff2`) are immutable per build, so
 * they are safe to cache at runtime. Unhashed paths are not: `npm run dev`
 * serves `/global.css` under a never-changing cache name, and caching it would
 * pin a stale stylesheet until the worker is replaced.
 *
 * @param {URL} url
 * @returns {boolean}
 */
function isHashedAsset (url) {
  return /-[A-Z0-9]{8}\.(?:css|js|woff2)$/.test(url.pathname);
}

// Install: pre-cache essential assets, then activate immediately so the
// newly-installed SW can take over on first load.
self.addEventListener('install', (event) => {
  event.waitUntil(
    updateStaticCache().then(() => self.skipWaiting())
  );
});

// Activate: remove old caches from previous versions and claim existing clients
// so already-open tabs are controlled without requiring a reload.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Fetch: network-first for HTML (with runtime cache warming + offline fallback),
// cache-first for other assets (hashed styles and scripts are cached).
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignore non-GET requests
  if (request.method !== 'GET') { return; }

  // Ignore requests from other hosts
  if (url.hostname !== self.location.hostname) { return; }

  const accept = request.headers.get('Accept') ?? '';

  // HTML: try network first; on success, warm the runtime cache; on failure,
  // fall back to a previously-cached copy, then to the offline page.
  if (accept.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response && response.ok) {
            const copy = response.clone();
            const cache = await caches.open(CACHE_NAME);
            // Don't await — cache.put is fire-and-forget so the response
            // reaches the client without extra latency.
            cache.put(request, copy).catch(() => { /* ignore cache put errors */ });
          }
          return response;
        })
        .catch(() =>
          caches.match(request)
            .then((response) => response || caches.match(OFFLINE_FALLBACK_URL))
        )
    );
    return;
  }

  // Non-HTML: try cache first, fall back to network
  event.respondWith(
    caches.match(request)
      .then((response) => {
        if (response) { return response; }

        return fetch(request)
          .then((response) => {
            // Without this every page (even /offline/) rendered unstyled once
            // offline. Only content-hashed bundles: see isHashedAsset().
            if (response.ok && isHashedAsset(url)) {
              const copy = response.clone();
              // waitUntil keeps the worker alive until the write lands.
              event.waitUntil(
                caches.open(CACHE_NAME)
                  .then((cache) => cache.put(request, copy))
                  .catch(() => { /* ignore cache put errors */ })
              );
            }
            return response;
          })
          .catch((err) => {
            // For image requests, return an offline placeholder SVG
            if (accept.includes('image')) {
              return new Response('<svg role="img" aria-labelledby="offline-title" viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg"><title id="offline-title">Offline</title><g fill="none" fill-rule="evenodd"><path fill="#D8D8D8" d="M0 0h400v300H0z"/><text fill="#9B9B9B" font-family="Helvetica Neue,Arial,Helvetica,sans-serif" font-size="72" font-weight="bold"><tspan x="93" y="172">offline</tspan></text></g></svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
            }
            throw err;
          });
      })
  );
});
