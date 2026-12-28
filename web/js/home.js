// Accueil : la carte en plein écran et des îlots de verre. En haut à gauche la prochaine manœuvre, au centre une seule alerte à la fois,
// en bas le trajet, la vitesse et la musique. Dans une fenêtre étroite posée à côté de Waze, tout se range en colonne, sans carte.
import { KINDS, lineColor } from './alerts.js';
import { clock, duration, price, written } from './base.js';
import { DataCards, el } from './cards.js';
import { choose } from './charge.js';
import { Cruise } from './cruise.js';
import { GAUGES, Gauge, rgba } from './draw.js';
import { clamp, compass } from './geo.js';
import { icon, laneIcon, turnIcon } from './icons.js';
import { MusicPanel, artwork, safe } from './music.js';
import { SLOTS } from './places.js';
import { money } from './garage.js';
import { arrive, calm, fromSpot, glide, leave, present } from './spring.js';
import { signs } from './route.js';
import { skyIcon } from './services.js';
import { html, once, roll, show, text } from './write.js';

const NARROW = 740;
/** Largeur de la vue autoroute, et sa hauteur quand l'iPad est debout, en rem. */
const CRUISE = 41, CRUISE_TALL = 54;
const SIZES = { normal: 1, large: 1.1, huge: 1.22 };

/** Par où s'en vont les blocs : vers le bord d'où ils sont venus. */
const UP = { y: -46, s: 0.94 }, LEFT = { x: -70, s: 0.96 }, SMALL = { s: 0.5 };
/** « 550 m » : le nombre en grand, l'unité plus discrète. */
const split = (value) => value.replace(/^([\d,]+) (\D+)$/, '$1<small>$2</small>');

export class Home {
  /** Hauteur du clavier quand on cherche une musique, en pixels. */
  keys = 0;

  constructor(root, model, map) {
    this.root = root;
    this.model = model;
    this.map = map;
    root.innerHTML = `
      <div class="top">
        <section class="turncard glass" data-do="steps" hidden></section>
        <section class="clock glass">
          <b class="time wide"></b>
          <div class="sky" hidden><span></span><b class="wide"></b><em></em></div>
          <button data-do="settings" aria-label="Réglages">${icon('settings', '2.7rem')}</button>
        </section>
      </div>
      <div class="notes">
        <div class="alert glass" role="button" data-do="alert" hidden></div>
        <div class="help glass" hidden></div>
        <div class="note glass" hidden></div>
      </div>
      <div class="space"></div>
      <div class="mapbar">
        <div class="left">
          <div class="demo glass" hidden>Démonstration <button data-do="stopDemo">Arrêter</button></div>
          <button class="brief glass" data-do="overview" aria-label="Voir tout le trajet" hidden><b class="wide"></b><span></span></button>
        </div>
        <div class="mapbuttons">
          <button class="back" data-do="recenter" hidden>${icon('arrow', '2.3rem')}Recentrer</button>
          <button class="round glass find" data-do="search" aria-label="Chercher une destination" hidden>${icon('search', '2.7rem', 2.5)}</button>
          <button class="round hazards" data-do="hazards" aria-label="Alertes sur le trajet" hidden>${icon('triangle-alert', '2.9rem', 2.4)}<b></b></button>
          <button class="round glass mute" data-do="mute" hidden></button>
          <button class="energy glass" data-do="fuel" aria-label="Énergie : stations et prix autour de toi"><span></span><b class="wide"></b></button>
          <button class="seg glass" data-do="swap" aria-label="Changer la vue de la carte"><b class="wide">2D</b><b class="wide">3D</b></button>
        </div>
      </div>
      <div class="cards" hidden></div>
      <section class="dock">
        <div class="dest glass"></div>
        <button class="speed glass" aria-label="Vitesse">
          <div class="gauge"></div><b class="kmh wide">0</b><span class="unit">km/h</span>
          <b class="sign" hidden></b>
          <div class="ring"><svg viewBox="0 0 56 56" fill="none"><circle cx="28" cy="28" r="26.4" stroke="var(--faint)" stroke-width="2.8"/><path d="M19.4 2.9a26.5 26.5 0 0 1 17.2 0" stroke="var(--red)" stroke-width="3.8" stroke-linecap="round"/></svg><b class="wide">–</b></div>
        </button>
        <div class="tunes glass"></div>
      </section>`;
    const $ = (s) => root.querySelector(s);
    this.$ = {
      card: $('.turncard'), time: $('.time'), sky: $('.sky'), alert: $('.alert'), demo: $('.demo'), help: $('.help'), note: $('.note'),
      back: $('.back'), energy: $('.energy'), seg: $('.seg'), find: $('.find'), brief: $('.brief'), clock: $('.clock'), hazards: $('.hazards'), mute: $('.mute'), cards: $('.cards'), dock: $('.dock'), dest: $('.dest'), speed: $('.speed'), kmh: $('.kmh'),
      unit: $('.unit'), sign: $('.sign'), ring: $('.ring svg'), points: $('.ring b'), tunes: $('.tunes'),
    };
    this.gauge = new Gauge($('.gauge'));
    this.cards = new DataCards(this.$.cards, (name) => this.do(name));
    this.panel = new MusicPanel(root, model);
    this.cruise = new Cruise(root, model);
    /** Blocs de verre, pour la carte graphique. */
    this.panes = [...root.querySelectorAll('.glass')];
    this.turn = 0;
    // Message quand une feuille est ouverte : il passe devant elle, avec son propre fond.
    this.toast = document.body.appendChild(el('<div class="toast" hidden></div>'));
    new ResizeObserver(() => this.size && this.#rooms()).observe(this.$.card);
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
      place: () => model.goTo(node.dataset.id),
      stop: () => model.stopGuidance(),
      onward: () => model.onward(),
      waze: () => model.openWaze(),
      retry: () => model.guide(model.nav.destination, model.after, model.later),
      recenter: () => model.emit('recenter'),
      overview: () => model.emit('overview'),
      steps: () => model.nav.phase === 'guiding' && model.emit('sheet', 'stages'),
      mute: () => model.mute(),
      swap: () => {
        model.settings.view = model.settings.view === '3d' ? '2d' : '3d';
        model.emit('recenter');
      },
      alert: () => {
        const a = model.alerts.current;
        if (a?.dodge) {
          model.dodge(a.hazard);
          return;
        }
        model.alerts.accept();
      },
      decline: () => model.alerts.decline(),
      hazards: () => model.emit('sheet', 'hazards'),
      tilt: () => {
        model.tilt.ask();
        model.tilt.calibrate();
      },
      music: () => model.toggleMusic(),
      play: () => model.spotify.toggle(),
      next: () => model.spotify.next(),
      previous: () => model.spotify.previous(),
      stopDemo: () => model.emit('stopDemo'),
      cruise: () => model.leaveCruise(),
    }[name];
    act?.(node);
  }

