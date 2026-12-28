// Guidage intégré : itinéraire, prochaine manœuvre, voix, recalcul si on quitte la route.
import { Emitter, link, spoken, store } from './base.js';
import { distance } from './geo.js';
import { inMeters, manoeuvre, then } from './phrases.js';
import { findRoute, findRoutes, noWay, secondsAt, sentence } from './route.js';

const PATIENT = 'Pas de réseau. Le trajet démarre tout seul dès qu’il revient.';

const SHORT = {
  left: 'à gauche', 'sharp-left': 'à gauche', 'slight-left': 'à gauche', 'exit-left': 'à gauche',
  right: 'à droite', 'sharp-right': 'à droite', 'slight-right': 'à droite', 'exit-right': 'à droite',
  roundabout: 'au rond-point', uturn: 'faites demi-tour', arrive: 'vous serez arrivé',
};

export class Navigator extends Emitter {
  /** idle, waiting (position pas encore trouvée), computing, guiding, arrived, failed. */
  phase = 'idle';
  error = null;
  destination = null;
  route = null;
  /** { step, next, distance, remaining, seconds, along, fraction } */
  progress = null;
  /** Hors de la route, sans nouvel itinéraire pour l'instant : `network` (pas de réseau) ou `server` (pas de réponse). */
  astray = null;

  /** Itinéraire demandé sans réseau : il partira tout seul. */
  offline = false;
  /** { tolls, highways, ferries } */
  avoid = {};
  speaks = true;

  #voice;
  #keep;
  #find;
  #findAll;
  #turn = 0;
  #busy = false;
  #said = new Set();
  #off = 0;
  #tries = 0;
  /** Pas de nouveau calcul avant cette heure. */
  #rest = 0;
  /** Le premier calcul est resté sans réponse. */
  #mute = false;
  #fix = null;
  #blocked = [];

