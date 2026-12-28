// Calculs sur la carte : distances, caps, projection de la voiture sur un tracé.
// Un point est toujours { lat, lon } en degrés.

export const EARTH = 6371008.8;
const RAD = Math.PI / 180;

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Ressort amorti, qui rejoint sa cible sans à-coup ni rebond. `x` : écart à la cible, `v` : sa vitesse, `k` : raideur.
 * Rend [x, v] après `dt` secondes. La formule est exacte : elle reste juste quand des images manquent.
 */
export function settle(x, v, k, dt) {
  const c = v + k * x, e = Math.exp(-k * dt);
  return [(x + c * dt) * e, (v - k * c * dt) * e];
}

export function distance(a, b) {
  const la1 = a.lat * RAD, la2 = b.lat * RAD;
  const s1 = Math.sin((la2 - la1) / 2), s2 = Math.sin((b.lon - a.lon) * RAD / 2);
  const h = s1 * s1 + Math.cos(la1) * Math.cos(la2) * s2 * s2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const normalize = (d) => ((d % 360) + 360) % 360;

/** Écart signé de a vers b, entre -180 et 180 (positif = vers la droite). */
export function delta(a, b) {
  const d = normalize(b - a);
  return d > 180 ? d - 360 : d;
}

/** Cap de a vers b, en degrés (0 = nord, 90 = est). */
export function bearing(a, b) {
  const la1 = a.lat * RAD, la2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  return normalize(Math.atan2(
    Math.sin(dl) * Math.cos(la2),
    Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl),
  ) / RAD);
}

export function offset(c, meters, brg) {
  const b = brg * RAD;
  return {
    lat: c.lat + (meters * Math.cos(b)) / EARTH / RAD,
    lon: c.lon + (meters * Math.sin(b)) / (EARTH * Math.cos(c.lat * RAD)) / RAD,
  };
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
/** Lettres de la boussole en français. */
export const compass = (d) => POINTS[Math.round(normalize(d) / 45) % 8];

/** Tracé d'un itinéraire, avec la distance cumulée à chaque point. */
export class RouteLine {
  constructor(raw) {
    this.points = [];
    this.at = [];
    /** Indice de chaque point d'origine dans le tracé nettoyé. */
    this.index = [];
    for (const p of raw) {
      const last = this.points[this.points.length - 1];
      const d = last ? distance(last, p) : 0;
      if (!last || d >= 0.2) {
        this.at.push(last ? this.at[this.at.length - 1] + d : 0);
        this.points.push(p);
      }
      this.index.push(this.points.length - 1);
    }
  }

  get length() { return this.at[this.at.length - 1] ?? 0; }

  /** Ce qu'il reste du tracé à partir de `from` mètres. */
  rest(from) {
    const { lat, lon } = this.position(from);
    return [{ lat, lon }, ...this.points.filter((_, i) => this.at[i] > from + 1)];
  }

  /** Distance depuis le départ du n-ième point d'origine. */
  along(i) { return this.at[this.index[clamp(i, 0, this.index.length - 1)] ?? 0] ?? 0; }

  /**
   * Point du tracé le plus proche de la voiture. `near` limite la recherche autour de la dernière position connue ;
   * `course` évite d'accrocher la chaussée opposée ou une boucle parcourue dans l'autre sens.
   */
  match(p, { course = null, near = null } = {}) {
    if (this.points.length < 2) return null;
    if (near !== null) {
      const local = this.#best(p, course, near - 80, near + 600);
      if (local && local.offset < 45) return local;
    }
    return this.#best(p, course, 0, Math.max(1, this.length));
  }

  #best(p, course, from, to) {
    const k = Math.cos(p.lat * RAD) * EARTH * RAD, m = EARTH * RAD;
    let found = null, score = Infinity;
    for (let i = 0; i < this.points.length - 1; i++) {
      if (this.at[i + 1] < from) continue;
      if (this.at[i] > to) break;
      const a = this.points[i], b = this.points[i + 1];
      const ax = (a.lon - p.lon) * k, ay = (a.lat - p.lat) * m;
      const dx = (b.lon - a.lon) * k, dy = (b.lat - a.lat) * m;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? clamp(-(ax * dx + ay * dy) / len2, 0, 1) : 0;
      const off = Math.hypot(ax + t * dx, ay + t * dy);
      const brg = normalize(Math.atan2(dx, dy) / RAD);
      const s = off + (course !== null && Math.abs(delta(course, brg)) > 100 ? 35 : 0);
      if (s < score) {
        score = s;
        found = {
          along: this.at[i] + t * (this.at[i + 1] - this.at[i]),
          offset: off,
          lat: a.lat + t * (b.lat - a.lat),
          lon: a.lon + t * (b.lon - a.lon),
          bearing: brg,
        };
      }
    }
    return found;
  }

  #segment(along) {
    const d = clamp(along, 0, this.length);
    let lo = 0, hi = this.at.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.at[mid] <= d) lo = mid; else hi = mid;
    }
    return [lo, hi, d];
  }

  /** Position et direction de la route à une distance donnée du départ. */
  position(along) {
    if (this.points.length < 2) return { ...(this.points[0] ?? { lat: 0, lon: 0 }), bearing: 0 };
    const [lo, hi, d] = this.#segment(along);
    const a = this.points[lo], b = this.points[hi], seg = this.at[hi] - this.at[lo];
    const t = seg > 0 ? (d - this.at[lo]) / seg : 0;
    return { lat: lerp(a.lat, b.lat, t), lon: lerp(a.lon, b.lon, t), bearing: bearing(a, b) };
  }

  /** Portion du tracé entre deux distances, prête pour la carte ([lon, lat]). */
  slice(from, to) {
    if (this.points.length < 2 || to <= from) return [];
    const a = this.position(from), b = this.position(to);
    const out = [[a.lon, a.lat]];
    for (let i = this.#segment(from)[1]; i < this.points.length && this.at[i] < to; i++) {
      if (this.at[i] > from) out.push([this.points[i].lon, this.points[i].lat]);
    }
    out.push([b.lon, b.lat]);
    return out;
  }
}

