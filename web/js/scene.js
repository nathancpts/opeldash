// La route devant toi, en volume : ta voiture, la chaussée avec ses vrais virages, et ton trajet peint dessus en bleu.
// Repère : x vers la gauche, y vers le haut, z vers l'avant, en mètres ; la voiture est à l'origine.
import { clamp } from './geo.js';
import { BODIES, PAINTS, RAD, Vehicle, buffer, carFile, mul, program, spinX, spinZ } from './vehicle.js';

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
  float path = smoothstep(2.3, 5.5, s) * (1. - smoothstep(60., 120., s)) * uRoute, core = 1. - smoothstep(.98, 1.06 + fwidth(t), a), w = fract((s - uNow * 14.) / 46.), wave = pow(smoothstep(0., .62, w) * (1. - smoothstep(.62, 1., w)), 2.2);
  vec3 light = vec3(0.);
  c = mix(c, uTone, core * path * mix(.94, .90, uNight));
  c += uTone * wave * core * path * .5;
  light += uTone * exp(-max(0., a - 1.) * 2.6) * path * mix(.10, .22, uNight) * (1. - core);
  // Danger devant : la voie rougit à sa vraie distance.
  float peril = smoothstep(uHazard.x - 2., uHazard.x + 2., s) * (1. - smoothstep(uHazard.y - 2., uHazard.y + 2., s)) * (1. - smoothstep(1.55, 1.7, a));
  c = mix(c, uAlarm, peril * mix(.86, .8, uNight));
  c = mix(c, mix(vec3(.93, .95, .98), vec3(.72, .78, .90), uNight), paint * (1. - core * path) * mix(.94, .8, uNight));
  light += vec3(.80, .88, 1.) * (beam(.74) + beam(-.74)) * uLight * .55;
  vec2 b = vec2(t * .8, (s + 2.5) * 1.1);
  light += vec3(1., .05, .035) * exp(-dot(b, b) * 1.1) * (uBrake * mix(.22, .42, uNight) + uNight * .09);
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

