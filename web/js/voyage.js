// Préparer un voyage : étapes et rendez-vous, heure de départ, durée avec les bouchons, pleins ou recharges, temps qu'il fera
// sur la route, et ce qu'il faut savoir ce jour-là. Tout est calculé depuis l'iPad, avec les mêmes services gratuits que le guidage.
import { Emitter, link, query, request, store } from './base.js';
import { distance } from './geo.js';
import { findRoute, noWay, secondsAt } from './route.js';
import { findStops, planStops, stopPlace } from './stops.js';
import { nameStations } from './brands.js';

const MINUTE = 60000, HOUR = 3600000, DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');

/** « 2026-12-27 », dans l'heure du pays. */
export const dayKey = (time) => { const d = new Date(time); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Heure exacte d'un jour, en minutes depuis minuit. Le changement d'heure est pris en compte. */
export const atTime = (day, minutes) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60).getTime(); };
/** Minutes depuis minuit. */
export const minuteOf = (time) => { const d = new Date(time); return d.getHours() * 60 + d.getMinutes(); };
/** Prochain quart d'heure. */
export const quarter = (time) => Math.ceil(time / (15 * MINUTE)) * 15 * MINUTE;

// ---------------------------------------------------------------- Le jour du voyage

/** Dimanche de Pâques (algorithme de Meeus). */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1).getTime();
}

/** Jour férié en France, ou null. */
export function holiday(day) {
  const y = +day.slice(0, 4), md = day.slice(5), fixed = { '01-01': 'Jour de l’An', '05-01': 'Fête du Travail', '05-08': 'Victoire 1945', '07-14': 'Fête nationale', '08-15': 'Assomption', '11-01': 'Toussaint', '11-11': 'Armistice', '12-25': 'Noël' }[md];
  if (fixed) return fixed;
  const e = easter(y), after = (n) => dayKey(e + n * DAY + 12 * HOUR);
  return { [after(1)]: 'Lundi de Pâques', [after(39)]: 'Ascension', [after(50)]: 'Lundi de Pentecôte' }[day] ?? null;
}

/** Vacances scolaires de métropole : [nom, zones, premier jour, jour de la rentrée]. Calendriers officiels 2026-2027 et 2027-2028. */
const SCHOOL = [
  ['Toussaint', 'ABC', '2026-10-17', '2026-11-02'], ['Noël', 'ABC', '2026-12-19', '2027-01-04'],
  ['d’hiver', 'C', '2027-02-06', '2027-02-22'], ['d’hiver', 'A', '2027-02-13', '2027-03-01'], ['d’hiver', 'B', '2027-02-20', '2027-03-08'],
  ['de printemps', 'C', '2027-04-03', '2027-04-19'], ['de printemps', 'A', '2027-04-10', '2027-04-26'], ['de printemps', 'B', '2027-04-17', '2027-05-03'],
  ['d’été', 'ABC', '2027-07-03', '2027-09-02'],
  ['Toussaint', 'ABC', '2027-10-23', '2027-11-08'], ['Noël', 'ABC', '2027-12-18', '2028-01-03'],
  ['d’hiver', 'B', '2028-02-05', '2028-02-21'], ['d’hiver', 'C', '2028-02-12', '2028-02-28'], ['d’hiver', 'A', '2028-02-19', '2028-03-06'],
  ['de printemps', 'B', '2028-04-08', '2028-04-24'], ['de printemps', 'C', '2028-04-15', '2028-05-02'], ['de printemps', 'A', '2028-04-22', '2028-05-09'],
  ['d’été', 'ABC', '2028-07-04', '2028-09-01'],
].map(([name, zones, from, back]) => ({ name: /^d/.test(name) ? name : 'de ' + (name === 'Toussaint' ? 'la Toussaint' : name), zones, from, back }));

const zonesOf = (z) => (z.length === 3 ? '' : z.length === 1 ? `, zone ${z}` : `, zones ${[...z].join(' et ')}`);
const span = (a, b) => Math.round((atTime(a, 720) - atTime(b, 720)) / DAY);

