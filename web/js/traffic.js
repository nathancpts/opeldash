// Info trafic en direct : accidents, incendies, routes barrées, travaux, bouchons. Source : TomTom, avec une clé gratuite
// que chaque conducteur colle dans les réglages. Elle reste sur l'iPad et n'est envoyée qu'à TomTom.
import { Emitter, HttpError, query, request, store } from './base.js';
import { EARTH, clamp, decodePolyline6, delta, distance, normalize, slim } from './geo.js';

const HOST = 'https://api.tomtom.com/maps/orbis/traffic/', ROUTING = 'https://api.tomtom.com/routing/1/calculateRoute/';
const ATTRIBUTES = 'incidents(type,geometry(type,coordinates),properties(id,iconCategory,magnitudeOfDelay,events(description,code,iconCategory),from,to,lengthInMeters,delayInSeconds,roadNumbers))';
/** Offre gratuite, par mois : 2 500 demandes d'incidents et 20 000 calculs d'itinéraire. On garde une marge. */
const MONTHLY = 2400, ROUTES = 18000;
/** Au-delà, la préparation des voyages laisse le reste du mois aux alertes en direct. */
const SPARE = 1600;

const CATEGORY = {
  accident: 'accident', jam: 'jam', roadClosed: 'closed', laneClosed: 'lane', roadWorks: 'works', brokenDownVehicle: 'broken',
  dangerousConditions: 'danger', fog: 'fog', rain: 'rain', ice: 'ice', wind: 'wind', flooding: 'flood', unknown: 'danger',
};
const LEVEL = { minor: 1, moderate: 2, major: 3 };
// « Feux de signalisation en panne » n'est pas un incendie : on ne cherche pas le mot « feu » tout seul.
const FIRE = /incendie|en feu\b|feux? de (forêt|broussailles|végétation|véhicule|poids lourd)|fumée|\bfire|smoke/i;

/** « Restrictions de circulation » : zones à accès réglementé, rues réservées. Il y en a des centaines, et ce ne sont pas des dangers. */
const IDLE = /restriction/i;

/** Numéro de route tel qu'on le connaît en France : « A13 » plutôt que « E5 », même quand il n'est écrit qu'entre parenthèses. */
export function roadRef(numbers, text = '') {
  const all = [...(numbers ?? []), ...(text.match(/\(([^)]*)\)/)?.[1].split('/') ?? [])].map((n) => n.replace(/\s+/g, '')).filter((n) => /^[A-Z]{1,2}\d/.test(n));
  return all.find((n) => /^A\d/.test(n)) ?? all.find((n) => /^N\d/.test(n)) ?? all.find((n) => !/^E\d/.test(n)) ?? all[0] ?? null;
}

/** « Route de Croissy (D121) » devient « Route de Croissy ». */
const placeName = (text) => (text ?? '').replace(/\s*\([^)]*\)/g, '').split(' / ')[0].trim();

/** Réponse de TomTom, mise au propre. Un point est toujours { lat, lon }. */
export function readIncidents(json) {
  const out = [];
  for (const i of json?.incidents ?? []) {
    const p = i?.properties, g = i?.geometry;
    if (!p || !g) continue;
    const raw = g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : [];
    const points = (raw ?? []).filter((c) => Number.isFinite(c?.[0]) && Number.isFinite(c?.[1])).map(([lon, lat]) => ({ lat, lon }));
    if (!points.length) continue;
    const words = (p.events ?? []).map((e) => e?.description).filter(Boolean);
    if (['unknown', 'dangerousConditions'].includes(p.iconCategory) && (!words.length || words.every((w) => IDLE.test(w)))) continue;
    out.push({
      id: p.id ?? `${p.iconCategory}${points[0].lat},${points[0].lon}`,
      kind: FIRE.test(words.join(' ')) ? 'fire' : CATEGORY[p.iconCategory] ?? 'danger',
      level: LEVEL[p.magnitudeOfDelay] ?? 0,
      words,
      road: roadRef(p.roadNumbers, p.from),
      from: placeName(p.from),
      to: placeName(p.to),
      length: p.lengthInMeters ?? 0,
      starts: Date.parse(p.startTime) || null,
      ends: Date.parse(p.endTime) || null,
      delay: Math.max(0, p.delayInSeconds ?? 0),
      points,
    });
  }
  return out;
}

/** Quadrillage du tracé : retrouver le morceau de route le plus proche sans tout parcourir. */
export class RouteGrid {
  #cells = new Map();
  #size = 0.004;

