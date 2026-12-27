// Carte gardée sur l'iPad : les morceaux déjà vus, et ceux du trajet pris d'avance. Sans réseau, la carte continue.
import { link, request, store, wait } from './base.js';

const SITE = 'https://tiles.openfreemap.org/', SHELF = 'opeldash-carte';
/** Un morceau gardé sert tel quel pendant 45 jours, puis on préfère le nouveau quand le réseau est là. */
const FRESH = 45 * 86400000;
const MOST = 4000;
/** Carte prise d'avance : 60 km devant, complétée quand il en reste moins de 40. */
const REACH = 60000, REFILL = 40000;
/** Niveaux de carte, du plus fin au plus large. Le fournisseur s'arrête à 14. */
const LEVELS = [14, 13, 12, 11, 10, 9];

const column = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const row = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
};

/** Morceaux qui touchent un carré de `side` morceaux de demi-largeur autour d'un point. */
function patch(keys, p, z, side) {
  const x = column(p.lon, z), y = row(p.lat, z), last = 2 ** z - 1;
  for (let i = Math.floor(x - side); i <= Math.floor(x + side); i++) {
    for (let j = Math.max(0, Math.floor(y - side)); j <= Math.min(last, Math.floor(y + side)); j++) keys.add(`${z}/${i}/${j}`);
  }
}

/**
 * Morceaux de carte le long d'un tracé, entre deux distances, les plus proches d'abord.
 * Un bon kilomètre de chaque côté au niveau le plus fin ; plus on regarde loin, plus les morceaux sont grands.
 */
export function corridor(line, from, to) {
  const keys = new Set();
  for (let d = Math.max(0, from); ; d = Math.min(d + 400, to)) {
    const p = line.position(d);
    for (const z of LEVELS) patch(keys, p, z, 0.65);
    if (d >= to) return [...keys];
  }
}

/** Morceaux des environs, sans trajet : quatre kilomètres autour de la voiture. */
export function vicinity(p) {
  const keys = new Set();
  for (const z of LEVELS) patch(keys, p, z, z === 14 ? 2.4 : z === 13 ? 1.4 : 0.7);
  return [...keys];
}

export class Tiles {
  /** Appelé avec la liste des morceaux à redemander, quand le réseau est revenu. */
  onBack = null;
  #shelf = null;
  #address = null;
  #asking = null;
  /** Morceaux sûrs d'être sur l'iPad, vérifiés depuis l'ouverture. */
  #have = new Set();
  #lost = new Set();
  #calling = false;
  #queue = [];
  #workers = 0;
  #line = null;
  #until = 0;
  #spot = '';
  #count = 0;

  /** `shelf` remplace la mémoire de l'iPad pendant un test. */
  constructor(shelf = globalThis.caches?.open(SHELF)) {
    this.#shelf = Promise.resolve(shelf).catch(() => null);
  }