/** Ce que le calendrier dit de la circulation ce jour-là : { title, detail, busy }. Des habitudes, pas une prévision officielle. */
export function dayNews(day) {
  const out = [], week = new Date(atTime(day, 720)).getDay(), named = holiday(day), next = holiday(dayKey(atTime(day, 720) + DAY)), before = holiday(dayKey(atTime(day, 720) - DAY));
  if (named) out.push({ title: `Jour férié : ${named}`, detail: 'Moins de camions, magasins souvent fermés', busy: false });
  const group = (test) => { const l = SCHOOL.filter(test); return l.length ? { name: l[0].name, zones: [...new Set(l.map((s) => s.zones).join(''))].sort().join('') } : null; };
  // Départs : du vendredi au dimanche autour du premier jour. Retours : le week-end d'avant la rentrée.
  const away = group((s) => { const d = span(day, s.from); return d >= -1 && d <= 1; }), back = group((s) => { const d = span(s.back, day); return d >= 1 && d <= 2 && [0, 6].includes(week); });
  const now = group((s) => day >= s.from && day < s.back);
  if (away) out.push({ title: `Départs en vacances ${away.name}${zonesOf(away.zones)}`, detail: 'Beaucoup de monde sur les routes, surtout le vendredi soir et le samedi matin', busy: true });
  if (back) out.push({ title: `Retours de vacances ${back.name}${zonesOf(back.zones)}`, detail: 'Beaucoup de monde dans le sens des retours, surtout l’après-midi', busy: true });
  if (!away && !back && now && week === 6) out.push({ title: `Samedi de vacances ${now.name}${zonesOf(now.zones)}`, detail: 'Pars tôt : c’est le jour des arrivées et des départs', busy: true });
  if (!away && !back && ((next && [4, 5].includes(week)) || (named && [1, 5].includes(week)) || (before && week === 0))) out.push({ title: 'Week-end prolongé', detail: 'Plus de circulation que d’habitude en fin de journée', busy: true });
  return out;
}

// ---------------------------------------------------------------- Le temps qu'il fera

/** Prévision à l'heure où l'on passera à chaque endroit. `spots` : [{ lat, lon, time }]. */
export function readSky(j, spots) {
  const all = Array.isArray(j) ? j : [j];
  return spots.map((s, i) => {
    const h = all[i]?.hourly, k = h?.time?.findIndex((t) => Math.abs(t * 1000 - s.time) <= HOUR / 2) ?? -1;
    if (k < 0 || !Number.isFinite(h.temperature_2m?.[k])) return { ...s, sky: null };
    const rain = h.precipitation?.[k] ?? 0, chance = h.precipitation_probability?.[k] ?? 0;
    return { ...s, sky: { temperature: Math.round(h.temperature_2m[k]), code: h.weather_code?.[k] ?? 0, day: h.is_day?.[k] !== 0, gust: h.wind_gusts_10m?.[k] ?? 0, rain, chance } };
  });
}
export async function askSky(spots) {
  const days = Math.min(16, Math.max(1, Math.ceil((spots.at(-1).time - Date.now()) / DAY) + 1));
  return readSky(await request('https://api.open-meteo.com/v1/forecast?' + query({
    latitude: spots.map((s) => s.lat.toFixed(3)).join(','), longitude: spots.map((s) => s.lon.toFixed(3)).join(','),
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,wind_gusts_10m,is_day', forecast_days: days, timeformat: 'unixtime', timezone: 'GMT',
  })), spots);
}

