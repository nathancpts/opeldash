// Panneau musique : lecteur, paroles qui défilent, bibliothèque. S'ouvre en touchant la pochette.
import { icon } from './icons.js';
import { lineAt } from './lyrics.js';
import { SHELVES, prepareLogin, redirectUri } from './spotify.js';

const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const safe = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Pochette de l'album, avec un dégradé quand il n'y a pas d'image. */
export const artwork = (url, size, name = 'music') =>
  icon(name, size, 2) + (url && /^https:/.test(url) ? `<img src="${safe(url)}" alt="" draggable="false">` : '');

export class MusicPanel {
  #tab = 'lyrics';
  #shelf = 'playlists';
  #query = '';
  #view = null;
  #line = -1;
  #turn = 0;
  #held = 0;
  #typing = 0;
  #login = null;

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
    this.el.addEventListener('click', (e) => this.#click(e));
    this.el.addEventListener('input', (e) => this.#input(e));
  }

  fit({ embedded, bare }) {
    this.el.classList.toggle('bare', bare);
    if (this.embedded === embedded) return;
    this.embedded = embedded;
    this.#view = null;
  }

  refresh(on) {
    if (this.el.hidden === on) {
      this.el.hidden = !on;
      if (on) this.#line = -1;
    }
    if (!on) return;
    const { spotify } = this.model, view = spotify.link;
    if (view !== this.#view) {
      this.#view = view;
      this.el.innerHTML = view === 'connected' ? this.#player() : this.#setup(view);
      this.#seen = {};
      if (view === 'connected') this.#open(this.#tab);
      if (view === 'signedOut') this.#prepare();
    }
    if (view !== 'connected') return;
    const t = spotify.track, $ = (s) => this.el.querySelector(s);
    this.#once('title', t?.title ?? 'Rien en lecture', (v) => { $('.names .wide').textContent = v; });
    this.#once('artist', t?.artist ?? 'Choisis dans la bibliothèque', (v) => { $('.names p').textContent = v; });
    this.#once('art', t?.art ?? '', (v) => { $('.head .art').innerHTML = artwork(v, '3.6rem'); });
    this.#once('play', spotify.playing, (v) => { $('.main').innerHTML = icon(v ? 'pause' : 'play', '3.2rem'); });
    this.song();
  }

  #seen = {};
  #once(key, value, write) {
    if (this.#seen[key] === value) return;
    this.#seen[key] = value;
    write(value);
  }

  /** Parole chantée en ce moment, pour le bandeau. */
  sung() {
    const { lyrics, spotify } = this.model;
    if (!spotify.playing || !lyrics.lines.length) return '';
    return lyrics.lines[lineAt(lyrics.lines, spotify.position() + 0.25)]?.text ?? '';
  }

  /** Avancement et ligne chantée, plusieurs fois par seconde. */
  song() {
    const { spotify, lyrics } = this.model;
    if (this.el.hidden || this.#view !== 'connected') return;
    const total = spotify.track?.duration ?? 0, at = spotify.position();
    this.el.querySelector('.bar i').style.transform = `scaleX(${total ? at / total : 0})`;
    this.#once('at', minutes(at), (v) => { this.el.querySelector('.times').firstElementChild.textContent = v; });
    this.#once('total', minutes(total), (v) => { this.el.querySelector('.times').lastElementChild.textContent = v; });
    const box = this.el.querySelector('.lyrics');
    if (!box) return;
    const i = lineAt(lyrics.lines, at + 0.25);
    if (i === this.#line) return;
    this.#line = i;
    const rows = box.querySelectorAll('p');
    rows.forEach((p, n) => {
      p.className = n === i ? 'on' : n < i ? 'past' : '';
    });
    if (i >= 0 && Date.now() - this.#held > 4000) {
      box.scrollTo({ top: rows[i].offsetTop - box.clientHeight * 0.38, behavior: 'smooth' });
    }
  }

  // -------------------------------------------------------------- Lecteur

  #player() {
    return `<div class="head"><div class="art"></div><div class="names"><b class="wide"></b><p class="cut"></p></div>
      <button class="close" data-do="music" aria-label="Fermer la musique">${icon('x', '2.3rem', 2.9)}</button></div>
      <div class="progress"><div class="bar"><i></i></div><div class="times"><span></span><span></span></div></div>
      <div class="transport"><button data-do="previous" aria-label="Titre précédent">${icon('previous', '3.3rem')}</button>
      <button class="main" data-do="play" aria-label="Lecture"></button><button data-do="next" aria-label="Titre suivant">${icon('next', '3.3rem')}</button></div>
      <div class="tabs"><button data-tab="lyrics">Paroles</button><button data-tab="library">Bibliothèque</button></div>
      <div class="panel" style="display:contents"></div>`;
  }

  #open(tab) {
    this.#tab = tab;
    for (const b of this.el.querySelectorAll('.tabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
    if (tab === 'lyrics') {
      this.#words();
      return;
    }
    this.el.querySelector('.panel').innerHTML = `<div class="library"><label class="field">${icon('search', '2.3rem', 2.6)}<input type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Titre, artiste, album…" value="${safe(this.#query)}"></label>
      <div class="tabs">${Object.entries(SHELVES).map(([k, v]) => `<button data-shelf="${k}">${v}</button>`).join('')}</div><div class="list"></div></div>`;
    this.#list();
  }

  #words() {
    if (this.#view !== 'connected' || this.#tab !== 'lyrics') return;
    const { lines, loading } = this.model.lyrics, box = this.el.querySelector('.panel');
    this.#line = -1;
    if (!lines.length) {
      box.innerHTML = `<div class="empty">${icon(loading ? 'loader-circle' : 'message-square-quote', '3.8rem', 2).replace('class="', loading ? 'class="spin ' : 'class="')}<span>${loading ? 'Recherche des paroles…' : this.model.spotify.track ? 'Pas de paroles pour ce titre' : 'Lance un titre : les paroles s’affichent ici'}</span></div>`;
      return;
    }
    box.innerHTML = `<div class="lyrics"><div class="pad"></div>${lines.map((l) => `<p>${safe(l.text) || '♪'}</p>`).join('')}<div class="pad"></div></div>`;
    const list = box.firstElementChild;
    for (const n of ['touchmove', 'wheel']) list.addEventListener(n, () => { this.#held = Date.now(); }, { passive: true });
    this.song();
  }

  async #list() {
    const { spotify } = this.model, text = this.#query.trim(), turn = ++this.#turn;
    const list = this.el.querySelector('.list');
    if (!list) return;
    const shelves = list.previousElementSibling;
    shelves.hidden = !!text;
    for (const b of shelves.children) b.classList.toggle('on', b.dataset.shelf === this.#shelf);
    if (!text || !this.items) list.innerHTML = '<div class="empty">Chargement…</div>';
    let items = null;
    try {
      items = text ? await spotify.search(text) : await spotify.shelf(this.#shelf);
    } catch { /* réseau absent ou Spotify occupé */ }
    if (turn !== this.#turn || !list.isConnected) return;
    this.items = items;
    list.scrollTop = 0;
    list.innerHTML = items?.length
      ? items.map((i, n) => `<button class="item ${i.kind}" data-item="${n}"><div class="art">${artwork(i.art, '2.8rem', i.kind === 'liked' ? 'heart' : 'music')}</div><div><b class="cut">${safe(i.title)}</b><span class="cut">${safe(i.subtitle)}</span></div></button>`).join('')
      : `<div class="empty">${items ? (text ? 'Aucun résultat' : 'Rien ici pour l’instant') : 'Spotify ne répond pas, réessaie dans un instant'}</div>`;
  }

  #click(e) {
    const b = e.target.closest('button, .lyrics p');
    if (!b) return;
    const { spotify, lyrics } = this.model;
    if (b.dataset.tab) this.#open(b.dataset.tab);
    else if (b.dataset.shelf) {
      this.#shelf = b.dataset.shelf;
      this.items = null;
      this.#list();
    } else if (b.dataset.item) spotify.play(this.items[b.dataset.item]);
    else if (b.tagName === 'P') {
      const l = lyrics.lines[[...b.parentElement.querySelectorAll('p')].indexOf(b)];
      this.#held = 0;
      if (l) spotify.seek(l.time);
    } else if (b.dataset.act) this.#act(b.dataset.act, b);
  }

  #input(e) {
    if (e.target.type === 'search') {
      this.#query = e.target.value;
      clearTimeout(this.#typing);
      this.#typing = setTimeout(() => this.#list(), 380);
    } else if (e.target.name === 'client') {
      this.el.querySelector('[data-act="save"]').disabled = e.target.value.trim().length < 20;
    }
  }

  // -------------------------------------------------------------- Liaison du compte, une seule fois

  #setup(link) {
    const head = `<div class="head"><div class="logo">${icon('music', '2.9rem', 2.8)}</div><b class="wide" style="flex:1">Spotify</b><button class="close" data-do="music" aria-label="Fermer la musique">${icon('x', '2.3rem', 2.9)}</button></div>`;
    if (link === 'signedOut') {
      return `<div class="setup">${head}<p>Ta clé est enregistrée. Connecte ton compte : la page de Spotify s’ouvre, tu acceptes, et c’est fini.</p>
        <a class="main-button" data-login target="_blank" rel="opener">Se connecter à Spotify</a>
        <div class="waiting" hidden style="display:grid;gap:12px"><p>Spotify t’a donné un code à copier ? Colle-le ici.</p>
        <div class="duo"><input name="code" placeholder="Code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-act="pasteCode" aria-label="Coller">${icon('clipboard-paste', '2.5rem')}</button></div>
        <button class="main-button ink" data-act="code">Valider le code</button></div>
        <button class="plain" data-act="change">Changer de clé</button></div>`;
    }
    return `<div class="setup">${head}<p>À faire une seule fois. Il faut Spotify Premium. Le plus simple : fais-le sur le Mac, copie la clé là-bas, puis colle-la ici (Mac et iPad partagent le presse-papiers).</p>
      <ol><li><div>Ouvre <b>developer.spotify.com/dashboard</b> et clique sur « Create app ».</div></li>
      <li><div>Dans « Redirect URIs », mets exactement :<code>${redirectUri()}</code></div></li>
      <li><div>Coche « Web API », enregistre, puis copie le « Client ID » ici :</div></li></ol>
      <div class="duo"><input name="client" placeholder="Client ID" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button data-act="pasteClient" aria-label="Coller">${icon('clipboard-paste', '2.5rem')}</button></div>
      <button class="main-button" data-act="save" disabled>Enregistrer la clé</button>
      <button class="plain" data-act="copy">Copier l’adresse de retour</button></div>`;
  }

  /** Le lien est prêt avant le toucher : l'iPad n'ouvre une page que si elle répond directement au doigt. */
  async #prepare() {
    const a = this.el.querySelector('[data-login]');
    try {
      a.href = await prepareLogin(this.model.spotify.client);
    } catch {
      this.model.say('Connexion impossible sur cette page');
      return;
    }
    a.addEventListener('click', () => setTimeout(() => {
      const w = this.el.querySelector('.waiting');
      if (w) w.hidden = false;
    }, 1200));
  }

  async #act(name, button) {
    const { spotify } = this.model;
    const field = (n) => this.el.querySelector(`input[name="${n}"]`);
    const paste = async (n) => {
      try {
        const f = field(n);
        f.value = (await navigator.clipboard.readText()).trim();
        f.dispatchEvent(new Event('input', { bubbles: true }));
      } catch {
        this.model.say('Colle avec un appui long dans le champ');
      }
    };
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
