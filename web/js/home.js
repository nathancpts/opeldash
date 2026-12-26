// Accueil : la carte en plein écran, un seul bandeau en bas, l'heure en haut à droite.
// Dans une fenêtre étroite posée à côté de Waze, les mêmes blocs se rangent en colonne, sans carte.
import { clock, duration, price, written } from './base.js';
import { DataCards, el } from './cards.js';
import { GAUGES, Gauge, rgba } from './draw.js';
import { compass } from './geo.js';
import { icon, turnIcon } from './icons.js';
import { MusicPanel, artwork } from './music.js';
import { SLOTS } from './places.js';
import { caption } from './route.js';
import { skyIcon } from './services.js';

const NARROW = 740;

/** Silhouette du bandeau : un rectangle arrondi avec une « casquette » au milieu, au-dessus du compteur. */
export function binPath(w, h, { hump, half, shoulder: k, radius: r }) {
  const c = w / 2;
  return `M${r} ${hump}H${c - half - k}C${c - half - k * 0.35} ${hump} ${c - half - k * 0.15} 0 ${c - half + k * 0.55} 0`
    + `H${c + half - k * 0.55}C${c + half + k * 0.15} 0 ${c + half + k * 0.35} ${hump} ${c + half + k} ${hump}`
    + `H${w - r}A${r} ${r} 0 0 1 ${w} ${hump + r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}`
    + `H${r}A${r} ${r} 0 0 1 0 ${h - r}V${hump + r}A${r} ${r} 0 0 1 ${r} ${hump}Z`;
}

/** N'écrit dans la page que ce qui a changé. */
const shown = new WeakMap();
const once = (node, key, id, write) => {
  const seen = shown.get(node) ?? shown.set(node, {}).get(node);
  if (seen[key] === id) return;
  seen[key] = id;
  write();
};
const text = (node, value) => once(node, 'text', value, () => { node.textContent = value; });
const html = (node, id, make) => once(node, 'html', id, () => { node.innerHTML = make(); });
const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };

