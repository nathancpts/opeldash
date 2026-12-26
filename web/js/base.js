// Outils communs : évènements, mémoire de l'iPad, requêtes, écriture des nombres.

/** Petit émetteur d'évènements : `on(nom, fonction)` et `emit(nom, valeur)`. */
export class Emitter {
  #handlers = new Map();

  on(name, fn) {
    for (const n of name.split(' ')) {
      if (!this.#handlers.has(n)) this.#handlers.set(n, new Set());
      this.#handlers.get(n).add(fn);
    }
    return this;
  }

  emit(name, value) {
    for (const fn of this.#handlers.get(name) ?? []) fn(value);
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
};

export class HttpError extends Error {
  constructor(status, retryAfter = null) {
    super('HTTP ' + status);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** Requête avec délai maximal. Rejette aussi les réponses en erreur. */
export async function request(url, { timeout = 12000, ...options } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const r = await fetch(url, { ...options, signal: stop.signal });
    if (!r.ok) throw new HttpError(r.status, Number(r.headers.get('Retry-After')) || null);
    const text = await r.text();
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

/** « Dans 300 mètres », « Dans 1,2 kilomètre » */
export function spoken(meters) {
  if (meters >= 975) {
    const km = Math.round(meters / 100) / 10;
    return `Dans ${String(km).replace('.', ',')} kilomètre${km >= 2 ? 's' : ''}`;
  }
  const step = meters > 300 ? 100 : 50;
  return `Dans ${Math.max(step, Math.round(meters / step) * step)} mètres`;
}

/** « 23 min », « 1 h 05 » */
export function duration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
