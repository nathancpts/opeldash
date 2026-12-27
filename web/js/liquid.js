// Verre liquide : les blocs de l'écran sont de vraies lentilles posées sur la carte.
// Dernière couche de la carte : elle reprend l'image déjà dessinée, la floute, la déforme sur les bords comme un verre épais,
// sépare un peu les couleurs, puis ajoute le reflet et l'ombre. Les textes restent dans la page, par-dessus.
// Si la puce graphique ne suit pas, la feuille de style reprend la main avec un verre simple.

const VERTEX = `#version 300 es
in vec2 at; uniform vec4 uQuad; uniform vec2 uSize; out vec2 p;
void main() { p = uQuad.xy + at * uQuad.zw; vec2 c = p / uSize * 2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.); }`;

const COPY = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uStep; uniform float uUp; in vec2 p; out vec4 o;
vec4 t(float x, float y) { return texture(uTex, p + uStep * vec2(x, y)); }
void main() {
  if (uUp < .5) { o = (t(0., 0.) * 4. + t(-1., -1.) + t(1., -1.) + t(-1., 1.) + t(1., 1.)) / 8.; return; }
  o = (t(-2., 0.) + t(2., 0.) + t(0., -2.) + t(0., 2.) + (t(-1., 1.) + t(1., 1.) + t(1., -1.) + t(-1., -1.)) * 2.) / 12.;
}`;

/** Distance signée au bord du bloc : négative dedans. Rectangle arrondi, ou dôme quand le haut est une ellipse. */
const SHAPE = `
uniform vec4 uBox; uniform vec3 uRad;
float edge(vec2 q) {
  vec2 half_ = uBox.zw * .5, c = uBox.xy + half_;
  if (uRad.y > uRad.z + 2.) {
    float cy = uBox.y + uRad.y;
    if (q.y < cy) {
      vec2 r = vec2(half_.x, uRad.y), e = vec2(q.x - c.x, q.y - cy);
      float k = length(e / r), g = length(e / (r * r));
      return g > 1e-6 ? k * (k - 1.) / g : -r.y;
    }
    vec2 d = vec2(abs(q.x - c.x) - half_.x, q.y - uBox.y - uBox.w) + uRad.z;
    return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - uRad.z;
  }
  float r = min(uRad.z, min(half_.x, half_.y));
  vec2 d = abs(q - c) - half_ + r;
  return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - r;
}`;

const SHADOW = `#version 300 es
precision highp float; ${SHAPE}
uniform float uPx, uAlpha, uDay; in vec2 p; out vec4 o;
void main() {
  float far = edge(p - vec2(0., 15. * uPx)), near = edge(p - vec2(0., 2. * uPx));
  float a = .46 * (1. - smoothstep(-16. * uPx, 34. * uPx, far)) + .22 * (1. - smoothstep(-2. * uPx, 7. * uPx, near));
  a *= uAlpha * mix(1., .5, uDay);
  o = vec4(vec3(.09, .13, .26) * uDay * a, a);
}`;

const GLASS = `#version 300 es
precision highp float; ${SHAPE}
uniform sampler2D uSharp, uSoft; uniform vec2 uSize, uLight; uniform float uPx, uAlpha, uDay; in vec2 p; out vec4 o;
vec2 uv(vec2 q) { return vec2(q.x, uSize.y - q.y) / uSize; }
void main() {
  float s = edge(p), a = smoothstep(.75, -.75, s) * uAlpha;
  if (a <= 0.) discard;
  vec2 h = vec2(1., 0.);
  vec2 n = vec2(edge(p + h.xy) - edge(p - h.xy), edge(p + h.yx) - edge(p - h.yx));
  n = length(n) > 1e-4 ? normalize(n) : vec2(0.);
  // Profil du verre : plat au centre, de plus en plus courbé vers le bord sur 26 points.
  float d = -s, t = clamp(d / (26. * uPx), 0., 1.), bend = pow(1. - t, 2.6);
  vec2 push = -n * bend * 34. * uPx;
  vec3 soft = texture(uSoft, uv(p + push)).rgb;
  vec3 sharp = vec3(texture(uSharp, uv(p + push * .90)).r, texture(uSharp, uv(p + push)).g, texture(uSharp, uv(p + push * 1.12)).b);
  vec3 c = mix(sharp, soft, clamp(.30 + 1.1 * t, 0., 1.));
  float l = dot(c, vec3(.299, .587, .114));
  c = mix(vec3(l), c, 1.55);
  // Teinte : assez dense pour lire, assez claire pour deviner la carte.
  vec3 night = mix(min(c, vec3(.62)) * .86, vec3(.050, .066, .110), .56), day = mix(c, vec3(1.), .60);
  c = mix(night, day, uDay);
  float high = 1. - (p.y - uBox.y) / uBox.w;
  c += mix(.055, .06, uDay) * high * high;
  // Reflet : la lumière accroche le bord du côté du ciel, et ressort en face.
  float face = dot(n, uLight), rim = smoothstep(2.1 * uPx, .5 * uPx, d), lip = smoothstep(11. * uPx, 0., d);
  float shine = .10 + .95 * pow(max(face, 0.), 2.2) + .50 * pow(max(-face, 0.), 3.);
  c += rim * shine * mix(.82, .9, uDay) + lip * (.05 + .20 * pow(max(face, 0.), 2.) + .10 * pow(max(-face, 0.), 2.)) * mix(1., .7, uDay);
  o = vec4(clamp(c, 0., 1.) * a, a);
}`;

const LEVELS = 4;

export class Liquid {
  id = 'liquid';
  type = 'custom';
  renderingMode = '2d';
  /** Rend les blocs de verre à dessiner. */
  source = () => [];
  day = false;
  /** Direction de la lumière, en degrés : elle tourne avec la voiture. */
  light = 300;
  /** Prévient quand le verre est prêt, ou abandonné. */
  onChange = () => {};

  #on = true;
  #ready = false;
  #broken = false;
  #map = null;
  #gl = null;
  #kit = null;
  #drawn = '';
  #radius = new WeakMap();

  get working() { return this.#ready && this.#on && !this.#broken; }

  /** Réglage « Verre liquide ». */
  set on(v) {
    if (this.#on === v) return;
    this.#on = v;
    this.#drawn = '';
    this.#map?.triggerRepaint();
    this.onChange(this.working);
  }

  attach(map) {
    this.#map = map;
    if (this.#broken || map.getLayer(this.id)) return;
    try {
      map.addLayer(this);
    } catch {
      this.#broken = true;
    }
  }

  onAdd(map, gl) {
    try {
      this.#gl = gl;
      this.#kit = build(gl);
      this.#ready = true;
      this.#drawn = '';
    } catch (e) {
      console.warn('Verre simple :', e.message);
      this.#broken = true;
    }
    this.onChange(this.working);
  }

  onRemove(map, gl) {
    if (this.#kit) drop(gl, this.#kit);
    this.#kit = null;
    this.#ready = false;
  }

  /** Un bloc a bougé, grandi ou disparu : on redessine la carte, même à l'arrêt. À appeler à chaque image. */
  tick() {
    if (!this.working) return;
    if (this.#shapes().id !== this.#drawn) this.#map.triggerRepaint();
  }

  #shapes() {
    const out = [];
    // Tout se mesure depuis le coin de la carte : si l'iPad décale la page, le verre reste sous ses textes.
    const o = this.#map.getCanvas().getBoundingClientRect();
    let id = this.day + ':' + Math.round(this.light);
    for (const el of this.source()) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right < -40 || r.left > innerWidth + 40 || el.checkVisibility?.({ visibilityProperty: true }) === false) continue;
      const size = el.offsetWidth + 'x' + el.offsetHeight, moving = el.getAnimations?.().length > 0;
      let round = this.#radius.get(el);
      if (!round || round.size !== size) {
        const css = getComputedStyle(el), [tx, ty = tx] = css.borderTopLeftRadius.split(' ').map(parseFloat), b = parseFloat(css.borderBottomLeftRadius) || 0;
        round = { size, tx: tx || 0, ty: ty || 0, b };
        this.#radius.set(el, round);
      }
      const k = el.offsetWidth ? r.width / el.offsetWidth : 1, alpha = moving ? parseFloat(getComputedStyle(el).opacity) : 1;
      // Un rayon plus grand que le bloc : le navigateur le réduit, on fait pareil.
      const cap = Math.min(1, el.offsetWidth / Math.max(1, 2 * round.tx), el.offsetHeight / Math.max(1, round.ty + round.b));
      out.push([r.left - o.left, r.top - o.top, r.width, r.height, round.tx * cap * k, round.ty * cap * k, round.b * cap * k, alpha]);
      id += '|' + out[out.length - 1].map((v) => v.toFixed(1)).join();
    }
    return { list: out, id };
  }

  render(gl) {
    if (!this.working) return;
    const { list, id } = this.#shapes(), kit = this.#kit, canvas = gl.canvas, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    this.#drawn = id;
    if (!list.length) return;
    const px = w / Math.max(1, canvas.clientWidth);
    if (kit.w !== w || kit.h !== h) resize(gl, kit, w, h);

    gl.bindVertexArray(kit.vao);
    for (const cap of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SCISSOR_TEST]) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, kit.full.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);

    // Flou : on réduit quatre fois, puis on remonte de deux.
    gl.disable(gl.BLEND);
    const c = kit.copy;
    gl.useProgram(c.program);
    gl.uniform4f(c.uQuad, 0, 0, 1, 1);
    gl.uniform2f(c.uSize, 1, 1);
    gl.uniform1i(c.uTex, 0);
    const pass = (from, to, up) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(c.uStep, 0.5 / from.w * (up ? 1 : 1.6), 0.5 / from.h * (up ? 1 : 1.6));
      gl.uniform1f(c.uUp, up ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    // La page a son zéro en haut, la carte graphique en bas : une passe retourne l'image, la suivante la remet.
    let from = kit.full;
    for (const to of kit.down) {
      pass(from, to, false);
      from = to;
    }
    for (let i = LEVELS - 2; i >= LEVELS - 3; i--) {
      pass(from, kit.up[i], true);
      from = kit.up[i];
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const angle = (this.light * Math.PI) / 180;
    for (const [part, reach] of [[kit.shadow, 60], [kit.glass, 2]]) {
      gl.useProgram(part.program);
      gl.uniform2f(part.uSize, w, h);
      gl.uniform1f(part.uPx, px);
      gl.uniform1f(part.uDay, this.day ? 1 : 0);
      if (part === kit.glass) {
        gl.uniform2f(part.uLight, Math.sin(angle), -Math.cos(angle));
        gl.uniform1i(part.uSharp, 0);
        gl.uniform1i(part.uSoft, 1);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, kit.full.tex);
      }
      for (const [x, y, sw, sh, tx, ty, b, alpha] of list) {
        const m = reach * px;
        gl.uniform4f(part.uQuad, x * px - m, y * px - m, sw * px + 2 * m, sh * px + 2 * m);
        gl.uniform4f(part.uBox, x * px, y * px, sw * px, sh * px);
        gl.uniform3f(part.uRad, tx * px, ty * px, b * px);
        gl.uniform1f(part.uAlpha, alpha);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindVertexArray(null);
  }
}

function program(gl, fragment) {
  const make = (type, text) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const p = gl.createProgram(), v = make(gl.VERTEX_SHADER, VERTEX), f = make(gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.bindAttribLocation(p, 0, 'at');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'programme');
  gl.deleteShader(v);
  gl.deleteShader(f);
  const out = { program: p };
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    out[name] = gl.getUniformLocation(p, name);
  }
  return out;
}

function build(gl) {
  const vao = gl.createVertexArray(), quad = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, quad, copy: program(gl, COPY), shadow: program(gl, SHADOW), glass: program(gl, GLASS), full: null, down: [], up: [], w: 0, h: 0 };
}

function target(gl, w, h, draw) {
  const tex = gl.createTexture(), fbo = draw ? gl.createFramebuffer() : null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  if (fbo) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  return { tex, fbo, w, h };
}

const free = (gl, t) => {
  if (!t) return;
  gl.deleteTexture(t.tex);
  if (t.fbo) gl.deleteFramebuffer(t.fbo);
};

function resize(gl, kit, w, h) {
  for (const t of [kit.full, ...kit.down, ...kit.up]) free(gl, t);
  gl.activeTexture(gl.TEXTURE0);
  kit.full = target(gl, w, h, false);
  const level = (i) => target(gl, Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), true);
  kit.down = Array.from({ length: LEVELS }, (_, i) => level(i));
  kit.up = Array.from({ length: LEVELS - 1 }, (_, i) => (i >= LEVELS - 3 ? level(i) : null));
  kit.w = w;
  kit.h = h;
}

function drop(gl, kit) {
  for (const t of [kit.full, ...kit.down, ...kit.up]) free(gl, t);
  for (const p of [kit.copy, kit.shadow, kit.glass]) gl.deleteProgram(p.program);
  gl.deleteBuffer(kit.quad);
  gl.deleteVertexArray(kit.vao);
}
