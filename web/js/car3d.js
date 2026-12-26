// La voiture en volume, posée sur la carte : carrosserie calculée ici, peinture qui prend la lumière, phares la nuit,
// feux stop au freinage, clignotants avant un virage. Aucune marque : une compacte cinq portes ordinaire.
import { clamp, delta } from './geo.js';

const RAD = Math.PI / 180;
/** Points de l'écran pour un mètre de voiture : elle garde la même taille à toutes les échelles de carte. */
const SCALE = 35;

/** Peintures : [couleur, reflets]. */
export const PAINTS = {
  white: { title: 'Blanc', rgb: [0.93, 0.945, 0.965] },
  black: { title: 'Noir', rgb: [0.045, 0.052, 0.065] },
  grey: { title: 'Gris', rgb: [0.36, 0.385, 0.42] },
  blue: { title: 'Bleu', rgb: [0.05, 0.22, 0.72] },
  red: { title: 'Rouge', rgb: [0.68, 0.03, 0.055] },
  green: { title: 'Vert', rgb: [0.02, 0.3, 0.2] },
  sand: { title: 'Sable', rgb: [0.72, 0.6, 0.42] },
};

/** Courbe douce qui passe par des points [position, valeurs…]. */
function curve(points) {
  return (t) => {
    let i = points.findIndex((p) => p[0] >= t);
    if (i < 0) return points[points.length - 1].slice(1);
    if (i === 0) return points[0].slice(1);
    const a = points[i - 1], b = points[i], p = points[i - 2] ?? a, n = points[i + 1] ?? b, w = b[0] - a[0], u = (t - a[0]) / w;
    return b.slice(1).map((v, k) => {
      const k1 = k + 1, m0 = (b[k1] - p[k1]) / Math.max(1e-6, b[0] - p[0]) * w, m1 = (n[k1] - a[k1]) / Math.max(1e-6, n[0] - a[0]) * w;
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * a[k1] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * v + (u3 - u2) * m1;
    });
  };
}

/** Caisse, d'arrière en avant : [y, demi-largeur, bas, haut]. */
const BODY = curve([
  [-2.09, 0.66, 0.42, 0.74], [-2.05, 0.77, 0.31, 0.9], [-1.95, 0.845, 0.25, 0.985], [-1.7, 0.885, 0.21, 1.0], [-1.2, 0.905, 0.2, 0.985], [-0.4, 0.905, 0.19, 0.965],
  [0.5, 0.905, 0.19, 0.96], [1.0, 0.9, 0.2, 0.945], [1.45, 0.885, 0.2, 0.885], [1.8, 0.855, 0.21, 0.8], [1.97, 0.8, 0.24, 0.73], [2.06, 0.7, 0.3, 0.64], [2.09, 0.6, 0.38, 0.56],
]);
/** Habitacle : [y, demi-largeur en bas, demi-largeur du toit, hauteur]. */
const CABIN = curve([
  [-1.98, 0.62, 0.55, 0.93], [-1.88, 0.72, 0.58, 1.05], [-1.66, 0.775, 0.6, 1.24], [-1.38, 0.8, 0.615, 1.385], [-1.0, 0.81, 0.625, 1.445], [-0.45, 0.815, 0.63, 1.468],
  [0.0, 0.815, 0.625, 1.455], [0.28, 0.81, 0.615, 1.41], [0.6, 0.795, 0.6, 1.255], [0.92, 0.76, 0.585, 1.06], [1.12, 0.7, 0.56, 0.92],
]);

/** Section lissée : chaque point tiré de quelques points de repère. */
function ring(points, n) {
  const f = curve(points.map((p, i) => [i / (points.length - 1), ...p]));
  return Array.from({ length: n }, (_, i) => f(i / (n - 1)));
}