const lens = (fov, aspect, low = 0, near = 0.2, far = 400) => {
  const f = 1 / Math.tan((fov * RAD) / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, low, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
};
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const look = (eye, to) => {
  const z = unit(eye.map((v, i) => v - to[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
};

/** Points de vue, derrière la voiture : hauteur en degrés, distance, ouverture, point visé en avant de la voiture, sa hauteur, et de combien il descend dans l'image. */
export const VIEWS = {
  drive: { rise: 11.6, away: 13.6, fov: 32, ahead: 2.6, up: 0.75, low: 0.25 },
  fast: { rise: 9.8, away: 14.6, fov: 36, ahead: 3.6, up: 0.9, low: 0.25 },
};

/** Un point tous les deux mètres : la route telle qu'elle est vraiment devant la voiture, dans son repère, angles adoucis. */
export function ahead(car, count = 90) {
  const t = car.trace;
  if (!t || !car.here) return null;
  const { line, at } = t, from = line.position(at), m = 111194.93, k = m * Math.cos(from.lat * RAD), a = car.course * RAD, [s, c] = [Math.sin(a), Math.cos(a)];
  let out = [], last = null;
  for (let i = 0; i < count; i++) {
    const d = at + i * 2;
    if (d > line.length) {
      // Bout du tracé : la route continue tout droit.
      const p = out[out.length - 1] ?? [0, 0], q = out[out.length - 2] ?? [0, -2];
      out.push([2 * p[0] - q[0], 2 * p[1] - q[1]]);
      continue;
    }
    last = line.position(d);
    const e = (last.lon - from.lon) * k, n = (last.lat - from.lat) * m;
    out.push([-(e * c - n * s), e * s + n * c]);
  }
  for (let pass = 0; pass < 4; pass++) out = out.map((p, i) => (i === 0 || i === count - 1 ? p : [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4]));
  return out;
}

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

  #gl = null;
  #kit = null;
  #canvas;
  #size = { w: 0, h: 0 };
  #view = { ...VIEWS.drive };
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

  constructor(canvas, { body = 'compact' } = {}) {
    this.#canvas = canvas;
    this.#body = body;
    this.#load().catch((e) => console.warn('Voiture en volume absente :', e.message));
  }

  #body;
  /** Modèle choisi dans les réglages. */
  set body(name) {
    if (!BODIES[name] || name === this.#body) return;
    this.#body = name;
    if (this.#kit) this.#swap(name).catch((e) => console.warn('Voiture en volume absente :', e.message));
  }

  async #swap(name) {
    const [model, picture] = await Promise.all([carFile(name), photo(BODIES[name].shade)]);
    if (name !== this.#body || !this.#kit) return;
    const gl = this.#gl;
    this.#kit.car.dispose();
    this.#kit.car = new Vehicle(gl, model);
    gl.bindTexture(gl.TEXTURE_2D, this.#kit.shadow);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  }

  async #load() {
    const name = this.#body, canvas = this.#canvas, gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2');
    if (!this.#gl) {
      this.#gl = gl;
      // L'iPad reprend parfois la puce graphique d'une appli restée derrière une autre. Quand il la rend, tout ce qui y était est à refaire.
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.working = false;
        this.#kit = null;
      });
      canvas.addEventListener('webglcontextrestored', () => this.#load().catch(() => {}));
    }
    const [model, picture] = await Promise.all([carFile(name), photo(BODIES[name].shade)]);
    if (gl.isContextLost()) return;
    this.#kit = build(gl, model, picture);
    this.working = true;
    this.onReady?.();
    if (name !== this.#body) this.#swap(this.#body).catch(() => {});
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
    const to = mixView(VIEWS.drive, VIEWS.fast, clamp((speed - 14) / 20, 0, 1)), v = this.#view, k = ease(0.55);
    for (const n of Object.keys(to)) v[n] += (to[n] - v[n]) * k;
    // Freinage lu sur la vitesse : l'écart avec sa version lissée.
    this.#slow += (speed - this.#slow) * ease(0.45);
    this.#push += (clamp((speed - this.#slow) / 0.45, -9, 9) - this.#push) * ease(0.4);
    const stop = this.#push < -0.8 || (speed < 0.4 && this.#still < 30) ? 1 : 0;
    this.#brake += (stop - this.#brake) * ease(stop ? 0.05 : 0.16);
    this.#travel = (this.#travel + speed * dt) % 1200;
    this.#wheel = (this.#wheel + (speed * dt) / this.#kit.car.radius) % (2 * Math.PI);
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
    const gl = this.#gl, { car, road, shade, halo, quad, shadow } = this.#kit, v = this.#view, { width: w, height: h } = this.#canvas, night = this.night ? 1 : 0;
    const rise = v.rise * RAD, to = [0, v.up, v.ahead];
    const eye = [0, to[1] + Math.sin(rise) * v.away, to[2] - Math.cos(rise) * v.away];
    const cam = mul(lens(v.fov, w / h, v.low), look(eye, to));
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
    const drawCar = (flip) => car.draw({ cam, lean, color: this.#color, eye, night, brake: this.#brake, sides, fade: this.#fade, flip, steer: this.#steer, roll: this.#wheel });
    gl.enable(gl.DEPTH_TEST);
    drawCar(-1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);

    gl.useProgram(shade.program);
    gl.bindVertexArray(quad);
    gl.uniformMatrix4fv(shade.uCam, false, cam);
    const { grow, rear: lamp, front } = car.body;
    gl.uniform4f(shade.uRect, -1.8 * grow[0], -2.76 * grow[2], 3.6 * grow[0], 6 * grow[2]);
    gl.uniform1f(shade.uForce, (this.night ? 0.95 : 0.9) * this.#fade);
    gl.bindTexture(gl.TEXTURE_2D, shadow);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.DEPTH_TEST);
    drawCar(1);

    // Éclat des feux, seulement quand ils regardent vers nous.
    gl.depthMask(false);
    gl.useProgram(halo.program);
    gl.bindVertexArray(quad);
    gl.uniformMatrix4fv(halo.uCam, false, cam);
    const flare = (place, size, tone, power) => {
      if (power <= 0.01) return;
      const spot = place;
      const facing = clamp(dot(unit(eye.map((e, i) => e - spot[i])), [0, 0.12, Math.sign(spot[2])]) * 1.6, 0, 1), k = (size * h) / Math.hypot(...eye.map((e, i) => e - spot[i])) / 100;
      gl.uniform3fv(halo.uSpot, spot);
      gl.uniform2f(halo.uSize, (k * 2.4) / w, (k * 1.2) / h);
      gl.uniform3fv(halo.uTone, tone.map((c) => c * power * facing));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const rear = (night ? 0.2 : 0.01) + this.#brake * (night ? 0.42 : 0.3);
    for (const s of [1, -1]) flare([lamp[0] * s, lamp[1], lamp[2]], 150, [1, 0.07, 0.05], rear);
    for (const s of [1, -1]) flare([front[0] * s, front[1], front[2]], 300, [0.72, 0.84, 1], night ? 0.75 : 0.12);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}

const photo = (src) => new Promise((ok, no) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = no;
  i.src = src;
});

function mixView(a, b, t) {
  const o = {};
  for (const k of Object.keys(a)) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
}

function build(gl, model, picture) {
  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  buffer(gl, gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const road = { ...program(gl, ROAD_V, ROAD_F, ['at', 'st']), vao: gl.createVertexArray(), data: new Float32Array(STEPS.length * 8) };
  gl.bindVertexArray(road.vao);
  road.buffer = buffer(gl, gl.ARRAY_BUFFER, road.data, gl.DYNAMIC_DRAW);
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
  return { quad, road, shadow, car: new Vehicle(gl, model), shade: program(gl, SHADE_V, SHADE_F, ['at']), halo: program(gl, HALO_V, HALO_F, ['at']) };
}
