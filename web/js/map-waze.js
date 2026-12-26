// Carte Waze en direct (trafic, bouchons, accidents signalés), par le module officiel de Waze :
// developers.google.com/waze/iframe. Waze n'offre pas de guidage dans une autre appli ; cette carte-ci suit la voiture.
//
// Deux pages se relaient : quand la voiture approche du bord, la suivante se charge dessous, centrée plus loin,
// puis l'ancienne s'efface en fondu. La voiture, elle, est dessinée par l'appli et avance en continu.
import { clamp, fraction, metersPerPixel, offset } from './geo.js';

const RAD = Math.PI / 180;

/**
 * Mesuré sur la vraie page le 26/12/2026, à quatre tailles d'écran : barre bleue de 26 en haut, pied de 16,8 en bas,
 * et le point demandé tombe exactement au milieu de ce qui reste.
 */
const HEADER = 26, FOOTER = 16.8;
/** La page dépasse de l'écran : sa barre, sa recherche et ses boutons feraient double emploi avec ceux de l'appli. */
const ABOVE = 104, BELOW = 196;

export const wazePage = (c, zoom) =>
  `https://embed.waze.com/fr/iframe?zoom=${zoom}&lat=${c.lat.toFixed(6)}&lon=${c.lon.toFixed(6)}`;

/** Une page Waze : où tombe le monde (projection Mercator) à l'écran. */
export class WazeFrame {
  constructor(center, zoom, size) {
    this.zoom = zoom;
    this.world = 256 * 2 ** zoom;
    const f = fraction(center), m = WazeFrame.middle(size);
    this.x = m.x - f.x * this.world;
    this.y = m.y - f.y * this.world;
  }

  /** Point de l'écran où Waze place l'endroit demandé. */
  static middle({ w, h }) {
    const page = h + ABOVE + BELOW;
    return { x: w / 2, y: -ABOVE + HEADER + (page - HEADER - FOOTER) / 2 };
  }

  point(c) {
    const f = fraction(c);
    return { x: this.x + f.x * this.world, y: this.y + f.y * this.world };
  }
}

/** Zoom selon la vitesse, avec une marge pour ne pas hésiter entre deux niveaux. */
export function wazeZoom(speed, current) {
  const kmh = speed * 3.6;
  if (current >= 16) return kmh > 72 ? 15 : 16;
  if (current === 15) return kmh < 58 ? 16 : kmh > 112 ? 14 : 15;
  return kmh < 98 ? 15 : 14;
}

/** Milieu de la partie visible de la carte, au-dessus du bandeau. `free` : largeur que le panneau musique laisse libre. */
export const focus = ({ w, h, free = w }, anchor) => ({ x: free / 2, y: h * (anchor - 0.17) });

/** Zone où la voiture peut avancer sans changer de page. */
export function safeZone(size, anchor) {
  const { x, y } = focus(size, anchor);
  return { left: x * 0.44, right: x * 1.56, top: y - size.h * 0.25, bottom: y + size.h * 0.22 };
}

/** Place de la voiture sur une nouvelle page : en retrait, pour voir loin devant. */
export function entry(size, anchor, course, moving) {
  const f = focus(size, anchor);
  if (!moving) return f;
  const back = Math.min(2 * f.x, size.h) * 0.17, a = course * RAD;
  return { x: f.x - Math.sin(a) * back, y: f.y + Math.cos(a) * back };
}

const seconds = () => performance.now() / 1000;

export class WazeMap {
  following = true;
  #size = { w: 0, h: 0 };
  #anchor = 0.6;
  #zoom = 16;
  /** Niveaux ajoutés avec deux doigts, jusqu'au prochain recentrage. */
  #extra = 0;
  #shown = null;
  #loading = null;
  #blend = null;
  #touched = 0;
  #retry = 0;
  #fails = 0;
  #active = false;