  /** Avant l'ouverture : rien ne dépasse de l'écran de lancement. */
  hide() { this.root.style.opacity = 0; }

  /** Les blocs arrivent chacun de son bord, l'un après l'autre, et le compteur fait son balayage. */
  enter() {
    const { root, $: { dest, speed, tunes, seg, card, dock }, size: { h, unit } } = this, down = h - dock.getBoundingClientRect().top + 2 * unit;
    root.style.transition = 'none';
    root.style.opacity = '';
    this.awake = true;
    const at = 420, bottom = (node, delay) => arrive(node, { y: down, s: 0.94 }, { time: 0.72, bounce: 0.2, delay: at + delay, fade: 0 });
    bottom(speed, 0);
    bottom(dest, 90);
    bottom(tunes, 170);
    arrive(root.querySelector('.clock'), { y: -12 * unit, s: 0.94 }, { time: 0.7, bounce: 0.2, delay: at + 130, fade: 0 });
    if (!card.hidden) arrive(card, { x: -50 * unit }, { time: 0.7, bounce: 0.16, delay: at + 60, fade: 0 });
    for (const n of [seg, this.$.energy]) arrive(n, { x: 18 * unit }, { time: 0.6, bounce: 0.22, delay: at + 330, fade: 0 });
    setTimeout(() => this.gauge.sweep(), at + 380);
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
    let timer = 0, held = false;
    this.$.dest.addEventListener('pointerdown', (e) => {
      const slot = e.target.closest('[data-do="place"]')?.dataset.id;
      clearTimeout(timer);
      held = false;
      if (slot) {
        timer = setTimeout(() => {
          held = true;
          this.model.emit('editPlace', slot);
        }, 650);
      }
    });
    // Le doigt se lève ensuite : ce n'est pas un toucher de plus, le trajet ne part pas.
    this.$.dest.addEventListener('click', (e) => {
      if (held) e.stopPropagation();
      held = false;
    }, { capture: true });
    for (const n of ['pointerup', 'pointercancel', 'pointermove']) {
      this.$.dest.addEventListener(n, (e) => (n === 'pointermove' && Math.abs(e.movementX) + Math.abs(e.movementY) < 4) || clearTimeout(timer));
    }
  }

  // -------------------------------------------------------------- Mise en page

