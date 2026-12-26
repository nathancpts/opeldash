// Couleurs et dessin du compteur. L'arc suit le bord du dôme ; six styles, une même règle : au-delà de la limite, tout vire au rouge.
import { clamp } from './geo.js';

const hex = (h) => [h >> 16, (h >> 8) & 255, h & 255];
const tone = (base, light, end = base) => ({ base: hex(base), light: hex(light), end: hex(end) });

export const TONES = {
  teal: tone(0x0fd3c4, 0x7cf5ea),
  blue: tone(0x2f7bff, 0x7cc4ff),
  /** Les couleurs du logo : cyan, bleu, violet. */
  logo: tone(0x2fc4ff, 0x7be0ff, 0x8f5bff),
  green: tone(0x1fb864, 0x7defa9),
  amber: tone(0xff9f0a, 0xffd15c, 0xff5a1f),
  red: tone(0xff3b30, 0xff8a65),
  indigo: tone(0x5e8bff, 0xa9c4ff, 0x9a5cff),
  yellow: tone(0xffb81f, 0xffe08a),
  violet: tone(0x8a3ffc, 0xe08cff),
};

export const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * clamp(t, 0, 1)));

/** Encre claire la nuit, sombre le jour. */
export const inkOf = (night) => (night ? [255, 255, 255] : [12, 18, 32]);

export const GAUGES = {
  arc: { title: 'Arc', tone: TONES.logo },
  wave: { title: 'Vague', tone: TONES.blue },
  halo: { title: 'Halo', tone: TONES.indigo },
  sport: { title: 'Sport', tone: TONES.amber },
  aurora: { title: 'Aurore', tone: TONES.violet },
  pure: { title: 'Épuré', tone: TONES.green },
};

/** Taille du dessin : celle du dôme. L'arc est une ellipse posée à l'intérieur de son bord. */
const W = 412, H = 208, CX = W / 2, CY = 172, RX = 191, RY = 157;
/** L'arc commence et finit au-dessus du panneau de limitation et de la boussole. */
const SPAN = 1.16;

/** Échelle un peu dilatée en bas : la ville occupe une vraie part du cadran, l'autoroute reste lisible. */
export const share = (kmh) => clamp(kmh / 180, 0, 1) ** 0.78;

/** Toile nette, avec une toile floutée derrière pour la lueur. */
export function canvasFor(el, w, h, scale) {
  const px = Math.round(w * scale), py = Math.round(h * scale);
  if (el.width !== px || el.height !== py) {
    el.width = px;
    el.height = py;
  }
  const c = el.getContext('2d');
  c.setTransform(px / w, 0, 0, py / h, 0, 0);
  c.clearRect(0, 0, w, h);
  c.lineCap = c.lineJoin = 'round';
  c.globalAlpha = 1;
  return c;
}

const stroke = (c, color, width, path) => {
  c.beginPath();
  path(c);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
};
const segment = (a, b) => (c) => {
  c.moveTo(a[0], a[1]);
  c.lineTo(b[0], b[1]);
};
const disc = (c, color, x, y, r) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
};
const fade = (c, x0, y0, x1, y1, ...stops) => {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([t, color]) => g.addColorStop(clamp(t, 0, 1), color));
  return g;
};

const angle = (v) => -Math.PI / 2 - SPAN + 2 * SPAN * v;
/** Point de l'arc : `inset` l'éloigne du bord, vers le centre. */
const point = (v, inset = 0) => [CX + Math.cos(angle(v)) * (RX - inset), CY + Math.sin(angle(v)) * (RY - inset)];

/** `lit` reçoit ce qui brille : la toile nette, et la lueur la nuit. */
const STYLES = {
  arc: (c, lit, s) => ticks(c, lit, s, false),
  sport: (c, lit, s) => ticks(c, lit, s, true),
  wave, halo, aurora, pure,
};

