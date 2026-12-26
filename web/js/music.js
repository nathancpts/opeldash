// Panneau musique : le lecteur et ses paroles, ce qui suit, et toute la bibliothèque. S'ouvre en touchant la pochette.
import { artTones } from './colors.js';
import { icon } from './icons.js';
import { CLEAR, quiet } from './keyboard.js';
import { lineAt } from './lyrics.js';
import { REASONS } from './player.js';
import { SHELVES, prepareLogin, redirectUri } from './spotify.js';

const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const safe = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const SPRING = 'cubic-bezier(.22, 1, .36, 1)';

/** Pochette de l'album, avec un dégradé quand il n'y a pas d'image. */
export const artwork = (url, size, name = 'music') =>
  icon(name, size, 2) + (url && /^https:/.test(url) ? `<img src="${safe(url)}" alt="" draggable="false">` : '');

const PAGES = { play: 'Lecture', queue: 'À suivre', library: 'Bibliothèque' };
const SHAPES = { liked: 'heart', artist: 'user', album: 'disc-3', playlist: 'list-music' };
const REPEAT = { off: ['repeat', 'Répéter la liste'], context: ['repeat', 'Répéter ce titre'], track: ['repeat-1', 'Ne plus répéter'] };
/** Trois barres qui dansent, à côté du titre en cours. */
const BARS = '<span class="eq"><i></i><i></i><i></i></span>';

export class MusicPanel {
  #page = 'play';
  #shelf = 'playlists';
  #query = '';
  #view = null;
  #line = -1;
  #turn = 0;
  #held = 0;
  #typing = 0;
  /** Listes ouvertes l'une dans l'autre : playlist, puis album… La première est la bibliothèque. */
  #path = [];
  #lists = new Map();
  #scrub = null;
  #liked = { uri: null, on: null };

  constructor(root, model) {
    this.model = model;
    this.el = document.createElement('aside');
    this.el.className = 'music glass';
    this.el.hidden = true;
    root.append(this.el);
    model.lyrics.on('change', () => this.#words());
    model.spotify.on('link', () => {
      this.#view = null;
      this.refresh(!this.el.hidden);
    });
    model.spotify.on('queue', () => this.#page === 'queue' && this.#showQueue());
    model.spotify.on('track', () => {
      this.#tint();
      this.#mark();
      this.#askLiked();
      if (this.#page === 'queue') this.#showQueue();
    });
    model.spotify.on('state', () => this.#mark());
    this.el.addEventListener('click', (e) => this.#click(e));
    this.el.addEventListener('input', (e) => this.#input(e));
    this.el.addEventListener('pointerdown', (e) => this.#startScrub(e));
    addEventListener('pointermove', (e) => this.#moveScrub(e));
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => this.#endScrub());
  }

  /** Dans une fenêtre étroite, `bare` : seulement le lecteur. */
  fit({ embedded, bare }) {
    this.el.classList.toggle('bare', bare);
    if (this.embedded === embedded) return;
    this.embedded = embedded;
    this.#view = null;
  }

  $(s) { return this.el.querySelector(s); }

  refresh(on) {
    const { spotify } = this.model;
    if (this.el.hidden === on) {
      this.el.hidden = !on;
      if (on) {
        this.#line = -1;
        this.#askLiked();
      }
    }
    spotify.queueOpen = on && this.#page === 'queue';
    if (!on) return;
    const view = this.#asking && spotify.wantsGrant ? 'grant' : spotify.link;
    if (view !== this.#view) {
      this.#view = view;
      this.el.innerHTML = view === 'connected' ? this.#frame() : this.#setup(view);
      for (const i of this.el.querySelectorAll('input')) quiet(i);
      this.#seen = {};
      if (view === 'connected') this.#open(this.#page);
      if (view === 'signedOut' || view === 'grant') this.#prepare();
    }
    if (view !== 'connected') return;
    const t = spotify.track, all = (s, write) => this.el.querySelectorAll(s).forEach(write);
    this.#once('title', t?.title ?? 'Rien en lecture', (v) => all('.t-title', (n) => { n.textContent = v; }));
    this.#once('artist', t?.artist ?? 'Choisis dans la bibliothèque', (v) => all('.t-artist', (n) => { n.textContent = v; }));
    this.#once('art', t?.art ?? '', (v) => all('.t-art', (n) => { n.innerHTML = artwork(v, n.dataset.icon); }));
    this.#once('play', spotify.playing, (v) => {
      all('.t-play', (n) => { n.innerHTML = icon(v ? 'pause' : 'play', n.dataset.icon); });
      this.el.classList.toggle('playing', v);
    });
    this.#once('shuffle', spotify.shuffle, (v) => this.$('[data-act="shuffle"]').classList.toggle('on', v));
    this.#once('repeat', spotify.repeat, (v) => {
      const b = this.$('[data-act="repeat"]');
      b.innerHTML = icon(REPEAT[v][0], '2.7rem', 2.2);
      b.classList.toggle('on', v !== 'off');
      b.setAttribute('aria-label', REPEAT[v][1]);
    });
    // Ce qui empêche la musique de jouer ici, avec de quoi le régler.
    const failed = spotify.here && !spotify.demo && spotify.player.state === 'failed' ? spotify.player.reason : null;
    this.#once('here', spotify.wantsGrant ? 'grant' : failed ?? '', (v) => {
      const b = this.$('.here1');
      b.hidden = !v;
      b.dataset.act = { grant: 'grant', auth: 'grant', drm: 'app' }[v] ?? 'retry';
      if (v) b.innerHTML = `${icon(v === 'grant' ? 'tablet' : 'triangle-alert', '2.4rem', 2.1)}<span>${v === 'grant' ? 'Écoute ici, sans ouvrir Spotify' : REASONS[v]}</span><b>${{ grant: 'Activer', auth: 'Reconnecter', drm: 'Utiliser l’appli' }[v] ?? 'Réessayer'}</b>`;
    });
    this.#once('away', spotify.elsewhere ? spotify.device.name : '', (v) => {
      const b = this.$('.away:not(.here1)');
      b.hidden = !v;
      if (v) b.innerHTML = `${icon(/tv/i.test(spotify.device.type) ? 'tv' : 'speaker', '2.4rem', 2.1)}<span class="cut">Sur ${safe(v)}</span><b>Ramener ici</b>`;
    });
    this.song();
  }

