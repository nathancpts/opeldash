// Ta voiture posée sur la carte : tournée comme elle, à une taille accordée aux rues, avec son ombre, ses phares la nuit,
// ses feux stop et ses clignotants.
import { clamp, delta } from './geo.js';
import { BODIES, PAINTS, RAD, Vehicle, buffer, carFile, mul, program, spinX, spinZ } from './vehicle.js';

/** Tailles au choix : points de l'écran pour un mètre de voiture, à l'échelle d'une rue (zoom 17). */
export const SPANS = { small: { title: 'Petite', k: 10 }, normal: { title: 'Normale', k: 15.5 }, large: { title: 'Grande', k: 23 } };

/** Points de l'écran pour un mètre : la voiture grandit avec les rues quand on s'approche, et reste visible de loin. Jamais plus petite qu'en vrai. */
export const scaleAt = (zoom, lat, span = 'normal') => Math.max((SPANS[span] ?? SPANS.normal).k * clamp(1.2 ** (zoom - 17), 0.74, 2.4), (512 * 2 ** zoom) / (40075016.686 * Math.cos(lat * RAD)));

/** Au sol : l'ombre, un halo discret à la couleur du trajet, les phares et la lueur des feux. x vers la gauche, y vers l'avant. */
const FLOOR_V = `#version 300 es
in vec2 at; uniform mat4 uAll; uniform vec4 uRect; out vec2 p; void main() { p = uRect.xy + at * uRect.zw; gl_Position = uAll * vec4(p.x, 0., p.y, 1.); }`;
const FLOOR_F = `#version 300 es
precision highp float; in vec2 p; out vec4 o; uniform float uNight, uBrake, uAlpha; uniform vec3 uTone, uBox; uniform vec2 uBlink;
float box(vec2 q, vec2 h, float r) { vec2 d = abs(q) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float beam(vec2 q, float x) {
  float y = q.y - (uBox.z + uBox.y - .29); if (y < 0.) return 0.;
  float w = .40 + y * .27, c = (q.x - x * (1. + y * .05)) / w;
  return exp(-c * c * 1.5) * smoothstep(0., .9, y) * exp(-y * .22) * (1. - smoothstep(4., 11., y));
}
float spot(vec2 c) { vec2 q = p - c; return exp(-dot(q, q) * 1.5); }
void main() {
  vec2 q = p - vec2(0., uBox.z), size = uBox.xy; float nose = uBox.z + uBox.y - .64, tail = uBox.z - uBox.y;
  float shade = (1. - smoothstep(-.60, .62, box(q, size, .5))) * mix(.52, .72, uNight);
  float d = max(0., box(q, size - .04, .8)), ring = exp(-d * 1.25) * smoothstep(3.4, 0., d);
  vec3 light = uTone * ring * mix(.38, .42, uNight);
  light += vec3(.86, .92, 1.) * (beam(p, .58) + beam(p, -.58)) * .50 * uNight;
  light += vec3(1., .06, .04) * exp(-pow(length((p - vec2(0., tail - .39)) * vec2(.85, 1.1)), 2.) * 1.4) * uBrake * mix(.16, .46, uNight);
  light += vec3(1., .56, .08) * (uBlink.x * (spot(vec2(size.x + .25, nose)) + spot(vec2(size.x + .25, tail + .46))) + uBlink.y * (spot(vec2(-size.x - .25, nose)) + spot(vec2(-size.x - .25, tail + .46)))) * .8;
  o = vec4(light, max(shade, max(light.r, max(light.g, light.b)) * mix(.8, .25, uNight))) * uAlpha;
}`;

export class Car3D {
  id = 'car';
  type = 'custom';
  renderingMode = '3d';
  /** { lat, lon, course } ou null. */
  place = null;
  night = true;
  paint = 'white';
  span = 'normal';
  /** Position seulement estimée : la voiture devient translucide. */
  ghost = false;
  tone = [0.18, 0.48, 1];
  /** -1 à gauche, 1 à droite, 0 éteint. */
  signal = 0;
  working = false;
  /** Prévient quand la voiture peut remplacer la flèche. */
  onReady = () => {};

  #kit = null;
  #gl = null;
  #map = null;
  #file = null;
  #brake = 0;
  #dive = 0;
  #lean = 0;
  #slow = null;
  #push = 0;
  #course = 0;
  #alpha = 1;
  #pop = 0;
  #color = null;

