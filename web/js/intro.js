// L'ouverture : la flèche du GPS s'allume, se lance sur une route entre les immeubles, puis file vers l'horizon. Le logo prend la suite (boot.js).
// Tout est calculé d'après l'heure `t` : une image en retard ne décale rien. Se dessine dans son propre fil (intro-worker.js) quand l'iPad le permet.

/** Durée de la course, en secondes, et moment où l'éclair de l'horizon remplit l'écran. */
export const RACE = 3;
export const FLASH = 2.72;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/** Largeur d'un quartier, en mètres : une rangée d'immeubles, puis la suivante. */
const GAP = 15, ROWS = 26, LAMP = 34, LAMPS = 14, DUST = 150;

/** La route en plan : elle ondule, et tout le décor se plie avec elle. */
const BEND = `
uniform mat4 view;
uniform float s0, night;
uniform vec4 lean;
float road(float s) { return 24. * sin(s * .0112 + .5) + 7. * sin(s * .027 + 2.2); }
float hill(float s) { return 2.6 * sin(s * .0145 + 1.1); }
/* lean : position et pente de la route sous la flèche, pour que la caméra reste dans son axe. */
vec3 bend(vec3 p) { return vec3(p.x + road(s0 + p.z) - lean.x - lean.y * p.z, p.y + hill(s0 + p.z) - lean.z - lean.w * p.z, p.z); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

const SKY = [`#version 300 es
out vec2 q;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); q = p * 2. - 1.; gl_Position = vec4(q, .9999, 1.); }`, `#version 300 es
precision highp float;
in vec2 q; out vec4 o;
uniform vec2 far, ratio;
uniform float night, dawn, burst;
void main() {
  vec2 d = (q - far) * ratio; float up = d.y, r = length(d * vec2(.62, 1.));
  vec3 a = mix(vec3(.012, .018, .04), vec3(.05, .12, .32), exp(-max(up, 0.) * 2.6));
  a += vec3(.10, .34, 1.) * exp(-r * 2.7) * .95 + vec3(.55, .8, 1.) * exp(-r * 8.) * .8;
  a += vec3(.32, .12, .8) * exp(-length((d - vec2(.55, .1)) * vec2(.9, 1.7)) * 2.8) * .32;
  vec3 b = mix(vec3(.62, .75, .95), vec3(.97, .985, 1.), exp(-max(up, 0.) * 1.9));
  b += vec3(1., .93, .82) * exp(-r * 3.) * .35;
  vec3 c = mix(b, a, night) * mix(1. - night, 1., dawn);
  o = vec4(c + mix(vec3(.4), vec3(.5, .72, 1.), night) * burst * exp(-r * mix(3.2, .4, burst)) * 3., 1.);
}`];

const GROUND = [`#version 300 es
in vec2 at; out vec2 u; out float z;
${BEND}
void main() { vec3 p = vec3(at.x, 0., at.y); u = vec2(at.x, s0 + at.y); z = at.y; gl_Position = view * vec4(bend(p), 1.); }`, `#version 300 es
precision highp float;
in vec2 u; in float z; out vec4 o;
uniform float night, dawn, burst, arrow, time, s0;
float line(float d, float w, float a) { return 1. - smoothstep(w - a, w + a, abs(d)); }
void main() {
  float ax = fwidth(u.x) * .9, as = fwidth(u.y) * .9, m = abs(u.x), on = 1. - smoothstep(6.95, 7.05, m), far = exp(-max(z, 0.) / 95.);
  // De nuit : bitume mouillé, qui renvoie la lueur de l'horizon. De jour : la route sombre du logo sur un sol clair.
  float wet = pow(clamp(z / 170., 0., 1.), .8), shine = exp(-m * .16) * wet;
  vec3 dark = vec3(.012, .017, .032) + vec3(.10, .30, .85) * shine * .85, land = vec3(.008, .012, .024) + vec3(.05, .14, .42) * wet * .5;
  vec3 light = mix(vec3(.12, .14, .18), vec3(.42, .48, .58), wet), field = mix(vec3(.80, .83, .89), vec3(.93, .955, 1.), wet);
  vec3 c = mix(mix(field, light, on), mix(land, dark, on), night);
  // Quadrillage des rues, au loin de chaque côté.
  float grid = max(line(mod(u.y + 7.5, 15.) - 7.5, .1, as), line(mod(m - 9., 22.) - 11., .1, ax)) * (1. - on) * far;
  c += mix(vec3(-.10), vec3(.05, .16, .42), night) * grid * min(1., .5 / max(as, .001));
  float edge = line(m - 6.55, .13, ax), glow = exp(-abs(m - 6.55) * 1.05) * night;
  float dash = line(m - 3.3, .09, ax) * smoothstep(0., .4 + as, 2.2 - abs(mod(u.y, 11.) - 5.5)) * min(1., 3.5 / max(as, .001));
  vec3 ink = mix(vec3(1.), vec3(.62, .84, 1.), night);
  c = mix(c, ink * mix(1., 1.5, night), edge * mix(.9, 1., night) * (.35 + .65 * far));
  c += vec3(.09, .30, 1.) * glow * (.25 + far) * .85;
  c = mix(c, ink, dash * .75 * far);
  // Le trajet : bleu, il s'allume devant la flèche et porte des chevrons qui filent.
  float lit = smoothstep(.6, 2.2, z - arrow) * (1. - smoothstep(120., 230., z)) * dawn;
  float body = line(u.x, .62, ax) * lit, chev = smoothstep(.12, .0, abs(fract((u.y + abs(u.x) * 1.6) / 7. - time * 1.6) - .5) - .13) * min(1., 2.4 / max(as, .001));
  vec3 blue = mix(vec3(.12, .42, 1.), vec3(.16, .48, 1.), night);
  c = mix(c, blue * mix(1., 1.35, night) + chev * vec3(.35, .42, .45), body);
  c += blue * exp(-max(0., abs(u.x) - .5) * 1.25) * lit * .5 * night;
  // Lumière de la flèche sur la route.
  vec2 g = vec2(u.x * .42, (z - arrow) * .23); float under = exp(-dot(g, g) * 1.4) * dawn;
  c += mix(vec3(-.05, .02, .16), vec3(.12, .42, 1.25), night) * under;
  vec3 fog = mix(vec3(.95, .97, 1.), vec3(.05, .13, .36), night);
  c = mix(fog, c, mix(exp(-max(z, 0.) / 150.), 1., .0)) * mix(1. - night * .98, 1., dawn);
  o = vec4(c, 1.);
}`];

const TOWN = [`#version 300 es
in vec3 at, normal; out vec3 w; out vec3 n; flat out vec4 r; out float z; flat out vec3 size;
${BEND}
void main() {
  float id = float(gl_InstanceID), side = mod(id, 2.) * 2. - 1., deep = mod(floor(id / 2.), 2.), row = floor(id / 4.) + floor((s0 - ${GAP}.) / ${GAP}.);
  r = vec4(hash(vec2(row, side + deep * 3.)), hash(vec2(side * 7. + row, 5. + deep)), hash(vec2(row * 3.1, side + 9.)), hash(vec2(row, deep * 11. + side)));
  float tall = mix(5., 34., r.x * r.x) * (1. + deep * .75), wide = mix(7., 11.5, r.y), long_ = mix(8., 12.8, r.z);
  float x = side * (mix(13.5, 17., r.w) + deep * mix(16., 30., r.y) + wide * .5);
  size = vec3(wide, tall, long_);
  w = (at + vec3(0., .5, 0.)) * size; n = normal;
  vec3 p = vec3(x, 0., row * ${GAP}. - s0 + ${GAP}. * .5) + w * vec3(1., 1., 1.);
  z = p.z; gl_Position = view * vec4(bend(p), 1.);
}`, `#version 300 es
precision highp float;
in vec3 w; in vec3 n; flat in vec4 r; in float z; flat in vec3 size; out vec4 o;
uniform float night, dawn, time;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  bool roof = abs(n.y) > .5; float along = abs(n.x) > .5 ? w.z + size.z * .5 : w.x + size.x * .5, high = w.y;
  vec3 dark = mix(vec3(.010, .015, .030), vec3(.022, .034, .070), high / 40.), pale = vec3(roof ? .97 : abs(n.x) > .5 ? .80 : .88) - vec3(.05, .03, 0.) * (1. - high / 40.);
  vec3 c = mix(pale, dark, night);
  if (!roof) {
    vec2 g = vec2(along / 1.12, high / 1.62), k = floor(g), f = fract(g), a = fwidth(g); float soft = max(a.x, a.y);
    float pane = smoothstep(.16 - a.x, .16 + a.x, f.x) * smoothstep(.84 + a.x, .84 - a.x, f.x) * smoothstep(.24 - a.y, .24 + a.y, f.y) * smoothstep(.80 + a.y, .80 - a.y, f.y);
    float on = step(.64, hash(k + r.xy * 91.)), tone = hash(k * 1.7 + r.zw * 37.); pane = mix(pane, .36, smoothstep(.35, .9, soft)); on = mix(on, .36, smoothstep(.5, 1.2, soft));
    vec3 lamp = mix(vec3(.26, .52, 1.), vec3(1., .76, .46), step(.58, tone)) * (.22 + .85 * hash(k + 3.));
    c += lamp * pane * on * night * .95; c = mix(c, vec3(.62, .72, .86), pane * (1. - night) * .55);
    // Lueur de la route au pied des façades, et liseré de lumière en haut de quelques tours.
    c += vec3(.05, .20, .70) * exp(-high * .34) * night * .8;
    c += mix(vec3(.12, .5, 1.), vec3(.45, .25, 1.), step(.5, r.z)) * smoothstep(.32, .0, size.y - high) * step(.55, r.w) * night * 1.6;
  }
  vec3 fog = mix(vec3(.95, .97, 1.), vec3(.045, .12, .34), night);
  c = mix(fog, c, exp(-max(z, 0.) / 120.)) * mix(1. - night * .98, 1., dawn);
  o = vec4(c, 1.);
}`];

/** Traits de lumière : lampadaires, balises et poussières, étirés par la vitesse. */
const STREAK = [`#version 300 es
in vec2 at; out vec2 q; flat out vec4 tint;
uniform float speed, dawn, arrow, zoom; uniform vec2 screen; uniform int kind;
${BEND}
void main() {
  float id = float(gl_InstanceID), side = mod(id, 2.) * 2. - 1.; vec3 p; float size, stretch = speed * .020;
  if (kind == 0) { float row = floor(id / 2.) + floor(s0 / ${LAMP}.); p = vec3(side * 8.6, 7.4, row * ${LAMP}. - s0); size = .34; tint = vec4(mix(vec3(.75, .88, 1.), vec3(1., .86, .66), step(.5, hash(vec2(row, 4.)))), 1.); }
  else if (kind == 1) { float row = floor(id / 2.) + floor(s0 / 8.); p = vec3(side * 7.35, .55, row * 8. - s0); size = .10; tint = vec4(side < 0. ? vec3(1., .22, .18) : vec3(.55, .8, 1.), .9); stretch *= .8; }
  else {
    float a = hash(vec2(id, 1.)), b = hash(vec2(id, 7.)), c = hash(vec2(id, 13.)), near = 150.;
    p = vec3((a - .5) * 34., .7 + b * b * 13., mod(c * near - s0 * 1.35, near) - 6.); if (abs(p.x) < 3.4) p.y += 5.;
    size = .035 + .035 * a; tint = vec4(.5, .74, 1., .5); stretch *= 2.1;
  }
  vec4 A = view * vec4(bend(p), 1.), B = view * vec4(bend(p + vec3(0., 0., stretch)), 1.);
  if (A.w < .3 || B.w < .3) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 a = A.xy / A.w * screen, b = B.xy / B.w * screen, d = a - b; float l = length(d); d = l > .001 ? d / l : vec2(1., 0.);
  float halfw = max(size * zoom * 3.2 / mix(B.w, A.w, .5), 1.4), t = at.x * .5 + .5;
  vec2 v = mix(b - d * halfw, a + d * halfw, t) + vec2(-d.y, d.x) * at.y * halfw;
  q = vec2(mix(-halfw, l + halfw, t) / halfw, at.y); tint.a *= dawn * smoothstep(170., 90., p.z) * (kind == 2 ? clamp(speed / 60., 0., 1.) : 1.); tint.rgb *= 1.; tint = vec4(tint.rgb, tint.a);
  gl_Position = vec4(v / screen, 0., 1.);
  gl_PointSize = 1.;
  // Longueur, en largeurs : le trait reste rond aux deux bouts.
  tint.rgb = floor(tint.rgb * 255.) + min(l / halfw, 900.) / 1000.;
}`, `#version 300 es
precision highp float;
in vec2 q; flat in vec4 tint; out vec4 o;
uniform float night;
void main() {
  vec3 c = floor(tint.rgb) / 255.; float l = fract(tint.r) * 1000., d = length(vec2(max(max(-q.x, q.x - l), 0.), q.y));
  float g = exp(-d * d * 5.) * .9 + exp(-d * d * 60.) * .9;
  g *= mix(1., .55, clamp(l / 30., 0., 1.)) * smoothstep(1., .75, d);
  o = night > .5 ? vec4(c * g * tint.a * 1.5, 0.) : vec4(mix(c, vec3(.35, .5, .75), .5) * g * tint.a * .5, g * tint.a * .5);
}`];

/** La flèche, en volume, et ses deux traînées. */
const ARROW = [`#version 300 es
in vec3 at, normal; out vec3 n; out vec3 p;
uniform mat3 turn; uniform vec3 place; uniform float grow;
${BEND}
void main() { n = turn * normal; p = at; vec3 w = turn * (at * grow) + place; gl_Position = view * vec4(bend(w), 1.); }`, `#version 300 es
precision highp float;
in vec3 n; in vec3 p; out vec4 o;
uniform float night, spark;
void main() {
  vec3 m = normalize(n); float top = clamp(m.y, 0., 1.), key = clamp(dot(m, normalize(vec3(-.35, .8, -.5))), 0., 1.), back = clamp(-m.z, 0., 1.);
  vec3 side = mix(vec3(.10, .28, .80), vec3(.10, .34, 1.), night), face = mix(vec3(.13, .42, 1.), vec3(.93, .97, 1.), night);
  vec3 c = mix(side * (.45 + .9 * key), face * (.70 + .42 * key), smoothstep(.30, .72, top));
  // L'échancrure de l'arrière brille comme une tuyère.
  c += mix(vec3(.10, .30, .9), vec3(.20, .62, 1.6), night) * back * (1. - top) * (1. + 1.4 * exp(-p.x * p.x * 3.));
  c += vec3(.10, .24, .5) * smoothstep(.4, 2., p.z) * smoothstep(.3, .7, top) * .3 * night;
  o = vec4(c * (1. + spark * 2.) + spark, 1.);
}`];
const TRAIL = [`#version 300 es
in vec2 at; out vec2 q;
uniform float arrow, side, lift, wide, length_, roll;
${BEND}
void main() {
  float z = arrow - .7 - at.y * length_, fade = exp(-at.y * 2.2);
  q = vec2(at.x, at.y);
  gl_Position = view * vec4(bend(vec3(side * cos(roll * fade) + at.x * wide * (1. + at.y * .6), lift + side * sin(roll) * -1. * fade, z)), 1.);
}`, `#version 300 es
precision highp float;
in vec2 q; out vec4 o; uniform vec3 color; uniform float power, night;
void main() { float c = exp(-q.x * q.x * 5.) , k = exp(-q.x * q.x * 60.), f = pow(1. - q.y, 1.5) * smoothstep(0., .02, q.y); vec3 v = color * c + vec3(.8) * k; float a = (c * .7 + k) * f * power; o = night > .5 ? vec4(v * f * power, 0.) : vec4(color * a, a); }`];
/** Onde de choc au sol, quand la flèche s'allume. */
const RING = [`#version 300 es
in vec2 at; out vec2 q; uniform float reach;
${BEND}
void main() { q = at; gl_Position = view * vec4(bend(vec3(at.x * reach, .04, at.y * reach)), 1.); }`, `#version 300 es
precision highp float;
in vec2 q; out vec4 o; uniform float power, night;
void main() { float r = length(q), w = (exp(-pow((r - .8) * 18., 2.)) + exp(-pow((r - .8) * 6., 2.)) * .3) * smoothstep(1., .86, r); vec3 c = mix(vec3(.12, .4, 1.), vec3(.3, .66, 1.), night); o = night > .5 ? vec4(c * w * power * 1.6, 0.) : vec4(c * w * power, w * power); }`];

const FULL = `#version 300 es
out vec2 q;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); q = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
/** Ce qui brille, puis deux flous : l'éclat des lumières. */
const GLOW = `#version 300 es
precision highp float;
in vec2 q; out vec4 o; uniform sampler2D from; uniform vec2 step_; uniform float first, night;
void main() {
  vec3 c = vec3(0.); float s = 0.;
  for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec3 v = texture(from, q + step_ * float(i)).rgb; if (first > .5) v = max(v - mix(.96, .42, night), 0.) * mix(.4, 1.5, night); c += v * w; s += w; }
  o = vec4(c / s, 1.);
}`;
/** Image finale : éclat, léger décalage des couleurs au bord avec la vitesse, coins assombris, grain contre les dégradés en escalier. */
const FINAL = `#version 300 es
precision highp float;
in vec2 q; out vec4 o; uniform sampler2D from, near, wide; uniform vec2 far, ratio; uniform vec3 star; uniform float night, rush, flash, gone, time; uniform vec3 paper;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 d = q - (far * .5 + .5); vec3 c = vec3(0.);
  // Flou de vitesse : de l'horizon vers les bords.
  float n = hash(gl_FragCoord.xy + time); const int K = 7;
  for (int i = 0; i < K; i++) { float t = (float(i) + n) / float(K) * rush * .055; c += vec3(texture(from, q - d * t * 1.06).r, texture(from, q - d * t).g, texture(from, q - d * t * .94).b); }
  c /= float(K);
  c += texture(near, q).rgb * mix(.25, .75, night) + texture(wide, q).rgb * mix(.3, .95, night);
  float v = length((q - .5) * vec2(1.15, 1.)); c *= 1. - mix(.10, .55, night) * smoothstep(.35, .95, v);
  // La flèche au loin : une étoile, avec son trait de lumière en travers.
  vec2 g = (q * 2. - 1. - star.xy) * ratio; float r = length(g); vec3 hot = mix(vec3(.2, .5, 1.), vec3(.45, .74, 1.), night);
  c += (hot * exp(-r * r * 260.) * 1.6 + vec3(1.) * exp(-r * r * 2200.) * 2. + hot * exp(-abs(g.y) * 190.) * exp(-abs(g.x) * 3.2) * .9 + hot * exp(-r * 9.) * .5) * star.z;
  // L'éclair : il naît à l'horizon et envahit tout l'écran.
  vec2 k = d * 2. * ratio; float e = length(k);
  vec3 bolt = (mix(vec3(.30, .60, 1.), vec3(1.), flash) * exp(-e * mix(5., .1, flash)) + vec3(1.) * exp(-e * e * mix(40., .3, flash)) * 1.4) * flash * (.8 + 7. * flash * flash);
  c = mix(1. - (1. - min(c, 1.)) * exp(-bolt), 1. - exp(-(c + bolt) * 1.25), night);
  c += (n - .5) / 160.;
  // En s'éteignant, l'éclair passe par le bleu, jamais par le gris.
  o = vec4(mix(paper, c, pow(vec3(1. - gone), mix(vec3(1.), vec3(3.4, 2.1, 1.15), night))), 1.);
}`;

