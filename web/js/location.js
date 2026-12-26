// GPS de l'iPad : position, vitesse affichée et direction.
import { Emitter } from './base.js';
import { distance } from './geo.js';
import { SpeedFilter } from './speed.js';

/** Une position fiable : { lat, lon, speed (m/s), course (degrés ou null), accuracy, altitude, time }. */
export class LocationService extends Emitter {
  /** unknown, granted, denied, coarse (position approximative seulement). */
  access = 'unknown';
  fix = null;
  /** Vitesse affichée, calculée plusieurs fois par seconde. Reste à 0 à l'arrêt : le bruit du GPS n'est jamais affiché. */
  kmh = 0;
  /** Écart choisi dans les réglages, en %, pour coller au compteur de la voiture. 0 = vitesse réelle. */
  adjust = 0;
  /** good, fair (GPS imprécis), none. */
  quality = 'none';
  moving = false;
  /** Plus de GPS alors que la voiture roulait (tunnel) : la vitesse affichée ne serait plus la bonne. */
  lost = false;
  /** Dernière direction connue, gardée à l'arrêt où le GPS n'en donne plus. */
  heading = null;

  #filter = new SpeedFilter();
  #watch = null;
  #heard = 0;
  #started = 0;
  #blind = 0;
  #roughSince = 0;
  #source;

  /** `source` remplace le GPS pendant une démonstration ou un test. */
  constructor(source = globalThis.navigator?.geolocation) {
    super();
    this.#source = source;
  }

  use(source) {
    this.stop();
    this.#source = source;
    this.#filter = new SpeedFilter();
    this.fix = null;
    this.quality = 'none';
    this.kmh = 0;
    this.moving = this.lost = false;
    this.start();
    this.emit('change');
  }

  start() {
    if (this.#watch !== null || !this.#source) return;
    this.#started = this.#heard = Date.now();
    this.#watch = this.#source.watchPosition(
      (p) => this.ingest(p),
      (e) => this.#failed(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 27000 },
    );
  }

  stop() {
    if (this.#watch !== null) this.#source.clearWatch(this.#watch);
    this.#watch = null;
  }

  restart() {
    this.stop();
    this.start();
  }

  /** Accéléromètre de l'iPad, sans la pesanteur. */
  motion(x, y, z) { this.#filter.motion(x, y, z, Date.now()); }
  turned() { this.#filter.turned(); }
  /** Vrai quand l'accéléromètre complète le GPS. */
  get sharp() { return !!this.#filter.forward.axis; }

  /** Vitesse réelle de l'instant, en m/s. */
  get pace() { return this.#filter.at(Date.now()); }

  /** Vitesse de l'instant, à appeler souvent. Prévient quand le nombre affiché change. */
  live(now = Date.now()) {
    if (this.lost) return;
    const v = this.#filter.at(now) * 3.6 * (1 + this.adjust / 100);
    // Le nombre ne danse pas entre 49 et 50 quand on roule entre les deux.
    if (Math.abs(v - this.kmh) < 0.62 && !(v === 0 && this.kmh > 0)) return;
    this.kmh = Math.round(v);
    this.emit('speed', this.kmh);
  }

  /** Appelé chaque seconde : signal perdu, ou GPS que l'iPad a endormi. */
  check(now = Date.now()) {
    const age = this.fix ? now - this.fix.time : Infinity, quality = age > 4000 ? 'none' : this.fix.accuracy <= 25 ? 'good' : 'fair';
    if (quality !== this.quality) {
      this.quality = quality;
      this.emit('change');
    }
    const gone = this.moving && age > 6000;
    if (gone !== this.lost) {
      this.lost = gone;
      this.emit('change');
    }
    if (this.access === 'granted' && this.#watch !== null && now - this.#heard > 12000 && now - this.#started > 15000) this.restart();
  }

  #failed(e) {
    if (e.code !== 1) return; // tunnel, parking : le GPS revient tout seul
    this.stop();
    this.#setAccess('denied');
  }

  #setAccess(value) {
    if (this.access === value) return;
    this.access = value;
    this.emit('access', value);
    this.emit('change');
  }

  ingest(p) {
    const now = Date.now(), c = p.coords;
    this.#heard = now;
    if (!(c.accuracy >= 0) || now - p.timestamp > 10000) return;
    if (c.accuracy > 800) {
      // Au démarrage le GPS se cherche : on ne parle de position approximative que si ça dure.
      this.#roughSince ||= now;
      if (!this.fix) this.emit('rough', { lat: c.latitude, lon: c.longitude });
      if (now - this.#roughSince > 14000) this.#setAccess('coarse');
      return;
    }
    this.#roughSince = 0;
    this.#setAccess('granted');
    if (c.accuracy > 100) {
      if (!this.fix) this.emit('rough', { lat: c.latitude, lon: c.longitude });
      return;
    }

    const here = { lat: c.latitude, lon: c.longitude };
    let raw = Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null;
    if (raw === null) raw = this.#guess(here, c.accuracy, p.timestamp);
    if (raw === null && this.moving) {
      // La puce ne sait plus à quelle vitesse on roule : on garde la dernière valeur trois secondes, pas plus.
      this.#blind ||= now;
      if (now - this.#blind > 3000) {
        if (!this.lost) {
          this.lost = true;
          this.emit('change');
        }
        return;
      }
      raw = this.#filter.speed;
    } else {
      this.#blind = 0;
    }

    this.#filter.add(raw ?? 0, c.accuracy, p.timestamp);
    const f = this.#filter;
    const course = Number.isFinite(c.heading) && c.heading >= 0 && f.moving && f.speed > 1.5 ? c.heading : null;
    if (course !== null) this.heading = course;
    this.moving = f.moving;
    this.lost = false;
    this.quality = c.accuracy <= 25 ? 'good' : 'fair';
    this.fix = {
      ...here,
      speed: f.moving ? f.speed : 0,
      course,
      accuracy: c.accuracy,
      altitude: Number.isFinite(c.altitude) ? c.altitude : null,
      time: p.timestamp,
    };
    this.live(now);
    this.emit('fix', this.fix);
    this.emit('change');
  }

  /** Appareil sans mesure de vitesse : elle se déduit du chemin parcouru, si l'écart dépasse le bruit du GPS. */
  #guess(here, accuracy, time) {
    const last = this.fix;
    if (!last || accuracy > 20) return null;
    const dt = (time - last.time) / 1000, d = distance(last, here);
    if (dt < 0.5 || dt > 5) return null;
    return d > Math.max(4, accuracy * 0.6) ? d / dt : 0;
  }
}