  constructor(line) {
    this.line = line;
    const { points } = line;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(b.lat - a.lat), Math.abs(b.lon - a.lon)) / (this.#size * 0.8)));
      for (let k = 0; k <= n; k++) {
        const key = this.#key(a.lat + ((b.lat - a.lat) * k) / n, a.lon + ((b.lon - a.lon) * k) / n);
        const cell = this.#cells.get(key) ?? this.#cells.set(key, []).get(key);
        if (cell[cell.length - 1] !== i) cell.push(i);
      }
    }
  }

  #key(lat, lon) { return `${Math.floor(lat / this.#size)}:${Math.floor(lon / this.#size)}`; }

  /** Point du tracé le plus proche : { along, offset, bearing }, ou null au-delà de `reach` mètres. */
  near(p, reach = 28) {
    const { points, at } = this.line, rad = Math.PI / 180, ky = EARTH * rad, kx = ky * Math.cos(p.lat * rad);
    let best = null;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        for (const i of this.#cells.get(this.#key(p.lat + y * this.#size, p.lon + x * this.#size)) ?? []) {
          const a = points[i], b = points[i + 1];
          const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky, dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky;
          const len2 = dx * dx + dy * dy, t = len2 > 0 ? clamp(-(ax * dx + ay * dy) / len2, 0, 1) : 0;
          const off = Math.hypot(ax + t * dx, ay + t * dy);
          if (off <= reach && (!best || off < best.offset)) best = { along: at[i] + t * (at[i + 1] - at[i]), offset: off, bearing: normalize(Math.atan2(dx, dy) / rad) };
        }
      }
    }
    return best;
  }
}

/** Points régulièrement espacés le long d'une perturbation, avec la distance depuis son début. */
function samples(points, count = 90) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + distance(points[i - 1], points[i]));
  const total = at[at.length - 1];
  if (total < 1) return [{ ...points[0], at: 0 }];
  const n = clamp(Math.ceil(total / 45) + 1, 2, count), out = [];
  for (let k = 0, i = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (i < points.length - 2 && at[i + 1] < d) i++;
    const a = points[i], b = points[i + 1], t = clamp((d - at[i]) / Math.max(0.01, at[i + 1] - at[i]), 0, 1);
    out.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, at: d });
  }
  return out;
}

/**
 * Perturbations qui touchent vraiment le trajet : même route et même sens. Chacune reçoit `start` et `end`, en mètres depuis le départ.
 * Une rue qui croise le trajet, ou la chaussée d'en face, ne compte pas.
 */
