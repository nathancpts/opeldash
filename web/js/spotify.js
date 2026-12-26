// Ton compte Spotify, par l'API officielle : titre en cours, commandes, bibliothèque et recherche.
// La connexion passe par la page de Spotify (méthode PKCE) : l'appli ne voit jamais le mot de passe.
// Spotify limite le nombre de demandes sans publier le chiffre : l'appli n'interroge donc Spotify
// qu'au bon moment (fin du titre, action de ta part, vérification espacée).
import { Emitter, HttpError, query, request, store } from './base.js';
import { clamp } from './geo.js';
import { claim, retune } from './audio.js';
import { LocalPlayer, REASONS, STREAM } from './player.js';

const AUTH = 'https://accounts.spotify.com/';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing '
  + 'playlist-read-private playlist-read-collaborative user-library-read user-library-modify user-read-recently-played user-top-read ' + STREAM;

export const redirectUri = () => new URL('spotify.html', globalThis.location?.href ?? 'https://exemple.fr/').href.split(/[?#]/)[0];

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => LETTERS[b % 62]).join('');
export const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Prépare une connexion : le lien vers Spotify, et le secret qui reste sur l'iPad. */
export async function prepareLogin(client) {
  const verifier = random(64), state = random(20), redirect = redirectUri();
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  store.set('spotify.login', { client, verifier, state, redirect, time: Date.now() });
  return AUTH + 'authorize?' + query({
    client_id: client, response_type: 'code', redirect_uri: redirect, state,
    code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES,
  });
}

async function token(fields) {
  const r = await request(AUTH + 'api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: query(fields),
  });
  const keep = store.get('spotify.token') ?? {};
  store.set('spotify.token', {
    access: r.access_token,
    refresh: r.refresh_token ?? keep.refresh,
    until: Date.now() + ((r.expires_in ?? 3600) - 60) * 1000,
    scope: r.scope ?? keep.scope ?? '',
  });
}

/** Échange le code rendu par Spotify contre l'accès au compte. */
export async function finishLogin(code, state = null) {
  const l = store.get('spotify.login');
  if (!l || Date.now() - l.time > 3600000 || (state !== null && state !== l.state)) throw new Error('login');
  await token({
    grant_type: 'authorization_code', code, redirect_uri: l.redirect, client_id: l.client, code_verifier: l.verifier,
  });
  store.remove('spotify.login');
}

// ---------------------------------------------------------------- Lecture des réponses

const rows = (page) => (page?.items ?? []).filter((x) => x && typeof x === 'object');
const artists = (d) => (d?.artists ?? []).map((a) => a?.name).filter(Boolean).join(', ');

/** Image d'environ 300 points (Spotify les range de la plus grande à la plus petite). */
export const image = (list) => ([...(list ?? [])].reverse().find((i) => (i.width ?? 0) >= 250) ?? list?.[0])?.url ?? null;

export function readTrack(d) {
  if (!d?.name || !d.uri) return null;
  const album = d.album ?? d.show;
  return {
    uri: d.uri,
    title: d.name,
    artist: artists(d) || album?.publisher || '',
    album: album?.name ?? '',
    art: image(album?.images ?? d.images),
    duration: (d.duration_ms ?? 0) / 1000,
  };
}

const trackItem = (d, context) => {
  const t = readTrack(d);
  return t && { kind: 'track', uri: t.uri, title: t.title, subtitle: t.artist, art: t.art, seconds: t.duration, context: context ?? d.album?.uri ?? null };
};

export const readPlayer = (j) => ({
  track: readTrack(j?.item), playing: !!j?.is_playing, position: (j?.progress_ms ?? 0) / 1000,
  shuffle: !!j?.shuffle_state, repeat: j?.repeat_state ?? 'off', context: j?.context?.uri ?? null,
  device: j?.device ? { id: j.device.id ?? null, name: j.device.name ?? '', type: (j.device.type ?? '').toLowerCase() } : null,
});

