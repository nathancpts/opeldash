// Vitesse affichée : la plus proche possible de la vraie vitesse, à chaque instant.
//
// Le GPS mesure la vitesse avec précision, mais une fois par seconde et avec environ une demi-seconde de retard : en accélérant,
// un compteur qui recopie le GPS est toujours en retard. Ici, la dernière mesure est prolongée jusqu'à maintenant :
//  - avec l'accéléromètre de l'iPad, une fois que l'appli a appris tout seule dans quel sens l'iPad est fixé ;
//  - sinon, avec l'accélération des dernières secondes.
import { clamp } from './geo.js';

/** Retard moyen d'une mesure GPS : l'iPad donne la vitesse de la seconde écoulée. */
const LAG = 500;

/** Apprend la direction « vers l'avant » de la voiture dans les axes de l'iPad, en comparant l'accéléromètre au GPS. */
export class Forward {
  #s = [0, 0, 0, 0, 0, 0]; // xx, xy, xz, yy, yz, zz
  #b = [0, 0, 0];
  #energy = 0;
  #count = 0;
  /** Direction apprise, ou null tant qu'elle n'est pas sûre. */
  axis = null;

  /** `a` : accélération moyenne de l'iPad sur la fenêtre ; `dv` : accélération vue par le GPS (m/s²). */
  learn(a, dv) {
    const keep = 0.992, s = this.#s, [x, y, z] = a;
    [x * x, x * y, x * z, y * y, y * z, z * z].forEach((v, i) => { s[i] = s[i] * keep + v; });
    [x * dv, y * dv, z * dv].forEach((v, i) => { this.#b[i] = this.#b[i] * keep + v; });
    this.#energy = this.#energy * keep + dv * dv;
    this.#count++;
    this.#solve();
  }

  #solve() {
    const [xx, xy, xz, yy, yz, zz] = this.#s, [bx, by, bz] = this.#b, k = 0.4;
    const m = [[xx + k, xy, xz], [xy, yy + k, yz], [xz, yz, zz + k]];
    const det = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
    const d = det(m), put = (i) => m.map((r, n) => r.map((v, j) => (j === i ? [bx, by, bz][n] : v)));
    const w = [0, 1, 2].map((i) => det(put(i)) / d);
    // Part des variations de vitesse que cette direction explique.
    const gain = w[0] * bx + w[1] * by + w[2] * bz, share = this.#energy > 0 ? gain / this.#energy : 0, size = Math.hypot(...w);
    const sure = this.axis ? share > 0.6 : share > 0.75;
    this.axis = this.#count >= 12 && this.#energy > 9 && sure && size > 0.6 && size < 1.4 ? w.map((v) => v / size) : null;
  }
}

export class SpeedFilter {
  /** Meilleure estimation au moment de la dernière mesure (m/s). */
  speed = 0;
  moving = false;
  forward = new Forward();

  #pull = 0;
  #time = 0;
  #last = null;
  #slow = 0;
  #fast = 0;
  #wild = false;
  #misses = 0;
  #motion = [];

  /** Accélération de l'iPad sans la pesanteur (m/s²). `t` en millisecondes, même horloge que `add`. */
  motion(x, y, z, t) {
    const m = this.#motion;
    m.push([t, x, y, z]);
    if (m.length > 400 || m[0][0] < t - 5000) m.splice(0, m.length > 400 ? m.length - 400 : m.findIndex((v) => v[0] >= t - 5000));
  }

  /** Somme de l'accélération vers l'avant entre deux instants : un gain de vitesse, ou null si l'accéléromètre ne suffit pas. */
  #gain(from, to, axis) {
    const m = this.#motion;
    if (!axis || m.length < 4 || m[0][0] > from + 150 || m[m.length - 1][0] < to - 400) return null;
    let sum = 0, seen = 0;
    for (let i = 1; i < m.length; i++) {
      const a = Math.max(from, m[i - 1][0]), b = Math.min(to, m[i][0]);
      if (b <= a) continue;
      if (m[i][0] - m[i - 1][0] > 300) return null;
      const v = axis[0] * m[i][1] + axis[1] * m[i][2] + axis[2] * m[i][3];
      sum += clamp(v, -11, 8) * (b - a);
      seen += b - a;
    }
    return seen < (to - from) * 0.7 ? null : (sum / seen) * ((to - from) / 1000);
  }

