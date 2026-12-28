// Pendant le trajet, on cherche mieux : une route devenue plus rapide avec le trafic du moment, ou presque aussi rapide et sans péage.
// TomTom dit où ça roule ; la route est ensuite refaite pas à pas par le même calcul que les autres, pour avoir ses consignes.
// Tant que les deux ne disent pas la même chose, rien n'est proposé.
import { duration, link, written } from './base.js';
import { money } from './garage.js';
import { RouteLine, clamp } from './geo.js';
import { cheaper, quicker } from './phrases.js';
import { alike, article, findRoute, secondsAt } from './route.js';
import { RouteGrid } from './traffic.js';

/** Une comparaison toutes les quatre minutes, et une minute au moins entre deux. */
const EVERY = 240000, AGAIN = 60000;
/** Temps laissé pour répondre, en secondes. */
const SHOWN = 24;

/** Ce qu'il faut gagner pour déranger le conducteur : deux minutes en ville, huit sur un très long trajet. */
export const worth = (seconds) => clamp(seconds * 0.05, 120, 480);

/** Endroits où `other` quitte le tracé rangé dans `grid` : [{ from, to }], en mètres le long de `other`. */
export function forks(other, grid, reach = 45) {
  const step = Math.max(50, other.length / 3000), out = [];
  let open = null;
  for (let d = 0; d <= other.length; d += step) {
    if (grid.near(other.position(d), reach)) open = null;
    else if (open) open.to = d;
    else out.push(open = { from: d, to: d });
  }
  // Un écart de quelques mètres entre deux cartes n'est pas une autre route.
  return out.filter((f) => f.to - f.from > 200);
}

/** Points de passage qui obligent à prendre `other` : au milieu de ce qui s'écarte, les plus longs détours d'abord. `many` : plus serrés. */
export function vias(other, parts, many = 1) {
  const list = [...parts].sort((a, b) => b.to - b.from - a.to + a.from).slice(0, 6).flatMap(({ from, to }) => {
    const n = clamp(Math.round((to - from) / 15000), 1, 3) * many;
    return Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n);
  });
  return list.slice(0, 10).sort((a, b) => a - b).map((d) => other.position(d));
}

/** Les deux tracés passent-ils au même endroit, du début à la fin ? */
export function same(line, other) {
  if (Math.abs(line.length - other.length) > Math.max(250, other.length * 0.04)) return false;
  const grid = new RouteGrid(line), n = clamp(Math.round(other.length / 400), 24, 400);
  let on = 0;
  for (let i = 0; i <= n; i++) if (grid.near(other.position((other.length * i) / n), 60)) on++;
  return on / (n + 1) >= 0.95;
}

/** La route trouvée par TomTom, refaite avec ses consignes. null si on n'arrive pas à la suivre d'assez près. */
export async function rebuild(fix, to, other, parts, wish, find = findRoute) {
  for (const many of [1, 2]) {
    const route = await find(fix, to, { ...wish, through: vias(other, parts, many) });
    if (route && same(route.line, other)) return route;
  }
  return null;
}

export class Scout {
  /** Proposition à l'écran : { route, gain, fork, from, kind }. `fork` : mètres avant l'embranchement, le long de la route suivie. */
  offer = null;
  /** Proposition prête, qui attend qu'une alerte plus pressante s'efface. */
  #ready = null;
  #next = 0;
  #last = 0;
  #busy = false;
  #turn = 0;
  /** Déjà refusées : elles ne reviennent que si elles font gagner cinq minutes de plus. */
  #refused = [];
  #goal = null;
  #known = new Set();
  /** La route sans péage n'est proposée qu'une fois par trajet. */
  #thrifty = false;
  #find;

  constructor(model, { find = findRoute } = {}) {
    this.model = model;
    this.#find = find;
    // Une fenêtre s'ouvre par-dessus : la proposition reviendra quand elle sera refermée.
    model.on('sheet', () => {
      const o = this.offer;
      if (!o) return;
      this.#close();
      this.#ready = { ...o, until: Date.now() + 60000 };
    });
    model.alerts.on('change', () => {
      // La proposition n'est plus à l'écran : le délai est passé, ou plus urgent a pris sa place.
      if (this.offer && model.alerts.current?.kind !== 'faster') this.#leave(true);
    });
  }

  /** Une route vient de s'installer, ou le guidage s'arrête (`route` null). */
  installed(route) {
    const { destination } = this.model.nav;
    this.#turn++;
    this.#busy = false;
    this.#ready = null;
    if (this.offer) this.#close();
    if (!route) return;
    if (destination !== this.#goal) {
      this.#goal = destination;
      this.#refused = [];
      this.#known.clear();
      this.#thrifty = false;
    }
    this.#next = Date.now() + 7000;
  }