export function readRecent(j) {
  const seen = new Set();
  return rows(j).flatMap((r) => {
    const i = trackItem(r.track ?? r.item, r.context?.uri);
    if (!i || seen.has(i.uri)) return [];
    seen.add(i.uri);
    return [i];
  });
}

export const readSaved = (j, context) => rows(j).map((r) => trackItem(r.track ?? r.item, context)).filter(Boolean);

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const readPlaylists = (j) => rows(j).filter((p) => p.uri && p.name).map((p) => {
  const n = (p.items ?? p.tracks)?.total;
  return { kind: 'playlist', uri: p.uri, title: p.name, subtitle: [p.owner?.display_name, n ? plural(n, 'titre') : null].filter(Boolean).join(' · ') || 'Playlist', art: image(p.images) };
});

const albumItem = (d) => d?.uri && d.name && { kind: 'album', uri: d.uri, title: d.name, subtitle: [artists(d), d.release_date?.slice(0, 4)].filter(Boolean).join(' · '), art: image(d.images) };
export const readAlbums = (j) => rows(j).map((r) => albumItem(r.album ?? r)).filter(Boolean);

/** File d'attente : ce qui va passer ensuite. */
export const readQueue = (j) => (j?.queue ?? []).map((d) => trackItem(d, null)).filter(Boolean);

export function readSearch(j) {
  const plain = (d, kind, subtitle) => (d.uri && d.name ? [{ kind, uri: d.uri, title: d.name, subtitle, art: image(d.images) }] : []);
  return [
    ...rows(j?.artists).slice(0, 2).flatMap((d) => plain(d, 'artist', 'Artiste')),
    ...rows(j?.tracks).map((d) => trackItem(d)).filter(Boolean),
    ...rows(j?.albums).slice(0, 4).map(albumItem).filter(Boolean),
    ...rows(j?.playlists).slice(0, 4).flatMap((d) => plain(d, 'playlist', 'Playlist')),
  ];
}

/** Cet iPad, et rien d'autre : la musique ne part jamais sur la télé ni sur une enceinte de la maison. */
const isTablet = (d) => d?.type?.toLowerCase() === 'tablet' || /ipad/i.test(d?.name ?? '');
export function pickDevice(j, saved = null) {
  const list = (j?.devices ?? []).filter((d) => d.id && !d.is_restricted && isTablet(d));
  return list.find((d) => d.id === saved) ?? list.find((d) => d.is_active) ?? list[0] ?? null;
}

const idOf = (uri) => uri.split(':').pop();

export const SHELVES = { playlists: 'Playlists', albums: 'Albums', recent: 'Récents' };