  layout() {
    const { clientWidth: w, clientHeight: h } = this.root, b = document.body, narrow = w < NARROW;
    // Tout est en rem : la taille choisie dans les réglages agrandit textes, boutons et blocs ensemble.
    const unit = 10 * (narrow ? Math.min(1, w / 400) : SIZES[this.model.settings.size]);
    document.documentElement.style.fontSize = unit + 'px';
    const css = getComputedStyle(this.root), top = parseFloat(css.paddingTop), bottom = parseFloat(css.paddingBottom), m = parseFloat(css.paddingLeft);
    this.size = { w, h, top, bottom, m, unit };
    this.width = w - 2 * m;
    this.narrow = narrow;
    b.classList.toggle('compact', narrow);
    // Pas assez large pour trois blocs côte à côte : la vitesse passe au-dessus des deux autres.
    b.classList.toggle('stacked', !narrow && this.width / unit < 104);
    this.model.single = b.classList.contains('stacked');
    this.map.show(!narrow);
    this.map.resize(w, h);
    this.$.dest.classList.toggle('glass', true);
    this.#rooms();
    this.refresh();
  }

  /** Place du panneau musique, et ce qu'il laisse aux autres blocs. */
  #rooms() {
    // Clavier ouvert : ce qui est à côté se range au-dessus.
    const { model, narrow, root, keys } = this, { w, h, top, m, unit } = this.size, cruise = this.cruise.open, low = document.body.classList.contains('stacked'), lead = cruise && !low ? CRUISE * unit : 0, width = this.width - lead, bottom = Math.max(this.size.bottom, keys ? keys + 1.4 * unit : 0), guiding = model.nav.active;
    document.body.classList.toggle('has-cards', model.cards);
    document.body.classList.toggle('has-music', model.music);
    // On cherche un titre et la place est comptée : la musique garde tout ce qui dépasse du clavier, le reste revient après.
    const free = h - top - bottom, alone = !!keys && model.music && (narrow || (low && free < 74 * unit));
    document.body.classList.toggle('seeking', !!keys && model.music);
    document.body.classList.toggle('alone', alone);
    root.style.setProperty('--lift', keys ? bottom - this.size.bottom + 'px' : '0px');
    document.body.classList.toggle('cruising', cruise);
    root.style.paddingLeft = lead ? lead + m + 'px' : '';
    root.style.setProperty('--lead', lead + 'px');
    this.map.lead = lead;
    this.map.free = w;
    this.cards.pick(model.settings.widgets, narrow ? 1 : 3);
    if (narrow) {
      const rest = h - top - bottom - 6.8 * unit - (guiding ? 33 : 16.8) * unit - 1.4 * unit - (model.cards ? 15.8 * unit : 0);
      // Le compteur se fait plus petit pour laisser au moins le lecteur de musique entier.
      const scale = Math.min(1.16, width / (41.2 * unit), (h * 0.3) / (20.8 * unit), Math.max(0.6, (rest - 19 * unit) / (20.8 * unit)));
      document.body.style.setProperty('--scale', scale.toFixed(3));
      this.panel.fit({ embedded: true, bare: !alone && rest - 2.8 * unit - 20.8 * unit * scale < 27 * unit });
      root.querySelector('.top').style.paddingRight = '';
      root.style.setProperty('--music', alone ? free + 'px' : 'auto');
      this.timed = true;
      show(this.$.clock, true);
      return;
    }
    const stacked = document.body.classList.contains('stacked'), gap = 1.4 * unit;
    document.body.classList.toggle('pane', model.music && !stacked);
    document.body.classList.toggle('desk', model.music && stacked);
    // En largeur, la musique prend toute la colonne de droite et le reste se serre à gauche.
    // En hauteur, elle s'étale en bas sur toute la largeur, comme une console, et le compteur monte se poser dessus.
    const pane = model.music && !stacked, desk = model.music && stacked;
    const dock = this.$.dock.offsetHeight, rest = cruise && low ? Math.min(CRUISE_TALL * unit, h * 0.48) : 0;
    root.style.paddingBottom = rest ? rest + gap + 'px' : '';
    root.style.setProperty('--cruise-h', rest + 'px');
    root.style.setProperty('--dock', dock + 'px');
    const room = pane ? 43 * unit + gap : 0, high = pane || alone ? free : Math.min(47 * unit, free - (keys ? (guiding ? 44.5 : 38.5) : 44) * unit);
    root.style.setProperty('--music', high + 'px');
    this.map.frame = { top: top + (guiding ? 17 : 9) * unit, bottom: bottom + dock + (desk ? high + gap : 0) + rest + 8.6 * unit };
    this.$.dock.style.paddingRight = pane ? room + 'px' : '';
    this.panel.fit({ embedded: false, bare: false });
    // La voiture reste au milieu de la partie libre de la carte.
    if (room) this.map.free = w - room - m;
    const above = room, spare = width - above - (guiding ? 47.4 * unit : 0), clock = spare > 22 * unit;
    this.$.clock.classList.toggle('tight', spare < 33.5 * unit);
    root.querySelector('.top').style.paddingRight = above + 'px';
    this.timed = clock;
    show(this.$.clock, clock && !this.#covered());
    show(this.$.find, (desk || !!rest) && !guiding);
    show(this.$.brief, (desk || !!rest) && guiding);
    this.desk = desk;
    this.low = !!rest;
    root.querySelector('.mapbar').style.paddingRight = room + 'px';
    this.$.cards.style.marginRight = room ? room + 'px' : '';
    // Pendant un guidage, l'alerte se range sous la manœuvre, du côté du conducteur. Sinon, en haut au centre.
    const beside = width - above - (clock ? root.querySelector('.clock').offsetWidth + gap : 0), wide = beside > 42 * unit;
    document.body.classList.toggle('guiding', guiding);
    root.style.setProperty('--notes-width', (guiding ? this.$.card.offsetWidth || Math.min(46 * unit, width - above) : wide ? beside : width - above) + 'px');
    root.style.setProperty('--notes-top', guiding ? top + this.$.card.offsetHeight + gap + 'px' : wide ? top + 'px' : top + 6.8 * unit + gap + 'px');
  }