/** Décode un tracé Valhalla (polyline à 6 décimales). */
export function decodePolyline6(text, unit = 1e6) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let r = 0, shift = 0, b;
    do {
      b = text.charCodeAt(i++) - 63;
      r += (b & 31) * 2 ** shift;
      shift += 5;
    } while (b >= 32 && i < text.length);
    return r % 2 ? -(r + 1) / 2 : r / 2;
  };
  while (i < text.length) {
    lat += next();
    lon += next();
    out.push({ lat: lat / unit, lon: lon / unit });
  }
  return out;
}

/** Le même tracé avec moins de points : jamais à plus de quelques mètres du vrai, ni plus de `gap` mètres entre deux points. */
export function slim(points, { most = 2400, gap = 400 } = {}) {
  const at = [0], k = Math.cos((points[0]?.lat ?? 0) * RAD);
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + distance(points[i - 1], points[i]));
  const m = EARTH * RAD;
  for (let near = 4, wide = gap; ; near *= 2, wide *= 2) {
    const keep = new Uint8Array(points.length), todo = [[0, points.length - 1]];
    keep[0] = keep[points.length - 1] = 1;
    while (todo.length) {
      const [a, b] = todo.pop();
      if (b - a < 2) continue;
      const p = points[a], q = points[b], dx = (q.lon - p.lon) * k * m, dy = (q.lat - p.lat) * m, len2 = dx * dx + dy * dy;
      let far = 0, cut = (a + b) >> 1;
      for (let i = a + 1; i < b; i++) {
        const x = (points[i].lon - p.lon) * k * m, y = (points[i].lat - p.lat) * m, t = len2 > 0 ? clamp((x * dx + y * dy) / len2, 0, 1) : 0, d = Math.hypot(x - t * dx, y - t * dy);
        if (d > far) {
          far = d;
          if (d > near) cut = i;
        }
      }
      if (far <= near && at[b] - at[a] <= wide) continue;
      keep[cut] = 1;
      todo.push([a, cut], [cut, b]);
    }
    const out = points.filter((_, i) => keep[i]);
    if (out.length <= most || near > 200) return out;
  }
}
