// Couleurs et dessin du compteur. Six styles, une même règle : au-delà de la limite, tout vire au rouge.
import { clamp } from './geo.js';

const hex = (h) => [h >> 16, (h >> 8) & 255, h & 255];
const tone = (base, light) => ({ base: hex(base), light: hex(light) });

export const TONES = {
  teal: tone(0x0fd3c4, 0x7cf5ea),
  blue: tone(0x2f7bff, 0x7cc4ff),
  sky: tone(0x2f7bff, 0x58d3ff),
  green: tone(0x1fb864, 0x7defa9),
  amber: tone(0xff9f0a, 0xffd15c),
  red: tone(0xff3b30, 0xff8a65),
  indigo: tone(0x5e5ce6, 0xa9a7ff),
  yellow: tone(0xffb81f, 0xffe08a),
  violet: tone(0x8a3ffc, 0xe08cff),
};

export const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * clamp(t, 0, 1)));

/** Encre claire la nuit, sombre le jour. */
export const inkOf = (night) => (night ? [255, 255, 255] : [16, 21, 31]);

export const GAUGES = {
  arc: { title: 'Arc', tone: TONES.sky },
  wave: { title: 'Vague', tone: TONES.blue },
  halo: { title: 'Halo', tone: TONES.indigo },
  sport: { title: 'Sport', tone: TONES.amber },
  aurora: { title: 'Aurore', tone: TONES.violet },
  pure: { title: 'Épuré', tone: TONES.green },
};

const W = 430, H = 176;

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

/** `lit` reçoit ce qui brille : la toile nette, et la lueur la nuit. */
const STYLES = {
  arc: (c, lit, s) => ticks(c, lit, s, false),
  sport: (c, lit, s) => ticks(c, lit, s, true),
  wave, halo, aurora, pure,
};

function ticks(c, lit, { f, tone: t, mark, night, ink }, sport) {
  const cx = W / 2, cy = H * 1.42, r = H * 1.27, spread = 0.93, n = 67;
  const angle = (v) => -Math.PI / 2 - spread + 2 * spread * v;
  const point = (v, radius) => [cx + Math.cos(angle(v)) * radius * 1.18, cy + Math.sin(angle(v)) * radius];
  const tick = (v, length) => segment(point(v, r - length), point(v, r));
  const size = (v) => (sport ? 8 + 16 * v : 11);
  for (let i = 0; i < n; i++) {
    const v = i / (n - 1), near = Math.exp(-((v - f) ** 2) / 0.024);
    if (v > f) {
      stroke(c, rgba(ink, night ? 0.17 : 0.13), 3.2, tick(v, size(v) + 5 * near));
      continue;
    }
    const strength = 0.45 + 0.55 * Math.max(near, f > 0 ? (v / f) * 0.6 : 0);
    lit((g) => stroke(g, rgba(mix(t.base, t.light, near), strength), 3.2, tick(v, size(v) + 15 * near)));
  }
  if (mark !== null) stroke(c, rgba(TONES.red.base), 4, tick(mark, 19));
  const tip = point(f, r + 5), tail = point(f, r - 52), dot = point(f, r + 11);
  stroke(c, fade(c, ...tail, ...tip, [0, rgba(ink, 0)], [1, rgba(ink)]), 2.6, segment(tail, tip));
  disc(c, rgba(ink), dot[0], dot[1], 3);
}

function wave(c, lit, { f, tone: t, night }) {
  const base = H - 18, mid = 40 + (W - 80) * f;
  const curve = (sigma, amp) => (g) => {
    for (let x = 0; x <= W; x += 3) {
      const y = base - amp * Math.exp(-((x - mid) ** 2) / (2 * sigma * sigma));
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
  };
  for (let q = 1; q < 9; q++) {
    stroke(c, rgba(t.base, (night ? 0.4 : 0.3) * (1 - q / 9)), 1.4, curve(46 + q * 9, H * 0.74 * (1 - q * 0.075)));
  }
  lit((g) => stroke(g, fade(g, 0, 0, W, 0, [0, rgba(t.base, 0.05)], [clamp(mid / W, 0.02, 0.98), rgba(night ? t.light : t.base)],
    [1, rgba(t.base, 0.05)]), 3.2, curve(46, H * 0.74)));
}

function halo(c, lit, { f, tone: t, mark, night, ink }) {
  const cx = W / 2, cy = H + 4, ry = H - 14, rx = ry * 1.16;
  const point = (v) => [cx + Math.cos(Math.PI * (1 + v)) * rx, cy + Math.sin(Math.PI * (1 + v)) * ry];
  const arc = (to) => (g) => g.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * (1 + to));
  const dim = rgba(t.base, night ? 0.55 : 0.4), none = rgba(t.base, 0);
  stroke(c, fade(c, cx - rx, 0, cx + rx, 0, [0, none], [0.14, dim], [0.86, dim], [1, none]), 2.4, arc(1));
  const q = point(f);
  if (f > 0.005) {
    lit((g) => stroke(g, fade(g, cx - rx, 0, Math.max(q[0], cx - rx + 1), q[1], [0, rgba(t.base, 0.05)], [1, rgba(night ? t.light : t.base)]), 5.5, arc(f)));
  }
  if (mark !== null) disc(c, rgba(TONES.red.base), ...point(mark), 4);
  lit((g) => disc(g, rgba(ink), q[0], q[1], 6));
}

