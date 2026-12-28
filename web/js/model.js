// Cœur de l'appli : relie le GPS, la carte, le guidage, la musique et les réglages.
import { Alerts } from './alerts.js';
import { listen, retune } from './audio.js';
import { Emitter, clock, decimal, duration, link, store, wait, written } from './base.js';
import { Scout } from './better.js';
import { CARDS } from './cards.js';
import { ChargeService, choose } from './charge.js';
import { Chime } from './chime.js';
import { GAUGES } from './draw.js';
import { Garage, HOME_PRICE, isCity, RESERVE, STREET_PRICE, TOLL, PUMP_PRICE, money } from './garage.js';
import { clamp, distance } from './geo.js';
import { LocationService } from './location.js';
import { LyricsService } from './lyrics.js';
import { CarMotion } from './motion.js';
import { Navigator } from './navigator.js';
import { findNearby } from './nearby.js';
import { gained } from './phrases.js';
import { PlaceDetails } from './details.js';
import { PlaceStore, called, wazeApp } from './places.js';
import { RoadMatcher } from './roads.js';
import { alike, findRoute, findRoutes, noWay, secondsAt, travelTime } from './route.js';
import { FUELS, FuelService, LimitService, WeatherService } from './services.js';
import { BODIES, PAINTS } from './vehicle.js';
import { SpotifyService } from './spotify.js';
import { findStops, stopPlace } from './stops.js';
import { nameStations } from './brands.js';
import { Straight } from './straight.js';
import { PARIS, isNight, sunDay } from './sun.js';
import { TiltService } from './tilt.js';
import { RouteGrid, TrafficService, aheadOnRoad, delayAhead, placeOnRoute } from './traffic.js';
import { TripMeter } from './trip.js';
import { VOICES, Voice } from './voice.js';
import { Voyage } from './voyage.js';

const YES = [true, [false, true]], NO = [false, [false, true]];
const between = (a, b) => (v) => Number.isFinite(v) && v >= a && v <= b;
/** Valeur du milieu : un prix aberrant ne fausse rien. */
const middle = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null);
/** Trois widgets au plus : au-delà, on ne lit plus la route. */
export const MAX_WIDGETS = 3;

/** Réglages : [valeur de départ, valeurs possibles ou vérification]. Enregistrés dès qu'ils changent. */
const SETTINGS = {
  // L'écran reste allumé
  stay: YES,
  // Conduite
  warn: ['0', ['off', '0', '3', '5', '10']],
  beep: NO,
  adjust: ['0', ['0', '2', '3', '4', '5', '6']],
  sensors: NO,
  pause: YES,
  cruise: YES,
  // Repère sur la carte : la voiture en volume, ou une flèche
  marker: ['car', ['car', 'arrow']],
  span: ['normal', ['small', 'normal', 'large']],
  paint: ['white', Object.keys(PAINTS)],
  body: ['compact', Object.keys(BODIES)],
  // Carte
  view: ['3d', ['3d', '2d']],
  north: NO,
  zoom: ['normal', ['near', 'normal', 'far']],
  relief: YES,
  spots: ['all', ['all', 'main', 'none']],
  route: ['blue', ['blue', 'cyan', 'violet', 'green', 'pink']],
  // Trajet
  guidance: ['opel', ['opel', 'waze']],
  avoidTolls: NO,
  avoidHighways: NO,
  avoidFerries: NO,
  voice: YES,
  // Avant de partir : plusieurs routes, et ce que chacune coûte
  choose: YES,
  // La musique joue dans Opel Dash, ou dans l'appli Spotify
  player: ['opel', ['opel', 'spotify']],
  // Pendant une consigne, la musique continue ou se met en pause
  hush: ['over', ['over', 'pause']],
  // La voix s'entend même en mode silencieux
  through: YES,
  narrator: ['lea', Object.keys(VOICES)],
  speech: ['normal', ['slow', 'normal', 'fast']],
  loud: NO,
  fuel: ['e10', Object.keys(FUELS)],
  // Ta voiture : vide tant que tu n'as rien dit
  engine: ['', ['', 'fuel', 'electric']],
  carName: ['', (v) => typeof v === 'string'],
  thirst: [6.2, between(2, 25)],
  tank: [45, between(15, 130)],
  battery: [50, between(8, 150)],
  draw: [16.5, between(8, 45)],
  power: [100, between(3, 400)],
  plug: ['ccs', ['ccs', 'chademo']],
  socket: ['home', ['home', 'street']],
  // Alertes
  flow: YES,
  accidents: YES,
  closures: YES,
  jams: YES,
  works: YES,
  weather: YES,
  reroute: YES,
  // Propositions pendant le trajet : une route plus rapide, puis le reste (sans péage, aire de repos, parking)
  faster: ['ask', ['ask', 'auto', 'off']],
  tips: YES,
  // Longs trajets : où faire le plein ou recharger
  stops: YES,
  alertVoice: YES,
  // Affichage
  look: ['auto', ['auto', 'day', 'night']],
  size: ['normal', ['normal', 'large', 'huge']],
  gauge: ['arc', Object.keys(GAUGES)],
  liquid: YES,
  dim: ['off', ['off', 'soft', 'deep']],
  keys: ['dash', ['dash', 'ipad']],
  boot: ['full', ['full', 'short']],
  widgets: [['trip', 'rain', 'fuel'], (v) => Array.isArray(v) && v.length <= MAX_WIDGETS && v.every((n) => n in CARDS)],
  driver: ['', (v) => typeof v === 'string'],
};

export class Settings extends Emitter {
  constructor() {
    super();
    for (const [key, [first, all]] of Object.entries(SETTINGS)) {
      const fits = Array.isArray(all) ? (v) => all.includes(v) : all;
      let value = store.get('set.' + key, first);
      if (!fits(value)) value = first;
      Object.defineProperty(this, key, {
        enumerable: true,
        get: () => value,
        set: (v) => {
          if (v === value || !fits(v)) return;
          value = v;
          store.set('set.' + key, v);
          this.emit('change', key);
        },
      });
    }
  }
}

/** Débit de la voix. */
const RATES = { slow: 0.88, normal: 1, fast: 1.14 };

/** Dépassement, avec une petite marge pour que l'alerte ne clignote pas quand on roule pile à la limite. */
export const isOver = (kmh, limit, was) => limit !== null && kmh > limit + (was ? 0 : 1);

/** Temps de trajet vers tes premières adresses, affichés sous les boutons (sans les bouchons). */
class Eta extends Emitter {
  /** Secondes par adresse : { home: 840, … }. */
  times = {};
  #last = {};
  #busy = false;