/** Sommets : position, normale, matière (0 caisse, 1 habitacle, 2 pneu, 3 jante), hauteur du toit à cet endroit. */
export function carMesh() {
  const at = [], index = [];
  const add = (x, y, z, nx, ny, nz, m, top = 0) => at.push(x, y, z, nx, ny, nz, m, top) / 8 - 1;
  const loft = (section, stations, n, material, topOf) => {
    const rows = stations.map((y) => ring(section(y), n).map(([x, z]) => [x, y, z]));
    // Normales prises sur la forme elle-même, puis symétrie gauche-droite.
    const normal = (i, j) => {
      const r = (a, b) => rows[clamp(a, 0, rows.length - 1)][clamp(b, 0, n - 1)], u = r(i + 1, j).map((v, k) => v - r(i - 1, j)[k]), v = r(i, j + 1).map((q, k) => q - r(i, j - 1)[k]);
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1;
      return c.map((q) => q / l);
    };
    for (const side of [1, -1]) {
      const first = at.length / 8;
      rows.forEach((row, i) => row.forEach(([x, y, z], j) => {
        const [a, b, c] = normal(i, j);
        add(x * side, y, z, a * side, b, c, material, topOf ? topOf(y) : 0);
      }));
      for (let i = 0; i < rows.length - 1; i++) {
        for (let j = 0; j < n - 1; j++) {
          const p = first + i * n + j, q = p + n;
          if (side > 0) index.push(p, q, p + 1, p + 1, q, q + 1); else index.push(p, p + 1, q, p + 1, q + 1, q);
        }
      }
    }
    // Les deux bouts sont fermés, presque plats.
    for (const row of [rows[0], rows[rows.length - 1]]) {
      const y = row[0][1], way = Math.sign(y), z = (row[0][2] + row[n - 1][2]) / 2, c = add(0, y + way * 0.012, z, 0, way, 0.05, material, topOf ? topOf(y) : 0);
      for (const side of [1, -1]) {
        const f = at.length / 8;
        for (const [x, , h] of row) add(x * side, y, h, x * side * 0.35, way, 0.05, material, topOf ? topOf(y) : 0);
        for (let j = 0; j < n - 1; j++) index.push(...(side * way > 0 ? [c, f + j, f + j + 1] : [c, f + j + 1, f + j]));
      }
    }
  };
  const steps = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  // Plus de tranches aux extrémités, là où la forme tourne vite.
  const ends = (a, b, n) => steps(0, 1, n).map((t) => a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * t)));
  loft((y) => {
    const [w, lo, hi] = BODY(y);
    return [[0, lo], [w * 0.8, lo], [w * 0.96, lo + 0.08], [w, lo + (hi - lo) * 0.42], [w * 0.992, lo + (hi - lo) * 0.68], [w * 0.95, hi - 0.05], [w * 0.84, hi], [w * 0.45, hi + 0.018], [0, hi + 0.026]];
  }, ends(-2.09, 2.09, 46), 30, 0);
  const roof = (y) => CABIN(y)[2];
  loft((y) => {
    const [low, up, hi] = CABIN(y), base = 0.9, rise = Math.max(0.01, hi - base);
    return [[low, base], [low - (low - up) * 0.34, base + rise * 0.4], [up + (low - up) * 0.22, base + rise * 0.78], [up * 0.94, base + rise * 0.955], [up * 0.6, hi], [0, hi + 0.012]];
  }, ends(-1.98, 1.12, 38), 20, 1, roof);
  // Roues : un pneu rond et une jante, à peine sorties de la caisse.
  for (const [wx, wy] of [[0.8, 1.29], [-0.8, 1.29], [0.8, -1.3], [-0.8, -1.3]]) {
    const s = Math.sign(wx), k = 28, r = 0.325, out = wx + s * 0.112, inn = wx - s * 0.1;
    const disc = (radius, x, material, nx) => {
      const c = add(x, wy, r, nx, 0, 0, material), f = at.length / 8;
      for (let i = 0; i <= k; i++) add(x, wy + Math.cos((i / k) * 2 * Math.PI) * radius, r + Math.sin((i / k) * 2 * Math.PI) * radius, nx, 0, 0, material);
      for (let i = 0; i < k; i++) index.push(...(nx > 0 ? [c, f + i, f + i + 1] : [c, f + i + 1, f + i]));
    };
    const f = at.length / 8;
    for (let i = 0; i <= k; i++) {
      const a = (i / k) * 2 * Math.PI, c = Math.cos(a), h = Math.sin(a);
      add(out, wy + c * r, r + h * r, 0, c, h, 2);
      add(inn, wy + c * r, r + h * r, 0, c, h, 2);
    }
    for (let i = 0; i < k; i++) {
      const p = f + i * 2;
      index.push(...(s > 0 ? [p, p + 1, p + 2, p + 1, p + 3, p + 2] : [p, p + 2, p + 1, p + 1, p + 2, p + 3]));
    }
    disc(r, out, 2, s);
    disc(0.225, out + s * 0.006, 3, s);
  }
  return { vertices: new Float32Array(at), indices: new Uint16Array(index) };
}

