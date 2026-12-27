// Range l'appli sur l'iPad : elle s'ouvre tout de suite, même sans réseau, et se met à jour d'un seul bloc.
// VERSION et FILES sont écrits à la publication (scripts/build-web.mjs).
const VERSION = 'essai';
const FILES = [];

const APP = 'opeldash-' + VERSION;
/** Morceaux de carte : js/tiles.js s'en occupe. */
const TILES = 'opeldash-carte';
const LETTERS = 'opeldash-lettres';
const VOICES = 'opeldash-voix';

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
    await caches.delete('opeldash-tuiles');
    const past = (await caches.keys()).filter((n) => n.startsWith('opeldash-') && ![APP, TILES, LETTERS, VOICES].includes(n));
    for (const name of past.slice(0, -1)) await caches.delete(name);
    await self.clients.claim();
  })());
});

/** Lettres de la carte : elles ne changent pas, une fois suffit. */
async function letters(request) {
  const cache = await caches.open(LETTERS), kept = await cache.match(request);
  if (kept) return kept;
  const fresh = await fetch(request);
  if (fresh.ok) await cache.put(request, fresh.clone());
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
  if (url.hostname === 'tiles.openfreemap.org' && url.pathname.startsWith('/fonts/')) {
    e.respondWith(letters(request));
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
