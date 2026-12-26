// La route devant toi, en volume : ta voiture, la chaussée avec ses vrais virages, et ton trajet peint dessus en bleu.
// Repère : x vers la gauche, y vers le haut, z vers l'avant, en mètres ; la voiture est à l'origine.
import { clamp } from './geo.js';

const RAD = Math.PI / 180;

/** Peintures. */
export const PAINTS = {
  white: { title: 'Blanc', rgb: [0.86, 0.87, 0.89], metal: 0.12 },
  black: { title: 'Noir', rgb: [0.012, 0.013, 0.016], metal: 0.3 },
  grey: { title: 'Gris', rgb: [0.17, 0.18, 0.2], metal: 0.75 },
  blue: { title: 'Bleu', rgb: [0.012, 0.09, 0.42], metal: 0.6 },
  red: { title: 'Rouge', rgb: [0.46, 0.006, 0.014], metal: 0.55 },
  green: { title: 'Vert', rgb: [0.006, 0.13, 0.075], metal: 0.6 },
  sand: { title: 'Sable', rgb: [0.5, 0.38, 0.23], metal: 0.6 },
};

const LIGHT = `
float band(float v, float a, float b, float e) { return smoothstep(a - e, a + e, v) * (1. - smoothstep(b - e, b + e, v)); }
/* Studio photo autour de la voiture : un ciel doux, deux longs panneaux lumineux au-dessus, un mur clair derrière. \`s\` : flou du reflet. */
vec3 studio(vec3 d, float s) {
  vec3 dark = mix(vec3(.010, .012, .018), vec3(.060, .074, .108), smoothstep(-.05, .95, d.y));
  vec3 fair = mix(vec3(.50, .53, .58), vec3(.90, .94, 1.), smoothstep(-.08, .55, d.y));
  vec3 c = mix(fair, dark, uNight);
  c = mix(c, mix(vec3(.16, .17, .19), vec3(.004, .005, .008), uNight), 1. - smoothstep(-.10 - s * .5, .03 + s * .5, d.y));
  float up = max(d.y, .02), e = .07 + s * 1.3; vec2 p = d.xz / up;
  float strips = band(abs(p.x), .42, 1.02, e) * (1. - smoothstep(3.2 - e, 3.2 + e * 2., abs(p.y))) * smoothstep(.02, .2, d.y);
  c += strips * mix(vec3(1.05), vec3(.92, 1.0, 1.16), uNight) * mix(.62, 1.05, uNight) / (1. + s * 1.7);
  float side = band(d.y, .10, .27, .05 + s * .5) * smoothstep(.35, .95, abs(d.x));
  c += side * mix(vec3(.55), vec3(.30, .44, .80), uNight) * mix(.4, .85, uNight);
  float back = band(d.y, .16, .42, .06 + s * .5) * smoothstep(.45, .95, -d.z);
  c += back * mix(vec3(.5), vec3(.46, .56, .80), uNight) * mix(.35, .55, uNight);
  return c;
}`;

const CAR_V = `#version 300 es
in vec3 at; in vec4 nor; uniform mat4 uCam, uPart; uniform float uFlip; out vec3 vP, vN; out float vAo;
void main() { vec4 p = uPart * vec4(at * 2.6, 1.); vP = p.xyz; vN = mat3(uPart) * nor.xyz; vAo = nor.w; p.y *= uFlip; gl_Position = uCam * p; }`;

