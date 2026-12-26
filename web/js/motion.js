// Mouvement continu de la voiture entre deux positions GPS (une par seconde seulement).
// La position est prolongée à la vitesse réelle, et l'écart avec chaque nouvelle mesure est absorbé en douceur :
// la voiture glisse sur la carte au lieu de sauter, sans retard.
import { clamp, delta, distance, normalize, offset } from './geo.js';

const seconds = () => performance.now() / 1000;

export class CarMotion {
  /** Position affichée. */
  here = null;
  course = 0;
  speed = 0;
  /** Distance sur l'itinéraire, quand la voiture est accrochée au tracé. */
  along = null;

  #base = null;
  #time = 0;
  #line = null;
  #from = 0;
  #aim = 0;
  #hasCourse = false;
  #error = { lat: 0, lon: 0, course: 0, along: 0 };
  #step = 0;

  move(fix) {
    // À l'arrêt, le point ne se promène pas avec les petits écarts du GPS.
    if (fix.speed === 0 && this.speed === 0 && this.#base && !this.#line
      && distance(this.#base, fix) < Math.max(12, fix.accuracy * 0.8)) return;
    const t = this.#clock(fix.time);
    this.#change(() => {
      this.#line = null;
      this.#base = { lat: fix.lat, lon: fix.lon };
      this.#time = t;
      this.speed = fix.speed;
      if (fix.course !== null) {
        this.#aim = fix.course;
        this.#hasCourse = true;
      }
    });
  }

  follow(line, along, speed, time) {
    const t = this.#clock(time);
    this.#change(() => {
      this.#line = line;
      this.#from = along;
      this.#base = line.position(along);
      this.#time = t;
      this.speed = speed;
      this.#hasCourse = true;
    });
  }

  /** À appeler à chaque image. */
  step(now = seconds()) {
    if (!this.#base) return;
    const dt = this.#step === 0 ? 0 : clamp(now - this.#step, 0, 0.25);
    this.#step = now;
    const e = this.#error, k = Math.exp(-dt / 0.42);
    e.lat *= k;
    e.lon *= k;
    e.along *= k;
    e.course *= Math.exp(-dt / 0.5);
    const p = this.#predict(now);
    this.here = { lat: p.lat + e.lat, lon: p.lon + e.lon };
    this.course = normalize(p.course + e.course);
    this.along = p.along === null ? null : Math.max(0, p.along + e.along);
  }

  #predict(now) {
    // Sans nouvelle position depuis 3 s (tunnel), on n'invente pas la suite.
    const ahead = this.speed * clamp(now - this.#time, 0, 3);
    if (this.#line) {
      const p = this.#line.position(this.#from + ahead);
      return { lat: p.lat, lon: p.lon, course: p.bearing, along: this.#from + ahead };
    }
    const p = ahead > 0 ? offset(this.#base, ahead, this.#aim) : this.#base;
    return { lat: p.lat, lon: p.lon, course: this.#aim, along: null };
  }

  #change(update) {
    const now = this.#step === 0 ? seconds() : this.#step;
    const shown = this.here, course = this.course, along = this.along, first = !this.#hasCourse;
    update();
    const p = this.#predict(now);
    if (!shown || distance(shown, p) > 250) {
      this.#error = { lat: 0, lon: 0, course: 0, along: 0 };
      this.here = { lat: p.lat, lon: p.lon };
      this.course = p.course;
      this.along = p.along;
      return;
    }
    this.#error = {
      lat: shown.lat - p.lat,
      lon: shown.lon - p.lon,
      course: first ? 0 : delta(p.course, course),
      along: along === null || p.along === null || Math.abs(along - p.along) > 60 ? 0 : along - p.along,
    };
  }

  #clock(time) { return seconds() - clamp((Date.now() - time) / 1000, 0, 1.5); }
}