function ticks(c, lit, { f, ramp, mark, night, ink }, sport) {
  const n = 73, tick = (v, length) => segment(point(v, length), point(v));
  const size = (v) => (sport ? 7 + 15 * v : 11);
  for (let i = 0; i < n; i++) {
    const v = i / (n - 1), near = Math.exp(-((v - f) ** 2) / 0.016);
    if (v > f) {
      stroke(c, rgba(ink, night ? 0.17 : 0.13), 3, tick(v, size(v) + 4 * near));
      continue;
    }
    lit((g) => stroke(g, rgba(ramp(v, near * 0.6), 0.62 + 0.38 * near), 3.2, tick(v, size(v) + 13 * near)));
  }
  if (mark !== null) stroke(c, rgba(TONES.red.base), 4.4, tick(mark, 21));
  const tail = point(f, 44), tip = point(f, -2);
  stroke(c, fade(c, ...tail, ...tip, [0, rgba(ink, 0)], [0.8, rgba(ink)]), 3, segment(tail, tip));
}

function wave(c, lit, { f, tone: t, night }) {
  const base = H - 26, mid = 62 + (W - 124) * f;
  const curve = (sigma, amp) => (g) => {
    for (let x = 22; x <= W - 22; x += 3) {
      // La vague reste dans le dôme : elle s'écrase près des bords.
      const roof = CY - Math.sqrt(Math.max(0, 1 - ((x - CX) / (RX - 4)) ** 2)) * (RY - 12);
      const y = Math.max(roof, base - amp * Math.exp(-((x - mid) ** 2) / (2 * sigma * sigma)));
      if (x === 22) g.moveTo(x, y); else g.lineTo(x, y);
    }
  };
  for (let q = 1; q < 9; q++) {
    stroke(c, rgba(t.base, (night ? 0.42 : 0.3) * (1 - q / 9)), 1.4, curve(48 + q * 9, 152 * (1 - q * 0.075)));
  }
  lit((g) => stroke(g, fade(g, 0, 0, W, 0, [0.05, rgba(t.base, 0)], [clamp(mid / W, 0.1, 0.9), rgba(night ? t.light : t.base)],
    [0.95, rgba(t.base, 0)]), 3.4, curve(48, 152)));
}

function halo(c, lit, { f, ramp, mark, night, ink }) {
  const arc = (to) => (g) => g.ellipse(CX, CY, RX, RY, 0, angle(0), angle(to));
  stroke(c, rgba(ink, night ? 0.2 : 0.14), 2.6, arc(1));
  const q = point(f), p0 = point(0);
  if (f > 0.005) lit((g) => stroke(g, fade(g, p0[0], 0, Math.max(q[0], p0[0] + 1), 0, [0, rgba(ramp(0), 0.1)], [0.6, rgba(ramp(f * 0.6))], [1, rgba(ramp(f, 0.4))]), 6.5, arc(f)));
  if (mark !== null) stroke(c, rgba(TONES.red.base), 4.4, segment(point(mark, 9), point(mark, -4)));
  lit((g) => disc(g, rgba(ink), q[0], q[1], 7));
}

function aurora(c, lit, { f, tone: t, night }) {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 104; i++) {
    const v = i / 103, near = Math.exp(-((v - f) ** 2) / 0.05), deep = 22 + 66 * random() * (0.3 + 0.7 * near);
    const p0 = point(v), p1 = point(v, deep), alpha = (0.14 + 0.8 * near) * (0.5 + 0.5 * random());
    stroke(c, fade(c, ...p0, ...p1, [0, rgba(night ? t.light : t.base, alpha)], [1, rgba(t.base, 0)]), 3.2, segment(p0, p1));
  }
}

