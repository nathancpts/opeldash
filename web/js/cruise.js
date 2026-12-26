// Vue autoroute : sur une longue ligne droite, un panneau glisse à gauche avec la vitesse, ta voiture sur sa route et la musique.
// Le reste du temps, il n'existe pas : la carte garde tout l'écran.
import { lineColor } from './alerts.js';
import { compass } from './geo.js';
import { icon } from './icons.js';
import { artwork } from './music.js';
import { Scene, ahead } from './scene.js';
import { arrive, calm, leave } from './spring.js';
import { once, roll, show, text } from './write.js';

/** « #ff3b30 » en trois nombres de 0 à 1. */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** Allure montrée pendant l'aperçu des réglages, quand la voiture est garée. */
const TRIAL = { kmh: 130, limit: 130 };

export class Cruise {
  /** Vrai quand le panneau est à l'écran. */
  open = false;
  #scene = null;
  #turn = 0;
  #pace = 0;
  #out = null;
  #drawn = '';

  constructor(root, model) {
    this.model = model;
    this.el = document.createElement('section');
    this.el.className = 'cruise';
    this.el.hidden = true;
    this.el.innerHTML = `<canvas class="scene"></canvas>
      <div class="pace"><b class="kmh2">0</b><span class="unit2"><b>km/h</b><i><svg viewBox="0 0 24 24" width="1.7rem" height="1.7rem"><path d="M12 2.5 18.5 21 12 17.2 5.5 21z" fill="currentColor"/></svg><em></em></i></span></div>
      <b class="sign2" hidden></b><div class="track"><i></i><em></em></div>
      <button class="trial" data-do="cruise" hidden>Aperçu<span>Fermer</span></button>
      <button class="fold" data-do="cruise" aria-label="Fermer la vue autoroute">${icon('chevron-left', '2.2rem', 3)}</button>
      <div class="song2"><div class="aura"></div><button class="art" data-do="music" aria-label="Ouvrir la musique et les paroles"></button><button class="names" data-do="music"><div class="title cut"></div><div class="artist cut"></div></button>
        <div class="bar"><i></i></div><div class="transport"><button data-do="previous" aria-label="Titre précédent">${icon('previous', '3rem')}</button><button class="main" data-do="play" aria-label="Lecture"></button><button data-do="next" aria-label="Titre suivant">${icon('next', '3rem')}</button></div></div>`;
    root.prepend(this.el);
    const $ = (s) => this.el.querySelector(s);
    this.$ = { canvas: $('.scene'), kmh: $('.kmh2'), unit: $('.unit2 b'), needle: $('.unit2 svg'), points: $('.unit2 em'), sign: $('.sign2'), track: $('.track'), trial: $('.trial'), song: $('.song2'), title: $('.title'), artist: $('.artist'), bar: $('.bar i'), art: $('.art'), play: $('.main') };
    // Un glissement vers la gauche (ou vers le bas, en hauteur) la referme.
    let from = null;
    this.el.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; }, { passive: true });
    this.el.addEventListener('pointerup', (e) => {
      if (from && (from.x - e.clientX > 70 || (this.tall && e.clientY - from.y > 70))) model.leaveCruise();
      from = null;
    }, { passive: true });
  }

  /** Montre ou range le panneau. `away` : par où il entre et sort. */
  toggle(on, tall, animate) {
    this.tall = tall;
    if (on === this.open) return;
    this.open = on;
    this.#out?.cancel();
    this.#out = null;
    const box = () => (tall ? { y: this.el.offsetHeight + 40 } : { x: -this.el.offsetWidth - 40 });
    if (on) {
      this.#scene ??= new Scene(this.$.canvas, { body: this.model.settings.body });
      this.el.hidden = false;
      if (animate) arrive(this.el, box(), { time: 0.7, bounce: 0.04, fade: 0 });
      return;
    }
    if (!animate || calm()) {
      this.el.hidden = true;
      return;
    }
    const out = (this.#out = leave(this.el, box(), { ms: 420 }));
    out.finished.then(() => {
      if (this.#out !== out) return;
      this.#out = null;
      this.el.hidden = true;
      out.cancel();
    }, () => {});
  }

  refresh() {
    if (!this.open) return;
    const { model, $ } = this, { gps, limits, spotify } = model, trial = model.trial && gps.kmh < 5, kmh = trial ? TRIAL.kmh : gps.kmh, limit = trial ? TRIAL.limit : limits.limit, over = model.over && !gps.lost;
    text($.kmh, gps.lost && !trial ? '–' : String(kmh));
    $.kmh.classList.toggle('three', kmh > 99);
    text($.unit, gps.lost && !trial ? (model.car.along !== null ? 'Position estimée' : 'GPS perdu') : 'km/h');
    this.el.classList.toggle('over', over);
    show($.trial, !!model.trial);
    show($.sign, limit !== null);
    if (limit !== null) {
      once($.sign, 'limit', limit, () => {
        $.sign.textContent = limit;
        arrive($.sign, { s: 0.5 }, { time: 0.5, bounce: 0.34, fade: 0 });
      });
      $.sign.classList.toggle('long', limit > 99);
      $.track.lastElementChild.style.left = Math.min(100, (limit / 150) * 100) + '%';
    }
    show($.track.lastElementChild, limit !== null);
    show($.points.parentElement, gps.heading !== null);
    if (gps.heading !== null) {
      text($.points, compass(gps.heading));
      this.#turn += ((((-gps.heading - this.#turn) % 360) + 540) % 360) - 180;
      $.needle.style.transform = `rotate(${this.#turn.toFixed(0)}deg)`;
    }
    const t = spotify.link === 'connected' ? spotify.track : null;
    $.song.classList.toggle('playing', spotify.playing);
    roll($.title, t?.title ?? (spotify.link === 'connected' ? 'Rien en lecture' : 'Relier Spotify'), true);
    once($.play, 'state', String(spotify.playing), () => { $.play.innerHTML = icon(spotify.playing ? 'pause' : 'play', '3rem'); });
    once($.art, 'art', t?.art ?? 'none', () => { $.art.innerHTML = artwork(t?.art, '4.4rem'); });
  }

  /** Avancement du titre et parole du moment. `line` : la parole chantée. */
  song(line) {
    if (!this.open) return;
    const { spotify } = this.model, t = spotify.track;
    this.$.bar.style.transform = `scaleX(${t?.duration ? spotify.position() / t.duration : 0})`;
    roll(this.$.artist, line || (t?.artist ?? 'Ta musique et les paroles, ici'), !line);
    this.$.artist.classList.toggle('sung', !!line);
  }

  /** À chaque image : la route, la voiture et le trait de vitesse. */
  frame(dt, tone) {
    if (!this.open || !this.#scene) return;
    const { model } = this, { gps, car, nav } = model, trial = model.trial && gps.kmh < 5, p = nav.phase === 'guiding' ? nav.progress : null, h = p && model.alerts.ahead[0];
    Object.assign(this.#scene, {
      night: model.night, paint: model.settings.paint, body: model.settings.body, guiding: !!p || trial, ghost: gps.lost && !trial, tone,
      speed: trial ? TRIAL.kmh / 3.6 : car.rolling,
      hazard: h && h.distance < 165 ? { from: h.distance, to: Math.max(h.distance + 14, h.end - p.along), color: rgb(lineColor(h)) } : null,
      road: trial ? null : ahead(car),
    });
    this.#scene.frame(performance.now() / 1000, dt);
    const want = trial ? TRIAL.kmh : gps.lost ? 0 : gps.kmh;
    this.#pace += (want - this.#pace) * (1 - Math.exp(-dt / 0.18));
    const at = Math.min(1, this.#pace / 150).toFixed(4);
    if (at !== this.#drawn) {
      this.#drawn = at;
      this.$.track.firstElementChild.style.transform = `scaleX(${at})`;
    }
  }
}