  // -------------------------------------------------------------- Affichage

  refresh() {
    if (!this.size) return;
    const { model, $: { note, demo, back, seg, hazards, mute, cards } } = this;
    const cruise = model.cruise && !this.narrow && !model.music && !model.cards, rooms = [cruise, model.music, model.cards, model.nav.phase, !!model.demo, model.settings.widgets, !!model.nav.progress?.next, !!model.weather.now].join();
    const front = document.body.classList.contains('sheeted');
    present(note, !!model.notice && !front, UP);
    show(this.toast, !!model.notice && front);
    if (model.notice) for (const n of [note, this.toast]) text(n, model.notice);
    show(demo, !!model.demo);
    this.#aside();
    this.#clock();
    this.#speed();
    this.#turncard();
    this.#dest();
    this.#tunes();
    this.#help();
    this.#alert();

    present(back, !model.following || this.map.touring, SMALL);
    const flat = model.settings.view === '2d';
    this.#energy();
    seg.children[0].classList.toggle('on', flat);
    seg.children[1].classList.toggle('on', !flat);
    const ahead = model.nav.phase === 'guiding' ? model.alerts.ahead.length : 0;
    present(hazards, ahead > 0, SMALL);
    if (ahead) text(hazards.lastElementChild, String(ahead));
    // La voix du GPS se coupe et se remet d'un toucher, pendant tout le trajet.
    const { voice } = model.settings;
    present(mute, model.nav.phase === 'guiding', SMALL);
    html(mute, String(voice), () => icon(voice ? 'volume-2' : 'volume-x', '2.9rem', 2.3));
    mute.classList.toggle('off', !voice);
    if (mute.ariaLabel !== (voice ? 'Couper la voix du GPS' : 'Remettre la voix du GPS')) mute.ariaLabel = voice ? 'Couper la voix du GPS' : 'Remettre la voix du GPS';

    if ((this.desk || this.low) && model.nav.progress) {
      const { seconds } = model.arrival;
      text(this.$.brief.children[0], clock(model.time + seconds * 1000));
      text(this.$.brief.children[1], `${duration(seconds)} · ${written(model.nav.progress.remaining)}`);
    }

    const shown = !cards.hidden, playing = this.playing ?? false, open = model.music && !this.narrow, moved = rooms !== this.rooms;
    const apply = () => {
      present(cards, model.cards, { y: 60, s: 0.86 }, { parts: [...cards.children].filter((c) => !c.hidden), lift: true });
      if (this.narrow || model.music) this.panel.refresh(true); else if (!playing) this.panel.refresh(false);
      if (moved) {
        this.rooms = rooms;
        this.#cruise(cruise);
        this.#rooms();
      }
    };
    if (this.narrow || !this.awake || !moved) apply(); else this.#rearrange(apply, open !== playing ? open : null);
    this.playing = open;
    if (model.cards && !shown && this.awake) [...cards.children].filter((c) => !c.hidden).forEach((c, i) => arrive(c, { y: 70, s: 0.82 }, { time: 0.5, bounce: 0.22, delay: i * 55, fade: 0.3 }));
    if (model.cards) this.cards.update(model);
    this.cruise.refresh();
  }