const VERTEX = `#version 300 es
in vec3 at; in vec3 normal; in vec2 kind; uniform mat4 uAll; uniform mat3 uLean; out vec3 vAt; out vec3 vNormal; out vec2 vKind;
void main() { vAt = at; vNormal = uLean * normal; vKind = kind; vec3 p = kind.x > 1.5 ? at : uLean * (at - vec3(0., 0., .45)) + vec3(0., 0., .45); gl_Position = uAll * vec4(p, 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float; in vec3 vAt; in vec3 vNormal; in vec2 vKind; out vec4 o;
uniform vec3 uPaint, uEye, uSun; uniform float uNight, uBrake, uAlpha; uniform vec2 uBlink;
float band(float a, float b, float v, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
vec3 sky(vec3 r) {
  vec3 low = mix(vec3(.42, .45, .50), vec3(.03, .04, .07), uNight), high = mix(vec3(.74, .86, 1.), vec3(.15, .21, .37), uNight), line = mix(vec3(1.), vec3(.52, .66, .98), uNight);
  float t = smoothstep(-.12, .22, r.z);
  return mix(low, high, t) + line * exp(-pow((r.z - .12) * 6., 2.)) * mix(.55, .42, uNight);
}
void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye), r = reflect(-v, n);
  float ax = abs(vAt.x), soft = max(fwidth(vAt.z), .002) * 1.2, facing = max(dot(n, v), 0.), rim = pow(1. - facing, 5.);
  vec3 env = sky(r), glow = vec3(0.);
  float sun = max(dot(n, uSun), 0.), shine = pow(max(dot(r, uSun), 0.), 90.);
  // Peinture : une couche de couleur, une couche de vernis.
  vec3 paint = uPaint * (mix(.56, .40, uNight) + mix(.50, .40, uNight) * sun + mix(.14, .12, uNight) * (n.z * .5 + .5));
  paint = mix(paint, env, .11 + .60 * rim) + shine * mix(.8, .4, uNight);
  vec3 glass = mix(vec3(.014, .020, .032), env, mix(.26, .34, uNight) * smoothstep(-.1, .9, r.z) + .62 * rim) + shine * .9;
  vec3 c = paint;
  if (vKind.x < .5) {
    // Passages de roue, joints de porte, bas de caisse.
    float arch = min(length(vAt.yz - vec2(1.29, .325)), length(vAt.yz - vec2(-1.30, .325)));
    c = mix(vec3(.012), c, max(smoothstep(.372, .372 + soft, arch), 1. - step(.55, ax)));
    float seam = min(min(abs(vAt.y - .98), abs(vAt.y + .02)), abs(vAt.y + .98));
    c *= 1. - .55 * (1. - smoothstep(.004, .012, seam)) * step(.8, ax) * step(.30, vAt.z);
    c = mix(vec3(.02), c, smoothstep(.27, .30, vAt.z));
    float front = smoothstep(1.86, 1.90, vAt.y), back = smoothstep(-1.93, -1.96, vAt.y);
    // Avant : calandre fine et optiques effilées.
    c = mix(c, vec3(.018), front * band(.36, .52, vAt.z, soft) * (1. - smoothstep(.56, .58, ax)));
    float lamp = smoothstep(1.66, 1.72, vAt.y) * band(.60 + .10 * (ax - .4), .735, vAt.z, soft) * smoothstep(.40, .43, ax);
    c = mix(c, mix(vec3(.82, .87, .93), vec3(1.), uNight), lamp);
    glow += lamp * mix(vec3(.10), vec3(1.0, 1.05, 1.15), uNight);
    // Arrière : un trait de feu sur toute la largeur, plus épais aux coins.
    float bar = back * band(.805, .835, vAt.z, soft), tail = smoothstep(-1.80, -1.86, vAt.y) * band(.765, .865, vAt.z, soft) * smoothstep(.46, .49, ax);
    float red = max(bar, tail), power = mix(.34, .85, uNight) + uBrake * 1.25;
    c = mix(c, vec3(.50, .010, .015), red);
    glow += red * vec3(1., .055, .045) * power;
    c = mix(c, vec3(.86), back * band(.50, .60, vAt.z, soft) * (1. - smoothstep(.25, .255, ax)));
    // Clignotants : un angle avant et un angle arrière, du côté où on tourne.
    float side = vAt.x > 0. ? uBlink.y : uBlink.x, corner = smoothstep(.62, .66, ax) * (max(smoothstep(1.72, 1.76, vAt.y) * band(.57, .64, vAt.z, soft), smoothstep(-1.86, -1.90, vAt.y) * band(.66, .745, vAt.z, soft)));
    c = mix(c, vec3(1., .52, .05), corner * side);
    glow += corner * side * vec3(1.5, .72, .06);
  } else if (vKind.x < 1.5) {
    float drop = vKind.y - vAt.z, roofed = 1. - smoothstep(.060, .060 + soft, drop);
    roofed *= smoothstep(-1.52, -1.48, vAt.y) * (1. - smoothstep(.20, .24, vAt.y));
    float flank = smoothstep(.42, .55, abs(n.x)), pillar = max(max(band(-.055, .035, vAt.y, .006), band(-1.02, -.95, vAt.y, .006)), 1. - smoothstep(-1.46, -1.36, vAt.y - (vAt.z - .95) * .5));
    // Baguette sombre entre les vitres et la caisse.
    vec3 body = mix(glass, vec3(.020, .024, .030), flank * pillar);
    c = mix(body, paint, roofed);
    c = mix(vec3(.03), c, smoothstep(.955, .975, vAt.z));
  } else if (vKind.x < 2.5) {
    c = vec3(.028, .030, .036) * (.5 + sun) + rim * .05;
  } else {
    vec2 q = vAt.yz - vec2(vAt.y > 0. ? 1.29 : -1.30, .325);
    float a = atan(q.y, q.x), d = length(q), spoke = smoothstep(.18, .42, abs(sin(a * 2.5))), hub = 1. - smoothstep(.045, .055, d), edge = smoothstep(.195, .205, d);
    c = mix(vec3(.05), mix(vec3(.72, .75, .80), vec3(.30, .34, .42), uNight) * (.55 + .6 * sun), max(max(1. - spoke, hub), edge));
  }
  c = c / (1. + c * .12) + glow;
  o = vec4(pow(clamp(c, 0., 1.), vec3(.92)) * uAlpha, uAlpha);
}`;

