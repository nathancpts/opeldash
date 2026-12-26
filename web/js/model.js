// Cœur de l'appli : relie le GPS, les cartes, le guidage, la musique et les réglages.
import { Emitter, store } from './base.js';
import { distance } from './geo.js';
import { GAUGES } from './draw.js';
import { LocationService } from './location.js';
import { LyricsService } from './lyrics.js';
import { CarMotion } from './motion.js';
import { Navigator } from './navigator.js';
import { PlaceStore, SLOTS, wazeApp } from './places.js';
import { travelTime } from './route.js';
import { FUELS, FuelService, LimitService, WeatherService } from './services.js';
import { SpotifyService } from './spotify.js';
import { PARIS, isNight, sunDay } from './sun.js';
import { TiltService } from './tilt.js';
import { TripMeter } from './trip.js';
import { Voice } from './voice.js';

/** Réglages : [valeur de départ, valeurs possibles]. Enregistrés dès qu'ils changent. */
const SETTINGS = {
  map: ['waze', ['waze', 'relief']],
  guidance: ['waze', ['waze', 'opel']],
  look: ['auto', ['auto', 'day', 'night']],
  gauge: ['arc', Object.keys(GAUGES)],
  fuel: ['e10', Object.keys(FUELS)],
  avoidTolls: [false, [false, true]],
  voice: [true, [false, true]],
  driver: ['', null],
};

export class Settings extends Emitter {
  constructor() {
    super();
    for (const [key, [first, all]] of Object.entries(SETTINGS)) {
      let value = store.get('set.' + key, first);
      if (all ? !all.includes(value) : typeof value !== 'string') value = first;
      Object.defineProperty(this, key, {
        enumerable: true,
        get: () => value,
        set: (v) => {
          if (v === value || (all && !all.includes(v))) return;
          value = v;
          store.set('set.' + key, v);
          this.emit('change', key);
        },
      });
    }
  }
}

/** Dépassement, avec une petite marge pour que l'alerte ne clignote pas quand on roule pile à la limite. */
export const isOver = (kmh, limit, was) => limit !== null && kmh > limit + (was ? 0 : 1);

/** Temps de trajet vers Maison et Travail, affichés sous les boutons (sans les bouchons). */
class Eta extends Emitter {
  home = null;
  work = null;
  #last = {};
  #busy = false;

