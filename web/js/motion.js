// Mouvement continu de la voiture entre deux positions GPS (une par seconde seulement).
//
// La voiture affichée avance à la vitesse réelle, image par image. Une position GPS, toujours imprécise de quelques mètres,
// ne fait que corriger doucement cette avance : la carte glisse sans à-coups, ne recule pas, et ne bouge plus du tout à l'arrêt.
import { EARTH, bearing, clamp, delta, distance, normalize, settle } from './geo.js';

const RAD = Math.PI / 180, DEG = EARTH * RAD;
const seconds = () => performance.now() / 1000;
/** Part de l'écart comblée en `dt` secondes, avec un temps de réponse de `tau` secondes. */
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
/** Vecteur de a vers b, en mètres : { x vers l'est, y vers le nord }. */
const vector = (a, b) => ({ x: (b.lon - a.lon) * DEG * Math.cos(a.lat * RAD), y: (b.lat - a.lat) * DEG });
const shift = (p, x, y) => ({ lat: p.lat + y / DEG, lon: p.lon + x / (DEG * Math.cos(p.lat * RAD)) });

/** Sans nouvelle position, la voiture continue sur sa lancée : peu de temps en général, bien plus sur un itinéraire (tunnel). */
const COAST = 3, TUNNEL = 120;

export class CarMotion {
  /** Position affichée. */
  here = null;
  /** Direction de la voiture, et direction où tourner la carte : elle anticipe un peu les virages d'un tracé. */
  course = 0;
  ahead = 0;
  speed = 0;
  /** Distance sur l'itinéraire, quand la voiture est accrochée au tracé. */
  along = null;
  /** Rend la vitesse de l'instant en m/s, plus fraîche que celle de la dernière position. */
  pace = null;