  /** Le réseau est revenu : les durées restées sans réponse repartent. */
  again() { for (const id in this.#last) if (!this.times[id]) delete this.#last[id]; }

  async update(from, places, avoid) {
    if (this.#busy) return;
    for (const to of places.all.slice(0, 6)) {
      const { id } = to, l = this.#last[id], spot = [to.lat, to.lon, ...Object.values(avoid)].join();
      if (l && l.spot === spot) {
        const age = Date.now() - l.time;
        if (age < 90000 || (age < 600000 && distance(l.from, from) < 2500)) continue;
      }
      this.#last[id] = { from: { lat: from.lat, lon: from.lon }, spot, time: Date.now() };
      this.#busy = true;
      this.times[id] = await travelTime(from, to, avoid).catch(() => this.times[id]);
      this.#busy = false;
      this.emit('change');
      return;
    }
  }
}

export class Model extends Emitter {
  settings = new Settings();
  gps = new LocationService();
  car = new CarMotion();
  trip = new TripMeter();
  tilt = new TiltService();
  weather = new WeatherService();
  limits = new LimitService();
  fuel = new FuelService();
  charge = new ChargeService();
  garage = new Garage(this.settings);
  places = new PlaceStore();
  details = new PlaceDetails();
  eta = new Eta();
  voice = new Voice();
  nav = new Navigator(this.voice);
  traffic = new TrafficService();
  alerts = new Alerts(this.voice);
  chime = new Chime();
  spotify = new SpotifyService();
  lyrics = new LyricsService();
  voyage = new Voyage(this);
  scout = new Scout(this);

  time = Date.now();
  night = true;
  sun = sunDay(PARIS);
  over = false;
  /** Perturbations sur le trajet (ou droit devant s'il n'y en a pas), avec `start` et `end` en mètres. */
  hazards = [];
  /** Cartes de données ouvertes, panneau musique ouvert, carte qui suit la voiture. */
  cards = false;
  music = false;
  following = true;
  notice = null;
  /** Destination en cours dans Waze, pour y revenir d'un toucher. */
  wazeTrip = null;
  demo = false;
  /** Compteur au départ du trajet guidé, puis son bilan une fois arrivé : { meters, seconds, average }. */
  leg = null;
  recap = null;
  /** Arrêt en route : la destination à reprendre ensuite, puis celles d'après. */
  after = null;
  later = [];
  /** Heures prévues aux étapes suivantes, en secondes après l'arrivée à la prochaine. */
  tail = [];
  /** Où faire le plein ou recharger sur ce trajet : null, ou { state: 'busy' | 'ready' | 'none', list }. */
  advice = null;
  /** Rend les routes dessinées autour d'une position. Posé par la carte. */
  around = () => [];

  #roads = new RoadMatcher();
  #rough = null;
  #saved = 0;
  #moved = Date.now();
  #touched = Date.now();
  #lock = null;
  /** L'iPad a-t-il accepté de rester allumé ? null : pas encore demandé. */
  awake = null;
  #timer = 0;
  #quiet = 0;
  #sunDay = '';
  #grid = null;
  #goal = null;
  #avoided = new Set();
  #cardsUntil = 0;
  #resumed = null;
  #leaving = 0;
  #straight = new Straight();
  /** Vue autoroute à montrer, et fin de son aperçu demandé dans les réglages. */
  cruise = false;
  trial = 0;
  /** Où l'arrivée a été annoncée : l'adresse exacte peut être bien plus loin, au milieu d'un parc ou d'un centre commercial. */
  #parked = null;

  constructor() {
    super();
    this.car.pace = () => this.gps.pace;
    // La carte s'ouvre là où la voiture était garée, sans attendre le GPS.
    const p = store.get('last');
    if (p) {
      this.#rough = p;
      this.car.move({ lat: p.lat, lon: p.lon, speed: 0, course: p.course ?? null, accuracy: 30, altitude: null, time: Date.now() });
    }
    const touch = () => this.touch();
    this.gps.on('fix', (f) => this.#moveTo(f)).on('change access', touch).on('speed', () => {
      this.#judge();
      touch();
    });
    this.gps.on('rough', (c) => {
      this.#rough = c;
      this.car.move({ ...c, speed: 0, course: null, accuracy: 900, altitude: null, time: Date.now() });
    });
    this.limits.on('change', touch);
    this.weather.on('change', touch);
    this.fuel.on('change', touch);
    this.charge.on('change', touch);
    this.garage.on('change', touch);
    this.places.on('change', touch);
    this.eta.on('change', touch);
    this.nav.on('change progress', touch).on('route', (r, again) => this.#newRoute(r, again));
    this.nav.on('change', () => {
      if (!this.nav.route) this.#newRoute(null);
      if (this.nav.phase === 'arrived') this.#arrived();
    });
    // Le réseau revient : tout ce qui attendait une réponse repart, sans rien avoir à toucher.
    this.nav.on('again', () => this.guide(this.nav.destination, this.after, this.later));
    link.on('change', (up) => {
      if (up) {
        for (const s of [this.limits, this.weather, this.fuel, this.traffic, this.eta]) s.again();
        this.#retry = this.#tried = 0;
        // Heure d'arrivée finale restée sans réponse.
        if (this.after && this.nav.destination && !this.tail.length) this.#ahead([this.nav.destination, this.after, ...this.later]);
      }
      touch();
    });
    this.traffic.on('change', () => {
      this.#place();
      this.emit('traffic');
      touch();
    });
    this.alerts.on('change', touch);
    this.tilt.feed = (x, y, z) => this.gps.motion(x, y, z);
    this.spotify.on('track', () => this.lyrics.load(this.spotify.demo ? null : this.spotify.track)).on('link track state', touch);
    this.spotify.on('say', (t) => this.say(t));
    this.#sound();
    this.spotify.on('queue', () => {
      const n = this.spotify.demo ? null : this.spotify.queue[0];
      if (!n) return;
      this.lyrics.prepare({ uri: n.uri, title: n.title, artist: n.subtitle, album: '', duration: n.seconds });
      if (n.art) new Image().src = n.art;
    });
    this.lyrics.on('change', touch);
    this.settings.on('change', (key) => this.#changed(key));
    this.gps.adjust = +this.settings.adjust;
    // Voiture déjà choisie avant l'arrivée de la citadine : elle prend le bon gabarit.
    if (store.get('set.body') === null && isCity(this.settings.carName)) this.settings.body = 'city';
    this.#speech();
    this.#light();
  }

  /** La voix et la musique se partagent la sortie de son. */
  #sound() {
    const { spotify, voice, settings } = this, ours = () => spotify.player.active && !spotify.demo;
    listen({ away: () => spotify.foreign, here: ours, always: () => settings.through });
    voice.music = { get playing() { return ours() && spotify.playing; }, pause: () => spotify.player.pause(), resume: () => spotify.player.resume() };
    // Le son ne s'ouvre qu'avec un vrai toucher : l'iPad compte le moment où le doigt se lève, pas celui où il se pose.
    for (const n of ['pointerup', 'touchend', 'click']) {
      document.addEventListener(n, () => {
        voice.unlock();
        spotify.touch();
      }, { passive: true, capture: true });
    }
    this.#players();
  }

  #players() {
    this.spotify.here = this.settings.player === 'opel';
    this.voice.yields = this.settings.hush === 'pause';
    this.spotify.warm();
  }

  #speech() {
    const { narrator, speech, loud } = this.settings;
    // Un enregistrement ralenti ou accéléré change de ton : on reste mesuré.
    this.voice.rate = narrator === 'ipad' ? RATES[speech] : { slow: 0.94, normal: 1, fast: 1.08 }[speech];
    this.voice.loud = loud;
    this.voice.use(narrator);
  }

  /** « Écouter » : la voix choisie dit une phrase. Rend faux si ses enregistrements ne sont pas encore là. */
  async sample() {
    const { voice } = this, wanted = this.settings.narrator;
    voice.unlock();
    if (wanted !== 'ipad' && !voice.has('demo')) await Promise.race([voice.use(wanted), wait(6000)]);
    if (wanted !== 'ipad' && !voice.has('demo')) return false;
    voice.say('Dans 300 mètres, tournez à droite, avenue Montaigne.', { parts: ['demo'] });
    return true;
  }

  get avoid() { return { tolls: this.settings.avoidTolls, highways: this.settings.avoidHighways, ferries: this.settings.avoidFerries }; }

  /** Temps de route calculé d'avance, plus les bouchons connus devant. Sert à comparer deux routes calculées de la même façon. */
  get #plain() {
    const p = this.nav.progress;
    if (!p) return null;
    const delay = delayAhead(this.hazards, p.along);
    return { seconds: p.seconds + delay, delay };
  }

