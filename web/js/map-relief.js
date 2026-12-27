// Carte de l'appli : elle suit la voiture et tourne dans le sens de la route. En 3D inclinée, ou en 2D vue de dessus.
import { KINDS, lineColor } from './alerts.js';
import { Car3D } from './car3d.js';
import { bearing, clamp, delta, lerp, normalize, settle } from './geo.js';
import { Liquid } from './liquid.js';
import { ROAD_LAYERS, ROUTE_TONES, flowLayers, mapImages, mapStyle, roadColors } from './map-style.js';
import { calm } from './spring.js';
import { Tiles } from './tiles.js';

const PITCH = 62;
/** Secondes avant de revenir sur la voiture, en roulant, après un geste. */
const RETURN = 15;
/** Partie du tracé redessinée souvent, juste devant la voiture. */
const NEAR = 2500;

/** En ville, l'échelle ne change pas. Au-delà, on voit plus loin quand on roule plus vite. */
export const reliefZoom = (speed) => {
  const t = clamp((speed * 3.6 - 35) / 95, 0, 1);
  return lerp(17, 15.25, t * t * (3 - 2 * t));
};

/** Aperçu d'un trajet, en secondes : on s'élève, la route se trace, on revient. */
const RISE = 1.25, TRACE = [0.5, 2.15], STAY = 2.75, BACK = 1.5;
/** Aperçu demandé d'un toucher : il laisse le temps de regarder. */
const LOOK = 7.5;
const smooth = (t) => t * t * t * (t * (6 * t - 15) + 10);
const flatten = ([lon, lat]) => [(lon + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)];
const unflatten = ([x, y]) => [x * 360 - 180, (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90];

/** Entre deux vues : un point du sol reste fixe à l'écran pendant qu'on s'élève, comme dans un vrai mouvement de caméra. */
export function between(a, b, q) {
  const zoom = lerp(a.zoom, b.zoom, q), k = 2 ** (a.zoom - b.zoom), f = Math.abs(k - 1) < 0.03 ? q : (2 ** (a.zoom - zoom) - 1) / (k - 1);
  const [p, r] = [flatten(a.center), flatten(b.center)], side = (n) => lerp(a.padding[n], b.padding[n], q);
  return {
    center: unflatten([lerp(p[0], r[0], f), lerp(p[1], r[1], f)]), zoom, pitch: lerp(a.pitch, b.pitch, q), bearing: a.bearing + delta(a.bearing, b.bearing) * q,
    padding: { top: side('top'), bottom: side('bottom'), left: side('left'), right: side('right') },
  };
}

/** Vue qui montre tous ces points dans la place laissée libre, le nord en haut comme sur n'importe quelle carte. */
export function wholeRoute(points, { w, h }, padding, { up = 0, pitch = 0, margin = 0.22, close = 16 } = {}) {
  const t = (up * Math.PI) / 180, [s, c] = [Math.sin(t), Math.cos(t)];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of points) {
    const [x, y] = flatten([p.lon, p.lat]), across = x * c + y * s, down = y * c - x * s;
    x0 = Math.min(x0, across);
    x1 = Math.max(x1, across);
    y0 = Math.min(y0, down);
    y1 = Math.max(y1, down);
  }
  const free = [Math.max(120, w - padding.left - padding.right), Math.max(120, h - padding.top - padding.bottom)], X = (x0 + x1) / 2, Y = (y0 + y1) / 2;
  const zoom = Math.min(Math.log2(free[0] / Math.max(1e-9, x1 - x0) / 512), Math.log2(free[1] / Math.max(1e-9, y1 - y0) / 512)) - margin;
  return { center: unflatten([X * c - Y * s, X * s + Y * c]), zoom: clamp(zoom, 4, close), bearing: up, pitch, padding };
}

const lineString = (coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });
const collection = (...features) => ({ type: 'FeatureCollection', features });