const CAR_F = `#version 300 es
precision highp float; in vec3 vP, vN; in float vAo; out vec4 o;
uniform vec3 uPaint, uEye; uniform float uMetal, uNight, uBrake, uFlip, uFade; uniform vec2 uBlink; uniform int uKind;
${LIGHT}
vec3 tone(vec3 c) { c *= mix(1.06, 1.22, uNight); return clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.); }
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP); if (dot(n, v) < 0.) n = -n;
  vec3 r = reflect(-v, n); float nv = clamp(dot(n, v), 0., 1.), f = pow(1. - nv, 5.), ao = clamp(vAo, 0., 1.), so = clamp(ao * 1.25 - .12, 0., 1.);
  // Le reflet s'éteint là où la voiture se cache elle-même le ciel.
  so *= smoothstep(-.35, .12, r.y + ao * .4);
  vec3 soft = studio(normalize(n + vec3(0., .25, 0.)), .9), c = vec3(0.), glow = vec3(0.);
  if (uKind == 0) {
    vec3 base = uPaint * soft * mix(1.0, .55, uMetal) * ao;
    vec3 flake = uPaint * studio(r, .34) * uMetal * 1.5 * so;
    c = base + flake + studio(r, .015) * (.045 + .80 * f) * so;
  } else if (uKind == 1) {
    c = vec3(.012, .013, .016) * soft + studio(r, .10) * (.05 + .55 * f) * so;
  } else if (uKind == 2) {
    c = mix(vec3(.020, .026, .034), vec3(.004, .006, .010), uNight) + studio(r, .01) * (.075 + .85 * f) * so;
  } else if (uKind == 3) {
    c = vec3(.016) * soft * ao + studio(r, .5) * .025 * so;
  } else if (uKind == 4) {
    c = vec3(.05) + vec3(.9, .95, 1.) * .4; glow = mix(vec3(.55), vec3(1.7, 1.85, 2.1), uNight);
  } else if (uKind == 5) {
    c = vec3(.16, .004, .006); glow = vec3(1.9, .055, .05) * (mix(.10, .55, uNight) + uBrake * 1.5);
  } else if (uKind == 6) {
    float on = vP.x > 0. ? uBlink.x : uBlink.y; c = vec3(.10, .04, .005); glow = vec3(2.3, .95, .06) * on;
  } else if (uKind == 7) {
    c = vec3(.017, .018, .020) * soft * ao + studio(r, .6) * .03 * so;
  } else if (uKind == 8) {
    c = vec3(.10, .105, .115) * soft * ao + studio(r, .16) * vec3(.30, .31, .34) * so;
  } else {
    c = vec3(.50, .52, .55) * studio(r, .22) * so + vec3(.04) * soft;
  }
  c = tone(c + glow);
  float a = uFade;
  if (uFlip < 0.) a *= .34 * exp(-vP.y * 2.6);
  o = vec4(pow(c, vec3(1. / 2.2)) * a, a);
}`;

/** Matière de chaque pièce du fichier. */
const KINDS = { peinture: 0, bas: 1, toit: 2, vitre: 2, noir: 3, interieur: 3, phare: 4, stop: 5, clignotant: 6, pneu: 7, rayons: 8, jante: 9, disque: 9, etrier: 8 };
const WHEEL = ['pneu', 'rayons', 'jante', 'disque', 'etrier'];

