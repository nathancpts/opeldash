// Range l'appli sur l'iPad : elle s'ouvre tout de suite, même sans réseau, et se met à jour d'un seul bloc.
// VERSION et FILES sont écrits à la publication (scripts/build-web.mjs).
const VERSION = 'essai';
const FILES = [];

const APP = 'opeldash-' + VERSION;
const TILES = 'opeldash-tuiles';
const MAX_TILES = 900;

self.addEventListener('install', (e) => {
  if (!FILES.length) {
    self.skipWaiting();
    return;
  }
  e.waitUntil((async () => {
    const cache = await caches.open(APP);
    // `reload` : on prend les fichiers du serveur, pas une copie gardée par le navigateur.
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('opeldash-') && name !== APP && name !== TILES) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

let count = 0;
async function tile(request) {
  const cache = await caches.open(TILES), kept = await cache.match(request);
  if (kept) return kept;
  const fresh = await fetch(request);
  if (fresh.ok) {
    await cache.put(request, fresh.clone());
    if (++count % 60 === 0) {
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(k);
    }
  }
  return fresh;
}

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET') return;
  // Les morceaux de carte 3D déjà vus restent sur l'iPad : tes trajets habituels marchent même sans réseau.
  if (url.hostname === 'tiles.openfreemap.org' && /\.pbf$/.test(url.pathname)) {
    e.respondWith(tile(request));
    return;
  }
  if (url.origin !== location.origin || !FILES.length) return;
  e.respondWith((async () => {
    const kept = await (await caches.open(APP)).match(request, { ignoreSearch: true });
    return kept ?? fetch(request);
  })());
});