/** Au sol : l'ombre, le halo de repérage, les phares et la lueur des feux. */
const FLOOR_V = `#version 300 es
in vec2 at; uniform mat4 uAll; uniform vec4 uRect; out vec2 p; void main() { p = uRect.xy + at * uRect.zw; gl_Position = uAll * vec4(p, 0., 1.); }`;
const FLOOR_F = `#version 300 es
precision highp float; in vec2 p; out vec4 o; uniform float uNight, uBrake, uAlpha; uniform vec3 uTone; uniform vec2 uBlink;
float box(vec2 q, vec2 h, float r) { vec2 d = abs(q) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float beam(vec2 q, float x) {
  float y = q.y - 1.9; if (y < 0.) return 0.;
  float w = .34 + y * .30, c = (q.x - x * (1. + y * .05)) / w;
  return exp(-c * c * 1.6) * smoothstep(0., .5, y) * exp(-y * .26);
}
void main() {
  float s = 1. - smoothstep(-.42, .50, box(p, vec2(1.0, 2.18), .55));
  vec4 c = vec4(0., 0., 0., s * mix(.50, .66, uNight));
  float d = max(0., box(p, vec2(.92, 2.1), .6)), ring = exp(-d * 1.75) * smoothstep(2.4, 0., d);
  vec3 light = uTone * ring * mix(.50, .58, uNight);
  light += vec3(.86, .92, 1.) * (beam(p, .62) + beam(p, -.62)) * .62 * uNight;
  light += vec3(1., .06, .04) * exp(-pow(length((p - vec2(0., -2.35)) * vec2(.80, 1.25)), 2.) * 1.5) * uBrake * mix(.16, .50, uNight);
  for (int i = 0; i < 2; i++) { float x = i == 0 ? -1. : 1., on = i == 0 ? uBlink.x : uBlink.y; light += vec3(1., .56, .08) * on * (exp(-dot(p - vec2(x * 1.15, 1.7), p - vec2(x * 1.15, 1.7)) * 2.2) + exp(-dot(p - vec2(x * 1.15, -1.8), p - vec2(x * 1.15, -1.8)) * 2.2)) * .8; }
  o = vec4(light, max(c.a, max(light.r, max(light.g, light.b)) * mix(.75, .25, uNight))) * uAlpha;
}`;