function program(gl, [vs, fs]) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'at');
  gl.bindAttribLocation(p, 1, 'normal');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || gl.getShaderInfoLog(gl.getAttachedShaders(p)[0]) + gl.getShaderInfoLog(gl.getAttachedShaders(p)[1]));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    at[name] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

/** Sommets { at, normal } rangés dans la puce graphique. `size` : nombres par sommet pour `at`. */
function shape(gl, points, size, normals = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const [i, list, n] of [[0, points, size], ...(normals ? [[1, normals, 3]] : [])]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0);
  }
  return { vao, count: points.length / size };
}

/** La flèche de l'appli, en volume : une base, des flancs, un biseau et un dessus. */
function arrow() {
  const flat = [[0, 1.95], [1.32, -1.3], [0, -0.62], [-1.32, -1.3]], ring = (y, k) => flat.map(([x, z]) => [x * k, y, (z - 0.05) * k + 0.05]), low = ring(0, 1), mid = ring(0.34, 1), high = ring(0.56, 0.8), at = [], normal = [];
  const face = (...t) => {
    for (let i = 1; i < t.length - 1; i++) {
      const [a, b, c] = [t[0], t[i], t[i + 1]], u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
      for (const p of [a, b, c]) {
        at.push(...p);
        normal.push(...n.map((v) => -v / l));
      }
    }
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(low[i], mid[i], mid[j], low[j]);
    face(mid[i], high[i], high[j], mid[j]);
  }
  face(high[0], high[3], high[2]);
  face(high[0], high[2], high[1]);
  return { at, normal };
}

