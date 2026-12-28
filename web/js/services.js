// Données de la route, toutes gratuites et sans compte : limitations, météo, prix des carburants.
import { Emitter, Queue, query, request } from './base.js';
import { nameStations } from './brands.js';
import { delta, distance } from './geo.js';

/** Serveur public Valhalla de l'association FOSSGIS (données OpenStreetMap) : une demande par seconde au plus. */
export const valhalla = new Queue(1100);
const VALHALLA = 'https://valhalla1.openstreetmap.de/';

export const askValhalla = (action, body, timeout = 12000) =>
  valhalla.run(() => request(VALHALLA + action + '?' + query({ json: JSON.stringify(body) }), { timeout }));

// ---------------------------------------------------------------- Limitation de vitesse

/**
 * Route sous la voiture. Les voies de service passent après les vraies routes, la route déjà suivie est favorisée,
 * et une limite très inférieure à l'allure réelle est suspecte (tunnel ou contre-allée à côté d'une voie rapide).
 */
export function pickRoad(reply, { kmh = 0, road = null } = {}) {
  let best = null, score = Infinity;
  for (const e of reply?.[0]?.edges ?? []) {
    const info = e.edge_info ?? {}, kind = e.edge?.classification ?? {};
    const raw = info.speed_limit ?? e.edge?.speed_limit ?? 0;
    const name = info.names?.[0] ?? null;
    let s = e.distance ?? 999;
    if (!['road', 'ramp', 'turn_channel'].includes(kind.use)) s += kind.use ? 25 : 10;
    if (road && name === road) s -= 8;
    if (raw > 0 && kmh > raw * 1.6 + 5) s += 20;
    if (s >= score) continue;
    score = s;
    best = {
      limit: raw >= 5 && raw <= 130 ? raw : raw === 0 && kind.classification === 'motorway' && !kind.link ? 130 : null,
      name,
    };
  }
  return best;
}

/** Rien n'est affiché quand la limite n'est pas renseignée : mieux vaut rien qu'une valeur fausse. */
export class LimitService extends Emitter {
  limit = null;
  road = null;
  #busy = false;
  #asked = null;
  #found = 0;

  reset() {
    this.limit = this.road = this.#asked = null;
    this.emit('change');
  }

  /** Redemande sans attendre : le réseau vient de revenir. */
  again() { this.#asked = null; }

  async update(fix, moving) {
    if (this.#busy) return;
    const now = Date.now(), a = this.#asked;
    if (a) {
      const age = now - a.time;
      if (age < 4000) return;
      const moved = distance(a, fix) > Math.max(90, fix.speed * 8);
      const turned = a.course !== null && fix.course !== null && Math.abs(delta(a.course, fix.course)) > 45;
      if (!moved && !turned && age < (moving ? 20000 : 120000)) return;
    }
    this.#asked = { lat: fix.lat, lon: fix.lon, course: fix.course, time: now };
    this.#busy = true;
    let found = null;
    try {
      const at = { lat: +fix.lat.toFixed(6), lon: +fix.lon.toFixed(6), radius: 30 };
      if (moving && fix.course !== null) Object.assign(at, { heading: Math.round(fix.course), heading_tolerance: 50 });
      found = pickRoad(
        await askValhalla('locate', { locations: [at], costing: 'auto', verbose: true }, 8000),
        { kmh: fix.speed * 3.6, road: this.road },
      );
    } catch { /* tunnel ou réseau absent */ }
    this.#busy = false;
    if (found) {
      this.#found = Date.now();
      this.#set(found.limit, found.name);
    } else if (Date.now() - this.#found > 30000) {
      this.#set(null, null);
    }
  }

  #set(limit, road) {
    if (limit === this.limit && road === this.road) return;
    this.limit = limit;
    this.road = road;
    this.emit('change');
  }
}

// ---------------------------------------------------------------- Météo

export function readWeather(j) {
  const c = j?.current;
  if (!c || !Number.isFinite(c.temperature_2m)) return null;
  const q = j.minutely_15;
  return {
    temperature: Math.round(c.temperature_2m),
    // « Pluie » annoncée mais rien ne tombe dans le quart d'heure : quelques gouttes.
    code: [61, 80].includes(c.weather_code) && q?.precipitation?.length && !(q.precipitation[0] >= 0.1) ? 51 : c.weather_code ?? 0,
    gust: c.wind_gusts_10m ?? 0,
    day: c.is_day === 1,
    /** Risque de chaussée glissante, comme sur l'ordinateur de bord d'une voiture. */
    icy: c.temperature_2m <= 3,
    rain: q?.time?.length ? { start: q.time[0] * 1000, amounts: q.precipitation.map((v) => v ?? 0) } : null,
  };
}

export function skyIcon(code, day) {
  if (code === 0) return day ? 'sun' : 'moon';
  if (code <= 2) return day ? 'cloud-sun' : 'cloud-moon';
  if (code === 45 || code === 48) return 'cloud-fog';
  if (code >= 51 && code <= 57) return 'cloud-drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'cloud-rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'cloud-snow';
  if (code >= 95) return 'cloud-lightning';
  return 'cloud';
}

/** Météo du moment et pluie des trois prochaines heures (Open-Meteo). */
export class WeatherService extends Emitter {
  now = null;
  #last = null;
  #busy = false;
  #missed = false;

