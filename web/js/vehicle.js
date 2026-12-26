// Ta voiture en volume, la même sur la carte et dans la vue autoroute : le modèle, sa peinture et sa lumière.
// Repère : x vers la gauche, y vers le haut, z vers l'avant, en mètres ; la voiture est à l'origine.
const RAD = Math.PI / 180;

/** Peintures : couleur, et part de métal. */
export const PAINTS = {
  white: { title: 'Blanc', rgb: [0.86, 0.87, 0.89], metal: 0.12 },
  black: { title: 'Noir', rgb: [0.012, 0.013, 0.016], metal: 0.3 },
  grey: { title: 'Gris', rgb: [0.17, 0.18, 0.2], metal: 0.75 },
  blue: { title: 'Bleu', rgb: [0.012, 0.09, 0.42], metal: 0.6 },
  red: { title: 'Rouge', rgb: [0.46, 0.006, 0.014], metal: 0.55 },
  green: { title: 'Vert', rgb: [0.006, 0.13, 0.075], metal: 0.6 },
  sand: { title: 'Sable', rgb: [0.5, 0.38, 0.23], metal: 0.6 },
};

/**
 * Voitures au choix. La compacte part d'une étude de style très large et très basse, à qui on rend les mesures d'une vraie voiture :
 * 4,5 m sur 1,9 m, et 1,4 m de haut (`grow`), avec des roues qui restent rondes (`round`). La citadine, dessinée pour Opel Dash,
 * est déjà à ses mesures : 3,9 m sur 1,8 m. `box` : demi-largeur, demi-longueur et milieu, pour l'ombre et les phares au sol.
 */
export const BODIES = {
  city: { title: 'Citadine', file: 'img/citadine.bin', shade: 'img/citadine-ombre.png', grow: [1, 1, 1], round: 1, box: [0.9, 1.97, -0.03], rear: [0.6, 0.872, -1.95], front: [0.55, 0.7, 1.82] },
  compact: { title: 'Compacte', file: 'img/voiture.bin', shade: 'img/voiture-ombre.png', grow: [0.85, 1.2, 1.035], round: 1.1, box: [1, 2.3, 0.24], rear: [0.442, 1.158, -1.677], front: [0.578, 0.786, 2.318] },
};

const LIGHT = `
float band(float v, float a, float b, float e) { return smoothstep(a - e, a + e, v) * (1. - smoothstep(b - e, b + e, v)); }
/* Studio photo autour de la voiture : un ciel doux, deux longs panneaux lumineux au-dessus, un mur clair derrière. \`s\` : flou du reflet. */
vec3 studio(vec3 d, float s) {
  vec3 dark = mix(vec3(.010, .012, .018), vec3(.060, .074, .108), smoothstep(-.05, .95, d.y));
  vec3 fair = mix(vec3(.25, .27, .32), vec3(.84, .90, 1.), smoothstep(-.16, .86, d.y));
  vec3 c = mix(fair, dark, uNight);
  c = mix(c, mix(vec3(.16, .17, .19), vec3(.004, .005, .008), uNight), 1. - smoothstep(-.10 - s * .5, .03 + s * .5, d.y));
  float up = max(d.y, .02), e = .07 + s * 1.3; vec2 p = d.xz / up;
  float strips = band(abs(p.x), .42, 1.02, e) * (1. - smoothstep(3.2 - e, 3.2 + e * 2., abs(p.y))) * smoothstep(.02, .2, d.y);
  c += strips * mix(vec3(1.05), vec3(.92, 1.0, 1.16), uNight) * mix(.62, 1.05, uNight) / (1. + s * 1.7);
  float side = band(d.y, .10, .27, .05 + s * .5) * smoothstep(.35, .95, abs(d.x));
  c += side * mix(vec3(.55), vec3(.30, .44, .80), uNight) * mix(.30, .85, uNight);
  float back = band(d.y, .16, .42, .06 + s * .5) * smoothstep(.45, .95, -d.z);
  c += back * mix(vec3(.5), vec3(.46, .56, .80), uNight) * mix(.30, .55, uNight);
  return c;
}`;

