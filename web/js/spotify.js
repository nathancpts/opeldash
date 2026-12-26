// Ton compte Spotify, par l'API officielle : titre en cours, commandes, bibliothèque et recherche.
// La connexion passe par la page de Spotify (méthode PKCE) : l'appli ne voit jamais le mot de passe.
// Spotify limite le nombre de demandes sans publier le chiffre : l'appli n'interroge donc Spotify
// qu'au bon moment (fin du titre, action de ta part, vérification espacée).
import { Emitter, HttpError, query, request, store } from './base.js';
import { clamp } from './geo.js';

const AUTH = 'https://accounts.spotify.com/';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing '
  + 'playlist-read-private playlist-read-collaborative user-library-read user-read-recently-played';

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
const image = (list) => ([...(list ?? [])].reverse().find((i) => (i.width ?? 0) >= 250) ?? list?.[0])?.url ?? null;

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
  return t && { kind: 'track', uri: t.uri, title: t.title, subtitle: t.artist, art: t.art, context: context ?? d.album?.uri ?? null };
};

export const readPlayer = (j) => ({
  track: readTrack(j?.item), playing: !!j?.is_playing, position: (j?.progress_ms ?? 0) / 1000,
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

export const readPlaylists = (j) => rows(j).filter((p) => p.uri && p.name).map((p) => ({
  kind: 'playlist', uri: p.uri, title: p.name, subtitle: p.owner?.display_name ?? 'Playlist', art: image(p.images),
}));

export function readSearch(j) {
  const plain = (d, kind, subtitle) => (d.uri && d.name ? [{ kind, uri: d.uri, title: d.name, subtitle, art: image(d.images) }] : []);
  return [
    ...rows(j?.artists).slice(0, 2).flatMap((d) => plain(d, 'artist', 'Artiste')),
    ...rows(j?.tracks).map((d) => trackItem(d)).filter(Boolean),
    ...rows(j?.albums).slice(0, 4).flatMap((d) => plain(d, 'album', 'Album · ' + artists(d))),
    ...rows(j?.playlists).slice(0, 4).flatMap((d) => plain(d, 'playlist', 'Playlist')),
  ];
}

/** L'iPad d'abord, sinon l'appareil qui joue déjà, sinon le premier. */
export function pickDevice(j) {
  const list = (j?.devices ?? []).filter((d) => d.id && !d.is_restricted);
  const mine = list.find((d) => d.type?.toLowerCase() === 'tablet' || /ipad/i.test(d.name ?? ''));
  return (mine ?? list.find((d) => d.is_active) ?? list[0])?.id ?? null;
}

export const SHELVES = { playlists: 'Playlists', liked: 'Titres likés', recent: 'Récents' };

export class SpotifyService extends Emitter {
  user = store.get('spotify.user');
  track = null;
  playing = false;

  #anchor = { at: 0, seconds: 0 };
  #next = 0;
  #polling = false;
  #pending = null;
  #refreshing = null;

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
      s = j ? readPlayer(j) : { track: this.track, playing: false, position: this.position() };
    } catch {
      // Tunnel ou réseau absent : on garde le dernier titre affiché.
      if (this.#next <= Date.now()) this.#next = Date.now() + 20000;
      return;
    }
    this.#set(s, (asked + Date.now()) / 2);
  }

  #set(s, at = Date.now()) {
    const changed = s.track?.uri !== this.track?.uri, switched = s.playing !== this.playing;
    this.track = s.track;
    this.playing = s.playing;
    this.#anchor = { at, seconds: s.position };
    if (changed) this.emit('track');
    if (changed || switched) this.emit('state');
  }

  // -------------------------------------------------------------- Commandes

  toggle() {
    if (this.link !== 'connected') return;
    if (!this.track) {
      this.open();
      return;
    }
    const playing = !this.playing;
    this.#set({ track: this.track, playing, position: this.position() });
    this.#command('PUT', playing ? '/me/player/play' : '/me/player/pause');
  }

  next() { this.#command('POST', '/me/player/next'); }

  previous() {
    if (this.position() > 5) this.seek(0); else this.#command('POST', '/me/player/previous');
  }

  seek(seconds) {
    this.#anchor = { at: Date.now(), seconds };
    this.emit('state');
    this.#command('PUT', '/me/player/seek?position_ms=' + Math.round(seconds * 1000));
  }

  async #command(method, path) {
    if (this.demo) return;
    try {
      await this.#call(method, path);
      this.#next = Date.now() + 700;
    } catch (e) {
      this.#next = Math.max(this.#next, Date.now() + 700);
      if (e.status === 404) this.say('Lance un titre dans Spotify une première fois, puis reviens');
      else if (e.status === 403) this.say('Spotify Premium est nécessaire pour les commandes');
      else if (e.status !== 401) this.say('Spotify ne répond pas');
    }
  }

  /** Lance un titre ou une playlist sur l'iPad. Si Spotify dort, on l'ouvre et la lecture part au retour. */
  async play(item, canOpen = true) {
    try {
      const device = pickDevice(await this.#call('GET', '/me/player/devices'));
      if (!device) {
        if (!canOpen) {
          this.say('Spotify n’est pas prêt. Lance un titre dans Spotify, puis reviens.');
          return;
        }
        this.#pending = item;
        this.emit('asleep', item);
        return;
      }
      const path = '/me/player/play?device_id=' + device;
      const liked = item.kind === 'liked';
      const body = liked ? { context_uri: `spotify:user:${this.user?.id ?? ''}:collection` }
        : item.kind !== 'track' ? { context_uri: item.uri }
          : item.context ? { context_uri: item.context, offset: { uri: item.uri } } : { uris: [item.uri] };
      try {
        await this.#call('PUT', path, body);
      } catch (e) {
        if (e.status !== 400 || item.kind !== 'track' || !item.context) throw e;
        await this.#call('PUT', path, { uris: [item.uri] });
      }
      this.#next = Date.now() + 900;
    } catch (e) {
      this.say(e.status === 403 ? 'Spotify Premium est nécessaire pour choisir un titre ici' : 'Lecture impossible, vérifie la connexion');
    }
  }

  open() { this.emit('open'); }

  /** De retour dans l'appli : la lecture demandée peut partir. */
  returned() {
    this.#next = 0;
    const item = this.#pending;
    this.#pending = null;
    if (item) this.play(item, false);
  }

  // -------------------------------------------------------------- Bibliothèque

  async shelf(name) {
    if (this.demo) return this.demo.items;
    if (name === 'recent') return readRecent(await this.#call('GET', '/me/player/recently-played?limit=40'));
    if (name === 'liked') {
      return readSaved(await this.#call('GET', '/me/tracks?limit=50'), this.user?.id ? `spotify:user:${this.user.id}:collection` : null);
    }
    const lists = readPlaylists(await this.#call('GET', '/me/playlists?limit=50'));
    return [{ kind: 'liked', uri: 'liked', title: 'Titres likés', subtitle: 'Ta bibliothèque', art: null }, ...lists];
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
