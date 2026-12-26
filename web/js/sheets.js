// Feuilles par-dessus la carte : destination, essence, réglages.
import { KINDS, detailOf, titleOf } from './alerts.js';
import { decimal, written } from './base.js';
import { CARDS } from './cards.js';
import { GAUGES, drawGauge, rgba } from './draw.js';
import { distance } from './geo.js';
import { icon } from './icons.js';
import { ROUTE_TONES } from './map-style.js';
import { MAX_WIDGETS } from './model.js';
import { safe } from './music.js';
import { SLOTS, searchPlaces, wazeWeb } from './places.js';
import { FUELS, byPrice } from './services.js';
import { VERSION } from './version.js';

const price = (v) => decimal(v, 3) + ' €';

function age(time) {
  if (!time) return '';
  const h = Math.floor((Date.now() - time) / 3600000);
  return h < 1 ? 'à l’instant' : h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
}

const line = ({ dot, color, title, detail = '', far = '', edit = '', attrs = '' }) => `<div class="line" role="button" ${attrs}>
  <span class="dot ${color}">${icon(dot, '2.6rem', 2.3)}</span><div class="txt"><b class="cut">${safe(title)}</b>${detail ? `<span class="cut">${safe(detail)}</span>` : ''}</div>
  ${far ? `<span class="far">${far}</span>` : ''}${edit}</div>`;

export class Sheets {
  #name = null;
  #arg = null;
  #search = { text: '', results: [], state: 'idle', turn: 0, timer: 0 };

