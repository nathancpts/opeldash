// Cartes au-dessus du compteur : rien que de vraies données de la route.
import { clock, decimal, duration, price, written } from './base.js';
import { TONES, canvasFor, inkOf, rgba } from './draw.js';
import { clamp, compass, delta, normalize } from './geo.js';
import { FUELS } from './services.js';
import { HORIZON } from './sun.js';
import { icon } from './icons.js';

const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};

/** Trait lumineux : la lueur ne sert que la nuit, le jour elle salirait le blanc. */
function shine(c, night, color, blur, paint) {
  c.save();
  if (night) {
    c.shadowColor = color;
    c.shadowBlur = blur * 2;
  }
  paint();
  c.restore();
}

function dot(c, x, y, r, tone, night) {
  shine(c, night, rgba(tone.base), 7, () => {
    c.fillStyle = rgba(tone.base);
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  });
  c.fillStyle = '#fff';
  c.beginPath();
  c.arc(x, y, r * 0.45, 0, 7);
  c.fill();
}

/** Relie les points par des courbes douces. */
function smooth(c, pts) {
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], m = (ax + bx) / 2;
    c.bezierCurveTo(m, ay, m, by, bx, by);
  }
}

/** Courbe lumineuse avec un point sur la dernière valeur. */
function spark(c, w, h, { values, tone, floor, ceiling, night }) {
  if (values.length < 2) {
    c.strokeStyle = rgba(inkOf(night), night ? 0.2 : 0.16);
    c.lineWidth = 3;
    c.setLineDash([0.1, 9]);
    c.beginPath();
    c.moveTo(3, h - 8);
    c.lineTo(w - 3, h - 8);
    c.stroke();
    c.setLineDash([]);
    return;
  }
  const pts = values.map((v, i) => [
    ((w - 8) * i) / (values.length - 1),
    5 + (h - 11) * (1 - clamp((v - floor) / (ceiling - floor), 0, 1)),
  ]);
  const last = pts[pts.length - 1], top = Math.min(...pts.map((p) => p[1]));
  const g = c.createLinearGradient(0, top, 0, h);
  g.addColorStop(0, rgba(tone.base, 0.5));
  g.addColorStop(1, rgba(tone.base, 0));
  c.beginPath();
  smooth(c, pts);
  c.lineTo(last[0], h);
  c.lineTo(0, h);
  c.closePath();
  c.fillStyle = g;
  c.fill();
  shine(c, night, rgba(tone.base), 5, () => {
    c.beginPath();
    smooth(c, pts);
    c.strokeStyle = rgba(tone.base);
    c.lineWidth = 2.8;
    c.stroke();
  });
  dot(c, last[0], last[1], 5.5, tone, night);
}

