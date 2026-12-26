// Inclinaison gauche / droite de la voiture, mesurée par les capteurs de l'iPad.
// Marche dans les quatre orientations ; un toucher sur la carte remet le zéro selon le support.
import { Emitter, store } from './base.js';

/** Angle entre la verticale et le bord de l'iPad le plus proche de la verticale. `null` si l'iPad est à plat. */
export function rollFrom(x, y, z) {
  if (Math.abs(z) > 0.94) return null;
  const a = (Math.atan2(x, -y) * 180) / Math.PI;
  return -(a - Math.round(a / 90) * 90) + 0;
}

export class TiltService extends Emitter {
  /** Degrés, positif quand la voiture penche à droite. */
  roll = null;
  maximum = 0;
  /** Faux tant que l'iPad n'a pas donné l'accès aux capteurs. */
  allowed = false;

  #raw = null;
  #zero = store.get('tilt', 0);
  #on = false;
  /** Reçoit l'accélération sans la pesanteur, pour affiner la vitesse. */
  feed = null;
  /** Vrai quand le widget du roulis est ouvert : inutile de le calculer sinon. */
  watched = false;
  #listen = (e) => {
    const g = e.accelerationIncludingGravity, a = e.acceleration;
    if (a && a.x !== null) this.feed?.(a.x, a.y, a.z);
    if (!g || g.x === null) return;
    this.allowed = true;
    if (!this.watched) return;
    const n = Math.hypot(g.x, g.y, g.z) || 1;
    this.#add(rollFrom(g.x / n, g.y / n, g.z / n));
  };

  /** À appeler depuis un toucher : l'iPad demande alors l'accord une fois. */
  async ask() {
    const M = globalThis.DeviceMotionEvent;
    if (!M || this.allowed) return;
    try {
      if (typeof M.requestPermission !== 'function' || (await M.requestPermission()) === 'granted') this.allowed = true;
    } catch { /* refusé : la carte affiche « -- » */ }
  }

  start() {
    if (this.#on) return;
    this.#on = true;
    globalThis.addEventListener?.('devicemotion', this.#listen);
  }

  stop() {
    this.#on = false;
    globalThis.removeEventListener?.('devicemotion', this.#listen);
  }

  calibrate() {
    if (this.#raw === null) return;
    this.#zero = this.#raw;
    store.set('tilt', this.#zero);
    this.maximum = 0;
    this.roll = 0;
    this.emit('change');
  }

  #add(angle) {
    if (angle === null) {
      this.roll = null;
    } else {
      this.#raw = this.#raw === null ? angle : this.#raw + (angle - this.#raw) * 0.06;
      this.roll = this.#raw - this.#zero;
      this.maximum = Math.max(this.maximum, Math.abs(this.roll));
    }
    this.emit('change');
  }
}