  /** Heure d'arrivée réelle : la même chose, recalée sur le trafic du moment quand TomTom vient de le mesurer. */
  get arrival() {
    const a = this.#plain, { live } = this.nav.route ?? {};
    if (!a || !live || Date.now() - live.at > 1200000) return a;
    return { seconds: (a.seconds - a.delay) * live.ratio + a.delay, delay: a.delay };
  }

  /** Temps mesuré avec le trafic du moment, sur cette route, à partir de `along` : l'heure d'arrivée s'y cale. */
  clocked(route, along, { seconds }) {
    const calm = route.time - secondsAt(route, along), known = delayAhead(placeOnRoute(this.traffic.incidents, route.line), along);
    if (seconds > 0 && calm > 30) route.live = { at: Date.now(), ratio: clamp((seconds - known) / calm, 0.6, 5) };
    this.touch();
  }

  /** Durées avec le trafic du moment, pour toutes ces routes ou pour aucune : on ne compare jamais deux mesures différentes. */
  async #timed(list, along = 0) {
    if (!this.traffic.live || !list.length) return false;
    const from = (w) => (w.now ? along : 0), times = await Promise.all(list.map((w) => this.traffic.compare(w.route.line.rest(from(w)), { avoid: this.avoid }).then((r) => r?.mine ?? null, () => null)));
    if (times.some((t) => !t)) return false;
    list.forEach((w, i) => {
      Object.assign(w, { seconds: times[i].seconds, delay: times[i].delay });
      this.clocked(w.route, from(w), times[i]);
    });
    list.sort((a, b) => a.seconds - b.seconds);
    return true;
  }

  /** Prix du litre ou du kWh aujourd'hui, autour de toi. */
  get unitPrice() {
    const { garage, settings, fuel, charge } = this;
    if (!garage.electric) return middle(fuel.stations.slice(0, 9).map((s) => s.price));
    return settings.socket === 'home' ? HOME_PRICE : middle(choose(charge.stations, settings).slice(0, 9).map((s) => s.price)) ?? STREET_PRICE;
  }

  /**
   * Ce que coûte un trajet : { need, unit, euros, tolls, guess }. `guess` : la voiture n'est pas encore choisie, c'est le prix d'une essence
   * moyenne, ou le prix du jour n'est pas encore arrivé.
   */
  fare({ meters, seconds, paying = 0 }) {
    const { garage, settings } = this, today = this.unitPrice, each = today ?? PUMP_PRICE[settings.fuel];
    if (!(meters > 0)) return null;
    const need = garage.need({ meters, seconds }, this.weather.now?.temperature);
    return { need, unit: garage.unit, euros: need * each, tolls: (paying / 1000) * TOLL, guess: !garage.known || today === null };
  }

  /** De quoi chercher où s'arrêter sur ce tracé. `left` : ce que contient la voiture, en litres ou en kWh, à `along` mètres du départ. */
  demand(route, { along = 0, seconds = route.time, left = (this.garage.part ?? 0) * this.garage.full } = {}) {
    const { garage, settings } = this, { line, steps } = route;
    return {
      line, along, end: line.length, left, full: garage.full, per: garage.need({ meters: line.length, seconds }, this.weather.now?.temperature) / Math.max(1, line.length),
      electric: garage.electric, car: settings, kind: settings.fuel, motorway: (at) => /^A\s?\d/.test(steps.findLast((s) => s.at <= at)?.road ?? ''),
    };
  }

  /** Prix des stations ou des bornes autour d'ici, selon ta voiture. */
  refuel() {
    if (this.garage.electric) this.charge.update(this.here, this.settings.power); else this.fuel.update(this.here, this.settings.fuel);
  }

  /** Position actuelle, sinon la dernière connue. */
  get here() { return this.gps.fix ?? this.#rough ?? PARIS; }

  /** Sait-on où est la voiture, même à peu près ? */
  get located() { return !!(this.gps.fix ?? this.#rough); }

  /** Prévient l'affichage qu'il y a du nouveau. */
  touch() { this.emit('refresh'); }

  start() {
    this.gps.start();
    this.resume();
    addEventListener('pointerdown', () => {
      this.#touched = Date.now();
      if (this.settings.sensors) this.tilt.ask();
    }, { passive: true });
    screen.orientation?.addEventListener?.('change', () => this.gps.turned());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.#pause() : this.resume()));
    addEventListener('pagehide', () => this.#pause());
    const back = Navigator.pending();
    if (back && this.settings.guidance === 'opel') {
      // L'iPad avait fermé l'appli en plein trajet : le guidage reprend dès la première position.
      this.#resumed = store.get('leg');
      this.after = store.get('after');
      this.later = store.get('later', []);
      // Fermée pendant un arrêt : la destination reprise est déjà l'étape suivante.
      if (this.after && distance(this.after, back) < 5) this.after = this.later.shift() ?? null;
      this.nav.avoid = this.avoid;
      this.nav.speaks = this.settings.voice;
      this.nav.start(back, this.gps.fix);
    }
  }

  resume() {
    this.time = Date.now();
    this.#touched = Date.now();
    if (!this.demo) this.gps.restart();
    this.spotify.returned();
    this.tilt.start();
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.#tick(), 1000);
    this.#tick();
  }

  #pause() {
    clearInterval(this.#timer);
    this.trip.save();
    this.garage.save();
    this.tilt.stop();
    this.#lock = null; // l'iPad rend l'écran tout seul
  }

  #tick() {
    this.time = Date.now();
    this.#light();
    this.gps.check(this.time);
    if (this.gps.fix && this.time - this.gps.fix.time > 2500 && this.car.speed > 0 && this.car.along !== null) this.nav.coast(this.car.along, this.car.speed);
    if (this.gps.fix) {
      this.weather.update(this.here);
      this.refuel();
      if (!this.nav.active && !this.demo) this.eta.update(this.here, this.places, this.avoid);
      if (!this.demo) this.traffic.update(this.here, { line: this.nav.route?.line, along: this.nav.progress?.along ?? 0, moving: this.gps.moving });
    }
    this.#warn();
    this.#cut();
    if (this.cards && this.time > this.#cardsUntil) this.toggleCards(false);
    this.spotify.tick(this.music);
    this.#cruising();
    this.#awake();
    this.#askCar();
    if (this.advice) this.#remind();
    this.#departure();
    this.scout.tick(this.time);
    this.#parking();
    if (this.#due && link.up && this.time > this.#retry) this.#renew();
    if (this.nav.phase === 'guiding' && this.time - this.#tried > 20000) this.#bypass();
    this.touch();
  }

  #silence = 0;
  /** Coupure qui dure, en plein trajet : on le dit une fois, pas à chaque trou de réseau. */
  #cut() {
    if (link.up || this.demo || this.nav.phase !== 'guiding' || this.nav.astray || this.time - link.since < 8000 || this.time - this.#silence < 900000) return;
    this.#silence = this.time;
    this.say('Pas de réseau : le guidage continue');
  }

  #called = 0;
  /** Voyage préparé : un rappel quand l'heure du départ approche, si l'appli est ouverte. */
  #departure() {
    const v = this.voyage.planned, left = v ? v.start - this.time : -1;
    if (!v || this.demo || this.nav.active || left < 0 || left > 2700000 || this.#called === v.start || this.alerts.current) return;
    this.#called = v.start;
    this.alerts.show('leave', `Départ à ${clock(v.start)}`, `Vers ${this.nameOf(v.to)}, arrivée vers ${clock(v.end)}`, { seconds: 60, act: 'Voir', run: () => this.emit('sheet', 'voyage') });
  }

  /** Départ du voyage préparé : chaque arrêt et chaque étape à la suite, puis l'arrivée. */
  embark() {
    const { voyage } = this, [first, next = null, ...rest] = voyage.queue;
    if (!first) return;
    if (voyage.ask.level !== null) this.garage.part = voyage.ask.level;
    this.places.remember(voyage.ask.to);
    voyage.ask.started = Date.now();
    this.emit('close');
    this.guide(first, next, rest);
  }

  #asking = Date.now() + 6500;
  /** La toute première fois, à l'arrêt : quelle est ta voiture ? */
  #askCar() {
    if (this.garage.known || this.demo || this.time < this.#asking || this.nav.active || this.gps.kmh > 3 || this.music || this.cards || document.body.classList.contains('sheeted') || store.get('garage.asked')) return;
    store.set('garage.asked', true);
    this.emit('sheet', 'garage', { first: true });
  }

  #cruising() {
    const p = this.nav.phase === 'guiding' ? this.nav.progress : null;
    // Hors de la route : la vue autoroute se ferme, pour laisser voir le tracé à rejoindre.
    const on = this.#straight.update({ now: this.time, kmh: this.gps.lost ? this.car.speed * 3.6 : this.gps.kmh, limit: this.limits.limit, distance: this.nav.astray ? 0 : p?.distance ?? null });
    if (this.trial && this.time > this.trial) this.trial = 0;
    this.cruise = (on && this.settings.cruise) || this.trial > 0;
  }

  /** Aperçu de la vue autoroute, depuis les réglages, même à l'arrêt. */
  tryCruise() {
    this.emit('close');
    this.music = this.cards = false;
    this.trial = Date.now() + 25000;
    this.cruise = true;
    this.touch();
  }

  /** Refermée du doigt : elle ne revient pas tout de suite. */
  leaveCruise() {
    this.trial = 0;
    this.#straight.dismiss();
    this.cruise = false;
    this.touch();
  }

  /** L'iPad ne se met jamais en veille tant que l'appli est à l'écran. Réglage coupé : seulement en route, et dix minutes après. */
  async #awake() {
    const want = this.settings.stay || ['waiting', 'computing', 'guiding'].includes(this.nav.phase) || this.demo || this.time - Math.max(this.#moved, this.#touched) < 600000;
    if (want === !!this.#lock || !navigator.wakeLock) return;
    if (!want) {
      this.#lock.release?.();
      this.#lock = null;
      return;
    }
    this.#lock = {};
    try {
      const lock = await navigator.wakeLock.request('screen');
      this.#lock = lock;
      this.awake = true;
      lock.addEventListener('release', () => { if (this.#lock === lock) this.#lock = null; });
    } catch {
      this.#lock = null; // économie d'énergie : nouvel essai dans une seconde
      this.awake = false;
    }
  }

  #light() {
    const { look } = this.settings;
    const night = look === 'night' || (look === 'auto' && isNight(this.here, this.time));
    const day = new Date(this.time).toDateString() + Math.round(this.here.lat) + Math.round(this.here.lon);
    if (day !== this.#sunDay) {
      this.#sunDay = day;
      this.sun = sunDay(this.here, this.time);
    }
    if (night === this.night && this.#quiet) return;
    this.#quiet = 1;
    this.night = night;
    this.emit('light', night);
    this.touch();
  }

  #moveTo(fix) {
    const { gps, nav, settings } = this;
    if (gps.moving) this.#moved = Date.now();
    this.#keep(fix);
    const { meters, seconds } = this.trip;
    this.trip.add(fix, gps.moving);
    if (!this.demo) this.garage.burn(this.trip.meters - meters, this.trip.seconds - seconds, this.weather.now?.temperature);
    this.limits.update(fix, gps.moving);
    this.#judge();
    nav.avoid = this.avoid;
    nav.speaks = settings.voice;
    nav.update(fix);
    const m = nav.snapped(fix);
    if (m) {
      this.car.follow(nav.route.line, m.along, fix);
    } else if (nav.phase !== 'guiding' || fix.accuracy <= 50 || this.car.along === null) {
      // Sans itinéraire, la voiture est posée sur la route où elle roule. Une position trop vague ne la sort pas de son trajet.
      const r = this.#roads.match(fix, this.around(fix));
      if (r) this.car.follow(r.line, r.along, fix, false); else this.car.move(fix);
    }
    if (this.wazeTrip && distance(this.wazeTrip, fix) < 120) this.wazeTrip = null;
    // Reparti sans fermer l'annonce d'arrivée : elle s'efface toute seule.
    if (nav.phase === 'arrived' && gps.kmh > 15 && this.#parked && distance(this.#parked, fix) > 150) {
      if (this.after) this.onward(); else nav.stop();
    }
  }

  /** Arrivé : le trajet en trois chiffres, puis l'écran revient à la carte au bout d'une minute. */
  #arrived() {
    const { leg, trip } = this, meters = leg ? trip.meters - leg.meters : 0, rolling = leg ? trip.seconds - leg.seconds : 0;
    this.recap = meters > 200 && rolling > 20 ? { meters, seconds: Math.max(60, (Date.now() - leg.time) / 1000), average: Math.round((meters / rolling) * 3.6), euros: this.fare({ meters, seconds: rolling })?.euros ?? null } : null;
    this.#parked = this.here;
    clearTimeout(this.#leaving);
    // Simple arrêt : la suite du trajet attend, même si l'iPad ferme l'appli entre-temps.
    if (this.after) store.set('going', { place: this.after, time: Date.now() });
    else this.#leaving = setTimeout(() => this.nav.phase === 'arrived' && this.nav.stop(), 60000);
  }

  #keep(fix) {
    if (this.demo || fix.accuracy > 60 || Date.now() - this.#saved < 10000) return;
    this.#saved = Date.now();
    store.set('last', { lat: +fix.lat.toFixed(6), lon: +fix.lon.toFixed(6), course: this.gps.heading });
  }

  /** Dépasse-t-on la limite, avec la marge choisie ? */
  #judge() {
    const { warn, beep } = this.settings, { limit } = this.limits, before = this.over;
    this.over = warn !== 'off' && isOver(this.gps.kmh, limit === null ? null : limit + +warn, before);
    if (this.over && !before && beep) this.chime.play();
  }

  // -------------------------------------------------------------- Perturbations

  #newRoute(route, again) {
    this.#grid = route ? new RouteGrid(route.line) : null;
    // Simple changement de route vers la même adresse : ce qui a déjà été dit n'est pas répété.
    if (this.nav.destination !== this.#goal) this.alerts.reset();
    this.#goal = this.nav.destination;
    this.scout.installed(route);
    if (route && !again) {
      // Trajet repris après une fermeture de l'appli : il garde son vrai départ.
      const old = this.#resumed, { meters, seconds } = this.trip;
      this.leg = old && old.meters <= meters && Date.now() - old.time < 43200000 ? old : { meters, seconds, time: Date.now() };
      this.#resumed = this.recap = null;
      if (!this.demo) store.set('leg', this.leg);
    }
    this.#place();
    this.emit('route', route);
    if (!route) {
      this.advice = null;
      this.#hush();
    } else if (!this.demo) this.#advise(route, again);
    // À l'arrêt, on montre d'abord tout le trajet. En roulant, la prochaine consigne passe avant le spectacle.
    if (route && !again && !this.#picked && this.gps.kmh < 15) this.emit('preview');
    if (route && !again && !this.#picked && !this.demo && route.line.length > 2500) this.#quote(route);
    if (route && !this.demo) this.traffic.update(this.here, { line: route.line, along: this.nav.progress?.along ?? 0, rush: true });
  }

  /** Au départ : ce que le trajet va coûter, et s'il faudra s'arrêter en route. */
  #quote(route) {
    const f = this.fare({ meters: route.line.length, seconds: route.time, paying: route.paying }), { garage } = this;
    if (!f) return;
    const left = garage.part === null ? null : garage.part * garage.full, short = left !== null && f.need > left - garage.full * RESERVE;
    const cost = `Environ ${money(f.euros)} ${garage.electric ? 'de recharge' : 'de carburant'}${f.tolls >= 0.5 ? ` et ${money(f.tolls)} de péage` : ''}`;
    this.say(short ? `${cost}. ${garage.electric ? 'Il faudra recharger' : 'Il faudra faire le plein'} en route` : cost, 7000);
  }

  #advising = 0;
  #reminded = null;
  /** Long trajet : cherche où faire le plein ou recharger, puis le propose. Le conducteur choisit. */
  async #advise(route, again = false) {
    const { garage, nav } = this, along = nav.progress?.along ?? 0, turn = ++this.#advising;
    if (!garage.known || garage.part === null || !this.settings.stops) {
      this.advice = null;
      return;
    }
    const before = again ? this.advice : null;
    // Simple changement de route : les mêmes stations sont recollées au nouveau tracé.
    if (before?.state === 'ready') {
      const list = before.list.flatMap((s) => { const m = route.line.match(s); return m && m.offset < 3500 && m.along > along + 500 ? [{ ...s, along: m.along }] : []; });
      if (list.length) {
        this.advice = { ...before, list };
        return;
      }
    }
    const need = this.demand(route, { along });
    let list = null;
    this.advice = { state: 'busy', list: [] };
    try {
      list = await findStops(need);
      if (list?.length && !need.electric) await Promise.race([nameStations(list), wait(3500)]).catch(() => {});
    } catch { list = []; }
    if (turn !== this.#advising || nav.route !== route) return;
    this.advice = list && { state: list.length ? 'ready' : 'none', list };
    if (list?.length) this.#propose(list[0], 25);
    this.touch();
  }

  #propose(s, seconds) {
    const { garage } = this, ahead = s.along - (this.nav.progress?.along ?? 0), name = garage.electric ? s.name : s.brand || s.city;
    this.#reminded = s.id;
    this.alerts.show(garage.electric ? 'charge' : 'fuel', `${garage.electric ? 'Recharge' : 'Plein'} dans ${written(ahead)}`, `${name} · ${decimal(s.price, garage.electric ? 2 : 3)} €${s.detour.seconds > 100 ? ` · détour ${duration(s.detour.seconds)}` : ''}`, {
      seconds, key: 'stop' + s.id + (ahead < 15000), act: 'Ajouter', run: () => this.addStop(s),
    });
  }

  /** Ajoute l'arrêt proposé : on y passe, puis le trajet reprend. */
  addStop(s) {
    this.advice = null;
    this.#hush();
    this.stopBy(stopPlace(s, this.garage.electric));
  }

  /** Le conseil affiché ne vaut plus : il s'en va. */
  #hush() { if (['fuel', 'charge'].includes(this.alerts.current?.kind)) this.alerts.dismiss(); }

  /** Niveau donné par le conducteur. En plein trajet, les arrêts conseillés en dépendent. */
  fill(part) {
    this.garage.part = part;
    if (this.nav.phase === 'guiding' && this.nav.route && !this.demo) this.#advise(this.nav.route);
  }

  /** L'arrêt conseillé approche et n'a pas été ajouté : un seul rappel, à temps pour sortir. */
  #remind() {
    const s = this.advice?.state === 'ready' ? this.advice.list[0] : null, p = this.nav.progress;
    if (!s || !p || this.alerts.current) return;
    const ahead = s.along - p.along;
    if (ahead < 1500) {
      // Dépassé : les suivants de la liste, sinon une nouvelle recherche.
      this.advice = { ...this.advice, list: this.advice.list.filter((x) => x.along - p.along > 1500).sort((a, b) => a.along - b.along) };
      if (!this.advice.list.length) this.#advise(this.nav.route);
    } else if (ahead < 14000 && this.#reminded !== s.id + 'near') {
      this.#propose(s, 30);
      this.#reminded = s.id + 'near';
    }
  }

  #place() {
    const { incidents } = this.traffic, { route } = this.nav;
    if (this.demo) this.hazards = this.demo.hazards;
    else if (route) this.hazards = placeOnRoute(incidents, route.line, this.#grid);
    else this.hazards = aheadOnRoad(incidents, this.here, this.gps.moving ? this.gps.heading : null, this.limits.road);
    this.emit('hazards', this.hazards);
    if (this.demo) return;
    if (route) this.scout.nudge(this.hazards, this.nav.progress?.along ?? 0);
    this.#bypass();
  }

  /** Route barrée sur le trajet : on en cherche une autre tout de suite. */
  async #bypass() {
    if (!this.settings.reroute || !this.nav.route) return;
    const along = this.nav.progress?.along ?? 0;
    const shut = this.hazards.find((h) => h.kind === 'closed' && h.start > along + 40 && !this.#avoided.has(h.id));
    if (!shut || this.demo) return;
    this.#tried = Date.now();
    this.#avoided.add(shut.id);
    const { ok, failed } = await this.nav.detour(this.#points(shut));
    // Personne n'a répondu : elle est toujours devant, on redemandera dans quelques secondes.
    if (failed) this.#avoided.delete(shut.id);
    if (ok) this.alerts.show('closed', 'Route barrée évitée', shut.road ?? shut.from ?? '', { seconds: 9, say: 'Route barrée devant. Nouvel itinéraire.', key: shut.id });
  }

  #points(h) {
    const { line } = this.nav.route, a = h.start, b = Math.max(h.end, h.start + 1);
    return [0.2, 0.5, 0.8].map((t) => line.position(a + (b - a) * t));
  }

  #dodging = false;
  /** « Éviter » : on ne change de route que si elle fait vraiment gagner du temps. */
  async dodge(h) {
    const now = this.#plain;
    if (!h || !now || this.#dodging) return;
    this.#dodging = true;
    this.say('Recherche d’un autre chemin…', 12000);
    const better = (route) => {
      const other = route.time + delayAhead(placeOnRoute(this.traffic.incidents, route.line), 0);
      return h.kind === 'closed' || other < now.seconds - 45 ? now.seconds - other : null;
    };
    const { ok, gain, failed } = await this.nav.detour(this.#points(h), better);
    this.#dodging = false;
    if (failed) {
      this.say('Pas de réponse : reste sur ta route, et réessaie dans un instant');
      return;
    }
    // Une autre alerte a pu prendre la place pendant la recherche.
    if (this.alerts.current?.hazard?.id === h.id) this.alerts.dismiss();
    if (ok) {
      const text = gain > 50 ? `Nouvel itinéraire : ${duration(gain)} de moins` : 'Nouvel itinéraire';
      this.say(text);
      if (this.settings.voice) this.voice.say(text, { parts: gained(gain) });
    } else this.say('Pas mieux ailleurs : reste sur ta route');
  }

  /** Moment du dernier essai pour contourner une route barrée. */
  #tried = 0;
  #planning = 0;
  /** Un choix « Éviter » attend une réponse pour être appliqué, et l'heure du prochain essai. */
  #due = false;
  #retry = 0;

  /** Péages, autoroutes ou ferries : le choix a changé pendant un trajet. Plusieurs boutons touchés de suite ne font qu'une demande. */
  #replan() {
    this.nav.avoid = this.avoid;
    clearTimeout(this.#planning);
    if (!this.demo && ['computing', 'failed', 'guiding'].includes(this.nav.phase)) this.#planning = setTimeout(() => this.#renew(), 600);
  }

  /** La route est refaite avec les nouveaux choix, tout de suite. L'ancienne reste à l'écran tant que l'autre n'est pas là. */
  async #renew() {
    const { nav } = this, to = nav.destination, before = this.#plain?.seconds ?? 0;
    this.#due = false;
    if (nav.phase === 'computing' || nav.phase === 'failed') {
      this.guide(to, this.after, this.later);
      return;
    }
    if (nav.phase !== 'guiding') return;
    if (this.after) this.#ahead([to, this.after, ...this.later]);
    const { ok, failed } = await nav.renew();
    if (nav.destination !== to || nav.phase !== 'guiding') return;
    if (ok) {
      const gap = (this.#plain?.seconds ?? before) - before, min = Math.abs(gap) < 60 ? 'même durée' : `${duration(Math.abs(gap))} de ${gap > 0 ? 'plus' : 'moins'}`;
      this.say(`${this.avoid.tolls && nav.route.tolls ? 'Pas de route sans péage vers cette adresse' : 'Itinéraire refait'} : ${min}`, 6000);
    } else if (failed) {
      this.#due = true;
      this.#retry = Date.now() + 20000;
      this.say(link.up ? 'Pas de réponse : ta route change dès que possible' : 'Pas de réseau : ta route changera dès qu’il revient');
    }
  }

  /**
   * Les routes possibles d'ici à l'arrivée : { route, seconds, delay, meters, tolls, fare, now }. `now` : celle que tu suis.
   * Rejette si personne ne répond.
   */
  async ways() {
    const { nav } = this, found = await nav.choices(), { route: mine, progress: p } = nav, a = this.#plain;
    if (!mine || !p || !a) return [];
    const list = found.map((route) => this.#weigh(route));
    // La tienne est souvent dans la liste : même longueur à peu près, et posée sur le tracé que tu suis.
    const same = list.find((w) => Math.abs(w.meters - p.remaining) < Math.max(250, p.remaining * 0.03) && Array.from({ length: 20 }, (_, i) => mine.line.match(w.route.line.position((w.meters * (i + 1)) / 20))).every((m) => m && m.offset < 60));
    if (same) Object.assign(same, { now: true, route: mine });
    else list.unshift({ route: mine, delay: a.delay, meters: p.remaining, seconds: a.seconds, tolls: mine.tolls, fare: this.fare({ meters: p.remaining, seconds: p.seconds, paying: mine.paying * (p.remaining / Math.max(1, mine.line.length)) }), now: true });
    const few = list.slice(0, 4);
    await Promise.race([this.#timed(few, p.along), wait(5000)]);
    return few;
  }

  /** Une route, avec ce qui aide à la choisir. */
  #weigh(route) {
    const delay = delayAhead(placeOnRoute(this.traffic.incidents, route.line), 0), meters = route.line.length;
    return { route, delay, meters, seconds: route.time + delay, tolls: route.tolls, fare: this.fare({ meters, seconds: route.time, paying: route.paying }), now: false };
  }

  /**
   * Les routes possibles vers un lieu, avant de partir : les plus rapides, puis une sans péage et une sans autoroute quand elles manquent.
   * `show(liste, reste)` à chaque fois qu'on en sait plus ; `reste` : ce qu'on cherche encore. Rejette si personne ne répond.
   */
  async options(to, show) {
    const from = this.here, { avoid } = this, list = [], more = [];
    const add = (routes) => {
      for (const r of routes) if (r && list.length < 4 && !list.some((w) => alike(w.route, r))) list.push(this.#weigh(r));
      list.sort((a, b) => a.seconds - b.seconds);
    };
    try {
      add(await findRoutes(from, to, { avoid }));
    } catch (e) {
      if (!noWay(e)) throw e;
    }
    if (list.length && !avoid.tolls && list.every((w) => w.tolls)) more.push(['sans péage', { ...avoid, tolls: true }]);
    if (list.length && !avoid.highways && list.length + more.length < 3 && list[0].meters < 300000 && list.every((w) => w.route.via.some((r) => /^A\d/.test(r)))) more.push(['sans autoroute', { ...avoid, highways: true }]);
    show([...list], more[0]?.[0] ?? null);
    for (let i = 0; i < more.length; i++) {
      add([await findRoute(from, to, { avoid: more[i][1] }).catch(() => null)]);
      show([...list], more[i + 1]?.[0] ?? null);
    }
    // Puis les mêmes, avec le trafic du moment.
    if (await this.#timed(list)) show([...list], null);
  }

  #spot = { to: null, state: 'done', place: null };
  /** Un parking tout près de l'arrivée : cherché à l'avance, proposé une fois. Jamais vers une adresse enregistrée, tu sais déjà où te garer. */
  async #parking() {
    const { nav, alerts, places } = this, p = nav.phase === 'guiding' ? nav.progress : null, to = nav.destination, s = this.#spot;
    if (!p || this.demo || this.after || !this.settings.tips) return;
    if (s.to !== to) Object.assign(s, { to, state: to.refill || to.kind === 'parking' || places.at(to) ? 'done' : 'idle', place: null });
    if (s.state === 'idle' && p.remaining < 4000 && link.up) {
      s.state = p.remaining > 600 ? 'busy' : 'done';
      if (s.state === 'done') return;
      const list = await findNearby('parking', { here: this.here, goal: to }).catch(() => []);
      if (s.to !== to) return;
      s.place = list.find((x) => x.now?.open !== false && x.away < 450) ?? null;
      s.state = s.place ? 'ready' : 'done';
    } else if (s.state === 'ready' && p.remaining < 1500 && !alerts.current && !document.body.classList.contains('sheeted')) {
      const { place } = s;
      s.state = 'done';
      alerts.show('parking', place.away < 60 ? 'Parking à l’arrivée' : `Parking à ${written(place.away)} de l’arrivée`, [place.bare ? '' : place.name, place.about].filter(Boolean).join(' · '), {
        seconds: 18, hold: 8, key: 'park' + place.osm, act: 'Y aller', run: () => this.park(place), no: () => {}, say: 'Un parking est tout près de votre arrivée.', parts: ['parking'],
      });
    }
  }

  /** Deux heures de route : la prochaine aire de repos, si on en trouve une sur le trajet. Boutique fermée ou non, on peut s'y garer. */
  async #breather(driven) {
    const { nav } = this, { route } = nav, p = nav.phase === 'guiding' && !this.demo && this.settings.tips && link.up ? nav.progress : null;
    let area = null;
    if (p) {
      const list = await Promise.race([findNearby('rest', { here: this.here, route: { line: route.line, along: p.along, fast: this.gps.kmh > 85 } }), wait(9000).then(() => [])]).catch(() => []);
      if (nav.route === route) area = list.find((a) => a.along - nav.progress.along > 1500) ?? null;
      if (area) area = { ...area, away: area.along - nav.progress.along };
    }
    this.alerts.tired(driven, area, () => this.stopBy(area));
  }

  /** Se garer près de l'arrivée : le parking devient l'arrivée. La suite d'un voyage à étapes ne change pas. */
  park(place) {
    const { nav, after, later } = this, to = nav.destination;
    if (this.demo || !to || nav.phase !== 'guiding') {
      this.go(place);
      return;
    }
    this.emit('close');
    this.guide(place, after, later);
    this.say(`Tu te gares à ${written(distance(place, to))} de ${this.nameOf(to)}`, 6000);
  }

  /** « Je suis en route. » : le message à envoyer, sans aucune adresse. */
  get news() {
    const { arrival: a, after, later, tail } = this, more = !after ? 0 : tail.length > later.length ? tail.at(-1) : null;
    if (!a || more === null) return null;
    return `Je suis en route. J’arrive vers ${clock(this.time + (a.seconds + more) * 1000)}, dans ${duration(a.seconds + more)} environ.`;
  }

  #warn() {
    const { settings: s, nav, gps, time } = this;
    if (!nav.route && !this.demo) this.#place();
    this.alerts.update({
      now: time, along: nav.progress?.along ?? 0, speed: gps.lost ? 0 : gps.kmh / 3.6, hazards: this.hazards,
      weather: this.demo ? null : this.weather.now, driven: this.trip.seconds, allow: (family) => s[family] !== false, speaks: s.voice && s.alertVoice,
      rest: (driven) => this.#breather(driven),
    });
  }

  #changed(key) {
    if (key === 'adjust') this.gps.adjust = +this.settings.adjust;
    if (key === 'speech' || key === 'narrator' || key === 'loud') this.#speech();
    if (key === 'sensors' && this.settings.sensors) this.tilt.ask();
    if (key === 'warn') this.#judge();
    if (key === 'look') this.#light();
    if (key === 'fuel' || key === 'engine' || key === 'power') this.refuel();
    if (key.startsWith('avoid')) this.#replan();
    if (key === 'voice') {
      this.nav.speaks = this.settings.voice;
      if (!this.settings.voice) this.voice.stop();
    }
    if (key === 'player' || key === 'hush') this.#players();
    if (key === 'through') retune();
    this.touch();
  }

  // -------------------------------------------------------------- Actions

  /** Un lieu est choisi. À l'arrêt, on montre d'abord les routes possibles et leur prix. En roulant, on part tout de suite. */
  go(place) {
    this.places.remember(place);
    if (this.settings.guidance === 'waze') {
      this.emit('close');
      this.openWaze(place);
    } else if (this.settings.choose && !this.demo && this.gps.fix && this.gps.kmh < 6 && link.up) this.emit('sheet', 'ways', { to: place });
    else this.depart(place);
  }

  /** Départ, sur la route choisie s'il y en a une. */
  depart(place, route = null) {
    this.emit('close');
    this.guide(place, null, [], route);
  }

  /** La voix du GPS, d'un toucher. Le choix est gardé : un nouveau trajet ne la remet pas. */
  mute() {
    const { settings } = this;
    settings.voice = !settings.voice;
    this.say(settings.voice ? 'La voix te guide à nouveau' : 'Voix coupée. Elle le reste pour les prochains trajets', 4500);
  }

  /** Route prise dans la liste avant de partir : elle vient d'être montrée, avec son prix. */
  #picked = false;

  /** Guidage dans Opel Dash : la carte porte le tracé. `route` : déjà choisie, rien à recalculer. */
  guide(place, after = null, later = [], route = null) {
    if (this.demo) this.emit('stopDemo');
    this.wazeTrip = null;
    this.after = after;
    this.later = after ? later : [];
    if (after) store.set('after', after); else store.remove('after');
    if (this.later.length) store.set('later', this.later); else store.remove('later');
    this.#ahead([place, ...(after ? [after, ...this.later] : [])]);
    this.#avoided.clear();
    this.#due = false;
    clearTimeout(this.#planning);
    this.nav.avoid = this.avoid;
    this.nav.speaks = this.settings.voice;
    this.#picked = !!route && !!this.gps.fix;
    if (route) route.chosen = true;
    if (this.#picked) this.nav.begin(place, this.gps.fix, route); else this.nav.start(place, this.gps.fix);
    this.#picked = false;
    this.emit('recenter');
  }

  #heads = 0;
  /** Temps de route entre les étapes qui suivent, arrêts compris : pour annoncer l'heure d'arrivée finale. */
  async #ahead(list) {
    const turn = ++this.#heads;
    let sum = 0;
    this.tail = [];
    for (let i = 1; i < list.length; i++) {
      const s = await travelTime(list[i - 1], list[i], this.avoid).catch(() => null);
      if (turn !== this.#heads || s === null) return;
      sum += s + (list[i - 1].stay ?? list[i - 1].minutes ?? (list[i - 1].refill ? 6 : 0)) * 60;
      this.tail = [...this.tail, sum];
    }
    this.touch();
  }

  /** Comment tu appelles ce lieu : « Maison » plutôt que son numéro de rue. */
  nameOf(place) { return called((place && this.places.at(place)) ?? place); }

  goTo(id) {
    const p = this.places.find(id);
    if (p) this.go(p); else this.emit('ask', id);
  }

  /** Arrêt en route : on y passe d'abord, puis le trajet reprend comme prévu. */
  stopBy(place) {
    const to = this.nav.destination, rest = this.after ? [this.after, ...this.later] : [];
    if (this.demo || !to || this.nav.phase !== 'guiding') {
      this.go(place);
      return;
    }
    if (!place.refill) this.places.remember(place);
    this.emit('close');
    this.guide(place, to, rest);
    this.say(`Arrêt ajouté. Ensuite : ${this.nameOf(to)}`);
  }

  /** L'arrêt est fini : on reprend la route prévue. `skip` : on n'y est pas allé. */
  onward(skip = false) {
    if (!this.after) return;
    const { refill } = this.nav.destination ?? {}, [next = null, ...rest] = this.later;
    // Plein ou recharge faits : la voiture repart avec ce qui était prévu.
    if (refill && !skip) this.garage.part = Math.max(refill, this.garage.part ?? 0);
    this.guide(this.after, next, rest);
  }

  /** Ouvre l'appli Waze ; si l'iPad ne l'ouvre pas, on propose une autre porte. */
  openWaze(place = this.wazeTrip) {
    if (!place) return;
    this.wazeTrip = place;
    this.touch();
    location.href = wazeApp(place);
    setTimeout(() => {
      if (!document.hidden && document.hasFocus()) this.emit('noWaze', place);
    }, 2000);
  }

  stopGuidance() {
    this.wazeTrip = this.after = this.advice = null;
    this.later = [];
    store.remove('after');
    store.remove('later');
    if (this.demo) this.emit('stopDemo');
    this.nav.stop();
    this.touch();
  }

  /** Les widgets s'ouvrent d'un toucher sur la vitesse et se referment tout seuls au bout de 15 secondes. */
  toggleCards(on = !this.cards) {
    this.cards = on;
    if (on && this.single) this.music = false;
    this.#cardsUntil = Date.now() + 15000;
    this.tilt.watched = on && this.settings.widgets.includes('tilt');
    if (on) {
      if (this.tilt.watched) this.tilt.ask();
      this.refuel();
    }
    this.touch();
  }

  /** Vrai en hauteur : widgets ou console musique, pas les deux. */
  single = false;

  toggleMusic(on = !this.music) {
    this.music = on;
    if (on && this.single) this.cards = false;
    this.touch();
  }

  nextGauge(step) {
    const all = Object.keys(GAUGES), i = all.indexOf(this.settings.gauge);
    this.settings.gauge = all[(i + step + all.length) % all.length];
    return this.settings.gauge;
  }

  say(text, ms = 4500) {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.touch();
    }, ms);
    this.touch();
  }
}
