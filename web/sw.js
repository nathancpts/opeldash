// Range l'appli sur l'iPad : elle s'ouvre tout de suite, même sans réseau, et se met à jour d'un seul bloc.
// VERSION et FILES sont écrits à la publication (scripts/build-web.mjs).
const VERSION = 'essai';
const FILES = [];

const APP = 'opeldash-' + VERSION;
const TILES = 'opeldash-tuiles';
const VOICES = 'opeldash-voix';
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
    // La version d'avant reste rangée : un écran déjà ouvert, en route, continue avec ses propres fichiers.
    const past = (await caches.keys()).filter((n) => n.startsWith('opeldash-') && n !== APP && n !== TILES && n !== VOICES);
    for (const name of past.slice(0, -1)) await caches.delete(name);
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

/** Voix du guidage : téléchargée une fois, gardée d'une version à l'autre. Une nouvelle prise remplace l'ancienne. */
async function voice(request) {
  const cache = await caches.open(VOICES), kept = await cache.match(request);
  if (kept) return kept;
  const fresh = await fetch(request);
  if (fresh.ok) {
    const name = request.url.replace(/-\d+\.bin$/, '');
    for (const k of await cache.keys()) if (k.url.startsWith(name + '-')) await cache.delete(k);
    await cache.put(request, fresh.clone());
  }
  return fresh;
}

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET') return;
  // Les morceaux de carte déjà vus restent sur l'iPad : tes trajets habituels marchent même sans réseau.
  if (url.hostname === 'tiles.openfreemap.org' && /\.pbf$/.test(url.pathname)) {
    e.respondWith(tile(request));
    return;
  }
  if (url.origin !== location.origin || !FILES.length) return;
  if (/\/voices\/[\w-]+\.bin$/.test(url.pathname)) {
    e.respondWith(voice(request));
    return;
  }
  e.respondWith((async () => {
    const kept = await (await caches.open(APP)).match(request, { ignoreSearch: true });
    return kept ?? await caches.match(request, { ignoreSearch: true }) ?? fetch(request);
  })());
});