function aurora(c, lit, { f, tone: t, night }) {
  const cx = W / 2, cy = H + 28;
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 96; i++) {
    const v = i / 95, a = Math.PI * (1.04 + 0.92 * v), near = Math.exp(-((v - f) ** 2) / 0.05);
    const length = H * (0.52 + 0.66 * random() * (0.35 + 0.65 * near));
    const p0 = [cx + Math.cos(a) * 88, cy + Math.sin(a) * 58], p1 = [cx + Math.cos(a) * length * 1.5, cy + Math.sin(a) * length];
    const alpha = (0.14 + 0.8 * near) * (0.5 + 0.5 * random());
    stroke(c, fade(c, ...p0, ...p1, [0, rgba(night ? t.light : t.base, alpha)], [1, rgba(t.base, 0)]), 3.2, segment(p0, p1));
  }
}

function pure(c, lit, { f, tone: t, mark, night, ink }) {
  const x = 105, w = 220, y = 14;
  const bar = (g, width, color) => {
    g.beginPath();
    g.roundRect(x, y, width, 6, 3);
    g.fillStyle = color;
    g.fill();
  };
  bar(c, w, rgba(ink, night ? 0.17 : 0.13));
  if (f > 0.01) lit((g) => bar(g, Math.max(6, w * f), fade(g, x, 0, x + w * f, 0, [0, rgba(t.base)], [1, rgba(t.light)])));
  if (mark !== null) {
    c.beginPath();
    c.roundRect(x + w * mark - 1.5, y - 5, 3, 16, 1.5);
    c.fillStyle = rgba(TONES.red.base);
    c.fill();
  }
}

/** Dessine le compteur. `alarm` : 0 = normal, 1 = excès de vitesse. */
export function drawGauge(main, glow, { speed, alarm = 0, limit = null, style = 'arc', night = true, scale = 2 }) {
  const c = canvasFor(main, W, H, scale);
  const g = glow ? canvasFor(glow, W, H, 1) : null;
  const t = GAUGES[style].tone;
  const mark = limit ? share(limit) : null;
  STYLES[style](c, (paint) => {
    paint(c);
    if (g && night) paint(g);
  }, {
    f: share(speed),
    tone: { base: mix(t.base, TONES.red.base, alarm), light: mix(t.light, TONES.red.light, alarm) },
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
  #want = { speed: 0, over: false, limit: null, style: 'arc', night: true };
  #frame = 0;
  #last = 0;

  constructor(el) {
    this.#glow = Object.assign(document.createElement('canvas'), { className: 'glow' });
    this.#main = document.createElement('canvas');
    el.append(this.#glow, this.#main);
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
    const { speed, over, limit, style, night } = this.#want;
    const dt = clamp((now - this.#last) / 1000, 0, 0.1);
    this.#last = now;
    this.#speed += (speed - this.#speed) * (1 - Math.exp(-dt / 0.26));
    this.#alarm += ((over ? 1 : 0) - this.#alarm) * (1 - Math.exp(-dt / 0.14));
    const still = Math.abs(speed - this.#speed) < 0.05 && Math.abs((over ? 1 : 0) - this.#alarm) < 0.01;
    if (still) {
      this.#speed = speed;
      this.#alarm = over ? 1 : 0;
    }
    drawGauge(this.#main, this.#glow, { speed: this.#speed, alarm: this.#alarm, limit, style, night, scale: Math.min(3, devicePixelRatio || 1) });
    this.#frame = still ? 0 : requestAnimationFrame((t) => this.#draw(t));
  }
}