  constructor(voice, { keep = true, find = findRoute, findAll = findRoutes } = {}) {
    super();
    this.#voice = voice;
    this.#keep = keep;
    this.#find = find;
    this.#findAll = findAll;
    link.on('change', (up) => (up ? this.#again() : this.#cut()));
  }

  /** Coupure confirmée : une demande restée sans réponse attendra le retour du réseau. */
  #cut() {
    if (this.astray) this.#lose('network');
    if (this.phase !== 'failed' || !this.#mute) return;
    this.offline = true;
    this.#set('failed', PATIENT);
  }

  /** Le réseau est revenu : ce qui attendait part tout seul. */
  #again() {
    this.#rest = 0;
    if (this.phase === 'failed' && this.offline) this.emit('again');
    else if (this.astray && !this.#busy && this.#fix) this.#compute(this.#fix, true);
  }

  get active() { return this.phase !== 'idle'; }

  start(place, fix) {
    this.stop();
    this.destination = place;
    if (!fix) {
      // L'iPad cherche encore où il est : le trajet part tout seul dès qu'il le sait.
      this.#set('waiting');
      return;
    }
    this.#fix = fix;
    if (this.#keep) store.set('going', { place, time: Date.now() });
    this.#set('computing');
    this.#compute(fix, false);
  }

  /** Départ sur une route déjà choisie dans la liste : elle s'installe telle quelle. */
  begin(place, fix, route) {
    this.stop();
    this.destination = place;
    this.#fix = fix;
    if (this.#keep) store.set('going', { place, time: Date.now() });
    this.#install(route, false);
  }

  /** Itinéraire déjà connu : démonstration. */
  startWith(place, route) {
    this.stop();
    this.destination = place;
    this.#install(route, false);
  }

  /** Trajet en cours quand l'iPad a fermé l'appli il y a moins d'une heure. */
  static pending(now = Date.now()) {
    const g = store.get('going');
    return g && now - g.time < 3600000 ? g.place : null;
  }

  stop() {
    this.#turn++;
    this.#busy = false;
    this.#voice?.stop();
    this.destination = this.route = this.progress = null;
    this.#said.clear();
    this.#off = this.#tries = this.#rest = 0;
    this.astray = null;
    this.offline = this.#mute = false;
    this.#blocked = [];
    if (this.#keep) store.remove('going');
    this.#set('idle');
  }

  /**
   * Cherche un autre chemin qui évite ces points. `judge(route)` rend le temps gagné, ou null si la route actuelle reste la meilleure.
   * Rend { ok, gain }. `failed` : personne n'a répondu, ce sera à redemander.
   */
  async detour(points, judge = () => 0) {
    if (this.phase !== 'guiding' || !this.#fix || this.#busy) return { ok: false, failed: true };
    return this.#swap([...this.#blocked, ...points], judge);
  }

  /** Tes choix ont changé (péages, autoroutes, ferries) : la route est refaite tout de suite. L'ancienne reste tant que la nouvelle n'est pas là. */
  async renew() { return this.phase === 'guiding' && this.#fix ? this.#swap(this.#blocked, () => 0) : { ok: false, failed: true }; }

  /** La route actuelle ne cède sa place qu'à une autre, trouvée et jugée meilleure. */
  async #swap(blocked, judge) {
    const turn = ++this.#turn;
    this.#busy = true;
    let route = null, failed = false;
    try {
      route = await this.#find(this.#fix, this.destination, this.#wish(blocked));
    } catch (e) {
      failed = !noWay(e);
    }
    if (turn !== this.#turn) return { ok: false, failed: true };
    this.#busy = false;
    const gain = route ? judge(route) : null;
    if (gain === null) return { ok: false, failed };
    this.#blocked = blocked;
    this.#lose(null);
    this.#install(route, true);
    return { ok: true, gain };
  }

  #wish(blocked = this.#blocked) {
    const { speed, course } = this.#fix;
    return { course: speed > 2 ? course : null, avoid: this.avoid, blocked };
  }

  /** Les routes possibles d'ici à l'arrivée, la plus rapide d'abord. Rejette si personne ne répond. */
  async choices() {
    if (this.phase !== 'guiding' || !this.#fix) return [];
    const to = this.destination;
    try {
      const list = await this.#findAll(this.#fix, to, this.#wish());
      return this.destination === to ? list : [];
    } catch (e) {
      if (noWay(e)) return [];
      throw e;
    }
  }

  /** Prend cette route-là. */
  choose(route) {
    if (this.phase !== 'guiding' || route === this.route) return;
    // Un calcul en cours remplacerait ton choix.
    this.#turn++;
    this.#busy = false;
    this.#off = 0;
    this.#lose(null);
    this.#install(route, true);
  }

  /** « Répéter » : la prochaine consigne, avec la distance du moment, même si la voix est coupée. */
  repeat() {
    const p = this.phase === 'guiding' && !this.astray ? this.progress : null;
    if (!p) return false;
    this.#voice?.say(p.distance < 30 ? sentence(p.step) : `${spoken(p.distance)}, ${lower(sentence(p.step))}`, { parts: p.distance < 30 ? manoeuvre(p.step, this.#voice?.has ?? (() => false), true) : this.#parts(p, true) });
    return true;
  }

  /** Position de la voiture recollée à la route, pour la carte. */
  snapped(fix) {
    if (this.phase !== 'guiding' || !this.progress || fix.accuracy > 60) return null;
    const m = this.route.line.match(fix, { course: fix.course, near: this.progress.along });
    return m && m.offset < 28 ? m : null;
  }

  update(fix) {
    this.#fix = fix;
    if (this.phase === 'waiting') this.start(this.destination, fix);
    if (this.phase !== 'guiding') return;
    const { line } = this.route;
    const m = line.match(fix, { course: fix.course, near: this.progress?.along ?? null });
    if (!m) return;
    if (m.offset > Math.max(45, fix.accuracy * 1.4) && fix.accuracy < 50) {
      if (++this.#off >= 3 && !this.#busy && Date.now() >= this.#rest) this.#compute(fix, true);
      return;
    }
    this.#off = 0;
    // Revenu tout seul sur la route prévue.
    if (this.astray) this.#lose(null);
    const left = line.length - m.along;
    if (left < 30 || (left < 120 && distance(fix, this.destination) < 35)) {
      this.progress = null;
      if (this.#keep) store.remove('going');
      this.#set('arrived');
      this.#say('Vous êtes arrivé', ['arrived']);
      return;
    }
    this.#apply(m.along);
    this.#announce(fix.speed);
    if (this.#keep && fix.time % 20000 < 1100) store.set('going', { place: this.destination, time: Date.now() });
    this.emit('progress', this.progress);
  }

  /** Plus de GPS (tunnel) : l'avance estimée de la voiture fait vivre les consignes. L'arrivée, elle, attend une vraie position. */
  coast(along, speed) {
    if (this.phase !== 'guiding' || !this.progress || along <= this.progress.along || this.route.line.length - along < 60) return;
    this.#apply(along);
    this.#announce(speed);
    this.emit('progress', this.progress);
  }

  #nextIndex(along) {
    const { steps } = this.route;
    const i = steps.findIndex((s) => s.at > along + 4 && s.kind !== 'depart');
    return i < 0 ? steps.length - 1 : i;
  }

  #apply(along) {
    const { steps, line, time } = this.route;
    const i = this.#nextIndex(along), step = steps[i], after = steps[i + 1];
    const remaining = Math.max(0, line.length - along);
    this.progress = {
      index: i,
      step,
      next: after && !after.leaving && after.at - step.at < 180 ? after : null,
      distance: Math.max(0, step.at - along),
      remaining,
      seconds: Math.max(0, time - secondsAt(this.route, along)),
      along,
      /** Longueur entre la manœuvre précédente et celle-ci, pour la barre d'approche. */
      leg: Math.max(1, step.at - (steps[i - 1]?.at ?? 0)),
      fraction: along / Math.max(1, line.length),
    };
  }

  async #compute(fix, again) {
    const turn = ++this.#turn;
    this.#busy = true;
    // Dit une seule fois : sans réseau, les essais suivants se font en silence.
    if (again && !this.astray) this.#say('Recalcul de l’itinéraire', ['recalc']);
    let route = null, offline = false;
    try {
      route = await this.#find(fix, this.destination, this.#wish());
    } catch (e) {
      offline = !noWay(e);
    }
    if (turn !== this.#turn) return;
    this.#busy = false;
    this.#off = 0;
    if (route) {
      this.#lose(null);
      this.#install(route, again);
    } else if (this.route) {
      // Hors de la route : nouvel essai dès que le réseau revient, ou de plus en plus espacé si c'est le serveur.
      this.#rest = Date.now() + Math.min(60000, 5000 * 2 ** this.#tries++);
      this.#lose(link.up ? 'server' : 'network');
    } else {
      this.#mute = offline;
      this.offline = offline && !link.up;
      this.#set('failed', this.offline ? PATIENT : offline
        ? 'Pas de réponse du calcul d’itinéraire. Vérifie la connexion et réessaie.'
        : 'Aucune route trouvée vers cette adresse.');
    }
  }

  #lose(why) {
    if (!why) this.#tries = this.#rest = 0;
    if (why === this.astray) return;
    this.astray = why;
    this.emit('change');
  }

  #install(route, again) {
    this.route = route;
    this.#said.clear();
    const m = this.#fix ? route.line.match(this.#fix, { course: this.#fix.course }) : null;
    this.#apply(m?.along ?? 0);
    this.phase = 'guiding';
    this.emit('route', route, again);
    this.emit('change');
    const p = this.progress;
    const first = `${spoken(p.distance)}, ${lower(sentence(p.step))}`, parts = this.#parts(p, true);
    if (!again) this.#say(`C’est parti. ${first}`, parts && ['go', ...parts]);
    else if (p.distance > 60) this.#say(first, parts);
  }

  /** « Dans 300 mètres, » « tournez à gauche. » « A 86. » « Direction Lille. » */
  #parts(p, full) {
    const turn = manoeuvre(p.step, this.#voice?.has ?? (() => false), full);
    return turn && [inMeters(p.distance), ...turn];
  }

  // Plus on roule vite, plus on prévient tôt. La rue et la direction ne sont dites qu'à la première annonce.
  #announce(speed) {
    const p = this.progress, { step, next } = p, i = p.index;
    const far = Math.max(300, speed * 26), near = Math.max(90, speed * 11), now = Math.max(24, speed * 3.4);
    const once = (tag, text, parts) => {
      if (this.#said.has(i + tag)) return;
      this.#said.add(i + tag);
      this.#say(text, parts);
    };
    if (p.distance <= now) {
      this.#said.add(i + 'near').add(i + 'far');
      const after = next && SHORT[next.kind], turn = manoeuvre(step, this.#voice?.has ?? (() => false));
      once('now', after ? `${sentence(step, false)}, puis ${after}` : sentence(step, false), turn && [...turn, ...(after ? [then(next.kind)] : [])]);
    } else if (p.distance <= near) {
      const full = !this.#said.has(i + 'far');
      this.#said.add(i + 'far');
      once('near', `${spoken(p.distance)}, ${lower(sentence(step, full))}`, this.#parts(p, full));
    } else if (p.distance <= far && p.distance > near * 1.6) {
      once('far', `${spoken(p.distance)}, ${lower(sentence(step))}`, this.#parts(p, true));
    }
  }

  #say(text, parts = null) {
    if (this.speaks) this.#voice?.say(text, { parts });
    this.emit('say', text);
  }

  #set(phase, error = null) {
    this.phase = phase;
    this.error = error;
    this.emit('change');
  }
}

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
