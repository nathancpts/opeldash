// Trajet en cours : distance, temps de conduite, historique de vitesse et d'altitude.
// Seul le temps passé à rouler compte. Après 30 minutes d'arrêt, un nouveau trajet commence.
import { store } from './base.js';
import { distance } from './geo.js';

const PAUSE = 30 * 60000;

export class TripMeter {
  meters = 0;
  seconds = 0;
  /** Vitesse toutes les 10 s, sur 20 minutes au plus. */
  speeds = [];
  /** Altitude tous les 50 m, sur 3 km au plus. */
  altitudes = [];

  #last = null;
  #when = 0;
  #sampled = 0;
  #climbed = 0;
  #smooth = null;
  #saved = 0;
  #keep;

  /** `keep` à faux : démonstration, rien n'est enregistré. */
  constructor({ keep = true, now = Date.now() } = {}) {
    this.#keep = keep;
    const t = keep ? store.get('trip') : null;
    if (t && now - t.when < PAUSE) {
      this.meters = t.meters;
      this.seconds = t.seconds;
      this.speeds = t.speeds ?? [];
      this.altitudes = t.altitudes ?? [];
      this.#when = t.when;
      this.#climbed = t.meters;
    }
  }

  get kilometers() { return this.meters / 1000; }
  get average() { return this.seconds > 60 ? Math.round((this.meters / this.seconds) * 3.6) : null; }

  /** Pente en %, sur les 250 derniers mètres. */
  get slope() {
    const a = this.altitudes;
    return a.length < 6 ? null : Math.round(((a[a.length - 1] - a[a.length - 6]) / 250) * 100);
  }

  /** Dénivelé positif sur les 3 derniers kilomètres. */
  get climb() {
    let sum = 0;
    for (let i = 1; i < this.altitudes.length; i++) sum += Math.max(0, this.altitudes[i] - this.altitudes[i - 1]);
    return Math.round(sum);
  }

  add(fix, moving) {
    const last = this.#last;
    this.#last = fix;
    if (!moving) return;
    if (this.#when && fix.time - this.#when > PAUSE) this.reset();
    if (last) {
      const dt = (fix.time - last.time) / 1000;
      if (dt > 0 && dt < 15) {
        this.seconds += dt;
        this.meters += Math.min(distance(last, fix), Math.max(5, fix.speed * dt * 1.6));
      }
    }
    if (fix.time - this.#sampled >= 10000) {
      this.#sampled = fix.time;
      this.speeds.push(Math.round(fix.speed * 36) / 10);
      if (this.speeds.length > 120) this.speeds.shift();
    }
    if (fix.altitude !== null) {
      this.#smooth = this.#smooth === null ? fix.altitude : this.#smooth + (fix.altitude - this.#smooth) * 0.25;
      if (!this.altitudes.length || this.meters - this.#climbed >= 50) {
        this.#climbed = this.meters;
        this.altitudes.push(Math.round(this.#smooth * 10) / 10);
        if (this.altitudes.length > 60) this.altitudes.shift();
      }
    }
    this.#when = fix.time;
    if (fix.time - this.#saved > 5000) this.save();
  }

  save() {
    if (!this.#keep || !this.#when) return;
    this.#saved = this.#when;
    const { meters, seconds, speeds, altitudes } = this;
    store.set('trip', { when: this.#when, meters, seconds, speeds, altitudes });
  }

  reset() {
    this.meters = this.seconds = this.#climbed = this.#when = 0;
    this.speeds = [];
    this.altitudes = [];
    if (this.#keep) store.remove('trip');
  }
}
