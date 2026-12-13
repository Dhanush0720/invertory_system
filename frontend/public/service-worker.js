/* eslint-disable no-restricted-globals */
// Lets the app open without internet. All its screens are kept on the phone after the first visit.
// With internet the newest version is always used; the saved copy is only a fallback.
const CACHE = 'nirvahana-app-v2';
const FONTS = 'nirvahana-fonts-v1';
const SHELL = '/index.html';
const MANIFEST = '/asset-manifest.json';
const EXTRAS = ['/manifest.json', '/assets/logo/7042.png', '/icons/icon-192.png', '/icons/favicon-48.png'];
const NAV_WAIT = 5000; // on very slow internet, open the saved copy instead of a blank screen

const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html');
const fresh = (url) => fetch(url, { cache: 'no-cache' });

// Save every file of the live version, then switch the saved page over to it. The page is stored last,
// so a download that stops half way leaves the previous complete copy in use.
let syncing = null;
function sync() {
  if (!syncing) syncing = doSync().finally(() => { syncing = null; });
  return syncing;
}
async function doSync() {
  const cache = await caches.open(CACHE);
  const [manifestRes, shellRes] = await Promise.all([fresh(MANIFEST), fresh('/')]);
  if (!manifestRes.ok || isHtml(manifestRes) || !shellRes.ok) throw new Error('app files not available');
  const text = await manifestRes.text();
  const shell = await shellRes.text();
  const files = Object.values(JSON.parse(text).files).filter((f) => /\/static\/.+\.(js|css|png|svg|jpg|woff2?)$/.test(f));
  const old = await cache.match(MANIFEST);
  if (old && (await old.text()) === text) return;
  if (!files.some((f) => /\/main\.[^/]+\.js$/.test(f) && shell.includes(f))) throw new Error('a new version is being published');

  await Promise.all(files.map(async (f) => {
    if (await cache.match(f)) return; // the name changes whenever the content does
    const res = await fetch(f);
    if (!res.ok || isHtml(res)) throw new Error(`missing ${f}`);
    await cache.put(f, res);
  }));
  await Promise.all(EXTRAS.map((f) => fresh(f).then((r) => (r.ok && !isHtml(r) ? cache.put(f, r) : null)).catch(() => null)));
  await cache.put(SHELL, new Response(shell, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  await cache.put(MANIFEST, new Response(text, { headers: { 'Content-Type': 'application/json' } }));
  const keep = new Set(files);
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/static/') && !keep.has(pathname)) await cache.delete(req);
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(sync().catch((e) => console.warn('[app] offline copy not ready yet:', e.message)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function openPage(request) {
  const saved = await (await caches.open(CACHE)).match(SHELL);
  const network = fetch(request);
  if (!saved) return network;
  network.catch(() => {}); // the saved copy may already have been used
  const wait = new Promise((resolve) => { setTimeout(() => resolve(null), NAV_WAIT); });
  try {
    const res = await Promise.race([network, wait]);
    return res && res.status < 500 ? res : saved;
  } catch { return saved; }
}

async function appFile(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) || fetch(request);
}

async function font(request) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { event.respondWith(font(request)); return; }
  // College data (the API) is never stored here: only the app's own screens are.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(openPage(request));
    event.waitUntil(sync().catch(() => {}));
    return;
  }
  if (url.pathname.startsWith('/static/') || EXTRAS.includes(url.pathname)) event.respondWith(appFile(request));
});