  /** Nouvelles perturbations devant : un gros bouchon ou une route barrée relance la recherche tout de suite. */
  nudge(hazards, along) {
    const fresh = hazards.filter((h) => h.start > along && (h.delay >= 240 || h.kind === 'closed') && !this.#known.has(h.id));
    for (const h of fresh) this.#known.add(h.id);
    if (fresh.length) this.#next = Math.min(this.#next, Math.max(Date.now() + 2000, this.#last + AGAIN));
  }

  /** Une fois par seconde. */
  tick(now = Date.now()) {
    const { model } = this, { nav, alerts } = model, p = nav.progress;
    if (nav.phase !== 'guiding' || !p || model.demo) return;
    if (this.offer) {
      if (this.offer.fork - (p.along - this.offer.from) < 90) this.#leave(true);
      return;
    }
    if (this.#ready) {
      const o = this.#ready;
      if (now > o.until || nav.astray || o.fork - (p.along - o.from) < Math.max(250, model.car.speed * 16)) this.#ready = null;
      // Ni pendant une alerte toute proche, ni par-dessus une fenêtre ouverte.
      else if (!alerts.current?.pressing && !document.body.classList.contains('sheeted')) this.#show(o);
      return;
    }
    if (this.#busy || now < this.#next || nav.astray || !link.up || !model.traffic.live || p.remaining < 2500) return;
    this.#look();
  }

  async #look() {
    const { model } = this, { nav, settings, traffic, avoid } = model, { route, progress: { along } } = nav, turn = ++this.#turn;
    const still = () => turn === this.#turn && nav.route === route && nav.phase === 'guiding';
    this.#busy = true;
    this.#last = Date.now();
    this.#next = this.#last + EVERY;
    try {
      const found = await traffic.compare(route.line.rest(along), { avoid, better: settings.faster !== 'off' });
      if (!still()) return;
      if (found) {
        model.clocked(route, along, found.mine);
        for (const b of found.better) if (await this.#weigh(b, found.mine, route, along, still)) return;
        if (still()) await this.#thrift(found.mine, route, along, still);
      }
    } catch (e) {
      // Pas de réponse : on redemande dans une minute. Demande refusée : inutile d'insister.
      if (still() && e?.status !== 400) this.#next = Date.now() + AGAIN;
    } finally {
      if (turn === this.#turn) this.#busy = false;
    }
  }

  /** Vraiment plus rapide, encore à temps, jamais refusée, et faisable pas à pas ? */
  async #weigh(b, mine, route, along, still) {
    const { model } = this, { nav } = model, gain = mine.seconds - b.seconds, other = new RouteLine(b.points);
    if (gain < worth(mine.seconds) || other.length < 500) return false;
    const parts = forks(other, new RouteGrid(route.line)), fork = parts[0]?.from;
    if (fork === undefined) return false;
    const until = secondsAt(route, along + fork) - secondsAt(route, along);
    if (until > 1500) {
      // Encore loin : on en reparlera un quart d'heure avant, tout peut changer d'ici là.
      this.#next = Math.min(this.#next, Date.now() + Math.max(AGAIN, (until - 1200) * 1000));
      return false;
    }
    if (this.#refused.some((r) => gain < r.gain + 300 && same(r.line, other))) return false;
    const { gps } = model, fix = gps.fix, found = await rebuild(fix, nav.destination, other, parts, { avoid: model.avoid, course: gps.kmh > 7 ? fix.course : null }, this.#find);
    if (!still() || !found) return false;
    model.clocked(found, 0, b);
    this.#offer({ kind: 'faster', route: found, line: other, gain, fork, from: along, old: route });
    return true;
  }

  /** Sans péage, pour presque le même temps ? Une seule fois, au début du trajet. */
  async #thrift(mine, route, along, still) {
    const { model } = this, { nav, settings, avoid, gps } = model;
    if (this.#thrifty || !settings.tips || avoid.tolls) return;
    this.#thrifty = true;
    const left = route.paying * (1 - along / Math.max(1, route.line.length)), saved = model.fare({ meters: 1000, seconds: 60, paying: left })?.tolls ?? 0;
    // Choisie dans la liste avant de partir : le prix a déjà été vu.
    if (saved < 2 || route.chosen) return;
    const other = await this.#find(gps.fix, nav.destination, { avoid: { ...avoid, tolls: true }, course: gps.kmh > 7 ? gps.fix.course : null }).catch(() => null);
    if (!still() || !other || other.tolls || alike(other, route)) return;
    const time = await model.traffic.compare(other.line.points, { avoid }).catch(() => null), more = time && time.mine.seconds - mine.seconds;
    if (!still() || more === null || more > clamp(mine.seconds * 0.06, 180, 600)) return;
    const parts = forks(other.line, new RouteGrid(route.line));
    if (!parts.length) return;
    model.clocked(other, 0, time.mine);
    this.#offer({ kind: 'cheaper', route: other, line: other.line, gain: -more, saved, fork: parts[0].from, from: along, old: route });
  }

  #offer(o) {
    if (o.kind === 'faster' && this.model.settings.faster === 'auto') {
      this.#take(o, true);
      return;
    }
    this.#ready = { ...o, until: Date.now() + 40000 };
    this.tick();
  }

  #show(o) {
    const { model } = this, p = o.line.position(o.fork + 350);
    this.#ready = null;
    this.offer = o;
    model.emit('ways', [{ id: 'offer', line: o.route.line }]);
    model.emit('pins', [{ id: 'offer', lat: p.lat, lon: p.lon, label: o.kind === 'faster' ? `−${duration(o.gain)}` : `−${money(o.saved)}`, look: 'on', rank: 0 }]);
    model.alerts.show('faster', titleOf(o), detailOf(o, model), {
      seconds: SHOWN, hold: SHOWN, key: 'offer' + Date.now(), act: 'Prendre', run: () => this.take(), no: () => this.refuse(),
      say: o.kind === 'faster' ? `Une route plus rapide est possible. Vous gagnez ${Math.max(1, Math.round(o.gain / 60))} minutes.` : 'Un trajet sans péage prend presque le même temps.',
      parts: o.kind === 'faster' ? quicker(o.gain) : cheaper,
    });
  }

  /** « Prendre ». */
  take() {
    const o = this.offer;
    if (!o) return;
    this.#close();
    this.#take(o);
  }

  #take(o, alone = false) {
    const { model } = this, { nav } = model;
    if (nav.route !== o.old || nav.phase !== 'guiding') return;
    nav.choose(o.route);
    const text = o.kind === 'faster' ? `${duration(o.gain)} de moins` : `${money(o.saved)} de moins`;
    if (!alone) {
      model.say(`Nouvel itinéraire : ${text}`);
      return;
    }
    // Prise toute seule, comme demandé dans les réglages : un toucher suffit pour revenir.
    model.alerts.show('faster', text, `Route changée${o.route.via?.length ? `, par ${article(o.route.via[0])}` : ''}`, {
      seconds: 14, key: 'taken' + Date.now(), act: 'Annuler', run: () => {
        if (nav.route !== o.route) return;
        this.#refused.push({ line: o.line, gain: o.gain });
        nav.choose(o.old);
      },
      say: `Nouvel itinéraire. Vous gagnez ${Math.max(1, Math.round(o.gain / 60))} minutes.`, parts: ['new', quicker(o.gain)[1]],
    });
  }

  /** La croix : elle ne reviendra pas pour si peu. */
  refuse() {
    if (this.offer) this.#leave(false);
  }

  /** `quiet` : le conducteur n'a pas dit non, il n'a pas répondu. */
  #leave(quiet) {
    const o = this.offer;
    this.#close();
    if (o.kind === 'faster') this.#refused.push({ line: o.line, gain: quiet ? o.gain - 180 : o.gain });
  }

