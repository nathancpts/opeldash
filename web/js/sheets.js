// Feuilles par-dessus la carte : destination, essence, réglages.
import { KINDS, detailOf, titleOf } from './alerts.js';
import { clock, decimal, duration, link, written } from './base.js';
import { SPANS } from './car3d.js';
import { CARDS } from './cards.js';
import { GAUGES, drawGauge, rgba } from './draw.js';
import { distance } from './geo.js';
import { icon, turnIcon } from './icons.js';
import { CLEAR, quiet } from './keyboard.js';
import { ROUTE_TONES } from './map-style.js';
import { MAX_WIDGETS } from './model.js';
import { safe } from './music.js';
import { DEMO_KEY, FREE, googlePage } from './details.js';
import { FORMATS, asPlace, energySheet, garageSheet, pins, stopLine } from './energy-view.js';
import { MODELS, findCars, isCity, money } from './garage.js';
import { MARKS, SLOTS, markFor, searchPlaces, wazeWeb } from './places.js';
import { signs, travelTime } from './route.js';
import { FUELS } from './services.js';
import { BODIES, PAINTS } from './vehicle.js';
import { arrive, fromSpot, lastTouched, leave } from './spring.js';
import { REASONS } from './player.js';
import { packUp, takeBack } from './transfer.js';
import { VERSION } from './version.js';
import { dayKey } from './voyage.js';
import { voyageActs, voyageForm, voyageResult, whenText } from './voyage-view.js';
import { VOICES } from './voice.js';

/** Numéros de rubriques et boutons ronds au bout d'une ligne. */
const small = (attrs, name, label) => `<button class="edit" ${attrs} aria-label="${label}">${icon(name, '2.3rem', 2.2)}</button>`;

const line = ({ dot, color, title, detail = '', far = '', edit = '', attrs = '' }) => `<div class="line" role="button" ${attrs}>
  <span class="dot ${color}">${icon(dot, '2.6rem', 2.3)}</span><div class="txt"><b class="cut">${safe(title)}</b>${detail ? `<span class="cut">${safe(detail)}</span>` : ''}</div>
  ${far ? `<span class="far">${far}</span>` : ''}${edit}</div>`;

const away = (meters) => (meters < 20 ? 'ici' : written(meters));
const row = (dot, title, detail, edit = '') => `<div class="line">${dot}<div class="txt"><b class="cut">${safe(title)}</b>${detail ? `<span class="cut">${safe(detail)}</span>` : ''}</div><span class="far" data-live></span>${edit}</div>`;

export class Sheets {
  #name = null;
  #arg = null;
  #held = false;
  #late = false;
  /** Vrai quand on cherche un arrêt en route, et non une nouvelle destination. */
  #stop = false;
  #search = { text: '', results: [], state: 'idle', turn: 0, timer: 0 };