  constructor(root, model, updates) {
    this.root = root;
    this.model = model;
    this.updates = updates;
    model.on('sheet', (n) => this.open(n)).on('ask', (slot) => this.open('address', slot)).on('close', () => this.close());
    model.on('noWaze', (place) => this.open('noWaze', place)).on('light', () => this.#fill());
    model.fuel.on('change', () => this.#name === 'fuel' && this.#fill());
    model.places.on('change', () => ['destination', 'settings'].includes(this.#name) && this.#fill());
    model.settings.on('change', () => this.#name && this.#fill());
    model.on('hazards', () => this.#name === 'hazards' && this.#fill());
    model.on('traffic', () => this.#name === 'settings' && this.#fill());
    model.spotify.on('link', () => this.#name === 'settings' && this.#fill());
    updates.on('change', () => this.#name === 'settings' && this.#fill());
    root.addEventListener('click', (e) => this.#click(e));
    root.addEventListener('input', (e) => this.#input(e));
    root.addEventListener('change', (e) => { if (e.target.name === 'driver') model.settings.driver = e.target.value.trim(); });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.target.blur();
      if (e.target.type === 'search' && this.#search.results[0]) this.#choose(this.#search.results[0]);
    });
  }

  get opened() { return this.#name; }

  open(name, arg = null) {
    const again = !!this.#name;
    this.#name = name;
    this.#arg = arg;
    this.#help = false;
    document.body.classList.add('sheeted');
    const title = {
      destination: 'Où va-t-on ?', address: arg && SLOTS[arg] ? `Adresse : ${SLOTS[arg].title}` : '', fuel: 'Essence', settings: 'Réglages', noWaze: 'Waze ne s’est pas ouvert', hazards: 'Sur ton trajet',
    }[name];
    const search = name === 'destination' || name === 'address';
    if (name === 'settings' && arg) this.#room = arg;
    if (search) this.#search = { text: '', results: [], state: 'idle', turn: this.#search.turn + 1, timer: 0 };
    this.root.innerHTML = `<div class="scrim" data-close></div><section class="sheet glass ${name}" role="dialog" aria-label="${title}">
      <header><h2>${title}</h2><button class="close" data-close aria-label="Fermer" style="align-self:center">${icon('x', '2.3rem', 2.9)}</button></header>
      ${search ? `<label class="field">${icon('search', '2.8rem', 2.6)}<input type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Adresse, ville ou lieu"></label>` : ''}
      ${name === 'destination' ? '<div class="via"></div>' : ''}${name === 'fuel' ? '<div class="via"></div>' : ''}${name === 'settings' ? '<div class="halves"><nav class="rooms"></nav><div class="body"></div></div>' : '<div class="body"></div>'}</section>`;
    if (again) for (const n of this.root.children) n.style.animation = 'none';
    // Le clavier de l'iPad ne s'ouvre que dans le même geste que le toucher.
    if (search) this.root.querySelector('input').focus({ preventScroll: true });
    if (name === 'fuel') this.model.fuel.update(this.model.here, this.model.settings.fuel);
    this.#fill();
  }

  close() {
    if (!this.#name) return;
    this.#name = null;
    document.body.classList.remove('sheeted');
    document.activeElement?.blur?.();
    const old = [...this.root.children];
    for (const n of old) n.classList.add('leaving-sheet');
    setTimeout(() => old.forEach((n) => n.remove()), 230);
  }

  #fill() {
    const body = this.root.querySelector('.body');
    if (!body || !this.#name) return;
    // On ne retire pas le champ que tu es en train de remplir.
    if (this.#name === 'settings' && ['driver', 'tomtom'].includes(document.activeElement?.name)) return;
    const top = body.scrollTop, typed = body.querySelector('input[name="tomtom"]')?.value;
    ({ destination: () => this.#places(body), address: () => this.#places(body), fuel: () => this.#fuel(body), settings: () => this.#settings(body), hazards: () => this.#hazards(body), noWaze: () => this.#noWaze(body) })[this.#name]();
    body.scrollTop = top;
    const field = body.querySelector('input[name="tomtom"]');
    if (typed && field) field.value = typed;
  }

  // -------------------------------------------------------------- Destination

  #places(body) {
    const { places, here, settings } = this.model, { text, results, state } = this.#search, going = this.#name === 'destination';
    const via = this.root.querySelector('.via');
    if (via) {
      via.innerHTML = `<div class="tabs"><button data-set="guidance:opel" class="${settings.guidance === 'opel' ? 'on' : ''}">Guidage Opel Dash</button><button data-set="guidance:waze" class="${settings.guidance === 'waze' ? 'on' : ''}">Guidage Waze</button></div>
        <small>${settings.guidance === 'waze' ? 'Waze s’ouvre en plein écran.' : 'Sur cet écran, avec la voix.'}</small>`;
    }
    if (text.trim().length >= 3) {
      body.innerHTML = results.length
        ? `<div class="group">${results.map((r, i) => line({ dot: r.icon ?? 'map-pin', color: 'c-red', title: r.name, detail: r.detail, far: written(distance(here, r)), attrs: `data-result="${i}"` })).join('')}</div>`
        : `<div class="empty">${state === 'busy' ? 'Recherche…' : state === 'failed' ? 'Recherche impossible sans connexion' : 'Aucun résultat'}</div>`;
      return;
    }
    const saved = going ? Object.entries(SLOTS).map(([k, s]) => line({
      dot: s.icon, color: k === 'home' ? 'c-blue' : 'c-amber', title: s.title, detail: places[k] ? places[k].name + (places[k].detail ? ', ' + places[k].detail : '') : 'Ajouter l’adresse',
      attrs: `data-slot="${k}"`, edit: places[k] ? `<button class="edit" data-edit="${k}" aria-label="Modifier">${icon('pencil', '2.3rem')}</button>` : '',
    })).join('') + line({ dot: 'fuel', color: 'c-green', title: 'Essence', detail: 'Prix en direct autour de toi', attrs: 'data-open="fuel"' }) : '';
    body.innerHTML = (saved ? `<div class="group">${saved}</div>` : '') + (places.recents.length
      ? `<h3>Récents</h3><div class="group">${places.recents.map((p, i) => line({ dot: 'clock', color: 'c-violet', title: p.name, detail: p.detail, far: written(distance(here, p)), attrs: `data-recent="${i}"`, edit: `<button class="edit" data-forget="${i}" aria-label="Retirer">${icon('x', '2.1rem', 2.6)}</button>` })).join('')}</div>` : '');
  }

  #input(e) {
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

  #choose(p) {
    const place = { name: p.name, detail: p.detail ?? '', lat: p.lat, lon: p.lon }, slot = this.#name === 'address' ? this.#arg : null;
    if (!slot) {
      this.model.go(place);
      return;
    }
    this.close();
    this.model.places.save(slot, place);
    this.model.say(`${SLOTS[slot].title} : ${place.name}`);
  }

  // -------------------------------------------------------------- Essence

  #fuel(body) {
    const { fuel, settings } = this.model, best = fuel.cheapest?.id;
    this.root.querySelector('.via').innerHTML = `<div class="chips">${Object.entries(FUELS).map(([k, v]) => `<button data-set="fuel:${k}" class="${settings.fuel === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
    const list = [...fuel.stations].sort(byPrice);
    body.innerHTML = (list.length
      ? `<div class="group">${list.map((s) => `<div class="line" role="button" data-station="${s.id}"><span class="cost ${s.id === best ? 'green' : ''}">${price(s.price)}</span><div class="txt"><b class="cut">${safe(s.address)}</b><span class="cut">${safe([s.city, age(s.updated)].filter(Boolean).join(' · '))}</span></div><span class="far">${written(s.distance)}</span></div>`).join('')}</div>`
      : `<div class="empty">${fuel.loading ? 'Recherche des stations…' : fuel.failed ? 'Prix indisponibles pour l’instant' : 'Aucune station à moins de 20 km'}</div>`)
      + '<p class="foot">Prix officiels déclarés par les stations (data.economie.gouv.fr).</p>';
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
    const { alerts } = this.model;
    body.innerHTML = alerts.ahead.length
      ? `<div class="group">${alerts.ahead.map((h) => {
        const k = KINDS[h.kind];
        return `<div class="line"><span class="dot" style="background:${k.hue}">${icon(k.icon, '2.7rem', 2.3)}</span><div class="txt"><b class="cut">${safe(titleOf(h))}</b><span class="cut">${safe(detailOf(h))}</span></div><span class="far">${h.distance < 20 ? 'ici' : written(h.distance)}</span></div>`;
      }).join('')}</div>`
      : '<div class="empty">Rien à signaler sur ton trajet</div>';
  }

  // -------------------------------------------------------------- Réglages

  #help = false;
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

  /** Réglages › Alertes : la clé est essayée pour de vrai avant d'être gardée. */
  async #connect(button) {
    const field = this.root.querySelector('input[name="tomtom"]'), { model } = this;
    if (!field.value.trim()) {
      model.say('Colle d’abord ta clé');
      return;
    }
    button.disabled = true;
    button.textContent = 'Vérification…';
    const r = await model.traffic.connect(field.value, model.here);
    field.blur();
    model.say({ ok: 'Info trafic activée', refused: 'TomTom refuse cette clé. Recopie-la en entier.', offline: 'Pas de réponse de TomTom. Vérifie la connexion.' }[r]);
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
    if (hit('close')) this.close();
    else if ((b = hit('room'))) {
      this.#room = b.dataset.room;
      this.#help = false;
      this.#fill();
      this.root.querySelector('.body').scrollTop = 0;
    } else if ((b = hit('connect'))) this.#connect(b);
    else if (hit('paste')) {
      const f = this.root.querySelector('input[name="tomtom"]');
      navigator.clipboard?.readText?.().then((t) => { f.value = t.trim(); }, () => model.say('Colle avec un appui long dans la case'));
    } else if (hit('unplug')) model.traffic.forget();
    else if ((b = hit('widget'))) {
      const name = b.dataset.widget, list = settings.widgets.includes(name) ? settings.widgets.filter((n) => n !== name) : [...settings.widgets, name];
      if (list.length > MAX_WIDGETS) model.say(`${MAX_WIDGETS} widgets au plus : enlève-en un d’abord`);
      else settings.widgets = list;
    }
    else if ((b = hit('edit'))) this.open('address', b.dataset.edit);
    else if ((b = hit('forget'))) model.places.forget(model.places.recents[b.dataset.forget]);
    else if ((b = hit('set'))) {
      const [key, value] = b.dataset.set.split(':');
      settings[key] = value;
    } else if ((b = hit('toggle'))) settings[b.dataset.toggle] = !settings[b.dataset.toggle];
    else if ((b = hit('result'))) this.#choose(this.#search.results[b.dataset.result]);
    else if ((b = hit('recent'))) this.#choose(model.places.recents[b.dataset.recent]);
    else if ((b = hit('slot'))) model.goTo(b.dataset.slot);
    else if ((b = hit('open'))) this.open(b.dataset.open);
    else if ((b = hit('station'))) {
      const s = model.fuel.stations.find((x) => x.id === b.dataset.station);
      if (s) this.#choose({ name: `Station, ${s.city}`, detail: s.address, lat: s.lat, lon: s.lon });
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
    } else if (hit('side')) {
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
const ROOMS = {
  drive: {
    title: 'Conduite', icon: 'gauge', color: 'c-red',
    view: (u, m) => `<h3>Vitesse</h3><div class="group">
      ${u.tall('bell', 'c-red', 'Alerte de vitesse', 'Le compteur passe au rouge quand tu dépasses la limite', u.chips('warn', [['off', 'Jamais'], ['0', 'Dès la limite'], ['3', '+3 km/h'], ['5', '+5 km/h'], ['10', '+10 km/h']]))}
      ${u.row('volume-1', 'c-amber', 'Son au dépassement', '', u.toggle('beep'))}
      ${u.row('sliders-horizontal', 'c-violet', 'Vitesse ultra-précise', `Ajoute les capteurs de mouvement de l’iPad${m.gps.sharp ? ' : actifs en ce moment' : '. Il redemande l’accord à chaque ouverture'}`, u.toggle('sensors'))}
      ${u.tall('gauge', 'c-blue', 'Coller au compteur de ta voiture', 'Opel Dash montre ta vitesse réelle. Un compteur d’origine affiche toujours un peu plus.', u.chips('adjust', [['0', 'Vitesse réelle'], ['2', '+2 %'], ['3', '+3 %'], ['4', '+4 %'], ['5', '+5 %'], ['6', '+6 %']]))}</div>
      <h3>Fatigue</h3><div class="group">${u.row('coffee', 'c-amber', 'Rappel de pause', 'Après deux heures de route', u.toggle('pause'))}</div>`,
  },
  map: {
    title: 'Carte', icon: 'map', color: 'c-blue',
    view: (u, m) => `<div class="group">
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
      ${u.row('volume-2', 'c-teal', 'Voix', '', u.toggle('voice'))}
      ${u.row('user', 'c-blue', 'Débit de la voix', '', u.pick('speech', [['slow', 'Lent'], ['normal', 'Normal'], ['fast', 'Rapide']]))}</div>
      <h3>Éviter</h3><div class="group">
      ${u.row('euro', 'c-amber', 'Les péages', '', u.toggle('avoidTolls'))}
      ${u.row('car', 'c-red', 'Les autoroutes', '', u.toggle('avoidHighways'))}
      ${u.row('ship', 'c-blue', 'Les ferries', '', u.toggle('avoidFerries'))}</div>
      <h3>Voiture et adresses</h3><div class="group">
      ${u.tall('fuel', 'c-green', 'Carburant', '', u.chips('fuel', Object.entries(FUELS)))}
      ${Object.entries(SLOTS).map(([k, v]) => u.go(`data-edit="${k}"`, v.icon, k === 'home' ? 'c-blue' : 'c-amber', v.title, m.places[k]?.name ?? 'Ajouter')).join('')}</div>`,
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
        ${u.go('data-demo', 'circle-play', 'c-red', 'Démonstration', 'Trajet simulé dans Paris')}
        ${u.go('data-reset', 'refresh-cw', 'c-teal', 'Remettre le trajet à zéro', decimal(m.trip.kilometers) + ' km')}
        ${u.go('data-side', 'columns-2', 'c-violet', 'Mettre Waze à côté', '')}
        ${sheets.help ? '<div class="steps"><p>1. Réglages de l’iPad › Multitâche et gestes › Apps en fenêtres.</p><p>2. Ouvre Waze, puis Opel Dash, et pose une fenêtre à gauche, l’autre à droite.</p><p>3. À moitié d’écran, Opel Dash passe tout seul en format étroit.</p></div>' : ''}</div>
        <p class="foot">Opel Dash ${VERSION}. Carte, itinéraires et limitations : © contributeurs OpenStreetMap, OpenFreeMap, OpenMapTiles, Valhalla (FOSSGIS). Trafic : TomTom. Adresses : Base adresse nationale et Photon. Météo : Open-Meteo. Carburants : data.economie.gouv.fr. Paroles : LRCLIB. <a href="licences.txt" target="_blank" rel="noopener">Licences</a></p>`;
    },
  },
};