export function placeOnRoute(incidents, line, grid = new RouteGrid(line)) {
  const out = [];
  for (const i of incidents) {
    const s = samples(i.points);
    if (s.length === 1) {
      const m = grid.near(s[0], 22);
      if (m) out.push({ ...i, start: m.along, end: m.along });
      continue;
    }
    // Plus longue suite de points posés sur le tracé, dans le sens de la marche.
    let best = null, run = null;
    for (const p of s) {
      const m = grid.near(p);
      if (m && run && m.along >= run.end - 12 && m.along - run.end < 900) {
        run.end = Math.max(run.end, m.along);
        run.to = p.at;
      } else {
        run = m ? { start: m.along, end: m.along, from: p.at, to: p.at } : null;
      }
      if (run && (!best || run.end - run.start > best.end - best.start)) best = { ...run };
    }
    if (!best) continue;
    const covered = best.end - best.start, own = best.to - best.from, total = s[s.length - 1].at;
    if (covered < Math.min(110, total * 0.55) || covered < own * 0.6) continue;
    out.push({ ...i, start: best.start, end: best.end });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Retard total devant la voiture. Deux perturbations au même endroit ne comptent qu'une fois. */
export function delayAhead(hazards, along) {
  let sum = 0, until = -1, held = 0;
  for (const h of hazards) {
    if (h.end <= along || !h.delay) continue;
    // Bouchon déjà en partie traversé : il ne reste qu'une part du retard.
    const left = h.end > h.start ? clamp((h.end - along) / (h.end - h.start), 0, 1) : 1, d = h.delay * left;
    if (h.start < until) {
      if (d > held) {
        sum += d - held;
        held = d;
      }
    } else {
      sum += d;
      held = d;
    }
    until = Math.max(until, h.end);
  }
  return sum;
}

/** Cadre à demander : la route devant la voiture (90 km au plus), et toujours les environs. 10 000 km² est le maximum de TomTom. */
export function areaFor(here, line = null, along = 0) {
  const box = { s: here.lat - 0.07, n: here.lat + 0.07, w: here.lon - 0.11, e: here.lon + 0.11 };
  const size = (b) => (b.n - b.s) * 111 * (b.e - b.w) * 111 * Math.cos((here.lat * Math.PI) / 180);
  if (line) {
    for (let d = 0; d <= 90000 && along + d <= line.length; d += 500) {
      const p = line.position(along + d);
      const b = { s: Math.min(box.s, p.lat - 0.01), n: Math.max(box.n, p.lat + 0.01), w: Math.min(box.w, p.lon - 0.015), e: Math.max(box.e, p.lon + 0.015) };
      if (size(b) > 9000) break;
      Object.assign(box, b);
    }
  }
  return [box.w, box.s, box.e, box.n].map((v) => v.toFixed(5)).join(',');
}

/** Cadres qui couvrent tout un tracé, `most` au plus. */
export function areasAlong(line, most = 8) {
  const out = [], size = (b) => (b.n - b.s) * 111 * (b.e - b.w) * 111 * Math.cos((((b.n + b.s) / 2) * Math.PI) / 180);
  let box = null;
  for (let d = 0; d < line.length + 1000; d += 1000) {
    const p = line.position(Math.min(d, line.length)), b = { s: p.lat - 0.01, n: p.lat + 0.01, w: p.lon - 0.015, e: p.lon + 0.015 };
    const wide = box && { s: Math.min(box.s, b.s), n: Math.max(box.n, b.n), w: Math.min(box.w, b.w), e: Math.max(box.e, b.e) };
    if (wide && size(wide) > 9000) {
      out.push(box);
      box = b;
    } else box = wide ?? b;
  }
  out.push(box);
  return out.slice(0, most).map((b) => [b.w, b.s, b.e, b.n].map((v) => v.toFixed(5)).join(','));
}

/** Parmi les perturbations du tracé, celles qui seront encore là, ou déjà là, quand on y passera. Un bouchon de maintenant ne dit rien de demain. */
export function dueAt(hazards, timeAt, now = Date.now()) {
  const out = [];
  for (const h of hazards) {
    const time = timeAt(h.start), lasting = ['closed', 'lane', 'works', 'flood'].includes(h.kind);
    if (!lasting && time - now > 5400000) continue;
    if ((h.starts && h.starts > time + 900000) || (h.ends && h.ends < time - 300000)) continue;
    if (h.kind === 'works' && h.delay < 60 && h.length < 800) continue;
    if (h.kind === 'jam' && h.level < 2) continue;
    if (out.some((o) => o.kind === h.kind && o.road === h.road && Math.abs(o.start - h.start) < 4000)) continue;
    out.push({ ...h, time });
  }
  const weight = { closed: 0, flood: 1, fire: 1, accident: 2, lane: 3, jam: 4, works: 5 };
  return out.sort((a, b) => (weight[a.kind] ?? 3) - (weight[b.kind] ?? 3) || a.start - b.start).slice(0, 5).sort((a, b) => a.start - b.start);
}

const without = (avoid) => Object.entries({ tolls: 'tollRoads', highways: 'motorways', ferries: 'ferries' }).filter(([k]) => avoid[k]).map(([, v]) => '&avoid=' + v).join('');

/** Réponse de TomTom à une comparaison : ta route d'abord, puis celles qui font mieux. */
export function readComparison(json) {
  const points = (route) => (route.legs ?? []).flatMap((l) => l.points?.map((p) => ({ lat: p.latitude, lon: p.longitude })) ?? decodePolyline6(l.encodedPolyline ?? '', 10 ** (l.encodedPolylinePrecision ?? 5)));
  const [mine, ...rest] = (json?.routes ?? []).map((r) => ({ seconds: r.summary?.travelTimeInSeconds, delay: r.summary?.trafficDelayInSeconds ?? 0, points: points(r) }));
  return mine?.seconds > 0 ? { mine, better: rest.filter((b) => b.seconds > 0 && b.points.length > 1).sort((a, b) => a.seconds - b.seconds) } : null;
}

export class TrafficService extends Emitter {
  /** off (pas de clé), waiting, ready, refused, quota, offline. */
  state = 'off';
  incidents = [];
  updated = 0;
  /** Change à chaque nouvelle série de lignes rouges, pour que la carte les redemande. */
  turn = 0;
  #key = store.get('tomtom', '');
  #next = 0;
  #busy = false;
  /** Un nouveau trajet est arrivé pendant une demande : on redemande juste après. */
  #more = false;

  constructor() {
    super();
    if (this.#key) this.state = 'waiting';
  }

  get live() { return !!this.#key && this.state !== 'refused'; }
  get hasKey() { return !!this.#key; }

  /** Adresse des lignes de circulation pour la carte. */
  get tiles() {
    if (!this.live) return null;
    return `${HOST}flow/vector/tile/{z}/{x}/{y}?${query({ apiVersion: 2, key: this.#key, attributes: 'tags(relative_speed,road_closure,road_category,part_of_two_way_road)' })}&t=${this.turn}`;
  }

  /** Nettoie ce qui est collé : espaces, guillemets, « key=… », ou toute une adresse. */
  static clean(text) {
    const t = String(text ?? '').trim();
    return (t.match(/[?&]key=([^&\s"']+)/)?.[1] ?? t.replace(/^key\s*[=:]\s*/i, '')).replace(/[\s"'`]/g, '');
  }

  /** Essaie la clé pour de vrai avant de l'enregistrer. Rend 'ok', 'refused' ou 'offline'. */
  async connect(text, here) {
    const key = TrafficService.clean(text);
    if (key.length < 20) return 'refused';
    try {
      const found = await this.#ask(key, areaFor(here));
      this.#key = key;
      store.set('tomtom', key);
      this.#take(found);
      return 'ok';
    } catch (e) {
      return e instanceof HttpError && [400, 401, 403].includes(e.status) ? 'refused' : 'offline';
    }
  }

  forget() {
    this.#key = '';
    store.remove('tomtom');
    this.incidents = [];
    this.#set('off');
  }

  /** Le réseau est revenu : on redemande sans attendre, si la dernière réponse date. */
  again() { if (Date.now() - this.updated > 60000) this.#next = 0; }

  /** Appelé chaque seconde. `rush` : nouveau trajet, on veut savoir tout de suite. */
  async update(here, { line = null, along = 0, moving = false, rush = false } = {}) {
    const now = Date.now();
    if (this.#busy && rush) this.#more = true;
    if (!this.live || this.#busy || (now < this.#next && !rush)) return;
    this.#busy = true;
    // Toutes les 2 minutes en route, toutes les 10 à l'arrêt : l'offre gratuite suffit largement pour un conducteur.
    this.#next = now + (moving || line ? 120000 : 600000);
    try {
      this.#take(await this.#ask(this.#key, areaFor(here, line, along)));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0;
      if (status === 401 || status === 403) this.#set('refused');
      else if (status === 429 || e.message === 'quota') {
        this.#next = now + 1800000;
        this.#set('quota');
      } else {
        this.#next = now + 30000;
        if (now - this.updated > 600000) {
          this.incidents = [];
          this.#set('offline');
        }
      }
    }
    this.#busy = false;
    if (this.#more && this.state === 'ready') this.#next = 0;
    this.#more = false;
  }

  /** Demandes déjà faites ce mois-ci, pour un compteur donné. `add` : une de plus. */
  #used(name, add = false) {
    const month = new Date().toISOString().slice(0, 7), use = store.get(name, {}), count = use.month === month ? use.count : 0;
    if (add) store.set(name, { month, count: count + 1 });
    return count;
  }

  /**
   * Durée d'un trajet à une heure donnée, avec les bouchons habituels de cette heure et ceux du moment : { seconds, free, meters }.
   * null sans clé. `points` : départ, étapes, arrivée.
   */
  async travel(points, { depart = null, avoid = {} } = {}) {
    if (!this.live || this.#used('tomtom.routes') >= ROUTES) return null;
    this.#used('tomtom.routes', true);
    const r = await request(`${ROUTING}${points.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(':')}/json?${query({
      key: this.#key, traffic: true, departAt: depart && depart > Date.now() + 60000 ? new Date(depart).toISOString().slice(0, 19) + 'Z' : 'now',
      computeTravelTimeFor: 'all', routeType: 'fastest', travelMode: 'car', routeRepresentation: 'summaryOnly',
    })}${without(avoid)}`, { timeout: 12000 });
    const s = r?.routes?.[0]?.summary;
    return s?.travelTimeInSeconds > 0 ? { seconds: s.travelTimeInSeconds, free: s.noTrafficTravelTimeInSeconds ?? s.travelTimeInSeconds, meters: s.lengthInMeters } : null;
  }

  /**
   * Une route telle qu'elle roule en ce moment : { mine: { seconds, delay }, better: [{ seconds, delay, points }] }. `better` : demande aussi les routes
   * plus rapides, s'il y en a. `points` : ce qu'il reste de la route. null sans clé, ou quand le compte du mois est atteint. Rejette sans réponse.
   */
  async compare(points, { avoid = {}, better = false, lead = 30 } = {}) {
    if (!this.live || points.length < 2) return null;
    const list = slim(points), ends = [list[0], list[list.length - 1]].map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(':');
    const body = JSON.stringify({ supportingPoints: list.map(({ lat, lon }) => ({ latitude: +lat.toFixed(6), longitude: +lon.toFixed(6) })) });
    const ask = async (shape) => {
      if (this.#used('tomtom.routes') >= ROUTES) return null;
      this.#used('tomtom.routes', true);
      return request(`${ROUTING}${ends}/json?${query({
        key: this.#key, traffic: true, routeType: 'fastest', travelMode: 'car', routeRepresentation: shape,
        ...(better ? { maxAlternatives: 2, alternativeType: 'betterRoute', minDeviationTime: lead } : {}),
      })}${without(avoid)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, timeout: 16000 });
    };
    try {
      return readComparison(await ask(better ? 'encodedPolyline' : 'summaryOnly'));
    } catch (e) {
      // Une écriture du tracé que TomTom ne connaîtrait plus : on redemande la plus ancienne.
      if (e?.status !== 400 || !better) throw e;
      return readComparison(await ask('polyline'));
    }
  }

  /** Fermetures et chantiers le long d'un tracé, à l'heure où l'on y passera. `timeAt(mètres)` : heure de passage. null sans clé. */
  async planned(line, timeAt) {
    if (!this.live || this.#used('tomtom.use') > SPARE) return null;
    const found = new Map(), wide = ATTRIBUTES.replace('roadNumbers', 'roadNumbers,startTime,endTime');
    let answered = false;
    for (const box of areasAlong(line)) {
      const json = await this.#ask(this.#key, box, wide, 'present,future').catch(() => this.#ask(this.#key, box)).catch(() => null);
      answered ||= !!json;
      for (const i of readIncidents(json)) found.set(i.id, i);
    }
    return answered ? dueAt(placeOnRoute([...found.values()], line), timeAt) : null;
  }

  async #ask(key, bbox, attributes = ATTRIBUTES, timeValidity = 'present') {
    if (this.#used('tomtom.use') >= MONTHLY) throw new Error('quota');
    this.#used('tomtom.use', true);
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    try {
      const r = await fetch(`${HOST}incidents/details?${query({ apiVersion: 2, bbox, timeValidity })}`, {
        signal: stop.signal,
        headers: { 'TomTom-Api-Key': key, Attributes: attributes, 'Accept-Language': 'fr-FR' },
      });
      // Un champ renommé chez TomTom ne doit pas tout couper : on redemande alors la réponse entière.
      if (r.status === 400 && attributes !== 'incidents') return await this.#ask(key, bbox, 'incidents', timeValidity);
      if (!r.ok) throw new HttpError(r.status);
      return r.status === 204 ? { incidents: [] } : await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  #take(json) {
    this.incidents = readIncidents(json);
    this.updated = Date.now();
    this.turn++;
    this.state = 'ready';
    this.emit('change');
  }

  #set(state) {
    this.state = state;
    this.emit('change');
  }
}

/** Sans trajet : ce qui se trouve droit devant, sur la route où l'on roule. */
export function aheadOnRoad(incidents, here, course, road) {
  if (course === null) return [];
  const name = road?.replace(/\s+/g, '') ?? null, out = [];
  for (const i of incidents) {
    const p = i.points[0], d = distance(here, p);
    if (d > 3000) continue;
    const to = normalize((Math.atan2((p.lon - here.lon) * Math.cos((here.lat * Math.PI) / 180), p.lat - here.lat) * 180) / Math.PI);
    const same = !!name && i.road === name;
    if (Math.abs(delta(course, to)) > (same ? 40 : 16) || (!same && d > 500)) continue;
    // Le sens de la perturbation doit être le nôtre.
    const q = i.points[Math.min(i.points.length - 1, 4)];
    if (q !== p) {
      const way = normalize((Math.atan2((q.lon - p.lon) * Math.cos((p.lat * Math.PI) / 180), q.lat - p.lat) * 180) / Math.PI);
      if (Math.abs(delta(course, way)) > 60) continue;
    }
    out.push({ ...i, start: d, end: d + i.length });
  }
  return out.sort((a, b) => a.start - b.start);
}