  onAdd(map, gl) {
    this.#map = map;
    if (this.#gl !== gl) this.#kit = null;
    this.#gl = gl;
    // Un changement de style recrée les couches, pas la carte graphique : le modèle y est déjà.
    if (this.#kit) return;
    this.working = false;
    this.#load();
  }

  #body = 'compact';
  /** Modèle choisi dans les réglages. La voiture en place reste visible jusqu'à ce que l'autre soit prête. */
  get body() { return this.#body; }
  set body(name) {
    if (!BODIES[name] || name === this.#body) return;
    this.#body = name;
    if (this.#map) this.#load();
  }

  #load() {
    const body = this.#body;
    carFile(body).then((file) => {
      if (body !== this.#body) return;
      this.#file = file;
      this.#map.triggerRepaint();
    }).catch((e) => console.warn('Voiture en volume absente :', e.message));
  }

  /** Une image : freinage, roulis et tangage déduits de la vitesse et de la direction. Rend vrai s'il faut redessiner. */
  tick(dt, { speed, course }) {
    const ease = (tau) => 1 - Math.exp(-dt / tau), turn = clamp(delta(this.#course, course) / Math.max(dt, 1 / 120), -60, 60);
    // La vitesse arrive par paliers, une fois par seconde : l'accélération se lit sur l'écart avec sa version lissée.
    this.#slow = (this.#slow ?? speed) + (speed - (this.#slow ?? speed)) * ease(0.45);
    this.#course = course;
    this.#push += (clamp((speed - this.#slow) / 0.45, -9, 9) - this.#push) * ease(0.4);
    const stop = this.#push < -0.8 || speed < 0.4 ? 1 : 0, lean = clamp(speed * turn * RAD * 0.009, -0.055, 0.055), dive = clamp(this.#push * 0.007, -0.035, 0.035);
    const sum = () => this.#brake + this.#dive + this.#lean + this.#alpha + this.#pop, before = sum();
    this.#brake += (stop - this.#brake) * ease(stop ? 0.05 : 0.16);
    this.#dive += (dive - this.#dive) * ease(0.22);
    this.#lean += (lean - this.#lean) * ease(0.22);
    this.#alpha += ((this.ghost ? 0.5 : 1) - this.#alpha) * ease(0.3);
    this.#pop += (1 - this.#pop) * ease(0.13);
    const p = PAINTS[this.paint] ?? PAINTS.white, want = [...p.rgb, p.metal];
    this.#color = this.#color ? this.#color.map((v, i) => v + (want[i] - v) * ease(0.25)) : want;
    return this.signal !== 0 || Math.abs(before - sum()) > 1e-4 || this.#color.some((v, i) => Math.abs(v - want[i]) > 0.002);
  }

  /** L'iPad a repris la puce graphique : ce qui y était rangé n'existe plus, la voiture sera refaite. La flèche prend sa place en attendant. */
  lost() {
    this.#kit = this.#gl = null;
    this.working = false;
  }

  /** La voiture n'est plus montrée : elle réapparaîtra en grandissant. */
  rest() {
    this.place = null;
    this.#pop = 0.35;
  }

  render(gl, args) {
    if (this.#kit && this.#file) {
      this.#kit.car.dispose();
      this.#kit.car = new Vehicle(gl, this.#file);
      this.#file = null;
      this.#pop = 0.6;
    }
    if (!this.#kit && this.#file) {
      try {
        this.#kit = { car: new Vehicle(gl, this.#file), floor: program(gl, FLOOR_V, FLOOR_F, ['at']), quad: gl.createVertexArray() };
        gl.bindVertexArray(this.#kit.quad);
        buffer(gl, gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        this.working = true;
        this.onReady();
      } catch (e) {
        console.warn('Voiture en volume absente :', e.message);
      }
      this.#file = null;
    }
    const kit = this.#kit, spot = this.place;
    if (!kit || !spot || !this.#color) return;
    const map = this.#map, main = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix ?? args;
    const lat = spot.lat * RAD, zoom = map.getZoom();
    // Une longueur en points d'écran devient une longueur sur la carte.
    const k = (scaleAt(zoom, spot.lat, this.span) * this.#pop) / (512 * 2 ** zoom), a = spot.course * RAD, [s, c] = [Math.sin(a), Math.cos(a)];
    const x = (spot.lon + 180) / 360, y = 0.5 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / (2 * Math.PI);
    const all = mul(main, [-k * c, -k * s, 0, 0, 0, 0, k, 0, k * s, -k * c, 0, 0, x, y, 0, 1]);
    const turn = (map.getBearing() - spot.course) * RAD, tilt = map.getPitch() * RAD;
    const eye = [Math.sin(turn) * Math.sin(tilt), Math.cos(tilt), -Math.cos(turn) * Math.sin(tilt)].map((v) => v * 60);
    const blink = this.signal && performance.now() % 720 < 390 ? 1 : 0, sides = [this.signal < 0 ? blink : 0, this.signal > 0 ? blink : 0], night = this.night ? 1 : 0;

    const cull = gl.isEnabled(gl.CULL_FACE), depth = gl.isEnabled(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const { floor } = kit;
    gl.useProgram(floor.program);
    gl.bindVertexArray(kit.quad);
    gl.uniformMatrix4fv(floor.uAll, false, all);
    gl.uniform4f(floor.uRect, -6, -6, 12, this.night ? 20 : 12.5);
    gl.uniform1f(floor.uNight, night);
    gl.uniform1f(floor.uBrake, this.#brake);
    gl.uniform1f(floor.uAlpha, this.#alpha);
    gl.uniform3fv(floor.uTone, this.tone);
    gl.uniform3fv(floor.uBox, kit.car.body.box);
    gl.uniform2fv(floor.uBlink, sides);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // La voiture se dessine par-dessus les immeubles : on la voit toujours. Elle a sa propre profondeur.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    kit.car.draw({ cam: all, lean: mul(spinZ(-this.#lean), spinX(-this.#dive)), color: this.#color, eye, night, brake: this.#brake, sides, fade: this.#alpha });
    if (cull) gl.enable(gl.CULL_FACE);
    if (!depth) gl.disable(gl.DEPTH_TEST);
  }
}