const cube = () => {
  const at = [], normal = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const s of [-1, 1]) {
      const n = [0, 0, 0], u = (axis + 1) % 3, v = (axis + 2) % 3;
      n[axis] = s;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0];
        p[axis] = s * 0.5;
        p[u] = a * 0.5;
        p[v] = b * 0.5 * s;
        at.push(...p);
        normal.push(...n);
      }
    }
  }
  return { at, normal };
};

const road = (s) => 24 * Math.sin(s * 0.0112 + 0.5) + 7 * Math.sin(s * 0.027 + 2.2);
const slope = (s) => 24 * 0.0112 * Math.cos(s * 0.0112 + 0.5) + 7 * 0.027 * Math.cos(s * 0.027 + 2.2);
const curve = (s) => -24 * 0.0112 ** 2 * Math.sin(s * 0.0112 + 0.5) - 7 * 0.027 ** 2 * Math.sin(s * 0.027 + 2.2);
const hill = (s) => 2.6 * Math.sin(s * 0.0145 + 1.1);
const climb = (s) => 2.6 * 0.0145 * Math.cos(s * 0.0145 + 1.1);

/** Vitesse de la course, en m/s : la flèche hésite, puis part d'un coup. */
const pace = (t) => 100 * ease(0.62, 1.75, t) ** 1.35 + 5 * ease(0.2, 0.6, t);