export class SpotifyService extends Emitter {
  user = store.get('spotify.user');
  track = null;
  playing = false;
  shuffle = false;
  repeat = 'off';
  /** Appareil qui joue en ce moment : { id, name, type }. */
  device = null;
  context = null;
  /** Titres qui suivent. */
  queue = [];
  /** Vrai : la musique joue dans Opel Dash. Faux : dans l'appli Spotify. */
  here = true;
  player = new LocalPlayer(() => this.#token());

  #anchor = { at: 0, seconds: 0 };
  #next = 0;
  #polling = false;
  #pending = null;
  #refreshing = null;
  #queueTurn = 0;
  /** Vrai dès que Spotify a dit une fois ce qui joue. */
  #asked = false;

  /** unset : pas encore de clé ; signedOut ; connected. */
  get link() {
    if (this.demo || store.get('spotify.token')?.refresh) return 'connected';
    return this.client.length >= 20 ? 'signedOut' : 'unset';
  }

  get client() { return store.get('spotify.client', ''); }
  set client(v) {
    store.set('spotify.client', v.trim());
    this.emit('link');
  }

  constructor() {
    super();
    const { player } = this;
    player.on('playing', (s) => this.#heard(s));
    player.on('state', () => {
      if (player.state === 'failed' && player.reason === 'auth') this.canStream = false;
      this.emit('link');
    });
    player.on('blocked', () => this.say('Touche Lecture pour lancer la musique'));
    player.on('trouble', () => this.say('Ce titre ne peut pas être lu ici'));
  }

  /** Vrai quand la musique sort ailleurs que sur cet iPad (télé, enceinte, téléphone). */
  get elsewhere() { return !this.demo && !!this.device && !this.#isHere(this.device) && !isTablet(this.device); }

  /** Vrai quand la musique vient de l'appli Spotify de l'iPad, ou qu'on ne le sait pas encore. */
  get foreign() { return this.link === 'connected' && !this.player.active && (this.playing || !this.#asked); }

  #isHere(d) { return d?.type === 'here' || (!!d?.id && d.id === this.player.id); }

  /** Le compte autorise-t-il la lecture ici ? Il faut l'avoir accepté une fois sur la page de Spotify. */
  get canStream() { return /\bstreaming\b/.test(store.get('spotify.token')?.scope ?? ''); }
  set canStream(v) {
    const t = store.get('spotify.token');
    if (!v && t) store.set('spotify.token', { ...t, scope: (t.scope ?? '').replace(/\bstreaming\b/, '') });
  }

  /** Vrai s'il manque seulement ton accord pour jouer la musique ici. */
  get wantsGrant() { return this.here && !this.demo && this.link === 'connected' && !this.canStream; }

  /** Prépare le lecteur intégré, si le compte le permet. */
  warm() {
    if (this.demo || this.link !== 'connected') return;
    if (this.here && this.canStream) this.player.prepare(); else if (!this.here && this.player.state !== 'off') this.player.stop();
  }

  /** À chaque toucher de l'écran. */
  touch() { if (this.here) this.player.touch(); }

  /** Le lecteur intégré annonce un changement : c'est lui qui a raison. */
  #heard(s) {
    if (this.demo) return;
    this.#next = Date.now() + (s ? 60000 : 1500);
    if (!s) {
      // La musique est partie sur un autre appareil, ou s'est arrêtée.
      if (this.#isHere(this.device)) this.#set({ ...this.#now(), playing: false });
      return;
    }
    this.#set({ ...s, device: { id: this.player.id, name: 'Opel Dash', type: 'here' } });
    retune();
  }

  /** Position dans le titre, en secondes. */
  position(now = Date.now()) {
    if (!this.track) return 0;
    return clamp(this.#anchor.seconds + (this.playing ? (now - this.#anchor.at) / 1000 : 0), 0, this.track.duration);
  }

  async login(code, state = null) {
    try {
      await finishLogin(code.trim(), state);
      await this.connected();
      return true;
    } catch (e) {
      this.say(e instanceof HttpError && e.status === 400
        ? 'Spotify a refusé ce code. Relance la connexion.'
        : 'Connexion Spotify impossible, réessaie');
      return false;
    }
  }

  /** L'accès vient d'être accordé (ici, ou dans la page ouverte par Spotify). */
  async connected() {
    this.#next = 0;
    this.emit('link');
    this.warm();
    try {
      const me = await this.#call('GET', '/me');
      this.user = { id: me.id, name: me.display_name ?? me.id };
      store.set('spotify.user', this.user);
      this.say('Connecté à Spotify');
      this.emit('link');
    } catch (e) {
      if (e.status === 403) this.say('Spotify refuse ce compte : ajoute-le dans User Management.');
    }
  }

  disconnect() {
    this.player.stop();
    store.remove('spotify.token');
    store.remove('spotify.user');
    this.user = this.track = null;
    this.playing = false;
    this.emit('link');
    this.emit('track');
  }

  async #token() {
    const t = store.get('spotify.token');
    if (!t?.refresh) throw new HttpError(401);
    if (t.until > Date.now()) return t.access;
    this.#refreshing ??= token({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: this.client })
      .catch((e) => {
        if (e.status === 400 || e.status === 401) {
          // Spotify demande de se reconnecter tous les six mois.
          this.disconnect();
          this.say('Spotify demande de te reconnecter');
        }
        throw e;
      })
      .finally(() => { this.#refreshing = null; });
    await this.#refreshing;
    return store.get('spotify.token').access;
  }

  async #call(method, path, body) {
    try {
      return await request(API + path, {
        method,
        headers: { Authorization: 'Bearer ' + await this.#token(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      if (e.status === 429) this.#next = Date.now() + Math.max(30, e.retryAfter ?? 60) * 1000;
      // Certaines réponses « tout va bien » ne sont pas du JSON.
      if (e instanceof SyntaxError) return null;
      throw e;
    }
  }

  // -------------------------------------------------------------- Titre en cours

  /** Appelé chaque seconde quand l'appli est à l'écran ; n'interroge Spotify qu'au moment utile. */
  async tick(open) {
    if (this.demo || this.#polling || Date.now() < this.#next || this.link !== 'connected') return;
    if (this.player.active && this.playing) return;
    this.#polling = true;
    await this.#refresh();
    this.#polling = false;
    if (this.#next > Date.now()) return;
    const s = this.track && this.playing
      ? Math.min(open ? 6 : 12, Math.max(1, this.track.duration - this.position() + 0.8))
      : this.track ? 20 : 30;
    this.#next = Date.now() + s * 1000;
  }

  async #refresh() {
    const asked = Date.now();
    let s;
    try {
      const j = await this.#call('GET', '/me/player');
      this.#asked = true;
      s = j ? readPlayer(j) : { ...this.#now(), playing: false };
    } catch {
      // Tunnel ou réseau absent : on garde le dernier titre affiché.
      if (this.#next <= Date.now()) this.#next = Date.now() + 20000;
      return;
    }
    this.#set(s, (asked + Date.now()) / 2);
  }

  #now() {
    const { track, playing, shuffle, repeat, device, context } = this;
    return { track, playing, shuffle, repeat, device, context, position: this.position() };
  }

  #set(s, at = Date.now()) {
    const id = () => [this.playing, this.shuffle, this.repeat, this.device?.id, this.context].join();
    const changed = s.track?.uri !== this.track?.uri, before = id();
    this.track = s.track;
    this.playing = s.playing;
    this.shuffle = s.shuffle ?? this.shuffle;
    this.repeat = s.repeat ?? this.repeat;
    this.device = s.device ?? this.device;
    this.context = s.context === undefined ? this.context : s.context;
    this.#anchor = { at, seconds: s.position };
    if (changed) this.emit('track');
    if (changed || before !== id()) this.emit('state');
    // La suite est connue d'avance : ses paroles et sa pochette seront prêtes.
    if (changed && this.queueOpen) this.loadQueue();
    else if (changed && this.track) setTimeout(() => this.track?.uri === s.track.uri && this.loadQueue(), 2500);
  }

  // -------------------------------------------------------------- Commandes

  toggle() {
    if (this.link !== 'connected') return;
    if (this.player.active && !this.demo) {
      this.#set({ ...this.#now(), playing: !this.playing });
      this.player.toggle();
      return;
    }
    if (!this.track && !this.demo) {
      this.#again();
      return;
    }
    if (!this.playing && !this.demo) {
      this.bring();
      return;
    }
    this.#set({ ...this.#now(), playing: !this.playing });
    this.#command('PUT', '/me/player/pause');
  }

  /** Rien en cours : la lecture repart sur le dernier titre écouté, sinon sur tes titres likés. */
  async #again() {
    if (this.wantsGrant) {
      this.emit('grant');
      return;
    }
    const last = await this.shelf('recent').catch(() => []);
    this.play(last[0] ?? { kind: 'liked', uri: 'liked', title: 'Titres likés' }, last[0] ? {} : { shuffle: true });
  }

  /** Reprend la lecture, sur cet iPad. Si elle était ailleurs, elle revient ici. */
  async bring() {
    if (this.demo) return;
    this.touch();
    const mine = await this.#mine();
    if (mine === undefined) return;
    if (!mine) {
      this.#wake({ kind: 'resume' });
      return;
    }
    const here = this.device?.id === mine.id;
    this.#set({ ...this.#now(), playing: true, device: { id: mine.id, name: mine.name, type: mine.type } });
    if (here) await this.#command('PUT', '/me/player/play?device_id=' + mine.id);
    else await this.#command('PUT', '/me/player', { device_ids: [mine.id], play: true });
  }

  /** L'appareil qui va jouer : Opel Dash, sinon l'appli Spotify de l'iPad. null s'il dort, undefined s'il n'y a rien à faire. */
  async #mine() {
    if (this.wantsGrant) {
      this.emit('grant');
      return undefined;
    }
    if (this.here && this.player.state !== 'failed') {
      this.warm();
      const id = await this.player.ready();
      if (id) {
        claim();
        return { id, name: 'Opel Dash', type: 'here' };
      }
    }
    if (this.here && this.player.reason) this.say(REASONS[this.player.reason]);
    try {
      const d = pickDevice(await this.#call('GET', '/me/player/devices'), store.get('spotify.device'));
      if (d) store.set('spotify.device', d.id);
      return d && { ...d, type: 'tablet' };
    } catch (e) {
      if (e.status !== 401) this.say('Spotify ne répond pas');
      return undefined;
    }
  }

  /** L'appli Spotify de l'iPad est fermée : on l'ouvre, et la lecture part au retour. */
  #wake(item, options) {
    this.#pending = { item, options };
    this.emit('asleep', item);
  }

  next() {
    if (this.player.active && !this.demo) this.player.next(); else this.#command('POST', '/me/player/next');
  }

  previous() {
    if (this.position() > 5) this.seek(0);
    else if (this.player.active && !this.demo) this.player.previous();
    else this.#command('POST', '/me/player/previous');
  }

  seek(seconds) {
    this.#anchor = { at: Date.now(), seconds };
    this.emit('state');
    if (this.player.active && !this.demo) {
      this.player.seek(seconds);
      return;
    }
    this.#command('PUT', '/me/player/seek?position_ms=' + Math.round(seconds * 1000));
  }

  setShuffle(on) {
    this.shuffle = on;
    this.emit('state');
    this.#command('PUT', '/me/player/shuffle?state=' + on).then(() => this.queueOpen && setTimeout(() => this.loadQueue(), 900));
  }

  /** Répétition : rien, toute la liste, puis ce titre. */
  nextRepeat() {
    this.repeat = { off: 'context', context: 'track', track: 'off' }[this.repeat] ?? 'off';
    this.emit('state');
    this.#command('PUT', '/me/player/repeat?state=' + this.repeat);
  }

  /** Met un titre juste à la suite, sans couper celui qui joue. */
  async enqueue(item) {
    if (this.demo) {
      this.queue = [item, ...this.queue];
      this.emit('queue');
      this.say(`« ${item.title} » passe ensuite`);
      return;
    }
    if (!this.track) {
      this.play(item);
      return;
    }
    try {
      await this.#call('POST', '/me/player/queue?' + query({ uri: item.uri, ...(this.device?.id ? { device_id: this.device.id } : {}) }));
      this.say(`« ${item.title} » passe ensuite`);
      if (this.queueOpen) setTimeout(() => this.loadQueue(), 700);
    } catch (e) {
      this.say(e.status === 404 ? 'Lance d’abord un titre' : 'Impossible de l’ajouter pour l’instant');
    }
  }

  async loadQueue() {
    if (this.demo) return;
    const turn = ++this.#queueTurn;
    try {
      const list = readQueue(await this.#call('GET', '/me/player/queue'));
      if (turn !== this.#queueTurn) return;
      this.queue = list;
    } catch { /* on garde la liste affichée */ }
    this.emit('queue');
  }

  async #command(method, path, body) {
    if (this.demo) return;
    try {
      await this.#call(method, path, body);
      this.#next = Date.now() + 700;
    } catch (e) {
      this.#next = Math.max(this.#next, Date.now() + 700);
      if (e.status === 404) this.bring();
      else if (e.status === 403) this.say('Spotify Premium est nécessaire pour les commandes');
      else if (e.status !== 401) this.say('Spotify ne répond pas');
    }
  }

  /**
   * Lance un titre, un album ou une playlist sur cet iPad, dans l'ordre. `list` : les titres affichés, pour enchaîner dessus quand
   * Spotify ne connaît pas la liste. `shuffle` : lecture aléatoire voulue.
   */
  async play(item, { list = null, shuffle = false, canOpen = true } = {}) {
    if (this.demo) {
      if (item.kind === 'track') this.#set({ ...this.#now(), track: { uri: item.uri, title: item.title, artist: item.subtitle, album: '', art: item.art, duration: item.seconds || 200 }, playing: true, position: 0 });
      return;
    }
    this.touch();
    const mine = await this.#mine();
    if (mine === undefined) return;
    if (!mine) {
      if (canOpen) this.#wake(item, { list, shuffle });
      else this.say('Spotify n’est pas prêt. Lance un titre dans Spotify, puis reviens.');
      return;
    }
    if (item.kind === 'resume') {
      this.bring();
      return;
    }
    const path = '/me/player/play?device_id=' + mine.id, at = Math.max(0, list?.findIndex((i) => i.uri === item.uri) ?? 0);
    const after = { uris: (list ?? [item]).slice(at, at + 100).map((i) => i.uri) };
    const context = item.kind === 'liked' ? `spotify:user:${this.user?.id ?? ''}:collection` : item.kind === 'track' ? item.context : item.uri;
    const body = !context || (item.kind === 'track' && !context.match(/:(album|playlist|collection)/)) ? after
      : { context_uri: context, ...(item.kind === 'track' ? { offset: { uri: item.uri } } : shuffle || item.kind === 'artist' ? {} : { offset: { position: 0 } }) };
    if (item.kind === 'track') this.#set({ ...this.#now(), track: { uri: item.uri, title: item.title, artist: item.subtitle, album: '', art: item.art, duration: item.seconds || 0 }, playing: true, position: 0, device: { id: mine.id, name: mine.name, type: mine.type } });
    try {
      if (shuffle && this.device?.id === mine.id) await this.#call('PUT', `/me/player/shuffle?state=true&device_id=${mine.id}`).catch(() => {});
      try {
        await this.#call('PUT', path, body);
      } catch (e) {
        if (![400, 403, 404].includes(e.status) || item.kind !== 'track' || !body.context_uri) throw e;
        await this.#call('PUT', path, after);
      }
      // Ton choix d'abord, puis la suite dans l'ordre de l'album : Spotify garde sinon le mode aléatoire de la dernière fois.
      this.shuffle = shuffle;
      await this.#call('PUT', `/me/player/shuffle?state=${shuffle}&device_id=${mine.id}`).catch(() => {});
      this.#next = Date.now() + 900;
    } catch (e) {
      this.#next = Date.now() + 900;
      this.say(e.status === 403 ? 'Spotify Premium est nécessaire pour choisir un titre ici' : 'Lecture impossible, vérifie la connexion');
    }
  }

  open() { this.emit('open'); }

  /** De retour dans l'appli : la lecture demandée peut partir. */
  returned() {
    this.#next = 0;
    const wanted = this.#pending;
    this.#pending = null;
    if (wanted) this.play(wanted.item, { ...wanted.options, canOpen: false });
  }

  // -------------------------------------------------------------- Bibliothèque

  async shelf(name) {
    if (this.demo) return this.demo.items;
    if (name === 'recent') return readRecent(await this.#call('GET', '/me/player/recently-played?limit=40'));
    if (name === 'albums') return readAlbums(await this.#call('GET', '/me/albums?limit=50'));
    const lists = readPlaylists(await this.#call('GET', '/me/playlists?limit=50'));
    return [{ kind: 'liked', uri: 'liked', title: 'Titres likés', subtitle: 'Ta bibliothèque', art: null }, ...lists];
  }

  /**
   * Contenu d'un album, d'une playlist, d'un artiste ou des titres likés : { tracks, albums, more }.
   * `tracks` vaut null quand Spotify ne donne pas la liste ; `more()` va chercher la suite.
   */
  async contents(item) {
    if (this.demo) return { tracks: this.demo.items.filter((i) => i.kind === 'track'), albums: [], more: null };
    const pages = (path, read, first = null) => {
      const state = { tracks: [], albums: [], more: null };
      const take = (j) => {
        state.tracks.push(...read(j));
        const at = (j.offset ?? 0) + (j.items?.length ?? 0);
        state.more = j.next || at < (j.total ?? 0) ? async () => take(await this.#call('GET', `${path}?limit=50&offset=${at}`)) : null;
        return state;
      };
      return first ? take(first) : this.#call('GET', path + '?limit=50').then(take);
    };
    const id = idOf(item.uri);
    if (item.kind === 'liked') return pages('/me/tracks', (j) => readSaved(j, this.user?.id ? `spotify:user:${this.user.id}:collection` : null));
    if (item.kind === 'album') {
      const album = await this.#call('GET', '/albums/' + id);
      return pages(`/albums/${id}/tracks`, (j) => rows(j).map((d) => trackItem({ ...d, album: { name: album.name, uri: album.uri, images: album.images } }, album.uri)).filter(Boolean), album.tracks);
    }
    if (item.kind === 'playlist') {
      try {
        return await pages(`/playlists/${id}/items`, (j) => readSaved(j, item.uri));
      } catch (e) {
        if (![403, 404].includes(e.status)) throw e;
        // Playlists créées par Spotify : l'API ne donne pas leurs titres, mais on peut les lancer.
        return { tracks: null, albums: [], more: null };
      }
    }
    const [songs, albums] = await Promise.all([
      this.#call('GET', '/search?' + query({ q: `artist:"${item.title}"`, type: 'track', limit: 10 })).catch(() => null),
      this.#call('GET', `/artists/${id}/albums?` + query({ include_groups: 'album,single', limit: 10 })).catch(() => null),
    ]);
    return { tracks: rows(songs?.tracks).map((d) => trackItem(d)).filter(Boolean), albums: readAlbums(albums), more: null };
  }

  /** Le titre en cours est-il dans tes titres likés ? null : on ne sait pas. */
  async isLiked(uri) {
    if (this.demo) return false;
    try { return !!(await this.#call('GET', '/me/library/contains?' + query({ uris: uri })))?.[0]; } catch { return null; }
  }

  async like(uri, on) {
    if (this.demo) return true;
    if (!/user-library-modify/.test(store.get('spotify.token')?.scope ?? '')) {
      this.say('Pour liker d’ici, reconnecte Spotify : Réglages › Appli');
      return false;
    }
    try {
      await this.#call(on ? 'PUT' : 'DELETE', '/me/library?' + query({ uris: uri }));
      return true;
    } catch {
      this.say('Spotify ne répond pas');
      return false;
    }
  }

  async search(text) {
    if (this.demo) return this.demo.items;
    return readSearch(await this.#call('GET', '/search?' + query({ q: text, type: 'track,artist,album,playlist', limit: 10 })));
  }

  say(text) { this.emit('say', text); }

  /** Titre d'exemple : démonstration et captures, sans compte. */
  startDemo(demo) {
    this.demo = demo;
    this.emit('link');
    this.#set({ track: demo.track, playing: true, position: demo.position ?? 0 });
  }

  stopDemo() {
    if (!this.demo) return;
    this.demo = null;
    this.#next = 0;
    this.#set({ track: null, playing: false, position: 0 });
    this.emit('link');
  }
}