const ROAD_V = `#version 300 es
in vec2 at; in vec2 st; uniform mat4 uCam; out vec2 vS; void main() { vS = st; gl_Position = uCam * vec4(at.x, 0., at.y, 1.); }`;
const ROAD_F = `#version 300 es
precision highp float; in vec2 vS; out vec4 o;
uniform float uNight, uBrake, uTravel, uRoute, uLight, uNow; uniform vec3 uTone; uniform vec2 uBlink, uHazard; uniform vec3 uAlarm;
float line(float t, float w) { float f = max(fwidth(t), .004); return 1. - smoothstep(w - f * .5, w + f, abs(t)); }
float beam(float x) { float y = vS.x - 2.4; if (y < 0.) return 0.; float w = .42 + y * .24, c = (vS.y - x * (1. + y * .04)) / w; return exp(-c * c * 1.5) * smoothstep(0., 1.4, y) * exp(-y * .085); }
void main() {
  float s = vS.x, t = vS.y, a = abs(t);
  // La chaussée du logo : un ruban sombre qui se perd au loin, et s'efface sous la voiture.
  float far = exp(-max(0., s - 8.) * mix(.030, .034, uNight)), near = smoothstep(-9.5, -2.2, s), edge = 1. - smoothstep(4.75, 5.55, a);
  vec3 c = mix(vec3(.070, .082, .105), vec3(.060, .070, .094), uNight);
  float alpha = edge * near * mix(1., far, .92) * mix(.96, .92, uNight);
  float m = fwidth(s) * .8 + .03, k = mod(s + uTravel, 12.), dash = smoothstep(0., m, k) * (1. - smoothstep(4.4, 4.4 + m, k));
  float paint = max(line(a - 1.78, .075) * dash, line(a - 4.95, .075) * .8);
  // Trajet : un tapis de lumière, avec une onde qui file vers l'avant.
  float path = smoothstep(2.3, 5.5, s) * (1. - smoothstep(60., 120., s)) * uRoute, core = 1. - smoothstep(.98, 1.06 + fwidth(t), a), wave = pow(fract((s - uNow * 16.) / 34.), 6.);
  vec3 light = vec3(0.);
  c = mix(c, uTone, core * path * mix(.94, .90, uNight));
  c += uTone * wave * core * path * .5;
  light += uTone * exp(-max(0., a - 1.) * 2.6) * path * mix(.10, .22, uNight) * (1. - core);
  // Danger devant : la voie rougit à sa vraie distance.
  float peril = smoothstep(uHazard.x - 2., uHazard.x + 2., s) * (1. - smoothstep(uHazard.y - 2., uHazard.y + 2., s)) * (1. - smoothstep(1.55, 1.7, a));
  c = mix(c, uAlarm, peril * .92);
  c = mix(c, mix(vec3(.93, .95, .98), vec3(.72, .78, .90), uNight), paint * (1. - core * path) * mix(.94, .8, uNight));
  light += vec3(.80, .88, 1.) * (beam(.74) + beam(-.74)) * uLight * .55;
  vec2 b = vec2(t * .8, (s + 2.5) * 1.1);
  light += vec3(1., .05, .035) * exp(-dot(b, b) * 1.1) * (uBrake * mix(.35, .75, uNight) + uNight * .13);
  light += vec3(1., .5, .05) * (uBlink.x * exp(-dot(vec2(t - 1.5, (s + 1.6) * .8), vec2(t - 1.5, (s + 1.6) * .8)) * 1.6) + uBlink.y * exp(-dot(vec2(t + 1.5, (s + 1.6) * .8), vec2(t + 1.5, (s + 1.6) * .8)) * 1.6)) * .7;
  light *= near * mix(1., far, .5) * edge;
  o = vec4(c * alpha + light, alpha);
}`;

const SHADE_V = `#version 300 es
in vec2 at; uniform mat4 uCam; uniform vec4 uRect; out vec2 p; void main() { p = at; gl_Position = uCam * vec4(uRect.x + at.x * uRect.z, .004, uRect.y + at.y * uRect.w, 1.); }`;
const SHADE_F = `#version 300 es
precision mediump float; in vec2 p; out vec4 o; uniform sampler2D uTex; uniform float uForce; void main() { o = vec4(0., 0., 0., texture(uTex, p).r * uForce); }`;
const HALO_V = `#version 300 es
in vec2 at; uniform mat4 uCam; uniform vec3 uSpot; uniform vec2 uSize; out vec2 p; void main() { p = at * 2. - 1.; vec4 c = uCam * vec4(uSpot, 1.); c.xy += p * uSize * c.w; c.z -= .02 * c.w; gl_Position = c; }`;
const HALO_F = `#version 300 es
precision mediump float; in vec2 p; out vec4 o; uniform vec3 uTone; void main() { float d = 1. - min(1., length(p)); o = vec4(uTone * (d * d * d * .8 + pow(d, 9.) * .8), 0.); }`;