  constructor(root, car, puck, onFollow) {
    this.car = car;
    this.puck = puck;
    this.onFollow = onFollow;
    root.innerHTML = '<div class="frames"></div><div class="shade"></div><div class="cover"><p></p></div><div class="touch"></div>';
    [this.frames, , this.cover, this.touch] = root.children;
    this.root = root;
    this.#say('Recherche de ta position…');
    this.#gestures();
    addEventListener('online', () => {
      this.#retry = 0;
      if (this.#active && this.car.here && !this.#loading) this.#load();
    });
  }

  show(on) {
    if (this.#active === on) return;
    this.#active = on;
    this.root.hidden = !on;
    if (on) {
      this.follow();
    } else {
      // La page cachée ne consomme plus rien.
      this.#loading?.stop();
      this.#loading = this.#shown = this.#blend = null;
      this.frames.replaceChildren();
      this.cover.classList.remove('off');
    }
  }

  resize(w, h) {
    if (w === this.#size.w && h === this.#size.h) return;
    this.#size = { w, h };
    this.#loading?.stop();
    this.#loading = this.#shown = this.#blend = null;
    this.frames.replaceChildren();
    this.cover.classList.remove('off');
  }

  set anchor(v) { this.#anchor = v; }

  /** Largeur libre à gauche du panneau musique. */
  set free(v) {
    if ((this.#size.free ?? this.#size.w) === v) return;
    this.#size.free = v;
    if (this.#shown && this.following && this.#active) this.#load();
  }

  /** Endroit où se pose la flèche du démarrage. */
  get landing() { return focus(this.#size, this.#anchor); }

  follow() {
    this.#extra = 0;
    if (!this.following) {
      this.following = true;
      this.root.classList.remove('free');
      this.onFollow(true);
    }
    if (this.#active && this.car.here) this.#load();
  }

  #release() {
    this.#touched = seconds();
    if (!this.following || !this.#shown) return;
    this.following = false;
    // L'écran passe au-dessous : tes doigts déplacent directement la carte Waze.
    this.root.classList.add('free');
    this.puck.hide();
    this.onFollow(false);
  }

  tick(now) {
    const { car } = this, { w } = this.#size;
    if (!this.#active || !car.here || w < 20) return;
    if (!this.following) {
      if (car.speed > 4 && now - this.#touched > 15) this.follow();
      return;
    }
    if (!this.#shown) {
      if (!this.#loading && now >= this.#retry) this.#load();
      return;
    }
    let p = this.#shown.frame.point(car.here);
    if (this.#blend) {
      const t = clamp((now - this.#blend.start) / 0.7, 0, 1), e = t * t * (3 - 2 * t);
      const old = this.#blend.from.point(car.here);
      p = { x: old.x + (p.x - old.x) * e, y: old.y + (p.y - old.y) * e };
      if (t === 1) this.#blend = null;
    }
    this.puck.place(p.x, p.y, car.course);
    if (this.#loading || now < this.#retry) return;

    const want = clamp(wazeZoom(car.speed, this.#zoom), 14, 16);
    // Page rafraîchie de temps en temps, pour garder un trafic à jour.
    const old = now - this.#shown.time > (car.speed > 1 ? 120 : 300);
    const z = safeZone(this.#size, this.#anchor);
    const out = p.x < z.left || p.x > z.right || p.y < z.top || p.y > z.bottom;
    if (out || old || want !== this.#zoom) {
      this.#zoom = want;
      this.#load();
    }
  }

  async #load() {
    const { car } = this, size = this.#size;
    if (size.w < 20) return;
    this.#loading?.stop();
    const zoom = clamp(this.#zoom + this.#extra, 11, 17);
    const p = entry(size, this.#anchor, car.course, car.speed > 1), m = WazeFrame.middle(size);
    const scale = metersPerPixel(car.here.lat, zoom);
    const center = offset(offset(car.here, (p.y - m.y) * scale, 0), (m.x - p.x) * scale, 90);
    const job = { frame: new WazeFrame(center, zoom, size), page: null, timers: [], over: false };
    job.stop = () => {
      job.over = true;
      job.timers.forEach(clearTimeout);
      job.page?.remove();
    };
    const later = (s, fn) => job.timers.push(setTimeout(() => job.over || fn(), s * 1000));
    this.#loading = job;
    if (!this.#fails && !this.#shown) this.#say('Chargement de la carte Waze…');
    try {
      // Dans un tunnel, on garde l'ancienne carte plutôt que d'afficher une page d'erreur.
      await fetch(wazePage(center, zoom), { mode: 'no-cors', signal: AbortSignal.timeout?.(9000) });
    } catch {
      if (!job.over) this.#failed(job);
      return;
    }
    if (job.over) return;
    const page = document.createElement('iframe');
    page.title = 'Carte Waze';
    page.tabIndex = -1;
    page.src = wazePage(center, zoom);
    Object.assign(page.style, { top: -ABOVE + 'px', height: `calc(100% + ${ABOVE + BELOW}px)` });
    // La carte se peint juste après la page : on lui laisse le temps avant de la montrer.
    page.addEventListener('load', () => later(2.2, () => this.#reveal(job)), { once: true });
    later(16, () => this.#failed(job));
    job.page = page;
    this.frames.prepend(page);
  }

  #reveal(job) {
    job.over = true;
    job.timers.forEach(clearTimeout);
    this.#loading = null;
    this.#fails = 0;
    const old = this.#shown;
    this.#shown = { ...job, time: seconds() };
    this.cover.classList.add('off');
    if (!old) return;
    this.#blend = { from: old.frame, start: seconds() };
    old.page.classList.add('leaving');
    setTimeout(() => old.page.remove(), 800);
  }

  #failed(job) {
    job.stop();
    this.#loading = null;
    this.#fails++;
    this.#retry = seconds() + Math.min(60, this.#fails * 6);
    if (!this.#shown) this.#say('Carte Waze indisponible sans réseau. Nouvel essai dans un instant…');
  }

  #say(text) { this.cover.firstElementChild.textContent = text; }

  /** Glisser libère la carte ; deux doigts changent le zoom sans perdre la voiture. */
  #gestures() {
    const fingers = new Map();
    let start = null, spread = 0;
    const gap = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    this.touch.addEventListener('pointerdown', (e) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) start = { x: e.clientX, y: e.clientY };
      if (fingers.size === 2) {
        spread = gap();
        start = null;
      }
    });
    this.touch.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 14) {
        start = null;
        this.#release();
      }
    });
    const end = (e) => {
      if (fingers.size === 2 && spread) {
        const ratio = gap() / spread;
        this.#pinch(ratio > 1.22 ? 1 : ratio < 0.82 ? -1 : 0);
        spread = 0;
      }
      fingers.delete(e.pointerId);
      if (!fingers.size) start = null;
    };
    this.touch.addEventListener('pointerup', end);
    this.touch.addEventListener('pointercancel', end);
  }

  #pinch(step) {
    const next = clamp(this.#extra + step, 11 - this.#zoom, 17 - this.#zoom);
    if (!step || next === this.#extra) return;
    this.#extra = next;
    this.#load();
  }
}