const VERTEX = `#version 300 es
in vec3 at; in vec4 nor; uniform mat4 uCam, uPart; uniform vec3 uGrow; uniform float uFlip; out vec3 vP, vN; out float vAo;
void main() { vec4 p = uPart * vec4(at * 2.6 * uGrow, 1.); vP = p.xyz; vN = mat3(uPart) * (nor.xyz / uGrow); vAo = nor.w; p.y *= uFlip; gl_Position = uCam * p; }`;

const FRAGMENT = `#version 300 es
precision highp float; in vec3 vP, vN; in float vAo; out vec4 o;
uniform vec3 uPaint, uEye; uniform float uMetal, uNight, uBrake, uFlip, uFade; uniform vec2 uBlink; uniform int uKind;
${LIGHT}
vec3 tone(vec3 c) { c *= mix(1.02, 1.22, uNight); return clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.); }
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP); if (dot(n, v) < 0.) n = -n;
  vec3 r = reflect(-v, n); float nv = clamp(dot(n, v), 0., 1.), f = pow(1. - nv, 5.), ao = clamp(vAo, 0., 1.), so = clamp(ao * 1.25 - .12, 0., 1.);
  // Le reflet s'éteint là où la voiture se cache elle-même le ciel.
  so *= smoothstep(-.35, .12, r.y + ao * .4);
  vec3 soft = studio(normalize(n + vec3(0., .25, 0.)), .9), c = vec3(0.), glow = vec3(0.);
  if (uKind == 0) {
    // En plein jour, le soleil vient d'en haut à gauche : les flancs et l'arrière prennent du relief.
    float sun = dot(n, vec3(.52, .74, -.42)) * .5 + .5;
    vec3 base = uPaint * soft * mix(1.0, .55, uMetal) * ao * mix(.34 + .74 * sun * sun, 1., uNight);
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
    c = vec3(.16, .004, .006); glow = vec3(1.9, .05, .045) * (mix(.12, .5, uNight) + uBrake * 1.2);
  } else if (uKind == 6) {
    float on = vP.x > 0. ? uBlink.x : uBlink.y; c = vec3(.10, .04, .005); glow = vec3(2.3, .95, .06) * on;
  } else if (uKind == 7) {
    c = vec3(.017, .018, .020) * soft * ao + studio(r, .6) * .03 * so;
  } else if (uKind == 10) {
    c = vec3(.62, .63, .60) * soft * ao + studio(r, .35) * .05 * so;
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
const KINDS = { peinture: 0, bas: 1, laque: 1, plaque: 10, toit: 2, vitre: 2, noir: 3, interieur: 3, phare: 4, stop: 5, clignotant: 6, pneu: 7, rayons: 8, jante: 9, disque: 9, etrier: 8 };
const WHEEL = ['pneu', 'rayons', 'jante', 'disque', 'etrier'];

// -------------------------------------------------------------- Petits calculs de matrices (en colonnes)
export const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
export const spinX = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
export const spinY = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
export const spinZ = (a) => { const [s, c] = [Math.sin(a), Math.cos(a)]; return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
const move = (x, y, z, sx = 1) => [sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

/** Un programme de la carte graphique, avec l'adresse de chacun de ses réglages. */
export function program(gl, vertex, fragment, names) {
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

export const buffer = (gl, type, data, use = gl.STATIC_DRAW) => {
  const b = gl.createBuffer();
  gl.bindBuffer(type, b);
  gl.bufferData(type, data, use);
  return b;
};

const files = new Map();
/** Le modèle choisi, chargé une seule fois pour toute l'appli. */
export function carFile(body) {
  const known = files.get(body);
  if (known) return known;
  const asked = readCar(BODIES[body].file).then((f) => ({ ...f, body: BODIES[body] }));
  files.set(body, asked);
  asked.catch(() => files.delete(body));
  return asked;
}
async function readCar(source) {
  const r = await fetch(source);
  if (!r.ok) throw new Error('modèle ' + r.status);
  const raw = await r.arrayBuffer(), n = new DataView(raw).getUint32(0, true);
  return { info: JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))), blob: raw.slice(4 + n) };
}

export class Vehicle {
  #gl;
  #parts = {};
  #hubs;
  #kit;
  #buffers = [];

  /** `file` : ce que rend `carFile()`. */
  constructor(gl, { info, blob, body }) {
    this.#gl = gl;
    this.body = body;
    const { grow, round } = body;
    /** Rayon d'une roue, en mètres. */
    this.radius = info.moyeux[0][1] * round;
    this.#hubs = info.moyeux.map(([x, , z]) => [x * grow[0], this.radius, z * grow[2]]);
    this.#kit = program(gl, VERTEX, FRAGMENT, ['at', 'nor']);
    for (const [name, [at, points, count]] of Object.entries(info.groupes)) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      this.#buffers.push(buffer(gl, gl.ARRAY_BUFFER, new Uint8Array(blob, at, points * 12)));
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.BYTE, true, 4, points * 8);
      this.#buffers.push(buffer(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(blob.slice(at + points * 12, at + points * 12 + count * 2))));
      this.#parts[name] = { vao, count, wheel: WHEEL.includes(name), kind: KINDS[name] };
    }
    gl.bindVertexArray(null);
  }

  /** Rend la mémoire de la carte graphique, quand une autre voiture prend sa place. */
  dispose() {
    const gl = this.#gl;
    for (const p of Object.values(this.#parts)) gl.deleteVertexArray(p.vao);
    for (const b of this.#buffers) gl.deleteBuffer(b);
    gl.deleteProgram(this.#kit.program);
    this.#parts = {};
  }

  /** `color` : [r, v, b, métal]. `eye` : l'œil, dans le repère de la voiture. `sides` : clignotants [gauche, droite]. `flip` : -1 pour son reflet au sol. */
  draw({ cam, lean, color, eye, night, brake = 0, sides = [0, 0], fade = 1, flip = 1, steer = 0, roll = 0 }) {
    const gl = this.#gl, k = this.#kit, { grow, round } = this.body;
    gl.useProgram(k.program);
    gl.uniformMatrix4fv(k.uCam, false, cam);
    gl.uniform3f(k.uPaint, color[0], color[1], color[2]);
    gl.uniform1f(k.uMetal, color[3]);
    gl.uniform3fv(k.uEye, eye);
    gl.uniform1f(k.uNight, night);
    gl.uniform1f(k.uBrake, brake);
    gl.uniform2fv(k.uBlink, sides);
    gl.uniform1f(k.uFade, fade);
    gl.uniform1f(k.uFlip, flip);
    gl.uniformMatrix4fv(k.uPart, false, lean);
    gl.uniform3fv(k.uGrow, grow);
    for (const p of Object.values(this.#parts)) {
      if (p.wheel) continue;
      gl.uniform1i(k.uKind, p.kind);
      gl.bindVertexArray(p.vao);
      gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.uniform3f(k.uGrow, round, round, round);
    for (const [x, y, z] of this.#hubs) {
      let still = move(x, y, z);
      if (z > 0) still = mul(still, spinY(steer));
      still = mul(still, move(0, 0, 0, Math.sign(x)));
      const spun = mul(still, spinX(roll));
      for (const [name, p] of Object.entries(this.#parts)) {
        if (!p.wheel) continue;
        gl.uniform1i(k.uKind, p.kind);
        gl.uniformMatrix4fv(k.uPart, false, name === 'etrier' ? still : spun);
        gl.bindVertexArray(p.vao);
        gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_SHORT, 0);
      }
    }
    gl.bindVertexArray(null);
  }
}

export { RAD };