export const CARDS = {
  arrival: {
    title: 'Arrivée',
    html: '<div class="row"><div><small class="up" data-a></small><b class="wide" data-b></b></div><div class="end"><small class="ink" data-c></small><b class="big green" data-d></b></div></div><canvas></canvas>',
    show: (m) => m.nav.phase === 'guiding' && !!m.nav.progress,
    text: (m) => {
      const p = m.nav.progress;
      return { a: m.nameOf(m.nav.destination) || 'Arrivée', b: clock(m.time + p.seconds * 1000), c: written(p.remaining), d: duration(p.seconds) };
    },
    /** Petite route : la partie parcourue s'allume, la voiture avance dessus. */
    draw(c, w, h, m, night) {
      const f = clamp(m.nav.progress?.fraction ?? 0, 0, 1), ink = inkOf(night);
      const at = (x) => [6 + (w - 12) * x, h * 0.66 - h * 0.36 * Math.sin(x * Math.PI) * (0.6 + 0.4 * Math.sin(x * 5))];
      const path = (a, b) => {
        c.beginPath();
        for (let i = 0; i <= 60; i++) c.lineTo(...at(a + ((b - a) * i) / 60));
      };
      c.setLineDash([0.1, 8]);
      path(f, 1);
      c.strokeStyle = rgba(ink, 0.34);
      c.lineWidth = 3;
      c.stroke();
      c.setLineDash([]);
      shine(c, night, rgba(TONES.green.base), 6, () => {
        path(0, f);
        c.strokeStyle = rgba(TONES.green.base);
        c.lineWidth = 4;
        c.stroke();
      });
      dot(c, ...at(1), 4.5, TONES.green, night);
      const [x, y] = at(f);
      c.fillStyle = rgba(ink);
      c.beginPath();
      c.arc(x, y, 11, 0, 7);
      c.fill();
      c.fillStyle = night ? '#0b0d12' : '#fff';
      c.beginPath();
      c.moveTo(x + 6, y);
      c.lineTo(x - 4.5, y - 4.6);
      c.lineTo(x - 2.4, y);
      c.lineTo(x - 4.5, y + 4.6);
      c.closePath();
      c.fill();
    },
  },
  trip: {
    title: 'Trajet',
    html: '<div class="row"><b class="wide" data-a></b><div class="end"><small class="ink" data-b></small><small data-c></small></div></div><canvas></canvas><small data-d></small>',
    text: ({ trip: t }) => ({
      a: [decimal(t.kilometers), 'KM'],
      b: Math.floor(t.seconds / 60) + ' min',
      c: t.average === null ? 'Trajet' : t.average + ' km/h moy.',
      d: t.speeds.length > 1 ? 'Vitesse, 20 dernières minutes' : 'La courbe se dessine en roulant',
    }),
    draw: (c, w, h, { trip: t }, night) => spark(c, w, h, {
      values: t.speeds, tone: TONES.teal, floor: 0, ceiling: Math.max(60, Math.max(0, ...t.speeds) * 1.12), night,
    }),
  },
  rain: {
    title: 'Pluie',
    html: '<div class="row"><b class="big blue" data-a></b><small class="ink strong" data-b></small></div><canvas></canvas><div class="thirds"><small class="ink">Maint.</small><small>+1 h</small><small>+2 h</small></div>',
    text(m) {
      const r = m.weather.now?.rain, first = r ? r.amounts.findIndex((v) => v >= 0.1) : -1;
      const total = r ? r.amounts.reduce((s, v) => s + v, 0) : 0;
      const when = r ? r.start + first * 900000 : 0;
      return {
        a: !r ? 'Pluie : en attente' : first < 0 ? (m.weather.now.code >= 51 && m.weather.now.code <= 57 ? 'Quelques gouttes' : 'Pas de pluie') : when - m.time < 600000 ? 'Pluie en cours' : 'Pluie à ' + clock(when),
        b: total >= 0.1 ? decimal(total, 1) + ' mm' : '',
      };
    },
    /** Une colonne par quart d'heure : plus il pleut, plus la goutte est longue. */
    draw(c, w, h, m, night) {
      const v = m.weather.now?.rain?.amounts ?? [], gap = 6, n = 12, bw = (w - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const x = i * (bw + gap);
        c.fillStyle = rgba(inkOf(night), night ? 0.07 : 0.05);
        c.beginPath();
        c.roundRect(x, 0, bw, h, bw / 2);
        c.fill();
        if (!(v[i] >= 0.05)) continue;
        const len = Math.max(bw, h * Math.min(1, v[i] / 1.4) ** 0.6);
        const g = c.createLinearGradient(0, 0, 0, len);
        g.addColorStop(0, rgba(TONES.blue.base));
        g.addColorStop(1, rgba(TONES.blue.light));
        shine(c, night, rgba(TONES.blue.base, 0.8), 5, () => {
          c.fillStyle = g;
          c.beginPath();
          c.roundRect(x, 0, bw, len, bw / 2);
          c.fill();
        });
      }
    },
  },
  fuel: {
    title: 'Essence',
    action: 'fuel',
    html: '<div class="row"><small class="strong" data-a></small><b class="price green" data-b></b></div><canvas></canvas><small data-c></small>',
    text(m) {
      const best = m.fuel.cheapest;
      return {
        a: FUELS[m.settings.fuel],
        b: best ? price(best.price) : '–',
        c: best ? 'La moins chère à ' + written(best.distance) : m.fuel.failed ? 'Prix indisponibles, nouvel essai bientôt' : 'Recherche des stations…',
      };
    },
    /** Une barre par station ; la moins chère est la plus basse, en vert. */
    draw(c, w, h, m, night) {
      const list = m.fuel.stations.slice(0, 9), best = m.fuel.cheapest?.id;
      if (!list.length) return;
      const cost = list.map((s) => s.price), low = Math.min(...cost) - 0.04, high = Math.max(low + 0.12, ...cost);
      const gap = 9, bw = Math.min(44, (w - gap * (list.length - 1)) / list.length);
      list.forEach((s, i) => {
        const len = Math.max(9, h * (0.16 + (0.84 * (s.price - low)) / (high - low))), x = i * (bw + gap), y = h - len;
        const g = c.createLinearGradient(0, y, 0, h), on = s.id === best;
        g.addColorStop(0, on ? rgba(TONES.green.light) : rgba(inkOf(night), night ? 0.4 : 0.32));
        g.addColorStop(1, on ? rgba(TONES.green.base) : rgba(inkOf(night), 0.09));
        shine(c, night && on, rgba(TONES.green.base), 7, () => {
          c.fillStyle = g;
          c.beginPath();
          c.roundRect(x, y, bw, len, 6);
          c.fill();
        });
      });
    },
  },
  compass: {
    title: 'Boussole',
    html: '<canvas class="full"></canvas><div class="over"><b class="wide" data-a></b><b class="wide red" data-b></b></div>',
    live: true,
    text: ({ gps }) => ({
      a: gps.heading === null ? '--' : (Math.round(normalize(gps.heading)) % 360) + '°',
      b: gps.heading === null ? '' : compass(gps.heading),
    }),
    draw(c, w, h, m, night, ease) {
      const head = ease.turn('head', m.gps.heading ?? 0), ink = inkOf(night), cx = w / 2, cy = h + 14, r = h + 2;
      const point = (off, radius) => {
        const a = ((off - 90) * Math.PI) / 180;
        return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius];
      };
      for (let d = 0; d < 360; d += 6) {
        const off = delta(head, d);
        if (Math.abs(off) > 86) continue;
        const big = d % 30 === 0;
        c.strokeStyle = rgba(ink, (big ? 0.95 : 0.45) * (1 - (Math.abs(off) / 90) ** 3));
        c.lineWidth = big ? 2.6 : 1.8;
        c.beginPath();
        c.moveTo(...point(off, r - (big ? 13 : 8)));
        c.lineTo(...point(off, r));
        c.stroke();
      }
      c.font = '600 17px Saira, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const [name, d] of [['N', 0], ['E', 90], ['S', 180], ['O', 270]]) {
        const off = delta(head, d);
        if (Math.abs(off) > 74) continue;
        c.save();
        c.translate(...point(off, r - 27));
        c.rotate((off * Math.PI) / 180);
        c.fillStyle = name === 'N' ? rgba(night ? TONES.red.light : TONES.red.base) : rgba(ink);
        c.fillText(name, 0, 0);
        c.restore();
      }
      shine(c, night, rgba(TONES.red.base), 5, () => {
        c.fillStyle = rgba(TONES.red.base);
        c.beginPath();
        c.moveTo(cx - 6.5, 1);
        c.lineTo(cx + 6.5, 1);
        c.lineTo(cx, 13);
        c.closePath();
        c.fill();
      });
    },
  },
  altitude: {
    title: 'Altitude',
    html: '<div class="row"><b class="wide" data-a></b><div class="end"><small class="strong indigo" data-b></small><small data-c></small></div></div><canvas></canvas><small data-d></small>',
    text({ trip: t, gps }) {
      const a = gps.fix?.altitude ?? t.altitudes[t.altitudes.length - 1] ?? null;
      return {
        a: [a === null ? '--' : String(Math.round(a)), 'M'],
        b: t.slope === null ? 'Altitude' : `Pente ${String(t.slope).replace('-', '−')} %`,
        c: `+${t.climb} m`,
        d: t.altitudes.length > 1 ? '3 derniers kilomètres' : 'Le relief se dessine en roulant',
      };
    },
    draw(c, w, h, { trip: t }, night) {
      const low = Math.min(0, ...t.altitudes) === 0 && !t.altitudes.length ? 0 : Math.min(...t.altitudes) - 6;
      spark(c, w, h, { values: t.altitudes, tone: TONES.indigo, floor: low, ceiling: Math.max(low + 30, ...t.altitudes.map((v) => v + 4)), night });
    },
  },
  tilt: {
    title: 'Roulis',
    action: 'tilt',
    live: true,
    html: '<canvas class="full"></canvas><div class="row top"><small class="strong amber">Roulis</small><small data-b></small></div><div class="over"><b class="wide" data-a></b></div>',
    text: ({ tilt: t }) => ({
      a: t.roll === null ? '--' : `${Math.round(t.roll)}°`.replace('-', '−'),
      b: t.roll === null ? '' : `max ${Math.round(t.maximum)}°`,
    }),
    draw(c, w, h, m, night, ease) {
      const v = ease.value('roll', clamp(m.tilt.roll ?? 0, -40, 40)), cx = w / 2, cy = h + 2, r = h - 6;
      const rad = (d) => ((-90 + d * 1.8) * Math.PI) / 180;
      c.lineCap = 'butt';
      for (const [a, b, tone] of [[-40, -25, TONES.red], [-25, -12, TONES.amber], [-12, 12, TONES.green], [12, 25, TONES.amber], [25, 40, TONES.red]]) {
        const on = m.tilt.roll !== null && v >= a && v < b;
        shine(c, night && on, rgba(tone.base), 8, () => {
          c.strokeStyle = rgba(tone.base, on ? 1 : 0.28);
          c.lineWidth = 17;
          c.beginPath();
          c.arc(cx, cy, r - 10, rad(a) + 0.022, rad(b) - 0.022);
          c.stroke();
        });
      }
      c.lineCap = 'round';
      c.strokeStyle = rgba(inkOf(night));
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(cx + Math.cos(rad(v)) * (r - 24), cy + Math.sin(rad(v)) * (r - 24));
      c.lineTo(cx + Math.cos(rad(v)) * (r + 3), cy + Math.sin(rad(v)) * (r + 3));
      c.stroke();
    },
  },
  sun: {
    title: 'Soleil',
    html: '<div class="row"><div><small data-a></small><b class="wide" data-b></b></div><small class="end" data-c></small></div><canvas></canvas>',
    text({ sun: d, time }) {
      const up = d.sunrise && time < d.sunrise, say = (t) => (t ? clock(t) : '--');
      return { a: up ? 'Lever' : 'Coucher', b: say(up ? d.sunrise : d.sunset), c: up ? 'Coucher ' + say(d.sunset) : 'Lever ' + say(d.sunrise) };
    },
    /** Course du soleil sur la journée ; la partie au-dessus de l'horizon s'allume. */
    draw(c, w, h, { sun: d, time }, night) {
      const top = Math.max(...d.values), low = Math.min(...d.values), n = d.values.length - 1;
      const y = (v) => 8 + (h - 12) * (1 - (v - low) / Math.max(1, top - low)), line = y(HORIZON);
      const path = () => {
        c.beginPath();
        for (let i = 0; i <= n; i += 4) c.lineTo((w * i) / n, y(d.values[i]));
      };
      path();
      c.strokeStyle = rgba(inkOf(night), 0.24);
      c.lineWidth = 3;
      c.stroke();
      c.save();
      c.beginPath();
      c.rect(0, -10, w, line + 10);
      c.clip();
      const g = c.createLinearGradient(0, y(top), 0, line);
      g.addColorStop(0, rgba(TONES.yellow.base, 0.5));
      g.addColorStop(1, rgba(TONES.yellow.base, 0.02));
      path();
      c.lineTo(w, h + 20);
      c.lineTo(0, h + 20);
      c.closePath();
      c.fillStyle = g;
      c.fill();
      shine(c, night, rgba(TONES.yellow.base), 6, () => {
        path();
        c.strokeStyle = rgba(TONES.yellow.base);
        c.lineWidth = 3.2;
        c.stroke();
      });
      c.restore();
      c.fillStyle = rgba(inkOf(night), night ? 0.17 : 0.13);
      c.fillRect(0, line - 0.6, w, 1.2);
      const f = clamp((time - d.start) / 86400000, 0, 1), v = d.values[Math.round(f * n)];
      dot(c, clamp(w * f, 8, w - 8), y(v), 7.5, v > HORIZON ? TONES.yellow : TONES.indigo, night);
    },
  },
};