// -------------------------------------------------------------- Petits calculs de matrices (en colonnes)
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const lens = (fov, aspect, near = 0.2, far = 400) => {
  const f = 1 / Math.tan((fov * RAD) / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
};
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const look = (eye, to) => {
  const z = unit(eye.map((v, i) => v - to[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
};
const spinX = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
const spinY = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const spinZ = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
const move = (x, y, z, sx = 1) => [sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

/** Points de vue : [tour en degrés depuis l'arrière, hauteur en degrés, distance, ouverture, point visé en avant de la voiture, sa hauteur]. */
export const VIEWS = {
  drive: { turn: 0, rise: 16.5, away: 13.6, fov: 32, ahead: 2.6, up: 0.75 },
  fast: { turn: 0, rise: 13.5, away: 14.4, fov: 37, ahead: 3.8, up: 0.95 },
  parked: { turn: 214, rise: 9, away: 11, fov: 29, ahead: 0.15, up: 0.3 },
};

/** Tranches de la chaussée, plus serrées près de la voiture. */
const STEPS = Array.from({ length: 96 }, (_, i) => -12 + 12 * (i / 14) + (i > 14 ? ((i - 14) / 81) ** 1.7 * 170 : 0));
const HALF = 5.6;

export class Scene {
  night = true;
  paint = 'white';
  /** m/s */
  speed = 0;
  /** -1 à gauche, 1 à droite. */
  signal = 0;
  /** Vrai pendant un guidage : la voie à suivre est en bleu. */
  guiding = false;
  tone = [0.16, 0.45, 1];
  /** Perturbation devant : { from, to, color } en mètres, ou null. */
  hazard = null;
  /** GPS perdu : la voiture devient translucide. */
  ghost = false;
  working = false;
  parked = true;

  #gl = null;
  #kit = null;
  #canvas;
  #size = { w: 0, h: 0 };
  #view = { ...VIEWS.parked };
  #held = null;
  #spin = { turn: 0, rise: 0, until: 0 };
  #travel = 0;
  #wheel = 0;
  #steer = 0;
  #brake = 0;
  #slow = 0;
  #push = 0;
  #tilt = 0;
  #fade = 1;
  #route = 0;
  #color = null;
  #bend = new Float32Array(STEPS.length);
  #still = 0;
  #now = 0;

  constructor(canvas, { source = 'img/voiture.bin', shade = 'img/voiture-ombre.png' } = {}) {
    this.#canvas = canvas;
    this.#load(source, shade).catch((e) => console.warn('Voiture en volume absente :', e.message));
    canvas.addEventListener('pointerdown', (e) => {
      this.#held = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.#held) return;
      this.#spin.turn -= (e.clientX - this.#held.x) * 0.55;
      this.#spin.rise = clamp(this.#spin.rise + (e.clientY - this.#held.y) * 0.25, -7, 48);
      this.#held = { x: e.clientX, y: e.clientY };
      this.#spin.until = this.#now + 6;
    });
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { this.#held = null; });
  }

  async #load(source, shade) {
    const gl = this.#canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2');
    const [raw, picture] = await Promise.all([fetch(source).then((r) => r.arrayBuffer()), new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = shade; })]);
    const n = new DataView(raw).getUint32(0, true), info = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)));
    this.#kit = build(gl, info, raw.slice(4 + n), picture);
    this.#gl = gl;
    this.#canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.working = false; });
    this.working = true;
    this.onReady?.();
  }

  /** Forme de la route devant : écart latéral en mètres (vers la gauche) à une distance donnée. `at(d)` rend { x, z } dans le repère de la voiture. */
  set road(points) { this.#points = points; }
  #points = null;

  #resize() {
    const { clientWidth: w, clientHeight: h } = this.#canvas, k = Math.min(2, globalThis.devicePixelRatio || 1);
    if (w === this.#size.w && h === this.#size.h) return w > 10 && h > 10;
    this.#size = { w, h };
    this.#canvas.width = Math.round(w * k);
    this.#canvas.height = Math.round(h * k);
    return w > 10 && h > 10;
  }

  /** Avance d'une image. `dt` en secondes. */
  frame(now, dt) {
    this.#now = now;
    if (!this.working || !this.#resize()) return;
    const ease = (tau) => 1 - Math.exp(-dt / tau), { speed } = this;
    this.#still = speed < 0.4 ? this.#still + dt : 0;
    this.parked = this.#still > 5 && !this.guiding;
    const to = this.parked ? VIEWS.parked : mixView(VIEWS.drive, VIEWS.fast, clamp((speed - 14) / 20, 0, 1)), v = this.#view, k = ease(this.parked ? 0.9 : 0.55);
    // La caméra tourne par le plus court chemin, et la voiture garée pivote très lentement.
    const sway = this.parked ? Math.sin(now * 0.16) * 16 : 0;
    v.turn += ((((to.turn + sway - v.turn) % 360) + 540) % 360 - 180) * k;
    for (const n of ['rise', 'away', 'fov', 'ahead', 'up']) v[n] += (to[n] - v[n]) * k;
    if (!this.#held && now > this.#spin.until) {
      this.#spin.turn += (Math.round(this.#spin.turn / 360) * 360 - this.#spin.turn) * ease(0.5);
      this.#spin.rise += -this.#spin.rise * ease(0.5);
    }
    // Freinage lu sur la vitesse : l'écart avec sa version lissée.
    this.#slow += (speed - this.#slow) * ease(0.45);
    this.#push += (clamp((speed - this.#slow) / 0.45, -9, 9) - this.#push) * ease(0.4);
    const stop = this.#push < -0.8 || (speed < 0.4 && this.#still < 30) ? 1 : 0;
    this.#brake += (stop - this.#brake) * ease(stop ? 0.05 : 0.16);
    this.#travel = (this.#travel + speed * dt) % 1200;
    this.#wheel += (speed * dt) / 0.384;
    this.#route += ((this.guiding ? 1 : 0) - this.#route) * ease(0.35);
    this.#fade += ((this.ghost ? 0.45 : 1) - this.#fade) * ease(0.3);
    const p = PAINTS[this.paint] ?? PAINTS.white;
    this.#color = this.#color ? this.#color.map((c, i) => c + ([...p.rgb, p.metal][i] - c) * ease(0.25)) : [...p.rgb, p.metal];
    this.#lay(ease(0.12));
    this.#draw();
  }

  /** Pose le ruban de la chaussée sur la vraie forme de la route, adoucie. */
  #lay(k) {
    const { gl, road } = { gl: this.#gl, road: this.#kit.road }, out = road.data, pts = this.#points;
    const at = (d) => {
      if (!pts || d <= 0) return [0, d];
      const i = Math.min(pts.length - 1, d / 2), a = pts[Math.floor(i)], b = pts[Math.min(pts.length - 1, Math.floor(i) + 1)], f = i - Math.floor(i);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    };
    let steer = 0;
    STEPS.forEach((d, i) => {
      const [x, z] = at(d), a = at(d - 1.2), b = at(d + 1.2), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
      if (d > 5 && !steer) steer = Math.atan2(b[0] - a[0], b[1] - a[1]);
      for (const [j, t] of [[0, HALF], [1, -HALF]]) out.set([x + nx * t, z + nz * t, d, t], (i * 2 + j) * 4);
    });
    this.#steer += (clamp(steer * 0.9, -0.5, 0.5) - this.#steer) * k;
    gl.bindBuffer(gl.ARRAY_BUFFER, road.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out);
  }

  #draw() {
    const gl = this.#gl, { car, road, shade, halo, parts, quad, shadow, hubs } = this.#kit, v = this.#view, { width: w, height: h } = this.#canvas, night = this.night ? 1 : 0;
    const turn = (v.turn + this.#spin.turn) * RAD, rise = clamp(v.rise + this.#spin.rise, 3, 70) * RAD, to = [0, v.up, v.ahead];
    const eye = [to[0] + Math.sin(turn) * Math.cos(rise) * v.away, to[1] + Math.sin(rise) * v.away, to[2] - Math.cos(turn) * Math.cos(rise) * v.away];
    const cam = mul(lens(v.fov, w / h), look(eye, to));
    const blink = this.signal && (this.#now * 1000) % 720 < 390 ? 1 : 0, sides = [this.signal < 0 ? blink : 0, this.signal > 0 ? blink : 0], lit = this.night ? 1 : 0;

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    // Chaussée
    gl.useProgram(road.program);
    gl.bindVertexArray(road.vao);
    gl.uniformMatrix4fv(road.uCam, false, cam);
    for (const [n, x] of [['uNight', night], ['uBrake', this.#brake], ['uTravel', this.#travel], ['uRoute', this.#route], ['uLight', lit], ['uNow', this.#now % 1000]]) gl.uniform1f(road[n], x);
    gl.uniform3fv(road.uTone, this.tone);
    gl.uniform2fv(road.uBlink, sides);
    gl.uniform2f(road.uHazard, this.hazard?.from ?? 1e4, this.hazard?.to ?? 1e4);
    gl.uniform3fv(road.uAlarm, this.hazard?.color ?? [1, 0.2, 0.15]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, STEPS.length * 2);

    // La voiture, d'abord dans le reflet du sol, puis pour de vrai.
    const lean = mul(spinZ(-this.#steer * clamp(this.speed / 20, 0, 1) * 0.06), spinX(clamp(-this.#push * 0.004, -0.02, 0.02)));
    gl.useProgram(car.program);
    gl.uniformMatrix4fv(car.uCam, false, cam);
    gl.uniform3fv(car.uPaint, this.#color.slice(0, 3));
    gl.uniform1f(car.uMetal, this.#color[3]);
    gl.uniform3fv(car.uEye, eye);
    gl.uniform1f(car.uNight, night);
    gl.uniform1f(car.uBrake, this.#brake);
    gl.uniform2fv(car.uBlink, sides);
    gl.uniform1f(car.uFade, this.#fade);
    const drawCar = (flip) => {
      gl.uniform1f(car.uFlip, flip);
      for (const [name, part] of Object.entries(parts)) {
        gl.uniform1i(car.uKind, KINDS[name]);
        gl.bindVertexArray(part.vao);
        if (!WHEEL.includes(name)) {
          gl.uniformMatrix4fv(car.uPart, false, lean);
          gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0);
          continue;
        }
        for (const [x, y, z] of hubs) {
          const side = Math.sign(x), turned = z > 0 ? spinY(this.#steer) : null, roll = name === 'etrier' ? null : spinX(this.#wheel % (2 * Math.PI));
          let m = move(x, y, z, 1);
          if (turned) m = mul(m, turned);
          m = mul(m, move(0, 0, 0, side));
          if (roll) m = mul(m, roll);
          gl.uniformMatrix4fv(car.uPart, false, new Float32Array(m));
          gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0);
        }
      }
    };
    gl.enable(gl.DEPTH_TEST);
    drawCar(-1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);

    gl.useProgram(shade.program);
    gl.bindVertexArray(quad);
    gl.uniformMatrix4fv(shade.uCam, false, cam);
    gl.uniform4f(shade.uRect, -1.8, -2.76, 3.6, 6);
    gl.uniform1f(shade.uForce, (this.night ? 0.95 : 0.9) * this.#fade);
    gl.bindTexture(gl.TEXTURE_2D, shadow);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(car.program);
    drawCar(1);

    // Éclat des feux, seulement quand ils regardent vers nous.
    gl.depthMask(false);
    gl.useProgram(halo.program);
    gl.bindVertexArray(quad);
    gl.uniformMatrix4fv(halo.uCam, false, cam);
    const flare = (spot, size, tone, power) => {
      if (power <= 0.01) return;
      const facing = clamp(dot(unit(eye.map((e, i) => e - spot[i])), [0, 0.12, Math.sign(spot[2])]) * 1.6, 0, 1), k = (size * h) / Math.hypot(...eye.map((e, i) => e - spot[i])) / 100;
      gl.uniform3fv(halo.uSpot, spot);
      gl.uniform2f(halo.uSize, (k * 2.4) / w, (k * 1.2) / h);
      gl.uniform3fv(halo.uTone, tone.map((c) => c * power * facing));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const rear = (night ? 0.34 : 0.02) + this.#brake * (night ? 0.75 : 0.45);
    for (const x of [0.5, -0.5, 0]) flare([x, 0.965, -1.62], 260, [1, 0.07, 0.05], rear * (x ? 0.9 : 0.6));
    for (const x of [0.68, -0.68]) flare([x, 0.655, 2.24], 320, [0.72, 0.84, 1], night ? 0.75 : 0.12);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}

function mixView(a, b, t) {
  const o = {};
  for (const k of Object.keys(a)) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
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

function build(gl, info, blob, picture) {
  const parts = {}, put = (type, data, use = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    gl.bindBuffer(type, b);
    gl.bufferData(type, data, use);
    return b;
  };
  for (const [name, [at, points, count]] of Object.entries(info.groupes)) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    put(gl.ARRAY_BUFFER, new Uint8Array(blob, at, points * 12));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, 4, points * 8);
    put(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(blob.slice(at + points * 12, at + points * 12 + count * 2)));
    parts[name] = { vao, count };
  }
  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  put(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const road = { ...program(gl, ROAD_V, ROAD_F, ['at', 'st']), vao: gl.createVertexArray(), data: new Float32Array(STEPS.length * 8) };
  gl.bindVertexArray(road.vao);
  road.buffer = put(gl.ARRAY_BUFFER, road.data, gl.DYNAMIC_DRAW);
  for (const i of [0, 1]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 16, i * 8);
  }
  gl.bindVertexArray(null);
  const shadow = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadow);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return { parts, quad, road, shadow, hubs: info.moyeux, car: program(gl, CAR_V, CAR_F, ['at', 'nor']), shade: program(gl, SHADE_V, SHADE_F, ['at']), halo: program(gl, HALO_V, HALO_F, ['at']) };
}