  /** Bouton « Énergie » : le prix le plus bas du moment, pour ta voiture. */
  #energy() {
    const { energy } = this.$, { garage, fuel, charge, settings } = this.model, electric = garage.electric, best = electric ? choose(charge.stations, settings)[0] : fuel.cheapest;
    html(energy.children[0], String(electric), () => icon(electric ? 'zap' : 'fuel', '2.7rem', 2.3));
    show(energy.children[1], !!best);
    if (best) text(energy.children[1], electric ? money(best.price) : price(best.price));
  }

  /** Vue autoroute : le compteur et la musique du bas s'en vont, le panneau prend leur suite. */
  #cruise(on) {
    if (on === this.cruise.open) return;
    const { speed, tunes, dest } = this.$, tall = document.body.classList.contains('stacked'), down = 26 * this.size.unit, blocks = tall ? [speed, dest, tunes] : [speed, tunes];
    this.cruise.toggle(on, tall, this.awake);
    for (const n of [speed, dest, tunes]) {
      const stay = !on || !blocks.includes(n), was = n.hidden;
      if (!this.awake) show(n, stay); else present(n, stay, { y: down }, { lift: true });
      if (stay && was && this.awake) arrive(n, { y: down, s: 0.94 }, { time: 0.62, bounce: 0.14, fade: 0 });
    }
  }

  /** Changement de disposition : les blocs glissent, et la musique sort de sa pochette ou y rentre. */
  #rearrange(apply, music) {
    const { dest, speed, tunes, clock: time, seg, back, hazards, energy, mute } = this.$, panel = this.panel.el, from = tunes.getBoundingClientRect();
    glide([dest, speed, tunes, time, seg, energy, back, hazards, mute, this.$.card].filter((n) => n.offsetWidth), apply);
    if (music === null) return;
    this.going?.cancel();
    this.going = null;
    if (music) {
      arrive(panel, fromSpot(panel, from, 0.3), { time: 0.5, bounce: 0.12, fade: 0.25 });
      return;
    }
    const out = (this.going = leave(panel, fromSpot(panel, tunes, 0.3), { ms: 260 }));
    out.finished.then(() => {
      if (this.going !== out) return;
      this.going = null;
      this.panel.refresh(this.model.music);
      out.cancel();
    }, () => {});
  }

  frame(dt) {
    if (this.model.cards) this.cards.frame(this.model, dt);
    this.cruise.frame(dt, this.map.tone);
  }

  /** Une feuille ouverte au milieu de l'écran cache-t-elle une partie de l'heure ? */
  #covered() {
    const sheet = !this.narrow && document.body.classList.contains('sheeted') && document.querySelector('#sheets .sheet:not(.leaving-sheet)');
    return !!sheet && sheet.offsetLeft + sheet.offsetWidth > this.size.w - this.size.m - 33 * this.size.unit;
  }

  /** Dans ce cas, tout le bloc s'efface en attendant : une moitié d'heure ne sert à rien. */
  #aside() {
    const { clock } = this.$, on = this.timed !== false && !this.#covered(), back = on && clock.hidden;
    present(clock, on, UP);
    if (back) arrive(clock, UP, { time: 0.45, bounce: 0.1 });
  }

  #clock() {
    const { time, sky } = this.$, { model } = this, w = model.weather.now;
    text(time, clock(model.time));
    show(sky, !!w);
    if (!w) return;
    const name = skyIcon(w.code, !model.night);
    html(sky.children[0], name, () => icon(name, '3rem', 2.2));
    text(sky.children[1], w.temperature + '°');
    html(sky.children[2], String(w.icy), () => (w.icy ? icon('snowflake', '2.1rem', 2.6) : ''));
  }

  #speed() {
    const { kmh, unit, sign, ring, points, speed } = this.$, { model } = this, { gps, limits } = model;
    const { lost } = gps, over = model.over && !lost, { limit } = limits;
    text(kmh, lost ? '–' : String(gps.kmh));
    // Chiffre net : on peut s'y fier. Chiffre pâle : le GPS est imprécis à cet endroit.
    const unsure = !lost && gps.quality === 'fair' && gps.moving;
    // Dans un tunnel, sur un trajet, la voiture continue sur sa lancée : la position est estimée.
    const guessed = lost && model.nav.phase === 'guiding' && model.car.along !== null;
    text(unit, this.styleName ?? (guessed ? 'Position estimée' : lost ? 'GPS perdu' : unsure ? 'GPS imprécis' : 'km/h'));
    this.map.ghost = lost;
    speed.classList.toggle('unsure', unsure);
    speed.classList.toggle('over', over);
    show(sign, limit !== null);
    if (limit !== null) {
      // La limitation vient de changer : le panneau rebondit, on le remarque sans quitter la route des yeux.
      once(sign, 'limit', limit, () => {
        sign.textContent = limit;
        if (this.awake) arrive(sign, { s: 0.5 }, { time: 0.5, bounce: 0.34, fade: 0 });
      });
      sign.classList.toggle('long', limit > 99);
    }
    this.gauge.set({ speed: lost ? 0 : gps.kmh, over, limit, style: model.settings.gauge, night: model.night, scale: this.narrow ? 1.2 : SIZES[model.settings.size] });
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

  /** Alerte du moment : surgit, dit l'essentiel, puis s'en va. */
  #alert() {
    const { alert } = this.$, a = this.model.alerts.current;
    present(alert, !!a, document.body.classList.contains('guiding') ? LEFT : UP);
    if (!a) return;
    const k = KINDS[a.kind];
    a.dodge = !!a.hazard && ['jam', 'accident', 'closed', 'fire', 'flood'].includes(a.kind) && this.model.nav.phase === 'guiding' && !this.model.demo;
    html(alert, [a.key, a.pressing, a.dodge].join(), () => {
      alert.style.setProperty('--hue', k.hue);
      const act = a.dodge || a.act ? `<span class="act">${a.dodge ? 'Éviter' : a.act}</span>` : '';
      // Une proposition : deux réponses, et le temps qu'il reste pour la prendre.
      return `<span class="badge">${icon(k.icon, '3.9rem', 2.3)}</span><span><b class="title"></b><span class="detail cut"></span></span>${a.no ? `<span class="acts">${act}<button class="no" data-do="decline" aria-label="Non merci">${icon('x', '2.6rem', 2.8)}</button></span><i class="left" style="animation-duration:${a.seconds}s"></i>` : act}`;
    });
    alert.classList.toggle('offer', !!a.no);
    alert.classList.toggle('pressing', a.pressing);
    text(alert.querySelector('.title'), a.distance ? (a.distance === 'Maintenant' ? a.title : `${a.title} à ${a.distance}`) : a.title);
    text(alert.querySelector('.detail'), a.detail);
    show(alert.querySelector('.detail'), !!a.detail);
  }

  #turncard() {
    const { card } = this.$, { nav, gps } = this.model;
    present(card, nav.active, LEFT);
    if (!nav.active) return;
    const close = `<button class="close" data-do="stop" aria-label="Fermer" style="align-self:center">${icon('x', '2.4rem', 2.8)}</button>`;
    // Hors de la route et pas encore de nouvel itinéraire : l'ancienne consigne serait fausse.
    if (nav.phase === 'guiding' && nav.astray) {
      const cut = nav.astray === 'network';
      card.classList.remove('now');
      html(card, 'astray' + cut, () => `<div class="mark">${icon(cut ? 'wifi-off' : 'loader-circle', '5.6rem', 2.2).replace('class="', cut ? 'class="' : 'class="spin ')}</div><div class="words"><b class="far say wide">Hors trajet</b><p class="road">${cut ? 'Pas de réseau : rejoins le tracé bleu' : 'Nouveau calcul en cours…'}</p></div>`);
      return;
    }
    if (nav.phase === 'guiding' && nav.progress) {
      const { step, next, distance } = nav.progress;
      html(card, 'guide', () => '<div class="mark"></div><div class="words"><b class="far wide"></b><p class="road"><span></span><b></b></p></div><div class="then" hidden><span>puis</span><div></div></div><div class="lanes"><div></div></div>');
      const [mark, words, then, lanes] = card.children, [far, road] = words.children, id = (s) => s && [s.kind, s.exit, s.turn, s.at].join(), sign = signs(step), value = written(distance);
      once(mark, 'step', id(step), () => {
        const first = !mark.firstChild;
        mark.innerHTML = turnIcon(step, '8.8rem');
        if (first || !this.awake) return;
        arrive(mark, { x: 40, s: 0.8 }, { time: 0.5, bounce: 0.2, fade: 0.5 });
        arrive(road, { x: 26 }, { time: 0.5, bounce: 0.08, delay: 50, fade: 0.6 });
      });
      html(far, value, () => split(value));
      far.classList.toggle('say', distance < 20);
      show(road.children[0], !!sign.lead);
      text(road.children[0], sign.lead ?? '');
      text(road.children[1], sign.name);
      card.classList.toggle('now', step.kind !== 'arrive' && distance < Math.max(45, (gps.kmh / 3.6) * 4));
      show(then, !!next);
      if (next) html(then.children[1], id(next), () => turnIcon(next, '4.2rem'));
      // Les voies arrivent assez tôt pour se placer, d'autant plus tôt qu'on roule vite.
      const near = !!step.lanes && distance < Math.max(420, (gps.kmh / 3.6) * 45);
      if (near) html(lanes.firstElementChild, id(step), () => step.lanes.map((l) => `<i class="${l.on ? 'on' : ''}">${laneIcon(l)}</i>`).join(''));
      lanes.classList.toggle('open', near);
      return;
    }
    card.classList.remove('now');
    const { recap, after } = this.model, name = this.model.nameOf(nav.destination);
    const view = {
      waiting: () => `<div class="mark">${icon('loader-circle', '6rem', 2.2).replace('class="', 'class="spin ')}</div><div class="words"><b class="far say wide">Position…</b><p class="road"></p></div>${close}`,
      computing: () => `<div class="mark">${icon('loader-circle', '6rem', 2.2).replace('class="', 'class="spin ')}</div><div class="words"><b class="far say wide">Calcul…</b><p class="road"></p></div>${close}`,
      arrived: () => `<div class="mark good">${turnIcon({ kind: 'arrive' }, '7rem')}</div><div class="words"><b class="far say wide">Arrivé</b><p class="road"></p></div>${close}${recap ? `<div class="recap ${recap.euros ? 'four' : ''}">${[
        [split(written(recap.meters)), 'parcourus'], [split(duration(recap.seconds)), 'de route'], [`${recap.average}<small>km/h</small>`, 'de moyenne'], ...(recap.euros ? [[split(money(recap.euros)), this.model.garage.electric ? 'de recharge' : 'de carburant']] : []),
      ].map(([value, label]) => `<div><b class="wide">${value}</b><span>${label}</span></div>`).join('')}</div>` : ''}${after ? `<button class="main-button go-blue onward" data-do="onward">${icon('navigation', '2.4rem', 2.4)}<span class="cut">${nav.destination?.refill ? (this.model.garage.electric ? 'Rechargé, vers ' : 'Plein fait, vers ') : 'Reprendre vers '}${safe(this.model.nameOf(after))}</span></button>` : ''}`,
      failed: () => `<div class="mark ${nav.offline ? '' : 'bad'}">${icon(nav.offline ? 'wifi-off' : 'triangle-alert', nav.offline ? '5.6rem' : '6rem', 2.1)}</div><div class="words"><p class="road" style="margin:0;-webkit-line-clamp:4;font-size:1.9rem"></p></div>`
        + `<div style="display:grid;gap:.8rem"><button class="close" data-do="retry" aria-label="Réessayer">${icon('refresh-cw', '2.3rem', 2.6)}</button>${close}</div>`,
    }[nav.phase];
    if (!view) return;
    html(card, nav.phase + name + nav.error + nav.offline + !!recap + !!after, view);
    text(card.querySelector('.road'), nav.phase === 'failed' ? nav.error : name);
  }

  #dest() {
    const { dest } = this.$, before = dest.firstElementChild;
    this.#trip();
    // Autre contenu dans le même bloc : il se pose, au lieu de remplacer l'ancien d'un coup.
    if (before && this.awake && dest.firstElementChild !== before) [...dest.children].forEach((c, i) => arrive(c, { y: 22 }, { time: 0.45, bounce: 0.08, delay: i * 40, fade: 0.5 }));
  }

  #trip() {
    const { dest } = this.$, { model } = this, { nav, places, eta, fuel } = model, stop = `<button class="stop" data-do="stop" aria-label="Arrêter le trajet">${icon('x', '2.5rem', 2.8)}</button>`;
    if (nav.phase === 'guiding' && nav.progress) {
      const p = nav.progress, { seconds, delay } = model.arrival;
      html(dest, 'guide', () => `<div class="trip" data-do="overview" role="button" aria-label="Voir tout le trajet"><div><b class="wide"></b><div class="left"><b></b><span></span><span class="cost1"></span></div></div>${stop}<div class="way"></div></div>`);
      text(dest.querySelector('.wide'), clock(model.time + seconds * 1000));
      const left = dest.querySelector('.left');
      text(left.children[0], duration(seconds));
      left.children[0].className = delay >= 480 ? 'jam' : delay >= 120 ? 'slow' : '';
      text(left.children[1], written(p.remaining));
      // Ce qu'il reste à payer jusqu'à l'arrivée, à peu près.
      const cost = model.demo ? null : model.fare({ meters: p.remaining, seconds: p.seconds });
      show(left.children[2], !!cost);
      if (cost) text(left.children[2], '≈ ' + money(cost.euros));
      this.#way(dest.querySelector('.way'), p);
      return;
    }
    if (model.wazeTrip && !nav.active) {
      html(dest, 'waze', () => `<div class="trip"><button data-do="waze"><b class="wide cut" style="font-size:2.8rem"></b><span class="left">Guidage dans Waze</span></button>${stop}<button class="go" data-do="waze" style="grid-column:1/-1;height:5.4rem;justify-content:center">Revenir à Waze</button></div>`);
      text(dest.querySelector('b'), model.wazeTrip.name);
      return;
    }
    // Maison, Travail, tes autres adresses, puis l'essence : la rangée défile du doigt.
    const mine = [...Object.entries(SLOTS).map(([id, s]) => places.find(id) ?? { id, label: s.title, none: true }), ...places.saved.slice(0, 8)];
    html(dest, 'full' + mine.map((p) => p.id + p.label).join('|'), () => `<button class="go" data-do="search">${icon('search', '2.8rem', 2.6)}Où va-t-on ?</button><div class="quick">`
      + mine.map((p) => `<button data-do="place" data-id="${p.id}"><b class="cut">${safe(p.label)}</b><span></span></button>`).join('')
      + '<button data-do="fuel"><b>Énergie</b><span></span></button></div>');
    const labels = dest.querySelectorAll('.quick span');
    mine.forEach((p, i) => text(labels[i], p.none ? 'Ajouter' : eta.times[p.id] ? duration(eta.times[p.id]) : 'Y aller'));
    const pump = model.garage.electric ? choose(model.charge.stations, model.settings)[0] : fuel.cheapest;
    text(labels[mine.length], pump ? (model.garage.electric ? money(pump.price) : price(pump.price)) : 'Prix');
  }

  /** Le trajet en une ligne : la voiture avance, les perturbations sont à leur place, en rouge ou en orange. */
  #way(way, p) {
    const total = p.along + p.remaining, at = (v) => clamp((v / Math.max(1, total)) * 100, 0, 100);
    const marks = this.model.hazards.filter((h) => h.end > p.along);
    html(way, marks.map((h) => [h.id, h.start | 0]).join() + total.toFixed(0), () => marks.map((h) => `<i style="left:${at(h.start).toFixed(2)}%;width:${(at(h.end) - at(h.start)).toFixed(2)}%;background:${lineColor(h)}"></i>`).join('') + '<i class="done"></i><i class="car"></i>');
    const f = at(p.along);
    way.children[marks.length].style.width = f + '%';
    way.lastElementChild.style.left = clamp(f, 2.5, 97.5) + '%';
  }

  #tunes() {
    const { tunes } = this.$, { spotify } = this.model;
    if (this.narrow) return;
    if (spotify.link !== 'connected') {
      html(tunes, 'link', () => `<button class="link" data-do="music"><span>${icon('music', '3.2rem', 2.6)}</span>Relier Spotify</button>`);
      return;
    }
    const t = spotify.track;
    html(tunes, 'full', () => `<div class="aura"></div><div class="player"><button data-do="music" aria-label="Ouvrir la musique et les paroles"><div class="art"></div></button><div class="info">`
      + '<button data-do="music"><div class="title cut"></div><div class="artist cut"></div></button><div class="bar"><i></i></div>'
      + `<div class="transport"><button data-do="previous" aria-label="Titre précédent">${icon('previous', '2.7rem')}</button><button class="main" data-do="play" aria-label="Lecture"></button><button data-do="next" aria-label="Titre suivant">${icon('next', '2.7rem')}</button></div></div></div>`);
    tunes.classList.toggle('playing', spotify.playing);
    roll(tunes.querySelector('.title'), t?.title ?? 'Rien en lecture', true);
    this.song();
    once(tunes, 'song', t?.uri ?? '', () => {
      if (this.awake) ['.title', '.artist'].forEach((s, i) => arrive(tunes.querySelector(s), { x: 30 }, { time: 0.5, bounce: 0.06, delay: i * 45, fade: 0.6 }));
    });
    html(tunes.querySelector('.main'), String(spotify.playing), () => icon(spotify.playing ? 'pause' : 'play', '2.6rem'));
    const art = tunes.querySelector('.art');
    html(art, t?.art ?? 'none', () => artwork(t?.art, '4.4rem'));
  }

  /** Avancement du titre et parole du moment, rafraîchis plus souvent que le reste. */
  song() {
    const { spotify } = this.model, box = this.$.tunes.querySelector('.player');
    if (box) {
      const t = spotify.track, line = this.panel.sung(), away = spotify.elsewhere ? `Joue sur ${spotify.device.name}` : '';
      box.querySelector('.bar i').style.transform = `scaleX(${t?.duration ? spotify.position() / t.duration : 0})`;
      const a = box.querySelector('.artist');
      roll(a, away || line || (t?.artist ?? 'Touche pour choisir'), !line);
      a.classList.toggle('sung', !!line);
      a.classList.toggle('away1', !!away);
    }
    this.panel.song();
    this.cruise.song(this.panel.sung());
  }

  #help() {
    const { help } = this.$, { access } = this.model.gps, bad = access === 'denied' || access === 'coarse';
    show(help, bad && !this.model.demo);
    if (!bad) return;
    html(help, access, () => icon('map-pin-off', '3.6rem') + (access === 'coarse'
      ? '<div><b>Position trop approximative</b>Réglages de l’iPad › Confidentialité et sécurité › Service de localisation › Sites web Safari : active « Position exacte ».</div>'
      : '<div><b>Position refusée</b>Ferme Opel Dash (balaye-la vers le haut), rouvre-la et touche « Autoriser ». Rien ne s’affiche ? Réglages › Confidentialité et sécurité › Service de localisation › Sites web Safari.</div>'));
  }
}

export { el };
