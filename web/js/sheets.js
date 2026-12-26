// Feuilles par-dessus la carte : destination, essence, réglages.
import { decimal, written } from './base.js';
import { GAUGES, drawGauge, rgba } from './draw.js';
import { distance } from './geo.js';
import { icon } from './icons.js';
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
  <span class="dot ${color}">${icon(dot, 22, 2.4)}</span><div class="txt"><b class="cut">${safe(title)}</b>${detail ? `<span class="cut">${safe(detail)}</span>` : ''}</div>
  ${far ? `<span class="far">${far}</span>` : ''}${edit}</div>`;

export class Sheets {
  #name = null;
  #arg = null;
  #search = { text: '', results: [], state: 'idle', turn: 0, timer: 0 };
  #tests = 0;

  constructor(root, model, updates) {
    this.root = root;
    this.model = model;
    this.updates = updates;
    model.on('sheet', (n) => this.open(n)).on('ask', (slot) => this.open('address', slot)).on('close', () => this.close());
    model.on('noWaze', (place) => this.open('noWaze', place)).on('light', () => this.#fill());
    model.fuel.on('change', () => this.#name === 'fuel' && this.#fill());
    model.places.on('change', () => ['destination', 'settings'].includes(this.#name) && this.#fill());
    model.settings.on('change', () => this.#name && this.#fill());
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
    const title = {
      destination: 'Où va-t-on ?', address: arg && SLOTS[arg] ? `Adresse : ${SLOTS[arg].title}` : '', fuel: 'Essence', settings: 'Réglages', noWaze: 'Waze ne s’est pas ouvert',
    }[name];
    const search = name === 'destination' || name === 'address';
    if (search) this.#search = { text: '', results: [], state: 'idle', turn: this.#search.turn + 1, timer: 0 };
    this.root.innerHTML = `<div class="scrim" data-close></div><section class="sheet glass" role="dialog" aria-label="${title}">
      <header><h2>${title}</h2><button class="close" data-close aria-label="Fermer" style="align-self:center">${icon('x', 20, 3)}</button></header>
      ${search ? `<label class="field">${icon('search', 24, 2.8)}<input type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Adresse, ville ou lieu"></label>` : ''}
      ${name === 'destination' ? '<div class="via"></div>' : ''}${name === 'fuel' ? '<div class="via"></div>' : ''}<div class="body"></div></section>`;
    if (again) for (const n of this.root.children) n.style.animation = 'none';
    // Le clavier de l'iPad ne s'ouvre que dans le même geste que le toucher.
    if (search) this.root.querySelector('input').focus({ preventScroll: true });
    if (name === 'fuel') this.model.fuel.update(this.model.here, this.model.settings.fuel);
    this.#fill();
  }

  close() {
    if (!this.#name) return;
    this.#name = null;
    document.activeElement?.blur?.();
    const old = [...this.root.children];
    for (const n of old) n.classList.add('leaving-sheet');
    setTimeout(() => old.forEach((n) => n.remove()), 230);
  }

  #fill() {
    const body = this.root.querySelector('.body');
    if (!body || !this.#name) return;
    // On ne retire pas le champ que tu es en train de remplir.
    if (this.#name === 'settings' && document.activeElement?.name === 'driver') return;
    const top = body.scrollTop;
    ({ destination: () => this.#places(body), address: () => this.#places(body), fuel: () => this.#fuel(body), settings: () => this.#settings(body), noWaze: () => this.#noWaze(body) })[this.#name]();
    body.scrollTop = top;
  }

  // -------------------------------------------------------------- Destination

  #places(body) {
    const { places, here, settings } = this.model, { text, results, state } = this.#search, going = this.#name === 'destination';
    const via = this.root.querySelector('.via');
    if (via) {
      via.innerHTML = `<div class="tabs"><button data-set="guidance:waze" class="${settings.guidance === 'waze' ? 'on' : ''}">Guidage Waze</button><button data-set="guidance:opel" class="${settings.guidance === 'opel' ? 'on' : ''}">Guidage Opel Dash</button></div>
        <small>${settings.guidance === 'waze' ? 'Avec les bouchons. Waze s’ouvre en plein écran.' : 'Sur cet écran, en 3D. Sans les bouchons.'}</small>`;
    }
    if (text.trim().length >= 3) {
      body.innerHTML = results.length
        ? `<div class="group">${results.map((r, i) => line({ dot: r.icon ?? 'map-pin', color: 'c-red', title: r.name, detail: r.detail, far: written(distance(here, r)), attrs: `data-result="${i}"` })).join('')}</div>`
        : `<div class="empty">${state === 'busy' ? 'Recherche…' : state === 'failed' ? 'Recherche impossible sans connexion' : 'Aucun résultat'}</div>`;
      return;
    }
    const saved = going ? Object.entries(SLOTS).map(([k, s]) => line({
      dot: s.icon, color: k === 'home' ? 'c-blue' : 'c-amber', title: s.title, detail: places[k] ? places[k].name + (places[k].detail ? ', ' + places[k].detail : '') : 'Ajouter l’adresse',
      attrs: `data-slot="${k}"`, edit: places[k] ? `<button class="edit" data-edit="${k}" aria-label="Modifier">${icon('pencil', 20)}</button>` : '',
    })).join('') + line({ dot: 'fuel', color: 'c-green', title: 'Essence', detail: 'Prix en direct autour de toi', attrs: 'data-open="fuel"' }) : '';
    body.innerHTML = (saved ? `<div class="group">${saved}</div>` : '') + (places.recents.length
      ? `<h3>Récents</h3><div class="group">${places.recents.map((p, i) => line({ dot: 'clock', color: 'c-violet', title: p.name, detail: p.detail, far: written(distance(here, p)), attrs: `data-recent="${i}"`, edit: `<button class="edit" data-forget="${i}" aria-label="Retirer">${icon('x', 18, 2.6)}</button>` })).join('')}</div>` : '');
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
    body.innerHTML = `<div style="display:grid;gap:12px;padding:4px 6px"><p style="color:var(--soft);font-size:16.5px;line-height:1.45">Vers ${safe(p.name)}. Si Waze est bien installé sur l’iPad, passe par son lien. Sinon, Opel Dash peut te guider lui-même.</p>
      <a class="main-button ink" href="${wazeWeb(p, this.model.settings.avoidTolls)}" target="_blank" rel="noopener" data-close>Ouvrir par le lien Waze</a>
      <button class="main-button" data-guide style="background:#2f7bff;color:#fff">Me guider dans Opel Dash</button></div>`;
  }

  // -------------------------------------------------------------- Réglages

  #help = false;

  #settings(body) {
    const { settings: s, places, spotify, night } = this.model, u = this.updates;
    const row = (dot, color, title, detail, right) => `<div class="set"><span class="dot ${color}" style="flex:none">${icon(dot, 19, 2.4)}</span><span>${title}${detail ? `<small>${detail}</small>` : ''}</span>${right}</div>`;
    const pick = (key, all) => `<div class="tabs">${all.map(([v, t]) => `<button data-set="${key}:${v}" class="${s[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const toggle = (key) => `<button class="switch ${s[key] ? 'on' : ''}" role="switch" aria-checked="${s[key]}" data-toggle="${key}"></button>`;
    const go = (attrs, dot, color, title, value) => `<button class="set" ${attrs}><span class="dot ${color}" style="flex:none">${icon(dot, 19, 2.4)}</span><span>${title}</span><span class="value cut">${safe(value)}</span>${icon('chevron-right', 20)}</button>`;
    const update = { checking: ['Recherche…', ''], ready: ['Nouvelle version prête', '<div class="chips"><button class="on" data-update>Installer</button></div>'], offline: ['Pas de connexion', '<div class="chips"><button data-check>Réessayer</button></div>'], current: ['Tu as la dernière version', '<div class="chips"><button data-check>Vérifier</button></div>'] }[u.state] ?? ['', '<div class="chips"><button data-check>Vérifier</button></div>'];
    body.innerHTML = `<h3>Conduite</h3><div class="group">
      ${row('map', 'c-blue', 'Carte', '', pick('map', [['waze', 'Waze'], ['relief', '3D']]))}
      ${row('route', 'c-violet', 'Guidage', s.guidance === 'waze' ? 'Avec les bouchons, dans Waze' : 'Sur cet écran, sans les bouchons', pick('guidance', [['waze', 'Waze'], ['opel', 'Opel Dash']]))}
      ${row('euro', 'c-amber', 'Éviter les péages', '', toggle('avoidTolls'))}
      ${s.guidance === 'opel' ? row('volume-2', 'c-teal', 'Voix du guidage', '', toggle('voice')) : ''}
      <div class="set tall"><div><span class="dot c-green">${icon('fuel', 19, 2.4)}</span>Carburant</div><div class="chips">${Object.entries(FUELS).map(([k, v]) => `<button data-set="fuel:${k}" class="${s.fuel === k ? 'on' : ''}">${v}</button>`).join('')}</div></div></div>
      <h3>Affichage</h3><div class="group">
      ${row('sun-moon', 'c-yellow', 'Couleurs', '', pick('look', [['auto', 'Auto'], ['day', 'Jour'], ['night', 'Nuit']]))}
      <div class="set tall"><div><span class="dot c-red">${icon('gauge', 19, 2.4)}</span>Compteur</div><div class="styles">${Object.entries(GAUGES).map(([k, g]) => `<button data-set="gauge:${k}" class="${s.gauge === k ? 'on' : ''}" style="--tone:${rgba(night ? g.tone.light : g.tone.base)}"><div class="mini"><canvas data-gauge="${k}"></canvas><b class="wide">74</b></div>${g.title}</button>`).join('')}</div></div>
      <label class="set"><span class="dot c-violet" style="flex:none">${icon('user', 19, 2.4)}</span><span>Prénom</span><input name="driver" value="${safe(s.driver)}" placeholder="Pour l’accueil" autocomplete="off" maxlength="24" enterkeyhint="done"></label></div>
      <h3>Adresses et musique</h3><div class="group">
      ${Object.entries(SLOTS).map(([k, v]) => go(`data-edit="${k}"`, v.icon, k === 'home' ? 'c-blue' : 'c-amber', v.title, places[k]?.name ?? 'Ajouter')).join('')}
      ${spotify.link === 'connected' ? row('music', 'c-spotify', 'Spotify', safe(spotify.user?.name ?? ''), '<div class="chips"><button data-disconnect>Déconnecter</button></div>') : go('data-spotify', 'music', 'c-spotify', 'Spotify', 'Relier')}</div>
      <h3>Appli</h3><div class="group">
      ${row('download', 'c-grey', 'Mise à jour', update[0] || `Version ${VERSION}`, update[1])}
      ${go('data-demo', 'circle-play', 'c-red', 'Voir une démonstration', 'Un trajet simulé dans Paris')}
      ${go('data-reset', 'refresh-cw', 'c-teal', 'Remettre le trajet à zéro', decimal(this.model.trip.kilometers) + ' km')}
      ${go('data-side', 'columns-2', 'c-blue', 'Mettre Waze à côté', '')}
      ${this.#help ? '<div class="steps"><p>1. Réglages de l’iPad › Multitâche et gestes › Apps en fenêtres.</p><p>2. Ouvre Waze, puis Opel Dash, et pose une fenêtre à gauche, l’autre à droite.</p><p>3. À moitié d’écran, Opel Dash passe tout seul en format étroit : vitesse, musique et destinations.</p></div>' : ''}</div>
      <p class="foot">Opel Dash ${VERSION}. Carte et trafic : Waze (qui <a href="https://www.waze.com/legal/cookies" target="_blank" rel="noopener">utilise des cookies</a>). Carte 3D, itinéraires et limitations : © contributeurs OpenStreetMap, OpenFreeMap, OpenMapTiles, Valhalla (FOSSGIS). Adresses : Base adresse nationale et Photon. Météo : Open-Meteo. Carburants : data.economie.gouv.fr. Paroles : LRCLIB. <a href="licences.txt" target="_blank" rel="noopener">Licences</a></p>`;
    for (const c of body.querySelectorAll('[data-gauge]')) drawGauge(c, null, { speed: 74, limit: 90, style: c.dataset.gauge, night, scale: 1 });
  }

  #click(e) {
    const { model } = this, { settings } = model, hit = (n) => e.target.closest(`[data-${n}]`);
    let b;
    if (hit('close')) this.close();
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