  #average(from, to) {
    let n = 0;
    const s = [0, 0, 0];
    for (const [t, x, y, z] of this.#motion) {
      if (t < from || t > to) continue;
      n++;
      s[0] += x;
      s[1] += y;
      s[2] += z;
    }
    return n >= 6 ? s.map((v) => v / n) : null;
  }

  /** Nouvelle mesure du GPS (m/s), avec sa précision en mètres et son heure en millisecondes. */
  add(raw, accuracy = 10, time = this.#time + 1000) {
    const v = raw > 0 ? raw : 0, before = this.#time, dt = before ? clamp((time - before) / 1000, 0.05, 60) : 60;
    if (before && time <= before) return;
    // Une voiture ne perd pas 40 km/h en une seconde : on écarte une mesure folle, mais jamais deux de suite.
    if (this.moving && !this.#wild && dt < 2.5 && Math.abs(v - this.speed) > 11 * dt + 2) {
      this.#wild = true;
      return;
    }
    this.#wild = false;
    this.#time = time;
    const trust = accuracy <= 12 ? 1 : accuracy <= 30 ? 0.8 : 0.6;
    if (dt > 2.5 || v < 0.3) {
      this.speed = v;
      this.#pull = 0;
    } else {
      const gain = this.#gain(before - LAG, time - LAG, this.forward.axis);
      const guess = Math.max(0, this.speed + (gain ?? this.#pull * dt)), gap = v - guess;
      // L'accéléromètre se trompe trois fois de suite : l'iPad a bougé sur son support, on réapprend.
      this.#misses = gain !== null && Math.abs(gap) > 2.4 ? this.#misses + 1 : 0;
      if (this.#misses >= 3) this.turned();
      this.speed = Math.max(0, guess + (gain === null ? 0.88 : 0.62) * trust * gap);
      this.#pull = clamp(gain === null ? this.#pull + (0.6 * trust * gap) / dt : gain / dt, -9, 5);
      const x = this.#average(before - LAG, time - LAG);
      if (x && this.#last !== null && accuracy <= 20 && (v > 1.5 || this.#last > 1.5)) this.forward.learn(x, (v - this.#last) / dt);
    }
    this.#last = v;
    this.#decide(v, accuracy);
  }

  /** Roule-t-on ? Il faut dépasser franchement l'allure d'un piéton : c'est ce qui supprime les 3 à 5 km/h fantômes à l'arrêt. */
  #decide(v, accuracy) {
    if (this.moving) {
      this.#slow = v < 0.9 ? this.#slow + 1 : 0;
      if (this.#slow >= 2 || v < 0.15) this.moving = false;
      return;
    }
    this.#fast = v > 1.6 && accuracy < 60 ? this.#fast + 1 : 0;
    if (this.#fast >= 2 || (v > 2.1 && accuracy <= 15) || (v > 3.5 && accuracy < 35)) {
      this.moving = true;
      this.#slow = this.#fast = 0;
    }
  }

  /** Vitesse à l'instant `now`, en m/s. */
  at(now) {
    if (!this.moving) {
      // Démarrage : l'accéléromètre le sent une à deux secondes avant le GPS.
      const push = this.#gain(Math.max(this.#time - LAG, now - 1500), now, this.forward.axis);
      return push > 1.3 && now - this.#time < 1600 ? this.speed + push : 0;
    }
    const to = Math.min(now, this.#time + 1500), gain = this.#gain(this.#time - LAG, to, this.forward.axis);
    const more = gain ?? this.#pull * 0.9 * clamp((to - this.#time + LAG) / 1000, 0, 1.5);
    return Math.max(0, this.speed + more);
  }

  /** L'iPad a changé de sens : la direction apprise ne vaut plus rien. */
  turned() {
    this.forward = new Forward();
    this.#misses = 0;
  }
}