  /** Position calculée : `here` la rejoint en douceur quand elle saute. */
  #base = null;
  #aside = { x: 0, y: 0, vx: 0, vy: 0 };
  /** Déplacement de la voiture à l'écran, en m/s vers l'est et vers le nord. */
  #flow = { x: 0, y: 0 };
  #line = null;
  #main = false;
  #at = 0;
  /** Où devrait être la voiture d'après le GPS : { lat, lon, at, course, turn, time }. Avance à la même vitesse qu'elle. */
  #goal = null;
  #far = 0;
  #push = 0;
  #drift = 0;
  #spin = 0;
  #speed = 0;
  /** Vitesse affichée à l'écran, sans paliers. */
  get rolling() { return this.#speed; }
  /** Route sous la voiture : { line, at }, ou null si on ne la connaît pas. */
  get trace() { return this.#line ? { line: this.#line, at: this.#at } : null; }
  #facing = false;
  /** Dernier écart de direction net, et bruit constaté du cap donné par le GPS (1 : normal). */
  #lean = 0;
  #rough = 1;
  #step = 0;
  #seen = [];
  #stuck = false;

  /** Sans tracé : position et direction données par le GPS. */
  move(fix) {
    if (this.#rest(fix)) return;
    const now = this.#now(), time = this.#clock(fix.time), old = this.#goal, age = clamp(now - time, 0, 1.5);
    let course = old?.course ?? 0, turn = 0;
    if (fix.course !== null) {
      if (!this.#facing) {
        course = this.course = this.ahead = fix.course;
        this.#facing = true;
      } else {
        // En ligne droite, les petits écarts de direction sont du bruit, d'autant plus grand qu'on roule doucement.
        // Un vrai virage en sort nettement, toujours du même côté : il est suivi tout de suite.
        const off = delta(course, fix.course), base = 0.8 + 13 / Math.max(1.5, fix.speed), again = off * this.#lean > 0;
        this.#rough += again ? (1 - this.#rough) * 0.06 : (clamp(Math.abs(off) / base, 1, 3.5) - this.#rough) * 0.2;
        const size = clamp((Math.abs(off) / (base * this.#rough) - 1.5) / 2.5, 0, 1), trust = 0.14 + (again ? 0.78 : 0.4) * size;
        const dt = old ? clamp(time - old.time, 0.3, 3) : 1;
        turn = again ? clamp((off * trust) / dt, -45, 45) * size : 0;
        this.#lean = Math.abs(off) > base ? off : 0;
        course = normalize(course + off * trust);
      }
    }
    this.#line = null;
    this.#main = false;
    this.along = null;
    this.speed = fix.speed;
    this.#consistent(fix, time);
    const ride = this.#stuck ? 0 : fix.speed * age, a = course * RAD;
    this.#goal = { ...shift(fix, Math.sin(a) * ride, Math.cos(a) * ride), course, turn, time, accuracy: fix.accuracy ?? 10 };
    if (!this.#base) this.#land(); else this.#check(vector(this.#base, this.#goal));
  }

  /** Sur un tracé : itinéraire (`main`) ou route reconnue sous la voiture. */
  follow(line, along, fix, main = true) {
    // Le guidage commence à l'arrêt : la voiture se pose sur le tracé et se tourne dans le bon sens.
    if (!(main && this.#line !== line) && this.#rest(fix, line, along)) return;
    const now = this.#now(), time = this.#clock(fix.time), age = clamp(now - time, 0, 1.5);
    this.speed = fix.speed;
    this.#consistent(fix, time);
    const at = Math.min(line.length, along + (this.#stuck ? 0 : fix.speed * age));
    this.#goal = { at, course: line.position(at).bearing, turn: 0, time, accuracy: fix.accuracy ?? 10 };
    this.#main = main;
    if (this.#line !== line) this.#adopt(line, at);
    if (!this.#base) this.#land(); else this.#check({ x: at - this.#at, y: 0 });
    this.#facing = true;
    this.along = main ? this.#at : null;
  }

  /** À appeler à chaque image. */
  step(now = seconds()) {
    if (!this.#goal) return;
    const dt = this.#step === 0 ? 0 : clamp(now - this.#step, 0, 0.25);
    this.#step = now;
    const age = now - this.#goal.time, keep = this.#main ? TUNNEL : COAST;
    let v = this.speed === 0 || this.#stuck ? 0 : age < 2 ? this.pace?.() ?? this.speed : this.speed;
    v *= clamp(keep + 1 - age, 0, 1);
    this.#speed += (v - this.#speed) * ease(dt, v < 0.05 ? 0.18 : 0.32);
    if (this.#speed < 0.03 && v === 0) this.#speed = 0;
    if (this.#line) this.#slide(dt); else this.#roam(dt, age);
    // L'écart se résorbe comme un ressort amorti : aucun départ brusque.
    const a = this.#aside, was = this.here;
    if (a.x || a.y || a.vx || a.vy) {
      [a.x, a.vx] = settle(a.x, a.vx, 2.5, dt);
      [a.y, a.vy] = settle(a.y, a.vy, 2.5, dt);
      if (Math.hypot(a.x, a.y) < 0.02 && Math.hypot(a.vx, a.vy) < 0.05) a.x = a.y = a.vx = a.vy = 0;
    }
    this.here = shift(this.#base, a.x, a.y);
    if (was && dt > 0) {
      const d = vector(was, this.here);
      this.#flow = { x: d.x / dt, y: d.y / dt };
    }
  }

  /** Correction d'allure : assez lente pour ne pas se voir, et jamais au point de reculer. */
  #correct(gap, dt) {
    const v = this.#speed, want = v < 0.4 ? 0 : clamp(gap / 2.2, -Math.min(0.7 * v, 1 + 0.22 * v), 1 + 0.22 * v);
    this.#push += (want - this.#push) * ease(dt, 0.45);
    if (v === 0) this.#push = 0;
    return Math.max(0, v + this.#push);
  }

  #slide(dt) {
    const line = this.#line, goal = this.#goal, v = this.#speed;
    goal.at = Math.min(line.length, goal.at + v * dt);
    this.#at = clamp(this.#at + this.#correct(goal.at - this.#at, dt) * dt, 0, line.length);
    this.#base = this.#place(this.#at);
    if (this.#main) this.along = this.#at;
    this.#turn(this.#chord(this.#at - 4, clamp(v * 0.75, 6, 26)), dt, 5.5);
    this.ahead = this.#chord(this.#at, clamp(v * 1.7, 9, 60));
  }

  #roam(dt, age) {
    const goal = this.#goal, v = this.#speed;
    if (age < 1.4) goal.course = normalize(goal.course + goal.turn * dt);
    const g = goal.course * RAD;
    Object.assign(goal, shift(goal, Math.sin(g) * v * dt, Math.cos(g) * v * dt));
    this.#turn(goal.course, dt, 4.5);
    this.ahead = this.course;
    const c = this.course * RAD, s = Math.sin(c), k = Math.cos(c), e = vector(this.#base, goal);
    const go = this.#correct(e.x * s + e.y * k, dt), limit = 0.3 + 0.24 * v, want = v < 0.4 ? 0 : clamp((e.x * k - e.y * s) / 1.5, -limit, limit);
    this.#drift = v === 0 ? 0 : this.#drift + (want - this.#drift) * ease(dt, 0.4);
    this.#base = shift(this.#base, (go * s + this.#drift * k) * dt, (go * k - this.#drift * s) * dt);
  }

  /** La direction suit la cible comme un ressort amorti : elle démarre et s'arrête en douceur. */
  #turn(target, dt, k) {
    const off = delta(target, this.course);
    if (this.#speed === 0 && Math.abs(off) < 3) {
      this.#spin = 0;
      return;
    }
    const [x, v] = settle(off, this.#spin, k, dt);
    this.#spin = clamp(v, -140, 140);
    this.course = normalize(target + x);
  }

  /** Position sur le tracé, avec les angles des carrefours légèrement arrondis. */
  #place(at) {
    const line = this.#line, d = Math.min(clamp(this.#speed * 0.25, 1, 5), at, line.length - at), p = line.position(at);
    if (d < 0.5) return { lat: p.lat, lon: p.lon };
    const a = line.position(at - d), b = line.position(at + d);
    return { lat: (a.lat + 2 * p.lat + b.lat) / 4, lon: (a.lon + 2 * p.lon + b.lon) / 4 };
  }

  /** Direction du tracé vue sur quelques mètres : régulière, même quand le tracé est fait de petits morceaux. */
  #chord(from, reach) {
    const line = this.#line, a = line.position(clamp(from, 0, line.length)), b = line.position(clamp(this.#at + reach, 0, line.length));
    return distance(a, b) > 1.5 ? bearing(a, b) : line.position(line.length - 0.1).bearing;
  }

  /** À l'arrêt, le point ne se promène pas avec les petits écarts du GPS. */
  #rest(fix, line = null, along = 0) {
    if (fix.speed !== 0 || this.speed !== 0 || !this.#goal || !this.here) return false;
    if (distance(this.here, line ? line.position(along) : fix) > Math.max(15, (fix.accuracy ?? 10) * 1.2)) return false;
    this.#goal.time = this.#clock(fix.time);
    return true;
  }

  /** Change de tracé sans bouger la voiture à l'écran. */
  #adopt(line, near) {
    const shown = this.here;
    this.#line = line;
    if (!shown) {
      this.#base = null;
      return;
    }
    const m = line.match(this.#base, { near });
    this.#at = m && Math.abs(m.along - near) < 90 ? m.along : near;
    this.#base = this.#place(this.#at);
    this.#hold(shown);
  }

  /** Écart trop grand deux fois de suite : la position calculée rejoint le GPS, et l'affichage glisse jusqu'à elle. */
  #check(e) {
    const gap = Math.hypot(e.x, e.y);
    this.#far = gap > Math.max(24, this.#goal.accuracy * 1.8) || (this.speed === 0 && gap > 12) ? this.#far + 1 : 0;
    if (this.#far < 2 && gap < 90) return;
    const shown = this.here;
    this.#land();
    if (shown) this.#hold(shown);
  }

  #land() {
    const goal = this.#goal;
    if (!this.#base) this.#speed = this.#stuck ? 0 : this.speed;
    this.#far = this.#push = this.#drift = 0;
    this.#aside = { x: 0, y: 0, vx: 0, vy: 0 };
    if (this.#line) {
      this.#at = goal.at;
      this.#base = this.#place(goal.at);
      if (!this.#facing) this.course = this.ahead = goal.course;
    } else {
      this.#base = { lat: goal.lat, lon: goal.lon };
    }
    this.here ??= { ...this.#base };
  }

  /** La position calculée vient de changer : à l'écran, la voiture garde sa place et son élan, puis rejoint sa nouvelle position. */
  #hold(shown) {
    const e = vector(this.#base, shown), far = Math.hypot(e.x, e.y) > 250;
    const way = (this.#line ? this.#line.position(this.#at).bearing : this.course) * RAD, v = this.#speed + this.#push;
    this.#aside = far ? { x: 0, y: 0, vx: 0, vy: 0 } : { ...e, vx: this.#flow.x - Math.sin(way) * v, vy: this.#flow.y - Math.cos(way) * v };
    this.here = far ? { ...this.#base } : shown;
  }

  /** Une vitesse annoncée sans que la position change : le GPS se contredit, la carte ne bouge pas. */
  #consistent(fix, time) {
    if (!('lat' in fix)) return;
    const s = this.#seen;
    s.push({ lat: fix.lat, lon: fix.lon, speed: fix.speed, time });
    while (s.length > 2 && s[1].time < time - 3.6) s.shift();
    let ride = 0;
    for (let i = 1; i < s.length; i++) ride += s[i].speed * clamp(s[i].time - s[i - 1].time, 0, 3);
    this.#stuck = time - s[0].time > 2.5 && ride > 12 && distance(s[0], fix) < ride * 0.3;
  }

  #now() { return this.#step === 0 ? seconds() : this.#step; }
  #clock(time) { return seconds() - clamp((Date.now() - time) / 1000, 0, 1.5); }
}