  /** Le réseau est revenu : la demande restée sans réponse repart. */
  again() { if (this.#missed) this.#last = null; }

  async update(c) {
    if (this.#busy) return;
    const t = Date.now(), l = this.#last;
    if (l) {
      const age = t - l.time;
      if (age < 900000 && !(age > 60000 && distance(l, c) > 8000) && !(age > 20000 && !this.now)) return;
    }
    this.#last = { lat: c.lat, lon: c.lon, time: t };
    this.#busy = true;
    try {
      const w = readWeather(await request('https://api.open-meteo.com/v1/forecast?' + query({
        latitude: c.lat.toFixed(3),
        longitude: c.lon.toFixed(3),
        current: 'temperature_2m,weather_code,is_day,wind_gusts_10m',
        minutely_15: 'precipitation',
        forecast_minutely_15: 12,
        timeformat: 'unixtime',
        timezone: 'auto',
      })));
      if (w) {
        this.now = w;
        this.emit('change');
      }
      this.#missed = false;
    } catch {
      this.#missed = true; // on garde la dernière météo
    }
    this.#busy = false;
  }
}

// ---------------------------------------------------------------- Carburants

export const FUELS = { e10: 'SP95-E10', sp98: 'SP98', gazole: 'Gazole', e85: 'E85', gplc: 'GPLc' };

/** Un prix vieux de plus de trois semaines n'est plus fiable : la station a fermé ou ne déclare plus. */
const STALE = 21 * 86400000;
const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'sur', 'sous', 'en', 'à', 'a', 'au', 'aux']);

/** « AVENUE DE LA REPUBLIQUE » devient « Avenue de la Republique ». */
export const tidy = (s) => (s ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-'’])\p{L}/gu, (m) => m.toUpperCase()))).join(' ');

export function readStations(j, kind, from, now = Date.now()) {
  const number = (v) => (typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(',', '.')));
  return (j?.results ?? []).flatMap((r) => {
    const lat = number(r.geom?.lat), lon = number(r.geom?.lon), cost = number(r[kind + '_prix']);
    if (!Number.isFinite(lat + lon) || !(cost > 0.2)) return [];
    const updated = r[kind + '_maj'] ? Date.parse(r[kind + '_maj']) : null;
    if (updated && now - updated > STALE) return [];
    return [{
      id: String(r.id ?? `${lat},${lon}`),
      address: tidy(r.adresse),
      city: tidy(r.ville),
      lat, lon, updated,
      // Horaires de la caisse, et automate ouvert jour et nuit : purse.js en déduit si l'on peut payer avec peu sur sa carte.
      hours: r.horaires_jour ?? '', robot: /^(oui|1|true)$/i.test(r.horaires_automate_24_24 ?? '') || /automate/i.test(r.horaires_jour ?? ''),
      price: cost,
      distance: distance(from, { lat, lon }),
    }];
  }).sort((a, b) => a.distance - b.distance);
}

export const byPrice = (a, b) => a.price - b.price || a.distance - b.distance;

const STATIONS = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?';
const around = (p) => `geom'POINT(${p.lon.toFixed(5)} ${p.lat.toFixed(5)})'`;

/** Stations autour d'un point, la plus proche d'abord ; ou le long d'une route quand il y en a plusieurs, la moins chère d'abord. */
export async function askStations(points, kind, km, from = points[0]) {
  const one = points.length === 1;
  const ask = (more) => request(STATIONS + query({
    select: `id,adresse,ville,geom,${kind}_prix,${kind}_maj${more}`,
    where: `(${points.map((p) => `within_distance(geom, ${around(p)}, ${km}km)`).join(' or ')}) and ${kind}_prix is not null`,
    order_by: one ? `distance(geom, ${around(from)})` : `${kind}_prix`,
    limit: one ? 20 : 100,
  }));
  // Un champ renommé par l'État ne doit pas faire perdre les prix.
  return readStations(await ask(',horaires_jour,horaires_automate_24_24').catch((e) => {
    if (e?.status !== 400) throw e;
    return ask('');
  }), kind, from);
}

/** Prix des carburants en direct : données officielles de l'État (data.economie.gouv.fr), autour de la voiture. */
export class FuelService extends Emitter {
  stations = [];
  loading = false;
  failed = false;
  #last = null;
  #turn = 0;

  get cheapest() { return [...this.stations].sort(byPrice)[0] ?? null; }

  /** Le réseau est revenu : la demande restée sans réponse repart. */
  again() { if (this.failed) this.#last = null; }

  /** Enseigne de chaque station, quand la liste est à l'écran. */
  async named() {
    const { stations } = this;
    if (stations.every((s) => s.brand !== undefined)) return;
    for (const s of stations) s.brand ??= null;
    if (await nameStations(stations).catch(() => false) && stations === this.stations) this.emit('change');
  }

  async update(c, kind) {
    const l = this.#last, t = Date.now();
    if (l && l.kind === kind) {
      const age = t - l.time;
      if (age < 30000 || !(distance(l, c) > 4000 || age > 1800000 || (this.failed && age > 60000))) return;
    } else {
      this.stations = []; // autre carburant : les prix affichés ne valent plus rien
    }
    const turn = ++this.#turn;
    this.#last = { lat: c.lat, lon: c.lon, kind, time: t };
    this.loading = true;
    this.emit('change');
    let found = null;
    try {
      // Rayon élargi à la campagne : 6 km, puis 20 km s'il y a peu de stations.
      found = await askStations([c], kind, 6);
      if (found.length < 4) found = await askStations([c], kind, 20);
    } catch { /* nouvel essai dans une minute */ }
    if (turn !== this.#turn) return;
    this.loading = false;
    this.failed = found === null;
    if (found) this.stations = found;
    this.emit('change');
  }
}