  async update(from, places, avoidTolls) {
    if (this.#busy) return;
    for (const slot of Object.keys(SLOTS)) {
      const to = places[slot], l = this.#last[slot];
      if (!to) {
        this[slot] = null;
        continue;
      }
      if (l && l.to === to) {
        const age = Date.now() - l.time;
        if (age < 90000 || (age < 600000 && distance(l.from, from) < 2500)) continue;
      }
      this.#last[slot] = { from: { lat: from.lat, lon: from.lon }, to, time: Date.now() };
      this.#busy = true;
      this[slot] = await travelTime(from, to, avoidTolls).catch(() => this[slot]);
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
  places = new PlaceStore();
  eta = new Eta();
  voice = new Voice();
  nav = new Navigator(this.voice);
  spotify = new SpotifyService();
  lyrics = new LyricsService();

  time = Date.now();
  night = true;
  sun = sunDay(PARIS);
  over = false;
  /** Cartes de données ouvertes, panneau musique ouvert, carte qui suit la voiture. */
  cards = false;
  music = false;
  following = true;
  notice = null;
  /** Destination en cours dans Waze, pour y revenir d'un toucher. */
  wazeTrip = null;
  demo = false;

  #rough = null;
  #saved = 0;
  #moved = Date.now();
  #touched = Date.now();
  #lock = null;
  #timer = 0;
  #quiet = 0;
  #sunDay = '';

  constructor() {
    super();
    // La carte s'ouvre là où la voiture était garée, sans attendre le GPS.
    const p = store.get('last');
    if (p) {
      this.#rough = p;
      this.car.move({ lat: p.lat, lon: p.lon, speed: 0, course: p.course ?? null, accuracy: 30, altitude: null, time: Date.now() });
    }
    const touch = () => this.touch();
    this.gps.on('fix', (f) => this.#moveTo(f)).on('change access', touch);
    this.gps.on('rough', (c) => {
      this.#rough = c;
      this.car.move({ ...c, speed: 0, course: null, accuracy: 900, altitude: null, time: Date.now() });
    });
    this.limits.on('change', touch);
    this.weather.on('change', touch);
    this.fuel.on('change', touch);
    this.places.on('change', touch);
    this.eta.on('change', touch);
    this.nav.on('change progress', touch).on('route', (r) => this.emit('route', r));
    this.nav.on('change', () => {
      if (!this.nav.route) this.emit('route', null);
    });
    this.spotify.on('track', () => this.lyrics.load(this.spotify.demo ? null : this.spotify.track)).on('link track state', touch);
    this.spotify.on('say', (t) => this.say(t));
    this.lyrics.on('change', touch);
    this.settings.on('change', (key) => this.#changed(key));
    this.#light();
  }

  /** Position actuelle, sinon la dernière connue. */
  get here() { return this.gps.fix ?? this.#rough ?? PARIS; }

  /** Pendant un guidage dans Opel Dash, c'est toujours la 3D qui s'affiche : elle porte le tracé. */
  get map() { return this.nav.active ? 'relief' : this.settings.map; }

  /** Prévient l'affichage qu'il y a du nouveau. */
  touch() { this.emit('refresh'); }

  start() {
    this.gps.start();
    this.resume();
    addEventListener('pointerdown', () => {
      this.#touched = Date.now();
      this.voice.unlock();
    }, { passive: true });
    document.addEventListener('visibilitychange', () => (document.hidden ? this.#pause() : this.resume()));
    addEventListener('pagehide', () => this.#pause());
    const back = Navigator.pending();
    if (back && this.settings.guidance === 'opel') {
      // L'iPad avait fermé l'appli en plein trajet : le guidage reprend dès la première position.
      const go = (f) => {
        if (go.done || !f) return;
        go.done = true;
        this.nav.avoidTolls = this.settings.avoidTolls;
        this.nav.speaks = this.settings.voice;
        this.nav.start(back, f);
      };
      this.gps.on('fix', go);
    }
  }

  resume() {
    this.time = Date.now();
    this.#touched = Date.now();
    if (!this.demo) this.gps.restart();
    this.spotify.returned();
    if (this.cards) this.tilt.start();
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.#tick(), 1000);
    this.#tick();
  }

  #pause() {
    clearInterval(this.#timer);
    this.trip.save();
    this.tilt.stop();
    this.#lock = null; // l'iPad rend l'écran tout seul
  }

  #tick() {
    this.time = Date.now();
    this.#light();
    this.gps.check(this.time);
    if (this.gps.fix) {
      this.weather.update(this.here);
      this.fuel.update(this.here, this.settings.fuel);
      if (!this.nav.active && !this.demo) this.eta.update(this.here, this.places, this.settings.avoidTolls);
    }
    this.spotify.tick(this.music);
    this.#awake();
    this.touch();
  }

  /** L'écran reste allumé en roulant, pendant un guidage, et dix minutes après le dernier mouvement ou toucher. */
  async #awake() {
    const want = this.nav.active || this.demo || this.time - Math.max(this.#moved, this.#touched) < 600000;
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
      lock.addEventListener('release', () => { if (this.#lock === lock) this.#lock = null; });
    } catch {
      this.#lock = null; // économie d'énergie : nouvel essai dans une seconde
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
    this.trip.add(fix, gps.moving);
    this.limits.update(fix, gps.moving);
    this.over = isOver(gps.kmh, this.limits.limit, this.over);
    nav.avoidTolls = settings.avoidTolls;
    nav.speaks = settings.voice;
    nav.update(fix);
    const m = nav.snapped(fix);
    if (m) this.car.follow(nav.route.line, m.along, fix.speed, fix.time); else this.car.move(fix);
    if (this.wazeTrip && distance(this.wazeTrip, fix) < 120) this.wazeTrip = null;
  }

  #keep(fix) {
    if (this.demo || fix.accuracy > 60 || Date.now() - this.#saved < 10000) return;
    this.#saved = Date.now();
    store.set('last', { lat: +fix.lat.toFixed(6), lon: +fix.lon.toFixed(6), course: this.gps.heading });
  }

  #changed(key) {
    if (key === 'look') this.#light();
    if (key === 'fuel') this.fuel.update(this.here, this.settings.fuel);
    if (key === 'voice' && !this.settings.voice) this.voice.stop();
    this.touch();
  }

  // -------------------------------------------------------------- Actions

  go(place) {
    this.places.remember(place);
    this.emit('close');
    if (this.settings.guidance === 'waze') {
      this.openWaze(place);
      return;
    }
    this.guide(place);
  }

  /** Guidage dans Opel Dash : la carte 3D porte le tracé. */
  guide(place) {
    this.wazeTrip = null;
    this.nav.avoidTolls = this.settings.avoidTolls;
    this.nav.speaks = this.settings.voice;
    this.nav.start(place, this.gps.fix);
    this.emit('recenter');
  }

  goTo(slot) {
    const p = this.places[slot];
    if (p) this.go(p); else this.emit('ask', slot);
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
    this.wazeTrip = null;
    if (this.demo) this.emit('stopDemo');
    this.nav.stop();
    this.touch();
  }

  toggleCards(on = !this.cards) {
    this.cards = on;
    if (on) {
      this.tilt.ask();
      this.tilt.start();
      this.fuel.update(this.here, this.settings.fuel);
    } else {
      this.tilt.stop();
    }
    this.touch();
  }

  toggleMusic(on = !this.music) {
    this.music = on;
    this.touch();
  }

  nextGauge(step) {
    const all = Object.keys(GAUGES), i = all.indexOf(this.settings.gauge);
    this.settings.gauge = all[(i + step + all.length) % all.length];
    return this.settings.gauge;
  }

  say(text) {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.touch();
    }, 4500);
    this.touch();
  }
}
