/* Kenrish Collection service worker.
 *
 * This file is a template. `npm run build` (see swPlugin in vite.config.ts)
 * fills in the two placeholders below and writes the result to dist/sw.js:
 *   __VERSION__   a hash of this build, so every deploy installs a new worker
 *   __PRECACHE__  the app shell: index.html plus the JS/CSS every customer page
 *                 needs. Admin-only chunks are left out; they cache on first use.
 *
 * Strategy
 *   Page loads (navigations): network first, cached shell if the network fails
 *     or takes longer than NAV_TIMEOUT_MS, so the app still opens offline.
 *   /assets/* (content-hashed, never change): cache first.
 *   /api/, /media/, /django-admin/, /static/ and other origins: untouched.
 *
 * Updates: a new worker waits instead of taking over mid-visit. The page shows
 * an "update ready" prompt and posts SKIP_WAITING when the customer accepts.
 */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `kenrish-${VERSION}`;
const SHELL_URL = '/';
const NAV_TIMEOUT_MS = 4000;
const BYPASS = ['/api/', '/media/', '/django-admin/', '/static/'];
// Servers add Vary (Origin, Accept-Encoding) and module scripts send an Origin
// header the install-time requests lacked; cached files are content-hashed,
// so match on URL alone.
const MATCH = { ignoreVary: true };

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Kenrish</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,sans-serif;background:#faf7f2;color:#1a1a1a;text-align:center;padding:24px}
img{width:72px;height:72px;border-radius:16px}h1{font-size:20px;margin:16px 0 8px}
p{color:#666;margin:0 0 20px;line-height:1.5}button{height:44px;padding:0 24px;border:0;border-radius:999px;
background:#1a1a1a;color:#fff;font-size:15px;font-weight:600}</style></head><body><main>
<img src="/icon-192.png" alt=""><h1>You're offline</h1>
<p>Check your data or Wi-Fi, then try again.<br>Huna mtandao. Angalia data au Wi-Fi, kisha ujaribu tena.</p>
<button onclick="location.reload()">Try again</button></main></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('kenrish-') && key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function fromNetworkOrShell(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(request);
  network.catch(() => {}); // a late failure after the timeout is not an error
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS));
  try {
    const response = await Promise.race([network, timeout]);
    if (response) return response;
    // Slow network: serve the cached shell now if we have one, else keep waiting.
    const shell = await cache.match(SHELL_URL, MATCH);
    return shell || await network;
  } catch {
    return (await cache.match(SHELL_URL, MATCH))
      || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (BYPASS.some((prefix) => url.pathname.startsWith(prefix))) return;

  if (request.mode === 'navigate') {
    event.respondWith(fromNetworkOrShell(request));
  } else if (url.pathname.startsWith('/assets/') || PRECACHE.includes(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