  constructor(root, model, updates) {
    this.root = root;
    this.model = model;
    this.updates = updates;
    model.on('sheet', (n, arg = null) => this.open(n, arg)).on('ask', (slot) => this.open('address', { id: slot })).on('place', (p) => this.open('place', p)).on('editPlace', (id) => {
      const p = model.places.find(id);
      if (p) this.open('keep', { id, place: p, label: p.label, mark: p.mark, chosen: true }); else this.open('address', { id });
    }).on('close', () => this.close());
    model.on('noWaze', (place) => this.open('noWaze', place)).on('light', () => this.#fill());
    // Ce qui change tout seul attend que le doigt soit levé : un bouton ne disparaît jamais sous lui.
    const renew = (...names) => () => {
      if (!names.includes(this.#name)) return;
      if (this.#held) this.#late = true; else this.#fill();
    };
    root.addEventListener('pointerdown', () => { this.#held = true; }, { passive: true });
    for (const n of ['pointerup', 'pointercancel']) {
      addEventListener(n, () => this.#held && setTimeout(() => {
        this.#held = false;
        if (this.#late) this.#fill();
        this.#late = false;
      }, 80), { passive: true });
    }
    model.fuel.on('change', renew('fuel'));
    model.charge.on('change', renew('fuel'));
    model.garage.on('change', renew('fuel', 'garage'));
    model.voyage.on('change', () => this.#name === 'voyage' && this.#outcome());
    model.places.on('change', renew('destination', 'settings'));
    model.settings.on('change', () => this.#name && this.#fill());
    model.on('hazards', renew('hazards'));
    // Recherche restée sans réponse : elle repart toute seule quand le réseau revient.
    link.on('change', (up) => {
      const field = up && this.#search?.state === 'failed' && this.root.querySelector('.field input[type=search]');
      if (field) field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    model.nav.on('progress', renew('stages', 'hazards')).on('change', () => this.#name === 'stages' && model.nav.phase !== 'guiding' && this.close());
    model.on('traffic', renew('settings'));
    model.spotify.on('link', renew('settings'));
    updates.on('change', renew('settings'));
    root.addEventListener('click', (e) => this.#click(e));
    root.addEventListener('input', (e) => this.#input(e));
    root.addEventListener('change', (e) => {
      if (e.target.name === 'driver') model.settings.driver = e.target.value.trim();
      const { range } = e.target.dataset, v = +e.target.value;
      if (range === 'level') model.fill(v / 100);
      else if (range === 'time') model.voyage.set({ time: v });
      else if (range === 'charge') model.voyage.set({ level: v / 100 });
      else if (range) model.settings[range] = v;
      if (range === 'charge') this.#fill();
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.target.blur();
      if (e.target.name === 'model') return;
      if (e.target.name === 'label') this.#keep();
      else if (e.target.type === 'search') {
        const mine = this.model.places.match(this.#search.text)[0];
        if (mine && (this.#name === 'destination' || this.#arg?.pick)) this.#leaveFor(mine);
        else if (this.#search.results[0]) this.#choose(this.#search.results[0]);
      }
    });
  }

  get opened() { return this.#name; }

  /** `back` : revient à la recherche telle qu'elle était. */
  open(name, arg = null, { back = false } = {}) {
    const again = !!this.#name, from = this.#name;
    this.#name = name;
    this.#arg = arg;
    if (name === 'destination' && !back) this.#stop = !!arg?.stop; else if (!again) this.#stop = false;
    this.#help = this.#packed = false;
    document.body.classList.add('sheeted');
    this.model.touch();
    const title = {
      destination: this.#stop ? 'Ajouter un arrêt' : 'Où va-t-on ?', address: arg?.pick ? { from: 'D’où pars-tu ?', to: 'Où vas-tu ?' }[arg.pick] ?? 'Quelle étape ?' : arg?.id in SLOTS ? `Adresse : ${SLOTS[arg.id].title}` : arg?.id ? 'Changer l’adresse' : 'Ajouter une adresse',
      keep: arg?.id ? 'Modifier l’adresse' : 'Enregistrer cette adresse', place: arg?.label ?? arg?.name, fuel: 'Énergie', garage: arg?.first ? 'Quelle est ta voiture ?' : 'Ta voiture', settings: 'Réglages',
      noWaze: 'Waze ne s’est pas ouvert', voyage: 'Préparer un voyage', hazards: 'Sur ton trajet', stages: `Vers ${this.model.nameOf(this.model.nav.destination)}`,
    }[name];
    const search = name === 'destination' || name === 'address';
    if (name === 'settings' && arg) this.#room = arg;
    if (name === 'garage') this.#car = { text: '', found: [], state: 'idle', turn: this.#car.turn + 1, timer: 0 };
    if (name === 'fuel') Object.assign(this, { pumped: null, everything: false });
    if (name === 'voyage' && from !== 'address') this.#step = this.#halt = null;
    this.#unmap(name);
    if (search && !back) this.#search = { text: '', results: [], state: 'idle', turn: this.#search.turn + 1, timer: 0 };
    if (name === 'place') this.#look(arg, from);
    const canReturn = (name === 'place' && this.#from) || arg?.pick, field = search ? `<label class="field">${icon('search', '2.8rem', 2.6)}<input type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Chercher un lieu" value="${safe(this.#search.text)}">${CLEAR}</label>`
      : name === 'keep' ? `<label class="field">${icon('tag', '2.6rem', 2.3)}<input type="text" name="label" data-case="words" enterkeyhint="done" maxlength="28" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Son nom : Maman, Salle de sport…" value="${safe(arg.label ?? '')}">${CLEAR}</label>`
      : name === 'garage' ? `<label class="field">${icon('car', '2.8rem', 2.3)}<input type="text" name="model" enterkeyhint="done" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Chercher : Sandero, Corsa, Renault 5…" value="">${CLEAR}</label>` : '';
    this.root.innerHTML = `<div class="scrim" data-close></div><section class="sheet glass ${name}" role="dialog" aria-label="${safe(title)}">
      <header>${canReturn ? `<button class="return" data-return aria-label="Retour">${icon('chevron-left', '3rem', 2.6)}</button>` : ''}<h2>${safe(title)}</h2><button class="close" data-close aria-label="Fermer" style="align-self:center">${icon('x', '2.3rem', 2.9)}</button></header>
      ${field}
      ${(name === 'destination' && !this.#stop) || name === 'fuel' ? '<div class="via"></div>' : ''}${name === 'settings' ? '<div class="halves"><nav class="rooms"></nav><div class="body"></div></div>' : name === 'voyage' ? '<div class="halves"><div class="form"></div><div class="body"></div></div>' : '<div class="body"></div>'}</section>`;
    // D'une feuille à l'autre : le fond reste, seul le contenu glisse.
    if (again) {
      this.root.firstElementChild.style.animation = 'none';
      this.root.lastElementChild.classList.add(back ? 'from-back' : 'from-next');
    } else this.#door = lastTouched();
    // Le clavier s'ouvre dans le même geste que le toucher.
    if (field && !back && name !== 'garage') {
      const input = this.root.querySelector('input');
      quiet(input);
      input.focus({ preventScroll: true });
      input.setSelectionRange?.(input.value.length, input.value.length);
    }
    if (name === 'fuel') this.model.refuel();
    this.#fill();
    if (name === 'voyage' && from !== 'address') this.model.voyage.compute(0);
    if (again) return;
    // La fenêtre sort du bouton touché, puis ses lignes se posent l'une après l'autre.
    const sheet = this.root.lastElementChild;
    arrive(sheet, fromSpot(sheet, this.#door), { time: 0.46, bounce: 0.13, fade: 0.22 });
    [...sheet.querySelectorAll('.rooms button, .via, .line, .set, .hint')].slice(0, 16).forEach((n, i) => arrive(n, { y: 26 }, { time: 0.46, bounce: 0.1, delay: 70 + Math.min(i, 11) * 24, fade: 0.4 }));
  }

  /** Bouton d'où la fenêtre est sortie. */
  #door = null;

  close() {
    if (!this.#name) return;
    this.#name = null;
    this.#unmap();
    document.body.classList.remove('sheeted');
    this.model.touch();
    document.activeElement?.blur?.();
    const old = [...this.root.children], [scrim, sheet] = old;
    for (const n of old) n.classList.add('leaving-sheet');
    scrim.animate({ opacity: [1, 0] }, { duration: 240, fill: 'forwards' });
    leave(sheet, fromSpot(sheet, this.#door?.isConnected ? this.#door : null, 0.3), { ms: 250 });
    setTimeout(() => old.forEach((n) => n.remove()), 260);
  }

  #fill() {
    const body = this.root.querySelector('.body');
    if (!body || !this.#name) return;
    // On ne retire pas le champ que tu es en train de remplir.
    if (this.#name === 'settings' && ['driver', 'tomtom', 'google'].includes(document.activeElement?.name)) return;
    const top = body.scrollTop, secret = 'input[type="password"]', typed = body.querySelector(secret)?.value;
    ({ destination: () => this.#places(body), address: () => this.#places(body), fuel: () => this.#energy(body), garage: () => this.#garage(body), settings: () => this.#settings(body), hazards: () => this.#hazards(body), stages: () => this.#stages(body), voyage: () => this.#voyage(body), noWaze: () => this.#noWaze(body), place: () => this.#place(body), keep: () => this.#naming(body) })[this.#name]();
    body.scrollTop = top;
    const field = body.querySelector(secret);
    if (typed && field) field.value = typed;
    for (const i of body.querySelectorAll('input')) quiet(i);
  }

  // -------------------------------------------------------------- Destination

  #places(body) {
    const { places, here, settings, voyage } = this.model, { text, results, state } = this.#search, going = this.#name === 'destination', pick = this.#arg?.pick;
    const via = this.root.querySelector('.via');
    if (via) {
      via.innerHTML = `<div class="tabs"><button data-set="guidance:opel" class="${settings.guidance === 'opel' ? 'on' : ''}">Guidage Opel Dash</button><button data-set="guidance:waze" class="${settings.guidance === 'waze' ? 'on' : ''}">Guidage Waze</button></div>
        <button class="plan1" data-open="voyage">${icon('luggage', '2.3rem', 2.1)}Préparer un voyage</button>`;
    }
    const mine = (p) => line({
      dot: p.mark, color: MARKS[p.mark]?.color ?? 'c-yellow', title: p.label, detail: [p.label === p.name ? '' : p.name, p.detail].filter(Boolean).join(', '), far: written(distance(here, p)),
      attrs: `data-mine="${p.id}"`, edit: pick ? '' : small(`data-edit="${p.id}"`, 'pencil', 'Modifier'),
    });
    const typedText = text.trim();
    if (typedText) {
      const own = places.match(typedText), long = typedText.length >= 3;
      const found = long ? results.map((r, i) => line({ dot: r.icon ?? 'map-pin', color: 'c-red', title: r.name, detail: r.detail, far: written(distance(here, r)), attrs: `data-result="${i}"`, edit: going ? small(`data-star="${i}"`, 'bookmark-plus', 'Enregistrer') : '' })) : [];
      body.innerHTML = (own.length ? `<h3>Mes adresses</h3><div class="group">${own.map(mine).join('')}</div>` : '')
        + (found.length ? `${own.length ? '<h3>Autres lieux</h3>' : ''}<div class="group">${found.join('')}</div>`
          : own.length && !long ? '' : `<div class="empty">${state === 'busy' ? 'Recherche…' : state === 'failed' ? 'Recherche impossible sans connexion' : long ? 'Aucun résultat' : 'Continue d’écrire…'}</div>`);
      return;
    }
    const add = line({ dot: 'map-pin-plus', color: 'c-grey', title: 'Ajouter une adresse', detail: 'Autant que tu veux, avec le nom de ton choix', attrs: 'data-new' });
    const empty = Object.entries(SLOTS).filter(([k]) => !places[k]).map(([k, v]) => line({ dot: v.icon, color: MARKS[v.icon].color, title: v.title, detail: 'Ajouter l’adresse', attrs: `data-slot="${k}"` })).join('');
    const plan = voyage.planned;
    if (pick && (places.all.length || pick === 'from')) {
      body.innerHTML = `<div class="group">${pick === 'from' ? line({ dot: 'map-pin', color: 'c-blue', title: 'Ma position', detail: 'Là où est la voiture en ce moment', attrs: 'data-here' }) : ''}${places.all.map(mine).join('')}</div>`;
    } else body.innerHTML = '';
    // Voyage déjà préparé : en premier, avec son heure.
    if (going && plan && !this.#stop) body.innerHTML = `<div class="group">${line({ dot: 'luggage', color: 'c-violet', title: `Voyage vers ${this.model.nameOf(plan.to)}`, detail: `${whenText(plan)}, arrivée vers ${clock(plan.end)}`.replace(/^./, (c) => c.toUpperCase()), attrs: 'data-open="voyage"' })}</div>`;
    body.innerHTML += (going ? `<div class="group">${places.all.map(mine).join('')}${empty}${add}${line({ dot: 'fuel', color: 'c-green', title: 'Énergie', detail: this.model.garage.electric ? 'Bornes de recharge et leur prix' : 'Prix des carburants autour de toi', attrs: 'data-open="fuel"' })}</div>` : '')
      + (places.recents.length
        ? `<h3>Récents</h3><div class="group">${places.recents.map((p, i) => line({ dot: 'clock', color: 'c-violet', title: p.name, detail: p.detail, far: written(distance(here, p)), attrs: `data-recent="${i}"`, edit: going ? small(`data-pin="${i}"`, 'bookmark-plus', 'Enregistrer') + small(`data-forget="${i}"`, 'x', 'Retirer') : '' })).join('')}</div>` : '');
  }

  #input(e) {
    const { range } = e.target.dataset;
    if (range) {
      // Sous le doigt, seul le nombre change : la feuille se redessine quand il se lève.
      const { min, max, value } = e.target, read = this.root.querySelector(`[data-read="${range}"]`);
      e.target.style.setProperty('--p', ((value - min) / (max - min)) * 100 + '%');
      if (read) read.textContent = FORMATS[range](+value);
      return;
    }
    if (e.target.name === 'model') {
      this.#seek(e.target.value);
      return;
    }
    if (e.target.name === 'label') {
      this.#arg.label = e.target.value;
      if (!this.#arg.chosen) {
        this.#arg.mark = markFor(e.target.value);
        this.#fill();
      }
      return;
    }
    if (e.target.type !== 'search') return;
    const s = this.#search;
    s.text = e.target.value;
    clearTimeout(s.timer);
    const turn = ++s.turn;
    if (s.text.trim().length < 3) {
      s.results = [];
      s.state = 'idle';
      this.#fill();
      return;
    }
    s.state = 'busy';
    if (!s.results.length) this.#fill();
    s.timer = setTimeout(async () => {
      let found = null;
      try { found = await searchPlaces(s.text, this.model.here); } catch { /* sans réseau */ }
      if (turn !== s.turn || s !== this.#search) return;
      s.results = found ?? [];
      s.state = found ? 'done' : 'failed';
      this.#fill();
    }, 300);
  }

  /** On y va : tout de suite, ou en passant si c'est un arrêt. */
  #leaveFor(place) { if (this.#arg?.pick) this.#picked(place); else if (this.#stop) this.model.stopBy(place); else this.model.go(place); }

  /** Résultat touché : la fiche du lieu, ou l'adresse qu'on était en train de choisir. */
  #choose(p) {
    if (this.#arg?.pick) {
      this.#picked(p);
      return;
    }
    if (this.#name !== 'address') {
      this.open('place', p);
      return;
    }
    const { id = null } = this.#arg ?? {}, { places } = this.model, old = id ? places.find(id) : null;
    if (id && (old || id in SLOTS)) {
      places.keep(p, { id, label: old?.label, mark: old?.mark });
      this.close();
      this.model.say(`${old?.label ?? SLOTS[id].title} : ${p.name}`);
      return;
    }
    this.open('keep', { place: p, label: '', mark: 'star' });
  }

  // -------------------------------------------------------------- Préparer un voyage

  /** Étape dont les heures sont ouvertes. */
  #step = null;
  /** Arrêt dont les autres choix sont dépliés. */
  #halt = null;
  #asked = '';

  #voyage(body) {
    const form = this.root.querySelector('.form'), top = form.scrollTop, days = form.querySelector('.days')?.scrollLeft ?? 0;
    form.innerHTML = voyageForm(this.model, { open: this.#step });
    form.scrollTop = top;
    const week = form.querySelector('.days'), day = week?.querySelector('.on');
    if (week) week.scrollLeft = days;
    if (day && (day.offsetLeft + day.offsetWidth > week.scrollLeft + week.clientWidth || day.offsetLeft < week.scrollLeft)) week.scrollLeft = day.offsetLeft - 60;
    this.#outcome(body);
  }

  /** Le résultat arrive par morceaux : seul le côté droit est redessiné. */
  #outcome(body = this.root.querySelector('.body')) {
    const sheet = body.closest('.sheet'), top = body.scrollTop;
    body.innerHTML = voyageResult(this.model, { halt: this.#halt });
    body.scrollTop = top;
    const acts = voyageActs(this.model);
    if (acts === this.#asked && sheet.querySelector(':scope > .acts')) return;
    this.#asked = acts;
    sheet.querySelector(':scope > .acts')?.remove();
    sheet.insertAdjacentHTML('beforeend', acts);
  }

  /** Lieu choisi pour le voyage : retour à la feuille, qui recalcule. */
  #picked(place) {
    const { pick } = this.#arg, { voyage } = this.model;
    voyage.pick(pick, place);
    this.#step = pick === 'step' ? voyage.ask.steps.length - 1 : /^step\d/.test(pick) ? +pick.slice(4) : null;
    this.open('voyage', null, { back: true });
  }

  #nudge(i, key, by) {
    const { voyage } = this.model, s = voyage.ask.steps[i], wrap = (v) => (v + 1440) % 1440;
    // « Libre » se trouve juste avant 0:00 : un rendez-vous commence à l'heure ronde la plus proche de l'arrivée prévue.
    if (key === 'stay') voyage.changeStep(i, { stay: Math.max(0, Math.min(720, (s.stay ?? 0) + by * ((s.stay ?? 0) >= 120 ? 2 : 1))) });
    else if (s.at === null) {
      const hop = voyage.result?.items.find((x) => x.kind === 'step' && x.index === i), d = new Date(hop?.time ?? Date.now());
      voyage.changeStep(i, { at: by < 0 ? null : wrap(Math.ceil((d.getHours() * 60 + d.getMinutes()) / 30) * 30) });
    } else voyage.changeStep(i, { at: wrap(s.at + by) });
    this.#fill();
  }

  // -------------------------------------------------------------- Nom d'une adresse

  #naming(body) {
    const { place, id, mark = 'star' } = this.#arg;
    body.innerHTML = `<div class="marks">${Object.entries(MARKS).map(([k, m]) => `<button data-mark="${k}" class="dot ${m.color} ${k === mark ? 'on' : ''}" aria-label="${k}">${icon(k, '2.8rem', 2.2)}</button>`).join('')}</div>
      <div class="group">${line({ dot: 'map-pin', color: 'c-red', title: place.name, detail: place.detail, attrs: '', edit: id ? small(`data-move="${id}"`, 'pencil', 'Changer d’adresse') : '' })}</div>
      <div class="acts">${id ? `<button class="main-button danger" data-drop="${id}">Supprimer</button>` : '<button class="main-button" data-close>Annuler</button>'}<button class="main-button ink" data-keep>Enregistrer</button></div>`;
  }

  #keep() {
    const { place, id = null, label, mark } = this.#arg, title = label?.trim();
    this.model.places.keep(place, { id, label: title, mark });
    this.model.say(`${title || place.name} : enregistré`);
    this.open('destination', { stop: this.#stop });
  }

  // -------------------------------------------------------------- Fiche d'un lieu

  /** undefined : recherche en cours ; null : rien de plus à dire. */
  #details = undefined;
  #eta = null;
  #from = null;

  async #look(place, from) {
    if (from === 'destination') this.#from = 'destination'; else if (from !== 'place') this.#from = null;
    this.#details = undefined;
    this.#eta = null;
    const still = () => this.#name === 'place' && this.#arg === place;
    travelTime(this.model.here, place, this.model.avoid, true).then((t) => {
      this.#eta = t;
      if (still()) this.#fill();
    }, () => {});
    const found = await this.model.details.find(place).catch(() => null);
    if (!still()) return;
    this.#details = found;
    this.#fill();
  }

  #place(body) {
    const p = this.#arg, d = this.#details, { places, here, details } = this.model, mine = places.at(p);
    const cost = this.#eta && this.model.fare(this.#eta);
    const today = (new Date().getDay() + 6) % 7, star = (n) => `<span class="stars" style="--full:${(n / 5) * 100}%"></span>`;
    const facts = [d?.rating ? `<b class="note1">${decimal(d.rating, 1)}</b>${star(d.rating)}<span>(${d.votes.toLocaleString('fr-FR')} avis)</span>` : '', d?.type ? `<span>${safe(d.type)}</span>` : '', d?.price ? `<span>${d.price}</span>` : ''].filter(Boolean);
    const tel = d?.phone?.replace(/[^\d+]/g, ''), site = /^https?:/.test(d?.site ?? '') ? d.site : '';
    const photos = (d?.photos ?? []).map((x) => ({ src: x.url ?? details.photo(x), by: x.by }));
    body.innerHTML = `${d === undefined ? '<div class="photos wait"><i></i></div>' : photos.length ? `<div class="photos">${photos.map((x) => `<figure><img src="${safe(x.src)}" alt="" loading="lazy" draggable="false">${x.by ? `<figcaption>${safe(x.by)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
      ${facts.length ? `<div class="facts">${facts.join('<i>·</i>')}</div>` : ''}
      <div class="spot"><span class="cut">${safe([mine && mine.label !== p.name ? p.name : '', d?.address || p.detail].filter(Boolean).join(', '))}</span>${d?.now ? `<b class="${d.now.open ? 'green' : 'red'}">${safe(d.now.text)}</b>` : ''}</div>
      <div class="goes"><button class="main-button go-blue" data-go>${icon(this.#stop ? 'map-pin-plus' : 'navigation', '2.4rem', 2.4)}${this.#stop ? 'Ajouter l’arrêt' : 'Y aller'}<span>${(this.#eta ? [duration(this.#eta.seconds), written(this.#eta.meters), cost && `environ ${money(cost.euros)}`] : [written(distance(here, p))]).filter(Boolean).join(' · ')}</span></button>
        ${this.#stop ? '' : `<button class="big" data-plan aria-label="Préparer ce voyage">${icon('luggage', '2.7rem', 2.1)}</button>`}
        <button class="big" ${mine ? `data-edit="${mine.id}"` : 'data-save'} aria-label="${mine ? 'Modifier' : 'Enregistrer'}">${icon(mine ? 'bookmark' : 'bookmark-plus', '2.7rem', 2.2)}</button>
        ${tel ? `<a class="big" href="tel:${tel}" aria-label="Appeler">${icon('phone', '2.6rem', 2.2)}</a>` : ''}${site ? `<a class="big" href="${safe(site)}" target="_blank" rel="noopener" aria-label="Site web">${icon('globe', '2.6rem', 2.1)}</a>` : ''}</div>
      ${d?.about ? `<p class="about">${safe(d.about)}</p>` : ''}
      ${d?.hours ? `<h3>Horaires</h3><div class="group hours">${[...d.hours.slice(today), ...d.hours.slice(0, today)].map(([day, t], i) => `<div class="${i ? '' : 'on'}"><span>${i ? safe(day) : 'Aujourd’hui'}</span><b>${safe(t)}</b></div>`).join('')}</div>` : ''}
      ${d?.reviews?.length ? `<h3>Avis</h3>${d.reviews.map((r) => `<article class="review"><div><b>${safe(r.by)}</b>${star(r.stars)}<span>${safe(r.when)}</span></div><p>${safe(r.text)}</p></article>`).join('')}` : ''}
      ${d === undefined ? '' : `<a class="main-button more" href="${safe(d?.page || googlePage(p))}" target="_blank" rel="noopener">${icon('external-link', '2.2rem', 2.3)}${d?.from === 'google' ? 'Ouvrir dans Google Maps' : 'Note, photos et avis sur Google'}</a>`}
      ${d?.from === 'google' ? '<p class="foot">Source : Google Maps</p>' : d !== undefined && !details.key ? '<p class="foot">Pour les voir ici directement : Réglages › Adresses › Fiches Google.</p>' : ''}`;
  }

  // -------------------------------------------------------------- Énergie

  /** Station choisie, et bornes trop puissantes montrées ou non. */
  pumped = null;
  everything = false;
  #surveyed = '';

  #energy(body) {
    const { model } = this, view = energySheet(model, { picked: this.pumped, all: this.everything }), list = pins(model, this.everything, this.pumped);
    this.root.querySelector('.via').innerHTML = view.via;
    body.innerHTML = view.body;
    document.body.classList.add('mapped');
    if (!model.garage.electric) model.fuel.named();
    model.emit('pins', list);
    const id = [model.garage.electric, model.settings.fuel, this.everything, list.length > 0].join();
    if (!list.length || id === this.#surveyed) return;
    this.#surveyed = id;
    // La carte recule pour montrer les moins chères et les plus proches, à côté du panneau.
    requestAnimationFrame(() => {
      const sheet = this.root.querySelector('.sheet')?.getBoundingClientRect(), wide = innerWidth > innerHeight;
      if (sheet) model.emit('survey', [model.here, ...list.slice(0, 8)], wide ? { left: sheet.width + 14 } : { bottom: innerHeight - sheet.top });
    });
  }

  /** La feuille « Énergie » se ferme : les prix quittent la carte, qui revient sur la voiture. */
  #unmap(next = null) {
    if (next === 'fuel' || !document.body.classList.contains('mapped')) return;
    document.body.classList.remove('mapped');
    this.#surveyed = '';
    this.model.emit('pins', null);
  }

  /** Prix touché sur la carte : sa ligne s'ouvre dans la liste. */
  pick(id) {
    if (this.#name !== 'fuel') return;
    this.pumped = this.pumped === id ? null : id;
    this.#fill();
    this.root.querySelector('.pump.on')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // -------------------------------------------------------------- Ta voiture

  #car = { text: '', found: [], state: 'idle', turn: 0, timer: 0 };

  #garage(body) {
    body.innerHTML = garageSheet(this.model, this.#car);
    // « C'est bon » reste toujours sous la main, même quand la liste défile.
    const sheet = body.parentElement, acts = body.querySelector('.acts');
    sheet.querySelector(':scope > .acts')?.remove();
    if (acts) sheet.append(acts);
  }

  /** Cherche un modèle : les électriques tout de suite, les autres dans les mesures officielles. */
  #seek(text) {
    const c = this.#car, turn = ++c.turn;
    c.text = text;
    c.state = 'busy';
    clearTimeout(c.timer);
    if (text.trim().length < 2) Object.assign(c, { found: [], state: 'idle' });
    else {
      c.timer = setTimeout(async () => {
        const found = await findCars(text).catch(() => []);
        if (turn !== c.turn) return;
        Object.assign(c, { found, state: 'done' });
        if (this.#name === 'garage') this.#fill();
      }, 350);
    }
    this.#fill();
  }

  /** Modèle choisi : la recherche s'efface et ses chiffres apparaissent. */
  #parked() {
    Object.assign(this.#car, { text: '', found: [], state: 'idle' });
    const field = this.root.querySelector('input[name="model"]');
    field.value = '';
    field.blur();
    // La voiture dessinée sur la carte prend le bon gabarit. Il se change dans Réglages › Carte.
    this.model.settings.body = isCity(this.model.settings.carName) ? 'city' : 'compact';
    this.#fill();
    this.root.querySelector('.body').scrollTop = 0;
  }

  // -------------------------------------------------------------- Waze absent

  #noWaze(body) {
    const p = this.#arg;
    body.innerHTML = `<div style="display:grid;gap:1.4rem;padding:.4rem .8rem"><p style="color:var(--soft);font-size:1.9rem;line-height:1.45">Vers ${safe(p.name)}. Si Waze est bien installé sur l’iPad, passe par son lien. Sinon, Opel Dash peut te guider lui-même.</p>
      <a class="main-button ink" href="${wazeWeb(p, this.model.settings.avoidTolls)}" target="_blank" rel="noopener" data-close>Ouvrir par le lien Waze</a>
      <button class="main-button go-blue" data-guide>Me guider dans Opel Dash</button></div>`;
  }

  // -------------------------------------------------------------- Alertes du trajet

  #hazards(body) {
    const { ahead } = this.model.alerts;
    this.#list(body, ahead.map((h) => h.id).join(), () => (ahead.length ? `<div class="group">${ahead.map((h) => this.#hazard(h)).join('')}</div>` : '<div class="empty">Rien à signaler sur ton trajet</div>'), ahead.map((h) => away(h.distance)));
  }

  #hazard(h) { return row(`<span class="dot" style="background:${KINDS[h.kind].hue}">${icon(KINDS[h.kind].icon, '2.7rem', 2.3)}</span>`, titleOf(h), detailOf(h)); }

  // -------------------------------------------------------------- Étapes du trajet

  /** Ce qu'il reste à faire, dans l'ordre : chaque manœuvre et chaque perturbation, avec sa distance depuis la voiture. */
  #stages(body) {
    const { nav, alerts, arrival, time, after, later, garage, advice, tail } = this.model, p = nav.progress, name = this.model.nameOf(nav.destination), next = after ? [after, ...later] : [];
    if (!p) return;
    const cost = this.model.fare({ meters: p.remaining, seconds: p.seconds, paying: nav.route.paying * (p.remaining / nav.route.line.length) });
    const list = [...nav.route.steps.slice(p.index).filter((s) => !s.leaving).map((step) => ({ at: step.at, step })), ...alerts.ahead.map((h) => ({ at: Math.max(p.along, h.start), h }))].sort((a, b) => a.at - b.at);
    const facts = [clock(time + arrival.seconds * 1000), 'arrivée', duration(arrival.seconds), arrival.delay >= 60 ? `dont ${duration(arrival.delay)} de bouchons` : 'de route', written(p.remaining), nav.route.tolls ? 'avec péage' : 'à faire', ...(cost ? [money(cost.euros), nav.route.paying > 5000 ? `sans le péage, ${money(cost.tolls)}` : garage.electric ? 'de recharge' : 'de carburant'] : [])];
    // Où faire le plein ou recharger : proposé en premier, tant que rien n'est ajouté.
    const spots = (advice?.list ?? []).filter((s) => s.along > p.along), fuel = garage.electric ? 'Où recharger' : 'Où faire le plein';
    const advised = !advice ? '' : advice.state === 'busy' ? `<h3>${fuel}</h3><div class="group"><div class="empty">Recherche des meilleurs endroits sur ta route…</div></div>`
      : spots.length ? `<h3>${fuel}, avec ce qu’il te reste</h3><div class="group">${spots.map((s) => stopLine(s, garage.electric, '<span data-live></span>', `data-add="${safe(s.id)}"`, small(`data-add="${safe(s.id)}"`, 'plus', 'Ajouter cet arrêt'))).join('')}</div>`
        : `<h3>${fuel}</h3><div class="group"><div class="empty">Rien trouvé sur ta route pour l’instant. Le bouton Énergie montre ce qu’il y a autour de toi.</div></div>`;
    this.#list(body, list.map(({ at, h }) => h?.id ?? at | 0).join() + !!cost + advice?.state + spots.map((s) => s.id + s.brand) + next.length, () => `<div class="recap ${cost ? 'four' : ''}">${facts.filter((_, i) => i % 2 === 0).map(() => '<div><b class="wide" data-live></b><span data-live></span></div>').join('')}</div>
      <div class="acts three"><button class="main-button danger" data-halt>Arrêter</button><button class="main-button" data-stop>${icon('map-pin-plus', '2.3rem', 2.3)}Ajouter un arrêt</button><button class="main-button" data-whole>${icon('route', '2.3rem', 2.3)}Tout voir</button></div>
      ${advised}${advised ? '<h3>Étapes</h3>' : ''}<div class="group">${list.map(({ step, h }) => {
        if (h) return this.#hazard(h);
        if (step.kind === 'arrive') return row(`<span class="dot c-green">${turnIcon(step, '2.8rem')}</span>`, name, nav.destination.label ? nav.destination.name : nav.destination.detail, after ? small('data-skip', 'x', 'Passer cet arrêt') : '');
        const s = signs(step);
        return row(`<span class="dot c-blue">${turnIcon(step, '3.6rem')}</span>`, s.name || s.lead, s.name === step.text ? '' : step.text);
      }).join('')}${next.map((n) => row(`<span class="dot c-violet">${icon(n.refill ? (garage.electric ? 'zap' : 'fuel') : 'flag', '2.6rem', 2.3)}</span>`, `Ensuite : ${this.model.nameOf(n)}`, n.detail ?? '')).join('')}</div>`, [...facts, ...spots.map((s) => written(s.along - p.along)), ...list.map(({ at }) => away(at - p.along)), ...next.map((_, i) => (tail[i] === undefined ? '' : `vers ${clock(time + (arrival.seconds + tail[i]) * 1000)}`))]);
  }

  /** Liste qui vit : redessinée seulement si ses lignes changent. Sinon, seuls ses chiffres bougent, sans gêner le doigt. */
  #list(body, id, make, live) {
    if (body.dataset.id !== id || !body.firstChild) {
      body.dataset.id = id;
      body.innerHTML = make();
    }
    body.querySelectorAll('[data-live]').forEach((n, i) => { if (n.textContent !== live[i]) n.textContent = live[i]; });
  }

  // -------------------------------------------------------------- Réglages

  #help = false;
  #packed = false;
  #room = 'drive';

  #settings(body) {
    const { settings: s } = this.model, room = ROOMS[this.#room];
    const nav = this.root.querySelector('.rooms');
    nav.innerHTML = Object.entries(ROOMS).map(([k, r]) => `<button data-room="${k}" class="${k === this.#room ? 'on' : ''}"><span class="dot ${r.color}">${icon(r.icon, '2.4rem', 2.3)}</span>${r.title}</button>`).join('');
    // Petits éléments communs à toutes les rubriques.
    const dot = (name, color) => `<span class="dot ${color}">${icon(name, '2.3rem', 2.3)}</span>`;
    const ui = {
      row: (name, color, title, detail, right) => `<div class="set">${dot(name, color)}<span>${title}${detail ? `<small>${detail}</small>` : ''}</span>${right}</div>`,
      tall: (name, color, title, detail, below) => `<div class="set tall"><div>${dot(name, color)}<span style="flex:1">${title}${detail ? `<small style="display:block;font-size:1.55rem;font-weight:500;color:var(--soft)">${detail}</small>` : ''}</span></div>${below}</div>`,
      pick: (key, all) => `<div class="tabs ${all.length > 3 ? 'many' : ''}">${all.map(([v, t]) => `<button data-set="${key}:${v}" class="${s[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div>`,
      chips: (key, all) => `<div class="chips">${all.map(([v, t]) => `<button data-set="${key}:${v}" class="${s[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div>`,
      toggle: (key) => `<button class="switch ${s[key] ? 'on' : ''}" role="switch" aria-checked="${s[key]}" data-toggle="${key}"></button>`,
      go: (attrs, name, color, title, value) => `<button class="set" ${attrs}>${dot(name, color)}<span>${title}</span><span class="value cut">${safe(value)}</span>${icon('chevron-right', '2.3rem')}</button>`,
      dot,
    };
    body.innerHTML = room.view(ui, this.model, this);
    const { night } = this.model;
    for (const c of body.querySelectorAll('[data-gauge]')) drawGauge(c, null, { speed: 74, limit: 90, style: c.dataset.gauge, night, scale: 1 });
  }

  get help() { return this.#help; }
  /** Vrai une fois les réglages copiés : la suite des gestes s'affiche. */
  get packed() { return this.#packed; }

  /** Réglages › Alertes : la clé est essayée pour de vrai avant d'être gardée. */
  async #connect(button) {
    const field = this.root.querySelector('input[type="password"]'), google = field.name === 'google', { model } = this;
    if (!field.value.trim()) {
      model.say('Colle d’abord ta clé');
      return;
    }
    button.disabled = true;
    button.textContent = 'Vérification…';
    const r = google ? await model.details.connect(field.value) : await model.traffic.connect(field.value, model.here), who = google ? 'Google' : 'TomTom';
    field.blur();
    model.say({ ok: google ? 'Fiches Google activées' : 'Info trafic activée', refused: `${who} refuse cette clé. ${google ? 'Vérifie que « Places API (New) » est activée.' : 'Recopie-la en entier.'}`, offline: `Pas de réponse de ${who}. Vérifie la connexion.` }[r]);
    if (this.#name !== 'settings') return;
    if (r === 'ok') this.#fill();
    else {
      button.disabled = false;
      button.textContent = 'Activer';
    }
  }

  #click(e) {
    const { model } = this, { settings } = model, hit = (n) => e.target.closest(`[data-${n}]`);
    let b;
    // Les boutons posés sur une ligne passent avant la ligne elle-même.
    if (hit('close')) this.close();
    else if (hit('halt')) {
      this.close();
      model.stopGuidance();
    } else if ((b = hit('add'))) {
      const s = model.advice?.list.find((x) => x.id === b.dataset.add);
      if (s) model.addStop(s);
    } else if (hit('skip')) {
      this.close();
      model.onward(true);
    } else if (hit('stop')) this.open('destination', { stop: true });
    else if (hit('whole')) {
      this.close();
      model.emit('overview');
    }
    else if (hit('return')) {
      if (this.#arg?.pick) this.open('voyage', null, { back: true }); else this.open('destination', null, { back: true });
    } else if ((b = hit('drop-step'))) {
      this.#step = null;
      model.voyage.dropStep(+b.dataset.dropStep);
      this.#fill();
    } else if ((b = hit('nudge'))) {
      const [i, key, by] = b.dataset.nudge.split(':');
      this.#nudge(+i, key, +by);
    } else if ((b = hit('prefer'))) {
      const [key, id] = b.dataset.prefer.split(/\|(.*)/s);
      this.#halt = null;
      model.voyage.prefer(key, id);
    } else if ((b = hit('halt-at'))) {
      this.#halt = this.#halt === b.dataset.haltAt ? null : b.dataset.haltAt;
      this.#outcome();
    } else if ((b = hit('ask'))) this.open('address', { pick: b.dataset.ask });
    else if ((b = hit('step'))) {
      this.#step = this.#step === +b.dataset.step ? null : +b.dataset.step;
      this.#fill();
    } else if (hit('here')) this.#picked(null);
    else if ((b = hit('when'))) {
      const v = model.voyage, now = new Date();
      // Premier passage à « Partir à » : la prochaine heure ronde, aujourd'hui.
      v.set({ when: b.dataset.when, ...(v.ask.when === 'now' && b.dataset.when !== 'now' ? { time: Math.min(1425, (now.getHours() + (b.dataset.when === 'leave' ? 1 : 3)) * 60) } : {}) });
      this.#fill();
    } else if ((b = hit('day'))) {
      model.voyage.set({ day: b.dataset.day });
      this.#fill();
    } else if ((b = hit('hour'))) {
      const d = new Date(+b.dataset.hour);
      model.voyage.set({ when: 'leave', day: dayKey(+b.dataset.hour), time: d.getHours() * 60 + d.getMinutes() });
      this.#fill();
    } else if (hit('again')) model.voyage.compute(0);
    else if (hit('wipe')) {
      this.#step = null;
      model.voyage.clear();
      this.#fill();
    } else if (hit('depart')) model.depart();
    else if (hit('plan')) {
      model.voyage.set({ to: { name: this.#arg.name, detail: this.#arg.detail ?? '', lat: this.#arg.lat, lon: this.#arg.lon, ...(this.#arg.label ? { label: this.#arg.label } : {}) } });
      this.open('voyage');
    }
    else if (hit('new')) this.open('address', { id: null });
    else if ((b = hit('star'))) this.open('keep', { place: this.#search.results[b.dataset.star], label: this.#search.results[b.dataset.star].name.slice(0, 28), mark: markFor(this.#search.results[b.dataset.star].name) });
    else if ((b = hit('pin'))) this.open('keep', { place: model.places.recents[b.dataset.pin], label: '', mark: 'star' });
    else if (hit('save')) this.open('keep', { place: this.#arg, label: (this.#arg.osm ? this.#arg.name : '').slice(0, 28), mark: markFor(this.#arg.name) });
    else if ((b = hit('move'))) this.open('address', { id: b.dataset.move });
    else if ((b = hit('drop'))) {
      const gone = model.places.find(b.dataset.drop);
      model.places.drop(b.dataset.drop);
      model.say(`${gone?.label ?? 'Adresse'} : supprimée`);
      this.open('destination', { stop: this.#stop });
    } else if (hit('keep')) this.#keep();
    else if ((b = hit('mark'))) {
      this.#arg.mark = b.dataset.mark;
      this.#arg.chosen = true;
      this.#fill();
    } else if (hit('go')) {
      this.#leaveFor(this.#arg);
    }
    else if ((b = hit('room'))) {
      this.#room = b.dataset.room;
      this.#help = this.#packed = false;
      this.#fill();
      this.root.querySelector('.body').scrollTop = 0;
    } else if ((b = hit('connect'))) this.#connect(b);
    else if (hit('paste')) {
      const f = this.root.querySelector('input[type="password"]');
      navigator.clipboard?.readText?.().then((t) => { f.value = t.trim(); }, () => model.say('Colle avec un appui long dans la case'));
    } else if ((b = hit('sample'))) {
      b.classList.add('busy');
      model.sample().then((ok) => {
        b.classList.remove('busy');
        if (!ok) model.say('La voix se télécharge encore, réessaie dans un instant');
      });
    } else if (hit('unplug')) model.traffic.forget();
    else if (hit('ungoogle')) {
      model.details.forget();
      this.#fill();
    }
    else if ((b = hit('widget'))) {
      const name = b.dataset.widget, list = settings.widgets.includes(name) ? settings.widgets.filter((n) => n !== name) : [...settings.widgets, name];
      if (list.length > MAX_WIDGETS) model.say(`${MAX_WIDGETS} widgets au plus : enlève-en un d’abord`);
      else settings.widgets = list;
    }
    else if ((b = hit('edit'))) {
      const p = model.places.find(b.dataset.edit);
      if (p) this.open('keep', { id: p.id, place: p, label: p.label, mark: p.mark, chosen: true }); else this.open('address', { id: b.dataset.edit });
    } else if ((b = hit('mine'))) this.#leaveFor(model.places.find(b.dataset.mine));
    else if ((b = hit('forget'))) model.places.forget(model.places.recents[b.dataset.forget]);
    else if ((b = hit('set'))) {
      const [key, value] = b.dataset.set.split(':');
      settings[key] = value;
    } else if ((b = hit('toggle'))) settings[b.dataset.toggle] = !settings[b.dataset.toggle];
    else if ((b = hit('result'))) this.#choose(this.#search.results[b.dataset.result]);
    else if ((b = hit('recent'))) {
      const p = model.places.recents[b.dataset.recent];
      if (this.#name === 'address') this.#choose(p); else this.#leaveFor(p);
    }
    else if ((b = hit('slot'))) model.goTo(b.dataset.slot);
    else if ((b = hit('open'))) this.open(b.dataset.open);
    else if ((b = hit('leave'))) {
      // En plein trajet, on ne fait que passer à la pompe : la destination reste la même.
      const p = asPlace(model, b.dataset.leave);
      if (p) model.stopBy(p);
    } else if ((b = hit('pump'))) this.pick(b.dataset.pump);
    else if ((b = hit('all'))) {
      this.everything = b.dataset.all === '1';
      this.#fill();
    } else if (hit('full')) {
      model.fill(1);
      model.say(model.garage.electric ? 'Batterie pleine' : 'Réservoir plein');
    } else if (hit('car')) this.open('garage');
    else if (hit('later')) {
      this.close();
      model.say('Quand tu veux : Réglages › Trajet › Ta voiture', 6000);
    } else if ((b = hit('engine'))) {
      if (b.dataset.engine === 'electric') settings.engine = 'electric';
      else {
        settings.fuel = b.dataset.engine;
        settings.engine = 'fuel';
      }
    } else if ((b = hit('model'))) {
      model.garage.take(MODELS.find((m) => m.name === b.dataset.model));
      this.#parked();
    } else if ((b = hit('found'))) {
      const c = this.#car.found[b.dataset.found];
      Object.assign(settings, { fuel: c.fuel, engine: 'fuel', carName: c.name, thirst: Math.min(25, Math.max(2, c.thirst)) });
      this.#parked();
    } else if (hit('guide')) {
      const p = this.#arg;
      this.close();
      model.guide(p);
    } else if (hit('spotify')) {
      this.close();
      model.toggleMusic(true);
    } else if (hit('disconnect')) model.spotify.disconnect();
    else if (hit('demo')) {
      this.close();
      model.emit('startDemo');
    } else if (hit('reset')) {
      model.trip.reset();
      model.say('Trajet remis à zéro');
      this.#fill();
    } else if (hit('pack')) {
      navigator.clipboard.writeText(packUp()).then(() => {
        this.#packed = true;
        this.#fill();
        model.say('Réglages copiés');
      }, () => model.say('L’iPad a refusé la copie, réessaie'));
    } else if (hit('unpack')) takeBack().then((said) => said && model.say(said));
    else if (hit('trial')) model.tryCruise();
    else if (hit('side')) {
      this.#help = !this.#help;
      this.#fill();
    } else if (hit('check')) this.updates.check();
    else if (hit('update')) this.updates.apply();
  }
}

const TRAFFIC = {
  waiting: 'Première recherche en cours', ready: 'En direct', quota: 'Limite gratuite du mois atteinte, de retour le mois prochain',
  offline: 'Pas de réponse, nouvel essai bientôt', refused: 'Clé refusée : colle-la à nouveau',
};

/** Rubriques des réglages. `view` rend le contenu de la rubrique ouverte. */
/** Modèle et couleur de la voiture, les mêmes sur la carte et dans la vue autoroute. */
const paints = (u, m) => u.row('car-front', 'c-violet', 'Modèle', '', u.pick('body', Object.entries(BODIES).map(([k, b]) => [k, b.title]))) + u.tall('palette', 'c-amber', 'Couleur de la voiture', '', `<div class="tones">${Object.entries(PAINTS).map(([k, p]) => `<button data-set="paint:${k}" class="${m.settings.paint === k ? 'on' : ''}" style="--tone:rgb(${p.rgb.map((v) => Math.round(255 * Math.min(1, v ** 0.45))).join(' ')})" aria-label="${p.title}"></button>`).join('')}</div>`);

/** Où en est le lecteur intégré, en quelques mots. */
const PLAYERS = ({ spotify: s }) => (!s.here ? 'L’appli Spotify doit être ouverte' : s.wantsGrant ? 'Il manque ton accord : ouvre la musique' : { ready: 'Prêt', failed: REASONS[s.player.reason], loading: 'Connexion…', connecting: 'Connexion…', waiting: 'Se connecte au prochain toucher', off: '' }[s.player.state]);

const ROOMS = {
  drive: {
    title: 'Conduite', icon: 'gauge', color: 'c-red',
    view: (u, m) => `<h3>Vitesse</h3><div class="group">
      ${u.tall('bell', 'c-red', 'Alerte de vitesse', 'Le compteur passe au rouge quand tu dépasses la limite', u.chips('warn', [['off', 'Jamais'], ['0', 'Dès la limite'], ['3', '+3 km/h'], ['5', '+5 km/h'], ['10', '+10 km/h']]))}
      ${u.row('volume-1', 'c-amber', 'Son au dépassement', '', u.toggle('beep'))}
      ${u.row('sliders-horizontal', 'c-violet', 'Vitesse ultra-précise', `Ajoute les capteurs de mouvement de l’iPad${m.gps.sharp ? ' : actifs en ce moment' : '. Il redemande l’accord à chaque ouverture'}`, u.toggle('sensors'))}
      ${u.tall('gauge', 'c-blue', 'Coller au compteur de ta voiture', 'Opel Dash montre ta vitesse réelle. Un compteur d’origine affiche toujours un peu plus.', u.chips('adjust', [['0', 'Vitesse réelle'], ['2', '+2 %'], ['3', '+3 %'], ['4', '+4 %'], ['5', '+5 %'], ['6', '+6 %']]))}</div>
      <h3>Vue autoroute</h3><div class="group">
      ${u.row('car-front', 'c-violet', 'Ta voiture sur la route', 'Un panneau s’ouvre à gauche sur les longues lignes droites, et se referme avant ta sortie', u.toggle('cruise'))}
      ${m.settings.cruise ? paints(u, m) + u.row('eye', 'c-blue', 'Essayer', 'Même à l’arrêt', '<div class="chips"><button data-trial>Voir</button></div>') : ''}</div>
      <h3>Fatigue</h3><div class="group">${u.row('coffee', 'c-amber', 'Rappel de pause', 'Après deux heures de route', u.toggle('pause'))}</div>`,
  },
  map: {
    title: 'Carte', icon: 'map', color: 'c-blue',
    view: (u, m) => `<h3>Toi sur la carte</h3><div class="group">
      ${u.row('car-front', 'c-violet', 'Repère', '', u.pick('marker', [['car', 'Voiture'], ['arrow', 'Flèche']]))}
      ${m.settings.marker === 'car' ? u.row('car', 'c-teal', 'Taille de la voiture', 'Elle grandit avec les rues quand tu zoomes', u.pick('span', Object.entries(SPANS).map(([k, v]) => [k, v.title]))) + paints(u, m) : ''}</div>
      <h3>Carte</h3><div class="group">
      ${u.row('map', 'c-blue', 'Vue', '', u.pick('view', [['2d', '2D'], ['3d', '3D']]))}
      ${u.row('compass', 'c-red', 'Nord toujours en haut', 'Sinon, la carte tourne avec la route', u.toggle('north'))}
      ${u.row('zoom-in', 'c-teal', 'Zoom', '', u.pick('zoom', [['near', 'Proche'], ['normal', 'Normal'], ['far', 'Large']]))}
      ${u.row('building-2', 'c-grey', 'Immeubles en relief', '', u.toggle('relief'))}
      ${u.row('landmark', 'c-violet', 'Lieux', 'Monuments, parcs, gares, stations', u.pick('spots', [['all', 'Tous'], ['main', 'Célèbres'], ['none', 'Aucun']]))}
      ${u.tall('route', 'c-blue', 'Couleur du trajet', '', `<div class="tones">${Object.entries(ROUTE_TONES).map(([k, t]) => `<button data-set="route:${k}" class="${m.settings.route === k ? 'on' : ''}" style="--tone:${t.day[0]}" aria-label="${t.title}"></button>`).join('')}</div>`)}</div>`,
  },
  route: {
    title: 'Trajet', icon: 'navigation', color: 'c-violet',
    view: (u, m) => `<h3>Guidage</h3><div class="group">
      ${u.row('route', 'c-violet', 'Guidage', m.settings.guidance === 'waze' ? 'Waze s’ouvre en plein écran' : 'Sur cet écran, avec la carte', u.pick('guidance', [['opel', 'Opel Dash'], ['waze', 'Waze']]))}
</div>
      <h3>Voix</h3><div class="group">
      ${u.row('volume-2', 'c-teal', 'Consignes à voix haute', '', u.toggle('voice'))}
      ${m.settings.voice ? `${u.tall('user', 'c-blue', 'Qui parle', '', `<div class="duo">${u.pick('narrator', Object.entries(VOICES))}<button data-sample>Écouter</button></div>`)}
      ${u.row('gauge', 'c-violet', 'Débit', '', u.pick('speech', [['slow', 'Lent'], ['normal', 'Normal'], ['fast', 'Rapide']]))}
      ${u.row('audio-lines', 'c-amber', 'Voix plus forte', '', u.toggle('loud'))}
      ${u.row('music', 'c-spotify', 'Musique pendant une consigne', '', u.pick('hush', [['over', 'Continue'], ['pause', 'En pause']]))}
      ${u.row('volume-2', 'c-red', 'Parler en mode silencieux', 'Met en pause les autres applis de musique', u.toggle('through'))}` : ''}</div>
      <h3>Éviter</h3><div class="group">
      ${u.row('euro', 'c-amber', 'Les péages', '', u.toggle('avoidTolls'))}
      ${u.row('car', 'c-red', 'Les autoroutes', '', u.toggle('avoidHighways'))}
      ${u.row('ship', 'c-blue', 'Les ferries', '', u.toggle('avoidFerries'))}</div>
      <h3>Voiture</h3><div class="group">
      ${u.row(m.garage.electric ? 'zap' : 'fuel', 'c-teal', m.garage.electric ? 'Proposer des recharges' : 'Proposer des pleins', 'Sur les longs trajets, quand ce qu’il te reste ne suffit pas', u.toggle('stops'))}
      ${u.go('data-car', 'car', 'c-green', 'Ta voiture', m.garage.known ? m.settings.carName || (m.garage.electric ? 'Électrique' : FUELS[m.settings.fuel]) : 'À remplir')}</div>`,
  },
  places: {
    title: 'Adresses', icon: 'bookmark', color: 'c-teal',
    view: (u, m) => {
      const { key, used, light } = m.details;
      return `<h3>Mes adresses</h3><div class="group">
        ${m.places.all.map((p) => u.go(`data-edit="${p.id}"`, p.mark, MARKS[p.mark]?.color ?? 'c-yellow', safe(p.label), p.label === p.name ? p.detail : p.name)).join('')}
        ${Object.entries(SLOTS).filter(([k]) => !m.places[k]).map(([k, v]) => u.go(`data-edit="${k}"`, v.icon, MARKS[v.icon].color, v.title, 'Ajouter')).join('')}
        ${u.go('data-new', 'map-pin-plus', 'c-grey', 'Ajouter une adresse', '')}</div>
        <h3>Fiches Google</h3><div class="group">
        ${key
          ? u.row('star', 'c-yellow', light ? 'Note et horaires' : 'Note, photos, avis, horaires', light ? 'Activés avec ta clé de démonstration, 100 fiches par jour' : `Activés · ${used.places} fiche${used.places > 1 ? 's' : ''} ce mois-ci sur ${FREE.places} gratuites`, '<div class="chips"><button data-ungoogle>Retirer</button></div>')
          : `${u.row('star', 'c-yellow', 'Note et horaires dans les fiches', 'Avec une clé de démonstration Google : gratuite, sans carte bancaire', '')}
        <div class="steps"><p>1. Touche « Obtenir la clé » et connecte-toi avec ton compte Google.</p><p>2. Choisis « Get a Demo Key », copie la clé, puis colle-la ici.</p>
        <p>Les photos et les avis demandent une clé Google avec carte bancaire : gratuite jusqu’à 1 000 fiches par mois, et Opel Dash s’arrête avant.</p>
        <a class="main-button ink" href="${DEMO_KEY}" target="_blank" rel="noopener" style="width:100%">Obtenir la clé</a>
        <div class="duo" style="margin-top:1rem"><input name="google" type="password" placeholder="Ta clé Google" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-paste>Coller</button></div>
        <button class="main-button go-blue" data-connect style="width:100%">Activer</button></div>`}</div>`;
    },
  },
  alerts: {
    title: 'Alertes', icon: 'triangle-alert', color: 'c-amber',
    view: (u, m) => {
      const { traffic: t } = m, live = t.hasKey && t.state !== 'refused';
      return `<h3>Info trafic en direct</h3><div class="group">
        ${live
          ? u.row('siren', 'c-red', 'TomTom', TRAFFIC[t.state] + (t.state === 'ready' ? ` · ${t.incidents.length} perturbation${t.incidents.length > 1 ? 's' : ''} autour de toi` : ''), '<div class="chips"><button data-unplug>Retirer</button></div>')
          : `${u.row('siren', 'c-red', 'Accidents, bouchons, routes barrées', t.state === 'refused' ? TRAFFIC.refused : 'Il faut une clé TomTom, gratuite et sans carte bancaire', '')}
        <div class="steps"><p>1. Sur ton Mac, crée un compte sur <b>my.tomtom.com</b>.</p><p>2. Ouvre « API & SDK Keys » et copie « My first API key ».</p><p>3. Colle-la ici : elle reste sur cet iPad.</p>
        <div class="duo"><input name="tomtom" type="password" placeholder="Ta clé TomTom" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-paste>Coller</button></div>
        <button class="main-button go-blue" data-connect style="width:100%">Activer</button></div>`}
        ${live ? u.row('route', 'c-red', 'Lignes rouges sur les routes', 'Orange : ralenti. Rouge : bouché', u.toggle('flow')) : ''}
        ${live ? u.row('ban', 'c-red', 'Contourner les routes barrées', 'Le trajet change tout seul', u.toggle('reroute')) : ''}</div>
        <h3>Me prévenir</h3><div class="group">
        ${u.row('siren', 'c-red', 'Accidents, incendies, dangers', '', u.toggle('accidents'))}
        ${u.row('ban', 'c-red', 'Routes barrées', '', u.toggle('closures'))}
        ${u.row('cars', 'c-red', 'Bouchons', '', u.toggle('jams'))}
        ${u.row('construction', 'c-amber', 'Travaux', '', u.toggle('works'))}
        ${u.row('cloud-lightning', 'c-violet', 'Pluie, verglas, brouillard, vent', '', u.toggle('weather'))}
        ${u.row('volume-2', 'c-teal', 'Dire les alertes à voix haute', '', u.toggle('alertVoice'))}</div>`;
    },
  },
  look: {
    title: 'Affichage', icon: 'sun-moon', color: 'c-yellow',
    view: (u, m) => `<div class="group">
      ${u.row('sun-moon', 'c-yellow', 'Couleurs', '', u.pick('look', [['auto', 'Auto'], ['day', 'Jour'], ['night', 'Nuit']]))}
      ${u.row('a-large-small', 'c-blue', 'Taille de l’affichage', '', u.pick('size', [['normal', 'Normale'], ['large', 'Grande'], ['huge', 'Géante']]))}
      ${u.row('sparkles', 'c-teal', 'Verre liquide', 'La carte se déforme dans les blocs', u.toggle('liquid'))}
      ${u.row('keyboard', 'c-grey', 'Clavier', 'Celui de l’iPad déplace la page', u.pick('keys', [['dash', 'Opel Dash'], ['ipad', 'iPad']]))}
      ${u.row('sun', 'c-amber', 'Écran toujours allumé', m.settings.stay && m.awake === false ? 'L’iPad refuse : coupe le mode Économie d’énergie' : 'L’iPad ne se met jamais en veille ici', u.toggle('stay'))}
      ${u.row('moon', 'c-violet', 'Écran plus sombre la nuit', '', u.pick('dim', [['off', 'Non'], ['soft', 'Un peu'], ['deep', 'Beaucoup']]))}</div>
      <h3>Compteur</h3><div class="group"><div class="set tall"><div class="styles" style="display:grid;margin:0">${Object.entries(GAUGES).map(([k, g]) => `<button data-set="gauge:${k}" class="${m.settings.gauge === k ? 'on' : ''}" style="--tone:${rgba(m.night ? g.tone.light : g.tone.base)}"><div class="mini"><canvas data-gauge="${k}"></canvas><b class="wide">74</b></div>${g.title}</button>`).join('')}</div></div></div>
      <h3>Widgets</h3><div class="group">${u.tall('layout-grid', 'c-green', 'Trois au plus', 'Ils s’ouvrent quand tu touches la vitesse, puis se referment tout seuls', `<div class="chips">${Object.entries(CARDS).map(([k, c]) => `<button data-widget="${k}" class="${m.settings.widgets.includes(k) ? 'on' : ''}">${c.title}</button>`).join('')}</div>`)}</div>
      <h3>Démarrage</h3><div class="group">
      ${u.row('power', 'c-grey', 'Animation', '', u.pick('boot', [['full', 'Complète'], ['short', 'Courte']]))}
      <label class="set">${u.dot('user', 'c-violet')}<span>Prénom</span><input name="driver" value="${safe(m.settings.driver)}" placeholder="Pour l’accueil" autocomplete="off" maxlength="24" enterkeyhint="done"></label></div>`,
  },
  app: {
    title: 'Appli', icon: 'info', color: 'c-grey',
    view: (u, m, sheets) => {
      const { state } = sheets.updates;
      const update = { checking: ['Recherche…', ''], ready: ['Nouvelle version prête', '<div class="chips"><button class="on" data-update>Installer</button></div>'], offline: ['Pas de connexion', '<div class="chips"><button data-check>Réessayer</button></div>'], current: ['Tu as la dernière version', '<div class="chips"><button data-check>Vérifier</button></div>'] }[state] ?? ['', '<div class="chips"><button data-check>Vérifier</button></div>'];
      return `<div class="group">
        ${u.row('download', 'c-blue', 'Mise à jour', update[0] || `Version ${VERSION}`, update[1])}
        ${m.spotify.link === 'connected' ? u.row('music', 'c-spotify', 'Spotify', safe(m.spotify.user?.name ?? ''), '<div class="chips"><button data-disconnect>Déconnecter</button></div>') : u.go('data-spotify', 'music', 'c-spotify', 'Spotify', 'Relier')}
        ${m.spotify.link === 'connected' ? u.row('tablet', 'c-teal', 'La musique joue dans', PLAYERS(m), u.pick('player', [['opel', 'Opel Dash'], ['spotify', 'Spotify']])) : ''}
        ${u.go('data-demo', 'circle-play', 'c-red', 'Démonstration', 'Trajet simulé dans Paris')}
        ${u.go('data-reset', 'refresh-cw', 'c-teal', 'Remettre le trajet à zéro', decimal(m.trip.kilometers) + ' km')}
        ${u.go('data-side', 'columns-2', 'c-violet', 'Mettre Waze à côté', '')}
        ${sheets.help ? '<div class="steps"><p>1. Réglages de l’iPad › Multitâche et gestes › Apps en fenêtres.</p><p>2. Ouvre Waze, puis Opel Dash, et pose une fenêtre à gauche, l’autre à droite.</p><p>3. À moitié d’écran, Opel Dash passe tout seul en format étroit.</p></div>' : ''}</div>
        <h3>Changer d’icône ou réinstaller</h3><div class="group">
        ${u.row('copy', 'c-amber', 'Mes réglages', 'Adresses, clés et comptes, par le presse-papiers', '<div class="chips"><button data-pack>Copier</button><button data-unpack>Reprendre</button></div>')}
        ${sheets.packed ? '<div class="steps"><p>1. Dans Safari, ouvre <b>nathancpts.github.io/opeldash</b>, puis Partager › « Sur l’écran d’accueil ».</p><p>2. Ouvre la nouvelle icône et touche « Reprendre mes réglages ».</p><p>3. Tout est revenu ? Supprime l’ancienne icône.</p></div>' : ''}</div>
        <p class="foot">Opel Dash ${VERSION}. Carte, itinéraires et limitations : © contributeurs OpenStreetMap, OpenFreeMap, OpenMapTiles, Valhalla (FOSSGIS). Trafic : TomTom. Adresses : Base adresse nationale et Photon. Météo : Open-Meteo. Carburants : data.economie.gouv.fr. Bornes : IRVE, Open Data Réseaux Énergies. Consommations : ADEME. Paroles : LRCLIB. Voix de synthèse : Supertonic. Voiture en 3D : « Car Concept », Eric Chadwick, © Darmstadt Graphics Group, CC BY 4.0, modifiée. <a href="licences.txt" target="_blank" rel="noopener">Licences</a></p>`;
    },
  },
};