  /** Ce que le moteur de carte appelle pour chaque morceau : « carte://14/8345/5678 ». */
  serve = async ({ url }, { signal }) => ({ data: await this.#give(url.replace(/^\w+:\/\//, ''), signal) });

  async #give(key, signal) {
    const kept = await this.#kept(key);
    if (kept?.young) return kept.data;
    try {
      // Un vieux morceau vaut mieux qu'une attente : il s'affiche si le nouveau tarde.
      return kept && link.up ? await Promise.race([this.#load(key, signal), new Promise((_, no) => { setTimeout(no, 1500); })]) : await this.#load(key, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (kept) return kept.data;
      this.#lost.add(key);
      this.#recall();
      throw e;
    }
  }

  /** Les trous de la carte se comblent dès que le réseau repasse. */
  async #recall() {
    if (this.#calling) return;
    this.#calling = true;
    await link.back(5000);
    this.#calling = false;
    const list = [...this.#lost];
    this.#lost.clear();
    this.onBack?.(list.map((k) => k.split('/').map(Number)).map(([z, x, y]) => ({ z, x, y })));
  }

  async #kept(key) {
    try {
      const r = await (await this.#shelf)?.match('carte/' + key);
      return r ? { data: await r.arrayBuffer(), young: Date.now() - Number(r.headers.get('x-kept')) < FRESH } : null;
    } catch {
      return null;
    }
  }

  async #load(key, signal, slow = false) {
    if (!link.up) throw new Error('sans réseau');
    const stop = new AbortController(), end = () => stop.abort(), timer = setTimeout(end, 10000);
    signal?.addEventListener('abort', end);
    try {
      let r = await fetch(await this.#where(key), { signal: stop.signal, priority: slow ? 'low' : 'auto' });
      // Carte de la semaine passée retirée du serveur : on redemande la bonne adresse.
      if (r.status === 404 && (await this.#ask())) r = await fetch(await this.#where(key), { signal: stop.signal });
      link.heard();
      if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status);
      const data = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0);
      this.#keep(key, data);
      return data;
    } catch (e) {
      if (!signal?.aborted && !/^HTTP/.test(e.message)) link.missed();
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
    }
  }

  async #keep(key, data) {
    this.#have.add(key);
    try {
      const shelf = await this.#shelf;
      if (!shelf) return;
      await shelf.put('carte/' + key, new Response(data.slice(0), { headers: { 'x-kept': String(Date.now()) } }));
      if (++this.#count % 150) return;
      // Les plus anciens laissent la place.
      const keys = await shelf.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MOST))) await shelf.delete(k);
    } catch { /* mémoire pleine : la carte continue avec le réseau */ }
  }

  // -------------------------------------------------------------- Adresse des morceaux

  /** L'adresse change chaque semaine, avec la carte. La dernière connue sert en attendant, et sans réseau. */
  async #where(key) {
    if (!this.#address) {
      const old = store.get('planet');
      if (old && Date.now() - old.time < 6 * 86400000) {
        this.#address = old.url;
        this.#ask();
      } else if (!(await this.#ask())) {
        if (!old) throw new Error('adresse inconnue');
        this.#address = old.url;
      }
    }
    const [z, x, y] = key.split('/');
    return this.#address.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }

  /** Demande l'adresse du moment. Rend vrai si elle est nouvelle. */
  #ask() {
    this.#asking ??= request(SITE + 'planet', { timeout: 6000 }).then((j) => {
      const url = j?.tiles?.[0], fresh = typeof url === 'string' && url.includes('{z}') && url !== this.#address;
      if (fresh) this.#address = url;
      if (url) store.set('planet', { url, time: Date.now() });
      return fresh;
    }).catch(() => false).finally(() => { this.#asking = null; });
    return this.#asking;
  }

  // -------------------------------------------------------------- D'avance

  /** À appeler toutes les quelques secondes. `line`, `along` : le trajet en cours ; sans lui, les environs de `here`. */
  ahead(here, line = null, along = 0) {
    if (line !== this.#line) {
      this.#line = line;
      this.#until = along;
      this.#queue = [];
      this.#spot = '';
    }
    if (line) {
      if (this.#until >= line.length || this.#until - along > REFILL) return;
      const to = Math.min(line.length, along + REACH);
      this.#queue.push(...corridor(line, Math.max(along, this.#until), to));
      this.#until = to;
    } else {
      const spot = `${Math.floor(column(here.lon, 14))}/${Math.floor(row(here.lat, 14))}`;
      if (spot === this.#spot) return;
      this.#spot = spot;
      this.#queue = vicinity(here);
    }
    // Trois à la fois, pas plus : la carte à l'écran passe d'abord.
    for (let n = this.#workers; n < 3; n++) this.#work();
  }

  /** Morceaux encore à prendre. */
  get left() { return this.#queue.length; }

  async #work() {
    this.#workers++;
    const tries = new Map();
    for (let key; (key = this.#queue.shift());) {
      if (this.#have.has(key)) continue;
      if ((await this.#kept(key))?.young) {
        this.#have.add(key);
        continue;
      }
      const line = this.#line, start = Date.now();
      try {
        await this.#load(key, null, true);
        // Réseau lent : autant de repos que de travail, pour laisser passer l'itinéraire et la musique.
        const took = Date.now() - start;
        if (took > 2500) await wait(took);
      } catch {
        // Coupure : on reprendra là. Serveur qui refuse : trois essais, puis on passe au suivant.
        const n = link.up ? (tries.get(key) ?? 0) + 1 : 0;
        tries.set(key, n);
        await link.back(4000);
        if (line === this.#line && n < 3) this.#queue.unshift(key);
      }
    }
    this.#workers--;
  }
}