export class ReliefMap {
  following = true;
  map = null;
  /** Vrai dès que la carte se voit. */
  drawn = false;
  #opening = null;
  /** Secondes passées sans puce graphique, l'appli à l'écran. null : tout va bien. */
  #dark = null;
  #active = false;
  #ready = false;
  #night = true;
  #anchor = 0.6;
  #size = { w: 0, h: 0 };
  #view = { zoom: 16.8, bearing: 0, spin: 0, anchor: 0.6, room: 0, lead: 0, pitch: PITCH };
  #flat = false;
  #room = 0;
  #extra = 0;
  /** Gestes : doigts posés, fin de la molette, vue au début du geste, heure du dernier. */
  #hands = 0;
  #wheel = 0;
  #grip = null;
  #released = 0;
  /** Retour en douceur vers la voiture : écart de départ, qui s'efface en moins d'une seconde. */
  #blend = null;
  #centered = true;
  #tour = null;
  /** Place prise par les blocs en haut et en bas de l'écran. */
  frame = { top: 120, bottom: 240 };
  #seen = '';
  #route = null;
  #split = -1e9;
  #trimmed = -1e9;
  #turnAt = null;
  #hazards = [];
  #incidents = [];
  #flow = null;
  /** Choix des réglages : { north, zoom, relief, spots, tone, marker, span, paint, body }. */
  #taste = { north: false, zoom: 'normal', relief: true, spots: 'all', tone: 'blue', marker: 'car', span: 'normal', paint: 'white', body: 'compact' };
  liquid = new Liquid();
  tiles = new Tiles();
  /** La voiture en volume. La flèche prend sa place si on la préfère, ou tant que le modèle n'est pas là. */
  model = new Car3D();

  constructor(root, car, puck, onFollow) {
    this.root = root;
    this.car = car;
    this.puck = puck;
    this.onFollow = onFollow;
    root.innerHTML = '<div class="gl"></div><div class="cover"><p>Chargement de la carte…</p></div>';
    [this.gl, this.cover] = root.children;
  }