export class Home {
  constructor(root, model, map) {
    this.root = root;
    this.model = model;
    this.map = map;
    root.innerHTML = `
      <div class="top">
        <section class="turncard glass" hidden></section>
        <section class="clock glass">
          <b class="time wide"></b>
          <div class="sky" hidden><span></span><b class="wide"></b><em></em></div>
          <button data-do="settings" aria-label="Réglages">${icon('settings', 26)}</button>
        </section>
      </div>
      <div class="notes">
        <div class="demo glass" hidden>Démonstration <button data-do="stopDemo">Arrêter</button></div>
        <div class="help glass" hidden></div>
        <div class="note glass" hidden></div>
      </div>
      <div class="space"></div>
      <div class="mapbar">
        <button class="source glass" data-do="credits" aria-label="Sources de la carte">© <span>OpenStreetMap · OpenMapTiles · OpenFreeMap</span></button>
        <div class="mapbuttons">
          <button class="round back glass" data-do="recenter" aria-label="Recentrer sur la voiture" hidden>${icon('arrow', 25)}</button>
          <button class="round swap glass wide" data-do="swap"></button>
        </div>
      </div>
      <div class="cards" hidden></div>
      <section class="bin">
        <div class="skin"><svg class="shade"><path class="drop"/></svg><div class="fill"></div><svg><defs><linearGradient id="rim" gradientTransform="rotate(62)">
          <stop offset="0" stop-color="var(--edge)"/><stop offset=".3" stop-color="var(--edge-low)"/><stop offset=".72" stop-color="var(--edge-low)"/><stop offset="1" stop-color="var(--edge)"/>
        </linearGradient></defs><path class="rim" stroke="url(#rim)"/></svg></div>
        <div class="dest"></div>
        <button class="speed" aria-label="Vitesse">
          <div class="gauge"></div><b class="kmh wide">0</b><span class="unit">km/h</span>
          <b class="sign wide" hidden></b>
          <div class="ring"><svg viewBox="0 0 56 56" fill="none"><circle cx="28" cy="28" r="26.5" stroke="var(--faint)" stroke-width="2.5"/><path d="M19.4 2.9a26.5 26.5 0 0 1 17.2 0" stroke="var(--red)" stroke-width="3.6" stroke-linecap="round"/></svg><b class="wide">–</b></div>
        </button>
        <div class="tunes"></div>
      </section>`;
    const $ = (s) => root.querySelector(s);
    this.$ = {
      card: $('.turncard'), time: $('.time'), sky: $('.sky'), demo: $('.demo'), help: $('.help'), note: $('.note'), source: $('.source'),
      back: $('.back'), swap: $('.swap'), cards: $('.cards'), bin: $('.bin'), dest: $('.dest'), speed: $('.speed'), kmh: $('.kmh'),
      unit: $('.unit'), sign: $('.sign'), ring: $('.ring svg'), points: $('.ring b'), tunes: $('.tunes'),
    };
    map.onDrawn = () => this.credits();
    this.gauge = new Gauge($('.gauge'));
    this.cards = new DataCards(this.$.cards, (name) => this.do(name));
    this.panel = new MusicPanel(root, model);
    this.turn = 0;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (b) this.do(b.dataset.do, b);
    });
    this.#speedGestures();
    this.#longPress();
  }

  do(name, node) {
    const { model } = this;
    const act = {
      settings: () => model.emit('sheet', 'settings'),
      search: () => model.emit('sheet', 'destination'),
      fuel: () => model.emit('sheet', 'fuel'),
      home: () => model.goTo('home'),
      work: () => model.goTo('work'),
      stop: () => model.stopGuidance(),
      waze: () => model.openWaze(),
      retry: () => model.guide(model.nav.destination),
      recenter: () => model.emit('recenter'),
      credits: () => this.credits(),
      swap: () => {
        model.settings.view = model.settings.view === '3d' ? '2d' : '3d';
        model.emit('recenter');
      },
      tilt: () => {
        model.tilt.ask();
        model.tilt.calibrate();
      },
      music: () => model.toggleMusic(),
      play: () => model.spotify.toggle(),
      next: () => model.spotify.next(),
      previous: () => model.spotify.previous(),
      stopDemo: () => model.emit('stopDemo'),
    }[name];
    act?.(node);
  }

  /** Toucher : cartes de données. Glisser : change de style. */
  #speedGestures() {
    const { speed, unit } = this.$, { model } = this;
    let from = null, swiped = false, timer = 0;
    speed.addEventListener('pointerdown', (e) => {
      from = { x: e.clientX, y: e.clientY };
      swiped = false;
    });
    speed.addEventListener('pointerup', (e) => {
      if (!from) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      from = null;
      if (Math.abs(dx) < 34 || Math.abs(dx) < Math.abs(dy)) return;
      swiped = true;
      const g = GAUGES[model.nextGauge(dx < 0 ? 1 : -1)];
      this.styleName = g.title;
      unit.style.color = rgba(model.night ? g.tone.light : g.tone.base);
      clearTimeout(timer);
      timer = setTimeout(() => {
        this.styleName = null;
        unit.style.color = '';
        this.refresh();
      }, 1500);
      this.refresh();
    });
    speed.addEventListener('click', () => {
      if (!swiped) model.toggleCards();
      swiped = false;
    });
  }

  /** Doigt laissé sur Maison ou Travail : changer l'adresse. */
  #longPress() {
    let timer = 0;
    this.$.dest.addEventListener('pointerdown', (e) => {
      const slot = e.target.closest('[data-do="home"],[data-do="work"]')?.dataset.do;
      clearTimeout(timer);
      if (slot) timer = setTimeout(() => this.model.emit('ask', slot), 650);
    });
    for (const n of ['pointerup', 'pointercancel', 'pointermove']) {
      this.$.dest.addEventListener(n, (e) => (n === 'pointermove' && Math.abs(e.movementX) + Math.abs(e.movementY) < 4) || clearTimeout(timer));
    }
  }

  // -------------------------------------------------------------- Mise en page

  layout() {
    const w = innerWidth, h = innerHeight, b = document.body, css = getComputedStyle(this.root);
    const narrow = w < NARROW, m = narrow && w < 420 ? 14 : 20, top = parseFloat(css.paddingTop), bottom = parseFloat(css.paddingBottom);
    b.classList.toggle('compact', narrow);
    b.style.setProperty('--m', m + 'px');
    this.width = w - 2 * m;
    this.size = { w, h, top, bottom, m };
    this.narrow = narrow;
    this.map.show(!narrow);
    this.map.resize(w, h);

    const big = this.width >= 1080, half = big ? Math.min(212, this.width * 0.2) : 160, shoulder = big ? 70 : 50;
    this.side = this.width / 2 - half - shoulder * 0.75 - 18;
    this.tight = !narrow && this.side < 262;
    if (!narrow) b.style.setProperty('--scale', big ? 1 : 0.82);
    b.style.setProperty('--side', this.side + 'px');
    this.$.dest.classList.toggle('glass', narrow);
    if (!narrow) {
      const d = binPath(this.width, 196, { hump: 50, half, shoulder, radius: 42 });
      for (const p of this.$.bin.querySelectorAll('.drop, .rim')) p.setAttribute('d', d);
      this.$.bin.querySelector('.fill').style.clipPath = `path('${d}')`;
    }
    this.#rooms();
    this.refresh();
  }

  /** Place du panneau musique, et ce qu'il laisse aux autres blocs. */
  #rooms() {
    const { model, narrow, width, root } = this, { w, h, top, bottom, m } = this.size, guiding = model.nav.active;
    document.body.classList.toggle('has-cards', model.cards);
    document.body.classList.toggle('has-music', model.music || this.tight);
    this.map.free = w;
    if (narrow) {
      const notes = root.querySelector('.notes').offsetHeight;
      const rest = h - top - bottom - 64 - (notes ? notes + 14 : 0) - (guiding ? 104 + 78 + 28 : 142 + 14) - (model.cards ? 144 : 0);
      // Le compteur se fait plus petit pour laisser au moins le lecteur de musique entier.
      const scale = Math.min(1.2, width / 430, (h * 0.29) / 196, Math.max(0.6, (rest - 28 - 164) / 196));
      document.body.style.setProperty('--scale', scale.toFixed(3));
      this.panel.fit({ embedded: true, bare: rest - 28 - 196 * scale < 262 });
      this.$.cards.style.marginRight = '';
      root.querySelector('.top').style.paddingRight = '';
      root.style.setProperty('--music', 'auto');
      show(root.querySelector('.clock'), true);
      this.cards.layout(width);
      return;
    }
    const room = model.music ? 434 : 0, tall = h - top - bottom - 146 - 40;
    // La consigne de guidage passe avant la musique : le panneau s'arrête dessous s'il n'y a pas la place à côté.
    const crowded = guiding && width - 434 < 446, high = Math.min(700, crowded ? tall - 118 : tall);
    root.style.setProperty('--music', high + 'px');
    this.panel.fit({ embedded: false, bare: false });
    // Panneau par-dessus la voiture (portrait) : la carte se recentre dans la partie libre.
    if (room && w / 2 + 60 > w - room - m) this.map.free = w - room - m;
    const above = tall - high < 84 ? room : 0;
    root.querySelector('.top').style.paddingRight = above + 'px';
    show(root.querySelector('.clock'), width - above - (guiding ? 460 : 0) > 200);
    root.querySelector('.mapbar').style.paddingRight = room + 'px';
    this.$.cards.style.marginRight = room ? room + 'px' : '';
    this.cards.layout(width - room);
  }

  // -------------------------------------------------------------- Affichage

  refresh() {
    if (!this.size) return;
    const { model, $: { note, demo, back, swap, cards } } = this;
    const rooms = [model.music, model.cards, model.nav.active, model.demo, !!model.notice && this.narrow].join();
    show(note, !!model.notice);
    if (model.notice) text(note, model.notice);
    show(demo, model.demo);
    if (rooms !== this.rooms) {
      this.rooms = rooms;
      this.#rooms();
    }
    this.#clock();
    this.#speed();
    this.#turncard();
    this.#dest();
    this.#tunes();
    this.#help();

    show(back, !model.following);
    // Le bouton annonce la vue qu'il va donner.
    const flat = model.settings.view === '2d';
    text(swap, flat ? '3D' : '2D');
    swap.setAttribute('aria-label', flat ? 'Vue en 3D' : 'Vue de dessus');

    show(cards, model.cards);
    if (model.cards) this.cards.update(model);
    this.panel.refresh(this.narrow || model.music);
  }

  /** Sources de la carte : en entier quand elle apparaît, puis réduites à « © ». Un appui les montre à nouveau. */
  credits() {
    const { source } = this.$;
    source.classList.remove('small');
    clearTimeout(this.fold);
    this.fold = setTimeout(() => source.classList.add('small'), 9000);
  }

  frame(dt) {
    if (this.model.cards) this.cards.frame(this.model, dt);
  }

  #clock() {
    const { time, sky } = this.$, { model } = this, w = model.weather.now;
    text(time, clock(model.time));
    show(sky, !!w);
    if (!w) return;
    const name = skyIcon(w.code, !model.night);
    html(sky.children[0], name, () => icon(name, 27, 2.3));
    text(sky.children[1], w.temperature + '°');
    html(sky.children[2], String(w.icy), () => (w.icy ? icon('snowflake', 18, 2.6) : ''));
  }

  #speed() {
    const { kmh, unit, sign, ring, points, speed } = this.$, { model } = this, { gps, limits } = model;
    const { lost } = gps, over = model.over && !lost, { limit } = limits;
    text(kmh, lost ? '–' : String(gps.kmh));
    text(unit, this.styleName ?? (lost ? 'GPS perdu' : 'km/h'));
    speed.classList.toggle('over', over);
    show(sign, limit !== null);
    if (limit !== null) {
      text(sign, String(limit));
      sign.classList.toggle('long', limit > 99);
    }
    this.gauge.set({ speed: lost ? 0 : gps.kmh, over, limit, style: model.settings.gauge, night: model.night });
    speed.setAttribute('aria-label', lost ? 'Vitesse inconnue, GPS perdu' : `Vitesse ${gps.kmh} kilomètres heure${limit ? `, limitation ${limit}` : ''}`);
    text(points, gps.heading === null ? '–' : compass(gps.heading));
    if (gps.heading !== null) {
      // L'aiguille pointe vers le nord par le plus court chemin.
      this.turn += ((((-gps.heading - this.turn) % 360) + 540) % 360) - 180;
      ring.style.transform = `rotate(${this.turn.toFixed(0)}deg)`;
      // Les reflets du verre tournent avec la voiture.
      const shine = Math.round((150 + Math.sin((gps.heading * Math.PI) / 180) * 46) / 4) * 4;
      once(ring, 'shine', shine, () => document.body.style.setProperty('--shine', shine + 'deg'));
    }
    if (this.narrow) {
      const t = over ? [255, 59, 48] : GAUGES[model.settings.gauge].tone.base;
      once(speed, 'aura', String(t), () => document.body.style.setProperty('--aura', rgba(t, 0.3)));
    }
  }

  #turncard() {
    const { card } = this.$, { nav } = this.model;
    show(card, nav.active);
    if (!nav.active) return;
    const close = `<button class="close" data-do="stop" aria-label="Fermer" style="align-self:center">${icon('x', 22, 2.8)}</button>`;
    if (nav.phase === 'guiding' && nav.progress) {
      const { step, next, distance } = nav.progress;
      html(card, 'guide', () => '<div class="badge"></div><div class="words"><b class="far wide"></b><p class="road"></p></div><div class="then" hidden>Puis<span></span></div>');
      const [badge, words, then] = card.children, id = (s) => s && [s.kind, s.exit, s.turn, s.at].join();
      html(badge, id(step), () => turnIcon(step, step.kind === 'roundabout' ? 58 : 50));
      text(words.children[0], written(distance));
      text(words.children[1], caption(step));
      show(then, !!next);
      if (next) html(then.lastElementChild, id(next), () => turnIcon(next, 30));
      return;
    }
    const name = nav.destination?.name ?? '';
    const view = {
      computing: () => `<div class="badge">${icon('loader-circle', 40, 2.6).replace('class="', 'class="spin ')}</div><div class="words"><b class="far wide">Calcul…</b><p class="road"></p></div>${close}`,
      arrived: () => `<div class="badge green">${turnIcon({ kind: 'arrive' }, 46)}</div><div class="words"><b class="far wide">Arrivé</b><p class="road"></p></div>${close}`,
      failed: () => `<div class="badge red">${icon('triangle-alert', 38, 2.4)}</div><div class="words"><p class="road" style="margin:0;color:rgb(var(--ink));-webkit-line-clamp:4;font-size:16.5px"></p></div>`
        + `<button class="close" data-do="retry" aria-label="Réessayer" style="align-self:center">${icon('refresh-cw', 20, 2.6)}</button>${close}`,
    }[nav.phase];
    if (!view) return;
    html(card, nav.phase + name + nav.error, view);
    text(card.querySelector('.road'), nav.phase === 'failed' ? nav.error : name);
  }

  #dest() {
    const { dest } = this.$, { model } = this, { nav, places, eta, fuel } = model;
    dest.classList.toggle('slim', nav.active || !!model.wazeTrip);
    if (nav.phase === 'guiding' && nav.progress) {
      const p = nav.progress;
      const short = this.tight || this.narrow;
      html(dest, 'guide' + short, () => `<div class="trip"><div><b class="wide"></b><span class="cut"></span></div><button class="stop" data-do="stop">${short ? 'Arrêter' : 'Arrêter le trajet'}</button></div>`);
      text(dest.querySelector('b'), clock(model.time + p.seconds * 1000));
      text(dest.querySelector('span'), `${duration(p.seconds)} · ${written(p.remaining)}`);
      return;
    }
    if (model.wazeTrip && !nav.active) {
      html(dest, 'waze', () => '<div class="trip"><button data-do="waze"><b class="wide cut" style="display:block;font-size:22px"></b><span class="cut">Guidage dans Waze : y revenir</span></button><button class="stop" data-do="stop">Masquer</button></div>');
      text(dest.querySelector('b'), model.wazeTrip.name);
      return;
    }
    if (this.tight) {
      html(dest, 'keys', () => `<div class="keys"><button data-do="search" aria-label="Où va-t-on ?">${icon('search', 26, 2.6)}</button><button data-do="fuel" aria-label="Essence">${icon('fuel', 25)}</button>`
        + `<button data-do="home" aria-label="Maison">${icon('house', 25)}</button><button data-do="work" aria-label="Travail">${icon('briefcase', 25)}</button></div>`);
      return;
    }
    html(dest, 'full', () => `<button class="go" data-do="search">${icon('search', 24, 2.8)}Où va-t-on ?</button><div class="quick">`
      + Object.entries(SLOTS).map(([k, s]) => `<button data-do="${k}"><b>${s.title}</b><span></span></button>`).join('')
      + '<button data-do="fuel"><b>Essence</b><span></span></button></div>');
    const labels = dest.querySelectorAll('.quick span');
    Object.keys(SLOTS).forEach((k, i) => text(labels[i], !places[k] ? 'Ajouter' : eta[k] ? '≈ ' + duration(eta[k]) : 'Y aller'));
    text(labels[2], fuel.cheapest ? price(fuel.cheapest.price) : 'Prix');
  }

  #tunes() {
    const { tunes } = this.$, { spotify } = this.model;
    if (this.narrow) return;
    if (spotify.link !== 'connected') {
      html(tunes, 'link' + this.tight, () => `<button class="link" data-do="music">${icon('music', 32, 2.6)}${this.tight ? 'Spotify' : 'Relier Spotify'}</button>`);
      return;
    }
    const t = spotify.track, play = icon(spotify.playing ? 'pause' : 'play', 22);
    if (this.tight) {
      html(tunes, 'keys', () => `<div class="keys"><button data-do="music" aria-label="Ouvrir la musique"><div class="art"></div></button><button class="main" data-do="play" aria-label="Lecture"></button>`
        + `<button data-do="previous" aria-label="Titre précédent">${icon('previous', 24)}</button><button data-do="next" aria-label="Titre suivant">${icon('next', 24)}</button></div>`);
    } else {
      html(tunes, 'full', () => `<div class="player"><button data-do="music" aria-label="Ouvrir la musique et les paroles"><div class="art"></div></button><div class="info">`
        + '<button data-do="music"><div class="title cut"></div><div class="artist cut"></div></button><div class="bar"><i></i></div>'
        + `<div class="transport"><button data-do="previous" aria-label="Titre précédent">${icon('previous', 23)}</button><button class="main" data-do="play" aria-label="Lecture"></button><button data-do="next" aria-label="Titre suivant">${icon('next', 23)}</button></div></div></div>`);
      text(tunes.querySelector('.title'), t?.title ?? 'Rien en lecture');
      this.song();
    }
    html(tunes.querySelector('.main'), String(spotify.playing), () => play);
    const art = tunes.querySelector('.art');
    html(art, t?.art ?? 'none', () => artwork(t?.art, 34));
  }

  /** Avancement du titre et parole du moment, rafraîchis plus souvent que le reste. */
  song() {
    const { spotify } = this.model, box = this.$.tunes.querySelector('.player');
    if (box) {
      const t = spotify.track, line = this.panel.sung();
      box.querySelector('.bar i').style.transform = `scaleX(${t?.duration ? spotify.position() / t.duration : 0})`;
      const a = box.querySelector('.artist');
      text(a, line || (t?.artist ?? 'Touche pour choisir'));
      a.classList.toggle('sung', !!line);
    }
    this.panel.song();
  }

  #help() {
    const { help } = this.$, { access } = this.model.gps, bad = access === 'denied' || access === 'coarse';
    show(help, bad && !this.model.demo);
    if (!bad) return;
    html(help, access, () => icon('map-pin-off', 30) + (access === 'coarse'
      ? '<div><b>Position trop approximative</b>Réglages de l’iPad › Confidentialité et sécurité › Service de localisation › Sites web Safari : active « Position exacte ».</div>'
      : '<div><b>Position refusée</b>Ferme Opel Dash (balaye-la vers le haut), rouvre-la et touche « Autoriser ». Rien ne s’affiche ? Réglages › Confidentialité et sécurité › Service de localisation › Sites web Safari.</div>'));
  }
}

export { el };