/** Ce qui change la conduite dans la météo d'un endroit : { kind, title }, ou null. */
export function skyRisk({ temperature: t, code, gust, rain }) {
  if (code >= 95) return { kind: 'storm', title: 'Orage' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', title: 'Neige' };
  if ([56, 57, 66, 67].includes(code) || (t <= 1 && rain > 0)) return { kind: 'ice', title: 'Pluie verglaçante' };
  if (code === 45 || code === 48) return { kind: 'fog', title: 'Brouillard' };
  if (gust >= 75) return { kind: 'wind', title: `Rafales à ${Math.round(gust / 5) * 5} km/h` };
  if (t <= 0) return { kind: 'ice', title: 'Verglas possible' };
  if (rain >= 2.5) return { kind: 'rain', title: 'Forte pluie' };
  return null;
}

// ---------------------------------------------------------------- Le voyage

const EMPTY = { from: null, to: null, steps: [], when: 'now', day: '', time: 480, level: null, chosen: {} };
const spotOf = (p) => ({ name: p.name, detail: p.detail ?? '', lat: p.lat, lon: p.lon, ...(p.label ? { label: p.label } : {}) });
const where = (p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;

export class Voyage extends Emitter {
  /**
   * Ce que tu demandes : { from: null si on part d'ici, to, steps: [{ place, at: minutes ou null, stay: minutes }],
   * when: 'now' | 'leave' | 'arrive', day, time: minutes, level: 0 à 1 ou null }.
   */
  ask = { ...EMPTY, ...store.get('voyage', {}) };
  /** idle, busy, ready, failed */
  state = 'idle';
  /** Échec : aucune route n'existe entre ces lieux. Sinon, c'est une réponse qui manque. */
  lost = false;
  /** { start, end, seconds, delay, meters, euros, tolls, need, level, items, gap, late, live } */
  result = null;
  /** Durée selon l'heure de départ : [{ time, seconds }]. */
  hours = [];
  sky = null;
  /** Fermetures et chantiers prévus sur la route : [{ kind, title, road, time }]. */
  works = null;

  #m;
  #turn = 0;
  #routes = new Map();
  #stops = new Map();
  #found = new Map();
  #times = new Map();
  #timer = 0;

  constructor(model) {
    super();
    this.#m = model;
    // Voyage déjà parti, ou jour passé : la feuille repart de zéro.
    if (this.ask.started || (this.ask.end && this.ask.end < Date.now())) this.ask = { ...EMPTY };
    this.ask.day ||= dayKey(Date.now());
    // Resté sans réponse : le calcul repart tout seul quand le réseau revient.
    link.on('change', (up) => up && this.state === 'failed' && !this.lost && this.compute(0));
  }

  /** Un voyage est prévu, et son départ n'est pas passé. */
  get planned() { return this.ask.to && this.ask.when !== 'now' && !this.ask.started && this.ask.start > Date.now() - 45 * MINUTE ? this.ask : null; }

  set(change) {
    Object.assign(this.ask, change, { started: null });
    store.set('voyage', this.ask);
    this.compute();
  }

  clear() {
    this.ask = { ...EMPTY, steps: [], day: dayKey(Date.now()) };
    store.remove('voyage');
    this.#turn++;
    Object.assign(this, { result: null, state: 'idle', hours: [], sky: null, works: null });
    this.emit('change');
  }

  /** Départ, étapes, arrivée. */
  get places() { return [this.ask.from ?? this.#m.here, ...this.ask.steps.map((s) => s.place), this.ask.to].filter(Boolean); }
  get level() { return this.ask.level ?? this.#m.garage.part; }

  /** Recalcule un court instant après le dernier changement : on peut toucher plusieurs réglages de suite. */
  compute(delay = 350) {
    clearTimeout(this.#timer);
    const turn = ++this.#turn;
    if (!this.ask.to) {
      Object.assign(this, { state: 'idle', result: null });
      this.emit('change');
      return;
    }
    this.state = 'busy';
    this.emit('change');
    this.#timer = setTimeout(() => this.#work(turn).catch((e) => {
      if (turn !== this.#turn) return;
      this.lost = noWay(e) || e?.message === 'Aucune route';
      this.state = 'failed';
      this.emit('change');
    }), delay);
  }

  async #work(turn) {
    const { ask } = this, list = this.places, stale = () => turn !== this.#turn;
    const legs = [];
    for (let i = 1; i < list.length; i++) {
      legs.push(await this.#route(list[i - 1], list[i]));
      if (stale()) return;
    }
    if (legs.some((l) => !l)) throw new Error('Aucune route');
    const free = legs.reduce((s, l) => s + l.time, 0) + ask.steps.reduce((s, x) => s + (x.stay ?? 0) * 60, 0);
    let start = ask.when === 'now' ? Date.now() : ask.when === 'leave' ? atTime(ask.day, ask.time) : atTime(ask.day, ask.time) - free * 1000;
    let r = await this.#run(start, list, legs, stale);
    // « Arriver à » : l'heure de départ dépend des bouchons, qui dépendent de l'heure de départ. Deux passages suffisent.
    for (let k = 0; k < 2 && ask.when === 'arrive' && r && Math.abs(r.end - atTime(ask.day, ask.time)) > 4 * MINUTE; k++) {
      start -= r.end - atTime(ask.day, ask.time);
      r = await this.#run(start, list, legs, stale);
    }
    if (!r || stale()) return;
    this.result = r;
    this.state = 'ready';
    ask.start = r.start;
    ask.end = r.end;
    store.set('voyage', ask);
    this.emit('change');
    await Promise.allSettled([this.#sky(r, legs, stale), this.#compare(r, list, stale), this.#works(r, legs, stale)]);
  }

  async #route(a, b) {
    const { avoid } = this.#m, id = [where(a), where(b), JSON.stringify(avoid)].join('|');
    if (!this.#routes.has(id)) {
      const r = await findRoute(a, b, { avoid });
      if (r) this.#routes.set(id, Object.assign(r, { id }));
      return r;
    }
    return this.#routes.get(id);
  }

  /** Durée d'une partie du voyage à cette heure-là, bouchons compris. Sans clé TomTom : durée sans bouchons. */
  async #time(points, start) {
    const id = points.map(where).join('|') + '@' + Math.round(start / (10 * MINUTE)) + JSON.stringify(this.#m.avoid);
    if (!this.#times.has(id)) this.#times.set(id, await this.#m.traffic.travel(points, { depart: start, avoid: this.#m.avoid }).catch(() => null));
    return this.#times.get(id);
  }

  /** Déroule le voyage : chaque trajet, chaque arrêt, chaque étape, avec ses heures et ce qu'il reste dans la voiture. */
  async #run(start, list, legs, stale) {
    const { garage, settings } = this.#m, { steps } = this.ask, known = garage.known && this.level !== null;
    const items = [{ kind: 'start', time: start, place: list[0], here: !this.ask.from, level: known ? this.level : null }];
    let time = start, left = known ? this.level * garage.full : 0, seconds = 0, delay = 0, meters = 0, paying = 0, need = 0, bought = 0, spent = 0, gap = false, late = 0, live = true;
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i], t = await this.#time([list[i], list[i + 1]], time);
      if (stale()) return null;
      const drive = t?.seconds ?? leg.time;
      live &&= !!t;
      delay += t ? Math.max(0, t.seconds - t.free) : 0;
      const from = time;
      if (garage.known) need += garage.need({ meters: leg.line.length, seconds: drive }, this.#m.weather.now?.temperature);
      let rested = 0;
      if (known) {
        const plan = await this.#halts(leg, i, left);
        if (stale()) return null;
        gap ||= plan.gap;
        for (const [k, s] of plan.stops.entries()) {
          const at = from + ((drive * secondsAt(leg, s.along)) / Math.max(1, leg.time) + rested + s.detour.seconds / 2) * 1000;
          items.push({ kind: 'halt', time: at, stop: s, key: `${i}:${k}` });
          rested += s.minutes * 60 + s.detour.seconds;
          meters += s.detour.meters;
          bought += s.add;
          spent += s.euros;
        }
        left = plan.level * garage.full;
      }
      time = from + (drive + rested) * 1000;
      seconds += drive + rested;
      meters += leg.line.length;
      paying += leg.paying;
      const step = steps[i];
      if (!step) break;
      const due = step.at === null || step.at === undefined ? null : atTime(dayKey(time), step.at), slack = due === null ? null : Math.round((due - time) / MINUTE);
      if (slack !== null && slack < 0) late = Math.max(late, -slack);
      const leave = Math.max(time, due ?? 0) + (step.stay ?? 0) * MINUTE;
      items.push({ kind: 'step', time, place: step.place, due, slack, leave, index: i, level: known ? left / garage.full : null });
      time = leave;
    }
    items.push({ kind: 'end', time, place: list.at(-1), level: known ? left / garage.full : null });
    // Prix : ce qui est acheté en route au prix de la route, le reste au prix habituel.
    const unit = this.#m.unitPrice, share = bought > 0 ? Math.min(bought, need) : 0, euros = garage.known && unit !== null ? (share ? (spent / bought) * share : 0) + (need - share) * unit : null;
    return { start, end: time, seconds, delay, meters, need, unit: garage.unit, euros, tolls: (paying / 1000) * 0.105, items, gap, late, live, electric: settings.engine === 'electric' };
  }

  /** Pleins ou recharges d'une partie du voyage. Gardés en mémoire : ils ne dépendent pas de l'heure. */
  async #halts(leg, i, left) {
    const m = this.#m, need = m.demand(leg, { left, seconds: leg.time }), { chosen } = this.ask;
    const car = [leg.id, need.per.toFixed(7), need.kind, need.full, m.settings.power, need.electric].join('|'), id = [car, Math.round((left / need.full) * 50), i, JSON.stringify(chosen)].join('|');
    if (this.#stops.has(id)) return this.#stops.get(id);
    // Chaque recherche est gardée : préférer une autre station ne redemande que la suite.
    const find = async (n) => {
      const spot = [car, Math.round(n.along / 500), Math.round((n.left / n.full) * 50)].join('|');
      if (!this.#found.has(spot)) {
        const list = await findStops(n);
        if (list?.length && !n.electric) await Promise.race([nameStations(list), new Promise((ok) => setTimeout(ok, 3500))]).catch(() => {});
        this.#found.set(spot, list);
      }
      return this.#found.get(spot);
    };
    const plan = await planStops(need, { find, choose: (k, list) => list.find((s) => s.id === chosen[`${i}:${k}`]) }).catch(() => null);
    // Pas de réponse : on ne garde rien, pour réessayer au prochain calcul.
    if (!plan) return { stops: [], gap: true, level: Math.max(0, (left - need.end * need.per) / need.full) };
    this.#stops.set(id, plan);
    return plan;
  }

  /** Où l'on sera à une heure donnée, tous les 90 km environ. */
  async #sky(r, legs, stale) {
    const total = legs.reduce((s, l) => s + l.line.length, 0), n = Math.min(6, 2 + Math.floor(total / 90000)), spots = [];
    const marks = r.items.filter((i) => i.kind !== 'halt');
    for (let k = 0; k < n; k++) {
      let d = (total * k) / (n - 1), i = 0;
      while (i < legs.length - 1 && d > legs[i].line.length) d -= legs[i++].line.length;
      const { lat, lon } = legs[i].line.position(d), a = marks[i].leave ?? marks[i].time, b = marks[i + 1].time;
      spots.push({ lat, lon, time: a + (b - a) * (d / Math.max(1, legs[i].line.length)), meters: (total * k) / (n - 1) });
    }
    const sky = await askSky(spots).catch(() => null);
    if (stale()) return;
    this.sky = sky?.some((s) => s.sky) ? sky : null;
    this.emit('change');
  }

  /** Même voyage à d'autres heures : quand partir pour éviter les bouchons. */
  async #compare(r, list, stale) {
    if (!r.live) {
      this.hours = [];
      return;
    }
    const base = this.ask.when === 'now' ? quarter(Date.now()) : quarter(r.start - 7 * MINUTE), first = Math.max(quarter(Date.now()), base - 3 * HOUR), stay = this.ask.steps.some((s) => s.stay);
    const slots = Array.from({ length: 7 }, (_, i) => first + i * HOUR).map((t) => (Math.abs(t - base) < 30 * MINUTE ? base : t));
    this.hours = slots.map((time) => ({ time, seconds: null, on: Math.abs(time - base) < MINUTE }));
    this.emit('change');
    // Deux demandes à la fois : TomTom limite le nombre par seconde.
    for (let i = 0; i < slots.length; i += 2) {
      const got = await Promise.all(slots.slice(i, i + 2).map((t) => this.#time(list, t)));
      if (stale()) return;
      got.forEach((g, k) => { this.hours[i + k].seconds = g?.seconds ?? null; });
      this.emit('change');
      if (stay && !got[0]) break;
    }
    if (this.hours.every((h) => h.seconds === null)) this.hours = [];
    this.emit('change');
  }

  async #works(r, legs, stale) {
    const marks = r.items.filter((i) => i.kind !== 'halt'), out = [];
    for (let i = 0; i < legs.length; i++) {
      const a = marks[i].leave ?? marks[i].time, b = marks[i + 1].time, { line } = legs[i];
      const found = await this.#m.traffic.planned(line, (d) => a + (b - a) * (d / line.length)).catch(() => null);
      if (stale()) return;
      if (found) out.push(...found);
    }
    this.works = out;
    this.emit('change');
  }

  /** Suite d'étapes pour le guidage : arrêts et rendez-vous dans l'ordre, puis l'arrivée. */
  get queue() {
    const { result: r } = this;
    if (!r) return [];
    return r.items.slice(1).map((i) => (i.kind === 'halt' ? stopPlace(i.stop, r.electric) : { ...spotOf(i.place), ...(i.kind === 'step' ? { stay: Math.round((i.leave - i.time) / MINUTE) } : {}) }));
  }

  /** Autre station pour cet arrêt. Les arrêts d'après sont recherchés à nouveau. */
  prefer(key, id) {
    const [leg, n] = key.split(':').map(Number), kept = Object.entries(this.ask.chosen ?? {}).filter(([k]) => { const [l, m] = k.split(':').map(Number); return l < leg || (l === leg && m < n); });
    this.set({ chosen: { ...Object.fromEntries(kept), [key]: id } });
  }
  dropStep(i) { this.set({ steps: this.ask.steps.filter((_, k) => k !== i), chosen: {} }); }
  addStep(place) { this.set({ steps: [...this.ask.steps, { place: spotOf(place), at: null, stay: 30 }], chosen: {} }); }
  changeStep(i, change) { this.set({ steps: this.ask.steps.map((s, k) => (k === i ? { ...s, ...change } : s)) }); }
  pick(field, place) {
    if (field === 'step') this.addStep(place);
    else if (/^step\d+$/.test(field)) this.changeStep(+field.slice(4), { place: spotOf(place) });
    else this.set({ [field]: place && spotOf(place), chosen: {} });
  }

  /** Vrai si l'arrivée est aussi le départ : le trajet n'aurait pas de sens. */
  get still() { const l = this.places; return l.length > 1 && l.every((p) => distance(p, l[0]) < 60); }
}
