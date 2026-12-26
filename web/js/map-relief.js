// Carte de l'appli : elle suit la voiture et tourne dans le sens de la route. En 3D inclinée, ou en 2D vue de dessus.
import { KINDS, lineColor } from './alerts.js';
import { clamp, delta, lerp, normalize, settle } from './geo.js';
import { Liquid } from './liquid.js';
import { ROAD_LAYERS, flowLayers, mapImages, mapStyle, roadColors } from './map-style.js';
import { calm } from './spring.js';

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

const lineString = (coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });
const collection = (...features) => ({ type: 'FeatureCollection', features });

export class ReliefMap {
  following = true;
  map = null;
  /** Vrai dès que la carte se voit. */
  drawn = false;
  #opening = null;
  #active = false;
  #ready = false;
  #night = true;
  #anchor = 0.6;
  #size = { w: 0, h: 0 };
  #view = { zoom: 16.8, bearing: 0, spin: 0, anchor: 0.6, room: 0, pitch: PITCH };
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
  #seen = '';
  #route = null;
  #split = -1e9;
  #trimmed = -1e9;
  #turnAt = null;
  #hazards = [];
  #incidents = [];
  #flow = null;
  /** Choix des réglages : { north, zoom, relief, spots, tone }. */
  #taste = { north: false, zoom: 'normal', relief: true, spots: 'all', tone: 'blue' };
  liquid = new Liquid();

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
    const { Map: MapGL } = await import('../vendor/maplibre-gl.mjs');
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
      minZoom: 5,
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
    map.on('style.load', () => {
      mapImages(map, this.#night);
      this.#ready = true;
      this.#shape();
      this.#names();
      this.#calm();
      this.#paintFlow();
      this.#paintHazards();
      this.#paintIncidents();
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
    // En roulant, il reste toujours un morceau à charger : la carte se montre dès les premiers.
    let pieces = 0;
    map.on('sourcedata', (e) => {
      if (!this.drawn && e.tile && e.sourceId === 'osm' && ++pieces === 3) setTimeout(drawn, 450);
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

  get landing() { return { x: this.#size.w / 2, y: this.#size.h * this.#anchor }; }

  /** Applique les choix des réglages. */
  set taste(v) {
    const old = this.#taste;
    if (Object.keys(v).every((k) => old[k] === v[k])) return;
    this.#taste = { ...old, ...v };
    this.#seen = '';
    if (!this.map) return;
    if (old.tone !== this.#taste.tone) {
      this.#ready = false;
      this.map.setStyle(mapStyle(this.#night, this.#taste.tone), { diff: false });
      return;
    }
    this.#shape();
    this.#names();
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

  #paintHazards() {
    const line = this.#route?.line;
    if (!this.#ready) return;
    this.map.getSource('hazard')?.setData(collection(...(line ? this.#hazards : []).filter((h) => h.end - h.start > 8)
      .map((h) => ({ ...lineString(line.slice(h.start, h.end)), properties: { color: lineColor(h) } }))));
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

  get #tilt() { return this.#tiltAt(this.#zoom + this.#extra); }
  get #zoom() { return reliefZoom(this.car.speed) - (this.#flat ? 0.25 : 0) + { near: 0.6, normal: 0, far: -0.75 }[this.#taste.zoom]; }
  get #course() { return this.#taste.north ? 0 : this.car.ahead; }

  /** Vue voulue, tout de suite. */
  #settle() {
    this.#view = { zoom: this.#zoom, bearing: this.#course, spin: 0, anchor: this.#anchor, room: this.#room, pitch: this.#tilt };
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
    this.#extra = 0;
    this.following = true;
    this.#grip = null;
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

  /** Début d'un geste : on retient la vue de départ. */
  #grab() {
    const { map } = this;
    this.#blend = null;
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
      const pitch = this.#tiltAt(map.getZoom());
      if (Math.abs(pitch - map.getPitch()) > 3) map.easeTo({ pitch, duration: 420, essential: true });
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
      padding: { top, bottom, left: 0, right: Math.max(0, v.room) },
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
    if (!this.#active || !map || !car.here) return;
    if (this.#grip && !this.#hands && now > this.#wheel && !map.isMoving()) this.#release(now);
    // En roulant, la carte revient toute seule sur la voiture.
    if (!this.#centered && !this.#grip && car.speed > 4 && now - this.#released > RETURN) this.follow();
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
      const id = [car.here.lat.toFixed(7), car.here.lon.toFixed(7), v.zoom.toFixed(3), v.bearing.toFixed(2), v.anchor.toFixed(4), v.room.toFixed(1), v.pitch.toFixed(2), this.#extra.toFixed(2)].join();
      if (id !== this.#seen || this.#blend) {
        this.#seen = id;
        map.jumpTo(this.#blended(this.#camera(), now));
      }
    }
    const p = map.project([car.here.lon, car.here.lat]), { w, h } = this.#size;
    if (p.x > -60 && p.x < w + 60 && p.y > -60 && p.y < h + 60) this.puck.place(p.x, p.y, delta(map.getBearing(), car.course), map.getPitch());
    else this.puck.hide();
    if (this.#route) this.#paintRoute(false);
  }

  // -------------------------------------------------------------- Tracé

  set route(r) {
    this.#route = r;
    this.#split = this.#trimmed = -1e9;
    this.#turnAt = null;
    if (!this.#ready) return;
    this.#calm();
    this.#paintRoute(true);
    this.#paintHazards();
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
  }
}