export function openIntro(canvas, { w, h, night = true, paper = [0.024, 0.031, 0.047] }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('Pas de WebGL 2');
  canvas.width = w;
  canvas.height = h;
  const kit = { sky: program(gl, SKY), ground: program(gl, GROUND), town: program(gl, TOWN), streak: program(gl, STREAK), arrow: program(gl, ARROW), trail: program(gl, TRAIL), ring: program(gl, RING), glow: program(gl, [FULL, GLOW]), final: program(gl, [FULL, FINAL]) };
  // Le sol, plus serré près de la caméra.
  const strip = [], n = 170;
  for (let i = 0; i < n; i++) {
    const z = (k) => -16 + 380 * (k / n) ** 1.9, [a, b] = [z(i), z(i + 1)];
    for (const [x, y] of [[-170, a], [170, a], [170, b], [-170, a], [170, b], [-170, b]]) strip.push(x, y);
  }
  const long = [];
  for (let i = 0; i < 48; i++) for (const [x, y] of [[-1, i], [1, i], [1, i + 1], [-1, i], [1, i + 1], [-1, i + 1]]) long.push(x, y / 48);
  const quad = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1], fan = [];
  // L'onde suit les plis de la route : un carré assez découpé.
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) fan.push((i + a) / 6 - 1, (j + b) / 6 - 1);
  const box = cube(), dart = arrow();
  const form = { ground: shape(gl, strip, 2), box: shape(gl, box.at, 3, box.normal), dart: shape(gl, dart.at, 3, dart.normal), quad: shape(gl, quad, 2), long: shape(gl, long, 2), fan: shape(gl, fan, 2), none: { vao: gl.createVertexArray() } };

  const texture = (tw, th) => {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w: tw, h: th };
  };
  const scene = texture(w, h), q = [Math.ceil(w / 4), Math.ceil(h / 4)], e = [Math.ceil(w / 12), Math.ceil(h / 12)], glows = [texture(...q), texture(...q), texture(...e), texture(...e)];
  const smooth = { f: gl.createFramebuffer(), c: gl.createRenderbuffer(), d: gl.createRenderbuffer() }, samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.f);
  for (const [r, format, where] of [[smooth.c, gl.RGBA8, gl.COLOR_ATTACHMENT0], [smooth.d, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, r);
  }

  // Chemin parcouru, calculé une fois : la même image pour la même heure, quoi qu'il arrive.
  const path = [0], tick = 1 / 240;
  for (let t = 0; t < 6; t += tick) path.push(path[path.length - 1] + pace(t) * tick);
  const travel = (t) => { const i = clamp(t / tick, 0, path.length - 2), k = Math.floor(i); return mix(path[k], path[k + 1], i - k) + 40; };

  const use = (name, values) => {
    const { p, at } = kit[name];
    gl.useProgram(p);
    for (const [k, v] of Object.entries(values)) {
      const u = at[k];
      if (!u) continue;
      if (typeof v === 'number') gl.uniform1f(u, v);
      else if (v.length === 16) gl.uniformMatrix4fv(u, false, v);
      else if (v.length === 9) gl.uniformMatrix3fv(u, false, v);
      else gl[`uniform${v.length}fv`](u, v);
    }
    return at;
  };
  const draw = ({ vao, count }, many = 0) => {
    gl.bindVertexArray(vao);
    if (many) gl.drawArraysInstanced(gl.TRIANGLES, 0, count, many); else gl.drawArrays(gl.TRIANGLES, 0, count);
  };

  return {
    draw(t) {
      const N = night ? 1 : 0, s0 = travel(t), v = pace(t), lean = [road(s0), slope(s0), hill(s0), climb(s0)], tall = h > w;
      // La flèche s'allume, part, puis distance la caméra jusqu'à l'horizon.
      const dawn = ease(0.02, 0.75, t), pop = clamp((t - 0.16) / 0.5), grow = pop === 0 ? 0 : 1 + 1.4 * Math.exp(-6.5 * pop) * Math.cos(pop * 9) * -0.72, off = clamp((t - 2.12) / (FLASH - 2.12)), z = 300 * off ** 2.7, burst = ease(2.2, FLASH, t) ** 2;
      const rush = ease(0.8, 1.9, t) * (1 + off * 1.6), roll = clamp(curve(s0) * v * v * 0.011, -0.62, 0.62), pitch = 0.34 + 0.2 * ease(0.6, 0.95, t) * (1 - ease(1, 1.7, t));
      // Caméra : elle arrive de haut, se cale au ras de la route, et se penche dans les virages.
      const back = mix(15, 8.2, ease(0, 1.5, t)) + 1.1 * rush, up = mix(10, 3.55, ease(0, 1.55, t)) + off * 0.3, side = mix(5.5, 0, ease(0, 1.4, t)) + roll * 1.5, aim = mix(4, 26, ease(0.2, 1.6, t)), shake = rush * 0.012;
      const eye = [side + Math.sin(t * 61) * shake, up + Math.sin(t * 73 + 1) * shake, -back], to = [bendX(s0, aim, lean) * 0.55, 0.9, aim];
      let fov = mix(40, 62, ease(0.5, 1.9, t)) + off * 16;
      if (tall) fov = Math.min(86, fov * 1.32);
      const view = camera(eye, to, roll * -0.16, (fov * Math.PI) / 180, w / h), zoom = h / 2 / Math.tan((fov * Math.PI) / 360);
      const end = project(view, [bendX(s0, 330, lean), hill(s0 + 330) - lean[2] - lean[3] * 330, 330]), shared = { view, s0, night: N, lean, dawn, burst, time: t, arrow: z };

      gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.f);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.depthFunc(gl.LEQUAL);
      use('sky', { far: end, ratio: [w / h, 1], ...shared });
      gl.bindVertexArray(form.none.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      use('ground', shared);
      draw(form.ground);
      use('town', shared);
      draw(form.box, ROWS * 4);

      // Lumières : elles s'ajoutent à l'image la nuit, se posent dessus le jour.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      const ring = clamp((t - 0.2) / 0.85);
      if (ring > 0 && ring < 1) {
        use('ring', { ...shared, reach: 2 + 26 * (1 - (1 - ring) ** 3), power: (1 - ring) ** 1.6 });
        draw(form.fan);
      }
      if (grow > 0) {
        for (const [x, y, wide, long_, power, color] of [[0, 0.07, 0.75, 46, 1, [0.1, 0.36, 1]], [1.62, 0.52, 0.1, 30, 1.3, [0.25, 0.65, 1]], [-1.62, 0.52, 0.1, 30, 1.3, [0.25, 0.65, 1]]]) {
          use('trail', { ...shared, side: x, lift: y, wide, length_: long_ * clamp(v / 60 + 0.02), roll, color, power: power * ease(0.6, 1.1, t) });
          draw(form.long);
        }
      }
      const sparks = { ...shared, speed: v, screen: [w / 2, h / 2], zoom };
      for (const [kind, many] of [[0, night ? LAMPS : 0], [1, 44], [2, DUST]]) {
        if (!many) continue;
        const at = use('streak', sparks);
        gl.uniform1i(at.kind, kind);
        draw(form.quad, many);
      }
      if (grow > 0) {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        const [cr, sr] = [Math.cos(roll), Math.sin(roll)], [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
        // Penchée dans le virage, le nez un peu levé.
        use('arrow', { ...shared, turn: [cr, sr, 0, -sr * cp, cr * cp, -sp, -sr * sp, cr * sp, cp], place: [0, 0.95 + Math.sin(t * 7) * 0.05, z], grow: grow * 1.25, spark: Math.max(0, 1 - (t - 0.16) / 0.45) * 0.9 });
        draw(form.dart);
      }

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth.f);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.f);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      const pass = (to_, from, dir, first) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to_.f);
        gl.viewport(0, 0, to_.w, to_.h);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, from.t);
        const at = use('glow', { step_: [dir[0] / to_.w, dir[1] / to_.h], first, night: N });
        gl.uniform1i(at.from, 0);
        gl.bindVertexArray(form.none.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      pass(glows[0], scene, [1, 0], 1);
      pass(glows[1], glows[0], [0, 1], 0);
      pass(glows[2], glows[1], [1.2, 0], 0);
      pass(glows[3], glows[2], [0, 1.2], 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      [scene, glows[1], glows[3]].forEach((x, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, x.t);
      });
      const seen = project(view, [bendX(s0, z, lean), hill(s0 + z) - lean[2] - lean[3] * z + 1, z]), at = use('final', { far: end, ratio: [w / h, 1], star: [...seen, ease(0.08, 0.4, off) * (0.5 + off)], night: N, rush, flash: ease(2.3, FLASH, t) ** 2.2, gone: ease(FLASH + 0.03, RACE, t), time: t % 1, paper });
      gl.uniform1i(at.from, 0);
      gl.uniform1i(at.near, 1);
      gl.uniform1i(at.wide, 2);
      gl.bindVertexArray(form.none.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    /** La puce graphique est rendue tout de suite : la carte en a besoin. */
    close() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

const bendX = (s0, z, lean) => road(s0 + z) - lean[0] - lean[1] * z;

/** Projection et point de vue en une seule matrice. `roll` penche l'horizon. */
function camera(eye, to, roll, fov, ratio) {
  const f = to.map((v, i) => v - eye[i]), l = Math.hypot(...f), [fx, fy, fz] = f.map((v) => v / l), [c, s] = [Math.cos(roll), Math.sin(roll)];
  // x vers la droite, y vers le haut, z devant : la droite est haut × devant.
  let r = [fz, 0, -fx];
  const k = Math.hypot(...r);
  r = r.map((v) => v / k);
  const u0 = [fy * r[2] - fz * r[1], fz * r[0] - fx * r[2], fx * r[1] - fy * r[0]], right = r.map((v, i) => v * c + u0[i] * s), up = u0.map((v, i) => v * c - r[i] * s);
  const t = 1 / Math.tan(fov / 2), near = 0.25, far = 600, a = (far + near) / (far - near), b = (-2 * far * near) / (far - near), dot = (m) => -(m[0] * eye[0] + m[1] * eye[1] + m[2] * eye[2]), F = [fx, fy, fz];
  const X = t / ratio;
  return [0, 1, 2].flatMap((i) => [right[i] * X, up[i] * t, F[i] * a, F[i]]).concat([dot(right) * X, dot(up) * t, dot(F) * a + b, dot(F)]);
}

function project(m, [x, y, z]) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w];
}