  /** Vrai quand la page d'autorisation est ouverte dans le panneau. */
  #asking = false;
  /** Demande l'accord de Spotify pour jouer la musique dans Opel Dash. */
  ask(on = true) {
    this.#asking = on;
    this.refresh(!this.el.hidden);
  }

  #seen = {};
  #once(key, value, write) {
    if (this.#seen[key] === value) return;
    this.#seen[key] = value;
    write(value);
  }

  /** L'ambiance de la pochette gagne le panneau et le bloc du bas. */
  async #tint() {
    const url = this.model.spotify.track?.art, found = await artTones(url);
    if (url !== this.model.spotify.track?.art) return;
    const [a, b] = found ?? [[70, 110, 220], [110, 80, 210]], { style } = document.body;
    style.setProperty('--art', a.join(' '));
    style.setProperty('--art2', b.join(' '));
    document.body.classList.toggle('tinted', !!found);
  }

  /** Parole chantée en ce moment, pour le bandeau. */
  sung() {
    const { lyrics, spotify } = this.model;
    if (!spotify.playing || !lyrics.lines.length || lyrics.still) return '';
    return lyrics.lines[lineAt(lyrics.lines, spotify.position() + 0.25)]?.text ?? '';
  }

  /** Avancement et ligne chantée, plusieurs fois par seconde. */
  song() {
    const { spotify, lyrics } = this.model;
    if (this.el.hidden || this.#view !== 'connected') return;
    const total = spotify.track?.duration ?? 0, at = this.#scrub?.at ?? spotify.position(), part = total ? Math.min(1, at / total) : 0;
    this.el.style.setProperty('--at', part.toFixed(4));
    this.#once('at', minutes(at), (v) => { this.$('.times').firstElementChild.textContent = v; });
    this.#once('total', '-' + minutes(Math.max(0, total - at)), (v) => { this.$('.times').lastElementChild.textContent = v; });
    const box = this.$('.lyrics');
    if (!box) return;
    if (lyrics.still) {
      // Sans les temps, le texte avance au rythme du morceau, tant que tu n'y touches pas.
      if (Date.now() - this.#held > 8000) box.scrollTop = Math.max(0, part * 1.06 - 0.05) * (box.scrollHeight - box.clientHeight);
      return;
    }
    const i = lineAt(lyrics.lines, at + 0.25);
    if (i !== this.#line) this.#sing(box, i);
  }

  /** Passe à la ligne `i` : tout glisse, chaque ligne avec un léger décalage, comme une vague. */
  #sing(box, i) {
    const first = this.#line === -1, rows = [...box.querySelectorAll('p')];
    this.#line = i;
    rows.forEach((p, n) => {
      const d = Math.abs(n - i);
      p.className = n === i ? 'on' : n < i ? 'past' : '';
      p.style.setProperty('--d', Math.min(5, d));
    });
    if (i < 0 || Date.now() - this.#held < 4000) return;
    const from = box.scrollTop, to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, rows[i].offsetTop - box.clientHeight * 0.3)), jump = to - from;
    if (Math.abs(jump) < 1) return;
    box.scrollTop = to;
    if (first || Math.abs(jump) > box.clientHeight * 1.5 || !rows[i].animate) return;
    rows.slice(Math.max(0, i - 4), i + 9).forEach((p, n) => p.animate(
      [{ transform: `translateY(${jump}px)` }, { transform: 'none' }],
      { duration: 620, delay: n * 26, easing: SPRING, fill: 'backwards' },
    ));
  }

  // -------------------------------------------------------------- Cadre et pages

  #frame() {
    const transport = (big) => `<button data-do="previous" aria-label="Titre précédent">${icon('previous', big ? '3.4rem' : '2.5rem')}</button>
      <button class="main t-play" data-icon="${big ? '3.4rem' : '2.6rem'}" data-do="play" aria-label="Lecture"></button><button data-do="next" aria-label="Titre suivant">${icon('next', big ? '3.4rem' : '2.5rem')}</button>`;
    return `<div class="aura"></div>
      <div class="bar1"><div class="tabs">${Object.entries(PAGES).map(([k, v]) => `<button data-page="${k}">${v}</button>`).join('')}</div>
      <button class="close" data-do="music" aria-label="Fermer la musique">${icon('x', '2.3rem', 2.9)}</button></div>
      <div class="now">
        <div class="head"><div class="art t-art" data-icon="4.4rem"></div><div class="names"><b class="t-title"></b><p class="t-artist cut"></p></div>
        <button class="heart" data-act="like" aria-label="J’aime ce titre">${icon('heart', '2.8rem', 2.2)}</button></div>
        <button class="away here1" data-act="grant" hidden></button><button class="away" data-act="bring" hidden></button>
        <div class="progress"><div class="scrub"><div class="bar"><i></i></div><em></em></div><div class="times"><span></span><span></span></div></div>
        <div class="transport"><button class="side" data-act="shuffle" aria-label="Lecture aléatoire">${icon('shuffle', '2.6rem', 2.2)}</button>${transport(true)}<button class="side" data-act="repeat"></button></div>
      </div>
      <div class="panel"></div>
      <div class="mini"><button class="art t-art" data-icon="2.2rem" data-page="play" aria-label="Ouvrir le lecteur"></button><button class="names" data-page="play"><b class="t-title cut"></b><span class="t-artist cut"></span></button>${transport(false)}<div class="bar"><i></i></div></div>`;
  }

  #open(page) {
    const { spotify } = this.model, order = Object.keys(PAGES), way = order.indexOf(page) - order.indexOf(this.#page);
    this.#page = page;
    this.el.dataset.page = page;
    spotify.queueOpen = page === 'queue';
    for (const b of this.el.querySelectorAll('.bar1 [data-page]')) b.classList.toggle('on', b.dataset.page === page);
    if (page === 'play') this.#words();
    if (page === 'queue') {
      this.#showQueue();
      spotify.loadQueue();
    }
    if (page === 'library') this.#shelves();
    this.#slide(way);
  }

  /** Le contenu arrive du côté où on va. */
  #slide(way) {
    if (way) this.$('.panel')?.firstElementChild?.animate?.([{ transform: `translateX(${way > 0 ? 4 : -4}rem)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: SPRING });
  }

  #words() {
    if (this.#view !== 'connected' || this.#page !== 'play') return;
    const { lines, loading, still, instrumental } = this.model.lyrics, box = this.$('.panel');
    this.#line = -1;
    if (!lines.length) {
      box.innerHTML = `<div class="empty">${icon(loading ? 'loader-circle' : 'mic-vocal', '3.8rem', 2).replace('class="', loading ? 'class="spin ' : 'class="')}<span>${loading ? 'Recherche des paroles…' : instrumental ? 'Titre instrumental' : this.model.spotify.track ? 'Les paroles de ce titre n’existent pas encore dans la base' : 'Lance un titre : les paroles s’affichent ici'}</span></div>`;
      return;
    }
    box.innerHTML = `<div class="lyrics ${still ? 'still' : ''}">${lines.map((l) => `<p>${safe(l.text) || '♪'}</p>`).join('')}<div class="pad"></div></div>`;
    const list = box.firstElementChild;
    for (const n of ['touchmove', 'wheel']) list.addEventListener(n, () => { this.#held = Date.now(); }, { passive: true });
    this.song();
  }

  /** Une ligne de titre : on touche pour l'écouter, le bouton la met à la suite. */
  #song(i, n, { number = false, add = true } = {}) {
    return `<div class="song" role="button" data-play="${n}" data-uri="${safe(i.uri)}"><span class="lead">${number ? `<b class="wide">${n + 1}</b>` : `<span class="art">${artwork(i.art, '2.2rem')}</span>`}${BARS}</span>
      <span class="txt"><b class="cut">${safe(i.title)}</b><span class="cut">${safe(i.subtitle)}</span></span>${i.seconds ? `<span class="len wide">${minutes(i.seconds)}</span>` : ''}
      ${add ? `<button class="add" data-add="${n}" aria-label="Mettre à la suite">${icon('list-end', '2.4rem', 2.1)}</button>` : ''}</div>`;
  }

  #entry(i, n) {
    if (i.kind === 'track') return this.#song(i, n);
    return `<button class="entry ${i.kind}" data-enter="${n}"><span class="art">${artwork(i.art, '2.8rem', SHAPES[i.kind])}</span><span class="txt"><b class="cut">${safe(i.title)}</b><span class="cut">${safe(i.subtitle)}</span></span>${icon('chevron-right', '2.2rem', 2.4)}</button>`;
  }

  #empty(text, name = 'music') { return `<div class="empty">${icon(name, '3.6rem', 2)}<span>${text}</span></div>`; }
  #wait() { return `<div class="ghosts">${'<div><i></i><span><i></i><i></i></span></div>'.repeat(7)}</div>`; }

  /** Le titre en cours s'allume dans les listes. */
  #mark() {
    const { spotify } = this.model;
    for (const n of this.el.querySelectorAll('.song')) n.classList.toggle('on', n.dataset.uri === spotify.track?.uri);
  }

  // -------------------------------------------------------------- À suivre

  #showQueue() {
    const { spotify } = this.model, box = this.$('.panel');
    if (this.#view !== 'connected' || this.#page !== 'queue' || !box) return;
    this.items = spotify.queue;
    box.innerHTML = `<div class="list">${spotify.queue.length
      ? spotify.queue.slice(0, 40).map((i, n) => this.#song(i, n, { add: false })).join('')
      : this.#empty('Rien à suivre. Dans la bibliothèque, touche l’icône à droite d’un titre pour le mettre ici.', 'list-end')}</div>`;
  }

  // -------------------------------------------------------------- Bibliothèque

  #shelves() {
    this.#path = [];
    this.$('.panel').innerHTML = `<div class="library"><label class="field">${icon('search', '2.3rem', 2.6)}<input type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Titre, artiste, album…" value="${safe(this.#query)}">${CLEAR}</label>
      <div class="chips">${Object.entries(SHELVES).map(([k, v]) => `<button data-shelf="${k}">${v}</button>`).join('')}</div><div class="list"></div></div>`;
    quiet(this.$('.library input'));
    this.#list();
  }

  async #list() {
    const { spotify } = this.model, text = this.#query.trim(), turn = ++this.#turn, list = this.$('.library .list');
    if (!list) return;
    const shelves = list.previousElementSibling, kept = text ? null : this.#lists.get(this.#shelf);
    shelves.hidden = !!text;
    for (const b of shelves.children) b.classList.toggle('on', b.dataset.shelf === this.#shelf);
    const draw = (items) => {
      this.items = items;
      list.innerHTML = items?.length ? items.map((i, n) => this.#entry(i, n)).join('')
        : this.#empty(items ? (text ? 'Aucun résultat' : 'Rien ici pour l’instant') : 'Spotify ne répond pas, réessaie dans un instant', text ? 'search' : 'music');
      this.#mark();
    };
    if (kept) draw(kept); else if (!text || !this.items) list.innerHTML = this.#wait();
    let items = null;
    try {
      items = text ? await spotify.search(text) : await spotify.shelf(this.#shelf);
    } catch { /* réseau absent ou Spotify occupé */ }
    if (turn !== this.#turn || !list.isConnected || (kept && !items)) return;
    if (!text && items) this.#lists.set(this.#shelf, items);
    if (kept && kept.map((i) => i.uri).join() === items.map((i) => i.uri).join()) return;
    draw(items);
    if (text) list.scrollTop = 0;
  }

  /** Ouvre un album, une playlist, un artiste ou les titres likés. */
  async #enter(item, back = false) {
    const { spotify } = this.model, box = this.$('.panel'), turn = ++this.#turn;
    if (!back) this.#path.push({ item });
    const step = this.#path[this.#path.length - 1];
    box.innerHTML = `<div class="record"><div class="sleeve"><button class="back1" data-act="back" aria-label="Retour">${icon('chevron-left', '2.8rem', 2.6)}</button>
      <span class="art">${artwork(item.art, '4rem', SHAPES[item.kind])}</span><span class="txt"><b>${safe(item.title)}</b><span class="cut">${safe(item.subtitle)}</span></span></div>
      <div class="acts"><button class="main-button ink" data-act="playAll">${icon('play', '2.2rem')}Lecture</button><button class="main-button" data-act="shuffleAll">${icon('shuffle', '2.3rem', 2.4)}Aléatoire</button></div>
      <div class="list">${this.#wait()}</div></div>`;
    this.#slide(back ? -1 : 1);
    const list = box.querySelector('.list');
    try { step.data ??= await spotify.contents(item); } catch { step.data = null; }
    if (turn !== this.#turn || !list.isConnected) return;
    this.#fillDetail(step, list);
    list.addEventListener('scroll', async () => {
      if (step.busy || !step.data?.more || list.scrollTop + list.clientHeight < list.scrollHeight - 600) return;
      step.busy = true;
      try { await step.data.more(); } catch { /* au prochain défilement */ }
      step.busy = false;
      if (list.isConnected) this.#fillDetail(step, list);
    }, { passive: true });
  }

  #fillDetail(step, list) {
    const { data, item } = step;
    if (!data) {
      list.innerHTML = this.#empty('Spotify ne répond pas, réessaie dans un instant');
      return;
    }
    if (!data.tracks) {
      list.innerHTML = this.#empty('Spotify garde la liste de cette playlist pour lui. Tu peux quand même la lancer.', 'list-music');
      return;
    }
    this.items = data.tracks;
    this.albums = data.albums;
    list.innerHTML = (item.kind === 'artist' && data.tracks.length ? '<h3>Titres</h3>' : '') + data.tracks.map((i, n) => this.#song(i, n, { number: item.kind === 'album' })).join('')
      + (data.albums.length ? `<h3>Albums</h3>${data.albums.map((i, n) => this.#entry(i, 'a' + n)).join('')}` : '')
      + (data.more ? this.#wait().replace(/(<div><i>.*?<\/div>){5}/, '') : '') || this.#empty('Aucun titre');
    this.#mark();
  }

  // -------------------------------------------------------------- Gestes

  #click(e) {
    const b = e.target.closest('button, .song, .lyrics p');
    if (!b) return;
    const { spotify, lyrics } = this.model, { page, shelf, enter, add, play, act } = b.dataset;
    if (page) this.#open(page);
    else if (shelf) {
      this.#shelf = shelf;
      this.items = null;
      this.#list();
      this.$('.library .list').scrollTop = 0;
    } else if (enter) this.#enter(enter[0] === 'a' ? this.albums[enter.slice(1)] : this.items[enter]);
    else if (add) {
      spotify.enqueue(this.items[add]);
      b.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 460, easing: SPRING });
      b.classList.add('done');
      b.innerHTML = icon('check', '2.4rem', 2.6);
    } else if (play) spotify.play(this.items[play], { list: this.items.filter((i) => i.kind === 'track') });
    else if (b.tagName === 'P') {
      const l = lyrics.lines[[...b.parentElement.querySelectorAll('p')].indexOf(b)];
      this.#held = 0;
      if (l) spotify.seek(l.time);
    } else if (act) this.#act(act, b);
  }

  #input(e) {
    if (e.target.type === 'search') {
      this.#query = e.target.value;
      clearTimeout(this.#typing);
      this.#typing = setTimeout(() => this.#list(), 340);
    } else if (e.target.name === 'client') {
      this.$('[data-act="save"]').disabled = e.target.value.trim().length < 20;
    }
  }

  /** La barre se tire du doigt pour avancer dans le titre. */
  #startScrub(e) {
    const bar = e.target.closest('.scrub'), { spotify } = this.model;
    if (!bar || !spotify.track?.duration) return;
    this.#scrub = { box: bar.getBoundingClientRect(), at: 0 };
    bar.classList.add('held');
    this.#moveScrub(e);
  }

  #moveScrub(e) {
    if (!this.#scrub) return;
    const { box } = this.#scrub;
    this.#scrub.at = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * this.model.spotify.track.duration;
    this.song();
  }

  #endScrub() {
    if (!this.#scrub) return;
    const { at } = this.#scrub;
    this.#scrub = null;
    this.$('.scrub')?.classList.remove('held');
    this.#held = 0;
    this.model.spotify.seek(at);
  }

  async #askLiked() {
    const uri = this.model.spotify.track?.uri;
    if (!uri || this.el.hidden || this.#view !== 'connected' || this.#liked.uri === uri) return;
    this.#liked = { uri, on: null };
    this.#heart();
    const on = await this.model.spotify.isLiked(uri);
    if (this.#liked.uri !== uri) return;
    this.#liked.on = on;
    this.#heart();
  }

  #heart() { this.$('.heart')?.classList.toggle('on', !!this.#liked.on); }

  // -------------------------------------------------------------- Liaison du compte, une seule fois

  #setup(link) {
    const head = `<div class="head"><div class="logo">${icon('music', '2.9rem', 2.8)}</div><b class="wide" style="flex:1">Spotify</b><button class="close" data-do="music" aria-label="Fermer la musique">${icon('x', '2.3rem', 2.9)}</button></div>`;
    if (link === 'signedOut' || link === 'grant') {
      const grant = link === 'grant';
      return `<div class="setup">${head}${grant ? '<b style="font-size:2.2rem;line-height:1.25;color:rgb(var(--ink))">La musique, directement ici</b><p>Opel Dash peut jouer Spotify lui-même : l’appli Spotify ne s’ouvre plus, et la voix du guidage passe par-dessus la musique. Il manque ton accord, une seule fois.</p>' : '<p>Ta clé est enregistrée. Connecte ton compte : la page de Spotify s’ouvre, tu acceptes, et c’est fini.</p>'}
        <a class="main-button" data-login target="_blank" rel="opener">${grant ? 'Donner mon accord' : 'Se connecter à Spotify'}</a>
        <div class="waiting" hidden style="display:grid;gap:12px"><p>Spotify t’a donné un code à copier ? Colle-le ici.</p>
        <div class="duo"><input type="text" name="code" placeholder="Code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-act="pasteCode" aria-label="Coller">${icon('clipboard-paste', '2.5rem')}</button></div>
        <button class="main-button ink" data-act="code">Valider le code</button></div>
        ${grant ? '<button class="plain" data-act="later">Plus tard</button>' : '<button class="plain" data-act="change">Changer de clé</button>'}</div>`;
    }
    return `<div class="setup">${head}<p>À faire une seule fois. Il faut Spotify Premium. Le plus simple : fais-le sur le Mac, copie la clé là-bas, puis colle-la ici (Mac et iPad partagent le presse-papiers).</p>
      <ol><li><div>Ouvre <b>developer.spotify.com/dashboard</b> et clique sur « Create app ».</div></li>
      <li><div>Dans « Redirect URIs », mets exactement :<code>${redirectUri()}</code></div></li>
      <li><div>Coche « Web API » et « Web Playback SDK », enregistre, puis copie le « Client ID » ici :</div></li></ol>
      <div class="duo"><input type="text" name="client" placeholder="Client ID" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-act="pasteClient" aria-label="Coller">${icon('clipboard-paste', '2.5rem')}</button></div>
      <button class="main-button" data-act="save" disabled>Enregistrer la clé</button>
      <button class="plain" data-act="copy">Copier l’adresse de retour</button></div>`;
  }

  /** Le lien est prêt avant le toucher : l'iPad n'ouvre une page que si elle répond directement au doigt. */
  async #prepare() {
    const a = this.$('[data-login]');
    try {
      a.href = await prepareLogin(this.model.spotify.client);
    } catch {
      this.model.say('Connexion impossible sur cette page');
      return;
    }
    a.addEventListener('click', () => setTimeout(() => {
      const w = this.$('.waiting');
      if (w) w.hidden = false;
    }, 1200));
  }

  async #act(name, button) {
    const { spotify } = this.model, step = this.#path[this.#path.length - 1];
    const field = (n) => this.$(`input[name="${n}"]`);
    const paste = async (n) => {
      try {
        const f = field(n);
        f.value = (await navigator.clipboard.readText()).trim();
        f.dispatchEvent(new Event('input', { bubbles: true }));
      } catch {
        this.model.say('Colle avec un appui long dans le champ');
      }
    };
    if (name === 'shuffle') spotify.setShuffle(!spotify.shuffle);
    if (name === 'repeat') spotify.nextRepeat();
    if (name === 'bring') spotify.bring();
    if (name === 'grant') this.ask();
    if (name === 'later') this.ask(false);
    if (name === 'app') {
      this.model.settings.player = 'spotify';
      this.model.say('La musique jouera dans l’appli Spotify');
    }
    if (name === 'retry') {
      await spotify.player.prepare();
      spotify.touch();
    }
    if (name === 'like' && this.#liked.uri) {
      const on = !this.#liked.on;
      this.#liked.on = on;
      this.#heart();
      button.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 480, easing: SPRING });
      if (!(await spotify.like(this.#liked.uri, on))) {
        this.#liked.on = !on;
        this.#heart();
      }
    }
    if (name === 'playAll') spotify.play(step.item, { list: step.data?.tracks });
    if (name === 'shuffleAll') spotify.play(step.item, { list: step.data?.tracks, shuffle: true });
    if (name === 'back') {
      this.#path.pop();
      const last = this.#path[this.#path.length - 1];
      if (last) this.#enter(last.item, true);
      else {
        this.#shelves();
        this.#slide(-1);
      }
    }
    if (name === 'pasteClient') await paste('client');
    if (name === 'pasteCode') await paste('code');
    if (name === 'copy') {
      await navigator.clipboard.writeText(redirectUri()).then(() => this.model.say('Adresse copiée'), () => {});
    }
    if (name === 'save') spotify.client = field('client').value;
    if (name === 'change') spotify.client = '';
    if (name === 'code' && field('code').value.trim()) {
      button.disabled = true;
      // On accepte le code seul, ou toute l'adresse de la page.
      const raw = field('code').value.trim(), code = raw.match(/[?&]code=([^&\s]+)/)?.[1] ?? raw;
      if (!(await spotify.login(decodeURIComponent(code)))) button.disabled = false;
    }
  }
}

export { safe };