  #close() {
    const { model } = this;
    this.offer = null;
    model.emit('ways', []);
    model.emit('pins', []);
    if (model.alerts.current?.kind === 'faster') model.alerts.dismiss();
  }

  /** Un exemple, depuis les nouveautés et les réglages : même à l'arrêt, sans rien changer. */
  example() {
    const { model } = this, ok = () => model.say('C’était un exemple. En route, « Prendre » change ton trajet tout de suite', 5000);
    model.emit('close');
    model.alerts.show('faster', '8 min de moins', 'par l’A86 · sans péage', {
      seconds: 16, hold: 16, key: 'example' + Date.now(), act: 'Prendre', run: ok, no: ok, say: 'Une route plus rapide est possible. Vous gagnez 8 minutes.', parts: quicker(480),
    });
  }
}

const titleOf = (o) => (o.kind === 'faster' ? `${duration(o.gain)} de moins` : `${money(o.saved)} de moins`);

/** « par l'A86 · 3 € de péage en plus » : par où, et ce que ça change pour le porte-monnaie. */
function detailOf(o, model) {
  const more = Math.round(-o.gain / 60);
  if (o.kind === 'cheaper') return `sans péage · ${more < 1 ? 'même durée' : `${duration(-o.gain)} de plus`}`;
  const { old, route, from } = o, toll = (r, part = 1) => model.fare({ meters: 1000, seconds: 60, paying: r.paying * part })?.tolls ?? 0, left = 1 - from / Math.max(1, old.line.length), gap = toll(route) - toll(old, left);
  const cost = gap >= 0.8 ? `péage +${money(gap)}` : gap <= -0.8 ? (route.tolls ? `péage −${money(-gap)}` : 'sans péage') : '';
  const by = route.via?.length ? `par ${article(route.via[0])}` : `dans ${written(o.fork)}`;
  return [by, cost].filter(Boolean).join(' · ');
}