function pure(c, lit, { f, ramp, mark, night, ink }) {
  const x = CX - 92, w = 184, y = 26;
  const bar = (g, width, color) => {
    g.beginPath();
    g.roundRect(x, y, width, 7, 3.5);
    g.fillStyle = color;
    g.fill();
  };
  bar(c, w, rgba(ink, night ? 0.17 : 0.13));
  if (f > 0.01) lit((g) => bar(g, Math.max(7, w * f), fade(g, x, 0, x + w * f, 0, [0, rgba(ramp(0))], [1, rgba(ramp(f, 0.4))])));
  if (mark !== null) {
    c.beginPath();
    c.roundRect(x + w * mark - 2, y - 5, 4, 17, 2);
    c.fillStyle = rgba(TONES.red.base);
    c.fill();
  }
}

/** Dessine le compteur. `alarm` : 0 = normal, 1 = excès de vitesse. */
export function drawGauge(main, glow, { speed, alarm = 0, limit = null, style = 'arc', night = true, scale = 2 }) {
  const c = canvasFor(main, W, H, scale), g = glow ? canvasFor(glow, W, H, 1) : null;
  const t = GAUGES[style].tone, mark = limit ? share(limit) : null;
  STYLES[style](c, (paint) => {
    paint(c);
    if (g && night) paint(g);
  }, {
    f: share(speed),
    tone: { base: mix(t.base, TONES.red.base, alarm), light: mix(t.light, TONES.red.light, alarm) },
    /** Couleur le long de l'arc, du début à la fin de l'échelle. */
    ramp: (v, bright = 0) => mix(mix(mix(t.base, t.end, v), t.light, bright), TONES.red.base, alarm),
    mark: mark !== null && mark < 1 ? mark : null,
    night,
    ink: inkOf(night),
  });
}

/** Compteur animé : l'aiguille rejoint la vitesse en douceur, puis le dessin s'arrête. */
export class Gauge {
  #main;
  #glow;
  #speed = 0;
  #alarm = 0;
  #want = { speed: 0, over: false, limit: null, style: 'arc', night: true, scale: 2 };
  #frame = 0;
  #last = 0;
  #sweep = null;

  constructor(el) {
    this.#glow = Object.assign(document.createElement('canvas'), { className: 'glow' });
    this.#main = document.createElement('canvas');
    el.append(this.#glow, this.#main);
  }

  /** Balayage de contact, comme sur une vraie voiture : l'aiguille monte au bout du cadran et revient. */
  sweep(time = 1500) {
    this.#sweep = { start: performance.now(), time };
    if (!this.#frame) {
      this.#last = performance.now();
      this.#frame = requestAnimationFrame((t) => this.#draw(t));
    }
  }

  set(want) {
    const old = this.#want;
    if (Object.keys(want).every((k) => old[k] === want[k]) && this.#last) return;
    this.#want = { ...old, ...want };
    if (!this.#frame) {
      this.#last = performance.now();
      this.#frame = requestAnimationFrame((t) => this.#draw(t));
    }
  }

  #draw(now) {
    const { speed, over, limit, style, night, scale } = this.#want;
    const dt = clamp((now - this.#last) / 1000, 0, 0.1);
    this.#last = now;
    this.#speed += (speed - this.#speed) * (1 - Math.exp(-dt / 0.2));
    this.#alarm += ((over ? 1 : 0) - this.#alarm) * (1 - Math.exp(-dt / 0.14));
    let shown = null;
    if (this.#sweep) {
      const t = (now - this.#sweep.start) / this.#sweep.time;
      if (t >= 1) this.#sweep = null;
      else shown = Math.max(this.#speed, 180 * Math.sin(Math.PI * clamp(t, 0, 1) ** 0.82) ** 1.5);
    }
    const still = !this.#sweep && Math.abs(speed - this.#speed) < 0.05 && Math.abs((over ? 1 : 0) - this.#alarm) < 0.01;
    if (still) {
      this.#speed = speed;
      this.#alarm = over ? 1 : 0;
    }
    drawGauge(this.#main, this.#glow, { speed: shown ?? this.#speed, alarm: this.#alarm, limit: shown === null ? limit : null, style, night, scale: Math.min(3, (devicePixelRatio || 1) * scale) });
    this.#frame = still ? 0 : requestAnimationFrame((t) => this.#draw(t));
  }
}
