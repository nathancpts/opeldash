// Outils communs : évènements, mémoire de l'iPad, requêtes, écriture des nombres.

/** Petit émetteur d'évènements : `on(nom, fonction)` et `emit(nom, valeurs)`. */
export class Emitter {
  #handlers = new Map();

  on(name, fn) {
    for (const n of name.split(' ')) {
      if (!this.#handlers.has(n)) this.#handlers.set(n, new Set());
      this.#handlers.get(n).add(fn);
    }
    return this;
  }

  emit(name, ...values) {
    for (const fn of this.#handlers.get(name) ?? []) fn(...values);
  }
}

const spare = new Map();
let area = null;
try {
  area = globalThis.localStorage ?? null;
  area?.setItem('od.test', '1');
  area?.removeItem('od.test');
} catch {
  area = null;
}

/** Ce que l'appli retient d'une ouverture à l'autre. */
export const store = {
  get(key, fallback = null) {
    try {
      const raw = area ? area.getItem('od.' + key) : spare.get(key);
      return raw === null || raw === undefined ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    const raw = JSON.stringify(value);
    try {
      if (area) area.setItem('od.' + key, raw); else spare.set(key, raw);
    } catch {
      spare.set(key, raw);
    }
  },
  remove(key) {
    try { area?.removeItem('od.' + key); } catch { /* rien à retirer */ }
    spare.delete(key);
  },
  /** Tous les noms retenus. */
  keys() {
    const found = new Set(spare.keys());
    try {
      for (let i = 0; i < (area?.length ?? 0); i++) if (area.key(i).startsWith('od.')) found.add(area.key(i).slice(3));
    } catch { /* mémoire fermée */ }
    return [...found];
  },
};

export class HttpError extends Error {
  constructor(status, retryAfter = null) {
    super('HTTP ' + status);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/**
 * Le réseau passe-t-il vraiment ? L'iPad se croit souvent connecté là où rien ne passe : on juge sur les réponses reçues.
 * Évènement `change` : coupure confirmée (`up` devient faux), ou retour.
 */
export class Link extends Emitter {
  up = true;
  /** Début de la coupure en cours. */
  since = 0;
  #waiting = new Set();
  #turn = 0;
  /** Vérification en cours. */
  #trial = null;
  #timer = 0;

  /** `ask()` : toute petite demande à notre propre site. Elle n'échoue que s'il n'y a pas de réseau. */
  constructor(ask = () => fetch('manifest.webmanifest', { method: 'HEAD', cache: 'no-store' })) {
    super();
    this.ask = ask;
    for (const n of ['online', 'offline']) globalThis.addEventListener?.(n, () => this.#test());
  }

  /** Un serveur a répondu, même par une erreur : le réseau est là. */
  heard() {
    this.#turn++;
    if (!this.up) this.#set(true);
  }

  /** Une demande n'est pas passée : coupure, ou seulement ce serveur-là ? */
  missed() { if (this.up) this.#test(); }

  /** Rend la main dès que le réseau repasse. S'il est là, c'est un serveur qui fatigue : on lui laisse `pause` millisecondes. */
  async back(pause = 3000) {
    await this.#trial;
    await (this.up ? wait(pause) : new Promise((ok) => this.#waiting.add(ok)));
  }

  #test() {
    this.#trial ??= this.#check().finally(() => { this.#trial = null; });
  }

  async #check() {
    clearTimeout(this.#timer);
    const turn = this.#turn, ok = await new Promise((done) => {
      const late = setTimeout(() => done(false), 5000);
      late.unref?.();
      Promise.resolve().then(this.ask).then(() => done(true), () => done(false)).finally(() => clearTimeout(late));
    });
    // Une réponse est arrivée d'ailleurs pendant l'essai : elle a raison.
    if (turn === this.#turn && ok !== this.up) this.#set(ok);
    if (this.up) return;
    this.#timer = setTimeout(() => this.#test(), Date.now() - this.since < 120000 ? 3000 : 6000);
    this.#timer.unref?.();
  }

  #set(up) {
    this.up = up;
    if (!up) this.since = Date.now();
    this.emit('change', up);
    if (!up) return;
    for (const ok of [...this.#waiting]) ok();
    this.#waiting.clear();
  }
}

export const link = new Link();

/** Requête avec délai maximal. Rejette aussi les réponses en erreur. */
export async function request(url, { timeout = 12000, ...options } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    let r, text;
    try {
      r = await fetch(url, { ...options, signal: stop.signal });
      text = r.ok ? await r.text() : '';
    } catch (e) {
      link.missed();
      throw e;
    }
    link.heard();
    if (!r.ok) throw new HttpError(r.status, Number(r.headers.get('Retry-After')) || null);
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timer);
  }
}

export const query = (fields) => new URLSearchParams(fields).toString();

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Les serveurs publics gratuits demandent de ne pas dépasser une demande par seconde. */
export class Queue {
  #last = 0;
  #chain = Promise.resolve();

  constructor(gap) { this.gap = gap; }

  run(job) {
    const next = this.#chain.then(async () => {
      const pause = this.#last + this.gap - Date.now();
      if (pause > 0) await wait(pause);
      this.#last = Date.now();
      return job();
    });
    this.#chain = next.catch(() => {});
    return next;
  }
}

/** Distances que l'on dit à voix haute, en mètres : ce sont aussi celles des voix enregistrées. */
export const DISTANCES = [50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 15000, 20000, 25000, 30000, 40000, 50000, 75000, 100000, 150000, 200000];
export const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
export const roundDistance = (meters) => nearest(DISTANCES, meters);

const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
/** « 14:32 » */
export const clock = (time) => hour.format(time);

/** « 12,4 » */
export const decimal = (v, digits = v < 100 ? 1 : 0) => v.toFixed(digits).replace('.', ',');

/** « 1,619 € » */
export const price = (v) => v.toFixed(3).replace('.', ',') + ' €';

/** « 250 m », « 1,2 km », « 12 km » */
export function written(meters) {
  if (meters < 20) return 'Maintenant';
  if (meters < 1000) {
    const step = meters < 200 ? 10 : 50, value = Math.round(meters / step) * step;
    if (value < 1000) return value + ' m';
  }
  const km = meters / 1000;
  return km < 9.95 ? decimal(km, 1) + ' km' : Math.round(km) + ' km';
}

/** « Dans 300 mètres », « Dans 1 kilomètre et demi » : arrondi comme on le dit. */
export function spoken(meters) {
  const m = roundDistance(meters);
  if (m < 1000) return `Dans ${m} mètres`;
  const km = Math.floor(m / 1000);
  return `Dans ${km} kilomètre${km > 1 ? 's' : ''}${m % 1000 ? ' et demi' : ''}`;
}

/** « 23 min », « 1 h 05 » */
export function duration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