  /** Charge le moteur de carte (une seule fois). */
  open() {
    this.#opening ??= this.#create().catch((e) => {
      this.#opening = null;
      this.cover.firstElementChild.textContent = 'Carte indisponible. Vérifie la connexion.';
      throw e;
    });
    return this.#opening;
  }

  async #create() {
    const { Map: MapGL, addProtocol } = await import('../vendor/maplibre-gl.mjs');
    addProtocol('carte', this.tiles.serve);
    const here = this.car.here ?? { lat: 48.8566, lon: 2.3522 };
    this.#settle();
    const map = new MapGL({
      container: this.gl,
      style: mapStyle(this.#night, this.#taste.tone),
      center: [here.lon, here.lat],
      zoom: this.#view.zoom,
      bearing: this.#view.bearing,
      pitch: this.#view.pitch,
      maxPitch: 70,
      minZoom: 4,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 180,
      canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' },
      maxTileCacheSize: 160,
    });
    map.touchZoomRotate.enable({ around: 'center' });
    map.scrollZoom.enable({ around: 'center' });
    map.touchZoomRotate.disableRotation();
    map.touchPitch.disable();
    map.doubleClickZoom.disable();
    map.on('styleimagemissing', () => {});
    // L'iPad reprend parfois la puce graphique d'une appli restée derrière une autre. Quand il la rend, la carte et ses couches reviennent
    // toutes seules ; la voiture est à refaire, et le verre de la feuille de style tient la place du verre liquide en attendant.
    map.on('webglcontextlost', () => {
      this.#ready = false;
      this.#dark = 0;
      this.model.lost();
      this.liquid.onChange(false);
    });
    map.on('webglcontextrestored', () => { this.#dark = null; });
    // L'iPad tourne pendant qu'on regarde les prix ou les routes : la carte se recadre dans sa nouvelle place libre.
    map.on('resize', () => this.#survey && requestAnimationFrame(() => this.#look()));
    // Un morceau de carte manque : tiles.js le redemande dès que le réseau repasse, rien d'autre à faire.
    map.on('error', (e) => e.tile || e.sourceId || console.error(e.error));
    this.tiles.onBack = (list) => {
      if (this.#ready) map.refreshTiles('osm', list);
    };
    map.on('style.load', () => {
      mapImages(map, this.#night);
      this.#ready = true;
      this.#tour = null;
      this.#shape();
      this.#names();
      this.#calm();
      this.#paintFlow();
      this.#paintHazards(true);
      this.#paintIncidents();
      this.#paintPins();
      this.#paintOthers();
      this.#tint();
      if (!map.getLayer('car')) map.addLayer(this.model);
      this.liquid.attach(map);
      this.#split = this.#trimmed = -1e9;
      this.#turnAt = null;
      this.#paintRoute(true);
    });
    const drawn = () => {
      if (this.drawn) return;
      this.drawn = true;
      this.cover.classList.add('off');
      this.onDrawn?.();
    };
    map.once('idle', drawn);
    map.once('load', drawn);
    // Sans réseau ni morceau gardé, la carte s'ouvre quand même : la voiture et le tracé restent visibles.
    setTimeout(drawn, 6000);
    // En roulant, il reste toujours un morceau à charger : la carte se montre dès les premiers.
    let pieces = 0;
    map.on('sourcedata', (e) => {
      if (!this.drawn && e.tile && e.sourceId === 'osm' && ++pieces === 3) setTimeout(drawn, 450);
    });
    // Une étiquette touchée : on montre cette station, ou on prend cette route. Le tracé d'une autre route se touche aussi.
    map.on('click', (e) => {
      if (!this.#pins.length || !this.#ready) return;
      const { x, y } = e.point, near = (layer, w, h) => map.queryRenderedFeatures([[x - w, y - h], [x + w, y + h + 4]], { layers: [layer] })[0];
      const f = near('energy', 14, 10) ?? (this.#others.length ? near('others-line', 14, 14) : null);
      if (f) this.onPin?.(f.properties.id);
    });
    // Dès qu'un doigt touche la carte, l'appli arrête de la déplacer : sinon elle annulerait le geste à chaque image.
    const box = map.getCanvasContainer(), hold = (n) => {
      this.#hands = n;
      if (n) this.#grab().touched = true;
    };
    for (const n of ['touchstart', 'touchend', 'touchcancel']) box.addEventListener(n, (e) => hold(e.targetTouches.length), { capture: true, passive: true });
    box.addEventListener('mousedown', () => hold(1), { capture: true });
    addEventListener('mouseup', () => hold(0), { capture: true });
    document.addEventListener('visibilitychange', () => hold(0));
    box.addEventListener('wheel', () => {
      this.#wheel = performance.now() / 1000 + 0.3;
      this.#grab();
    }, { capture: true, passive: true });
    this.map = map;
    return map;
  }

  /** La puce graphique n'a jamais été rendue à cette carte : une neuve prend sa place. */
  #renew() {
    const old = this.map;
    this.#dark = this.#tour = this.#blend = this.#grip = this.map = this.#opening = null;
    this.#ready = false;
    try { old.remove(); } catch { /* déjà perdue */ }
    this.gl.replaceChildren();
    this.open().then(() => this.map.resize()).catch(() => {});
  }

  show(on) {
    if (this.#active === on) return;
    this.#active = on;
    this.root.hidden = !on;
    if (!on) {
      this.puck.hide();
      return;
    }
    this.#seen = '';
    this.follow(true);
    this.open().then(() => this.map.resize()).catch(() => {});
  }

  resize(w, h) {
    this.#size = { w, h };
    this.#seen = '';
    this.map?.resize();
  }

  set anchor(v) { this.#anchor = v; }

  /** Largeur libre à gauche du panneau musique. */
  set free(v) { this.#room = this.#size.w - v; }
  /** Couleur du trajet, de 0 à 1. */
  get tone() {
    const hex = parseInt(ROUTE_TONES[this.#taste.tone][this.#night ? 'night' : 'day'][0].slice(1), 16);
    return [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => v / 255);
  }
  /** Largeur prise à gauche par la vue autoroute. */
  lead = 0;

  get landing() { return { x: this.#size.w / 2, y: this.#size.h * this.#anchor }; }

  /** Applique les choix des réglages. */
  set taste(v) {
    const old = this.#taste;
    if (Object.keys(v).every((k) => old[k] === v[k])) return;
    this.#taste = { ...old, ...v };
    this.#seen = '';
    this.#tint();
    if (!this.map) return;
    if (old.tone !== this.#taste.tone) {
      this.#ready = false;
      this.map.setStyle(mapStyle(this.#night, this.#taste.tone), { diff: false });
      return;
    }
    this.#shape();
    this.#names();
  }

  /** La voiture prend sa peinture, sa taille, et la lumière du moment. */
  #tint() {
    Object.assign(this.model, { night: this.#night, tone: this.tone, paint: this.#taste.paint, span: this.#taste.span, body: this.#taste.body });
    this.map?.triggerRepaint();
  }

  /** Clignotant : -1 à gauche, 1 à droite, 0 éteint. */
  set signal(v) {
    if (this.model.signal === v) return;
    this.model.signal = v;
    this.map?.triggerRepaint();
  }

  /** Position perdue : la voiture n'est plus qu'une estimation. */
  set ghost(v) {
    this.puck.el.classList.toggle('guess', v);
    this.model.ghost = v;
  }

  #names() {
    if (!this.#ready) return;
    const { spots } = this.#taste, set = (id, on) => this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    set('spot', spots === 'all');
    set('famous', spots !== 'none');
  }

  // -------------------------------------------------------------- Info trafic

  /** Adresse des lignes de circulation, ou null. Une nouvelle adresse redemande les couleurs du moment. */
  set flow(url) {
    if (url === this.#flow) return;
    const had = !!this.#flow;
    this.#flow = url;
    if (!this.#ready) return;
    const source = this.map.getSource('flow');
    if (url && had && source) source.setTiles([url]); else this.#paintFlow();
  }

  #paintFlow() {
    const { map } = this;
    if (!this.#ready) return;
    for (const id of ['flow-line', 'flow-casing']) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('flow')) map.removeSource('flow');
    if (!this.#flow) return;
    map.addSource('flow', { type: 'vector', tiles: [this.#flow], minzoom: 6, maxzoom: 15 });
    for (const l of flowLayers(this.#night)) map.addLayer(l, 'far-glow');
  }

  /** Perturbations du trajet : leur partie de route passe en rouge ou en orange. */
  set hazards(list) {
    this.#hazards = list;
    this.#paintHazards();
  }

  /** Ce qui est déjà dessiné. La même liste arrive chaque seconde : la carte n'a pas à se redessiner pour rien. */
  #painted = null;

  #paintHazards(fresh = false) {
    const line = this.#route?.line;
    if (!this.#ready) return;
    // Ce qui est déjà derrière la voiture disparaît avec le tracé.
    const from = Math.max(0, this.#trimmed), ahead = (line ? this.#hazards : []).map((h) => ({ start: Math.max(h.start, from), end: h.end, color: lineColor(h) })).filter((h) => h.end - h.start > 8);
    const id = ahead.map((h) => [h.start | 0, h.end | 0, h.color].join()).join('|');
    if (!fresh && id === this.#painted) return;
    this.#painted = id;
    this.map.getSource('hazard')?.setData(collection(...ahead.map((h) => ({ ...lineString(line.slice(h.start, h.end)), properties: { color: h.color } }))));
  }

  /** Toutes les perturbations des environs, avec leur bulle. */
  set incidents(list) {
    this.#incidents = list;
    this.#paintIncidents();
  }

  #paintIncidents() {
    if (!this.#ready) return;
    this.map.getSource('incidents')?.setData(collection(...this.#incidents.map((i) => {
      const p = i.points[0];
      return { type: 'Feature', properties: { kind: i.kind, rank: KINDS[i.kind].rank, minor: ['closed', 'works', 'lane'].includes(i.kind) && !i.road && i.length < 400 }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
    })));
  }

  #pins = [];
  /** Stations ou bornes avec leur prix : [{ id, lat, lon, label, look, rank }]. Tant qu'il y en a, la carte ne revient pas toute seule sur la voiture. */
  set pins(list) {
    const had = this.#pins.length > 0;
    this.#pins = list ?? [];
    this.#paintPins();
    if (had && !list) this.follow();
  }

  #paintPins() {
    if (!this.#ready) return;
    // Vue de haut, la prochaine manœuvre n'est qu'un point : elle ne réserve plus sa place, les étiquettes passent.
    if (this.map.getLayer('turn-room')) this.map.setLayoutProperty('turn-room', 'visibility', this.#pins.length ? 'none' : 'visible');
    this.map.getSource('energy')?.setData(collection(...this.#pins.map(({ id, lat, lon, label, look, rank }) => ({ type: 'Feature', properties: { id, label, look, rank }, geometry: { type: 'Point', coordinates: [lon, lat] } }))));
  }

  #others = [];
  /** « Autres routes » : [{ id, line }], dessinées sous la tienne. */
  set others(list) {
    this.#others = list ?? [];
    this.#paintOthers();
  }

  #paintOthers() {
    if (!this.#ready) return;
    this.map.getSource('others')?.setData(collection(...this.#others.map(({ id, line }) => ({ ...lineString(line.points.map((p) => [p.lon, p.lat])), properties: { id } }))));
  }

  /** Ce qu'on regarde de haut, sans suivre la voiture : { points, place }. */
  #survey = null;

  /** Vue du dessus, nord en haut, où tous ces points se voient. `place()` : { left, bottom, top }, ce que les panneaux recouvrent, ou null. */
  survey(points, place) {
    if (!this.#ready || !this.#active || points.length < 2) return;
    this.#endTour();
    this.#blend = this.#grip = null;
    this.following = false;
    this.#report();
    this.#survey = { points, place };
    this.#look();
  }

  #look() {
    const { points, place } = this.#survey ?? {}, covered = place?.();
    if (!covered || !this.map) return;
    const { left = 0, bottom = 0, top = 0 } = covered, room = { top: Math.max(90, top + 50), right: 60, bottom: bottom + 34, left: left + 60 };
    this.map.easeTo({ ...wholeRoute(points, this.#size, room, { margin: 0.03, close: 15.4 }), duration: calm() ? 0 : 900, essential: true });
  }

  /** Routes dessinées à moins de 45 m d'une position : de quoi poser la voiture sur la bonne. */
  roads({ lat, lon }) {
    const { map } = this, { w, h } = this.#size;
    if (!this.#ready || !this.#active || !map) return [];
    const y = 45 / 111320, x = y / Math.cos((lat * Math.PI) / 180), p = [[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) => map.project([lon + a, lat + b]));
    const side = (pick, k, max) => clamp(pick(...p.map((q) => q[k])), 0, max), box = [[side(Math.min, 'x', w), side(Math.min, 'y', h)], [side(Math.max, 'x', w), side(Math.max, 'y', h)]];
    if (box[1][0] - box[0][0] < 2 || box[1][1] - box[0][1] < 2) return [];
    return map.queryRenderedFeatures(box, { layers: ROAD_LAYERS }).flatMap(({ geometry: g, properties: r }) => {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      return lines.map((points) => ({ points, way: r.oneway ?? 0, minor: ['service', 'track', 'busway'].includes(r.class), tunnel: r.brunnel === 'tunnel' }));
    });
  }

  /** Vraie : vue de dessus. */
  set flat(v) {
    if (this.#flat === v) return;
    this.#flat = v;
    this.#shape();
  }

  /** Immeubles en volume quand la carte est inclinée, simples contours vue de dessus. */
  #shape() {
    if (!this.#ready) return;
    const solid = this.#taste.relief && (!this.#flat || this.#view.pitch > 6);
    if (this.map.getLayoutProperty('buildings', 'visibility') !== (solid ? 'visible' : 'none')) {
      this.map.setLayoutProperty('buildings', 'visibility', solid ? 'visible' : 'none');
      this.map.setLayoutProperty('footprints', 'visibility', solid ? 'none' : 'visible');
    }
  }

  /** Vue de loin, la carte s'aplatit : inclinée, on ne verrait que l'horizon. */
  #tiltAt(zoom) {
    const t = clamp((zoom - 11) / 3.6, 0, 1);
    return this.#flat ? 0 : PITCH * t * t * (3 - 2 * t);
  }

  /** De près, la carte tourne avec la voiture. De loin, le nord revient en haut : une ville ou un pays à l'envers ne se lit pas. */
  #northAt(zoom, course) { return zoom < 12.6 ? 0 : course; }

  get #tilt() { return this.#tiltAt(this.#zoom + this.#extra); }
  get #zoom() { return reliefZoom(this.car.speed) - (this.#flat ? 0.25 : 0) + { near: 0.6, normal: 0, far: -0.75 }[this.#taste.zoom]; }
  get #course() { return this.#taste.north ? 0 : this.#northAt(this.#zoom + this.#extra, this.car.ahead); }

  /** Vue voulue, tout de suite. */
  #settle() {
    this.#view = { zoom: this.#zoom, bearing: this.#course, spin: 0, anchor: this.#anchor, room: this.#room, lead: this.lead, pitch: this.#tilt };
  }

  set night(v) {
    if (this.#night === v) return;
    this.#night = v;
    if (!this.map) return;
    this.#ready = false;
    this.map.setStyle(mapStyle(v, this.#taste.tone), { diff: false });
  }

  /** Ramène la carte sur la voiture, à son échelle normale. */
  follow(now = false) {
    const away = !this.#centered;
    if (this.#tour?.asked) this.#comeDown();
    this.#extra = 0;
    this.following = true;
    this.#grip = this.#survey = null;
    if (this.map && this.car.here && away) {
      this.#settle();
      if (!now) this.#glide(0.85);
    }
    this.#report();
  }

  /** Vrai quand la carte suit la voiture à son échelle normale : le bouton « Recentrer » ne sert alors à rien. */
  #report() {
    const centered = this.following && Math.abs(this.#extra) < 0.2;
    if (centered === this.#centered) return;
    this.#centered = centered;
    this.onFollow(centered);
  }

  /** Part de la vue affichée, et rejoint en douceur la vue voulue, même si la voiture avance pendant ce temps. */
  #glide(time) {
    const { map } = this, c = map.getCenter(), to = this.#camera();
    this.#blend = {
      start: performance.now() / 1000, time, x: c.lng - to.center[0], y: c.lat - to.center[1],
      zoom: map.getZoom() - to.zoom, bearing: delta(to.bearing, map.getBearing()), pitch: map.getPitch() - to.pitch,
    };
    this.#seen = '';
  }

  /** Arrivée sur la carte à l'ouverture : la caméra descend du ciel, tourne et se pose derrière la voiture. */
  land(time = 2.4) {
    if (!this.map || !this.car.here || calm()) return;
    this.#settle();
    this.#blend = { start: performance.now() / 1000, time, x: 0, y: 0, zoom: -2.1, bearing: this.#flat ? 0 : -46, pitch: this.#flat ? 0 : -34, out: true };
    this.#seen = '';
  }

  /** Vrai pendant un aperçu demandé d'un toucher. */
  get touring() { return !!this.#tour?.asked; }

  /**
   * Aperçu d'un nouveau trajet : la caméra s'élève, la route se trace jusqu'à l'arrivée, puis on revient derrière la voiture.
   * `asked` : demandé d'un toucher, même en roulant. On voit alors ce qu'il reste à faire depuis `along`, plus longtemps ; un second toucher redescend.
   */
  preview({ asked = false, along = 0 } = {}) {
    const line = this.#route?.line, { map, car } = this;
    if (asked && this.#tour) {
      this.#comeDown();
      return;
    }
    if (!this.#ready || !line || !car.here || this.#grip) return;
    if (!asked && (line.length < 500 || !this.following || calm())) return;
    if (asked && !this.#centered) this.follow();
    this.#endTour();
    const points = asked ? line.rest(along) : line.points, step = Math.ceil(points.length / 1500), few = points.filter((_, i) => i % step === 0 || i === points.length - 1);
    const { w } = this.#size, side = w * 0.07, cam = wholeRoute(few, this.#size, { top: this.frame.top, bottom: this.frame.bottom, left: side + this.lead, right: side + Math.max(0, this.#room) });
    // Un trajet minuscule ne gagne rien à être vu de plus haut.
    if (!asked && cam.zoom > this.#view.zoom - 0.8) return;
    const tone = ROUTE_TONES[this.#taste.tone][this.#night ? 'night' : 'day'], round = { 'line-cap': 'round', 'line-join': 'round' };
    map.addSource('tour', { type: 'geojson', lineMetrics: true, data: lineString(few.map((p) => [p.lon, p.lat])) });
    const none = ['step', ['line-progress'], 'rgba(0,0,0,0)', 1, 'rgba(0,0,0,0)'];
    map.addLayer({ id: 'tour-glow', type: 'line', source: 'tour', layout: round, paint: { 'line-gradient': none, 'line-width': 24, 'line-blur': 16, 'line-opacity': this.#night ? 0.6 : 0.35 } }, 'hazard-glow');
    map.addLayer({ id: 'tour-line', type: 'line', source: 'tour', layout: round, paint: { 'line-gradient': none, 'line-width': 7 } }, 'hazard-glow');
    this.#veil(true);
    this.#tour = { start: performance.now() / 1000, cam, color: tone[0], traced: -1, asked, stay: asked ? LOOK : STAY };
  }

  /** Retour derrière la voiture, depuis la hauteur où l'on est. */
  #comeDown() {
    const T = this.#tour, now = performance.now() / 1000, t = now - T.start;
    if (t < T.stay) T.start = now - T.stay - BACK * (1 - clamp(t / RISE, 0, 1));
  }

  /** Cache le tracé ordinaire pendant l'aperçu. */
  #veil(on) {
    for (const id of ['far-glow', 'far-casing', 'far-line', 'near-glow', 'near-casing', 'near-line', 'turn-line', 'turn-head', 'goal']) {
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
    }
  }

  #endTour() {
    if (!this.#tour) return;
    this.#tour = null;
    this.#seen = '';
    const { map } = this;
    for (const id of ['tour-glow', 'tour-line']) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('tour')) map.removeSource('tour');
    if (this.#ready) this.#veil(false);
  }

  /** Où en est l'aperçu : 0 derrière la voiture, 1 tout en haut. Avance le tracé au passage. */
  #touring(now) {
    const T = this.#tour, t = now - T.start;
    if (t > T.stay + BACK || (!T.asked && this.car.speed > 7)) {
      this.#endTour();
      return 0;
    }
    const f = T.asked ? 1 : smooth(clamp((t - TRACE[0]) / (TRACE[1] - TRACE[0]), 0, 1));
    if (f !== T.traced) {
      T.traced = f;
      const paint = (id, head) => this.map.setPaintProperty(id, 'line-gradient', f >= 1 ? ['step', ['line-progress'], T.color, 1, T.color]
        : ['interpolate', ['linear'], ['line-progress'], Math.max(0, f - 0.06) * 0.999, T.color, Math.max(0.0005, f * 0.999), head, Math.max(0.0006, f * 0.999 + 0.0005), 'rgba(0,0,0,0)']);
      paint('tour-line', this.#night ? '#ffffff' : T.color);
      paint('tour-glow', T.color);
      if (f >= 1) this.map.setLayoutProperty('goal', 'visibility', 'visible');
    }
    return t < RISE ? smooth(clamp(t / RISE, 0, 1)) : t < T.stay ? 1 : 1 - smooth(clamp((t - T.stay) / BACK, 0, 1));
  }

  /** Début d'un geste : on retient la vue de départ. */
  #grab() {
    const { map } = this;
    this.#endTour();
    this.#blend = this.#survey = null;
    return (this.#grip ??= { zoom: map.getZoom(), center: map.getCenter(), touched: false });
  }

  /** Fin d'un geste : carte déplacée, seulement zoomée, ou simple toucher. */
  #release(now) {
    const { map } = this, { zoom, center, touched } = this.#grip, p = map.project(center), q = map.project(map.getCenter());
    this.#grip = null;
    this.#released = now;
    const moved = Math.hypot(p.x - q.x, p.y - q.y), zoomed = map.getZoom() - zoom;
    if (this.following && touched && moved > (Math.abs(zoomed) > 0.15 ? 90 : 14)) this.following = false;
    if (this.following) {
      this.#extra = clamp(map.getZoom() - this.#zoom, -11, 3);
      if (Math.abs(this.#extra) < 0.12) this.#extra = 0;
      this.#settle();
      this.#shape();
      this.#glide(0.45);
    } else {
      const pitch = this.#tiltAt(map.getZoom()), turned = map.getBearing(), course = this.#northAt(map.getZoom(), turned);
      if (Math.abs(pitch - map.getPitch()) > 3 || Math.abs(delta(course, turned)) > 2) map.easeTo({ pitch, bearing: course, duration: 520, essential: true });
    }
    this.#report();
  }

  #camera() {
    const { here } = this.car, { h } = this.#size, v = this.#view;
    // La marge du haut descend la voiture à la hauteur voulue sans déplacer la carte.
    const top = Math.max(0, (2 * v.anchor - 1) * h), bottom = Math.max(0, (1 - 2 * v.anchor) * h);
    return {
      center: [here.lon, here.lat],
      zoom: v.zoom + this.#extra,
      bearing: v.bearing,
      pitch: v.pitch,
      padding: { top, bottom, left: Math.max(0, v.lead), right: Math.max(0, v.room) },
    };
  }

  #blended(to, now) {
    const b = this.#blend;
    if (!b) return to;
    const t = clamp((now - b.start) / b.time, 0, 1), k = b.out ? (1 - t) ** 3.6 : 1 - t * t * t * (t * (6 * t - 15) + 10);
    if (t === 1) this.#blend = null;
    return { ...to, center: [to.center[0] + b.x * k, to.center[1] + b.y * k], zoom: to.zoom + b.zoom * k, bearing: to.bearing + b.bearing * k, pitch: to.pitch + b.pitch * k };
  }

  tick(now, dt) {
    const { car, map } = this;
    if (this.#active && map && this.#dark !== null && (this.#dark += dt) > 5) this.#renew();
    if (!this.#active || !this.map || this.#dark !== null || !car.here) return;
    if (this.#grip && !this.#hands && now > this.#wheel && !map.isMoving()) this.#release(now);
    // En roulant, la carte revient toute seule sur la voiture.
    if (!this.#centered && !this.#grip && !this.#pins.length && car.speed > 4 && now - this.#released > RETURN) this.follow();
    if (this.following && !this.#grip) {
      const v = this.#view;
      v.zoom += (this.#zoom - v.zoom) * (1 - Math.exp(-dt / 2.4));
      const tilt = this.#tilt;
      if (v.pitch !== tilt) {
        v.pitch = Math.abs(tilt - v.pitch) < 0.1 ? tilt : v.pitch + (tilt - v.pitch) * (1 - Math.exp(-dt / 0.22));
        this.#shape();
      }
      // La carte tourne comme un ressort amorti : elle démarre et s'arrête en douceur.
      const goal = this.#course, off = delta(goal, v.bearing);
      if (Math.abs(off) < 0.03 && Math.abs(v.spin) < 0.05) {
        v.spin = 0;
      } else {
        const [x, spin] = settle(off, v.spin, 3.2, dt);
        v.spin = clamp(spin, -80, 80);
        v.bearing = normalize(goal + x);
      }
      v.anchor += (this.#anchor - v.anchor) * (1 - Math.exp(-dt / 0.25));
      v.room += (this.#room - v.room) * (1 - Math.exp(-dt / 0.25));
      v.lead += (this.lead - v.lead) * (1 - Math.exp(-dt / 0.25));
      const id = [car.here.lat.toFixed(7), car.here.lon.toFixed(7), v.zoom.toFixed(3), v.bearing.toFixed(2), v.anchor.toFixed(4), v.room.toFixed(1), v.lead.toFixed(1), v.pitch.toFixed(2), this.#extra.toFixed(2)].join();
      const high = this.#tour ? this.#touring(now) : 0;
      if (id !== this.#seen || this.#blend || this.#tour) {
        this.#seen = id;
        const cam = this.#blended(this.#camera(), now);
        map.jumpTo(this.#tour ? between(cam, this.#tour.cam, high) : cam);
      }
    }
    const { model } = this;
    if (this.#taste.marker === 'car' && model.working) {
      this.puck.hide();
      model.place = { lat: car.here.lat, lon: car.here.lon, course: car.course };
      if (model.tick(dt, { speed: car.rolling ?? car.speed, course: car.course })) map.triggerRepaint();
    } else {
      if (model.place) {
        model.rest();
        map.triggerRepaint();
      }
      const p = map.project([car.here.lon, car.here.lat]), { w, h } = this.#size;
      if (p.x > -60 && p.x < w + 60 && p.y > -60 && p.y < h + 60) this.puck.place(p.x, p.y, delta(map.getBearing(), car.course), map.getPitch());
      else this.puck.hide();
    }
    if (this.#route) this.#paintRoute(false);
  }

  // -------------------------------------------------------------- Tracé

  set route(r) {
    if (this.map) this.#endTour();
    this.#route = r;
    this.#split = this.#trimmed = -1e9;
    this.#turnAt = null;
    if (!this.#ready) return;
    this.#calm();
    this.#paintRoute(true);
    this.#paintHazards(true);
  }

  /** Les routes se font plus discrètes pendant un guidage. */
  #calm() {
    for (const [id, color] of roadColors(this.#night, !!this.#route)) this.map.setPaintProperty(id, 'line-color', color);
  }

  /** Prochaine manœuvre, dessinée en blanc sur la route. */
  set step(s) {
    if (s === this.#turnAt || !this.#ready) return;
    this.#turnAt = s;
    const { line } = this.#route ?? {};
    if (!line || !s || s.kind === 'arrive') {
      this.map.getSource('turn')?.setData(collection());
      return;
    }
    const to = Math.min(line.length, s.at + (s.kind === 'roundabout' ? 46 : 32)), end = line.position(to), turn = line.position(s.at);
    this.map.getSource('turn')?.setData(collection(
      lineString(line.slice(Math.max(0, s.at - 34), to)),
      { type: 'Feature', properties: { bearing: line.position(to - 3).bearing }, geometry: { type: 'Point', coordinates: [end.lon, end.lat] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [turn.lon, turn.lat] } },
    ));
  }

  /** La partie déjà parcourue disparaît derrière la voiture. */
  #paintRoute(all) {
    if (!this.#ready) return;
    const set = (id, data) => this.map.getSource(id)?.setData(data);
    const line = this.#route?.line;
    if (!line) {
      if (all) for (const id of ['far', 'near', 'turn', 'goal']) set(id, collection());
      return;
    }
    // Hors du tracé (départ, déviation), la partie déjà effacée ne revient pas.
    const at = this.car.along ?? (all ? 0 : Math.max(0, this.#trimmed));
    if (all) {
      const end = line.points[line.points.length - 1];
      set('goal', { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [end.lon, end.lat] } });
    }
    if (at < this.#split - NEAR || at > this.#split - 600) {
      this.#split = Math.min(line.length, at + NEAR);
      const rest = line.slice(this.#split, line.length);
      set('far', rest.length > 1 ? lineString(rest) : collection());
      this.#trimmed = -1e9;
    }
    if (Math.abs(at - this.#trimmed) < 3) return;
    this.#trimmed = at;
    const near = line.slice(at, this.#split);
    set('near', near.length > 1 ? lineString(near) : collection());
    if (this.#hazards.some((h) => h.start < at && h.end > at - 60)) this.#paintHazards();
  }
}