const multiply = (a, b) => {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};

export class Car3D {
  id = 'car';
  type = 'custom';
  renderingMode = '3d';
  /** { lat, lon, course } ou null. */
  place = null;
  night = true;
  paint = 'white';
  /** Position seulement estimée : la voiture devient translucide. */
  ghost = false;
  tone = [0.18, 0.48, 1];
  /** -1 à gauche, 1 à droite, 0 éteint. */
  signal = 0;
  size = 1;
  working = false;

  #kit = null;
  #gl = null;
  #map = null;
  #brake = 0;
  #pitch = 0;
  #roll = 0;
  #speed = null;
  #push = 0;
  #course = 0;
  #alpha = 1;
  #color = null;

  onAdd(map, gl) {
    this.#map = map;
    try {
      // Un changement de style recrée les couches, pas la carte graphique : le modèle est déjà chargé.
      if (this.#gl !== gl) this.#kit = build(gl);
      this.#gl = gl;
      this.working = true;
    } catch (e) {
      console.warn('Voiture en volume absente :', e.message);
      this.working = false;
    }
  }

  /** Une image : freinage, roulis et tangage déduits de la vitesse et de la direction. Rend vrai s'il faut redessiner. */
  tick(dt, { speed, course }) {
    const ease = (tau) => 1 - Math.exp(-dt / tau), turn = clamp(delta(this.#course, course) / Math.max(dt, 1 / 120), -60, 60);
    // La vitesse arrive par paliers, une fois par seconde : l'accélération se lit sur l'écart avec sa version lissée.
    this.#speed = (this.#speed ?? speed) + (speed - (this.#speed ?? speed)) * ease(0.45);
    this.#course = course;
    this.#push += (clamp((speed - this.#speed) / 0.45, -9, 9) - this.#push) * ease(0.4);
    const stop = this.#push < -0.8 || speed < 0.4 ? 1 : 0, lean = clamp(speed * turn * RAD * 0.011, -0.07, 0.07), dive = clamp(this.#push * 0.011, -0.05, 0.05);
    const before = this.#brake + this.#pitch + this.#roll + this.#alpha;
    this.#brake += (stop - this.#brake) * ease(stop ? 0.05 : 0.16);
    this.#pitch += (dive - this.#pitch) * ease(0.22);
    this.#roll += (lean - this.#roll) * ease(0.22);
    this.#alpha += ((this.ghost ? 0.5 : 1) - this.#alpha) * ease(0.3);
    const p = PAINTS[this.paint]?.rgb ?? PAINTS.white.rgb;
    this.#color = this.#color ? this.#color.map((v, i) => v + (p[i] - v) * ease(0.25)) : [...p];
    return this.signal !== 0 || Math.abs(before - this.#brake - this.#pitch - this.#roll - this.#alpha) > 1e-4;
  }

  render(gl, args) {
    const kit = this.#kit, spot = this.place;
    if (!kit || !spot) return;
    const map = this.#map, main = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix ?? args;
    const lat = spot.lat * RAD, zoom = map.getZoom(), world = 512 * 2 ** zoom;
    // Une longueur en points d'écran devient une longueur sur la carte.
    const k = (SCALE * this.size) / world, a = spot.course * RAD, [s, c] = [Math.sin(a), Math.cos(a)];
    const x = (spot.lon + 180) / 360, y = 0.5 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / (2 * Math.PI);
    // Repère de la voiture : x à droite, y vers l'avant, z vers le haut.
    const all = new Float32Array(multiply(main, [k * c, k * s, 0, 0, k * s, -k * c, 0, 0, 0, 0, k, 0, x, y, 0, 1]));
    const turn = (map.getBearing() - spot.course) * RAD, tilt = map.getPitch() * RAD;
    const eye = [-Math.sin(turn) * Math.sin(tilt), -Math.cos(turn) * Math.sin(tilt), Math.cos(tilt)];
    // La lumière vient toujours du même côté de l'écran, comme pour les immeubles.
    const h = turn - 0.75, sun = [Math.sin(h) * 0.52, Math.cos(h) * 0.52, 0.68], l = Math.hypot(...sun);
    const [sp, cp, sr, cr] = [Math.sin(this.#pitch), Math.cos(this.#pitch), Math.sin(this.#roll), Math.cos(this.#roll)];
    const lean = [cr, 0, -sr, sr * sp, cp, cr * sp, sr * cp, -sp, cr * cp];
    const blink = this.signal && performance.now() % 720 < 390 ? 1 : 0, sides = [this.signal < 0 ? blink : 0, this.signal > 0 ? blink : 0];
    const night = this.night ? 1 : 0;

    const cull = gl.isEnabled(gl.CULL_FACE), depth = gl.isEnabled(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const { floor, body } = kit;
    gl.useProgram(floor.program);
    gl.bindVertexArray(kit.quad);
    gl.uniformMatrix4fv(floor.uAll, false, all);
    gl.uniform4f(floor.uRect, -5.5, -5, 11, this.night ? 18 : 10);
    gl.uniform1f(floor.uNight, night);
    gl.uniform1f(floor.uBrake, this.#brake);
    gl.uniform1f(floor.uAlpha, this.#alpha);
    gl.uniform3fv(floor.uTone, this.tone);
    gl.uniform2fv(floor.uBlink, sides);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // La voiture se dessine par-dessus les immeubles : on la voit toujours. Elle a sa propre profondeur.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(body.program);
    gl.bindVertexArray(kit.mesh);
    gl.uniformMatrix4fv(body.uAll, false, all);
    gl.uniformMatrix3fv(body.uLean, false, lean);
    gl.uniform3fv(body.uPaint, this.#color ?? PAINTS.white.rgb);
    gl.uniform3fv(body.uEye, eye);
    gl.uniform3f(body.uSun, sun[0] / l, sun[1] / l, sun[2] / l);
    gl.uniform1f(body.uNight, night);
    gl.uniform1f(body.uBrake, this.#brake);
    gl.uniform1f(body.uAlpha, this.#alpha);
    gl.uniform2fv(body.uBlink, sides);
    gl.drawElements(gl.TRIANGLES, kit.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    if (cull) gl.enable(gl.CULL_FACE);
    if (!depth) gl.disable(gl.DEPTH_TEST);
  }
}

function program(gl, vertex, fragment, names) {
  const make = (type, text) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fragment));
  names.forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'programme');
  const out = { program: p };
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    out[name] = gl.getUniformLocation(p, name);
  }
  return out;
}

function build(gl) {
  const { vertices, indices } = carMesh(), mesh = gl.createVertexArray(), quad = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { mesh, quad, count: indices.length, body: program(gl, VERTEX, FRAGMENT, ['at', 'normal', 'kind']), floor: program(gl, FLOOR_V, FLOOR_F, ['at']) };
}