/** Valeurs qui rejoignent leur cible en douceur, pour la boussole et le roulis. */
class Ease {
  #now = {};
  dt = 0;
  moving = false;

  value(key, want) {
    const v = this.#now[key] ?? want, next = v + (want - v) * (1 - Math.exp(-this.dt / 0.22));
    if (Math.abs(want - next) > 0.05) this.moving = true;
    return (this.#now[key] = next);
  }

  turn(key, want) {
    const v = this.#now[key] ?? want, gap = delta(v, want);
    if (Math.abs(gap) > 0.1) this.moving = true;
    return (this.#now[key] = normalize(v + gap * (1 - Math.exp(-this.dt / 0.3))));
  }
}

export class DataCards {
  #cards = [];
  #wanted = [];
  #picked = '';
  #ease = new Ease();

  /** `act` reçoit l'action d'une carte touchée : « fuel » ou « tilt ». */
  constructor(root, act) {
    this.root = root;
    for (const [name, card] of Object.entries(CARDS)) {
      const box = el(`<${card.action ? 'button' : 'div'} class="card glass ${name}">${card.html}</${card.action ? 'button' : 'div'}>`);
      if (card.action) box.addEventListener('click', () => act(card.action));
      const parts = {};
      for (const p of box.querySelectorAll('[data-a],[data-b],[data-c],[data-d]')) parts[Object.keys(p.dataset)[0]] = p;
      box.hidden = true;
      root.append(box);
      this.#cards.push({ ...card, name, box, parts, canvas: box.querySelector('canvas'), shown: {} });
    }
  }

  /** Widgets à montrer, dans l'ordre choisi. `count` : combien tiennent à l'écran. */
  pick(names, count) {
    const id = names + ':' + count;
    if (id === this.#picked) return;
    this.#picked = id;
    this.#wanted = names.slice(0, count);
    for (const k of this.#cards) k.box.style.order = this.#wanted.indexOf(k.name);
  }

  update(model) {
    const open = this.#cards.filter((k) => {
      const on = this.#wanted.includes(k.name) && (!k.show || k.show(model));
      if (k.box.hidden === on) k.box.hidden = !on;
      return on;
    });
    for (const k of open) {
      for (const [key, value] of Object.entries(k.text(model))) {
        const id = String(value);
        if (k.shown[key] === id) continue;
        k.shown[key] = id;
        if (Array.isArray(value)) k.parts[key].replaceChildren(value[0], el(`<i>${value[1]}</i>`)); else k.parts[key].textContent = value;
      }
      this.#paint(k, model);
    }
  }

  /** Boussole et roulis, à chaque image tant qu'ils bougent. */
  frame(model, dt) {
    this.#ease.dt = dt;
    this.#ease.moving = false;
    for (const k of this.#cards) if (k.live && !k.box.hidden) this.#paint(k, model);
    this.#ease.dt = 0;
    return this.#ease.moving;
  }

  #paint(k, model) {
    const w = k.canvas.clientWidth, h = k.canvas.clientHeight;
    if (w < 10 || h < 10) return;
    k.draw(canvasFor(k.canvas, w, h, Math.min(3, devicePixelRatio || 1)), w, h, model, model.night, this.#ease);
  }
}

export { el, icon };
